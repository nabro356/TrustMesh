# TrustMesh

**TrustMesh** is a pre-settlement, explainable multi-agent fraud prevention platform built for **NPCI's DRUNIX** permissioned ledger and interoperable with **Nfinite UMI** DvP settlement rails.

Rather than blocking payments post-settlement or relying on opaque black-box alerts, TrustMesh implements a **compute-aware, SOTA 3-tier AI Cascade** backed by **MLflow**, **Laya System 1**, **Microsoft Interpret EBM**, and **4 Go smart contracts on DRUNIX**:

- **Sub-5ms Tier 1 Multi-Agent Scoring** across Transaction Velocity/Pattern, Behavioral Biometrics, and Cross-Bank Graph Topology with native mathematical Reason Codes (`R01`–`R15`).
- **Laya System 1 Multilingual NLP** (`ModernBERT-large` + `mmBERT-base`) running locally in a single non-autoregressive pass to detect English & Hinglish social-engineering lures (`R20_SCAM_TEXT_INTENT`) via an early-exit funnel.
- **Interpretable EBM (GAM) Shadow Challenger + MLflow Model Repository** (`trustmesh-ebm-challenger@challenger-shadow`) with live **PSI Drift Monitoring**, Covariate/Adversarial Stress Simulations, and sub-millisecond compiled lookup inference.
- **Grounded Tier 3 Analyst Copilot** synthesizing verified agent evidence, graph facts, and Laya classifications into concise investigation briefs on `HOLD` items.
- **DRUNIX 4-Contract Governance & DPDP Privacy Boundary** (`TransactionGate`, `FraudRegistry`, `AuditTrail`, `ModelGovernance`) keeping raw features off-chain while anchoring cryptographic hashes, reason codes, and deterministic replay proofs on-chain.

![TrustMesh System Flow and DRUNIX Integration](docs/images/trustmesh-system-flow.svg)

> [!NOTE]
> Network accounts, merchants, and 300,000 baseline transfers are synthetic (`SBI`, `HDFC`, `ICICI`, `Axis`) for safe local & DRUNIX sandbox execution. See [ARCHITECTURE.md](ARCHITECTURE.md), [User Guide](docs/USER_GUIDE.md), and [Example Runs](docs/EXAMPLE_RUNS.md).

---

## Table of Contents

1. [SOTA Multi-Tier AI & ML Stack](#sota-multi-tier-ai--ml-stack)
2. [How TrustMesh Uses NPCI DRUNIX](#how-trustmesh-uses-npci-drunix)
3. [Technical Architecture](#technical-architecture)
4. [Explainability, MLflow Registry & Drift Defense](#explainability-mlflow-registry--drift-defense)
5. [Quick Start & Running the Stack](#quick-start--running-the-stack)
6. [Demo Scenarios & Live UI Captures](#demo-scenarios--live-ui-captures)
7. [Nfinite UMI DvP Settlement Gate](#nfinite-umi-dvp-settlement-gate)
8. [Repository Layout & API Reference](#repository-layout--api-reference)

---

## SOTA Multi-Tier AI & ML Stack

TrustMesh combines **deterministic real-time risk agents**, **non-autoregressive System 1 transformers**, **glassbox Generalized Additive Models (EBM)**, and **grounded generative reasoning** in an early-exit cascade engineered for sub-50ms payment SLAs:

| Layer / Agent | Model & Architecture | Execution Tier & Latency | Core Signal Coverage |
|---|---|---|---|
| **1. Transaction Pattern Agent (`tvp`)** | Calibrated additive log-odds scorer ([transaction-pattern.cjs](server/agents/transaction-pattern.cjs)) | **Tier 1 · Hot Path** (`<1ms` CPU) | Rolling user-relative `amountRatio` (`R06`), 2-min outgoing velocity burst (`R08`), off-hours transfers (`R09`). |
| **2. Behavioral Biometric Agent (`behavior`)** | Calibrated additive log-odds scorer ([behavioral-biometric.cjs](server/agents/behavioral-biometric.cjs)) | **Tier 1 · Hot Path** (`<1ms` CPU) | Unrecognised device (`R01`), recent SIM swap (`R02`), impossible geolocation speed `>500 km/h` (`R03`), scripted tap timing (`R04`), device-farm sharing (`R05`). |
| **3. Graph Network Agent (`graph`)** | 3+ hop DFS cycle detector + 2-layer message-passing graph engine ([graph-network.cjs](server/agents/graph-network.cjs)) | **Tier 1 · Hot Path** (`<3ms` CPU) | Cross-bank closed loops (`R07`), high sender fan-in (`R10`), balanced pass-through relays (`R11`), new accounts (`R12`), registry hits (`R13`), 2-hop neighbor propagation (`R14`). |
| **4. Remark NLP Agent (`laya`)** | **Laya System 1** (`convaiinnovations/laya` ModernBERT-large 421M + `laya-multilingual` mmBERT-base 322M) via FastAPI sidecar ([laya_service.py](server/ml/laya_service.py)) | **Tier 2 · Early-Exit** (invoked when UPI remark text is present; `~500ms` warm CPU) | Single-pass classification of English & Hinglish social-engineering scams (fake KYC warnings, utility disconnection threats, refund/collect lures) into `R20_SCAM_TEXT_INTENT`. |
| **5. Shadow ML Challenger (`ebm`)** | **Explainable Boosting Machine (EBM / GAM)** via Microsoft `interpret`, versioned in **MLflow Model Repository** ([train_ebm_challenger.py](scripts/train_ebm_challenger.py)) | **Parallel Shadow Mode** (`<0.2ms` compiled Node lookup) | 13 behavioral/graph features + 6 pairwise interactions (`trustmesh-ebm-challenger@challenger-shadow`) delivering native additive feature shape curves. |
| **6. Analyst Copilot (`brief`)** | Grounded synthesis engine + **Google Gemini (`gemini-2.5-flash`)** executive summarizer ([analyst-brief.cjs](server/governance/analyst-brief.cjs)) | **Tier 3 · Async Review** (`advisoryOnly: true` on `HOLD`) | Translates verified Reason Codes, Laya intent tags, and 2-hop graph context into concise analyst briefs in the Review Queue. |

---

## How TrustMesh Uses NPCI DRUNIX

TrustMesh leverages **DRUNIX's split-peer consensus and distributed data stack** as an active enforcement, privacy, and AI governance layer:

### 1. Alignment with DRUNIX Core Primitives
- **Lite Peers vs. Committing Peers:** `TransactionGate:Evaluate` executes during endorsement across horizontally scalable stateless **Lite Peers** *before* settlement, keeping **Committing Peers** focused on validated state commitment.
- **KeyDB Transient Store & YugabyteDB State DB:** Local development stores in `server/storage/` ([keydb.cjs](server/storage/keydb.cjs), [yugabyte-graph.cjs](server/storage/yugabyte-graph.cjs)) mirror DRUNIX's private bank-scoped **KeyDB** profile cache and distributed SQL **YugabyteDB** graph queries.
- **End-to-End Readback Verification:** In `TRUSTMESH_DRUNIX_MODE=required`, [drunix-client.cjs](server/ledger/drunix-client.cjs) submits transactions via the DRUNIX `peer` CLI and verifies committed readback from **both** `TransactionGate:ReadDecision` and `AuditTrail:Read` before confirming clearance.

### 2. Four Go Smart Contracts (`chaincode/trustmesh/`)

| Smart Contract | Key Functions | Role in TrustMesh |
|---|---|---|
| **[transaction_gate.go](chaincode/trustmesh/transaction_gate.go)** | `Evaluate`, `ResolveHold`, `ReadDecision` | **Deterministic On-Chain Policy Gate:** Checks `FraudRegistry` pre-emptively, re-verifies `max > 0.85 → BLOCK` and `0.6·max + 0.4·mean > 0.60 → HOLD` across endorsing peers, blocks replay via duplicate ID checks, and persists `policyVersion`, `challengerVersion`, `snapshotHash`, `reasonCodes`, and `resolutionTier`. |
| **[fraud_registry.go](chaincode/trustmesh/fraud_registry.go)** | `Register`, `Check` | **Cross-Bank Consortium Blocklist:** Stores pseudonymous `registry:<hash>` entries shared across participating institutions so mules caught by Bank A are blocked pre-settlement at Bank B. |
| **[audit_trail.go](chaincode/trustmesh/audit_trail.go)** | `Append`, `Read` | **Immutable Regulatory Audit:** Records `audit:<txId>` and `audit:<txId>:review` entries stamped with `actorOrg` MSP identity and ledger consensus time. |
| **[model_governance.go](chaincode/trustmesh/model_governance.go)** | `RegisterModel`, `RecordDriftEvent`, `PromoteChallenger`, `ReadModel`, `ReadDriftEvent` | **On-Chain AI & MRM Governance:** Anchors the MLflow `modelUri`, `runId`, and SHA-256 `artifactHash`, logs PSI drift breaches (`PSI >= 0.25`) immutably, and tracks audited challenger-to-champion promotions. |

### 3. DPDP-Safe Privacy & Cryptographic Replay
- **Zero raw PII on-chain:** Sender and payee identifiers are hashed (SHA-256 or keyed HMAC-SHA-256 via `TRUSTMESH_HASH_SALT`) before reaching DRUNIX.
- **Off-chain Snapshot + On-chain Proof:** Full `featureSnapshot` payloads remain off-chain in `data/audit.jsonl`, while DRUNIX stores only `snapshotHash`, `policyVersion`, and `reasonCodes`. Any past transaction can be verified via `GET /api/audit/:id/replay` (**Replay & Verify** in the UI) to prove exact hash-chain and verdict reproducibility.

---

## Technical Architecture

![TrustMesh Detailed Technical Architecture](docs/images/trustmesh-technical-architecture.svg)

---

## Explainability, MLflow Registry & Drift Defense

### Built-In Additive Reason Codes (`R01`–`R20`)
Every Champion and EBM Challenger evaluation is natively additive in log-odds space, returning exact signed logit and probability attributions (`baselineScore + Σ probDelta === finalScore`) across canonical banking reason codes (`R01_NEW_DEVICE` through `R20_SCAM_TEXT_INTENT`) without post-hoc approximation variance.

### MLflow Model Repository & EBM Shadow Challenger
- **Local MLflow Model Registry (`sqlite:///data/mlflow.db` + `mlruns/`):** [scripts/train_ebm_challenger.py](scripts/train_ebm_challenger.py) tracks hyperparameters, test metrics, the serialized `ExplainableBoostingClassifier` (`trustmesh-ebm-challenger@challenger-shadow`), and the compiled JSON artifact, linking the MLflow `runId` and `modelUri` directly to [ebm-model.json](server/ml/ebm-model.json) and DRUNIX `ModelGovernance`.
- **Synthetic Benchmark Metrics:** Trained across 7,340 stratified rows (seeded 4-bank archetypes + overlapping borderline cohorts including new accounts, phone upgrades, festival spend spikes, and aged slow mules): `rocAuc: 0.9988`, `prAuc: 0.9970`, `f1At50: 0.9667`, `brierScore: 0.0141`, compiled to `<0.2ms` Node lookup tables (`0.00000011` max diff vs. Python).

### Live PSI Drift Monitor & Governance Controls
- **Rolling PSI Tracking:** Monitors Population Stability Index across `amountRatio`, `behaviorScore`, `graphScore`, and Champion-vs-Challenger score divergence (`<0.10` Stable · `0.10–0.25` Moderate Shift · `>=0.25` Drift Alert).
- **Interactive Stress Lab (`POST /api/governance/drift-simulate`):**
  1. **`festival_spike` (Covariate Drift):** Simulates 40 legitimate `2.6×–5.5×` merchant purchases, driving `amountRatio` PSI past `0.25` (`DRIFT_ALERT`) while demonstrating user-normalized false-positive resilience.
  2. **`slow_mule_split` (Adversarial Concept Drift):** Simulates 35 slower, split-amount cross-bank mule transfers designed to probe static `90s` / `0.7` loop thresholds, comparing Champion vs. EBM Challenger detection live.
- **Selection-Bias & Label-Lag Aware MLOps:** Retraining pipelines pair `ResolveHold` analyst decisions with delayed 1930/chargeback outcomes while guarding against hold-queue selection bias before shadow-to-champion promotion on DRUNIX.

---

## Quick Start & Running the Stack

Requires **Node.js 20+** (the core workbench uses zero external npm runtime dependencies). Python **3.12+** is used for the Laya NLP sidecar, EBM training, and MLflow UI.

### 1. Start the TrustMesh Workbench (Local / UI Mode)

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Optional environment variables:
- `TRUSTMESH_TRANSACTIONS`: `1000`–`500000` (default `300000`).
- `PORT` / `HOST`: bind settings (defaults `4173` / `127.0.0.1`).
- `TRUSTMESH_HASH_SALT`: HMAC key for DPDP-aligned pseudonymization.
- `GEMINI_API_KEY` / `TRUSTMESH_LLM_API_KEY`: enables Gemini (`gemini-2.5-flash`) executive summaries for `HOLD` analyst briefs.

### 2. Start the Laya System 1 NLP Sidecar

```powershell
npm run laya:serve
```

Serves `server/ml/laya_service.py` on `http://127.0.0.1:4175`, warming both English and multilingual Laya checkpoints at startup. Verified locally on CPU:
- `"FreshMart order 4412"` → `legitimate_commerce` (`scamProbability: 0.2535`, `APPROVE`)
- `"URGENT KYC suspended verify immediately"` → `urgency_or_authority_coercion` (`scamProbability: 0.9928`, `BLOCK`)
- `"Bijli bill pending aaj raat light kat jayegi turant pay kare"` → `urgency_or_authority_coercion` (`scamProbability: 1.0`, `BLOCK`)

### 3. Run with a Local DRUNIX Test Network

Deploy `chaincode/trustmesh` (all 4 contracts) to channel `mychannel` under chaincode name `trustmesh`, then start TrustMesh from the Linux/WSL environment with DRUNIX `peer` CLI access:

```bash
TRUSTMESH_DRUNIX_MODE=required \
DRUNIX_TEST_NETWORK=/path/to/drunix-platform/drunix-network/test-network \
DRUNIX_CHANNEL=mychannel \
DRUNIX_CHAINCODE=trustmesh \
npm start
```

The [Yaashu2003/drunix fork](https://github.com/Yaashu2003/drunix) includes a verified GitHub Actions smoke workflow ([run 44453878225](https://github.com/Yaashu2003/drunix/actions/runs/44453878225)) exercising `scripts/drunix-ledger-smoke.sh`.

### 4. Tests, Training & MLflow Model Repository UI

```powershell
npm test           # Runs 7 end-to-end tests via node:test
npm run ml:export  # Exports labeled features to data/training-features.jsonl
npm run ml:train   # Trains EBM, logs to MLflow Model Registry, updates ebm-model.json
npm run mlflow:ui  # Opens MLflow Model Repository UI at http://127.0.0.1:5000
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

[umi-client.cjs](server/ledger/umi-client.cjs) implements an **`APPROVE`-only pre-settlement gate** for the Nfinite [UMI Playground](https://sandbox.nfinite.in/umi5000/umi-playground):

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
$env:TRUSTMESH_UMI_MODE = 'required'
$env:UMI_API_BASE_URL = 'https://sandbox.nfinite.in/umi5000/umi/v1/org1'
$env:UMI_RISK_PARTY_MAP = '{"org2@wcbdc.in":"acc_000001","org1@wcbdc.in":"acc_000002"}'
npm start
```

1. **Health Verification (`GET /api/umi/health`):** Returns `200 OK` against `https://sandbox.nfinite.in/umi5000/rtsp-sbi/api/v1/health` (`{"org_id":"sbi","status":"ok"}`) when outbound HTTPS is permitted.
2. **Preflight Screening (`POST /api/umi/preflight`):** Validates `InterLedgerContract` `STT3` payloads, extracts `SI13` `paymentAmount`, maps wallet addresses via `UMI_RISK_PARTY_MAP`, and stages **only `APPROVE`** outcomes (`HOLD` pauses for analyst review; `BLOCK` stops before staging).
3. **Explicit Submission (`POST /api/umi/submit`):** Dispatches staged requests to `POST /ReqSettle/{settlementId}?action=STT3&type={assetType}` with `UseCase-Id` using a valid `ReqSettle` (`STT3`) JSON body from the UMI Playground API Explorer.

---

## Repository Layout & API Reference

### Repository Layout
- `server.js` — HTTP API, synthetic network initialization, Early-Exit Cascade, DRUNIX/UMI orchestration, and static UI host.
- `server/data-store.cjs` — deterministic 300k-transaction 4-bank network with mule rings, smurfing hubs, device farms, and SIM-swap drops.
- `server/agents/` — `transaction-pattern.cjs`, `behavioral-biometric.cjs`, `graph-network.cjs`, `orchestrator.cjs`, and `reason-codes.cjs`.
- `server/ml/` — `ebm-challenger.cjs`, `ebm-model.json`, `laya_service.py`, and `laya-client.cjs`.
- `server/governance/` — `audit-replay.cjs`, `drift-monitor.cjs`, `drift-simulator.cjs`, and `analyst-brief.cjs`.
- `server/ledger/` — `drunix-client.cjs` and `umi-client.cjs`.
- `server/storage/` — `keydb.cjs` and `yugabyte-graph.cjs` adapters.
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
| `/api/governance/overview` | `GET` | Champion vs. EBM Challenger metrics, MLflow lineage, shape curves, Laya health, and PSI summary |
| `/api/governance/drift-simulate` | `POST` | Run `festival_spike`, `slow_mule_split`, or `reset` PSI drift simulation |
| `/api/governance/register-model` | `POST` | Anchor EBM challenger & MLflow manifest on DRUNIX `ModelGovernance` |
| `/api/laya/health` | `GET` | Check Laya System 1 NLP sidecar availability and loaded lanes |
| `/api/umi/status`, `/api/umi/health`, `/api/umi/pending`, `/api/umi/records` | `GET` | UMI config, RTSP health check, staged requests, and status history |
| `/api/umi/preflight`, `/api/umi/submit` | `POST` | Pre-screen `ReqSettle` (`STT3`/`SI13`) before explicit UMI submission |
