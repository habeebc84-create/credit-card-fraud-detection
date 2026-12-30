"""Kafka producer: streams synthetic transactions to topic `transactions`.

Usage:  KAFKA_BOOTSTRAP=localhost:9092 python producer.py [count]
Needs a running Kafka broker (docker compose up kafka). Without a broker it
exits with a clear message — it does not fake success.
"""
import json
import os
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.ml import sample_transaction  # noqa: E402


def main(count: int = 50) -> None:
    try:
        from kafka import KafkaProducer
        from kafka.errors import KafkaError
    except ImportError:
        raise SystemExit("kafka-python not installed: pip install kafka-python")
    bootstrap = os.getenv("KAFKA_BOOTSTRAP", "localhost:9092")
    try:
        producer = KafkaProducer(bootstrap_servers=bootstrap,
                                 value_serializer=lambda v: json.dumps(v).encode(), request_timeout_ms=8000)
    except KafkaError:
        raise SystemExit(f"No Kafka broker at {bootstrap}. Start it: docker compose up kafka")
    rng = np.random.default_rng()
    for i in range(count):
        producer.send("transactions", sample_transaction(rng))
    producer.flush()
    print(f"Sent {count} transactions to topic 'transactions' via {bootstrap}")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 50)
