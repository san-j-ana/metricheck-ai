class OcrUnavailable(Exception):
    pass


def ocr_status():
    """Returns (available: bool, detail: str). Used by /api/health so the UI can tell
    users up front whether real OCR is installed on this server."""
    try:
        import cv2  # noqa: F401
        import pytesseract
        return True, f"Tesseract {pytesseract.get_tesseract_version()}"
    except Exception as e:  # missing Python package or missing tesseract binary
        return False, f"{type(e).__name__}: {e}"


def run_ocr(path):
    """Real OpenCV + Tesseract. Raises OcrUnavailable if deps are missing."""
    try:
        import cv2
        import pytesseract
        pytesseract.get_tesseract_version()
    except Exception as e:
        raise OcrUnavailable(str(e))
    img = cv2.imread(path)
    if img is None:
        raise ValueError("The image could not be decoded. Try re-saving it as JPG or PNG.")
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    h, w = g.shape[:2]
    if max(h, w) < 1000:  # small crops OCR badly; upscale before thresholding
        f = 1000 / max(h, w)
        g = cv2.resize(g, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC)
    elif max(h, w) > 2500:  # full-size phone photos: downscale to keep denoising fast on a small server
        f = 2500 / max(h, w)
        g = cv2.resize(g, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    g = cv2.fastNlMeansDenoising(g)
    g = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    d = pytesseract.image_to_data(g, output_type=pytesseract.Output.DICT)
    confs = [float(c) for c, t in zip(d["conf"], d["text"]) if float(c) >= 0 and str(t).strip()]
    return pytesseract.image_to_string(g), (sum(confs) / len(confs) if confs else 0.0)
