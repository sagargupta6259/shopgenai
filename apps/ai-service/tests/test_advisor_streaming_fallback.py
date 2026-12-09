import json
import sys
from pathlib import Path
from fastapi.testclient import TestClient

AI_DIR = Path(__file__).resolve().parents[1]
if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

import main  # noqa: E402


def test_advisor_provider_fallback_token_usage_and_streaming(monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "sk-primary-fail")
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setenv("AI_MODEL", "gpt-4o-mini")
    monkeypatch.setenv("AI_FALLBACK_API_KEY", "AIza-secondary-fallback")
    monkeypatch.setenv("AI_FALLBACK_PROVIDER", "gemini")
    monkeypatch.setenv("AI_FALLBACK_MODEL", "gemini-2.0-flash")

    class FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, **kwargs):
            if "openai.com" in url:
                return FakeResp(503, {"error": "overloaded"})
            if "generativelanguage.googleapis.com" in url:
                return FakeResp(
                    200,
                    {
                        "candidates": [
                            {
                                "content": {
                                    "parts": [
                                        {
                                            "text": json.dumps(
                                                {
                                                    "answer": "Verified sales ₹18,500 across 10 orders via fallback provider.",
                                                    "followUps": ["Check profit", "Check low stock"],
                                                }
                                            )
                                        }
                                    ]
                                }
                            }
                        ],
                        "usageMetadata": {
                            "promptTokenCount": 120,
                            "candidatesTokenCount": 40,
                            "totalTokenCount": 160,
                        },
                    },
                )
            return FakeResp(404, {})

    monkeypatch.setattr(main.httpx, "AsyncClient", FakeAsyncClient)

    client = TestClient(main.app)
    resp = client.post(
        "/ai/explain-advisor",
        json={
            "question": "How are sales today?",
            "language": "en",
            "intent": "TOTAL_SALES_REVENUE",
            "complexity": "simple",
            "metrics": {"revenue": 18500, "orderCount": 10},
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["usedLlm"] is True
    assert body["provider"] == "gemini"
    assert body["fallbackFrom"] == "openai"
    assert body["totalTokens"] == 160
    assert body["estimatedCostInr"] > 0

    stream_resp = client.post(
        "/ai/explain-advisor/stream",
        json={
            "question": "How are sales today?",
            "language": "en",
            "intent": "TOTAL_SALES_REVENUE",
            "metrics": {"revenue": 18500, "orderCount": 10},
        },
    )
    assert stream_resp.status_code == 200
    assert "text/event-stream" in stream_resp.headers["content-type"]
    text = stream_resp.text
    assert '"type": "chunk"' in text
    assert '"type": "done"' in text
