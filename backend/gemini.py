# backend/gemini.py

import google.generativeai as genai
import asyncio
import json
import os
from dotenv import load_dotenv
from prompts import build_prompt

load_dotenv()
genai.configure(api_key=os.getenv("GEMINI_API_KEY"))

model = genai.GenerativeModel("gemini-2.5-flash-lite")


def _call_gemini_sync(prompt: str, image_base64: str) -> dict:
    """
    The actual blocking call. Runs in a worker thread via asyncio.to_thread
    so it never freezes the main event loop.

    Asks Gemini to return strict JSON so we get a reliable boolean flag
    instead of trying to guess correctness from free-form text.
    """
    image_data = {
        "mime_type": "image/jpeg",
        "data": image_base64
    }

    json_instruction = (
        "\n\nRespond ONLY with valid JSON, no markdown fences, no preamble, "
        "in exactly this shape:\n"
        '{"is_correct": true or false, "feedback": "your 1-2 sentence message"}\n\n'
        "Set is_correct to true ONLY if the pose is correctly aligned and needs "
        "no further correction right now. If is_correct is true, feedback should "
        "be a short congratulatory line like 'Great job, you are holding this "
        "perfectly.' If is_correct is false, feedback should be the specific "
        "correction needed."
    )

    response = model.generate_content(
        [prompt + json_instruction, image_data],
        generation_config={
            "max_output_tokens": 120,
            "temperature": 0.3
        }
    )

    raw = response.text.strip()
    # Defensive cleanup in case the model wraps output in ```json fences anyway
    if raw.startswith("```"):
        raw = raw.strip("`")
        if raw.startswith("json"):
            raw = raw[4:]
        raw = raw.strip()

    parsed = json.loads(raw)
    return {
        "is_correct": bool(parsed.get("is_correct", False)),
        "feedback": str(parsed.get("feedback", "")).strip(),
    }


async def get_yoga_feedback(keypoints: dict, image_base64: str) -> dict:
    try:
        prompt = build_prompt(keypoints)

        # Run the blocking SDK call in a separate thread so the event loop
        # stays free to handle other requests while we wait on Gemini.
        result = await asyncio.to_thread(_call_gemini_sync, prompt, image_base64)
        return result

    except Exception as e:
        print(f"Gemini error: {e}")
        return {
            "is_correct": False,
            "feedback": "Hold your position, I am analyzing your pose.",
        }
