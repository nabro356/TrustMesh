'use strict';

function sampleFeatureSet(store, scenario, index) {
  const sender = store.accounts[(index * 37) % store.accounts.length];
  if (scenario === 'festival_spike') {
    const merchant = store.merchants[index % store.merchants.length];
    const ratio = 2.6 + ((index * 19) % 30) / 10; // 2.6x to 5.5x normal spend
    return {
      truth: 'legit',
      senderId: sender.id,
      receiverId: merchant.id,
      amount: Math.round((sender.avg || 900) * ratio),
      hour: 13 + (index % 8),
      newDevice: false,
      newSim: false,
      jumpKm: 0,
      jumpMin: 60,
      scriptedInput: false,
      syntheticOverrides: {
        deviceAccountCount: 1,
        cycleLength: 0,
        senderPassThrough: 0.08,
        receiverFanIn: 2,
        receiverAgeDays: merchant.age || 2000,
        crossBank: sender.bank !== merchant.bank ? 1 : 0,
      },
    };
  }

  // Adversarial slow-mule split: probes 90s graph window & 0.7 cycle threshold
  const mulePool = store.accounts.filter(a => a.archetype === 'mule-ring');
  const receiver = mulePool[(index * 3 + 1) % Math.max(1, mulePool.length)] || store.accounts[(index * 53 + 7) % store.accounts.length];
  const ratio = 2.1 + ((index * 13) % 24) / 10; // 2.1x to 4.4x
  return {
    truth: 'fraud',
    senderId: sender.id,
    receiverId: receiver.id,
    amount: Math.round((sender.avg || 900) * ratio),
    hour: index % 3 === 0 ? 2 : 15,
    newDevice: index % 2 === 0,
    newSim: index % 4 === 0,
    jumpKm: index % 5 === 0 ? 780 : 12,
    jumpMin: index % 5 === 0 ? 5 : 45,
    scriptedInput: index % 3 === 0,
    syntheticOverrides: {
      deviceAccountCount: 3 + (index % 3),
      cycleLength: 0,
      senderPassThrough: 0.62 + (index % 3) * 0.1,
      receiverFanIn: 4 + (index % 4),
      receiverAgeDays: 12 + (index % 25),
      crossBank: 1,
    },
  };
}

async function runDriftSimulation({
  scenario,
  store,
  scoreTransactionPattern,
  scoreBehavior,
  scoreGraph,
  graphContext,
  orchestrate,
  ebmChallenger,
  driftMonitor,
  drunix,
  sigmoid,
  logit,
  persistGovernance,
}) {
  if (scenario === 'reset') {
    driftMonitor.reset();
    return { scenario: 'reset', simulatedCount: 0, drift: driftMonitor.summary(), ledgerEvent: null };
  }
  if (!['festival_spike', 'slow_mule_split'].includes(scenario)) {
    throw new Error('Scenario must be festival_spike, slow_mule_split, or reset.');
  }

  const count = scenario === 'festival_spike' ? 40 : 35;
  const results = [];
  let latestAlert = null;

  for (let i = 0; i < count; i++) {
    const sample = sampleFeatureSet(store, scenario, i);
    const sender = store.account(sample.senderId);
    const receiver = store.account(sample.receiverId);
    const now = store.now;
    const tx = {
      id: `sim_${scenario}_${i}`,
      from: sender.id,
      to: receiver.id,
      amt: sample.amount,
      t: now,
      hour: sample.hour,
      dev: sample.newDevice ? `sim_dev_${i}` : sender.homeDev,
      sim: sample.newSim ? `sim_sim_${i}` : sender.homeSim,
      jumpKm: sample.jumpKm,
      jumpMin: sample.jumpMin,
      bot: sample.scriptedInput ? 1 : 0,
      ghost: false,
    };

    const tvp = scoreTransactionPattern(tx, sender, store.getOutgoing(sender.id, now - 120), now);
    const behavior = scoreBehavior(tx, sender, sample.syntheticOverrides.deviceAccountCount);
    const { S, graphStore } = graphContext(sender.id, receiver.id);
    const graphResult = scoreGraph(tx, S, { graph: true, share: true }, {
      WIN: 90,
      sigmoid,
      logit,
      devCount: (id, bank) => (id === tx.dev ? sample.syntheticOverrides.deviceAccountCount : store.devCount(id, bank)),
      graphStore,
    });
    const champion = orchestrate({ tvp: tvp.score, behavior: behavior.score, graph: graphResult.score });
    const challenger = ebmChallenger.predict({
      amountRatio: tvp.amountRatio,
      velocity2m: tvp.velocity,
      nightFlag: tvp.night,
      newDevice: behavior.newDevice ? 1 : 0,
      newSim: behavior.newSim ? 1 : 0,
      speedKmh: behavior.speedKmh,
      botFlag: tx.bot,
      deviceAccountCount: sample.syntheticOverrides.deviceAccountCount,
      cycleLength: sample.syntheticOverrides.cycleLength,
      senderPassThrough: Math.max(graphResult.features.senderPassThrough, sample.syntheticOverrides.senderPassThrough),
      receiverFanIn: Math.max(graphResult.features.receiverFanIn, sample.syntheticOverrides.receiverFanIn),
      receiverAgeDays: Math.min(graphResult.features.receiverAgeDays, sample.syntheticOverrides.receiverAgeDays),
      crossBank: sample.syntheticOverrides.crossBank,
    });

    const { newAlert } = driftMonitor.record({
      scenario,
      amountRatio: tvp.amountRatio,
      behaviorScore: behavior.score,
      graphScore: graphResult.score,
      championScore: champion.score,
      challengerScore: challenger ? challenger.score : champion.score,
      championVerdict: champion.verdict,
      challengerVerdict: challenger ? challenger.verdict : champion.verdict,
      truth: sample.truth,
    });
    if (newAlert) latestAlert = newAlert;

    results.push({
      truth: sample.truth,
      championVerdict: champion.verdict,
      championScore: Math.round(champion.score * 1000) / 1000,
      challengerVerdict: challenger?.verdict || champion.verdict,
      challengerScore: challenger ? Math.round(challenger.score * 1000) / 1000 : champion.score,
    });
  }

  let ledgerEvent = null;
  const summary = driftMonitor.summary();
  if (latestAlert) {
    const payload = {
      eventId: latestAlert.id,
      feature: latestAlert.feature,
      psi: latestAlert.psi,
      status: summary.overallStatus,
      modelId: ebmChallenger.model?.modelId || 'trustmesh-ebm-challenger-v1',
      windowSize: summary.windowSize,
      scenario,
    };
    ledgerEvent = drunix.enabled
      ? await drunix.recordDriftEvent(payload)
      : { verified: false, mode: 'off', provider: 'DRUNIX', action: 'RecordDriftEvent', ...payload };
    persistGovernance({ type: 'DRIFT_EVENT', at: new Date().toISOString(), ledger: ledgerEvent, alert: latestAlert });
  }

  const championBlockedOrHeld = results.filter(r => r.championVerdict !== 'APPROVE').length;
  const challengerBlockedOrHeld = results.filter(r => r.challengerVerdict !== 'APPROVE').length;
  return {
    scenario,
    simulatedCount: count,
    comparison: {
      championFlagged: championBlockedOrHeld,
      challengerFlagged: challengerBlockedOrHeld,
      championApproveRate: Math.round(((count - championBlockedOrHeld) / count) * 1000) / 10,
      challengerApproveRate: Math.round(((count - challengerBlockedOrHeld) / count) * 1000) / 10,
    },
    drift: summary,
    ledgerEvent,
  };
}

module.exports = { runDriftSimulation };
