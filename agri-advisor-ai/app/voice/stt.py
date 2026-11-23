import httpx

from app.utils.config import SARVAM_API_KEY

STT_URL = "https://api.sarvam.ai/speech-to-text"

# Sarvam expects BCP-47 language codes
_BCP47 = {
    "hi": "hi-IN", "te": "te-IN", "ta": "ta-IN", "mr": "mr-IN", "kn": "kn-IN",
    "bn": "bn-IN", "gu": "gu-IN", "ml": "ml-IN", "pa": "pa-IN", "or": "od-IN",
    "as": "as-IN", "en": "en-IN",
}

# The UI sends language names, and first two letters are not always the ISO code
# ("kannada" -> "ka", "marathi" -> "ma"), so map names explicitly.
_NAME_TO_CODE = {
    "english": "en", "hindi": "hi", "telugu": "te", "tamil": "ta", "marathi": "mr",
    "kannada": "kn", "bengali": "bn", "gujarati": "gu", "malayalam": "ml",
    "punjabi": "pa", "odia": "or", "assamese": "as",
}


def language_code(lang_hint: str | None) -> str:
    """Sarvam language code for a UI language name or ISO code; "unknown" auto-detects."""
    hint = (lang_hint or "").strip().lower()
    return _BCP47.get(_NAME_TO_CODE.get(hint, hint.split("-")[0]), "unknown")


async def transcribe(audio_bytes: bytes, audio_format: str = "wav", lang_hint: str | None = None) -> str:
    """
    Speech-to-text (Saaras v4). Accepts regional-language audio, returns
    the transcript in the spoken language (auto-detected when no hint).
    """
    if not SARVAM_API_KEY:
        raise RuntimeError("SARVAM_API_KEY missing")
    headers = {"api-subscription-key": SARVAM_API_KEY}
    files = {"file": (f"audio.{audio_format}", audio_bytes, f"audio/{audio_format}")}
    data = {"model": "saaras:v4", "mode": "transcribe"}
    data["language_code"] = language_code(lang_hint)

    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(STT_URL, headers=headers, files=files, data=data)
        if r.status_code >= 400:
            raise RuntimeError(f"STT HTTP {r.status_code}: {r.text[:500]}")
        payload = r.json()
    return payload.get("transcript", "") or payload.get("text", "")
