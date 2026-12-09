import re
from datetime import datetime
from typing import Any, Dict, List, Optional

SUMMARY_ROW_RE = re.compile(
    r"\b(?:sub[\s\-]?total|subtotal|taxable|gst|cgst|sgst|igst|tax|discount|round[\s\-]?off|grand\s*total|total\s*(?:amount|payable)|balance\s*due|amount\s*due)\b",
    re.I,
)


def _normalize_date(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = raw.strip().replace(".", "-").replace("/", "-")
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d-%m-%y"):
        try:
            return datetime.strptime(cleaned, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _to_number(raw: Optional[str]) -> Optional[float]:
    if not raw:
        return None
    cleaned = re.sub(r"[₹$,\s]|rs\.?|inr", "", raw, flags=re.I)
    if not cleaned:
        return None
    try:
        return round(float(cleaned), 2)
    except ValueError:
        return None


def _extract_customer_phone(text: str) -> Optional[str]:
    labeled = re.search(
        r"(?:phone|mobile|mob|tel|contact|whatsapp|ph)\s*(?:no|number|#)?\s*[:\-,]?\s*(\+?91[\s\-]?[6-9]\d{9}|0?[6-9]\d{9}|\+?91[\s\-]?\d{5}[\s\-]?\d{5})",
        text,
        re.I,
    )
    raw = labeled.group(1) if labeled else None
    if not raw:
        fallback = re.search(r"(?:\+91[\s\-]?|0)?([6-9]\d{9})\b", text)
        raw = fallback.group(1) if fallback else None
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and re.fullmatch(r"[6-9]\d{9}", digits):
        return f"+91{digits}"
    return None


def _extract_customer_name(text: str) -> Optional[str]:
    match = re.search(
        r"(?:bill\s*to|billed\s*to|customer\s*name|customer|buyer|party\s*name|party|sold\s*to|m/s)\s*[:\-,]?\s*([^\r\n]+)",
        text,
        re.I,
    )
    if not match:
        return None
    candidate = re.split(
        r"\s{2,}|\s+(?=(?:invoice|inv|bill|date|due|gstin|phone|tel|email)\b)",
        match.group(1).strip(),
        maxsplit=1,
        flags=re.I,
    )[0]
    candidate = re.sub(r"\s+", " ", candidate).strip(" :,-")
    if len(candidate) < 2 or re.fullmatch(r"[\d\W]+", candidate):
        return None
    return candidate[:100]


def _extract_line_items(lines: List[str]) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    # Pattern 1: "Item Name ... <qty> x <unitPrice> = <lineTotal>" or "@ <unitPrice> <lineTotal>"
    expr_re = re.compile(
        r"^(?P<desc>[A-Za-z0-9][A-Za-z0-9 &.,/\-\(\)]{1,60}?)\s+"
        r"(?P<qty>\d+(?:\.\d+)?)\s*(?:pcs|units|nos|qty|kg|g|l|box)?\s*"
        r"[xX@*]\s*(?:₹|rs\.?|inr)?\s*(?P<price>\d[\d,]*(?:\.\d{1,2})?)\s*"
        r"(?:=|\s+)\s*(?:₹|rs\.?|inr)?\s*(?P<total>\d[\d,]*(?:\.\d{1,2})?)$",
        re.I,
    )
    # Pattern 2: Tabular columns "<description> <qty> <unitPrice> <lineTotal>"
    col_re = re.compile(
        r"^(?P<desc>[A-Za-z][A-Za-z0-9 &.,/\-\(\)]{1,60}?)\s+"
        r"(?P<qty>\d+(?:\.\d+)?)\s+"
        r"(?:₹|rs\.?|inr)?\s*(?P<price>\d[\d,]*(?:\.\d{1,2})?)\s+"
        r"(?:₹|rs\.?|inr)?\s*(?P<total>\d[\d,]*(?:\.\d{1,2})?)$",
        re.I,
    )

    for raw_line in lines:
        line = raw_line.strip()
        if not line or SUMMARY_ROW_RE.search(line):
            continue
        m = expr_re.match(line) or col_re.match(line)
        if not m:
            continue
        desc = re.sub(r"\s+", " ", m.group("desc")).strip(" -:")
        qty = _to_number(m.group("qty"))
        unit_price = _to_number(m.group("price"))
        line_total = _to_number(m.group("total"))
        if not desc or qty is None or unit_price is None or line_total is None:
            continue
        expected = round(qty * unit_price, 2)
        items.append(
            {
                "description": desc,
                "quantity": qty,
                "unitPrice": unit_price,
                "lineTotal": line_total,
                "valid": abs(expected - line_total) <= 1.0,
            }
        )
    return items


def _find_money_line(lines: List[str], patterns: List[str]) -> Optional[float]:
    for pat in patterns:
        regex = re.compile(pat, re.I)
        for line in reversed(lines):
            m = regex.search(line)
            if m:
                val = _to_number(m.group(1))
                if val is not None:
                    return val
    return None


def parse_invoice_text(
    raw_text: str,
    ocr_confidence: float = 1.0,
    ocr_method: str = "raw-text",
    initial_warnings: Optional[List[str]] = None,
    unreadable: bool = False,
) -> Dict[str, Any]:
    """
    Parses extracted invoice text into structured fields with confidence and validation.
    Never invents missing values: unextracted fields remain None.
    """
    warnings: List[str] = list(initial_warnings or [])
    safe_text = (raw_text or "").strip()
    lines = [ln.strip() for ln in safe_text.splitlines() if ln.strip()]

    if unreadable or not safe_text:
        if "Document could not be read clearly or contained no extractable text." not in warnings:
            warnings.append("Document could not be read clearly or contained no extractable text.")
        return {
            "customerName": None,
            "customerPhone": None,
            "invoiceNumber": None,
            "invoiceDate": None,
            "dueDate": None,
            "lineItems": [],
            "subtotal": None,
            "taxAmount": None,
            "totalAmount": None,
            "amount": None,
            "totalsValid": False,
            "unreadable": True,
            "ocrMethod": ocr_method,
            "missingFields": ["customerName", "invoiceNumber", "dueDate", "totalAmount"],
            "validationWarnings": warnings,
            "fieldConfidences": {
                "customerName": 0.0,
                "customerPhone": 0.0,
                "invoiceNumber": 0.0,
                "invoiceDate": 0.0,
                "dueDate": 0.0,
                "lineItems": 0.0,
                "taxAmount": 0.0,
                "totalAmount": 0.0,
            },
            "confidenceScore": 0.0,
            "needsOwnerConfirmation": True,
            "lowConfidenceFlag": True,
            "rawTextPreview": "",
        }

    customer_name = _extract_customer_name(safe_text)
    customer_phone = _extract_customer_phone(safe_text)

    inv_match = re.search(
        r"(?:invoice|inv|bill)\s*(?:no|number|num|#)\s*[:#\-,]?\s*([A-Z0-9][A-Z0-9\-\/]{1,23})",
        safe_text,
        re.I,
    )
    invoice_number = inv_match.group(1).strip() if inv_match else None

    inv_date_match = re.search(
        r"(?:invoice\s*date|inv\s*date|bill\s*date|dated|(?<!due\s)date)\s*[:\-,]?\s*(\d{4}[/-]\d{2}[/-]\d{2}|\d{2}[/-]\d{2}[/-]\d{2,4})",
        safe_text,
        re.I,
    )
    invoice_date = _normalize_date(inv_date_match.group(1)) if inv_date_match else None

    due_date_match = re.search(
        r"(?:due\s*date|due\s*on|payment\s*due|due\s*by)\s*[:\-,]?\s*(\d{4}[/-]\d{2}[/-]\d{2}|\d{2}[/-]\d{2}[/-]\d{2,4})",
        safe_text,
        re.I,
    )
    due_date = _normalize_date(due_date_match.group(1)) if due_date_match else None

    line_items = _extract_line_items(lines)

    subtotal = _find_money_line(
        lines,
        [r"(?:sub[\s\-]?total|subtotal|taxable\s*(?:value|amount))\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)"],
    )

    tax_amount = _find_money_line(
        lines,
        [r"(?:total\s*tax|tax\s*amount|gst(?:\s*\(\d+%?\))?|igst(?:\s*\(\d+%?\))?|tax)\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)"],
    )
    if tax_amount is None:
        cgst = _find_money_line(
            lines, [r"\bcgst(?:\s*\(\d+(?:\.\d+)?%?\))?\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)"]
        )
        sgst = _find_money_line(
            lines, [r"\bsgst(?:\s*\(\d+(?:\.\d+)?%?\))?\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)"]
        )
        if cgst is not None or sgst is not None:
            tax_amount = round((cgst or 0.0) + (sgst or 0.0), 2)

    total_amount = _find_money_line(
        lines,
        [
            r"(?:grand\s*total|net\s*payable|total\s*payable|balance\s*due|amount\s*due|invoice\s*total|total\s*amount)\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
            r"(?<!sub[\s\-])(?<!sub)\btotal\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        ],
    )

    # Validation checks without altering or fabricating values
    totals_valid = True
    for item in line_items:
        if not item["valid"]:
            totals_valid = False
            warnings.append(
                f"Line item mismatch for '{item['description']}': {item['quantity']} x {item['unitPrice']} != {item['lineTotal']}"
            )

    items_sum = round(sum(i["lineTotal"] for i in line_items), 2) if line_items else None
    if items_sum is not None and subtotal is not None and abs(items_sum - subtotal) > 1.0:
        totals_valid = False
        warnings.append(
            f"Subtotal mismatch: sum of line items ({items_sum:.2f}) does not match extracted subtotal ({subtotal:.2f})."
        )

    if total_amount is not None:
        if total_amount <= 0:
            totals_valid = False
            warnings.append("Extracted total amount must be greater than zero.")
        effective_sub = subtotal if subtotal is not None else items_sum
        if effective_sub is not None:
            expected_total = round(effective_sub + (tax_amount or 0.0), 2)
            if abs(expected_total - total_amount) > 1.0:
                totals_valid = False
                warnings.append(
                    f"Total mismatch: subtotal ({effective_sub:.2f}) + tax ({(tax_amount or 0.0):.2f}) = {expected_total:.2f}, does not match extracted total ({total_amount:.2f})."
                )

    missing_fields: List[str] = []
    if not customer_name:
        missing_fields.append("customerName")
    if not invoice_number:
        missing_fields.append("invoiceNumber")
    if not due_date:
        missing_fields.append("dueDate")
    if total_amount is None:
        missing_fields.append("totalAmount")

    if missing_fields:
        warnings.append(f"Missing fields requiring owner entry: {', '.join(missing_fields)}.")

    base_ocr = max(0.0, min(1.0, float(ocr_confidence)))
    field_confidences = {
        "customerName": round(0.92 * base_ocr, 2) if customer_name else 0.0,
        "customerPhone": round(0.94 * base_ocr, 2) if customer_phone else 0.0,
        "invoiceNumber": round(0.95 * base_ocr, 2) if invoice_number else 0.0,
        "invoiceDate": round(0.90 * base_ocr, 2) if invoice_date else 0.0,
        "dueDate": round(0.90 * base_ocr, 2) if due_date else 0.0,
        "lineItems": round(0.90 * base_ocr, 2) if line_items else 0.0,
        "taxAmount": round(0.88 * base_ocr, 2) if tax_amount is not None else 0.0,
        "totalAmount": round(0.96 * base_ocr, 2) if total_amount is not None else 0.0,
    }

    core_hits = sum(
        [
            bool(customer_name),
            bool(invoice_number),
            bool(due_date),
            total_amount is not None,
        ]
    )
    bonus_hits = sum([bool(invoice_date), bool(line_items), tax_amount is not None])
    raw_score = (20.0 + core_hits * 17.5 + bonus_hits * 3.0) * (0.65 + 0.35 * base_ocr)
    if not totals_valid:
        raw_score -= 22.0
    confidence_score = round(max(0.0, min(99.0, raw_score)), 2)

    low_confidence = (
        confidence_score < 75.0
        or len(missing_fields) > 0
        or not totals_valid
    )

    return {
        "customerName": customer_name,
        "customerPhone": customer_phone,
        "invoiceNumber": invoice_number,
        "invoiceDate": invoice_date,
        "dueDate": due_date,
        "lineItems": line_items,
        "subtotal": subtotal,
        "taxAmount": tax_amount,
        "totalAmount": total_amount,
        "amount": total_amount,
        "totalsValid": totals_valid,
        "unreadable": False,
        "ocrMethod": ocr_method,
        "missingFields": missing_fields,
        "validationWarnings": warnings,
        "fieldConfidences": field_confidences,
        "confidenceScore": confidence_score,
        "needsOwnerConfirmation": True,
        "lowConfidenceFlag": low_confidence,
        "rawTextPreview": safe_text[:1000],
    }
