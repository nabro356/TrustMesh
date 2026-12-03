# TrustMesh

**Explainable pre-settlement fraud prevention for UPI and DvP rails — built on NPCI DRUNIX and Nfinite UMI.**

TrustMesh intercepts payments *before* settlement using a sub-5ms multi-agent scoring swarm, **Laya System 1** multilingual NLP for payment remarks, an **MLflow-registered Explainable Boosting Machine (EBM)** shadow challenger with live **PSI drift monitoring**, and **4 Go smart contracts on DRUNIX** that enforce policy and model governance without placing raw PII on-chain.

![TrustMesh System Flow](docs/images/trustmesh-system-flow.svg)

---

## Core Architecture Pillars

| Pillar | What Is Implemented | Why It Matters for Banking & NPCI |
|---|---|---|
| **1. 3-Tier AI Cascade** | **Tier 1 (`<5ms`):** TVP, Behavioral Biometric & 2-hop Graph agents ([server/agents/](server/agents/))<br>**Tier 2 (`~500ms` CPU):** Laya System 1 (`ModernBERT-large` + `mmBERT-base`) for UPI remarks ([laya_service.py](server/ml/laya_service.py))<br>**Tier 3 (Async on `HOLD`):** Grounded Analyst Copilot + Gemini 2.5 Flash ([analyst-brief.cjs](server/governance/analyst-brief.cjs)) | Meets sub-50ms hot-path SLAs on routine transfers, catches English/Hinglish social-engineering lures via early-exit NLP, and speeds up human analyst triage on `HOLD` reviews. |
| **2. Built-in Explainability** | Additive log-odds **Reason Codes (`R01`–`R20`)** with exact signed logit & probability deltas + compiled **EBM (GAM)** shape functions ([ebm-challenger.cjs](server/ml/ebm-challenger.cjs)) | Every block or hold carries mathematically exact feature attributions and a replayable `snapshotHash` (`GET /api/audit/:id/replay`) with zero post-hoc SHAP approximations. |
| **3. MLflow + PSI Drift Lab** | EBM challenger trained on 7,340 rows, tracked & registered in **MLflow Model Repository** (`trustmesh-ebm-challenger@challenger-shadow`) + live **PSI Drift Monitor** ([drift-monitor.cjs](server/governance/drift-monitor.cjs)) | Simulates **Covariate Drift (`festival_spike`)** and **Adversarial Drift (`slow_mule_split`)** live, firing `DRIFT_ALERT` at `PSI >= 0.25` and anchoring events on-chain. |
| **4. NPCI DRUNIX (4 Contracts)** | `TransactionGate.go`, `FraudRegistry.go`, `AuditTrail.go`, `ModelGovernance.go` ([chaincode/trustmesh/](chaincode/trustmesh/)) + KeyDB/YugabyteDB adapters ([server/storage/](server/storage/)) | Lite Peers endorse and re-verify `0.85`/`0.60` policy on-chain, `FraudRegistry` shares pseudonymous mule blocks across banks, and `ModelGovernance` audits MLflow releases & PSI drift—with zero raw PII on-chain. |

---

## Technical Architecture

![TrustMesh Detailed Technical Architecture](docs/images/trustmesh-technical-architecture.svg)

---

## How to Run Locally

Requires **Node.js 20+** (the main server uses zero external npm dependencies). Python **3.12+** (`.venv`) is used for the Laya NLP sidecar, EBM training, and MLflow UI.

### Option A — Quick Workbench Start (UI + EBM Challenger + PSI Drift Lab)

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start
```

Open **[http://127.0.0.1:4173](http://127.0.0.1:4173)**. *(Set `$env:TRUSTMESH_TRANSACTIONS = '10000'` for faster startup on laptops; default is `300,000` synthetic transactions.)*

### Option B — Full Stack with Laya System 1 NLP & MLflow UI

Run each in a separate terminal:

```powershell
# Terminal 1: Laya Multilingual NLP Sidecar (http://127.0.0.1:4175)
npm run laya:serve

# Terminal 2: TrustMesh Workbench (http://127.0.0.1:4173)
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start

# Terminal 3 (Optional): MLflow Model Repository UI (http://127.0.0.1:5000)
npm run mlflow:ui
```

### Run Automated Tests & Retrain EBM

```powershell
npm test           # Runs 7 end-to-end tests (scenarios, replay, PSI drift, UMI gate, Laya R20)
npm run ml:export  # Exports labeled features to data/training-features.jsonl
npm run ml:train   # Trains EBM, logs to MLflow Model Registry, updates server/ml/ebm-model.json
```

---

## How to Test on NPCI Sandboxes

### 1. Test on NPCI Nfinite UMI Sandbox (`sandbox.nfinite.in/umi5000/umi-playground`)

TrustMesh acts as an **`APPROVE`-only pre-settlement risk gate** in front of UMI `ReqSettle`:

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
$env:TRUSTMESH_UMI_MODE = 'required'
$env:UMI_API_BASE_URL = 'https://sandbox.nfinite.in/umi5000/umi/v1/org1'
$env:UMI_RISK_PARTY_MAP = '{"org2@wcbdc.in":"acc_000001","org1@wcbdc.in":"acc_000002"}'
npm start
```

1. **Verify Sandbox Health:** Open [http://127.0.0.1:4173/api/umi/health](http://127.0.0.1:4173/api/umi/health) — when your host can reach `sandbox.nfinite.in`, it returns `200 OK` (`{"org_id":"sbi","status":"ok"}`).
2. **Get a Live Payload:** Open [https://sandbox.nfinite.in/umi5000/umi-playground](https://sandbox.nfinite.in/umi5000/umi-playground) → **API Explorer** → **ReqSettle (`STT3`)** and copy a valid JSON request body *(or click **Load sample STT3 body** in TrustMesh to test preflight locally)*.
3. **Screen (`POST /api/umi/preflight`):** Expand **Screen a UMI DvP settlement** in TrustMesh, match `SETTLEMENT ID`, `ASSET TYPE`, and `USE CASE ID`, paste the JSON body, and click **Run risk gate**:
   - **`APPROVE`** → stages as `READY` in the **UMI settlements** tab.
   - **`HOLD`** → pauses in **Review queue** until an analyst approves (`ResolveHold`).
   - **`BLOCK`** → halts immediately; never staged or submitted.
4. **Submit (`POST /api/umi/submit`):** Open **UMI settlements** and click **Submit ReqSettle** to dispatch to `sandbox.nfinite.in` *(note: live UMI validation requires full Playground settlement IDs & pre-negotiated bond/asset state; minimal skeletons return HTTP 400)*.

### 2. Test on NPCI DRUNIX Test Network (WSL / Linux / CI)

Deploy `chaincode/trustmesh` (containing `TransactionGate`, `FraudRegistry`, `AuditTrail`, and `ModelGovernance`) to channel `mychannel` under chaincode name `trustmesh`, then run from the environment with DRUNIX `peer` CLI access:

```bash
TRUSTMESH_DRUNIX_MODE=required \
DRUNIX_TEST_NETWORK=/path/to/drunix-platform/drunix-network/test-network \
DRUNIX_CHANNEL=mychannel \
DRUNIX_CHAINCODE=trustmesh \
npm start
```

- Every screening call invokes `TransactionGate:Evaluate` and verifies readback from `TransactionGate:ReadDecision` and `AuditTrail:Read`.
- Drift breaches (`PSI >= 0.25`) and challenger registration invoke `ModelGovernance:RecordDriftEvent` and `ModelGovernance:RegisterModel`.
- A public CI smoke run on the [Yaashu2003/drunix fork](https://github.com/Yaashu2003/drunix) ([run 44453878225](https://github.com/Yaashu2003/drunix/actions/runs/44453878225)) verified `APPROVE`, `HOLD`, and `BLOCK` end-to-end via `scripts/drunix-ledger-smoke.sh`.

---

## Try These Live Demo Scenarios

Enter these in **Screen a payment** at `http://127.0.0.1:4173`:

| Scenario | Sender → Payee | Amount | Signals / Remark | Expected Outcome |
|---|---|---:|---|---|
| **1. Familiar purchase** | `acc_000001` → `mer_001` | ₹750 | None | **APPROVE** (`TIER_1_FAST_GATE`, ~8% risk) |
| **2. New device & SIM** | `acc_000001` → `mer_001` | ₹1,500 | `newDevice`, `newSim` | **HOLD** (`R01_NEW_DEVICE`, `R02_SIM_SWAP` + Analyst Brief) |
| **3. Mule-ring transfer** | `mule_01_a` → `mule_01_b` | ₹9,850 | All 4 signals | **BLOCK** (`R07_MULE_CYCLE_3HOP`, added to `FraudRegistry`) |
| **4. Scam remark** *(with `laya:serve`)* | `acc_000001` → `mer_001` | ₹750 | Remark: `"URGENT KYC suspended verify immediately"` | **BLOCK** (`TIER_2_LAYA_NLP`, `R20_SCAM_TEXT_INTENT`) |
| **5. Drift & Audit Replay** | **Model & drift** / **Audit trail** | — | Click **Simulate Festival Spike** / **Replay & Verify** | **PSI >= 0.25** triggers `DRIFT_ALERT`; replay verifies `snapshotHash` |

<details>
<summary><strong>View UI Screenshots (Scenario 1 APPROVE · Scenario 2 HOLD · Scenario 3 BLOCK)</strong></summary>

#### Scenario 1 — Familiar Merchant Payment · APPROVE
![Website screenshot: familiar merchant purchase approve](docs/images/example-run-1-approve.png)

#### Scenario 2 — New Device and SIM · HOLD
![Website screenshot: new device and SIM hold](docs/images/example-run-2-hold.png)

#### Scenario 3 — Mule-Ring Transfer · BLOCK
![Website screenshot: mule ring transfer block](docs/images/example-run-3-mule-block.png)

</details>

---

## API & Repository Reference

<details>
<summary><strong>View All API Endpoints & Directory Structure</strong></summary>

### HTTP API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/health`, `/api/overview` | `GET` | Service status, dataset counts, policy version, EBM & PSI overview |
| `/api/graph?focus=...&hops=...`, `/api/entities/:id`, `/api/search?q=...` | `GET` | Ego-network subgraph, node inspection, and entity search |
| `/api/transactions/analyze` | `POST` | Runs Champion, optional Laya NLP, Shadow EBM, DRUNIX commit, Reason Codes + brief |
| `/api/reviews`, `/api/reviews/:id`, `/api/reviews/reject` | `GET` / `POST` | Review queue with Analyst Briefs + `TransactionGate:ResolveHold` |
| `/api/audit`, `/api/audit/:id/replay` | `GET` | Audit log + deterministic verification of chain hash, `snapshotHash`, and verdict |
| `/api/governance/overview`, `/api/laya/health` | `GET` | Champion vs. EBM metrics, MLflow lineage, shape curves, PSI & Laya status |
| `/api/governance/drift-simulate`, `/api/governance/register-model` | `POST` | Run `festival_spike` / `slow_mule_split` / `reset` and register model on DRUNIX |
| `/api/umi/status`, `/api/umi/health`, `/api/umi/pending`, `/api/umi/records` | `GET` | UMI configuration, RTSP health check, staged requests, and status history |
| `/api/umi/preflight`, `/api/umi/submit` | `POST` | Screen `ReqSettle` (`STT3`/`SI13`) before explicit UMI sandbox submission |

### Directory Map
- `server.js` — HTTP API, synthetic network boot, Early-Exit Cascade, DRUNIX/UMI orchestration, static UI host
- `server/data-store.cjs` — Deterministic 300k-transaction 4-bank network (`mule-ring`, `smurf-hub`, `device-farm`, `sim-swap`)
- `server/agents/` — `transaction-pattern.cjs`, `behavioral-biometric.cjs`, `graph-network.cjs`, `orchestrator.cjs`, `reason-codes.cjs`
- `server/ml/` — `ebm-challenger.cjs`, `ebm-model.json`, `laya_service.py`, `laya-client.cjs`
- `server/governance/` — `audit-replay.cjs`, `drift-monitor.cjs`, `drift-simulator.cjs`, `analyst-brief.cjs`
- `server/ledger/` — `drunix-client.cjs` and `umi-client.cjs`
- `server/storage/` — `keydb.cjs` and `yugabyte-graph.cjs` development adapters
- `chaincode/trustmesh/` — Go contracts (`transaction_gate.go`, `fraud_registry.go`, `audit_trail.go`, `model_governance.go`, `models.go`, `main.go`)
- `scripts/` — `export_training_data.cjs`, `train_ebm_challenger.py`, `benchmark_laya.py`, `drunix-ledger-smoke.sh`
- `tests/trustmesh.test.js` — End-to-end `node:test` verification suite

</details>
