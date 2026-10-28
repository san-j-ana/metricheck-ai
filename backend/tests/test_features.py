"""Regression tests for the fixes made in the handover: persistence, rule CRUD,
listing comparison, CSV download, review validation, CORS, upload validation, real OCR."""
import io
import os
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.extraction import extract_fields
from app.main import app
from app.ocr import ocr_status
from app.rules import compare_listing, parse_quantity

c = TestClient(app)
BACKEND = os.path.join(os.path.dirname(__file__), "..")


# ---- extraction / rule engine ------------------------------------------------
def test_mrp_with_thousands_separator():
    assert extract_fields("MRP ₹1,299.00 incl. of all taxes")["mrp"]["value"] == "1299.00"


def test_quantity_without_space_and_units():
    assert extract_fields("Net Wt: 200g")["net_quantity"]["value"] == "200g"
    assert parse_quantity("200g") == (200.0, "g") and parse_quantity("1.5 kg") == (1500.0, "g")
    assert parse_quantity("5 lbs") is None
    assert "net_quantity" not in extract_fields("Net Wt: 5 lbs")


def test_listing_compare_same_quantity_different_units_is_not_flagged():
    assert compare_listing({"net_quantity": {"value": "1 kg"}}, {"net_quantity": {"value": 1000, "unit": "g"}}) == []


def test_listing_compare_reports_missing_label_value():
    out = compare_listing({}, {"mrp": 50, "net_quantity": {"value": 100, "unit": "g"}})
    assert [x["category"] for x in out] == ["listing_not_comparable", "listing_not_comparable"]
    assert all(x["result"] == "Needs Human Review" for x in out)


# ---- persistence ---------------------------------------------------------------
def test_scans_survive_a_new_process():
    if storage.IS_PG:
        pytest.skip("SQLite-specific restart test")
    sid = c.post("/api/demo/scan/demo-pass").json()["id"]
    # A brand-new Python process (simulated server restart) must see the same scan.
    code = "import sys; sys.path.insert(0, '.'); from app import storage; print([s['id'] for s in storage.list_scans()])"
    out = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env={**os.environ}, capture_output=True, text=True, check=True).stdout
    assert sid in out


def test_scan_list_and_get():
    a = c.post("/api/demo/scan/demo-pass").json()
    b = c.post("/api/demo/scan/demo-missing").json()
    ids = [s["id"] for s in c.get("/api/scans").json()]
    assert ids == [a["id"], b["id"]]
    assert c.get(f"/api/scans/{b['id']}").json()["product"] == "Demo Masala Mix"


def test_unknown_demo_sample_404():
    assert c.post("/api/demo/scan/nope").status_code == 404


# ---- listing comparison endpoint -------------------------------------------------
def test_listing_endpoint_recomputes_checks_and_summary():
    sid = c.post("/api/demo/scan/demo-pass").json()["id"]
    r = c.post(f"/api/scans/{sid}/listing", json={"mrp": 45, "quantity": 200, "unit": "g"})
    assert r.status_code == 200
    s = r.json()
    d = [x for x in s["checks"] if x["category"] == "listing_discrepancy"]
    assert len(d) == 1 and d[0]["requirement"] == "Listing vs label: MRP" and s["summary"]["overall"] == "Needs Human Review"
    # Re-comparing replaces previous listing checks instead of piling them up
    s = c.post(f"/api/scans/{sid}/listing", json={"mrp": 40}).json()
    assert not [x for x in s["checks"] if x["category"] == "listing_discrepancy"] and s["summary"]["overall"] == "Passed"
    assert c.get(f"/api/scans/{sid}").json()["listing"] == {"mrp": 40.0}


def test_listing_endpoint_validation():
    sid = c.post("/api/demo/scan/demo-pass").json()["id"]
    assert c.post(f"/api/scans/{sid}/listing", json={}).status_code == 422
    r = c.post(f"/api/scans/{sid}/listing", json={"mrp": -5})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert c.post(f"/api/scans/{sid}/listing", json={"quantity": 5, "unit": "lb"}).status_code == 422
    assert c.post("/api/scans/missing/listing", json={"mrp": 5}).status_code == 404


# ---- CSV report ----------------------------------------------------------------
def test_csv_is_a_download_with_full_content():
    sid = c.post("/api/demo/scan/demo-mismatch").json()["id"]
    c.post(f"/api/scans/{sid}/reviews", json={"check": "Listing vs label: MRP", "decision": "accept", "note": "=HYPERLINK(x)"})
    r = c.get(f"/api/scans/{sid}/report.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"].startswith("attachment;") and sid in r.headers["content-disposition"]
    t = r.text
    assert "Demo Instant Noodles" in t and "Listing vs label: MRP" in t and "100" in t and "90.00" in t
    assert "'=HYPERLINK(x)" in t  # formula injection neutralised
    assert c.get("/api/scans/nope/report.csv").status_code == 404


# ---- human review --------------------------------------------------------------
def test_review_rejects_unknown_or_passed_checks_and_requires_note_for_modify():
    sid = c.post("/api/demo/scan/demo-missing").json()["id"]
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": "DEMO-LM-001", "decision": "accept"}).status_code == 422  # passed check
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": "nonsense", "decision": "accept"}).status_code == 422
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": "DEMO-LM-004", "decision": "modify"}).status_code == 422
    assert c.post(f"/api/scans/{sid}/reviews", json={"check": "DEMO-LM-004", "decision": "modify", "note": "Present on back panel"}).status_code == 201
    assert c.get(f"/api/scans/{sid}/reviews").json()[0]["note"] == "Present on back panel"
    assert c.post("/api/scans/nope/reviews", json={"check": "x", "decision": "accept"}).status_code == 404
    actions = [a["action"] for a in c.get("/api/audit").json()]
    assert "review_modify" in actions


# ---- rule management ------------------------------------------------------------
def test_rule_crud_and_effect_on_new_scans():
    assert len(c.get("/api/rules").json()) == 5
    assert "date_declaration" in c.get("/api/rules/fields").json()
    r = c.post("/api/rules", json={"field": "date_declaration", "title": "Date declaration present"})
    assert r.status_code == 201
    rule = r.json()
    assert rule["status"] == "custom" and rule["version"] == "custom-1" and rule["enabled"] is True
    # New scans are evaluated with the new rule
    s = c.post("/api/demo/scan/demo-mismatch").json()  # this sample has no date line
    chk = [x for x in s["checks"] if x.get("rule_id") == rule["id"]]
    assert chk and chk[0]["result"] == "Flagged"
    # Edit bumps the version; toggling enabled does not
    e = c.patch(f"/api/rules/{rule['id']}", json={"title": "Date declaration (best before) present"}).json()
    assert e["version"] == "custom-2"
    d = c.patch(f"/api/rules/{rule['id']}", json={"enabled": False}).json()
    assert d["enabled"] is False and d["version"] == "custom-2"
    s2 = c.post("/api/demo/scan/demo-mismatch").json()
    assert not [x for x in s2["checks"] if x.get("rule_id") == rule["id"]]
    # Older scan keeps the result and version it was evaluated with
    old = c.get(f"/api/scans/{s['id']}").json()
    assert [x["rule_version"] for x in old["checks"] if x.get("rule_id") == rule["id"]] == ["custom-1"]
    assert c.delete(f"/api/rules/{rule['id']}").status_code == 204
    assert c.get(f"/api/rules").json()[-1]["id"] == "DEMO-LM-005"


def test_disabling_builtin_rule_and_safeguards():
    assert c.delete("/api/rules/DEMO-LM-004").status_code == 409  # built-ins cannot be deleted
    assert c.patch("/api/rules/DEMO-LM-004", json={"enabled": False}).json()["enabled"] is False
    s = c.post("/api/demo/scan/demo-missing").json()
    assert "DEMO-LM-004" not in [x.get("rule_id") for x in s["checks"]]
    assert c.post("/api/rules", json={"field": "colour", "title": "Colour declared"}).status_code == 422
    assert c.post("/api/rules", json={"field": "mrp", "title": "x"}).status_code == 422
    assert c.post("/api/rules", json={"id": "DEMO-LM-001", "field": "mrp", "title": "Duplicate id"}).status_code == 409
    assert c.post("/api/rules", json={"id": "bad id!", "field": "mrp", "title": "Bad id rule"}).status_code == 422
    assert c.patch("/api/rules/NOPE", json={"enabled": True}).status_code == 404
    assert c.patch("/api/rules/DEMO-LM-001", json={}).status_code == 422
    assert c.delete("/api/rules/NOPE").status_code == 404


def test_admin_token_protects_rule_changes(monkeypatch):
    import app.main as m
    monkeypatch.setattr(m, "ADMIN_TOKEN", "s3cret")
    assert c.get("/api/health").json()["rules_write_protected"] is True
    assert c.patch("/api/rules/DEMO-LM-001", json={"enabled": False}).status_code == 401
    assert c.patch("/api/rules/DEMO-LM-001", json={"enabled": False}, headers={"X-Admin-Token": "wrong"}).status_code == 401
    assert c.patch("/api/rules/DEMO-LM-001", json={"enabled": False}, headers={"X-Admin-Token": "s3cret"}).status_code == 200
    assert c.get("/api/rules").status_code == 200  # reading stays public


# ---- CORS -------------------------------------------------------------------------
@pytest.mark.parametrize("origin,allowed", [
    ("https://metricheck-ai.vercel.app", True),
    ("https://metricheck-jv5pmquex-metricheck-ai.vercel.app", True),  # the preview URL from the screenshot
    ("https://evil.vercel.app", False),
    ("https://metricheck-ai.vercel.app.evil.com", False),
])
def test_cors(origin, allowed):
    r = c.options("/api/scans", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
    assert (r.headers.get("access-control-allow-origin") == origin) is allowed
    r = c.get("/api/scans", headers={"Origin": origin})
    assert (r.headers.get("access-control-allow-origin") == origin) is allowed


def test_cors_preflight_for_delete_and_admin_header():
    r = c.options("/api/rules/X", headers={"Origin": "https://metricheck-ai.vercel.app", "Access-Control-Request-Method": "DELETE",
                                            "Access-Control-Request-Headers": "x-admin-token,content-type"})
    assert r.status_code == 200 and "DELETE" in r.headers["access-control-allow-methods"]


# ---- upload --------------------------------------------------------------------------
def _png_label(lines):
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", (1400, 120 + 90 * len(lines)), "white")
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 48)
    except OSError:
        font = ImageFont.load_default(size=48)
    for i, t in enumerate(lines):
        d.text((60, 60 + 90 * i), t, fill="black", font=font)
    b = io.BytesIO()
    img.save(b, "PNG")
    return b.getvalue()


def test_upload_field_validation():
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 10
    f = lambda: {"file": ("l.png", png, "image/png")}
    assert c.post("/api/scan", files=f(), data={"product_name": "  "}).status_code == 422
    assert c.post("/api/scan", files=f(), data={"product_name": "p", "listing_mrp": "-1"}).status_code == 422
    assert c.post("/api/scan", files=f(), data={"product_name": "p", "listing_unit": "lb"}).status_code == 422
    assert c.post("/api/scan", data={"product_name": "p"}).status_code == 422  # no file


def test_upload_too_large(monkeypatch):
    import app.main as m
    monkeypatch.setattr(m, "MAX", 100)
    r = c.post("/api/scan", files={"file": ("l.png", b"\x89PNG" + b"0" * 200, "image/png")}, data={"product_name": "p"})
    assert r.status_code == 413


@pytest.mark.skipif(not ocr_status()[0], reason="Tesseract/OpenCV not installed in this environment")
def test_real_ocr_end_to_end():
    pytest.importorskip("PIL")
    png = _png_label(["Test Rice Crackers", "MRP Rs. 120.00 (incl. of all taxes)", "Net Qty: 150 g",
                      "Manufactured by: Example Foods Pvt Ltd, Mysuru", "Customer Care: help@example.com"])
    r = c.post("/api/scan", files={"file": ("label.png", png, "image/png")},
               data={"product_name": "Test Rice Crackers", "listing_mrp": "130", "listing_qty": "150", "listing_unit": "g"})
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["source"] == "real OCR" and s["ocr_confidence"] > 60 and "Rice Crackers" in s["extracted_text"]
    assert s["fields"]["mrp"]["value"] == "120.00" and s["fields"]["net_quantity"]["value"].replace(" ", "") == "150g"
    res = {x.get("rule_id") or x["requirement"]: x["result"] for x in s["checks"]}
    assert res["DEMO-LM-001"] == res["DEMO-LM-002"] == res["DEMO-LM-003"] == res["DEMO-LM-004"] == "Passed"
    assert res["Listing vs label: MRP"] == "Needs Human Review" and "Listing vs label: Net quantity" not in res


@pytest.mark.skipif(not ocr_status()[0], reason="Tesseract/OpenCV not installed in this environment")
def test_real_ocr_imported_flag_applies_country_rule():
    png = _png_label(["MRP Rs. 99", "Net Qty: 1 kg", "Imported by: Example Traders", "Country of Origin: Japan"])
    s = c.post("/api/scan", files={"file": ("l.png", png, "image/png")}, data={"product_name": "Imported thing", "imported": "true"}).json()
    res = {x["rule_id"]: x["result"] for x in s["checks"] if x.get("rule_id")}
    assert res.get("DEMO-LM-005") == "Passed" and s["imported"] is True
