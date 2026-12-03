'use strict';

const { POLICY_VERSION } = require('./reason-codes.cjs');

function orchestrate(scores, options = {}) {
  const values = [scores.tvp, scores.behavior, scores.graph];
  const max = Math.max(...values);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const blended = 0.6 * max + 0.4 * mean;
  let verdict = 'APPROVE';
  let score = blended;
  let reason = `Blend 0.6·max + 0.4·mean = ${blended.toFixed(2)} is at or below 0.60`;

  if (max > 0.85) {
    verdict = 'BLOCK';
    score = max;
    reason = `Veto: strongest agent ${max.toFixed(2)} is above 0.85`;
  } else if (blended > 0.6) {
    verdict = 'HOLD';
    score = blended;
    reason = `Blend 0.6·max + 0.4·mean = ${blended.toFixed(2)} is above 0.60`;
  }

  return {
    verdict,
    score,
    blended,
    max,
    mean,
    policyVersion: options.policyVersion || POLICY_VERSION,
    reason,
  };
}

module.exports = { orchestrate };
