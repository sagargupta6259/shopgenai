import io
import os
import sys
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from main import app  # noqa: E402

client = TestClient(app)


def _render_invoice_image(lines: list[str], fmt: str = "PNG") -> bytes:
    img = Image.new("RGB", (1100, 800), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 26)
    except Exception:
        font = ImageFont.load_default()
    y = 40
    for line in lines:
        draw.text((40, y), line, fill="black", font=font)
        y += 44
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def test_health_reports_ocr_and_pdf_ready():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["ocrEngine"] == "rapidocr-onnxruntime"
    assert body["ocrReady"] is True
    assert body["pdfReady"] is True


def test_extract_valid_invoice_image_with_line_items_and_tax():
    png_bytes = _render_invoice_image(
        [
            "TAX INVOICE",
            "Bill To: Sharma Electronics",
            "Invoice No: SE-2026-091",
            "Invoice Date: 2026-12-01",
            "Due Date: 2026-12-20",
            "Cotton Kurta   2  500.00  1000.00",
            "USB Cable      4  250.00  1000.00",
            "Subtotal: 2000.00",
            "GST: 360.00",
            "Grand Total: 2360.00",
        ],
        fmt="PNG",
    )
    res = client.post(
        "/ocr/extract-invoice",
        files={"file": ("invoice.png", png_bytes, "image/png")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["unreadable"] is False
    assert body["ocrMethod"] == "rapidocr"
    assert "Sharma Electronics" in (body["customerName"] or "")
    assert body["invoiceNumber"] == "SE-2026-091"
    assert body["invoiceDate"] == "2026-12-01"
    assert body["dueDate"] == "2026-12-20"
    assert body["taxAmount"] == 360.0
    assert body["totalAmount"] == 2360.0
    assert body["amount"] == 2360.0
    assert len(body["lineItems"]) >= 1
    assert body["totalsValid"] is True
    assert body["confidenceScore"] >= 75.0
    assert body["missingFields"] == []


def test_extract_scanned_image_only_pdf_uses_pypdfium_and_rapidocr():
    pdf_bytes = _render_invoice_image(
        [
            "Bill To: Gupta Kirana Store",
            "Invoice No: GK-884",
            "Invoice Date: 2026-12-02",
            "Due Date: 2026-12-22",
            "Rice Bag  2  1200.00  2400.00",
            "Subtotal: 2400.00",
            "Tax: 120.00",
            "Grand Total: 2520.00",
        ],
        fmt="PDF",
    )
    res = client.post(
        "/ocr/extract-invoice",
        files={"file": ("scanned-invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["unreadable"] is False
    assert body["ocrMethod"] == "pypdfium2+rapidocr"
    assert "Gupta Kirana" in (body["customerName"] or "")
    assert body["invoiceNumber"] == "GK-884"
    assert body["totalAmount"] == 2520.0
    assert body["taxAmount"] == 120.0


def test_unreadable_blank_and_corrupted_images_never_invent_values():
    blank_img = Image.new("RGB", (600, 400), color="white")
    blank_buf = io.BytesIO()
    blank_img.save(blank_buf, format="PNG")

    res_blank = client.post(
        "/ocr/extract-invoice",
        files={"file": ("blank.png", blank_buf.getvalue(), "image/png")},
    )
    assert res_blank.status_code == 200
    body_blank = res_blank.json()
    assert body_blank["unreadable"] is True
    assert body_blank["customerName"] is None
    assert body_blank["invoiceNumber"] is None
    assert body_blank["dueDate"] is None
    assert body_blank["totalAmount"] is None
    assert body_blank["amount"] is None
    assert body_blank["confidenceScore"] == 0.0
    assert body_blank["lowConfidenceFlag"] is True

    res_corrupt = client.post(
        "/ocr/extract-invoice",
        files={"file": ("broken.jpg", b"not-a-valid-jpeg-binary", "image/jpeg")},
    )
    assert res_corrupt.status_code == 200
    body_corrupt = res_corrupt.json()
    assert body_corrupt["unreadable"] is True
    assert body_corrupt["invoiceNumber"] is None
    assert body_corrupt["totalAmount"] is None


def test_missing_fields_stay_null_and_flag_low_confidence():
    res = client.post(
        "/ocr/extract-invoice",
        data={"raw_text": "Bill To: Mehta Traders\nTotal: ₹4500"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["customerName"] == "Mehta Traders"
    assert body["invoiceNumber"] is None
    assert body["dueDate"] is None
    assert body["invoiceDate"] is None
    assert body["totalAmount"] == 4500.0
    assert "invoiceNumber" in body["missingFields"]
    assert "dueDate" in body["missingFields"]
    assert body["lowConfidenceFlag"] is True


def test_incorrect_totals_trigger_validation_warning_and_lower_confidence():
    text = "\n".join(
        [
            "Bill To: Verma Hardware",
            "Invoice No: VH-109",
            "Due Date: 2026-12-25",
            "Hammer  2 x 500 = 1000",
            "Subtotal: 1000.00",
            "GST: 180.00",
            "Grand Total: 1500.00",
        ]
    )
    res = client.post("/ocr/extract-invoice", data={"raw_text": text})
    assert res.status_code == 200
    body = res.json()
    assert body["totalsValid"] is False
    assert body["lowConfidenceFlag"] is True
    assert any("mismatch" in w.lower() for w in body["validationWarnings"])
    assert body["confidenceScore"] < 75.0


def test_txt_and_csv_uploads_keep_working():
    csv_text = "Bill To,Patel Agencies\nInvoice No,PA-302\nDue Date,2026-12-28\nTotal,8900\n"
    res = client.post(
        "/ocr/extract-invoice",
        files={"file": ("invoice.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ocrMethod"] == "text-decode"
    assert body["invoiceNumber"] == "PA-302"
    assert body["totalAmount"] == 8900.0
