# TrustMesh

### Pre-Settlement, Explainable Multi-Agent Fraud Prevention for UPI & DvP Rails — Powered by NPCI DRUNIX

**TrustMesh stops digital payment fraud *before* money leaves the account.** It fuses a **sub-5ms multi-agent risk cascade**, **Laya System 1 multilingual NLP**, an **MLflow-tracked Explainable Boosting Machine (EBM)** shadow challenger with live **PSI drift defense**, and **4 Go smart contracts on NPCI DRUNIX**—delivering cross-bank fraud intelligence, cryptographic audit replay, and zero raw PII on-chain.

---

## 1. The Pain Point

India processes **20+ billion real-time UPI transactions a month**, yet existing fraud defenses break down across four structural gaps:

1. **Reactive Post-Settlement Detection:** Most systems flag fraud *after* funds have already settled into mule accounts—forcing victims and banks into slow, low-recovery retroactive freezes.
2. **Siloed Bank Visibility:** Each bank only sees its own leg of a transfer. Multi-bank mule rings (`SBI → HDFC → ICICI → Axis`), smurfing aggregation hubs, and cross-institution device farms remain invisible to any single institution.
3. **Black-Box AI vs. Real-Time SLAs & RBI Explainability:** Heavy generative LLMs break sub-50ms payment latency SLAs, while opaque ML black boxes fail banking auditability—regulators and fraud analysts need exact, reproducible reason codes explaining *why* a payment was blocked.
4. **Concept & Adversarial Drift:** Fraudsters continuously adapt (splitting amounts, slowing velocity, shifting to Hinglish/English social-engineering collect scams), while seasonal spikes (festivals) trigger false positives if models lack drift monitoring and challenger governance.

---

## 2. The Solution: TrustMesh

TrustMesh operates as an **intelligent, blockchain-verified pre-settlement gate** sitting directly in front of settlement rails (both **UPI** and **Nfinite UMI DvP**):

- **Stop Fraud Before Settlement:** Every payment passes through an `APPROVE` / `HOLD` / `BLOCK` policy gate *before* ledger finality (`TransactionGate:Evaluate`).
- **Early-Exit Compute Cascade (`<5ms` Hot Path):** Routine transactions clear deterministically in Tier 1 without heavy model latency; Tier 2 (**Laya System 1**) activates only on payment remarks; Tier 3 (**Analyst Copilot**) synthesizes `HOLD` investigations asynchronously.
- **Zero-Black-Box Explainability:** Both Champion scorers and the Shadow ML Challenger are natively additive—emitting exact signed Reason Codes (`R01`–`R20`) and a replayable `snapshotHash` (`GET /api/audit/:id/replay`).
- **Shared Cross-Bank Consortium Intelligence:** Banks share pseudonymous mule hashes (`FraudRegistry`), tamper-evident decision audits (`AuditTrail`), and MLflow model/PSI drift logs (`ModelGovernance`) on **NPCI DRUNIX** without exposing customer PII.

---

## 3. Architecture Diagram

### Main Technical & Governance Architecture
![TrustMesh Pre-Settlement AI Fraud Prevention and DRUNIX Governance Architecture](docs/images/trustmesh-technical-architecture.jpg)

### End-to-End Runtime & Early-Exit AI Flow
![TrustMesh End-to-End Runtime Flow](docs/images/trustmesh-system-flow.svg)

---

## 4. Key Features

- **Interactive 4-Bank Knowledge Graph:** Visualizes synthetic accounts (`SBI`, `HDFC`, `ICICI`, `Axis`), merchants, directed payment edges, shared devices, SIM swaps, and 1–4 hop mule-ring neighborhoods.
- **Real-Time Pre-Settlement Screening (`POST /api/transactions/analyze`):** Evaluates amount anomalies, velocity bursts, device/SIM swaps, impossible travel, robotic input, graph cycles, and optional UPI remark text in real time.
- **Grounded Analyst Review Queue:** Held (`HOLD`) payments arrive with a structured **Analyst Brief** (primary risk drivers, mitigating factors, Laya NLP classification, shadow EBM score, and recommended next step) backed by optional **Gemini 2.5 Flash** executive prose (`advisoryOnly: true`). Approving commits settlement; rejecting permanently adds the payee to `FraudRegistry`.
- **Deterministic Audit Replay (`GET /api/audit/:id/replay`):** Verifies SHA-256 hash-chain continuity, off-chain `featureSnapshot` integrity (`snapshotHash`), and exact policy verdict reproducibility.
- **Live Model & PSI Drift Stress Lab:** Monitor rolling Population Stability Index (PSI) across features and trigger 1-click **Festival Spike (Covariate Drift)** or **Slow-Mule Split (Adversarial Drift)** simulations live.
- **Nfinite UMI DvP Pre-Settlement Gate:** Screens `InterLedgerContract` (`STT3` / `SI13`) settlement instructions, staging **only `APPROVE`** outcomes for explicit `ReqSettle` submission.

---

## 5. Our Modelling & Explainability Engine

TrustMesh pairs **fast deterministic domain agents**, **non-autoregressive System 1 transformers**, **glassbox Generalized Additive Models (EBM)**, and **grounded LLM synthesis**:

| Layer / Model | Technology & Implementation | Latency & Role | Explainability & Output |
|---|---|---|---|
| **Tier 1 · TVP Agent** | Calibrated additive log-odds model ([transaction-pattern.cjs](server/agents/transaction-pattern.cjs)) | `<1ms` CPU · 100% of traffic | User-normalized `amountRatio` (`R06`), 2-min velocity (`R08`), off-hours (`R09`) with exact logit & probability deltas. |
| **Tier 1 · Behavioral Biometric Agent** | Calibrated additive log-odds model ([behavioral-biometric.cjs](server/agents/behavioral-biometric.cjs)) | `<1ms` CPU · 100% of traffic | New device (`R01`), SIM swap (`R02`), impossible travel `>500 km/h` (`R03`), robotic cadence (`R04`), shared device farm (`R05`). |
| **Tier 1 · Graph Network Agent** | 3+ hop DFS cycle detector + 2-hop risk propagation ([graph-network.cjs](server/agents/graph-network.cjs)) | `<3ms` CPU · 100% of traffic | Closed cross-bank mule loops (`R07`), sender fan-in (`R10`), pass-through relay (`R11`), new accounts (`R12`), registry hits (`R13`), neighbor propagation (`R14`). |
| **Tier 1 · Policy Orchestrator** | Deterministic veto & blend gate ([orchestrator.cjs](server/agents/orchestrator.cjs)) | `<0.1ms` | `max > 0.85 → BLOCK`, `0.6·max + 0.4·mean > 0.60 → HOLD`, else `APPROVE` (`trustmesh-policy-v2.0`). |
| **Tier 2 · Laya System 1 NLP** | ConvAI **Laya** (`ModernBERT-large` 421M + `laya-multilingual` `mmBERT-base` 322M) via FastAPI ([laya_service.py](server/ml/laya_service.py)) | `~500ms` warm CPU · Early-exit on remark text only | Single-pass English & Hinglish scam classification (`kyc_or_account_block_scam`, `fake_refund_or_collect_lure`, `urgency_or_authority_coercion`, `investment_or_task_scam`) → `R20_SCAM_TEXT_INTENT`. |
| **Shadow ML · EBM Challenger + MLflow** | Microsoft `interpret` **`ExplainableBoostingClassifier`** (GAM + 6 pairwise interactions) tracked in **MLflow Model Repository** ([train_ebm_challenger.py](scripts/train_ebm_challenger.py)) | `<0.2ms` compiled Node lookup ([ebm-challenger.cjs](server/ml/ebm-challenger.cjs)) | Trained on 7,340 rows (4 fraud archetypes + noisy borderline cohorts): **`ROC-AUC 0.9988` · `PR-AUC 0.9970` · `F1 0.9667` · `Brier 0.0141`** (`0.00000011` lookup parity). Exposes native per-feature shape curves without SHAP. |
| **Tier 3 · Analyst Copilot** | Grounded evidence synthesizer + optional **Google Gemini (`gemini-2.5-flash`)** ([analyst-brief.cjs](server/governance/analyst-brief.cjs)) | Async on `HOLD` only (`advisoryOnly: true`) | Converts verified Reason Codes, Laya tags, and graph evidence into plain-English analyst triage briefs. |

### Drift Defense & MLOps Lifecycle
- **MLflow Model Registry (`sqlite:///data/mlflow.db` + `mlruns/`):** Versions every training run, hyperparameters, evaluation metrics, serialized sklearn/interpret model (`trustmesh-ebm-challenger@challenger-shadow`), and compiled JSON artifact.
- **Rolling PSI Monitor:** Tracks covariate shifts (`amountRatio`, `behaviorScore`, `graphScore`) and Champion-vs-Challenger divergence (`<0.10` Stable · `0.10–0.25` Shift · `>=0.25` Drift Alert).
- **Retraining Governance:** Guards against `HOLD`-queue selection bias and delayed 1930/chargeback labels before promoting any challenger via DRUNIX `ModelGovernance:PromoteChallenger`.

---

## 6. How DRUNIX Was Used

TrustMesh integrates directly with **NPCI's DRUNIX** permissioned blockchain architecture across four smart contracts and a DPDP-aligned privacy boundary:

1. **Lite Peer vs. Committing Peer Execution:** Pre-settlement validation (`TransactionGate:Evaluate`) executes on horizontally scalable stateless **Lite Peers** during endorsement, while **Committing Peers** finalize only validated decisions and audit state.
2. **KeyDB & YugabyteDB Architecture:** Local adapters in [server/storage/](server/storage/) (`KeyDBStore`, `YugabyteGraphStore`) mirror DRUNIX's private bank-level **KeyDB** transient profile cache and **YugabyteDB** distributed SQL cross-bank graph store.
3. **Four Go Chaincode Contracts ([chaincode/trustmesh/](chaincode/trustmesh/)):**
   - **[TransactionGate (`transaction_gate.go`)](chaincode/trustmesh/transaction_gate.go):** Independently checks `FraudRegistry`, re-verifies the `0.85` veto / `0.60` hold deterministic math across peers (`Evaluate`), commits analyst resolutions (`ResolveHold`), prevents duplicate transaction replay, and records `policyVersion`, `challengerVersion`, `snapshotHash`, `reasonCodes`, and `resolutionTier`.
   - **[FraudRegistry (`fraud_registry.go`)](chaincode/trustmesh/fraud_registry.go):** Shared cross-bank pseudonymous blocklist (`registry:<hash>`) updated automatically on `BLOCK` and rejected `HOLD` reviews.
   - **[AuditTrail (`audit_trail.go`)](chaincode/trustmesh/audit_trail.go):** Tamper-evident decision and review audit ledger stamped with `actorOrg` MSP identity and ledger consensus timestamps.
   - **[ModelGovernance (`model_governance.go`)](chaincode/trustmesh/model_governance.go):** Registers MLflow model manifests (`RegisterModel`), records PSI drift breaches (`RecordDriftEvent`), and audits challenger promotions (`PromoteChallenger`).
4. **Mandatory Readback & DPDP Privacy:** In `TRUSTMESH_DRUNIX_MODE=required`, [drunix-client.cjs](server/ledger/drunix-client.cjs) hashes party IDs (`SHA-256` / `HMAC-SHA-256`), keeps raw features off-chain (`data/audit.jsonl`), and queries back **both** `TransactionGate:ReadDecision` and `AuditTrail:Read` before confirming settlement clearance.

---

## 7. Tech Stack

| Domain | Technologies Used |
|---|---|
| **Frontend Workbench** | Vanilla HTML5, CSS3, ES6 JavaScript, interactive SVG Knowledge Graph (`public/`) |
| **Backend API & Graph Engine** | **Node.js 20+** (zero external npm dependencies), `node:http`, `node:crypto`, `node:test`, `TrustMeshStore` |
| **Real-Time Risk & Graph Scoring** | Additive log-odds domain agents, DFS cycle detection, 2-hop graph propagation, deterministic policy orchestrator |
| **ML, NLP & MLOps** | **Python 3.12**, **Microsoft Interpret (`ExplainableBoostingClassifier`)**, **MLflow 3.18** (`sqlite` Model Registry), **ConvAI Laya System 1** (`ModernBERT-large` & `mmBERT-base`), **FastAPI / Uvicorn**, **Google Gemini 2.5 Flash** (optional analyst brief polish), **scikit-learn**, **PyTorch**, **Transformers** |
| **Blockchain & Smart Contracts** | **NPCI DRUNIX** (Hyperledger Fabric fork), **Go 1.23** (`fabric-contract-api-go/v2`), `KeyDB` & `YugabyteDB` adapters, gRPC Protobuf contract (`api/agent.proto`) |
| **Settlement Rail Integration** | **Nfinite UMI** DvP Sandbox (`InterLedgerContract` `STT3` / `SI13` `ReqSettle` + SBI RTSP health probe) |

---

## 8. Quick Start & NPCI Sandbox Testing

### Local Workbench + Laya NLP + MLflow UI

```powershell
# Terminal 1: Laya Multilingual NLP Sidecar (http://127.0.0.1:4175)
npm run laya:serve

# Terminal 2: TrustMesh Workbench (http://127.0.0.1:4173)
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start

# Terminal 3 (Optional): MLflow Model Repository UI (http://127.0.0.1:5000)
npm run mlflow:ui
```

Run automated tests or retrain & register the EBM model:

```powershell
npm test           # 7 end-to-end tests via node:test
npm run ml:export  # Export labeled features to data/training-features.jsonl
npm run ml:train   # Train EBM, log to MLflow, compile server/ml/ebm-model.json
```

### Test on NPCI Nfinite UMI Sandbox (`sandbox.nfinite.in/umi5000/umi-playground`)

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
$env:TRUSTMESH_UMI_MODE = 'required'
$env:UMI_API_BASE_URL = 'https://sandbox.nfinite.in/umi5000/umi/v1/org1'
$env:UMI_RISK_PARTY_MAP = '{"org2@wcbdc.in":"acc_000001","org1@wcbdc.in":"acc_000002"}'
npm start
```

1. Verify sandbox connectivity at [http://127.0.0.1:4173/api/umi/health](http://127.0.0.1:4173/api/umi/health) (`200 OK` → `{"org_id":"sbi","status":"ok"}`).
2. Copy a `ReqSettle` (`STT3`) JSON body from **UMI Playground → API Explorer → ReqSettle** (or click **Load sample STT3 body** to test preflight locally).
3. Expand **Screen a UMI DvP settlement**, click **Run risk gate** (`POST /api/umi/preflight`), then submit staged `APPROVE` items in **UMI settlements** (`POST /api/umi/submit`).

### Test on NPCI DRUNIX Test Network (WSL / Linux / CI)

Deploy `chaincode/trustmesh` (all 4 contracts) to channel `mychannel` under chaincode name `trustmesh`, then run from your DRUNIX `peer` CLI environment:

```bash
TRUSTMESH_DRUNIX_MODE=required \
DRUNIX_TEST_NETWORK=/path/to/drunix-platform/drunix-network/test-network \
DRUNIX_CHANNEL=mychannel \
DRUNIX_CHAINCODE=trustmesh \
npm start
```

See the verified GitHub Actions smoke run ([44453878225](https://github.com/Yaashu2003/drunix/actions/runs/44453878225)) exercising `scripts/drunix-ledger-smoke.sh` on the [Yaashu2003/drunix fork](https://github.com/Yaashu2003/drunix).

---

## 9. Demo Scenarios & Screenshots

| Scenario | Sender → Payee | Amount | Signals / Remark | Expected Outcome |
|---|---|---:|---|---|
| **1. Familiar purchase** | `acc_000001` → `mer_001` | ₹750 | None | **APPROVE** (`TIER_1_FAST_GATE`, ~8% risk) |
| **2. New device & SIM** | `acc_000001` → `mer_001` | ₹1,500 | `newDevice`, `newSim` | **HOLD** (`R01_NEW_DEVICE`, `R02_SIM_SWAP` + Analyst Brief) |
| **3. Mule-ring transfer** | `mule_01_a` → `mule_01_b` | ₹9,850 | All 4 signals | **BLOCK** (`R07_MULE_CYCLE_3HOP`, added to `FraudRegistry`) |
| **4. Scam remark** *(with `laya:serve`)* | `acc_000001` → `mer_001` | ₹750 | Remark: `"URGENT KYC suspended verify immediately"` | **BLOCK** (`TIER_2_LAYA_NLP`, `R20_SCAM_TEXT_INTENT`) |
| **5. Drift & Audit Replay** | **Model & drift** / **Audit trail** | — | **Simulate Festival Spike** / **Replay & Verify** | **PSI >= 0.25** triggers `DRIFT_ALERT`; replay verifies `snapshotHash` |

<details>
<summary><strong>View UI Screenshots (Scenario 1 APPROVE · Scenario 2 HOLD · Scenario 3 BLOCK)</strong></summary>

#### Scenario 1 — Familiar Merchant Payment · APPROVE
![Website screenshot: familiar merchant purchase approve](docs/images/example-run-1-approve.png)

#### Scenario 2 — New Device and SIM · HOLD
![Website screenshot: new device and SIM hold](docs/images/example-run-2-hold.png)

#### Scenario 3 — Mule-Ring Transfer · BLOCK
![Website screenshot: mule ring transfer block](docs/images/example-run-3-mule-block.png)

</details>

<details>
<summary><strong>View Full API Endpoints & Directory Map</strong></summary>

### HTTP API Endpoints
- `GET /api/health`, `/api/overview`, `/api/graph?focus=...&hops=...`, `/api/entities/:id`, `/api/search?q=...`
- `GET /api/transactions`, `/api/reviews`, `/api/registry`, `/api/audit`, `/api/audit/:id/replay`, `/api/blocks`, `/api/ledger`
- `GET /api/governance/overview`, `/api/laya/health`
- `GET /api/umi/status`, `/api/umi/health`, `/api/umi/pending`, `/api/umi/records`
- `POST /api/transactions/analyze`, `/api/reviews/:id`, `/api/reviews/reject`
- `POST /api/governance/drift-simulate`, `/api/governance/register-model`
- `POST /api/umi/preflight`, `/api/umi/submit`

### Directory Structure
- `server.js` — HTTP API, synthetic network boot, Early-Exit Cascade, DRUNIX/UMI orchestration, static UI host
- `server/data-store.cjs` — Deterministic 300k-transaction 4-bank network (`mule-ring`, `smurf-hub`, `device-farm`, `sim-swap`)
- `server/agents/` — `transaction-pattern.cjs`, `behavioral-biometric.cjs`, `graph-network.cjs`, `orchestrator.cjs`, `reason-codes.cjs`
- `server/ml/` — `ebm-challenger.cjs`, `ebm-model.json`, `laya_service.py`, `laya-client.cjs`
- `server/governance/` — `audit-replay.cjs`, `drift-monitor.cjs`, `drift-simulator.cjs`, `analyst-brief.cjs`
- `server/ledger/` — `drunix-client.cjs`, `umi-client.cjs`
- `server/storage/` — `keydb.cjs`, `yugabyte-graph.cjs`
- `chaincode/trustmesh/` — `transaction_gate.go`, `fraud_registry.go`, `audit_trail.go`, `model_governance.go`, `models.go`, `main.go`
- `scripts/` — `export_training_data.cjs`, `train_ebm_challenger.py`, `benchmark_laya.py`, `drunix-ledger-smoke.sh`
- `tests/trustmesh.test.js` — End-to-end `node:test` verification suite

</details>
