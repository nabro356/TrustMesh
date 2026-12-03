"""Local Laya System 1 NLP sidecar for TrustMesh UPI remark & collect-note screening."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, Dict, Optional

if (Path.home() / ".cache" / "huggingface" / "hub" / "models--convaiinnovations--laya").exists():
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="TrustMesh Laya System 1 Sidecar", version="1.1.0")

SCAM_QUESTIONS = {
    "is_social_engineering": {
        "type": "noul",
        "instructions": "Is this UPI payment remark attempting social engineering, urgency coercion, fake KYC threat, or a fake refund/collect deception?",
        "criteria": {
            "true": "The note uses urgency, threat, fake KYC/utility warning, guaranteed investment returns, or refund/prize lure to trick the sender.",
            "false": "The note is an ordinary merchant order, bill, lunch split, rent, or peer payment with no scam or coercion signal.",
        },
    },
    "scam_typology": {
        "type": "choice",
        "instructions": "If this remark is deceptive or coercive, which fraud typology does it best match?",
        "criteria": {
            "kyc_or_account_block_scam": "Claims bank account, UPI, or KYC is suspended/blocked and demands immediate verification or payment.",
            "fake_refund_or_collect_lure": "Promises cashback, prize, lottery, or refund if the user pays or approves a collect request.",
            "urgency_or_authority_coercion": "Threatens electricity/utility disconnection, legal action, police, or customs penalty unless paid urgently.",
            "investment_or_task_scam": "Promises guaranteed returns, crypto/trading profits, or prepaid task-completion payouts.",
        },
    },
}


class RemarkRequest(BaseModel):
    remark: str = Field(..., min_length=1, max_length=600)
    amountInr: Optional[float] = None
    payeeType: Optional[str] = None
    channel: Optional[str] = "UPI"


class LayaEngine:
    def __init__(self) -> None:
        self._router = None
        self._load_error: Optional[str] = None
        self._loading = False
        self._default_model = os.environ.get("LAYA_MODEL_MODE", "multilingual")

    def ensure_loaded(self):
        if self._router is not None:
            return self._router
        if self._load_error is not None:
            raise RuntimeError(self._load_error)
        self._loading = True
        try:
            from laya import Router

            preload = os.environ.get("LAYA_PRELOAD", "false").lower() == "true"
            self._router = Router(default=self._default_model, preload=preload, vega=None)
            return self._router
        except Exception as exc:  # pragma: no cover - runtime safety
            self._load_error = str(exc)
            raise
        finally:
            self._loading = False

    def status(self) -> Dict[str, Any]:
        return {
            "provider": "Laya System 1",
            "defaultLane": self._default_model,
            "loaded": self._router is not None,
            "loading": self._loading,
            "error": self._load_error,
        }


engine = LayaEngine()


@app.on_event("startup")
def warm_up() -> None:
    if os.environ.get("LAYA_WARMUP", "true").lower() == "true":
        try:
            router = engine.ensure_loaded()
            # Warm both English and multilingual lanes so live requests stay ~410ms on CPU
            router.predict({"channel": "UPI", "payment_remark": "FreshMart grocery order 4412"}, SCAM_QUESTIONS)
            router.predict({"channel": "UPI", "payment_remark": "बिजली बिल तुरंत जमा करें"}, SCAM_QUESTIONS)
        except Exception:
            pass


@app.get("/health")
def health() -> Dict[str, Any]:
    return {"ok": True, **engine.status()}


@app.post("/analyze-remark")
def analyze_remark(req: RemarkRequest) -> Dict[str, Any]:
    started = time.perf_counter()
    router = engine.ensure_loaded()
    state = {
        "channel": req.channel or "UPI",
        "payment_remark": req.remark.strip(),
    }
    raw = router.predict(state, SCAM_QUESTIONS)
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)

    answers = raw.get("answers", {})
    noul_ans = answers.get("is_social_engineering", {})
    typology_ans = answers.get("scam_typology", {})

    scam_prob = float(noul_ans.get("noul", 0.0) if isinstance(noul_ans, dict) else (noul_ans or 0.0))
    scam_prob = max(0.0, min(1.0, scam_prob))

    intent_probs = typology_ans.get("probabilities", {}) if isinstance(typology_ans, dict) else {}
    top_typology = typology_ans.get("choice") if isinstance(typology_ans, dict) else None
    intent = top_typology if (scam_prob >= 0.5 and top_typology) else "legitimate_commerce"

    return {
        "provider": "Laya System 1",
        "model": raw.get("routing", {}).get("model", engine._default_model),
        "lang": raw.get("routing", {}).get("lang"),
        "intent": intent,
        "intentProbs": intent_probs,
        "scamProbability": round(scam_prob, 4),
        "latencyMs": elapsed_ms,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("LAYA_PORT", "4175"))
    uvicorn.run(app, host="127.0.0.1", port=port)
