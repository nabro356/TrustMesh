'use strict';

const EPS = 1e-4;

const MONITORED_FEATURES = {
  amountRatio: {
    label: 'Amount / Sender Baseline',
    bins: [0, 1.0, 2.0, 4.0, 8.0, Infinity],
    binLabels: ['<=1x', '1x-2x', '2x-4x', '4x-8x', '>8x'],
    baseline: [0.58, 0.26, 0.11, 0.035, 0.015],
  },
  behaviorScore: {
    label: 'Behavioral Risk Score',
    bins: [0, 0.15, 0.35, 0.60, 0.85, 1.01],
    binLabels: ['0-0.15', '0.15-0.35', '0.35-0.60', '0.60-0.85', '>0.85'],
    baseline: [0.80, 0.11, 0.05, 0.025, 0.015],
  },
  graphScore: {
    label: 'Graph Risk Score',
    bins: [0, 0.15, 0.35, 0.60, 0.85, 1.01],
    binLabels: ['0-0.15', '0.15-0.35', '0.35-0.60', '0.60-0.85', '>0.85'],
    baseline: [0.82, 0.10, 0.04, 0.025, 0.015],
  },
  challengerDelta: {
    label: 'Champion vs EBM Divergence',
    bins: [0, 0.08, 0.18, 0.30, 0.50, 1.01],
    binLabels: ['<0.08', '0.08-0.18', '0.18-0.30', '0.30-0.50', '>0.50'],
    baseline: [0.76, 0.15, 0.055, 0.025, 0.01],
  },
};

function findBin(value, bins) {
  for (let i = 0; i < bins.length - 1; i++) {
    if (value >= bins[i] && value < bins[i + 1]) return i;
  }
  return bins.length - 2;
}

function computePsi(expected, actualCounts) {
  const total = actualCounts.reduce((s, n) => s + n, 0);
  if (total === 0) return { psi: 0, status: 'STABLE', actualDist: [...expected] };
  const actualDist = actualCounts.map(n => n / total);
  let psi = 0;
  for (let i = 0; i < expected.length; i++) {
    const p = Math.max(actualDist[i], EPS);
    const q = Math.max(expected[i], EPS);
    psi += (p - q) * Math.log(p / q);
  }
  const rounded = Math.round(psi * 10000) / 10000;
  const status = rounded >= 0.25 ? 'DRIFT_ALERT' : rounded >= 0.10 ? 'MODERATE_SHIFT' : 'STABLE';
  return { psi: rounded, status, actualDist: actualDist.map(v => Math.round(v * 10000) / 10000) };
}

class DriftMonitor {
  constructor(maxWindow = 300) {
    this.maxWindow = maxWindow;
    this.events = [];
    this.alerts = [];
    this.baselines = JSON.parse(JSON.stringify(MONITORED_FEATURES));
  }

  setBaselines(customBaselines) {
    if (!customBaselines || typeof customBaselines !== 'object') return;
    for (const [key, dist] of Object.entries(customBaselines)) {
      if (this.baselines[key] && Array.isArray(dist) && dist.length === this.baselines[key].baseline.length) {
        this.baselines[key].baseline = dist;
      }
    }
  }

  reset() {
    this.events = [];
    this.alerts = [];
  }

  record(sample) {
    this.events.push({
      at: sample.at || new Date().toISOString(),
      scenario: sample.scenario || 'live',
      amountRatio: Number(sample.amountRatio ?? 1),
      behaviorScore: Number(sample.behaviorScore ?? 0),
      graphScore: Number(sample.graphScore ?? 0),
      championScore: Number(sample.championScore ?? 0),
      challengerScore: Number(sample.challengerScore ?? sample.championScore ?? 0),
      challengerDelta: Math.abs(Number(sample.championScore ?? 0) - Number(sample.challengerScore ?? sample.championScore ?? 0)),
      championVerdict: sample.championVerdict,
      challengerVerdict: sample.challengerVerdict,
      truth: sample.truth || 'unknown',
    });
    if (this.events.length > this.maxWindow) this.events.shift();

    const snap = this.summary();
    if (snap.overallStatus === 'DRIFT_ALERT' && this.events.length >= 15) {
      const topFeature = snap.features[0];
      const latestAlert = this.alerts[0];
      if (!latestAlert || (Date.now() - Date.parse(latestAlert.at)) > 3000 || latestAlert.feature !== topFeature.feature) {
        const alert = {
          id: `drift_${Date.now().toString(36)}_${this.alerts.length + 1}`,
          at: new Date().toISOString(),
          feature: topFeature.feature,
          label: topFeature.label,
          psi: topFeature.psi,
          maxPsi: snap.maxPsi,
          windowSize: this.events.length,
          scenario: sample.scenario || 'live',
        };
        this.alerts.unshift(alert);
        if (this.alerts.length > 30) this.alerts.length = 30;
        return { summary: snap, newAlert: alert };
      }
    }
    return { summary: snap, newAlert: null };
  }

  summary() {
    const features = Object.entries(this.baselines).map(([key, cfg]) => {
      const counts = new Array(cfg.baseline.length).fill(0);
      for (const evt of this.events) {
        counts[findBin(evt[key], cfg.bins)]++;
      }
      const { psi, status, actualDist } = computePsi(cfg.baseline, counts);
      return {
        feature: key,
        label: cfg.label,
        psi,
        status,
        binLabels: cfg.binLabels,
        expectedDist: cfg.baseline,
        actualDist,
      };
    }).sort((a, b) => b.psi - a.psi);

    const maxPsi = features.reduce((m, f) => Math.max(m, f.psi), 0);
    const overallStatus = maxPsi >= 0.25 ? 'DRIFT_ALERT' : maxPsi >= 0.10 ? 'MODERATE_SHIFT' : 'STABLE';
    const agreed = this.events.filter(e => e.championVerdict && e.challengerVerdict && e.championVerdict === e.challengerVerdict).length;
    const comparable = this.events.filter(e => e.championVerdict && e.challengerVerdict).length;

    return {
      windowSize: this.events.length,
      minSampleForAlert: 15,
      maxPsi: Math.round(maxPsi * 10000) / 10000,
      overallStatus,
      thresholds: { moderate: 0.10, alert: 0.25 },
      agreementRate: comparable ? Math.round((agreed / comparable) * 1000) / 10 : 100,
      meanAbsDelta: this.events.length
        ? Math.round((this.events.reduce((s, e) => s + e.challengerDelta, 0) / this.events.length) * 10000) / 10000
        : 0,
      features,
      alerts: this.alerts.slice(0, 10),
    };
  }
}

module.exports = { DriftMonitor, computePsi };
