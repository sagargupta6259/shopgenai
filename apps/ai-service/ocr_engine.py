import io
import threading
from typing import List, Optional, Tuple
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
from pypdf import PdfReader
import pypdfium2 as pdfium
from rapidocr_onnxruntime import RapidOCR

_ocr_lock = threading.Lock()
_ocr_engine: Optional[RapidOCR] = None
_ocr_init_error: Optional[str] = None

TEXT_EXTENSIONS = (".txt", ".csv", ".json")
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff")
MAX_PDF_OCR_PAGES = 5


def get_ocr_engine() -> RapidOCR:
    """Lazily initializes and caches the offline RapidOCR ONNX engine."""
    global _ocr_engine, _ocr_init_error
    if _ocr_engine is not None:
        return _ocr_engine
    with _ocr_lock:
        if _ocr_engine is None:
            try:
                _ocr_engine = RapidOCR()
                _ocr_init_error = None
            except Exception as exc:
                _ocr_init_error = str(exc)[:180]
                raise
    return _ocr_engine


def get_ocr_health() -> dict:
    """Reports OCR and PDF engine readiness without raising during health checks."""
    try:
        get_ocr_engine()
        return {
            "ocrEngine": "rapidocr-onnxruntime",
            "ocrReady": True,
            "pdfReady": True,
            "ocrError": None,
        }
    except Exception as exc:
        return {
            "ocrEngine": "rapidocr-onnxruntime",
            "ocrReady": False,
            "pdfReady": False,
            "ocrError": str(exc)[:180],
        }


def _reconstruct_lines(ocr_results: list) -> Tuple[str, float]:
    """Rebuilds horizontal reading lines from RapidOCR bounding boxes and computes avg confidence."""
    if not ocr_results:
        return "", 0.0

    boxes = []
    confs: List[float] = []
    for item in ocr_results:
        if not item or len(item) < 3:
            continue
        pts, text, conf = item[0], str(item[1] or "").strip(), float(item[2] or 0.0)
        if not text:
            continue
        xs = [float(p[0]) for p in pts]
        ys = [float(p[1]) for p in pts]
        x_min, x_max = min(xs), max(xs)
        y_min, y_max = min(ys), max(ys)
        y_mid = (y_min + y_max) / 2.0
        height = max(8.0, y_max - y_min)
        boxes.append((y_mid, x_min, x_max, height, text))
        confs.append(conf)

    if not boxes:
        return "", 0.0

    boxes.sort(key=lambda b: (b[0], b[1]))

    rows: List[List[Tuple[float, float, float, float, str]]] = []
    for box in boxes:
        placed = False
        for row in rows:
            avg_y = sum(item[0] for item in row) / len(row)
            avg_h = sum(item[3] for item in row) / len(row)
            if abs(box[0] - avg_y) <= max(10.0, avg_h * 0.65):
                row.append(box)
                placed = True
                break
        if not placed:
            rows.append([box])

    lines: List[str] = []
    for row in rows:
        row.sort(key=lambda b: b[1])
        lines.append("  ".join(item[4] for item in row))

    avg_conf = sum(confs) / len(confs) if confs else 0.0
    return "\n".join(lines), round(avg_conf, 4)


def _run_ocr_on_pil_image(img: Image.Image) -> Tuple[str, float]:
    """Prepares a PIL image and extracts reading-order text via RapidOCR."""
    rgb = ImageOps.exif_transpose(img).convert("RGB")
    if rgb.width < 950:
        scale = min(2.5, 950.0 / max(1, rgb.width))
        rgb = rgb.resize(
            (int(rgb.width * scale), int(rgb.height * scale)),
            Image.Resampling.LANCZOS,
        )

    engine = get_ocr_engine()
    result, _ = engine(np.array(rgb))
    return _reconstruct_lines(result or [])


def extract_document_text(
    filename: str,
    content_type: Optional[str],
    content: bytes,
) -> dict:
    """Extracts text from uploaded text, image, or PDF bytes without fabricating data."""
    lower_name = (filename or "").lower().strip()
    mime = (content_type or "").lower().strip()
    warnings: List[str] = []

    if not content:
        return {
            "text": "",
            "method": "empty-file",
            "ocrConfidence": 0.0,
            "unreadable": True,
            "warnings": ["Uploaded file is empty."],
        }

    is_pdf = lower_name.endswith(".pdf") or mime == "application/pdf"
    is_text = lower_name.endswith(TEXT_EXTENSIONS) or mime.startswith("text/")
    is_image = lower_name.endswith(IMAGE_EXTENSIONS) or mime.startswith("image/")

    if is_text:
        text = content.decode("utf-8", errors="replace").strip()
        return {
            "text": text,
            "method": "text-decode",
            "ocrConfidence": 1.0 if text else 0.0,
            "unreadable": not bool(text),
            "warnings": [] if text else ["Text file contains no readable content."],
        }

    if is_pdf:
        pdf_text = ""
        try:
            reader = PdfReader(io.BytesIO(content))
            pages_text = [p.extract_text() or "" for p in reader.pages]
            pdf_text = "\n".join(pages_text).strip()
        except Exception:
            warnings.append("PDF text layer could not be parsed cleanly; attempting raster OCR.")

        if len("".join(pdf_text.split())) >= 20:
            return {
                "text": pdf_text,
                "method": "pypdf-text",
                "ocrConfidence": 0.96,
                "unreadable": False,
                "warnings": warnings,
            }

        # Scanned or image-only PDF fallback: rasterize pages via pypdfium2 + RapidOCR
        try:
            pdf_doc = pdfium.PdfDocument(content)
            page_count = min(len(pdf_doc), MAX_PDF_OCR_PAGES)
            if len(pdf_doc) > MAX_PDF_OCR_PAGES:
                warnings.append(
                    f"PDF has {len(pdf_doc)} pages; OCR scanned the first {MAX_PDF_OCR_PAGES} pages."
                )

            all_lines: List[str] = []
            page_confs: List[float] = []
            for idx in range(page_count):
                page = pdf_doc[idx]
                bitmap = page.render(scale=2.2)
                pil_img = bitmap.to_pil()
                page_text, conf = _run_ocr_on_pil_image(pil_img)
                if page_text.strip():
                    all_lines.append(page_text.strip())
                    page_confs.append(conf)

            combined = "\n".join(all_lines).strip()
            avg_conf = round(sum(page_confs) / len(page_confs), 4) if page_confs else 0.0
            if not combined:
                warnings.append("No readable text detected across PDF pages.")
            return {
                "text": combined,
                "method": "pypdfium2+rapidocr",
                "ocrConfidence": avg_conf,
                "unreadable": not bool(combined),
                "warnings": warnings,
            }
        except Exception:
            warnings.append("Failed to decode or rasterize uploaded PDF file.")
            return {
                "text": "",
                "method": "pdf-unreadable",
                "ocrConfidence": 0.0,
                "unreadable": True,
                "warnings": warnings,
            }

    if is_image:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.load()
                text, conf = _run_ocr_on_pil_image(img)
        except (UnidentifiedImageError, OSError):
            return {
                "text": "",
                "method": "image-unreadable",
                "ocrConfidence": 0.0,
                "unreadable": True,
                "warnings": ["Uploaded image is corrupted or unsupported."],
            }

        if not text.strip():
            warnings.append("Image OCR did not detect readable text.")
        return {
            "text": text.strip(),
            "method": "rapidocr",
            "ocrConfidence": conf,
            "unreadable": not bool(text.strip()),
            "warnings": warnings,
        }

    return {
        "text": "",
        "method": "unsupported-format",
        "ocrConfidence": 0.0,
        "unreadable": True,
        "warnings": ["Unsupported file format for invoice OCR."],
    }
