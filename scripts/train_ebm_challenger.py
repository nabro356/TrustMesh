"""Train an Explainable Boosting Machine (EBM) Challenger and export pure additive lookup tables."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from interpret.glassbox import ExplainableBoostingClassifier
from sklearn.metrics import average_precision_score, brier_score_loss, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "training-features.jsonl"
MODEL_OUT = ROOT / "server" / "ml" / "ebm-model.json"

FEATURE_COLUMNS = [
    "amountRatio",
    "velocity2m",
    "nightFlag",
    "newDevice",
    "newSim",
    "speedKmh",
    "botFlag",
    "deviceAccountCount",
    "cycleLength",
    "senderPassThrough",
    "receiverFanIn",
    "receiverAgeDays",
    "crossBank",
]


def main() -> None:
    if not DATA_PATH.exists():
        raise FileNotFoundError(f"Training features not found at {DATA_PATH}. Run scripts/export_training_data.cjs first.")

    rows = [json.loads(line) for line in DATA_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]
    df = pd.DataFrame(rows)
    X = df[FEATURE_COLUMNS].astype(float)
    y = df["label"].astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, random_state=42, stratify=y
    )

    ebm = ExplainableBoostingClassifier(
        feature_names=FEATURE_COLUMNS,
        max_bins=32,
        max_interaction_bins=12,
        interactions=6,
        outer_bags=8,
        inner_bags=0,
        learning_rate=0.04,
        max_leaves=3,
        min_samples_leaf=10,
        n_jobs=1,
        random_state=42,
    )
    print(f"Loaded {len(df)} samples ({int(y.sum())} fraud). Fitting EBM...", flush=True)
    ebm.fit(X_train, y_train)
    print("EBM fit complete. Evaluating...", flush=True)

    probs = ebm.predict_proba(X_test)[:, 1]
    preds = (probs >= 0.5).astype(int)

    metrics = {
        "trainSamples": int(len(X_train)),
        "testSamples": int(len(X_test)),
        "fraudPrevalence": round(float(y.mean()), 4),
        "rocAuc": round(float(roc_auc_score(y_test, probs)), 4),
        "prAuc": round(float(average_precision_score(y_test, probs)), 4),
        "precisionAt50": round(float(precision_score(y_test, preds, zero_division=0)), 4),
        "recallAt50": round(float(recall_score(y_test, preds, zero_division=0)), 4),
        "f1At50": round(float(f1_score(y_test, preds, zero_division=0)), 4),
        "brierScore": round(float(brier_score_loss(y_test, probs)), 4),
    }

    # Export pure additive lookup tables (main effects + pairwise interactions) for <1ms Node inference
    terms = []
    for idx, feat_indices in enumerate(ebm.term_features_):
        term_name = ebm.term_names_[idx]
        scores = np.asarray(ebm.term_scores_[idx], dtype=float)
        if len(feat_indices) == 1:
            f_idx = int(feat_indices[0])
            f_name = FEATURE_COLUMNS[f_idx]
            cuts = [round(float(c), 6) for c in ebm.bins_[f_idx][0]]
            # term_scores_ for 1D in interpret: index 0 is missing, 1..len(cuts)+1 are bins, last is unseen
            # Use standard bin scores excluding missing/unseen padding if present
            bin_scores = scores[1 : len(cuts) + 2].tolist()
            terms.append({
                "kind": "main",
                "name": term_name,
                "feature": f_name,
                "cuts": cuts,
                "scores": [round(float(v), 6) for v in bin_scores],
                "importance": round(float(np.mean(np.abs(bin_scores))), 4),
            })
        elif len(feat_indices) == 2:
            f0, f1 = int(feat_indices[0]), int(feat_indices[1])
            cuts0 = [round(float(c), 6) for c in (ebm.bins_[f0][1] if len(ebm.bins_[f0]) > 1 else ebm.bins_[f0][0])]
            cuts1 = [round(float(c), 6) for c in (ebm.bins_[f1][1] if len(ebm.bins_[f1]) > 1 else ebm.bins_[f1][0])]
            grid = scores[1 : len(cuts0) + 2, 1 : len(cuts1) + 2]
            terms.append({
                "kind": "interaction",
                "name": term_name,
                "features": [FEATURE_COLUMNS[f0], FEATURE_COLUMNS[f1]],
                "cuts": [cuts0, cuts1],
                "scores": [[round(float(v), 6) for v in row] for row in grid.tolist()],
                "importance": round(float(np.mean(np.abs(grid))), 4),
            })

    artifact = {
        "modelId": "trustmesh-ebm-challenger-v1",
        "modelVersion": "ebm-gam-v1.0",
        "architecture": "ExplainableBoostingClassifier (GAM + Pairwise Interactions)",
        "note": "Trained on TrustMesh synthetic archetypes + noisy borderline cases as a shadow challenger pipeline demo.",
        "featureColumns": FEATURE_COLUMNS,
        "intercept": round(float(ebm.intercept_[0]), 6),
        "metrics": metrics,
        "terms": terms,
    }
    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(artifact, indent=2)
    artifact["artifactHash"] = "sha256:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()
    MODEL_OUT.write_text(json.dumps(artifact, indent=2) + "\n", encoding="utf-8")

    # Verify exact numerical parity between Python EBM and pure JSON additive lookup
    max_diff = 0.0
    for row_idx in range(min(25, len(X_test))):
        row_vals = X_test.iloc[row_idx].to_dict()
        logit_val = float(artifact["intercept"])
        for t in artifact["terms"]:
            if t["kind"] == "main":
                idx = int(np.searchsorted(t["cuts"], float(row_vals[t["feature"]]), side="right"))
                idx = min(idx, len(t["scores"]) - 1)
                logit_val += float(t["scores"][idx])
            else:
                f0, f1 = t["features"]
                i0 = min(int(np.searchsorted(t["cuts"][0], float(row_vals[f0]), side="right")), len(t["scores"]) - 1)
                i1 = min(int(np.searchsorted(t["cuts"][1], float(row_vals[f1]), side="right")), len(t["scores"][i0]) - 1)
                logit_val += float(t["scores"][i0][i1])
        js_prob = 1.0 / (1.0 + float(np.exp(-logit_val)))
        py_prob = float(probs[row_idx])
        max_diff = max(max_diff, abs(js_prob - py_prob))

    print(f"Saved EBM challenger model to {MODEL_OUT}", flush=True)
    print(f"Metrics: {json.dumps(metrics)}", flush=True)
    print(f"Max Python vs JSON-lookup probability diff: {max_diff:.8f}", flush=True)


if __name__ == "__main__":
    main()
