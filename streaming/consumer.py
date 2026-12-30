"""Kafka consumer: scores each streamed transaction with the trained model,
persists it, and creates alerts for medium/high risk (same pipeline as API).

Usage:  KAFKA_BOOTSTRAP=localhost:9092 python consumer.py
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.main import _persist, scorer as _s  # noqa: E402
import app.main as main_mod  # noqa: E402
from app.ml import Scorer  # noqa: E402
from app.models import Base, SessionLocal, engine  # noqa: E402


def main() -> None:
    try:
        from kafka import KafkaConsumer
        from kafka.errors import KafkaError
    except ImportError:
        raise SystemExit("kafka-python not installed: pip install kafka-python")
    Base.metadata.create_all(engine)
    main_mod.scorer = Scorer()
    bootstrap = os.getenv("KAFKA_BOOTSTRAP", "localhost:9092")
    try:
        consumer = KafkaConsumer("transactions", bootstrap_servers=bootstrap,
                                 value_deserializer=lambda v: json.loads(v.decode()),
                                 auto_offset_reset="latest", group_id="fraudshield-scorer")
    except KafkaError:
        raise SystemExit(f"No Kafka broker at {bootstrap}. Start it: docker compose up kafka")
    print(f"Consuming 'transactions' from {bootstrap} — Ctrl+C to stop")
    for msg in consumer:
        with SessionLocal() as db:
            row = _persist(db, msg.value, source="kafka")
            db.commit()
            print(f"tx#{row.id} amount={row.amount} score={row.risk_score} {row.risk_level}/{row.decision}")


if __name__ == "__main__":
    main()
