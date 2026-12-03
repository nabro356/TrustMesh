'use strict';

function buildDeterministicBrief(result) {
  const codes = result.reasonCodes || [];
  const topDrivers = codes.slice(0, 3);
  const { tvp, behavior, graph } = result.agents || {};

  const highDrivers = topDrivers.map(c => `${c.code} (${c.title}, +${c.logitDelta.toFixed(2)} logit)`);
  const lowChannels = [];
  if ((tvp?.score ?? 1) < 0.25) lowChannels.push(`Transaction Pattern is normal (${Math.round((tvp.score || 0) * 100)}%)`);
  if ((behavior?.score ?? 1) < 0.25) lowChannels.push(`Behavioral profile is normal (${Math.round((behavior.score || 0) * 100)}%)`);
  if ((graph?.score ?? 1) < 0.25) lowChannels.push(`Graph neighborhood shows no mule ring (${Math.round((graph.score || 0) * 100)}%)`);

  const hasSimOrDevice = codes.some(c => c.code === 'R01_NEW_DEVICE' || c.code === 'R02_SIM_SWAP');
  const hasMuleGraph = codes.some(c => ['R07_MULE_CYCLE_3HOP', 'R10_RECEIVER_FAN_IN', 'R11_PASS_THROUGH_RELAY'].includes(c.code));
  const hasScamText = codes.some(c => c.code === 'R20_SCAM_TEXT_INTENT');

  let recommendation = 'Manual review before release.';
  if (result.verdict === 'BLOCK') {
    recommendation = hasMuleGraph
      ? 'Keep BLOCKED and propagate payee hash to DRUNIX FraudRegistry.'
      : 'Keep BLOCKED due to high-confidence risk veto (> 0.85).';
  } else if (result.verdict === 'HOLD') {
    if (hasScamText) {
      recommendation = 'Likely social-engineering lure in payment note. Warn customer with cooling-off prompt before allowing.';
    } else if (hasSimOrDevice && !hasMuleGraph && (tvp?.score ?? 0) < 0.35) {
      recommendation = 'Conflicting signals: device/SIM change on a routine amount/payee. Trigger out-of-band OTP or customer callback.';
    } else {
      recommendation = 'Escalate to fraud analyst; verify sender identity and payee relationship before ResolveHold.';
    }
  } else {
    recommendation = 'Low combined risk across all agents; safe to settle.';
  }

  const challengerNote = result.challenger
    ? `EBM Challenger (${result.challenger.modelVersion}) scored ${Math.round(result.challenger.score * 100)}% (${result.challenger.verdict}).`
    : null;

  const layaNote = result.laya?.used
    ? `Laya NLP classified remark as "${result.laya.intent}" (${Math.round((result.laya.scamProbability || 0) * 100)}% scam confidence).`
    : null;

  return {
    advisoryOnly: true,
    source: 'grounded-deterministic-synthesizer',
    headline: `${result.verdict}: ₹${Number(result.amount || 0).toLocaleString('en-IN')} from ${result.fromLabel || result.from} to ${result.toLabel || result.to}`,
    primaryDrivers: highDrivers,
    mitigatingFactors: lowChannels,
    challengerNote,
    layaNote,
    recommendation,
    generatedAt: new Date().toISOString(),
  };
}

async function maybePolishBriefWithLlm(brief, result) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.TRUSTMESH_LLM_API_KEY;
  if (!apiKey || result.verdict !== 'HOLD') return brief;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.TRUSTMESH_LLM_MODEL || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = [
    'You are a bank fraud operations copilot. Summarize ONLY the verified facts below in 2 concise sentences for an analyst reviewing a HELD UPI payment.',
    'Do not invent facts, scores, or policy rules.',
    JSON.stringify({
      verdict: result.verdict,
      amount: result.amount,
      reasonCodes: (result.reasonCodes || []).slice(0, 4),
      mitigatingFactors: brief.mitigatingFactors,
      layaNote: brief.layaNote,
      challengerNote: brief.challengerNote,
    }),
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: controller.signal,
    });
    if (!response.ok) return brief;
    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return brief;
    return {
      ...brief,
      source: 'grounded-llm-advisory',
      narrative: text,
    };
  } catch {
    return brief;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { buildDeterministicBrief, maybePolishBriefWithLlm };
