# FraudShield — Real-Time Fraud Detection & Risk Intelligence Platform

End-to-end fraud detection: a trained ML model scores transactions in real
time, high-risk ones create investigation alerts, every score is explainable,
and a Kafka pipeline streams transactions through the same scoring path.

**Skills:** Python · XGBoost · Random Forest · Logistic Regression · Kafka ·
FastAPI · PostgreSQL · SHAP (optional) · Docker · React

> Honesty note: training/demo data is **synthetic** (seeded generator in
> `backend/app/ml.py`), not real bank data. Metrics are on held-out synthetic
> data. Explanations use SHAP when `shap` is installed, otherwise a labelled
> feature-contribution fallback — the API response says which method was used.

## Architecture

```
Kafka producer ──▶ topic "transactions" ──▶ Kafka consumer ─┐
                                                            ├─▶ ML scorer ─▶ PostgreSQL/SQLite
React dashboard ─▶ FastAPI (/api/*) ────────────────────────┘        └─▶ alerts (medium/high risk)
```

## Model results (held-out synthetic test set, 2,000 rows)

| Model | Precision | Recall | F1 | PR-AUC |
|---|---|---|---|---|
| Logistic Regression | 0.589 | 0.974 | 0.734 | 0.930 |
| **Random Forest ★ served** | **0.967** | **0.756** | **0.849** | **0.955** |
| XGBoost | 0.854 | 0.897 | 0.875 | 0.954 |

Best model is picked automatically by PR-AUC at training time and saved to
`ml/model.joblib` with `ml/metrics.json`.

## Run locally (no Docker)

```bash
# 1) Backend + ML (trains automatically on first start if no model exists)
cd backend
python -m venv .venv && .venv/Scripts/activate   # Windows;  source .venv/bin/activate on Linux/Mac
pip install -r requirements.txt
python train.py                                   # optional: retrain + print metrics
uvicorn app.main:app --reload --port 8000         # API docs: http://localhost:8000/docs

# 2) Frontend (new terminal)
cd frontend
npm install
npm run dev                                       # http://localhost:5173
```

The dashboard loads real data from the API (120 synthetic seed transactions on
first start). Use **Simulate 25 transactions**, score a transaction manually,
click any transaction for its explanation, and resolve alerts.

## Run everything with Docker (PostgreSQL + Kafka + API + dashboard)

```bash
docker compose up --build
# Dashboard http://localhost:8080 · API http://localhost:8000/docs
```

## Kafka streaming

```bash
docker compose up kafka -d
pip install kafka-python
python streaming/producer.py 50     # sends 50 synthetic transactions
python streaming/consumer.py        # scores + persists + alerts (Ctrl+C to stop)
```

Without a broker both scripts exit with a clear error — no fake success.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | status + served model |
| GET | `/api/stats` | totals, risk distribution, open alerts, blocked amount |
| GET | `/api/transactions?risk=high&limit=50` | list transactions |
| POST | `/api/transactions` | score + store (+ alert if medium/high), returns explanation |
| GET | `/api/transactions/{id}` | one transaction + explanation |
| GET | `/api/alerts?status=open` | investigation queue |
| PATCH | `/api/alerts/{id}` | investigating / resolved / dismissed + note |
| POST | `/api/simulate` | generate + score N synthetic transactions |
| GET | `/api/model/metrics` | per-model precision/recall/F1/PR-AUC |

Writes require header `X-API-Key` when the `API_KEY` env var is set.
Input is validated server-side (amount > 0, hour 0–23, card_last4 = 4 digits…),
rate-limited per IP, CORS-restricted, security headers on every response,
secrets only via env vars (`.env.example`, never committed).

## Kaggle datasets

Best 5 fraud datasets on Kaggle (ULB, IEEE-CIS, Sparkov, PaySim, IBM TabFormer)
are registered in `backend/app/datasets.py` with links, sizes and licences —
see [docs/DATASETS.md](docs/DATASETS.md). Train on the real ULB data:

```bash
# put creditcard.csv from Kaggle into data/, then:
cd backend && python train_kaggle.py
```

## Tests

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest tests -q
```

## Project structure

```
backend/app/main.py    FastAPI endpoints, alerts, simulation
backend/app/ml.py      synthetic data, training (3 models), scoring, explanations
backend/app/models.py  SQLAlchemy models (SQLite local / PostgreSQL in Docker)
backend/train.py       retrain + save best model
streaming/             Kafka producer + consumer
frontend/src/          React dashboard (Overview / Transactions / Alerts / Model)
docker-compose.yml     PostgreSQL + Kafka (KRaft) + backend + frontend
ml/metrics.json        last training metrics
```

## Portfolio description

An end-to-end intelligent fraud detection platform combining machine learning,
real-time event streaming and explainable AI to identify suspicious financial
transactions and support risk investigations.
