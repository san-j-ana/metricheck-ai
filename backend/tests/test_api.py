import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from fastapi.testclient import TestClient
from app.main import app
from app.extraction import extract_fields
from app.rules import evaluate, compare_listing
from app.demo_data import SAMPLES
c = TestClient(app)

def test_health():
    h = c.get("/api/health").json()
    assert h["status"] == "ok" and h["storage"] in ("sqlite", "postgresql") and isinstance(h["ocr_available"], bool)

def test_demo_pass():
    r = c.post("/api/demo/scan/demo-pass").json()
    assert r["summary"]["overall"] == "Passed" and "demo" in r["source"]

def test_demo_missing_not_called_noncompliant():
    r = c.post("/api/demo/scan/demo-missing").json()
    miss = [x for x in r["checks"] if x["category"] == "missing_or_unreadable"]
    assert miss and "may be absent" in miss[0]["reason"]

def test_demo_mismatch_is_review_trigger():
    r = c.post("/api/demo/scan/demo-mismatch").json()
    d = [x for x in r["checks"] if x["category"] == "listing_discrepancy"]
    assert len(d) == 2 and all(x["result"] == "Needs Human Review" for x in d)

def test_poor_ocr_gives_review():
    assert evaluate({}, ocr_confidence=30)[0]["result"] == "Needs Human Review"

def test_import_only_rule():
    ids = [x["rule_id"] for x in evaluate({}, 90)]
    assert "DEMO-LM-005" not in ids and "DEMO-LM-005" in [x["rule_id"] for x in evaluate({}, 90, imported=True)]

def test_upload_validation():
    assert c.post("/api/scan", files={"file": ("x.txt", b"hi", "text/plain")}, data={"product_name": "p"}).status_code == 415
    assert c.post("/api/scan", files={"file": ("x.png", b"notimage", "image/png")}, data={"product_name": "p"}).status_code == 415

def test_csv_and_404():
    sid = c.post("/api/demo/scan/demo-pass").json()["id"]
    assert "Not an official" in c.get(f"/api/scans/{sid}/report.csv").text
    assert c.get("/api/scans/nope").status_code == 404

def test_review_persisted_and_validated():
    sid = c.post("/api/demo/scan/demo-mismatch").json()["id"]
    key = next(x["requirement"] for x in c.get(f"/api/scans/{sid}").json()["checks"] if x["result"] != "Passed")
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": key, "decision": "bogus"}).status_code == 422
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": key, "decision": "dismiss", "note": "n"}).status_code == 201
    assert len(c.get(f"/api/scans/{sid}").json()["reviews"]) == 1

def test_cors_header_for_allowed_origin():
    r = c.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
