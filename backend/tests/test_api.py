import os
import sys
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_fraudshield.db"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

HIGH_RISK = {"amount": 95000, "hour": 2, "merchant": "crypto", "country": "US",
             "country_mismatch": True, "new_device": True, "velocity_1h": 12,
             "distance_km": 9000, "card_age_days": 5, "failed_attempts": 5,
             "is_international": True, "card_last4": "4242"}
LOW_RISK = {"amount": 450, "hour": 13, "merchant": "grocery", "country": "IN",
            "velocity_1h": 0, "distance_km": 3, "card_age_days": 1500, "card_last4": "1111"}


def test_flow():
    with TestClient(app) as c:
        assert c.get("/health").json()["status"] == "ok"
        hi = c.post("/api/transactions", json=HIGH_RISK)
        assert hi.status_code == 201, hi.text
        body = hi.json()
        assert body["risk_level"] in ("medium", "high") and body["risk_score"] > 0.4
        assert body["explanation"]["reasons"], "explanation must give reasons"
        lo = c.post("/api/transactions", json=LOW_RISK).json()
        assert lo["risk_score"] < body["risk_score"]
        assert c.post("/api/transactions", json={**LOW_RISK, "amount": -5}).status_code == 422
        assert c.post("/api/transactions", json={**LOW_RISK, "card_last4": "42"}).status_code == 422
        stats = c.get("/api/stats").json()
        assert stats["total_transactions"] >= 122  # 120 seed + 2 posted
        alerts = c.get("/api/alerts?status=open").json()
        assert alerts, "high-risk transaction must create an alert"
        patched = c.patch(f"/api/alerts/{alerts[0]['id']}",
                          json={"status": "resolved", "note": "checked"})
        assert patched.json()["status"] == "resolved"
        assert c.get("/api/transactions/999999").status_code == 404
        sim = c.post("/api/simulate", json={"count": 10}).json()
        assert sim["created"] == 10 and sim["high"] + sim["medium"] + sim["low"] == 10
        assert len(c.get("/api/datasets").json()) == 5
        an = c.get("/api/analytics").json()
        assert an["merchants"] and an["decisions"] and len(an["by_hour"]) == 24
        assert c.get("/api/activity").json()
        metrics = c.get("/api/model/metrics").json()
        assert metrics["best_model"] in metrics["models"]
        for m in metrics["models"].values():
            assert 0 <= m["pr_auc"] <= 1


def test_features():
    with TestClient(app) as c:
        s = c.get("/api/settings").json()
        assert 0 < s["thresholds"]["medium"] < s["thresholds"]["high"] <= 1
        assert c.put("/api/settings", json={"high": 0.3, "medium": 0.5}).status_code == 422
        ok = c.put("/api/settings", json={"high": 0.7, "medium": 0.4})
        assert ok.status_code == 200
        w = c.post("/api/watchlist", json={"kind": "card", "value": "9999",
                                           "reason": "test card"})
        assert w.status_code == 201, w.text
        assert c.post("/api/watchlist", json={"kind": "card", "value": "99"}).status_code == 422
        hit = c.post("/api/transactions", json={**LOW_RISK, "card_last4": "9999"}).json()
        assert hit["risk_score"] >= 0.35, "watchlist must boost score"
        assert c.delete(f"/api/watchlist/{w.json()['id']}").status_code == 200
        assert c.delete("/api/watchlist/999999").status_code == 404
        sysinfo = c.get("/api/system").json()
        assert sysinfo["status"] == "ok" and sysinfo["counts"]["transactions"] > 0
        audit = c.get("/api/audit").json()
        assert any(a["action"] == "watchlist_hit" for a in audit)
        filtered = c.get("/api/transactions?decision=block&limit=5").json()
        assert all(t["decision"] == "block" for t in filtered)


def test_important_anomaly():
    with TestClient(app) as c:
        r = c.post("/api/transactions", json={**HIGH_RISK, "amount": 85000}).json()
        assert r["is_important"] is True
        assert "Large amount" in r["anomaly_reasons"]
        imp = c.get("/api/transactions?important=true&limit=5").json()
        assert imp and all(t["is_important"] for t in imp)
        assert c.get("/api/stats").json()["important_transactions"] >= 1


def test_customers():
    with TestClient(app) as c:
        custs = c.get("/api/customers").json()
        assert len(custs) >= 5 and custs[0]["transactions"] > 0
        new = c.post("/api/customers", json={"name": "Test User", "city": "Chennai",
                                             "card_last4": "5555"})
        assert new.status_code == 201
        cid = new.json()["id"]
        tx = c.post("/api/transactions",
                    json={**LOW_RISK, "customer_id": cid}).json()
        assert tx["customer_id"] == cid and tx["customer_name"] == "Test User"
        rows = c.get(f"/api/customers/{cid}/transactions").json()
        assert rows and rows[0]["customer_name"] == "Test User"
        assert c.get("/api/customers/999999/transactions").status_code == 404
