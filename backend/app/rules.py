"""Rule repository and rule engine, kept separate from OCR/NLP.

DEFAULT_RULES are DEMO rules: official_source is None, so nothing is represented as
verified law. Rules are stored in the database (see storage.py) and can be added,
edited, enabled/disabled or deleted through the API; these defaults are only the seed.
"""
import re

DEFAULT_RULES = [
    {"id": "DEMO-LM-001", "field": "mrp", "title": "MRP declared with a valid positive amount", "version": "demo-1", "status": "demo", "official_source": None, "enabled": True, "applies_if_imported": False, "builtin": True},
    {"id": "DEMO-LM-002", "field": "net_quantity", "title": "Net quantity declared with a recognised unit", "version": "demo-1", "status": "demo", "official_source": None, "enabled": True, "applies_if_imported": False, "builtin": True},
    {"id": "DEMO-LM-003", "field": "manufacturer", "title": "Manufacturer/packer/importer details declared", "version": "demo-1", "status": "demo", "official_source": None, "enabled": True, "applies_if_imported": False, "builtin": True},
    {"id": "DEMO-LM-004", "field": "consumer_care", "title": "Consumer-care contact declared", "version": "demo-1", "status": "demo", "official_source": None, "enabled": True, "applies_if_imported": False, "builtin": True},
    {"id": "DEMO-LM-005", "field": "country_of_origin", "title": "Country of origin (imported products only)", "version": "demo-1", "status": "demo", "official_source": None, "enabled": True, "applies_if_imported": True, "builtin": True},
]
PASSED, FLAGGED, REVIEW = "Passed", "Flagged", "Needs Human Review"
LISTING_CATEGORIES = ("listing_discrepancy", "listing_not_comparable")

UNIT = {"g": 1, "gm": 1, "kg": 1000, "ml": 1, "l": 1000, "ltr": 1000}
_QTY = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*$", re.I)


def parse_quantity(text):
    """'200 g' / '200g' / '1.5 kg' -> (value_in_base_unit, base) or None."""
    m = _QTY.match(str(text or ""))
    if not m or m.group(2).lower() not in UNIT:
        return None
    unit = m.group(2).lower()
    return float(m.group(1)) * UNIT[unit], ("g" if unit in ("g", "gm", "kg") else "ml")


def _valid(field, value):
    if field == "mrp":
        try:
            return float(str(value).replace(",", "")) > 0
        except ValueError:
            return False
    if field == "net_quantity":
        q = parse_quantity(value)
        return q is not None and q[0] > 0
    return bool(str(value).strip())


def evaluate(fields, ocr_confidence=None, imported=False, source="real", rules=None):
    """fields: {name: {value, source_text, confidence}}. Returns list of check dicts.
    Only enabled rules are applied. Each check records the rule id and version used."""
    rules = DEFAULT_RULES if rules is None else rules
    poor = ocr_confidence is not None and ocr_confidence < 60
    out = []
    for r in rules:
        if not r.get("enabled", True):
            continue
        if r.get("applies_if_imported") and not imported:
            continue
        f = fields.get(r["field"])
        base = {"rule_id": r["id"], "rule_version": r["version"], "rule_status": r["status"],
                "official_source": r.get("official_source"), "requirement": r["title"], "data_source": source}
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
                        "evidence": f.get("source_text"), "reason": f"Value present and plausible under this {r['status']} rule."})
    return out


def compare_listing(fields, listing):
    """Compare typed-in listing values with label values.
    Discrepancies are review triggers, not confirmed violations."""
    out = []

    def mk(name, lv, bv, category="listing_discrepancy", reason=None):
        out.append({"category": category, "requirement": f"Listing vs label: {name}", "listing_value": lv,
                    "value": bv, "result": REVIEW,
                    "reason": reason or "Potential discrepancy, review required. Causes can include product variants, old images, packaging updates or extraction errors."})

    if listing.get("mrp") is not None:
        label = fields.get("mrp")
        try:
            if not label:
                raise ValueError
            if abs(float(listing["mrp"]) - float(str(label["value"]).replace(",", ""))) > 0.001:
                mk("MRP", listing["mrp"], label["value"])
        except (ValueError, TypeError):
            mk("MRP", listing["mrp"], label["value"] if label else None, "listing_not_comparable",
               "Cannot compare: MRP was not extracted from the label (or is unreadable). Check the physical label.")
    lq = listing.get("net_quantity")
    if lq:
        nq = fields.get("net_quantity")
        lv = f"{lq['value']:g} {lq['unit']}"
        lab = parse_quantity(nq["value"]) if nq else None
        lst = parse_quantity(lv)
        if not lab or not lst:
            mk("Net quantity", lv, nq["value"] if nq else None, "listing_not_comparable",
               "Cannot compare: net quantity was not extracted from the label (or its unit is not recognised).")
        elif lab[1] != lst[1]:
            mk("Net quantity", lv, nq["value"], reason="Units are not comparable (weight vs volume). Review required.")
        elif abs(lab[0] - lst[0]) > 0.001:
            mk("Net quantity", lv, nq["value"])
    return out


def summarize(checks):
    s = {PASSED: 0, FLAGGED: 0, REVIEW: 0}
    for c in checks:
        s[c["result"]] += 1
    overall = FLAGGED if s[FLAGGED] else REVIEW if s[REVIEW] else PASSED
    return {"counts": s, "overall": overall}
