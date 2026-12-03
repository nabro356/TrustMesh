# TrustMesh

**TrustMesh** is an explainable, pre-settlement UPI & DvP fraud-screening prototype built for **NPCI's DRUNIX** permissioned ledger and **Nfinite UMI**. It combines a deterministic 4-bank synthetic payment network (300,000 transactions), an early-exit multi-agent scoring cascade, an **Explainable Boosting Machine (EBM/GAM)** shadow challenger, a **Laya System 1** multilingual NLP sidecar for payment remarks, a **PSI Drift & Model Governance Lab**, and **4 Go chaincode contracts** on DRUNIX.

![TrustMesh Early-Exit Cascade & Governance Flow](docs/images/trustmesh-system-flow.svg)

> [!NOTE]
> Network accounts, transfers, and identities are synthetic (`SBI`, `HDFC`, `ICICI`, `Axis`); TrustMesh is not connected to live bank UPI rails. See [ARCHITECTURE.md](ARCHITECTURE.md) for system boundaries and [Example runs](docs/EXAMPLE_RUNS.md) for a click-by-click walkthrough.

---

## Why TrustMesh? (Banking Explainability, Drift & Compute Efficiency)

| Challenge in Real-Time Payments | How TrustMesh Solves It |
|---|---|
| **Compute & Latency vs. AI** | **Early-Exit Cascade:** Tier 1 (`<5ms`) scores 100% of traffic deterministically in additive log-odds space. Tier 2 (**Laya System 1 NLP**) runs *only* when an unstructured UPI payment remark/collect note is present. Tier 3 (**Analyst Brief**) summarizes only `HOLD` / escalated reviews. |
| **Black-Box Rejection Risk** | **Built-in Reason Codes (`R01`–`R20`):** Every decision outputs exact signed logit and probability contributions (`baseline + Σ probDelta === score`) without unstable post-hoc SHAP approximations. |
| **Model & Adversarial Drift** | **EBM Shadow Challenger + PSI Lab:** A trained **Explainable Boosting Machine (GAM)** runs in shadow mode (`<0.2ms` lookup tables in Node) alongside a live **Population Stability Index (PSI)** monitor with 1-click **Covariate (Festival Spike)** and **Adversarial (Slow-Mule Split)** drift simulations. |
| **DPDP Privacy & Auditability** | **Off-Chain Snapshot + On-Chain Hash:** Raw feature snapshots and replay inputs stay off-chain (`data/audit.jsonl`), while DRUNIX receives only salted/SHA-256 account hashes, `snapshotHash`, `policyVersion`, and `reasonCodes`. Any past verdict can be verified via `GET /api/audit/:id/replay`. |
| **Cross-Bank Blind Spots** | **DRUNIX 4-Contract Ledger:** `FraudRegistry` shares pseudonymous payee blocks across organizations, `TransactionGate` re-verifies the deterministic `0.85` veto / `0.60` hold policy on-chain, and `ModelGovernance` anchors challenger manifests and PSI drift alerts. |

---

## Architecture Overview

![TrustMesh Technical Architecture](docs/images/trustmesh-technical-architecture.svg)

### 1. Three-Tier Risk & NLP Pipeline
- **Tier 1 — Explainable Champion (`server/agents/*.cjs`, `<5ms`):**
  - **Transaction Pattern (`tvp`):** Amount ratio vs. sender baseline (`R06`), 2-minute velocity burst (`R08`), and off-hours transfer (`R09`).
  - **Behavioral Biometric (`behavior`):** Unrecognised device (`R01`), recent SIM swap (`R02`), impossible geolocation speed > 500 km/h (`R03`), scripted tap cadence (`R04`), and multi-account device farm sharing (`R05`).
  - **Graph Network (`graph`):** 3+ hop closed loops across banks (`R07`), receiver fan-in (`R10`), balanced pass-through relay (`R11`), new payee accounts (`R12`), shared-registry matches (`R13`), and 2-hop risk propagation (`R14`).
  - **Orchestrator (`orchestrator.cjs`):** `max > 0.85` → **`BLOCK`**; `0.6·max + 0.4·mean > 0.60` → **`HOLD`**; otherwise **`APPROVE`**.
- **Tier 2 — Laya System 1 NLP Sidecar (`server/ml/laya_service.py`, optional):**
  - Uses `laya` (`convaiinnovations/laya` & `laya-multilingual`) in a single non-autoregressive forward pass to classify English and Hinglish UPI payment remarks (e.g., fake KYC threats, utility disconnection coercion, refund/collect lures) into `R20_SCAM_TEXT_INTENT`.
  - Automatically bypassed (`0ms` overhead) when no remark is supplied.
- **Tier 3 — Grounded Analyst Brief (`server/governance/analyst-brief.cjs`):**
  - Synthesizes conflicting signals on `HOLD` items strictly from verified reason codes, Laya intent, and shadow EBM output (with optional `GEMINI_API_KEY` advisory polish, never replacing the authoritative deterministic audit record).

### 2. Interpretable EBM Shadow Challenger & PSI Drift Monitor
- [scripts/export_training_data.cjs](scripts/export_training_data.cjs) exports 7,340 labeled synthetic transactions (4 seeded fraud archetypes + noisy borderline cases).
- [scripts/train_ebm_challenger.py](scripts/train_ebm_challenger.py) trains an `ExplainableBoostingClassifier` (`interpret`) across 13 features + 6 pairwise interactions (`rocAuc: 0.9988`, `prAuc: 0.997`, `f1At50: 0.9667`, `brierScore: 0.0141` on the synthetic test split) and exports exact additive shape tables to `server/ml/ebm-model.json`.
- **Disclaimer:** The EBM challenger is trained on synthetic archetypes and borderline perturbations to demonstrate the shadow-challenger + PSI pipeline; it is not a claim of real-world bank fraud precision.

### 3. DRUNIX Go Chaincode (`chaincode/trustmesh/`)
- **`TransactionGate.go`:** Re-checks `FraudRegistry` and deterministically re-verifies the `0.85` / `0.60` policy on-chain before committing `payment:<id>` and `audit:<id>`, storing `policyVersion`, `challengerVersion`, `snapshotHash`, `reasonCodes`, and `resolutionTier`.
- **`FraudRegistry.go`:** Shared pseudonymous blocklist updated automatically on `BLOCK` and analyst rejections (`ResolveHold`).
- **`AuditTrail.go`:** Tamper-evident decision audit trail queried back before the Node API returns success.
- **`ModelGovernance.go`:** Records `ModelManifest` (`RegisterModel`, `PromoteChallenger`) and `DriftEvent` (`RecordDriftEvent` when PSI >= `0.25`) on-chain for Model Risk Management (MRM).

---

## Quick Start

Requires **Node.js 20+** (the main app uses only Node's built-in modules; **zero npm runtime dependencies**).

### Local Workbench (without DRUNIX peer)

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Set `TRUSTMESH_TRANSACTIONS` (`1000`–`500000`, default `300000`) to adjust dataset size, `PORT` to change the port, and `TRUSTMESH_HASH_SALT` to enable HMAC-SHA256 pseudonymization.

### Optional: Start Laya System 1 NLP Sidecar (Python 3.12+)

```powershell
npm run laya:serve
```

The sidecar listens on `http://127.0.0.1:4175` and warms both English and multilingual Laya checkpoints at startup. If the sidecar is stopped, TrustMesh stays 100% operational and reports `laya: { available: false }` cleanly.

### Run Tests & Retrain EBM Challenger

```powershell
npm test           # Runs 7 end-to-end tests using node:test
npm run ml:export  # Exports labeled features to data/training-features.jsonl
npm run ml:train   # Retrains EBM and updates server/ml/ebm-model.json
```

---

## Try These Demo Scenarios

Enter these in the **Screen a payment** panel (or POST to `POST /api/transactions/analyze`):

| Scenario | Sender → Payee | Amount | Signals / Remark | Expected Result |
|---|---|---:|---|---|
| **1. Familiar purchase** | `acc_000001` → `mer_001` | ₹750 | None | **APPROVE** (`TIER_1_FAST_GATE`, ~8% risk) |
| **2. New device & SIM** | `acc_000001` → `mer_001` | ₹1,500 | `newDevice`, `newSim` | **HOLD** (`R01_NEW_DEVICE`, `R02_SIM_SWAP`, Grounded Analyst Brief) |
| **3. Mule-ring transfer** | `mule_01_a` → `mule_01_b` | ₹9,850 | All 4 signals | **BLOCK** (`R07_MULE_CYCLE_3HOP`, auto-added to FraudRegistry) |
| **4. Social-engineering note** *(with `laya:serve`)* | `acc_000001` → `mer_001` | ₹750 | Remark: `"URGENT KYC suspended verify immediately"` | **Tier 2 Laya NLP** (`R20_SCAM_TEXT_INTENT` escalates out of `APPROVE`) |
| **5. Live Drift & Replay** | Open **Model & drift** tab | — | Click **Simulate Festival Spike** / **Slow-Mule Split** | **PSI >= 0.25** triggers `DRIFT_ALERT`; click **Replay & Verify** in **Audit trail** |

---

## Example UI Captures

### Scenario 1 — Familiar Merchant Payment · APPROVE
![Website screenshot: familiar merchant purchase approve](docs/images/example-run-1-approve.png)

### Scenario 2 — New Device and SIM · HOLD
![Website screenshot: new device and SIM hold](docs/images/example-run-2-hold.png)

### Scenario 3 — Mule-Ring Transfer · BLOCK
![Website screenshot: mule ring transfer block](docs/images/example-run-3-mule-block.png)

---

## API Reference

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health`, `/api/overview` | `GET` | Service status, dataset summary, counters, EBM & PSI overview |
| `/api/graph?focus=...&hops=...` | `GET` | Ego-network subgraph (accounts, merchants, devices, SIMs) |
| `/api/entities/:id`, `/api/search?q=...` | `GET` | Entity profile, home device/SIM, recent transactions |
| `/api/transactions/analyze` | `POST` | Runs Champion agents, optional Laya remark check, shadow EBM, and DRUNIX commit |
| `/api/reviews`, `/api/reviews/:id`, `/api/reviews/reject` | `GET` / `POST` | Inspect `HOLD` queue with Analyst Briefs and resolve via `ResolveHold` |
| `/api/audit`, `/api/audit/:id/replay` | `GET` | Inspect audit log and deterministically verify chain hash, `snapshotHash`, and policy replay |
| `/api/governance/overview` | `GET` | Champion vs. EBM Challenger metrics, shape curves, Laya health, and PSI summary |
| `/api/governance/drift-simulate` | `POST` | Run `festival_spike`, `slow_mule_split`, or `reset` PSI drift simulation |
| `/api/governance/register-model` | `POST` | Anchor EBM challenger manifest on DRUNIX `ModelGovernance` |
| `/api/umi/status`, `/api/umi/health`, `/api/umi/pending`, `/api/umi/records` | `GET` | Inspect UMI config, RTSP health, staged requests, and history |
| `/api/umi/preflight`, `/api/umi/submit` | `POST` | Screen `ReqSettle` (`STT3`/`SI13`) before staging `APPROVE`-only submission |

---

## DRUNIX & Nfinite UMI Integration

### Run with a Local DRUNIX Test Network

Deploy `chaincode/trustmesh` (which includes `TransactionGate`, `FraudRegistry`, `AuditTrail`, and `ModelGovernance`) to channel `mychannel` under chaincode name `trustmesh`, then start TrustMesh from the environment that can run the DRUNIX `peer` CLI:

```bash
TRUSTMESH_DRUNIX_MODE=required \
DRUNIX_TEST_NETWORK=/path/to/drunix-platform/drunix-network/test-network \
DRUNIX_CHANNEL=mychannel \
DRUNIX_CHAINCODE=trustmesh \
npm start
```

The [Yaashu2003/drunix fork](https://github.com/Yaashu2003/drunix) also includes a verified smoke workflow ([run 44453878225](https://github.com/Yaashu2003/drunix/actions/runs/44453878225)) exercising `scripts/drunix-ledger-smoke.sh` (which remains backwards-compatible with the updated Go chaincode).

### Nfinite UMI Playground (`sandbox.nfinite.in/umi5000/umi-playground`)

TrustMesh includes a dedicated UMI DvP pre-settlement gate in [umi-client.cjs](server/ledger/umi-client.cjs):

```powershell
$env:TRUSTMESH_DRUNIX_MODE = 'off'
$env:TRUSTMESH_UMI_MODE = 'required'
$env:UMI_API_BASE_URL = 'https://sandbox.nfinite.in/umi5000/umi/v1/org1'
$env:UMI_RISK_PARTY_MAP = '{"org2@wcbdc.in":"acc_000001","org1@wcbdc.in":"acc_000002"}'
npm start
```

1. Open **Screen a UMI DvP settlement** in the UI and paste a `ReqSettle` (`STT3`) JSON body from the UMI Playground API Explorer (or click **Load sample STT3 body** to test preflight locally).
2. Click **Run risk gate** (`POST /api/umi/preflight`): TrustMesh validates the `SI13` payment leg, screens it through the agents, and stages **only `APPROVE`** outcomes (`HOLD` waits for analyst approval; `BLOCK` stops before staging).
3. Open the **UMI settlements** tab and click **Submit ReqSettle** (`POST /api/umi/submit`) to dispatch to `POST /ReqSettle/{settlementId}?action=STT3&type={assetType}`.
