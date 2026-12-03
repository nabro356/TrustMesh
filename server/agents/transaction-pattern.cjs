'use strict';

const { attributeAdditiveLogit } = require('./reason-codes.cjs');

function scoreTransactionPattern(tx, account, outgoing, now) {
  const reasons = [];
  const average = account.avg || 800;
  const amountRatio = Math.max(0.5, tx.amt / average);
  const velocity = 1 + outgoing.filter(edge => edge.a === account.id && !edge.ghost && now - edge.t < 120).length;
  const night = tx.hour < 5 ? 1 : 0;

  const amtTerm = 1.4 * Math.max(0, Math.log(amountRatio) - 1);
  const velTerm = 0.45 * Math.max(0, velocity - 2);
  const nightTerm = 1.6 * night;

  if (amountRatio >= 4) reasons.push(`Amount ${amountRatio.toFixed(0)}× this account's average`);
  if (velocity >= 4) reasons.push(`${velocity} outgoing payments in 2 minutes`);
  if (night) reasons.push(`Unusual hour ${formatHour(tx.hour)}`);

  const attribution = attributeAdditiveLogit(-2.8, [
    { code: 'R06_AMT_RATIO_HIGH', agent: 'tvp', logitDelta: amtTerm, detail: `Amount ${amountRatio.toFixed(1)}× sender baseline (₹${average})` },
    { code: 'R08_HIGH_VELOCITY', agent: 'tvp', logitDelta: velTerm, detail: `${velocity} outgoing payments in 2 min window` },
    { code: 'R09_UNUSUAL_HOUR', agent: 'tvp', logitDelta: nightTerm, detail: `Transfer initiated at ${formatHour(tx.hour)}` },
  ]);

  return {
    score: attribution.finalScore,
    reasons,
    amountRatio,
    velocity,
    night,
    attribution,
  };
}

function formatHour(hour) {
  const hh = Math.floor(hour);
  const mm = Math.floor((hour - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

module.exports = { scoreTransactionPattern };
