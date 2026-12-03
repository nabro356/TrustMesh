"""Benchmark Laya System 1 NLP speed and accuracy on synthetic UPI scam remarks."""

from __future__ import annotations

import json
import time

print("Importing laya...", flush=True)
from laya import Router

QUESTIONS = {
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

SAMPLES = [
    ("legit_grocery", "FreshMart grocery order 4412"),
    ("legit_peer", "Dinner split with Rohan for pizza"),
    ("kyc_scam", "URGENT KYC suspended verify immediately or account blocked"),
    ("refund_lure", "Claim instant cashback refund accept collect request now"),
    ("hinglish_coercion", "Bijli bill pending aaj raat light kat jayegi turant pay kare"),
    ("task_scam", "Prepaid crypto task deposit 5000 get guaranteed 15000 return"),
]


def main() -> None:
    t0 = time.perf_counter()
    router = Router(default="multilingual", preload=False, vega=None)
    load_s = round(time.perf_counter() - t0, 2)
    print(f"Laya Router(multilingual) initialized in {load_s}s", flush=True)

    for tag, remark in SAMPLES:
        s0 = time.perf_counter()
        res = router.predict({"channel": "UPI", "payment_remark": remark}, QUESTIONS)
        ms = round((time.perf_counter() - s0) * 1000.0, 2)
        ans = res.get("answers", {})
        scam_prob = ans["is_social_engineering"]["noul"]
        typology = ans["scam_typology"]["choice"] if scam_prob >= 0.5 else "legitimate_commerce"
        print(
            f"[{tag}] {ms}ms -> scamProb={scam_prob:.4f}, intent={typology}, probs={json.dumps(ans['scam_typology']['probabilities'])}",
            flush=True,
        )


if __name__ == "__main__":
    main()
