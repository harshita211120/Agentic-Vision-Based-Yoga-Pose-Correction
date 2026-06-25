# 🧘 Agentic Vision-Based Yoga Pose Correction

A real-time yoga posture correction web app that uses **MediaPipe** for pose estimation and **Gemini 2.5 Flash-Lite** as an agentic reasoning layer, giving accurate, spoken feedback across virtually any yoga pose without training a separate model for each one.

## The Problem

Traditional pose-correction systems train a dedicated ML model per pose. That doesn't scale. Yoga has 1000+ recognized poses, and collecting labeled datasets for each one is impractical for an individual project.

## The Approach

Instead of training more models, this project separates **measurement** from **reasoning**:

```
Webcam feed
     │
     ▼
MediaPipe Pose (runs client-side, in-browser)
     │   extracts 33 body landmarks in real time
     ▼
Joint angle calculation (trigonometry on landmark coordinates)
     │
     ▼
Stability detection (only proceeds once the pose is held steady)
     │
     ▼
FastAPI backend → Gemini 2.5 Flash-Lite
     │   reasons about pose correctness using image + joint angles
     ▼
Structured JSON response (feedback text + is_correct flag)
     │
     ▼
Web Speech API → spoken correction, hands-free
```

MediaPipe handles keypoint extraction the same way for every pose; it never needs retraining. Gemini, already knowledgeable about yoga and biomechanics from its training data, handles the reasoning about whether the detected joint angles look correct for whatever pose the user is attempting.

## Features

- **Real-time pose detection** entirely in-browser via MediaPipe, with a live skeleton overlay on the video feed
- **Joint angle computation** (knees, hips, elbows, shoulder/hip symmetry) using vector trigonometry
- **Stability gating**: analysis only triggers once a pose is held steady, avoiding wasted API calls on transitional movement
- **Agentic feedback via Gemini**: no pose-specific training data required; works across the full range of yoga poses Gemini already understands
- **Smart silence**: once a pose is confirmed correct, the app gives one confirmation and goes quiet until it detects movement into a new pose, instead of repeating itself
- **Voice feedback** via the Web Speech API, so users don't need to look at a screen mid-pose
- **Low-confidence handling**: if landmark visibility is too low (e.g. user is out of frame), the app asks them to reposition instead of guessing

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Pose Estimation | MediaPipe Pose (runs client-side) | `0.5.1675469404` |
| Frontend | React (Vite) | - |
| Backend | FastAPI (Python) | Python `3.10.11` |
| AI Reasoning | Gemini 2.5 Flash-Lite | - |
| Voice Feedback | Web Speech API (browser-native) | - |

## Project Structure

```
.
├── backend/
│   ├── main.py        # FastAPI routes
│   ├── gemini.py       # Gemini API integration + JSON response parsing
│   └── prompts.py      # System prompt with yoga pose knowledge
└── frontend/
    └── src/
        └── App.jsx      # Camera feed, MediaPipe pipeline, UI
```

## Prerequisites

- **Python 3.10.x** (tested on 3.10.11), see [python.org](https://python.org)
- **Node.js 18+** and npm, see [nodejs.org](https://nodejs.org)
- A free **Gemini API key**, from [aistudio.google.com](https://aistudio.google.com)

Check your versions:
```bash
python --version
node --version
```

## Running Locally

Clone the repo, then set up the backend and frontend in two separate terminals.

### 1. Backend setup

```bash
cd backend
python -m venv venv
```

Activate the virtual environment:
```bash
# Windows
venv\Scripts\activate

# macOS/Linux
source venv/bin/activate
```

Install dependencies:
```bash
pip install fastapi uvicorn google-generativeai python-dotenv pillow
```

Create a file named exactly `.env` inside the `backend/` folder (not `.env.txt`; check this carefully on Windows, where file extensions are sometimes hidden) with your Gemini API key:
```
GEMINI_API_KEY=your_key_here
```

Start the backend server:
```bash
uvicorn main:app --reload --port 8000
```

You should see `Uvicorn running on http://127.0.0.1:8000`. Leave this terminal running.

### 2. Frontend setup

Open a **second** terminal:
```bash
cd frontend
npm install
npm run dev
```

This installs all dependencies (including `@mediapipe/pose` at version `0.5.1675469404`, pinned via `package-lock.json`) and starts the Vite dev server, typically at `http://localhost:5173`.

### 3. Use the app

Open the printed `localhost` URL in your browser, allow camera access when prompted, and stand back so your full body is visible in frame. Hold a pose steadily for a couple of seconds to trigger analysis.

> **Note:** Both terminals (backend on port 8000, frontend on port 5173) need to stay running simultaneously for the app to work.

## How the Scoring Works

1. MediaPipe extracts 33 landmarks per frame, entirely client-side
2. Custom angle functions compute key joint angles (knee, hip, elbow flexion, shoulder/hip tilt) using `atan2`-based vector math
3. A stability check waits for ~15 consecutive low-movement frames before triggering analysis, so feedback isn't generated mid-transition
4. The current frame + computed angles are sent to the backend, which forwards them to Gemini with a prompt asking for strict JSON: `{"is_correct": bool, "feedback": "..."}`
5. The frontend speaks the feedback aloud and, if the pose was marked correct, goes silent until real movement is detected again

## Disclaimer

AI-generated feedback is for general guidance only and is not a substitute for instruction from a certified yoga teacher, especially for users with injuries or medical conditions.
