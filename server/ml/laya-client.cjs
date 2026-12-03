'use strict';

class LayaClient {
  constructor() {
    this.url = (process.env.LAYA_SIDECAR_URL || 'http://127.0.0.1:4175').replace(/\/$/, '');
    this.timeoutMs = Number(process.env.LAYA_TIMEOUT_MS || 8000);
    this.lastHealth = null;
  }

  async health() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    try {
      const res = await fetch(`${this.url}/health`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.lastHealth = { reachable: true, url: this.url, ...data };
      return this.lastHealth;
    } catch (error) {
      this.lastHealth = { reachable: false, url: this.url, error: error.message };
      return this.lastHealth;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Early-exit wrapper: Laya runs only when remark text is present (or explicitly forced).
   * Returns honest status if the Python sidecar is not running.
   */
  async analyzeRemark({ remark, amountInr, payeeType, channel = 'UPI' }) {
    const text = String(remark || '').trim();
    if (!text) {
      return {
        used: false,
        skippedReason: 'No payment remark/collect note; early-exit bypassed Laya.',
        intent: null,
        scamProbability: 0,
        logitDelta: 0,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.url}/analyze-remark`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ remark: text, amountInr, payeeType, channel }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const data = await res.json();
      const prob = Math.max(0, Math.min(0.999, Number(data.scamProbability || 0)));
      // Convert calibrated scam probability into bounded log-odds risk contribution:
      // 0 for benign remarks (<0.50), HOLD band around 0.50-0.80, BLOCK veto >= 0.85
      const isScamIntent = data.intent && data.intent !== 'legitimate_commerce';
      const effectiveProb = isScamIntent ? Math.max(prob, 0.55) : prob;
      const logitDelta = effectiveProb >= 0.5 ? Math.round((4.4 + (effectiveProb - 0.5) * 1.15) * 1000) / 1000 : 0;

      return {
        used: true,
        available: true,
        provider: data.provider || 'Laya System 1',
        model: data.model || 'multilingual',
        lang: data.lang || null,
        intent: data.intent,
        intentProbs: data.intentProbs || {},
        scamProbability: prob,
        logitDelta,
        latencyMs: data.latencyMs,
      };
    } catch (error) {
      return {
        used: false,
        available: false,
        error: `Laya sidecar unreachable at ${this.url} (${error.name === 'AbortError' ? 'timeout' : error.message})`,
        intent: null,
        scamProbability: 0,
        logitDelta: 0,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

module.exports = { LayaClient };
