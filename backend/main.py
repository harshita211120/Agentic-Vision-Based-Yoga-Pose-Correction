# backend/main.py

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from gemini import get_yoga_feedback

app = FastAPI()

# Allow frontend to talk to backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tighten this in production
    allow_methods=["*"],
    allow_headers=["*"],
)


class PoseData(BaseModel):
    keypoints: dict
    image: str  # base64 encoded jpeg


class FeedbackResponse(BaseModel):
    feedback: str
    confidence: str
    is_correct: bool = False


@app.get("/")
def health_check():
    return {"status": "Yoga AI backend running"}


@app.post("/api/analyze", response_model=FeedbackResponse)
async def analyze_pose(data: PoseData):
    # Skip if confidence is too low
    confidence = data.keypoints.get("overall_confidence", 1.0)
    if confidence < 0.6:
        return {
            "feedback": "Please step back so I can see your full body.",
            "confidence": "low",
            "is_correct": False,
        }

    result = await get_yoga_feedback(data.keypoints, data.image)

    return {
        "feedback": result["feedback"],
        "confidence": "high",
        "is_correct": result["is_correct"],
    }

# Run with: uvicorn main:app --reload --port 8000
