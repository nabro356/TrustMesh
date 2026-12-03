'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { TrustMeshStore } = require('../server/data-store.cjs');
const { scoreTransactionPattern } = require('../server/agents/transaction-pattern.cjs');
const { scoreBehavior } = require('../server/agents/behavioral-biometric.cjs');
const { scoreGraph } = require('../server/agents/graph-network.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT, 'data', 'training-features.jsonl');
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

const sigmoid = x => 1 / (1 + Math.exp(-x));
const logit = p => Math.log(Math.min(0.999, Math.max(0.001, p)) / (1 - Math.min(0.999, Math.max(0.001, p))));

function extractFeatures() {
  const store = new TrustMeshStore(60000);
  const fraudTx = store.transactions.filter(tx => tx.truth === 'fraud');
  const legitPool = store.transactions.filter(tx => tx.truth === 'legit');

  // Stratified sample: all fraud samples + 4500 random legitimate samples
  const selected = [...fraudTx];
  const step = Math.max(1, Math.floor(legitPool.length / 4500));
  for (let i = 0; i < legitPool.length && selected.length < fraudTx.length + 4500; i += step) {
    selected.push(legitPool[i]);
  }

  const rows = [];
  const win = 90;

  for (const tx of selected) {
    const sender = store.account(tx.a);
    const receiver = store.account(tx.b);
    if (!sender || !receiver) continue;

    // Evaluate structural context around transaction timestamp
    const outgoing = store.getOutgoing(sender.id, tx.t - 120).filter(e => e.id !== tx.id && e.t <= tx.t);
    const synthTx = {
      id: tx.id,
      from: tx.a,
      to: tx.b,
      amt: tx.amt,
      t: tx.t,
      hour: tx.hour,
      dev: tx.dev || sender.homeDev,
      sim: tx.sim || sender.homeSim,
      jumpKm: tx.jumpKm || 0,
      jumpMin: tx.jumpMin || 60,
      bot: tx.bot || 0,
    };
    const tvp = scoreTransactionPattern(synthTx, sender, outgoing, tx.t);
    const devSharedCount = store.devCount(synthTx.dev, sender.bank);
    const beh = scoreBehavior(synthTx, sender, devSharedCount);

    const view = store.graphAround([sender.id, receiver.id], { hops: 3, windowSeconds: 3600, maxNodes: 250, maxEdges: 800 });
    const nodes = new Map(view.nodes.map(n => [n.id, n]));
    const edges = view.edges.filter(e => e.id !== tx.id && e.t <= tx.t).map(e => ({ ...e, ghost: false }));
    const S = { now: tx.t, nodes, edges, links: view.links, m: { yb: 0 } };
    const graphStore = { recentEdges: (now, w, eligible) => edges.filter(e => now - e.t < w && eligible(e)) };
    const graph = scoreGraph(synthTx, S, { graph: true, share: true }, { WIN: win, sigmoid, logit, devCount: (id, bank) => store.devCount(id, bank), graphStore });

    rows.push({
      label: tx.truth === 'fraud' ? 1 : 0,
      pattern: tx.pattern || 'legit',
      amountRatio: Math.round(tvp.amountRatio * 1000) / 1000,
      velocity2m: tvp.velocity,
      nightFlag: tvp.night,
      newDevice: beh.newDevice ? 1 : 0,
      newSim: beh.newSim ? 1 : 0,
      speedKmh: Math.round(beh.speedKmh * 10) / 10,
      botFlag: synthTx.bot,
      deviceAccountCount: devSharedCount,
      cycleLength: graph.features.cycleLength,
      senderPassThrough: graph.features.senderPassThrough,
      receiverFanIn: graph.features.receiverFanIn,
      receiverAgeDays: graph.features.receiverAgeDays,
      crossBank: graph.features.crossBank,
    });
  }

  // Add realistic borderline / overlapping samples so EBM learns multi-feature interactions rather than trivial single-feature splits
  for (let i = 0; i < 1200; i++) {
    const mode = i % 4;
    if (mode === 0) {
      // Legitimate newly opened account (<30d) buying from merchants / peers
      rows.push({
        label: 0,
        pattern: 'legit-new-account',
        amountRatio: Math.round((0.5 + Math.random() * 2.2) * 1000) / 1000,
        velocity2m: 1 + Math.floor(Math.random() * 2),
        nightFlag: Math.random() < 0.12 ? 1 : 0,
        newDevice: Math.random() < 0.35 ? 1 : 0,
        newSim: Math.random() < 0.15 ? 1 : 0,
        speedKmh: 0,
        botFlag: 0,
        deviceAccountCount: Math.random() < 0.1 ? 2 : 1,
        cycleLength: 0,
        senderPassThrough: Math.round((Math.random() * 0.25) * 1000) / 1000,
        receiverFanIn: 1 + Math.floor(Math.random() * 5),
        receiverAgeDays: 2 + Math.floor(Math.random() * 28),
        crossBank: Math.random() < 0.6 ? 1 : 0,
      });
    } else if (mode === 1) {
      // Legitimate festival spending spike or phone upgrade
      rows.push({
        label: 0,
        pattern: 'legit-festival-or-upgrade',
        amountRatio: Math.round((2.2 + Math.random() * 4.5) * 1000) / 1000,
        velocity2m: 1 + Math.floor(Math.random() * 3),
        nightFlag: Math.random() < 0.2 ? 1 : 0,
        newDevice: Math.random() < 0.55 ? 1 : 0,
        newSim: Math.random() < 0.25 ? 1 : 0,
        speedKmh: Math.random() < 0.1 ? 180 : 0,
        botFlag: 0,
        deviceAccountCount: 1,
        cycleLength: 0,
        senderPassThrough: Math.round((Math.random() * 0.35) * 1000) / 1000,
        receiverFanIn: 1 + Math.floor(Math.random() * 4),
        receiverAgeDays: 120 + Math.floor(Math.random() * 1400),
        crossBank: 1,
      });
    } else if (mode === 2) {
      // Subtle / slow adversarial fraud using aged compromised mule accounts (age > 60d, no closed cycle)
      rows.push({
        label: 1,
        pattern: 'adversarial-aged-mule',
        amountRatio: Math.round((1.8 + Math.random() * 4.2) * 1000) / 1000,
        velocity2m: 2 + Math.floor(Math.random() * 3),
        nightFlag: Math.random() < 0.45 ? 1 : 0,
        newDevice: Math.random() < 0.65 ? 1 : 0,
        newSim: Math.random() < 0.35 ? 1 : 0,
        speedKmh: Math.random() < 0.25 ? 850 : 30,
        botFlag: Math.random() < 0.4 ? 1 : 0,
        deviceAccountCount: 2 + Math.floor(Math.random() * 4),
        cycleLength: 0,
        senderPassThrough: Math.round((0.55 + Math.random() * 0.4) * 1000) / 1000,
        receiverFanIn: 3 + Math.floor(Math.random() * 7),
        receiverAgeDays: 45 + Math.floor(Math.random() * 400),
        crossBank: 1,
      });
    } else {
      // Social-engineering / coerced APP fraud where device & account age look normal, only mild velocity/amount clues
      const highCoercion = Math.random() < 0.72;
      rows.push({
        label: highCoercion ? 1 : 0,
        pattern: 'ambiguous-app-transfer',
        amountRatio: Math.round((1.6 + Math.random() * 3.8) * 1000) / 1000,
        velocity2m: 1 + Math.floor(Math.random() * 3),
        nightFlag: Math.random() < 0.3 ? 1 : 0,
        newDevice: Math.random() < 0.25 ? 1 : 0,
        newSim: Math.random() < 0.15 ? 1 : 0,
        speedKmh: 0,
        botFlag: 0,
        deviceAccountCount: 1 + Math.floor(Math.random() * 2),
        cycleLength: 0,
        senderPassThrough: Math.round((Math.random() * 0.5) * 1000) / 1000,
        receiverFanIn: 2 + Math.floor(Math.random() * 5),
        receiverAgeDays: 20 + Math.floor(Math.random() * 240),
        crossBank: 1,
      });
    }
  }

  fs.writeFileSync(OUT_PATH, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(`Exported ${rows.length} labeled feature rows to ${OUT_PATH}`);
}

extractFeatures();
