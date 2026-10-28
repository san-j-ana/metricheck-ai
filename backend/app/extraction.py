import re

# Regex field extraction from OCR (or demo) text. Fields listed here are the only
# fields a rule can check; SUPPORTED_FIELDS is used to validate new rules.
P = {
 "mrp": r"(?:M\.?\s?R\.?\s?P\.?)[^\d\n]{0,25}?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)",
 "net_quantity": r"Net\s*(?:Qty|Quantity|Wt|Weight|Content|Contents)\.?\s*[:\-]?\s*(\d+(?:\.\d+)?\s*(?:kg|gm|g|ml|ltr|l))\b",
 "manufacturer": r"(?:Manufactured|Mfd|Packed|Marketed|Imported)\s*(?:&\s*\w+\s*)?by\s*[:\-]?\s*(.+)",
 "country_of_origin": r"Country\s*of\s*Origin\s*[:\-]?\s*([A-Za-z ]+)",
 "consumer_care": r"(?:Customer|Consumer)\s*Care[^\n]*?([\w.+-]+@[\w.-]+\.\w+|\+?\d[\d\s-]{8,}\d)",
 "date_declaration": r"((?:Best\s*Before|Use\s*By|Packed\s*on|Mfd?\.?\s*(?:Date|on))[^\n]*)",
}
SUPPORTED_FIELDS = {
    "mrp": "MRP (maximum retail price)",
    "net_quantity": "Net quantity with unit",
    "manufacturer": "Manufacturer / packer / importer",
    "country_of_origin": "Country of origin",
    "consumer_care": "Consumer-care contact",
    "date_declaration": "Date declaration (best before / packed on)",
}


def extract_fields(text, word_conf=None):
    fields = {}
    for name, pat in P.items():
        m = re.search(pat, text, re.I)
        if m:
            value = m.group(1).strip()
            if name == "mrp":
                value = value.replace(",", "")
            line = next((l for l in text.splitlines() if m.group(0).strip() in l), m.group(0))
            fields[name] = {"value": value, "source_text": line.strip(), "confidence": word_conf}
    return fields
