"""FraudShield API — real-time fraud scoring, alerts, investigation.

Run:  uvicorn app.main:app --reload --port 8000   (from backend/)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .datasets import DATASETS
from .ml import MERCHANT_RISK, Scorer, sample_transaction
from .models import Alert, AuditLog, Base, Customer, SessionLocal, Setting, Transaction, Watchlist, engine

scorer: Scorer | None = None
API_KEY = os.getenv("API_KEY", "")  # if set, writes require X-API-Key
HIGH, MEDIUM = 0.70, 0.40
STARTED = time.time()
THRESHOLDS = {"high": HIGH, "medium": MEDIUM}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global scorer
    Base.metadata.create_all(engine)
    with engine.begin() as conn:  # tiny migration for older DBs
        cols = [r[1] for r in conn.exec_driver_sql("PRAGMA table_info(transactions)")] \
            if engine.url.get_backend_name() == "sqlite" else []
        if cols and "is_important" not in cols:
            conn.exec_driver_sql("ALTER TABLE transactions ADD COLUMN is_important BOOLEAN DEFAULT 0")
            conn.exec_driver_sql("ALTER TABLE transactions ADD COLUMN anomaly_reasons VARCHAR(500) DEFAULT ''")
        if cols and "customer_id" not in cols:
            conn.exec_driver_sql("ALTER TABLE transactions ADD COLUMN customer_id INTEGER")
            conn.exec_driver_sql("ALTER TABLE transactions ADD COLUMN customer_name VARCHAR(80) DEFAULT ''")
    scorer = Scorer()  # trains + saves model on first run if missing
    with SessionLocal() as db:
        for row in db.scalars(select(Setting)):
            if row.key in THRESHOLDS:
                try: THRESHOLDS[row.key] = float(row.value)
                except ValueError: pass
        if db.scalar(select(func.count()).select_from(Transaction)) == 0:
            rng = np.random.default_rng(7)
            batch = [sample_transaction(rng) for _ in range(120)]
            for tx, sc in zip(batch, scorer.score_many(batch)):
                _persist(db, tx, source="seed", score=sc)
            db.commit()
        if db.scalar(select(func.count()).select_from(Customer)) == 0:
            seed_customers = [
                Customer(name="Aarav Sharma", email="aarav@example.com", phone="+91 9000000001",
                         city="Chennai", card_last4="4242"),
                Customer(name="Priya Nair", email="priya@example.com", phone="+91 9000000002",
                         city="Bengaluru", card_last4="1005"),
                Customer(name="Rohan Mehta", email="rohan@example.com", phone="+91 9000000003",
                         city="Mumbai", card_last4="7777"),
                Customer(name="Sneha Reddy", email="sneha@example.com", phone="+91 9000000004",
                         city="Hyderabad", card_last4="2020"),
                Customer(name="Kiran Kumar", email="kiran@example.com", phone="+91 9000000005",
                         city="Chennai", card_last4="9090"),
            ]
            db.add_all(seed_customers); db.flush()
            rows = list(db.scalars(select(Transaction).order_by(Transaction.id)))
            for i, row in enumerate(rows):
                c = seed_customers[i % len(seed_customers)]
                row.customer_id, row.customer_name = c.id, c.name
            db.commit()
    yield


app = FastAPI(title="FraudShield API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware,
                   allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173").split(","),
                   allow_origin_regex=r"https://fraudshield[a-z0-9-]*\.vercel\.app",
                   allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"], allow_headers=["Content-Type", "X-API-Key"])

_hits: dict[str, deque] = defaultdict(deque)


@app.middleware("http")
async def guard(request: Request, call_next):
    # Simple per-IP rate limit (60/min) + security headers.
    now, q = time.time(), _hits[request.client.host if request.client else "?"]
    while q and q[0] < now - 60:
        q.popleft()
    if len(q) >= 120:
        return JSONResponse({"detail": "Rate limit exceeded"}, status_code=429)
    q.append(now)
    resp = await call_next(request)
    resp.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                         "Referrer-Policy": "no-referrer"})
    return resp


def get_db():
    with SessionLocal() as db:
        yield db


def require_key(x_api_key: str = Header(default="")):
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(401, "Invalid or missing API key")


class TxIn(BaseModel):
    amount: float = Field(gt=0, le=1_000_000)
    hour: int = Field(ge=0, le=23)
    merchant: str = Field(min_length=1, max_length=40)
    country: str = Field(default="IN", min_length=2, max_length=2)
    country_mismatch: bool = False
    new_device: bool = False
    velocity_1h: int = Field(default=0, ge=0, le=200)
    distance_km: float = Field(default=0, ge=0, le=40000)
    card_age_days: int = Field(default=365, ge=0, le=20000)
    failed_attempts: int = Field(default=0, ge=0, le=50)
    is_international: bool = False
    card_last4: str = Field(default="0000", pattern=r"^\d{4}$")
    customer_id: int | None = None
    customer_name: str = Field(default="", max_length=80)


class SimulateIn(BaseModel):
    count: int = Field(default=20, ge=1, le=200)


class AlertPatch(BaseModel):
    status: str = Field(pattern=r"^(open|investigating|resolved|dismissed)$")
    note: str = Field(default="", max_length=300)


def _level(score: float) -> tuple[str, str]:
    return ("high", "block") if score >= THRESHOLDS["high"] else ("medium", "review") if score >= THRESHOLDS["medium"] else ("low", "approve")


def _audit(db: Session, action: str, detail: str = "") -> None:
    db.add(AuditLog(action=action, detail=detail[:300]))


def _anomalies(db: Session, tx: dict, score: float, watchlist_hit: bool) -> list[str]:
    """Bank-detail anomaly checks. Any hit marks the transaction IMPORTANT."""
    reasons = []
    amount = float(tx.get("amount", 0))
    card = str(tx.get("card_last4", ""))
    if watchlist_hit:
        reasons.append("Watchlist card/merchant match")
    if score >= THRESHOLDS["high"]:
        reasons.append(f"High fraud score {score:.4f}")
    if amount >= 50000:
        reasons.append(f"Large amount ₹{amount:,.0f}")
    if amount >= 10000 and amount % 1000 == 0:
        reasons.append("Round-amount transfer")
    if tx.get("country_mismatch"):
        reasons.append("Card country mismatch")
    if tx.get("is_international") and amount >= 10000:
        reasons.append("Large international transaction")
    if tx.get("new_device") and amount >= 10000:
        reasons.append("New device + large amount")
    if int(tx.get("velocity_1h", 0)) >= 5:
        reasons.append(f"High velocity {tx['velocity_1h']} tx/hour")
    if int(tx.get("failed_attempts", 0)) >= 3:
        reasons.append(f"{tx['failed_attempts']} failed attempts before this")
    if float(tx.get("distance_km", 0)) >= 1000:
        reasons.append(f"Far from home {tx['distance_km']:.0f} km")
    if int(tx.get("card_age_days", 999)) <= 30 and amount >= 10000:
        reasons.append("New card + large amount")
    if int(tx.get("hour", 12)) <= 4 and amount >= 10000:
        reasons.append("Large transaction at night")
    # Duplicate: same card + amount + merchant already seen
    dup = db.scalar(select(func.count()).select_from(Transaction).where(
        Transaction.card_last4 == card, Transaction.amount == amount,
        Transaction.merchant == tx["merchant"].lower()))
    if dup:
        reasons.append("Possible duplicate of an earlier transaction")
    # Amount outlier vs this merchant's average
    avg_amt = db.scalar(select(func.avg(Transaction.amount)).where(
        Transaction.merchant == tx["merchant"].lower()))
    if avg_amt and amount > max(5 * float(avg_amt), float(avg_amt) + 20000):
        reasons.append(f"Amount far above {tx['merchant']} average ₹{float(avg_amt):,.0f}")
    return reasons


def _persist(db: Session, tx: dict, source: str, score: float | None = None) -> Transaction:
    tx = {**tx, "merchant_risk": tx.get("merchant_risk", MERCHANT_RISK.get(tx["merchant"].lower(), 0.3))}
    score = scorer.score(tx) if score is None else score
    hit = db.scalar(select(Watchlist).where(
        ((Watchlist.kind == "card") & (Watchlist.value == str(tx.get("card_last4", "")))) |
        ((Watchlist.kind == "merchant") & (Watchlist.value == tx["merchant"].lower()))))
    if hit:
        score = min(0.99, score + 0.35)
        _audit(db, "watchlist_hit", f"{hit.kind} {hit.value} matched ({hit.reason})")
    level, decision = _level(score)
    if tx.get("customer_id") and not tx.get("customer_name"):
        cust = db.get(Customer, tx["customer_id"])
        if cust: tx["customer_name"] = cust.name
    reasons = _anomalies(db, tx, score, bool(hit))
    row = Transaction(**{k: tx[k] for k in Transaction.__table__.columns.keys()
                         if k in tx and k not in ("id", "created_at")},
                      risk_score=round(score, 4), risk_level=level, decision=decision, source=source,
                      is_important=bool(reasons), anomaly_reasons="; ".join(reasons))
    db.add(row)
    db.flush()
    if level in ("high", "medium") or reasons:
        db.add(Alert(transaction_id=row.id))
    if reasons:
        _audit(db, "important_transaction", f"tx #{row.id}: {'; '.join(reasons)[:220]}")
    return row


@app.get("/health")
def health():
    return {"status": "ok", "model": scorer.model_name if scorer else None}


@app.get("/api/stats")
def stats(db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(Transaction)) or 0
    by_level = dict(db.execute(select(Transaction.risk_level, func.count())
                               .group_by(Transaction.risk_level)).all())
    open_alerts = db.scalar(select(func.count()).select_from(Alert).where(Alert.status.in_(["open", "investigating"]))) or 0
    blocked_amount = db.scalar(select(func.coalesce(func.sum(Transaction.amount), 0))
                               .where(Transaction.decision == "block")) or 0
    avg = db.scalar(select(func.coalesce(func.avg(Transaction.risk_score), 0))) or 0
    important = db.scalar(select(func.count()).select_from(Transaction)
                          .where(Transaction.is_important.is_(True))) or 0
    return {"total_transactions": total, "by_risk_level": by_level, "open_alerts": open_alerts,
            "important_transactions": important,
            "blocked_amount": round(float(blocked_amount), 2), "avg_risk_score": round(float(avg), 4),
            "model": scorer.model_name, "data_note": "Seed/simulated rows are synthetic demo data."}


@app.get("/api/transactions")
def list_transactions(risk: str | None = Query(default=None, pattern=r"^(low|medium|high)$"),
                      decision: str | None = Query(default=None, pattern=r"^(approve|review|block)$"),
                      source: str | None = Query(default=None, max_length=20),
                      merchant: str | None = Query(default=None, max_length=40),
                      min_amount: float | None = Query(default=None, ge=0),
                      important: bool | None = Query(default=None),
                      limit: int = Query(default=50, ge=1, le=500),
                      offset: int = Query(default=0, ge=0), db: Session = Depends(get_db)):
    q = select(Transaction).order_by(Transaction.id.desc())
    if risk: q = q.where(Transaction.risk_level == risk)
    if decision: q = q.where(Transaction.decision == decision)
    if source: q = q.where(Transaction.source == source)
    if merchant: q = q.where(Transaction.merchant == merchant.lower())
    if min_amount is not None: q = q.where(Transaction.amount >= min_amount)
    if important is not None: q = q.where(Transaction.is_important.is_(important))
    return [t.to_dict() for t in db.scalars(q.limit(limit).offset(offset))]


@app.post("/api/transactions", status_code=201, dependencies=[Depends(require_key)])
def create_transaction(tx: TxIn, db: Session = Depends(get_db)):
    row = _persist(db, tx.model_dump(), source="api")
    _audit(db, "score_transaction", f"tx #{row.id} {row.merchant} score {row.risk_score:.4f} {row.decision}")
    db.commit()
    return {**row.to_dict(), "explanation": scorer.explain(row.to_dict())}


@app.get("/api/transactions/{tx_id}")
def get_transaction(tx_id: int, db: Session = Depends(get_db)):
    row = db.get(Transaction, tx_id)
    if not row:
        raise HTTPException(404, "Transaction not found")
    return {**row.to_dict(), "explanation": scorer.explain(row.to_dict())}


@app.get("/api/alerts")
def list_alerts(status: str | None = Query(default=None, pattern=r"^(open|investigating|resolved|dismissed)$"),
                limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)):
    q = select(Alert).order_by(Alert.id.desc()).limit(limit)
    if status:
        q = q.where(Alert.status == status)
    return [a.to_dict() for a in db.scalars(q)]


@app.patch("/api/alerts/{alert_id}", dependencies=[Depends(require_key)])
def patch_alert(alert_id: int, body: AlertPatch, db: Session = Depends(get_db)):
    alert = db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.status, alert.note = body.status, body.note
    _audit(db, "alert_update", f"alert #{alert.id} -> {body.status}")
    db.commit()
    return alert.to_dict()


@app.post("/api/simulate", dependencies=[Depends(require_key)])
def simulate(body: SimulateIn, db: Session = Depends(get_db)):
    rng = np.random.default_rng()
    batch = [sample_transaction(rng) for _ in range(body.count)]
    rows = [_persist(db, tx, source="simulate", score=sc)
            for tx, sc in zip(batch, scorer.score_many(batch))]
    _audit(db, "simulate", f"{len(rows)} transactions simulated")
    db.commit()
    return {"created": len(rows),
            "high": sum(r.risk_level == "high" for r in rows),
            "medium": sum(r.risk_level == "medium" for r in rows),
            "low": sum(r.risk_level == "low" for r in rows)}


@app.get("/api/model/metrics")
def metrics():
    return scorer.metrics


@app.get("/api/datasets")
def datasets():
    """Kaggle dataset registry (see docs/DATASETS.md)."""
    return DATASETS


@app.get("/api/analytics")
def analytics(db: Session = Depends(get_db)):
    """Merchant / decision / hour breakdowns for the dashboard."""
    merchants = db.execute(select(Transaction.merchant, func.count(),
                                  func.coalesce(func.sum(Transaction.amount), 0),
                                  func.coalesce(func.avg(Transaction.risk_score), 0))
                           .group_by(Transaction.merchant)
                           .order_by(func.count().desc())).all()
    decisions = dict(db.execute(select(Transaction.decision, func.count())
                                .group_by(Transaction.decision)).all())
    hours = dict(db.execute(select(Transaction.hour, func.count())
                            .group_by(Transaction.hour)).all())
    sources = dict(db.execute(select(Transaction.source, func.count())
                              .group_by(Transaction.source)).all())
    return {"merchants": [{"merchant": m, "count": c, "amount": round(float(a), 2),
                           "avg_risk": round(float(r), 4)} for m, c, a, r in merchants],
            "decisions": decisions, "by_hour": {str(h): hours.get(h, 0) for h in range(24)},
            "sources": sources}


@app.get("/api/activity")
def activity(limit: int = Query(default=20, ge=1, le=100), db: Session = Depends(get_db)):
    """Recent activity feed: newest transactions and alert state."""
    txs = db.scalars(select(Transaction).order_by(Transaction.id.desc()).limit(limit))
    return [{"id": t.id, "at": t.created_at.isoformat() if t.created_at else None,
             "text": f"Transaction #{t.id} {t.merchant} scored {t.risk_score:.4f} ({t.risk_level}) via {t.source}"}
            for t in txs]


class SettingsIn(BaseModel):
    high: float = Field(ge=0.05, le=0.99)
    medium: float = Field(ge=0.01, le=0.98)


@app.get("/api/settings")
def get_settings():
    return {"thresholds": THRESHOLDS,
            "note": "Score >= high: block. Score >= medium: review. Below: approve."}


@app.put("/api/settings", dependencies=[Depends(require_key)])
def put_settings(body: SettingsIn, db: Session = Depends(get_db)):
    if body.medium >= body.high:
        raise HTTPException(422, "medium threshold must be below high threshold")
    THRESHOLDS.update({"high": body.high, "medium": body.medium})
    for k, v in THRESHOLDS.items():
        db.merge(Setting(key=k, value=str(v)))
    _audit(db, "settings_update", f"thresholds high={body.high} medium={body.medium}")
    db.commit()
    return {"thresholds": THRESHOLDS}


class WatchlistIn(BaseModel):
    kind: str = Field(pattern=r"^(card|merchant)$")
    value: str = Field(min_length=1, max_length=60)
    reason: str = Field(default="", max_length=200)


@app.get("/api/watchlist")
def list_watchlist(db: Session = Depends(get_db)):
    return [w.to_dict() for w in db.scalars(select(Watchlist).order_by(Watchlist.id.desc()))]


@app.post("/api/watchlist", status_code=201, dependencies=[Depends(require_key)])
def add_watchlist(body: WatchlistIn, db: Session = Depends(get_db)):
    value = body.value.strip().lower() if body.kind == "merchant" else body.value.strip()
    if body.kind == "card" and not (value.isdigit() and len(value) == 4):
        raise HTTPException(422, "card watchlist value must be the 4 last digits")
    row = Watchlist(kind=body.kind, value=value, reason=body.reason)
    db.add(row)
    _audit(db, "watchlist_add", f"{body.kind} {value} {body.reason}")
    db.commit()
    return row.to_dict()


@app.delete("/api/watchlist/{item_id}", dependencies=[Depends(require_key)])
def delete_watchlist(item_id: int, db: Session = Depends(get_db)):
    row = db.get(Watchlist, item_id)
    if not row:
        raise HTTPException(404, "Watchlist item not found")
    _audit(db, "watchlist_remove", f"{row.kind} {row.value}")
    db.delete(row)
    db.commit()
    return {"deleted": item_id}


@app.get("/api/audit")
def audit(limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)):
    return [a.to_dict() for a in db.scalars(
        select(AuditLog).order_by(AuditLog.id.desc()).limit(limit))]


@app.get("/api/system")
def system(db: Session = Depends(get_db)):
    def count(model): return db.scalar(select(func.count()).select_from(model)) or 0
    return {"status": "ok", "version": app.version, "model": scorer.model_name,
            "uptime_seconds": round(time.time() - STARTED),
            "database": engine.url.get_backend_name(),
            "thresholds": THRESHOLDS,
            "counts": {"transactions": count(Transaction), "alerts": count(Alert),
                       "watchlist": count(Watchlist), "audit_log": count(AuditLog), "customers": count(Customer)},
            "data_note": "Demo data is synthetic. Free hosting resets the database on redeploy."}


class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=20)
    city: str = Field(default="", max_length=60)
    card_last4: str = Field(default="", pattern=r"^(\d{4})?$")


@app.get("/api/customers")
def list_customers(db: Session = Depends(get_db)):
    out = []
    for c in db.scalars(select(Customer).order_by(Customer.id)):
        txs = select(Transaction).where(Transaction.customer_id == c.id)
        out.append({**c.to_dict(),
            "transactions": db.scalar(select(func.count()).select_from(
                txs.subquery())) or 0,
            "total_amount": round(float(db.scalar(
                select(func.coalesce(func.sum(Transaction.amount), 0))
                .where(Transaction.customer_id == c.id)) or 0), 2),
            "important": db.scalar(select(func.count()).select_from(Transaction).where(
                Transaction.customer_id == c.id,
                Transaction.is_important.is_(True))) or 0,
            "blocked": db.scalar(select(func.count()).select_from(Transaction).where(
                Transaction.customer_id == c.id,
                Transaction.decision == "block")) or 0})
    return out


@app.post("/api/customers", status_code=201, dependencies=[Depends(require_key)])
def add_customer(body: CustomerIn, db: Session = Depends(get_db)):
    row = Customer(**body.model_dump())
    db.add(row)
    _audit(db, "customer_add", body.name)
    db.commit()
    return row.to_dict()


@app.get("/api/customers/{customer_id}/transactions")
def customer_transactions(customer_id: int, limit: int = Query(default=100, ge=1, le=500),
                          db: Session = Depends(get_db)):
    if not db.get(Customer, customer_id):
        raise HTTPException(404, "Customer not found")
    return [t.to_dict() for t in db.scalars(
        select(Transaction).where(Transaction.customer_id == customer_id)
        .order_by(Transaction.id.desc()).limit(limit))]
