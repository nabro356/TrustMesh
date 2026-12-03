'use strict';

const { attributeAdditiveLogit } = require('./reason-codes.cjs');

function scoreBehavior(tx, account, deviceAccountCount = 1) {
  const reasons = [];
  const newDevice = tx.dev !== account.homeDev ? 1 : 0;
  const newSim = tx.sim !== account.homeSim ? 1 : 0;
  const speed = tx.jumpKm / Math.max(tx.jumpMin / 60, 1 / 60);

  const devTerm = 2.0 * newDevice;
  const simTerm = 2.4 * newSim;
  const travelTerm = 1.6 * Math.min(speed / 800, 1.5);
  const botTerm = 2.2 * (tx.bot || 0);
  const shareTerm = 2.0 * Math.min(Math.max(deviceAccountCount - 1, 0) / 5, 1);

  if (newSim) reasons.push('SIM changed minutes before payment');
  if (newDevice) reasons.push('Unrecognised device for this account');
  if (speed > 500) reasons.push(`Impossible travel: ${Math.round(tx.jumpKm)} km in ${tx.jumpMin} min`);
  if (tx.bot) reasons.push('Scripted taps (robotic input timing)');
  if (deviceAccountCount >= 3) reasons.push(`Device shared by ${deviceAccountCount} accounts`);

  const attribution = attributeAdditiveLogit(-3.0, [
    { code: 'R01_NEW_DEVICE', agent: 'behavior', logitDelta: devTerm, detail: 'Device fingerprint differs from enrolled home device' },
    { code: 'R02_SIM_SWAP', agent: 'behavior', logitDelta: simTerm, detail: 'SIM change detected prior to transaction' },
    { code: 'R03_IMPOSSIBLE_TRAVEL', agent: 'behavior', logitDelta: travelTerm, detail: `Implied travel speed ${Math.round(speed)} km/h (${Math.round(tx.jumpKm)} km in ${tx.jumpMin} min)` },
    { code: 'R04_SCRIPTED_INPUT', agent: 'behavior', logitDelta: botTerm, detail: 'Robotic/scripted tap cadence detected' },
    { code: 'R05_DEVICE_FARM_SHARING', agent: 'behavior', logitDelta: shareTerm, detail: `Device linked to ${deviceAccountCount} distinct accounts` },
  ]);

  return {
    score: attribution.finalScore,
    reasons,
    newDevice: !!newDevice,
    newSim: !!newSim,
    speedKmh: speed,
    deviceAccountCount,
    attribution,
  };
}

module.exports = { scoreBehavior };
