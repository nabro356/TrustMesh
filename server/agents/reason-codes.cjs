'use strict';

const POLICY_VERSION = 'trustmesh-policy-v2.0';

const REASON_CATALOG = {
  R01_NEW_DEVICE: { agent: 'behavior', title: 'Unrecognised device', category: 'identity' },
  R02_SIM_SWAP: { agent: 'behavior', title: 'Recent SIM change', category: 'identity' },
  R03_IMPOSSIBLE_TRAVEL: { agent: 'behavior', title: 'Impossible geolocation jump', category: 'velocity' },
  R04_SCRIPTED_INPUT: { agent: 'behavior', title: 'Scripted/robotic interaction', category: 'biometric' },
  R05_DEVICE_FARM_SHARING: { agent: 'behavior', title: 'Shared multi-account device', category: 'identity' },
  R06_AMT_RATIO_HIGH: { agent: 'tvp', title: 'Amount spike vs baseline', category: 'transaction' },
  R07_MULE_CYCLE_3HOP: { agent: 'graph', title: 'Closed-loop mule cycle', category: 'network' },
  R08_HIGH_VELOCITY: { agent: 'tvp', title: 'Rapid outgoing burst', category: 'velocity' },
  R09_UNUSUAL_HOUR: { agent: 'tvp', title: 'Off-hours activity', category: 'transaction' },
  R10_RECEIVER_FAN_IN: { agent: 'graph', title: 'High sender fan-in hub', category: 'network' },
  R11_PASS_THROUGH_RELAY: { agent: 'graph', title: 'Balanced pass-through relay', category: 'network' },
  R12_NEW_PAYEE_ACCOUNT: { agent: 'graph', title: 'Newly opened account', category: 'network' },
  R13_FRAUD_REGISTRY_HIT: { agent: 'registry', title: 'Shared FraudRegistry match', category: 'consortium' },
  R14_GRAPH_NEIGHBOR_RISK: { agent: 'graph', title: 'Two-hop neighbor risk propagation', category: 'network' },
  R15_GRAPH_VELOCITY: { agent: 'graph', title: 'Short-window graph edge velocity', category: 'network' },
  R20_SCAM_TEXT_INTENT: { agent: 'laya', title: 'Social-engineering remark intent', category: 'nlp' },
};

const sigmoid = value => 1 / (1 + Math.exp(-value));

/**
 * Converts additive log-odds terms into exact probability-space contributions
 * such that baselineScore + sum(probDelta) === finalScore.
 */
function attributeAdditiveLogit(intercept, terms) {
  const baselineScore = sigmoid(intercept);
  const positiveLogitSum = terms.reduce((sum, item) => sum + item.logitDelta, 0);
  const finalLogit = intercept + positiveLogitSum;
  const finalScore = sigmoid(finalLogit);
  const totalProbShift = finalScore - baselineScore;

  const contributions = terms
    .filter(item => Math.abs(item.logitDelta) > 1e-6)
    .map(item => {
      const share = positiveLogitSum !== 0 ? item.logitDelta / positiveLogitSum : 0;
      const meta = REASON_CATALOG[item.code] || { agent: 'unknown', title: item.code, category: 'other' };
      return {
        code: item.code,
        agent: item.agent || meta.agent,
        category: meta.category,
        title: meta.title,
        detail: item.detail,
        logitDelta: Math.round(item.logitDelta * 1000) / 1000,
        probDelta: Math.round(totalProbShift * share * 10000) / 10000,
      };
    })
    .sort((a, b) => Math.abs(b.logitDelta) - Math.abs(a.logitDelta));

  return {
    baselineScore: Math.round(baselineScore * 10000) / 10000,
    intercept,
    finalLogit: Math.round(finalLogit * 1000) / 1000,
    finalScore,
    contributions,
  };
}

module.exports = {
  POLICY_VERSION,
  REASON_CATALOG,
  attributeAdditiveLogit,
  sigmoid,
};
