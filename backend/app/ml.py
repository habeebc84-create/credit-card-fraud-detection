"""FraudShield ML: synthetic data, training, inference, explanations.

Honesty note: training data is SYNTHETIC (seeded generator below), not real
bank data. Metrics describe performance on held-out synthetic data only.
SHAP is used when the `shap` package is installed; otherwise a labelled
feature-contribution fallback is returned (method field says which).
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np

FEATURES = [
    "amount", "hour", "merchant_risk", "country_mismatch", "new_device",
    "velocity_1h", "distance_km", "card_age_days", "failed_attempts",
    "is_international",
]
MODEL_DIR = Path(os.getenv("MODEL_DIR", Path(__file__).resolve().parents[2] / "ml"))
MODEL_PATH = MODEL_DIR / "model.joblib"
METRICS_PATH = MODEL_DIR / "metrics.json"

MERCHANTS = ["grocery", "fuel", "electronics", "travel", "crypto", "luxury", "food", "pharmacy"]
MERCHANT_RISK = {"grocery": 0.05, "fuel": 0.1, "electronics": 0.45, "travel": 0.35,
                 "crypto": 0.9, "luxury": 0.6, "food": 0.08, "pharmacy": 0.12}


def generate(n: int = 6000, seed: int = 42) -> tuple[np.ndarray, np.ndarray]:
    """Seeded synthetic transactions. Fraud ~4%, with learnable patterns."""
    rng = np.random.default_rng(seed)
    y = (rng.random(n) < 0.04).astype(int)
    amount = np.where(y, rng.lognormal(6.3, 1.15, n), rng.lognormal(4.9, 1.05, n))
    hour = np.where(y, np.where(rng.random(n)<0.45, rng.choice([0,1,2,3,23], n), rng.integers(0,24,n)), rng.integers(5, 24, n))
    merchant_risk = np.where(y, rng.beta(3.2, 2.4, n), rng.beta(2, 5, n))
    country_mismatch = (rng.random(n) < np.where(y, 0.38, 0.06)).astype(float)
    new_device = (rng.random(n) < np.where(y, 0.42, 0.12)).astype(float)
    velocity = np.where(y, rng.poisson(3.6, n), rng.poisson(1.4, n)).astype(float)
    distance = np.where(y, rng.lognormal(5.2, 1.4, n), rng.lognormal(3.0, 1.2, n))
    card_age = np.where(y, rng.integers(1, 1200, n), rng.integers(60, 3000, n)).astype(float)
    failed = np.where(y, rng.poisson(1.5, n), rng.poisson(0.35, n)).astype(float)
    intl = (rng.random(n) < np.where(y, 0.36, 0.09)).astype(float)
    X = np.column_stack([amount, hour, merchant_risk, country_mismatch, new_device,
                         velocity, distance, card_age, failed, intl])
    return X, y


def sample_transaction(rng: np.random.Generator, fraud_bias: float = 0.18) -> dict:
    """One synthetic transaction dict for simulation / Kafka producer."""
    fraud = rng.random() < fraud_bias
    merchant = str(rng.choice(MERCHANTS, p=[.2, .12, .14, .1, .08, .08, .2, .08] if fraud
                               else [.3, .15, .08, .05, .01, .03, .3, .08]))
    return {
        "amount": round(float(rng.lognormal(7.2 if fraud else 4.6, 0.9)), 2),
        "hour": int(rng.choice([0, 1, 2, 3, 23])) if fraud else int(rng.integers(6, 23)),
        "merchant": merchant,
        "merchant_risk": MERCHANT_RISK[merchant],
        "country_mismatch": bool(rng.random() < (0.55 if fraud else 0.03)),
        "new_device": bool(rng.random() < (0.6 if fraud else 0.08)),
        "velocity_1h": int(rng.poisson(6 if fraud else 1)),
        "distance_km": round(float(rng.lognormal(6.5 if fraud else 2.5, 1.0)), 1),
        "card_age_days": int(rng.integers(1, 400) if fraud else rng.integers(90, 3000)),
        "failed_attempts": int(rng.poisson(2.2 if fraud else 0.15)),
        "is_international": bool(rng.random() < (0.5 if fraud else 0.05)),
        "card_last4": str(rng.integers(1000, 10000)),
        "country": str(rng.choice(["IN", "AE", "SG", "US", "GB"] if fraud else ["IN", "IN", "IN", "AE"])),
    }


def to_vector(tx: dict) -> np.ndarray:
    return np.array([[float(tx[f]) for f in FEATURES]], dtype=float)


def train(seed: int = 42) -> dict:
    """Train LogReg / RandomForest / XGBoost, keep best by PR-AUC, save it."""
    import joblib
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    X, y = generate(8000, seed)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25, random_state=seed, stratify=y)
    candidates = {
        "logistic_regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000, class_weight="balanced")),
        "random_forest": RandomForestClassifier(n_estimators=300, class_weight="balanced_subsample",
                                                n_jobs=2, random_state=seed),
    }
    try:
        from xgboost import XGBClassifier
        candidates["xgboost"] = XGBClassifier(n_estimators=350, max_depth=5, learning_rate=0.06,
                                              subsample=0.9, colsample_bytree=0.9,
                                              scale_pos_weight=float((y_tr == 0).sum() / max((y_tr == 1).sum(), 1)),
                                              eval_metric="logloss", random_state=seed)
    except ImportError:
        pass

    results, fitted = {}, {}
    for name, model in candidates.items():
        model.fit(X_tr, y_tr)
        proba = model.predict_proba(X_te)[:, 1]
        pred = (proba >= 0.5).astype(int)
        results[name] = {
            "precision": round(float(precision_score(y_te, pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_te, pred, zero_division=0)), 4),
            "f1": round(float(f1_score(y_te, pred, zero_division=0)), 4),
            "pr_auc": round(float(average_precision_score(y_te, proba)), 4),
        }
        fitted[name] = model

    best = max(results, key=lambda k: results[k]["pr_auc"])
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": fitted[best], "name": best, "features": FEATURES}, MODEL_PATH)
    metrics = {"best_model": best, "models": results, "features": FEATURES,
               "train_rows": int(len(X_tr)), "test_rows": int(len(X_te)),
               "fraud_rate": round(float(y.mean()), 4),
               "data": "synthetic (seeded generator in backend/app/ml.py) — not real bank data"}
    METRICS_PATH.write_text(json.dumps(metrics, indent=2))
    return metrics


class Scorer:
    def __init__(self) -> None:
        self.bundle = None
        self.metrics: dict = {}
        self.load()

    def load(self) -> None:
        import joblib
        if not MODEL_PATH.exists():
            self.metrics = train()
        else:
            self.metrics = json.loads(METRICS_PATH.read_text()) if METRICS_PATH.exists() else {}
        self.bundle = joblib.load(MODEL_PATH)

    @property
    def model_name(self) -> str:
        return self.bundle["name"]

    def score(self, tx: dict) -> float:
        return float(self.bundle["model"].predict_proba(to_vector(tx))[0, 1])

    def score_many(self, txs: list[dict]) -> list[float]:
        X = np.vstack([to_vector(t)[0] for t in txs])
        return [float(v) for v in self.bundle["model"].predict_proba(X)[:, 1]]

    def explain(self, tx: dict, top: int = 5) -> dict:
        """SHAP when available, else labelled contribution fallback."""
        model = self.bundle["model"]
        x = to_vector(tx)
        try:
            import shap  # optional dependency
            explainer = shap.TreeExplainer(model)
            values = np.asarray(explainer.shap_values(x))
            if values.ndim == 3:
                values = values[:, :, 1]
            contrib = values[0]
            method = "shap"
        except Exception:
            # Fallback: deviation from a typical-legit profile x model importance.
            legit = np.array([120, 13, 0.15, 0, 0, 1, 15, 900, 0, 0], dtype=float)
            scale = np.array([800, 6, 0.3, 1, 1, 4, 600, 800, 2, 1], dtype=float)
            imp = getattr(model, "feature_importances_", None)
            if imp is None and hasattr(model, "named_steps"):
                coef = np.abs(model.named_steps["logisticregression"].coef_[0])
                imp = coef / coef.sum()
            contrib = ((x[0] - legit) / scale) * np.asarray(imp, dtype=float)
            contrib[7] = -contrib[7]  # younger card = riskier
            method = "feature_contribution_fallback (install shap for SHAP values)"
        order = np.argsort(-np.abs(contrib))[:top]
        return {"method": method, "model": self.model_name,
                "reasons": [{"feature": FEATURES[i], "value": float(tx[FEATURES[i]]),
                             "contribution": round(float(contrib[i]), 4),
                             "direction": "increases_risk" if contrib[i] > 0 else "decreases_risk"}
                            for i in order]}
