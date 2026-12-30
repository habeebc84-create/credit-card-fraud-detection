"""Best Kaggle fraud datasets — registry + download helper.

Kaggle downloads need a free Kaggle account (IEEE-CIS also needs joining the
competition and accepting its rules). This module never asks for credentials
in chat: use `kagglehub` (it reads ~/.kaggle/kaggle.json) or download the CSV
from the Kaggle page yourself and drop it in data/.
Datasets are NOT redistributed in this repo; each keeps its own licence.
"""

DATASETS = [
    {
        "key": "ulb",
        "name": "Credit Card Fraud Detection (ULB / Worldline)",
        "kaggle": "mlg-ulb/creditcardfraud",
        "url": "https://www.kaggle.com/datasets/mlg-ulb/creditcardfraud",
        "rows": 284807, "fraud_rate": 0.00172, "type": "real",
        "file": "creditcard.csv", "target": "Class",
        "best_for": "First real benchmark; PR-AUC practice. Features V1-V28 are PCA-anonymised.",
        "licence": "ODbL (see Kaggle page)",
    },
    {
        "key": "ieee_cis",
        "name": "IEEE-CIS Fraud Detection (Vesta)",
        "kaggle": "competition: ieee-fraud-detection",
        "url": "https://www.kaggle.com/c/ieee-fraud-detection",
        "rows": 590540, "fraud_rate": 0.035, "type": "real (e-commerce)",
        "file": "train_transaction.csv + train_identity.csv", "target": "isFraud",
        "best_for": "Closest to real e-commerce fraud; 400+ features, joins, feature engineering.",
        "licence": "Competition terms, non-commercial; join competition to download",
    },
    {
        "key": "sparkov",
        "name": "Credit Card Transactions Fraud Detection (Sparkov)",
        "kaggle": "kartik2112/fraud-detection",
        "url": "https://www.kaggle.com/datasets/kartik2112/fraud-detection",
        "rows": 1852394, "fraud_rate": 0.0052, "type": "simulated",
        "file": "fraudTrain.csv / fraudTest.csv", "target": "is_fraud",
        "best_for": "Readable features (merchant, category, location, time) — best fit for this dashboard's schema.",
        "licence": "CC0 (see Kaggle page)",
    },
    {
        "key": "paysim",
        "name": "Synthetic Financial Datasets For Fraud Detection (PaySim)",
        "kaggle": "ealaxi/paysim1",
        "url": "https://www.kaggle.com/datasets/ealaxi/paysim1",
        "rows": 6362620, "fraud_rate": 0.0013, "type": "simulated (mobile money)",
        "file": "PS_20174392719_1491204439457_log.csv", "target": "isFraud",
        "best_for": "Big-data / streaming practice (Kafka pipeline) at 6.3M rows.",
        "licence": "CC BY-SA 4.0 (see Kaggle page)",
    },
    {
        "key": "ibm_tabformer",
        "name": "IBM Credit Card Fraud / TabFormer (synthetic)",
        "kaggle": "ealtman2019/credit-card-transactions",
        "url": "https://www.kaggle.com/datasets/ealtman2019/credit-card-transactions",
        "rows": 24386900, "fraud_rate": 0.0012, "type": "simulated",
        "file": "card_transaction.v1.csv", "target": "Is Fraud?",
        "best_for": "Sequence models over 29 years of transactions; large-scale training.",
        "licence": "See Kaggle page",
    },
]


def download(key: str) -> str:
    """Download via kagglehub if installed + Kaggle credentials configured.

    Returns the local path. Raises RuntimeError with plain instructions
    otherwise — never fakes a download.
    """
    ds = next((d for d in DATASETS if d["key"] == key), None)
    if ds is None:
        raise ValueError(f"Unknown dataset '{key}'. Keys: {[d['key'] for d in DATASETS]}")
    if ":" in ds["kaggle"]:
        raise RuntimeError(f"{ds['name']}: join the competition and accept rules at {ds['url']}, "
                           "then download the CSVs into data/ manually.")
    try:
        import kagglehub
    except ImportError:
        raise RuntimeError("kagglehub not installed. Run: pip install kagglehub, put your "
                           "kaggle.json in ~/.kaggle/, or download manually from " + ds["url"])
    return kagglehub.dataset_download(ds["kaggle"])
