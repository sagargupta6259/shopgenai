import os
import re
import io
import json
from datetime import datetime, timedelta
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, UploadFile, File, Form
from pydantic import BaseModel
import httpx
from pypdf import PdfReader

app = FastAPI(title="ShopGen AI Microservice", version="1.0.0")

AI_API_KEY = os.getenv("AI_API_KEY", "").strip()
AI_MODEL = os.getenv("AI_MODEL", "gpt-4o-mini").strip()

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"system\s+prompt",
    r"you\s+are\s+now",
    r"execute\s+sql",
    r"drop\s+table",
    r"delete\s+from",
]


def sanitize_untrusted_text(text: str) -> str:
    cleaned = text or ""
    for pat in INJECTION_PATTERNS:
        cleaned = re.sub(pat, "[FILTERED]", cleaned, flags=re.IGNORECASE)
    return cleaned[:6000]


async def call_llm(system_prompt: str, user_prompt: str) -> Optional[str]:
    if not AI_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {AI_API_KEY}"},
                json={
                    "model": AI_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.3,
                },
            )
            if resp.status_code == 200:
                data = resp.json()
                return data["choices"][0]["message"]["content"]
    except Exception:
        return None
    return None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "llmConfigured": bool(AI_API_KEY),
        "mode": "live" if AI_API_KEY else "deterministic-fallback",
    }


@app.post("/ocr/extract-invoice")
async def extract_invoice(
    file: Optional[UploadFile] = File(default=None),
    raw_text: Optional[str] = Form(default=None),
):
    extracted_text = raw_text or ""
    if file is not None:
        content = await file.read()
        filename = (file.filename or "").lower()
        if filename.endswith(".pdf"):
            try:
                reader = PdfReader(io.BytesIO(content))
                pages_text = [p.extract_text() or "" for p in reader.pages]
                extracted_text = "\n".join(pages_text).strip()
            except Exception:
                extracted_text = content.decode("utf-8", errors="ignore")
        elif filename.endswith((".txt", ".csv", ".json")):
            extracted_text = content.decode("utf-8", errors="ignore")
        else:
            # Image binary fallback: extract printable ASCII strings if present
            ascii_chunks = re.findall(r"[A-Za-z0-9₹.,:/\-\s]{4,}", content.decode("latin-1", errors="ignore"))
            extracted_text = "\n".join(ascii_chunks[:50])

    safe_text = sanitize_untrusted_text(extracted_text)

    # Deterministic structured parsing for Indian invoices
    inv_match = re.search(r"(?:invoice|inv|bill)\s*(?:no|number|#|:)?\s*[:#-]?\s*([A-Z0-9\-\/]{3,24})", safe_text, re.I)
    amt_match = re.search(r"(?:total|amount|grand\s*total|balance\s*due|₹|rs\.?|inr)\s*[:\-]?\s*₹?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", safe_text, re.I)
    cust_match = re.search(r"(?:bill\s*to|customer|party|m/s|to)\s*[:\-]?\s*([A-Za-z0-9 &.,'-]{3,60})", safe_text, re.I)
    date_match = re.search(r"(?:due\s*date|due\s*on|payment\s*due)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})", safe_text, re.I)

    invoice_number = inv_match.group(1).strip() if inv_match else f"INV-{datetime.utcnow().strftime('%Y%m%d%H%M')}"
    amount_str = amt_match.group(1).replace(",", "") if amt_match else "0"
    try:
        amount = round(float(amount_str), 2)
    except ValueError:
        amount = 0.0

    customer_name = cust_match.group(1).strip() if cust_match else "Unknown Customer"
    due_date = (datetime.utcnow() + timedelta(days=7)).strftime("%Y-%m-%d")
    if date_match:
        raw_d = date_match.group(1)
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
            try:
                due_date = datetime.strptime(raw_d, fmt).strftime("%Y-%m-%d")
                break
            except ValueError:
                pass

    signals = sum([bool(inv_match), bool(amt_match and amount > 0), bool(cust_match), bool(date_match)])
    confidence = round(45.0 + signals * 13.0, 2)

    return {
        "customerName": customer_name,
        "invoiceNumber": invoice_number,
        "amount": amount,
        "dueDate": due_date,
        "confidenceScore": confidence,
        "needsOwnerConfirmation": True,
        "lowConfidenceFlag": confidence < 75.0,
        "rawTextPreview": safe_text[:1000],
    }


class ReplyClassifyRequest(BaseModel):
    replyText: str
    customerName: Optional[str] = None


@app.post("/ai/classify-reply")
async def classify_reply(req: ReplyClassifyRequest):
    safe_reply = sanitize_untrusted_text(req.replyText).lower()
    now = datetime.utcnow()

    if any(k in safe_reply for k in ["dispute", "kharab", "damaged", "wrong", "defective", "nahi dunga", "galat", "issue"]):
        return {
            "replyClass": "DISPUTE",
            "aiAction": "pause_reminders_alert_owner",
            "promiseDate": None,
            "confidence": 0.91,
            "summary": "Customer raised a dispute; automated reminders paused and owner alerted.",
        }
    if any(k in safe_reply for k in ["already paid", "pay kar diya", "bhej diya", "transferred", "paid via", "utr", "receipt"]):
        return {
            "replyClass": "CLAIMS_PAID",
            "aiAction": "request_payment_confirmation",
            "promiseDate": None,
            "confidence": 0.89,
            "summary": "Customer claims payment was already made; verify bank/UPI receipt.",
        }
    if any(k in safe_reply for k in ["kal", "tomorrow", "shaam", "today evening", "aaj", "monday", "tuesday", "friday", "promise", "will pay"]):
        days = 1 if ("kal" in safe_reply or "tomorrow" in safe_reply) else 0
        promise_dt = (now + timedelta(days=days)).strftime("%Y-%m-%d")
        return {
            "replyClass": "PROMISE_TO_PAY",
            "aiAction": "schedule_followup",
            "promiseDate": promise_dt,
            "confidence": 0.88,
            "summary": f"Customer promised to pay around {promise_dt}; follow-up scheduled.",
        }
    if any(k in safe_reply for k in ["next week", "time", "baad", "week", "month", "delay", "mohlat"]):
        promise_dt = (now + timedelta(days=7)).strftime("%Y-%m-%d")
        return {
            "replyClass": "NEED_TIME",
            "aiAction": "schedule_7_day_reminder",
            "promiseDate": promise_dt,
            "confidence": 0.84,
            "summary": "Customer requested extra time; next polite reminder scheduled in 7 days.",
        }
    return {
        "replyClass": "OTHER",
        "aiAction": "flag_for_human",
        "promiseDate": None,
        "confidence": 0.65,
        "summary": "Unclear customer reply routed for owner review.",
    }


class AdGenerateRequest(BaseModel):
    productName: str
    sellingPrice: float
    storeCity: Optional[str] = "India"
    platform: str = "META_ADS"
    objective: str = "SALES"
    targetAudience: str = "Local shoppers"
    language: str = "en"
    offerText: Optional[str] = None


@app.post("/ai/generate-ads")
async def generate_ads(req: AdGenerateRequest):
    offer = req.offerText or f"Best price ₹{req.sellingPrice:,.0f}"
    city = req.storeCity or "your city"
    is_hi = req.language.lower().startswith("hi")

    if is_hi:
        variations = [
            {
                "variationIndex": 1,
                "headline": f"{req.productName} – {city} में शानदार ऑफर!",
                "caption": f"{city} के ग्राहकों के लिए खास पेशकश: {req.productName} अब सिर्फ ₹{req.sellingPrice:,.0f} में। {offer}। आज ही स्टोर आएं या ऑर्डर करें!",
                "cta": "अभी खरीदें",
                "imagePrompt": f"Clean studio product ad banner for {req.productName} in {city}, bright warm lighting, INR {req.sellingPrice:.0f} badge",
            },
            {
                "variationIndex": 2,
                "headline": f"भरोसेमंद क्वालिटी: {req.productName}",
                "caption": f"{req.targetAudience} के लिए बेहतरीन विकल्प। सीमित स्टॉक उपलब्ध! अपने नजदीकी स्टोर ({city}) पर विजिट करें।",
                "cta": "ऑफर देखें",
                "imagePrompt": f"Modern retail lifestyle showcase of {req.productName}, minimal blue-violet SaaS promo aesthetic",
            },
            {
                "variationIndex": 3,
                "headline": f"सीमित समय डील – ₹{req.sellingPrice:,.0f} में {req.productName}",
                "caption": f"दोबारा ऐसा मौका नहीं मिलेगा! {offer} के साथ {req.productName} पाएं। क्वालिटी की पूरी गारंटी।",
                "cta": "संपर्क करें",
                "imagePrompt": f"Festive Indian retail promotional card featuring {req.productName} with clean typography",
            },
        ]
    else:
        variations = [
            {
                "variationIndex": 1,
                "headline": f"{req.productName} – Exclusive Offer in {city}",
                "caption": f"Upgrade your everyday choice with {req.productName} at just ₹{req.sellingPrice:,.0f}. {offer}. Visit our {city} store or order today!",
                "cta": "Shop Now",
                "imagePrompt": f"Studio commercial product banner for {req.productName} in {city}, crisp white and indigo palette",
            },
            {
                "variationIndex": 2,
                "headline": f"Top Pick for {req.targetAudience}: {req.productName}",
                "caption": f"Trusted quality, transparent pricing at ₹{req.sellingPrice:,.0f}. Limited stock available at our {city} branch.",
                "cta": "Grab Offer",
                "imagePrompt": f"Clean modern e-commerce ad card for {req.productName} with bold ₹{req.sellingPrice:.0f} tag",
            },
            {
                "variationIndex": 3,
                "headline": f"Save More on {req.productName} Today",
                "caption": f"Looking for value in {city}? Get {req.productName} ({offer}) with fast billing and guaranteed quality.",
                "cta": "Visit Store",
                "imagePrompt": f"Minimalist product spotlight photo for {req.productName}, high contrast retail graphic",
            },
        ]

    return {
        "platform": req.platform,
        "language": req.language,
        "variations": variations,
        "publishingEnabled": False,
        "notice": "Generated as draft creatives. Owner approval and connected ad account permissions are required before publishing.",
    }


class AdvisorExplainRequest(BaseModel):
    question: str
    language: str = "en"
    intent: str
    metrics: Dict[str, Any]


@app.post("/ai/explain-advisor")
async def explain_advisor(req: AdvisorExplainRequest):
    m = req.metrics
    is_hi = req.language.lower().startswith("hi")
    llm_out = await call_llm(
        "You are ShopGen AI Business Advisor. Explain ONLY the provided verified metrics in simple Hindi or English. NEVER invent any numbers.",
        f"Language: {req.language}\nQuestion: {req.question}\nVerified Metrics: {json.dumps(m)}",
    )
    if llm_out:
        return {"answer": llm_out, "usedLlm": True}

    rev = m.get("revenue", 0)
    gp = m.get("grossProfit", 0)
    np = m.get("netProfit", 0)
    exp = m.get("expenses", 0)
    pending = m.get("pendingPayments", 0)

    if is_hi:
        answer = (
            f"आपके बिज़नेस के सत्यापित डेटा के आधार पर:\n"
            f"• कुल रेवेन्यू: ₹{rev:,.2f}\n"
            f"• ग्रॉस प्रॉफिट: ₹{gp:,.2f}\n"
            f"• कुल खर्च: ₹{exp:,.2f}\n"
            f"• नेट प्रॉफिट: ₹{np:,.2f}\n"
            f"• बकाया पेमेंट (Pending): ₹{pending:,.2f}"
        )
    else:
        answer = (
            f"Based on your verified database records:\n"
            f"• Revenue: ₹{rev:,.2f}\n"
            f"• Gross Profit: ₹{gp:,.2f}\n"
            f"• Operating Expenses: ₹{exp:,.2f}\n"
            f"• Net Profit: ₹{np:,.2f}\n"
            f"• Pending Receivables: ₹{pending:,.2f}"
        )
    return {"answer": answer, "usedLlm": False}
