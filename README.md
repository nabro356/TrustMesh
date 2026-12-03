# TrustMesh

**TrustMesh** is an explainable, pre-settlement UPI & DvP fraud-prevention workbench built on **NPCI's DRUNIX** permissioned blockchain and compatible with the **Nfinite UMI** DvP settlement rail.

It evaluates every payment *before* settlement using a compute-aware **Early-Exit AI Cascade**, pairs an interpretable **Explainable Boosting Machine (EBM/GAM)** shadow challenger with a live **PSI Drift Stress Lab**, inspects unstructured payment remarks locally via **Laya System 1 NLP**, and enforces deterministic policy + AI model governance across **4 Go chaincode contracts on DRUNIX**.

![TrustMesh System Flow and DRUNIX Integration](docs/images/trustmesh-system-flow.svg)

> [!NOTE]
> Network accounts, merchants, and 300,000 baseline transfers are synthetic (`SBI`, `HDFC`, `ICICI`, `Axis`). TrustMesh is a pre-settlement prototype and is not connected to live consumer UPI rails. See [ARCHITECTURE.md](ARCHITECTURE.md), [User Guide](docs/USER_GUIDE.md), and [Example Runs](docs/EXAMPLE_RUNS.md).

---

## Table of Contents

1. [Which AI, ML & LLM Powers Each Agent?](#which-ai-ml--llm-powers-each-agent)
2. [How TrustMesh Uses NPCI DRUNIX](#how-trustmesh-uses-npci-drunix)
3. [Technical Architecture](#technical-architecture)
4. [Banking Explainability & Drift Defense](#banking-explainability--drift-defense)
5. [Quick Start & Running the Stack](#quick-start--running-the-stack)
6. [Demo Scenarios & Live UI Captures](#demo-scenarios--live-ui-captures)
7. [Nfinite UMI DvP Settlement Gate](#nfinite-umi-dvp-settlement-gate)
8. [Repository Layout & API Reference](#repository-layout--api-reference)

---

## Which AI, ML & LLM Powers Each Agent?

TrustMesh intentionally keeps **generative token-by-token LLMs completely off the synchronous settlement hot path** (`<5ms` Champion SLA). Each agent uses the lightest model suited to its signal type:

| Agent / Component | Model / Engine Used | Generative LLM? | Execution Mode & Latency | What It Does |
|---|---|---|---|---|
| **1. Transaction Pattern (`tvp`)** | Deterministic additive log-odds (logit) model (`server/agents/transaction-pattern.cjs`) | **No** | Synchronous, CPU (`<1ms`) | Scores `amountRatio` vs. sender baseline (`R06`), 2-min outgoing velocity (`R08`), and off-hours transfers (`R09`). |
| **2. Behavioral Biometric (`behavior`)** | Deterministic additive log-odds model (`server/agents/behavioral-biometric.cjs`) | **No** | Synchronous, CPU (`<1ms`) | Scores unrecognised device (`R01`), recent SIM change (`R02`), impossible travel `>500 km/h` (`R03`), scripted tap timing (`R04`), and multi-account device sharing (`R05`). |
| **3. Graph Network (`graph`)** | 3+ hop DFS cycle detector + 2-layer graph risk propagation (`server/agents/graph-network.cjs`) | **No** | Synchronous, CPU (`<3ms`) | Detects closed cross-bank mule loops (`R07`), receiver fan-in (`R10`), balanced pass-through relays (`R11`), new accounts (`R12`), registry hits (`R13`), and 2-hop neighbor risk (`R14`). |
| **4. Remark NLP (`laya`)** | **Laya System 1** (`convaiinnovations/laya` 421M ModernBERT-large + `laya-multilingual` 322M mmBERT-base) | **No** *(Non-autoregressive encoder, single forward pass)* | **Early-exit** (runs only if a UPI remark exists; `~500ms` warm on CPU) | Classifies English and Hinglish social-engineering payment remarks (fake KYC blocks, utility disconnection threats, refund/collect lures) into `R20_SCAM_TEXT_INTENT`. |
| **5. Shadow ML Challenger (`ebm`)** | **Explainable Boosting Machine (EBM / GAM)** via Microsoft `interpret`, registered in **MLflow Model Repository** (`trustmesh-ebm-challenger@challenger-shadow`) | **No** | Parallel shadow mode in Node (`<0.2ms` lookup tables) | Trained on 7,340 labeled synthetic/borderline rows across 13 features + 6 pairwise interactions; outputs native additive risk contributions alongside the Champion. |
| **6. Analyst Brief (`brief`)** | **Default:** Grounded deterministic synthesizer (`analyst-brief.cjs`)<br>**Optional LLM:** Google **Gemini (`gemini-2.5-flash`)** | **Optional** *(only when `GEMINI_API_KEY` is set, on `HOLD` cases)* | Strictly **advisory** (`advisoryOnly: true`) | Converts verified Reason Codes, Laya tag, and graph facts into a concise analyst memo in the Review Queue. Never decides scores or overrides DRUNIX. |

---

## How TrustMesh Uses NPCI DRUNIX

Rather than treating blockchain as a slow passive log, TrustMesh maps directly onto **DRUNIX's split-peer and distributed storage architecture**:

### 1. Architectural Alignment with DRUNIX
- **Lite Peers vs. Committing Peers:** `TransactionGate:Evaluate` executes during endorsement on stateless, horizontally scalable **Lite Peers** before settlement, keeping **Committing Peers** focused on validated block persistence.
- **KeyDB Transient Store & YugabyteDB State DB:** Local development adapters in `server/storage/` ([keydb.cjs](server/storage/keydb.cjs), [yugabyte-graph.cjs](server/storage/yugabyte-graph.cjs)) mirror DRUNIX's separation between fast private ephemeral profiles (**KeyDB**) and cross-bank relational fraud state (**YugabyteDB**).
- **Mandatory Readback Verification:** In `TRUSTMESH_DRUNIX_MODE=required`, [drunix-client.cjs](server/ledger/drunix-client.cjs) submits the transaction via the DRUNIX `peer` CLI and polls **both** `TransactionGate:ReadDecision` and `AuditTrail:Read` until committed state matches before returning HTTP `200`.

### 2. Four Go Smart Contracts (`chaincode/trustmesh/`)

| Smart Contract | Key Functions | Role in TrustMesh |
|---|---|---|
| **[transaction_gate.go](chaincode/trustmesh/transaction_gate.go)** | `Evaluate`, `ResolveHold`, `ReadDecision` | **On-chain Policy Determinism:** Checks `FraudRegistry` first, independently re-computes `max > 0.85 → BLOCK` and `0.6·max + 0.4·mean > 0.60 → HOLD` across endorsing peers, prevents duplicate `transactionId` replay, and records `policyVersion`, `challengerVersion`, `snapshotHash`, `reasonCodes`, and `resolutionTier`. |
| **[fraud_registry.go](chaincode/trustmesh/fraud_registry.go)** | `Register`, `Check` | **Cross-Bank Consortium Intelligence:** Stores pseudonymous `registry:<hash>` entries shared across banks. When Bank A's mule or analyst-rejected payee is registered, Bank B blocks incoming transfers to that payee before settlement. |
| **[audit_trail.go](chaincode/trustmesh/audit_trail.go)** | `Append`, `Read` | **Regulatory Auditability:** Writes immutable `audit:<txId>` and `audit:<txId>:review` records tagged with `actorOrg` MSP ID and ledger timestamp. |
| **[model_governance.go](chaincode/trustmesh/model_governance.go)** | `RegisterModel`, `RecordDriftEvent`, `PromoteChallenger`, `ReadModel`, `ReadDriftEvent` | **Blockchain-Anchored AI/MRM Governance:** Registers the EBM Challenger's `artifactHash` and PSI threshold (`0.25`), records `DRIFT_ALERT` events immutably when PSI breaches threshold, and governs challenger promotion across participating organizations. |

### 3. DPDP-Safe Privacy & Off-Chain Replay Boundary
- **Zero raw PII on-chain:** Customer/merchant identifiers are SHA-256 hashed (`hmac:` when `TRUSTMESH_HASH_SALT` is configured) before leaving Node.
- **Off-chain snapshot + on-chain hash:** Complete `featureSnapshot` payloads stay off-chain in `data/audit.jsonl`, while DRUNIX stores only `snapshotHash`, `policyVersion`, and `reasonCodes`. Any auditor can run `GET /api/audit/:id/replay` (or click **Replay & Verify** in the UI) to prove the stored features deterministically reproduce both `snapshotHash` and the recorded `verdict`.

---

## Technical Architecture

![TrustMesh Detailed Technical Architecture](docs/images/trustmesh-technical-architecture.svg)

---

## Banking Explainability & Drift Defense

### Built-In Reason Codes (Exact Contributions, No Post-Hoc Approximation)
Because both the Tier 1 Champion agents and the EBM Shadow Challenger are **additive in log-odds space**, every screening decision returns exact signed logit and probability contributions (`R01_NEW_DEVICE`, `R02_SIM_SWAP`, `R03_IMPOSSIBLE_TRAVEL`, `R04_SCRIPTED_INPUT`, `R05_DEVICE_FARM_SHARING`, `R06_AMT_RATIO_HIGH`, `R07_MULE_CYCLE_3HOP`, `R08_HIGH_VELOCITY`, `R09_UNUSUAL_HOUR`, `R10_RECEIVER_FAN_IN`, `R11_PASS_THROUGH_RELAY`, `R12_NEW_PAYEE_ACCOUNT`, `R13_FRAUD_REGISTRY_HIT`, `R14_GRAPH_NEIGHBOR_RISK`, `R15_GRAPH_VELOCITY`, `R20_SCAM_TEXT_INTENT`).

### EBM Shadow Challenger, MLflow Model Repository & PSI Drift Stress Lab
- **MLflow Model Repository (`sqlite:///data/mlflow.db` + `mlruns/`):** [scripts/train_ebm_challenger.py](scripts/train_ebm_challenger.py) logs experiment hyperparameters, evaluation metrics, the serialized `ExplainableBoostingClassifier` model (`trustmesh-ebm-challenger@challenger-shadow`), and the compiled JSON artifact into a local **MLflow Model Registry**—then records the MLflow `runId`, `modelUri`, and SHA-256 `artifactHash` into [ebm-model.json](server/ml/ebm-model.json) and DRUNIX `ModelGovernance:RegisterModel`.
- **Interpretable EBM (`server/ml/ebm-challenger.cjs`):** Trained on 7,340 rows (seeded archetypes + realistic overlapping cases like legitimate new accounts, phone upgrades, festival spending spikes, and aged slow mules). Achieved `rocAuc: 0.9988`, `prAuc: 0.9970`, `f1At50: 0.9667`, `brierScore: 0.0141` on the held-out synthetic split (`Max Python vs JSON lookup diff: 0.00000011`), compiled into `<0.2ms` additive Node lookup tables.
- **Two Built-in Drift Simulations (`POST /api/governance/drift-simulate`):**
  1. **`festival_spike` (Covariate / Data Drift):** Injects 40 legitimate `2.6×–5.5×` merchant purchases; pushes `amountRatio` PSI past `0.25` (`DRIFT_ALERT`) while verifying relative features avoid false positives.
  2. **`slow_mule_split` (Adversarial Concept Drift):** Injects 35 slower, split-amount cross-bank mule transfers designed to probe static `90s` / `0.7` cycle thresholds, comparing Champion vs. EBM Challenger catch rates live.
- **Methodological Honesty:**
  - *Synthetic Training Scope:* The EBM challenger proves the shadow/explainability/PSI pipeline on synthetic archetypes rather than live bank fraud loss data.
  - *Label Lag & Selection Bias:* `ResolveHold` only generates labels on held transactions, while real 1930/chargeback fraud labels arrive days or weeks later—retraining pipelines must correct for both selection bias and label lag.
  - *Adversarial Graph Drift:* Structural graph rules (`90s` window, `min/max >= 0.7`) are harder to evade than raw amount thresholds, **not** immune to drift—fraudsters slow down and split transfers, which is why PSI and shadow challengers monitor them continuously.

---

## Quick Start & Running the Stack

Requires **Node.js 20+** (zero external npm runtime dependencies). Python **3.12+** is only needed if running the optional Laya NLP sidecar or retraining the EBM challenger.

### 1. Local Workbench (UI-only / without DRUNIX peer)

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Environment options:
- `TRUSTMESH_TRANSACTIONS`: `1000`–`500000` (default `300000`).
- `PORT`: server port (default `4173`), `HOST`: bind host (default `127.0.0.1`).
- `TRUSTMESH_HASH_SALT`: optional HMAC secret for DPDP-safe pseudonymization.
- `GEMINI_API_KEY` / `TRUSTMESH_LLM_API_KEY`: optional key enabling Gemini (`gemini-2.5-flash`) advisory narrative polish on `HOLD` briefs.

### 2. Optional: Start Laya System 1 NLP Sidecar

```powershell
npm run laya:serve
```

Runs `server/ml/laya_service.py` on `http://127.0.0.1:4175`, warming both English and multilingual checkpoints at startup. Verified locally on CPU:
- `"FreshMart order 4412"` → `legitimate_commerce` (`scamProbability: 0.2535`, `APPROVE`)
- `"URGENT KYC suspended verify immediately"` → `urgency_or_authority_coercion` (`scamProbability: 0.9928`)
- `"Bijli bill pending aaj raat light kat jayegi turant pay kare"` → `urgency_or_authority_coercion` (`scamProbability: 1.0`)

### 3. Run with a Local DRUNIX Test Network

Deploy `chaincode/trustmesh` (all 4 contracts) to channel `mychannel` under chaincode name `trustmesh`, then start TrustMesh in the Linux/WSL environment that has access to the DRUNIX `peer` CLI:

```bash
TRUSTMESH_DRUNIX_MODE=required \
DRUNIX_TEST_NETWORK=/path/to/drunix-platform/drunix-network/test-network \
DRUNIX_CHANNEL=mychannel \
DRUNIX_CHAINCODE=trustmesh \
npm start
```

The [Yaashu2003/drunix fork](https://github.com/Yaashu2003/drunix) contains a verified GitHub Actions smoke workflow ([run 44453878225](https://github.com/Yaashu2003/drunix/actions/runs/44453878225)) exercising `scripts/drunix-ledger-smoke.sh`.

### 4. Tests & Model Retraining

```powershell
npm test           # 7 end-to-end tests via node:test
npm run ml:export  # Exports labeled features to data/training-features.jsonl
npm run ml:train   # Retrains EBM, logs to MLflow Model Registry, updates ebm-model.json
npm run mlflow:ui  # Opens local MLflow Model Repository UI on http://127.0.0.1:5000
```

---

## Demo Scenarios & Live UI Captures

| Scenario | Sender → Payee | Amount | Signals / Remark | Expected Result |
|---|---|---:|---|---|
| **1. Familiar purchase** | `acc_000001` → `mer_001` | ₹750 | None | **APPROVE** (`TIER_1_FAST_GATE`, ~8% risk) |
| **2. New device & SIM** | `acc_000001` → `mer_001` | ₹1,500 | `newDevice`, `newSim` | **HOLD** (`R01_NEW_DEVICE`, `R02_SIM_SWAP`, Grounded Analyst Brief) |
| **3. Mule-ring transfer** | `mule_01_a` → `mule_01_b` | ₹9,850 | All 4 signals | **BLOCK** (`R07_MULE_CYCLE_3HOP`, added to `FraudRegistry`) |
| **4. Social-engineering note** *(with `laya:serve`)* | `acc_000001` → `mer_001` | ₹750 | Remark: `"URGENT KYC suspended verify immediately"` | **BLOCK** (`TIER_2_LAYA_NLP`, `R20_SCAM_TEXT_INTENT`) |
| **5. Drift & Audit Replay** | **Model & drift** / **Audit trail** tabs | — | Click **Simulate Festival Spike** / **Replay & Verify** | PSI hits `>= 0.25` (`DRIFT_ALERT`); replay verifies chain & `snapshotHash` |

### Scenario 1 — Familiar Merchant Payment · APPROVE
![Website screenshot: familiar merchant purchase approve](docs/images/example-run-1-approve.png)

### Scenario 2 — New Device and SIM · HOLD
![Website screenshot: new device and SIM hold](docs/images/example-run-2-hold.png)

### Scenario 3 — Mule-Ring Transfer · BLOCK
![Website screenshot: mule ring transfer block](docs/images/example-run-3-mule-block.png)

---

## Nfinite UMI DvP Settlement Gate

[umi-client.cjs](server/ledger/umi-client.cjs) adds an **`APPROVE`-only pre-settlement gate** in front of the Nfinite [UMI Playground](https://sandbox.nfinite.in/umi5000/umi-playground):

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
$env:TRUSTMESH_UMI_MODE = 'required'
$env:UMI_API_BASE_URL = 'https://sandbox.nfinite.in/umi5000/umi/v1/org1'
$env:UMI_RISK_PARTY_MAP = '{"org2@wcbdc.in":"acc_000001","org1@wcbdc.in":"acc_000002"}'
npm start
```

1. **Connectivity check (`GET /api/umi/health`):** Confirmed `200 OK` against `https://sandbox.nfinite.in/umi5000/rtsp-sbi/api/v1/health` (`{"org_id":"sbi","status":"ok"}`) when outbound HTTPS is permitted.
2. **Preflight (`POST /api/umi/preflight`):** Parses `InterLedgerContract` `STT3` payloads, extracts `SI13` `paymentAmount`, maps wallet addresses via `UMI_RISK_PARTY_MAP`, and stages **only `APPROVE`** outcomes (`HOLD` pauses for analyst review; `BLOCK` stops before staging).
3. **Explicit Submit (`POST /api/umi/submit`):** Sends the staged request to `POST /ReqSettle/{settlementId}?action=STT3&type={assetType}` with `UseCase-Id`. Copy a complete `ReqSettle` (`STT3`) payload from the UMI Playground API Explorer (synthetic minimal bodies without full Playground settlement legs return `HTTP 400` from UMI validation). HTTP acceptance is asynchronous and recorded as `SUBMITTED`, not final settlement confirmation.

---

## Repository Layout & API Reference

### Repository Layout
- `server.js` — HTTP API, synthetic network initialization, Early-Exit Cascade, DRUNIX/UMI orchestration, and static UI host.
- `server/data-store.cjs` — deterministic 300k-transaction 4-bank network with mule rings, smurfing hubs, device farms, and SIM-swap drops.
- `server/agents/` — `transaction-pattern.cjs`, `behavioral-biometric.cjs`, `graph-network.cjs`, `orchestrator.cjs`, and `reason-codes.cjs`.
- `server/ml/` — `ebm-challenger.cjs`, `ebm-model.json`, `laya_service.py`, and `laya-client.cjs`.
- `server/governance/` — `audit-replay.cjs`, `drift-monitor.cjs`, `drift-simulator.cjs`, and `analyst-brief.cjs`.
- `server/ledger/` — `drunix-client.cjs` and `umi-client.cjs`.
- `server/storage/` — `keydb.cjs` and `yugabyte-graph.cjs` development adapters.
- `chaincode/trustmesh/` — Go smart contracts (`transaction_gate.go`, `fraud_registry.go`, `audit_trail.go`, `model_governance.go`, `models.go`, `main.go`).
- `api/agent.proto` — gRPC inference boundary contract.
- `scripts/` — `export_training_data.cjs`, `train_ebm_challenger.py`, `benchmark_laya.py`, and `drunix-ledger-smoke.sh`.
- `tests/` — `trustmesh.test.js` (`node:test` end-to-end suite).

### API Endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health`, `/api/overview` | `GET` | Service status, dataset counts, policy version, EBM & PSI overview |
| `/api/graph?focus=...&hops=...`, `/api/entities/:id`, `/api/search?q=...` | `GET` | Ego-network subgraph, node inspection, and entity search |
| `/api/transactions/analyze` | `POST` | Run Champion, optional Laya NLP, Shadow EBM, DRUNIX commit, and return Reason Codes + brief |
| `/api/reviews`, `/api/reviews/:id`, `/api/reviews/reject` | `GET` / `POST` | Inspect `HOLD` queue + Analyst Briefs and resolve via `TransactionGate:ResolveHold` |
| `/api/audit`, `/api/audit/:id/replay` | `GET` | Inspect audit log and deterministically replay/verify chain hash, `snapshotHash`, and verdict |
| `/api/governance/overview` | `GET` | Champion vs. EBM Challenger metrics, shape curves, Laya health, and PSI summary |
| `/api/governance/drift-simulate` | `POST` | Run `festival_spike`, `slow_mule_split`, or `reset` PSI drift simulation |
| `/api/governance/register-model` | `POST` | Anchor EBM challenger manifest on DRUNIX `ModelGovernance` |
| `/api/laya/health` | `GET` | Check Laya System 1 NLP sidecar availability and loaded lanes |
| `/api/umi/status`, `/api/umi/health`, `/api/umi/pending`, `/api/umi/records` | `GET` | UMI config, RTSP health check, staged requests, and status history |
| `/api/umi/preflight`, `/api/umi/submit` | `POST` | Pre-screen `ReqSettle` (`STT3`/`SI13`) before explicit UMI submission |
