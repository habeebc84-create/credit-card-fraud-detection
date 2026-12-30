# Best Kaggle fraud datasets for FraudShield

| # | Dataset | Rows | Fraud | Type | Best for |
|---|---|---|---|---|---|
| 1 | [ULB Credit Card Fraud](https://www.kaggle.com/datasets/mlg-ulb/creditcardfraud) | 284,807 | 0.172% | Real | First real benchmark, PR-AUC. V1–V28 are PCA-anonymised |
| 2 | [IEEE-CIS Fraud Detection](https://www.kaggle.com/c/ieee-fraud-detection) | 590,540 | 3.5% | Real e-commerce | Closest to real fraud work; 400+ features, joins. Join competition to download |
| 3 | [Sparkov Credit Card Transactions](https://www.kaggle.com/datasets/kartik2112/fraud-detection) | 1,852,394 | 0.52% | Simulated | Readable merchant/category/location features — best fit for this dashboard |
| 4 | [PaySim](https://www.kaggle.com/datasets/ealaxi/paysim1) | 6,362,620 | 0.13% | Simulated mobile money | Streaming/Kafka practice at scale |
| 5 | [IBM TabFormer Credit Card](https://www.kaggle.com/datasets/ealtman2019/credit-card-transactions) | 24,386,900 | 0.12% | Simulated | Sequence models, 29 years of transactions |

Registry in code: `backend/app/datasets.py` (`DATASETS`, `download(key)` via
kagglehub). Datasets are not redistributed in this repo; each keeps its own
licence. Kaggle downloads need a free Kaggle account — credentials go in
`~/.kaggle/kaggle.json`, never in chat or in the repo.

## Train on real ULB data

```bash
# download creditcard.csv from Kaggle into data/, then:
cd backend && python train_kaggle.py   # writes ml/metrics_ulb.json
```

## Which one should you use?
- **Placement/interview:** ULB (everyone knows it) + IEEE-CIS (shows real feature engineering).
- **This dashboard's schema:** Sparkov — its merchant/category/location/time fields map onto FraudShield.
- **Kafka demo at scale:** PaySim.
