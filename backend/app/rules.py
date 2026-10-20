"""Rule repository, kept separate from OCR/NLP. ALL rules here are DEMO rules:
official_source is None, so nothing is represented as verified law."""
RULES = [
    {"id": "DEMO-LM-001", "field": "mrp", "title": "MRP declared with a valid positive amount", "version": "demo-1", "status": "demo", "official_source": None},
    {"id": "DEMO-LM-002", "field": "net_quantity", "title": "Net quantity declared with a recognised unit", "version": "demo-1", "status": "demo", "official_source": None},
    {"id": "DEMO-LM-003", "field": "manufacturer", "title": "Manufacturer/packer/importer details declared", "version": "demo-1", "status": "demo", "official_source": None},
    {"id": "DEMO-LM-004", "field": "consumer_care", "title": "Consumer-care contact declared", "version": "demo-1", "status": "demo", "official_source": None},
    {"id": "DEMO-LM-005", "field": "country_of_origin", "title": "Country of origin (imported products only)", "version": "demo-1", "status": "demo", "official_source": None, "applies_if_imported": True},
]
PASSED, FLAGGED, REVIEW = "Passed", "Flagged", "Needs Human Review"

def _valid(field, value):
    if field == "mrp":
        try: return float(value) > 0
        except ValueError: return False
    return bool(str(value).strip())

def evaluate(fields, ocr_confidence=None, imported=False, source="real"):
    """fields: {name: {value, source_text, confidence}}. Returns list of check dicts."""
    poor = ocr_confidence is not None and ocr_confidence < 60
    out = []
    for r in RULES:
        if r.get("applies_if_imported") and not imported:
            continue
        f = fields.get(r["field"])
        base = {"rule_id": r["id"], "rule_version": r["version"], "rule_status": r["status"],
                "official_source": r["official_source"], "requirement": r["title"], "data_source": source}
        if not f or not f.get("value"):
            if poor:
                out.append({**base, "category": "missing_or_unreadable", "result": REVIEW, "value": None, "evidence": None,
                            "reason": "Declaration not extracted and OCR quality is low; it may be present but unreadable."})
            else:
                out.append({**base, "category": "missing_or_unreadable", "result": FLAGGED, "value": None, "evidence": None,
                            "reason": "Declaration not detected in OCR text. It may be absent or missed by OCR; verify on the physical label."})
        elif not _valid(r["field"], f["value"]):
            out.append({**base, "category": "invalid_or_inconsistent", "result": FLAGGED, "value": f["value"],
                        "evidence": f.get("source_text"), "reason": "Extracted value looks invalid for this requirement."})
        elif f.get("confidence") is not None and f["confidence"] < 60:
            out.append({**base, "category": "cannot_complete", "result": REVIEW, "value": f["value"],
                        "evidence": f.get("source_text"), "reason": "Value found with low OCR confidence; confirm manually."})
        else:
            out.append({**base, "category": "ok", "result": PASSED, "value": f["value"],
                        "evidence": f.get("source_text"), "reason": "Value present and plausible under this demo rule."})
    return out

UNIT = {"g": 1, "kg": 1000, "ml": 1, "l": 1000, "ltr": 1000}
def compare_listing(fields, listing):
    """Discrepancies are review triggers, not confirmed violations."""
    out = []
    def mk(name, lv, bv):
        out.append({"category": "listing_discrepancy", "requirement": f"Listing vs label: {name}", "listing_value": lv,
                    "value": bv, "result": REVIEW,
                    "reason": "Potential discrepancy, review required. Causes can include product variants, old images, packaging updates or extraction errors."})
    try:
        if listing.get("mrp") is not None and fields.get("mrp"):
            if abs(float(listing["mrp"]) - float(fields["mrp"]["value"])) > 0.001: mk("MRP", listing["mrp"], fields["mrp"]["value"])
    except (ValueError, TypeError): pass
    nq, lq = fields.get("net_quantity"), listing.get("net_quantity")
    if nq and lq:
        try:
            lv, lu = lq["value"], lq["unit"]; bv, bu = nq["value"].split()
            if abs(float(lv) * UNIT[lu] - float(bv) * UNIT[bu]) > 0.001: mk("Net quantity", f"{lv} {lu}", nq["value"])
        except (KeyError, ValueError, TypeError): pass
    return out

def summarize(checks):
    s = {Passed: 0 for Passed in []}
    s = {PASSED: 0, FLAGGED: 0, REVIEW: 0}
    for c in checks: s[c["result"]] += 1
    overall = FLAGGED if s[FLAGGED] else REVIEW if s[REVIEW] else PASSED
    return {"counts": s, "overall": overall}
