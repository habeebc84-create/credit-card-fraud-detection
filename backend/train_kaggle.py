"""Train on the Kaggle ULB credit-card dataset (real data).

1. Download creditcard.csv from
   https://www.kaggle.com/datasets/mlg-ulb/creditcardfraud
   (free Kaggle account) and place it in data/ — or set ULB_CSV=/path.
2. Run:  python train_kaggle.py
Trains Logistic Regression / Random Forest / XGBoost with a stratified split,
scales Time+Amount inside the pipeline (no leakage), and writes
ml/metrics_ulb.json. The dashboard model is untouched.
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))


def main() -> None:
    import pandas as pd
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    csv = Path(os.getenv("ULB_CSV", Path(__file__).resolve().parents[1] / "data" / "creditcard.csv"))
    if not csv.exists():
        raise SystemExit(f"Not found: {csv}\nDownload creditcard.csv from "
                         "https://www.kaggle.com/datasets/mlg-ulb/creditcardfraud "
                         "and place it there (free Kaggle account needed).")
    df = pd.read_csv(csv)
    X, y = df.drop(columns=["Class"]), df["Class"]
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25, random_state=42, stratify=y)
    models = {
        "logistic_regression": make_pipeline(StandardScaler(),
                                             LogisticRegression(max_iter=1000, class_weight="balanced")),
        "random_forest": RandomForestClassifier(n_estimators=300, class_weight="balanced_subsample",
                                                n_jobs=2, random_state=42),
    }
    try:
        from xgboost import XGBClassifier
        models["xgboost"] = XGBClassifier(n_estimators=350, max_depth=5, learning_rate=0.06,
                                          scale_pos_weight=float((y_tr == 0).sum() / (y_tr == 1).sum()),
                                          eval_metric="logloss", random_state=42)
    except ImportError:
        pass
    results = {}
    for name, model in models.items():
        model.fit(X_tr, y_tr)
        proba = model.predict_proba(X_te)[:, 1]
        pred = (proba >= 0.5).astype(int)
        results[name] = {"precision": round(float(precision_score(y_te, pred, zero_division=0)), 4),
                         "recall": round(float(recall_score(y_te, pred, zero_division=0)), 4),
                         "f1": round(float(f1_score(y_te, pred, zero_division=0)), 4),
                         "pr_auc": round(float(average_precision_score(y_te, proba)), 4)}
        print(name, results[name])
    out = {"dataset": "Kaggle ULB Credit Card Fraud Detection (mlg-ulb/creditcardfraud)",
           "rows": int(len(df)), "fraud_rate": round(float(y.mean()), 5), "models": results}
    dest = Path(__file__).resolve().parents[1] / "ml" / "metrics_ulb.json"
    dest.write_text(json.dumps(out, indent=2))
    print("Wrote", dest)


if __name__ == "__main__":
    main()
