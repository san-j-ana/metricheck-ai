import re
P = {
 "mrp": r"(?:M\.?R\.?P\.?)[^\d\n]{0,25}?(\d+(?:\.\d{1,2})?)",
 "net_quantity": r"Net\s*(?:Qty|Quantity|Wt|Weight)\.?\s*[:\-]?\s*(\d+(?:\.\d+)?\s*(?:kg|g|ml|l|ltr))",
 "manufacturer": r"(?:Manufactured|Packed|Marketed|Imported)\s*by\s*[:\-]?\s*(.+)",
 "country_of_origin": r"Country\s*of\s*Origin\s*[:\-]?\s*([A-Za-z ]+)",
 "consumer_care": r"(?:Customer|Consumer)\s*Care[^\n]*?([\w.+-]+@[\w.-]+\.\w+|\+?\d[\d\s-]{8,}\d)",
 "date_declaration": r"((?:Best\s*Before|Use\s*By|Packed\s*on|Mfd?\.?)[^\n]*)",
}
def extract_fields(text, word_conf=None):
    fields = {}
    for name, pat in P.items():
        m = re.search(pat, text, re.I)
        if m:
            line = next((l for l in text.splitlines() if m.group(0).strip() in l), m.group(0))
            fields[name] = {"value": m.group(1).strip(), "source_text": line.strip(), "confidence": word_conf}
    return fields
