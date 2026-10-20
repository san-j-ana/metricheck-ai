# Illustrative samples only. Not assertions about real commercial products.
SAMPLES = {
 "demo-pass": {"name": "Demo Oat Biscuits", "brand": "DemoBrand", "category": "food", "ocr_confidence": 91.0,
   "listing": {"mrp": 40, "net_quantity": {"value": 200, "unit": "g"}},
   "text": "Demo Oat Biscuits\nMRP Rs. 40.00 (incl. all taxes)\nNet Qty: 200 g\nManufactured by: Demo Foods Pvt Ltd, Pune\nCustomer Care: care@demofoods.example\nBest Before 9 months from packing"},
 "demo-missing": {"name": "Demo Masala Mix", "brand": "DemoBrand", "category": "food", "ocr_confidence": 82.0,
   "listing": {"mrp": 25, "net_quantity": {"value": 50, "unit": "g"}},
   "text": "Demo Masala Mix\nMRP Rs. 25.00\nNet Qty: 50 g\nBest Before 12 months"},
 "demo-mismatch": {"name": "Demo Instant Noodles", "brand": "DemoBrand", "category": "food", "ocr_confidence": 88.0,
   "listing": {"mrp": 100, "net_quantity": {"value": 40, "unit": "g"}},
   "text": "Demo Instant Noodles\nMRP Rs. 90.00\nNet Qty: 30 g\nPacked by: Demo Foods Pvt Ltd\nConsumer Care: +91 98765 43210"},
}
