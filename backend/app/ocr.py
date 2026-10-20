class OcrUnavailable(Exception): pass
def run_ocr(path):
    """Real OpenCV + Tesseract. Raises OcrUnavailable if deps are missing."""
    try:
        import cv2, pytesseract
        pytesseract.get_tesseract_version()
    except Exception as e:
        raise OcrUnavailable(str(e))
    img = cv2.imread(path)
    if img is None: raise ValueError("Unreadable image")
    g = cv2.fastNlMeansDenoising(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))
    g = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    d = pytesseract.image_to_data(g, output_type=pytesseract.Output.DICT)
    confs = [float(c) for c in d["conf"] if float(c) >= 0]
    return pytesseract.image_to_string(g), (sum(confs) / len(confs) if confs else 0.0)
