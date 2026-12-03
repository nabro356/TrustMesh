'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MODEL_PATH = path.join(__dirname, 'ebm-model.json');

const FEATURE_TO_REASON = {
  amountRatio: { code: 'R06_AMT_RATIO_HIGH', title: 'Amount / sender baseline' },
  velocity2m: { code: 'R08_HIGH_VELOCITY', title: '2-minute velocity' },
  nightFlag: { code: 'R09_UNUSUAL_HOUR', title: 'Off-hours window' },
  newDevice: { code: 'R01_NEW_DEVICE', title: 'Device mismatch' },
  newSim: { code: 'R02_SIM_SWAP', title: 'SIM change signal' },
  speedKmh: { code: 'R03_IMPOSSIBLE_TRAVEL', title: 'Geolocation velocity' },
  botFlag: { code: 'R04_SCRIPTED_INPUT', title: 'Scripted interaction' },
  deviceAccountCount: { code: 'R05_DEVICE_FARM_SHARING', title: 'Device account sharing' },
  cycleLength: { code: 'R07_MULE_CYCLE_3HOP', title: 'Closed-loop cycle' },
  senderPassThrough: { code: 'R11_PASS_THROUGH_RELAY', title: 'Pass-through relay' },
  receiverFanIn: { code: 'R10_RECEIVER_FAN_IN', title: 'Receiver fan-in' },
  receiverAgeDays: { code: 'R12_NEW_PAYEE_ACCOUNT', title: 'Payee account age' },
  crossBank: { code: 'R14_GRAPH_NEIGHBOR_RISK', title: 'Cross-bank flow' },
};

const sigmoid = x => 1 / (1 + Math.exp(-x));

function binIndex(value, cuts) {
  let lo = 0;
  let hi = cuts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (value < cuts[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

class EbmChallenger {
  constructor(modelPath = DEFAULT_MODEL_PATH) {
    this.modelPath = modelPath;
    this.model = null;
    this.load();
  }

  load() {
    if (!fs.existsSync(this.modelPath)) {
      this.model = null;
      return false;
    }
    this.model = JSON.parse(fs.readFileSync(this.modelPath, 'utf8'));
    return true;
  }

  isReady() {
    return Boolean(this.model && Array.isArray(this.model.terms));
  }

  summary() {
    if (!this.isReady()) {
      return { ready: false, modelPath: this.modelPath };
    }
    return {
      ready: true,
      modelId: this.model.modelId,
      modelVersion: this.model.modelVersion,
      architecture: this.model.architecture,
      artifactHash: this.model.artifactHash,
      mlflow: this.model.mlflow || null,
      metrics: this.model.metrics,
      note: this.model.note,
      topShapeCurves: this.model.terms
        .filter(t => t.kind === 'main')
        .sort((a, b) => b.importance - a.importance)
        .slice(0, 6)
        .map(t => ({
          feature: t.feature,
          importance: t.importance,
          cuts: t.cuts,
          scores: t.scores,
        })),
      interactions: this.model.terms
        .filter(t => t.kind === 'interaction')
        .map(t => ({ name: t.name, features: t.features, importance: t.importance })),
    };
  }

  predict(features) {
    if (!this.isReady()) return null;
    let logitSum = Number(this.model.intercept || 0);
    const baselineScore = sigmoid(logitSum);
    const termBreakdown = [];

    for (const term of this.model.terms) {
      let val = 0;
      let label = term.name;
      let code = 'R_EBM_TERM';
      if (term.kind === 'main') {
        const x = Number(features[term.feature] ?? 0);
        const idx = Math.min(binIndex(x, term.cuts), term.scores.length - 1);
        val = Number(term.scores[idx] || 0);
        const mapped = FEATURE_TO_REASON[term.feature];
        code = mapped?.code || `R_EBM_${term.feature.toUpperCase()}`;
        label = mapped?.title || term.feature;
      } else if (term.kind === 'interaction') {
        const [f0, f1] = term.features;
        const idx0 = Math.min(binIndex(Number(features[f0] ?? 0), term.cuts[0]), term.scores.length - 1);
        const idx1 = Math.min(binIndex(Number(features[f1] ?? 0), term.cuts[1]), term.scores[idx0].length - 1);
        val = Number(term.scores[idx0]?.[idx1] || 0);
        code = `R_IX_${f0.toUpperCase()}_${f1.toUpperCase()}`;
        label = `${f0} × ${f1} interaction`;
      }
      logitSum += val;
      termBreakdown.push({
        term: term.name,
        kind: term.kind,
        code,
        title: label,
        logitDelta: Math.round(val * 10000) / 10000,
      });
    }

    const score = Math.round(sigmoid(logitSum) * 1000000) / 1000000;
    const verdict = score > 0.85 ? 'BLOCK' : score > 0.6 ? 'HOLD' : 'APPROVE';
    const positiveDrivers = [...termBreakdown]
      .filter(t => t.logitDelta > 0.05)
      .sort((a, b) => b.logitDelta - a.logitDelta)
      .slice(0, 4);

    return {
      modelId: this.model.modelId,
      modelVersion: this.model.modelVersion,
      artifactHash: this.model.artifactHash,
      baselineScore: Math.round(baselineScore * 10000) / 10000,
      score,
      verdict,
      topContributions: positiveDrivers,
      allTerms: termBreakdown.sort((a, b) => Math.abs(b.logitDelta) - Math.abs(a.logitDelta)),
    };
  }
}

module.exports = { EbmChallenger, binIndex };
