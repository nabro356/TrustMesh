'use strict';

const { attributeAdditiveLogit } = require('./reason-codes.cjs');

function scoreGraph(tx, S, cfg, { WIN, sigmoid, logit, devCount, graphStore }) {
  const reasons = [], from = tx.from, to = tx.to;
  const und = new Map(), out = new Map(), amountByEdge = new Map();
  const add = (map, a, b) => { if (!map.has(a)) map.set(a, new Set()); map.get(a).add(b); };
  const eligible = edge => cfg.share || S.nodes.get(edge.a).bank === S.nodes.get(edge.b).bank;
  const existing = graphStore
    ? graphStore.recentEdges(S.now, WIN, eligible)
    : S.edges.filter(edge => !edge.ghost && S.now - edge.t < WIN).filter(eligible);
  const edges = existing.concat([{ a: from, b: to, amt: tx.amt, t: S.now, id: -1, hyp: true }]);
  edges.forEach(edge => { add(und, edge.a, edge.b); add(und, edge.b, edge.a); add(out, edge.a, edge.b); amountByEdge.set(`${edge.a}>${edge.b}`, edge.amt); });
  S.links.forEach(link => {
    const a = S.nodes.get(link.a), b = S.nodes.get(link.b);
    if (link.kind !== 'dev' || (!cfg.share && a.bank !== b.bank)) return;
    add(und, link.a, link.b); add(und, link.b, link.a);
  });

  let cycle = null;
  (function walk(current, path) {
    if (cycle || path.length > 4) return;
    (out.get(current) || []).forEach(next => {
      if (cycle) return;
      if (next === from) {
        const loop = [from].concat(path, [from]);
        const amounts = [];
        for (let i = 0; i < loop.length - 1; i++) amounts.push(amountByEdge.get(`${loop[i]}>${loop[i + 1]}`));
        if (path.length + 1 >= 3 && Math.min(...amounts) / Math.max(...amounts) >= 0.7) cycle = path.concat([next]);
        return;
      }
      if (!path.includes(next)) walk(next, path.concat([next]));
    });
  })(to, [to]);
  const cycleNodes = new Set(cycle ? cycle.concat([from]) : []);
  S.m.yb += cycle ? 3 : 2;

  const statsMemo = new Map();
  const stats = id => {
    if (statsMemo.has(id)) return statsMemo.get(id);
    let inSum = 0, outSum = 0, inCount = 0, outCount = 0;
    const senders = new Set();
    edges.forEach(edge => {
      if (edge.b === id) { inSum += edge.amt; inCount++; senders.add(edge.a); }
      if (edge.a === id) { outSum += edge.amt; outCount++; }
    });
    const res = { inSum, outSum, inCount, outCount, fanIn: senders.size };
    statsMemo.set(id, res);
    return res;
  };

  const ownBreakdown = id => {
    const node = S.nodes.get(id);
    if (!node) return { intercept: -3.47, terms: [], score: 0.03 };
    if (node.type === 'dev') {
      const shareRatio = Math.min((devCount(id, node.bank) - 1) / 4, 1);
      const terms = [
        { code: 'R05_DEVICE_FARM_SHARING', agent: 'graph', logitDelta: 4 * shareRatio, detail: `Device shared across ${devCount(id, node.bank)} accounts` },
        ...(cycleNodes.has(id) ? [{ code: 'R07_MULE_CYCLE_3HOP', agent: 'graph', logitDelta: 2, detail: 'Device participates in closed-loop payment cycle' }] : []),
      ];
      const attr = attributeAdditiveLogit(-3, terms);
      return { intercept: -3, terms, score: attr.finalScore };
    }
    if (node.type === 'merch') {
      const terms = cycleNodes.has(id)
        ? [{ code: 'R07_MULE_CYCLE_3HOP', agent: 'graph', logitDelta: 2, detail: 'Merchant node participates in closed-loop payment cycle' }]
        : [];
      const attr = attributeAdditiveLogit(-3.3, terms);
      return { intercept: -3.3, terms, score: attr.finalScore };
    }

    const s = stats(id);
    const passThrough = s.inCount && s.outCount ? Math.min(s.inSum, s.outSum) / Math.max(s.inSum, s.outSum) : 0;
    const newAccount = node.age < 30 ? 1 : 0;
    const velocity = Math.min(s.outCount / 6, 1);
    const devShared = devCount(node.homeDev, node.bank);
    const deviceRisk = Math.min(Math.max(devShared - 1, 0) / 6, 1);
    const fanIn = Math.min(s.fanIn / 10, 1.4);
    const terms = [
      { code: 'R11_PASS_THROUGH_RELAY', agent: 'graph', logitDelta: 2.4 * passThrough, detail: `${node.label} pass-through ratio ${(passThrough * 100).toFixed(0)}% in ${WIN}s` },
      { code: 'R12_NEW_PAYEE_ACCOUNT', agent: 'graph', logitDelta: 1.5 * newAccount, detail: `${node.label} account age ${Math.round(node.age)} days (< 30 days)` },
      { code: 'R15_GRAPH_VELOCITY', agent: 'graph', logitDelta: 1.2 * velocity, detail: `${s.outCount} outgoing graph edges in ${WIN}s window` },
      { code: 'R05_DEVICE_FARM_SHARING', agent: 'graph', logitDelta: 1.8 * deviceRisk, detail: `${node.label} home device shared across ${devShared} accounts` },
      { code: 'R10_RECEIVER_FAN_IN', agent: 'graph', logitDelta: 3 * fanIn, detail: `${s.fanIn} distinct senders in ${WIN}s window` },
      ...(node.bl ? [{ code: 'R13_FRAUD_REGISTRY_HIT', agent: 'graph', logitDelta: 3, detail: `${node.label} flagged on shared registry` }] : []),
      ...(cycleNodes.has(id) ? [{ code: 'R07_MULE_CYCLE_3HOP', agent: 'graph', logitDelta: 2, detail: `Closed ${cycle.length}-hop payment cycle detected` }] : []),
    ];
    const attr = attributeAdditiveLogit(-3.1, terms);
    return { intercept: -3.1, terms, score: attr.finalScore };
  };

  const ownMemo = new Map();
  const ownRisk = id => {
    if (ownMemo.has(id)) return ownMemo.get(id);
    const score = ownBreakdown(id).score;
    ownMemo.set(id, score);
    return score;
  };
  const neighbors = id => {
    const node = S.nodes.get(id), linked = und.get(id);
    if (!linked || !node) return [];
    return [...linked].filter(other => cfg.share || S.nodes.get(other).bank === node.bank);
  };
  const propagateWithEvidence = previous => {
    const memo = new Map();
    const evMemo = new Map();
    const fn = id => {
      if (memo.has(id)) return memo.get(id);
      const adjacent = neighbors(id);
      const evidence = adjacent.length
        ? adjacent.reduce((sum, neighbor) => sum + Math.max(0, logit(previous(neighbor)) + 1), 0) / adjacent.length
        : 0;
      const result = sigmoid(logit(previous(id)) + 0.12 * evidence);
      memo.set(id, result);
      evMemo.set(id, evidence);
      return result;
    };
    fn.evidenceOf = id => { fn(id); return evMemo.get(id) || 0; };
    return fn;
  };
  const layer1 = propagateWithEvidence(ownRisk);
  const layer2 = propagateWithEvidence(layer1);
  const fromRisk = layer2(from), toRisk = layer2(to);
  const score = cfg.graph ? Math.max(fromRisk, toRisk) : 0;

  const dominantId = fromRisk >= toRisk ? from : to;
  const domBase = ownBreakdown(dominantId);
  const propDelta = (0.12 * layer1.evidenceOf(dominantId)) + (0.12 * layer2.evidenceOf(dominantId));
  const attribution = attributeAdditiveLogit(domBase.intercept, [
    ...domBase.terms,
    ...(propDelta > 0.01 ? [{ code: 'R14_GRAPH_NEIGHBOR_RISK', agent: 'graph', logitDelta: propDelta, detail: `Two-hop neighborhood risk propagation onto ${S.nodes.get(dominantId)?.label || dominantId}` }] : []),
  ]);

  if (cycle) {
    const names = [from].concat(cycle).slice(0, 5).map(id => S.nodes.get(id).label);
    const banks = new Set([from].concat(cycle).map(id => S.nodes.get(id).bank));
    reasons.push(`Closed ${cycle.length}-hop loop ${names.join('→')} across ${banks.size} banks`);
  }
  const receiverStats = stats(to), receiver = S.nodes.get(to);
  if (receiverStats.fanIn >= 6 && receiver.type === 'acct') reasons.push(`Receiver fan-in: ${receiverStats.fanIn} distinct senders in ${WIN}s`);
  const receiverDevices = devCount(receiver.homeDev, receiver.bank);
  if (receiverDevices >= 3) reasons.push(`Receiver device shared by ${receiverDevices} accounts`);
  const senderStats = stats(from);
  const senderPassThrough = senderStats.inCount && senderStats.outCount ? Math.min(senderStats.inSum, senderStats.outSum) / Math.max(senderStats.inSum, senderStats.outSum) : 0;
  if (senderPassThrough > 0.85) reasons.push('Pass-through: funds relayed within seconds');
  if (receiver.age < 30 && tx.amt >= 1500 && receiver.type === 'acct') reasons.push('Payee is a days-old account');

  const subgraph = new Set([from, to]);
  (cycle || []).forEach(id => subgraph.add(id));
  [from, to].forEach(id => neighbors(id).slice(0, 8).forEach(id => subgraph.add(id)));
  [...subgraph].slice(0, 40).forEach(id => {
    if (S.nodes.get(id)?.type !== 'dev') neighbors(id).slice(0, 3).forEach(other => { if (subgraph.size < 26) subgraph.add(other); });
  });
  const evidenceNodes = [...subgraph].slice(0, 26), messagePassing = {};
  evidenceNodes.forEach(id => { messagePassing[id] = [ownRisk(id), layer1(id), layer2(id)]; });

  return {
    score,
    fromRisk,
    toRisk,
    dominantNode: dominantId,
    reasons,
    attribution,
    features: {
      cycleLength: cycle ? cycle.length : 0,
      senderPassThrough: Math.round(senderPassThrough * 1000) / 1000,
      senderOutCount: senderStats.outCount,
      receiverFanIn: receiverStats.fanIn,
      receiverAgeDays: Math.round(receiver.age ?? 365),
      receiverDeviceCount: receiverDevices,
      crossBank: S.nodes.get(from)?.bank !== receiver?.bank ? 1 : 0,
    },
    messagePassing,
    cycle: cycle ? [from].concat(cycle) : null,
    subgraph: evidenceNodes,
    layer0: [ownRisk(from), ownRisk(to)],
    layer1: [layer1(from), layer1(to)],
    layer2: [fromRisk, toRisk],
    queryCount: cycle ? 3 : 2,
  };
}

module.exports = { scoreGraph };
