import { useRef, useEffect, useState, useCallback } from "react"

export default function App() {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const lastAPICallRef = useRef(0)

  const [feedback, setFeedback] = useState(
    "Stand in front of camera and begin your pose"
  )
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isMuted, setIsMuted] = useState(false)

  // Keep "live" copies of state that don't go stale inside MediaPipe's callback
  const isAnalyzingRef = useRef(false)
  const isMutedRef = useRef(false)

  useEffect(() => { isAnalyzingRef.current = isAnalyzing }, [isAnalyzing])
  useEffect(() => { isMutedRef.current = isMuted }, [isMuted])

  // ── Silent/locked state ─────────────────────────────────────────────────
  // Once Gemini confirms a pose is correct, we speak one "great job" message
  // and then go silent (no more API calls) until real movement is detected.
  const isLockedRef = useRef(false)

  // Angle calculator
  function calculateAngle(a, b, c) {
    const radians =
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x)
    let angle = Math.abs((radians * 180) / Math.PI)
    if (angle > 180) angle = 360 - angle
    return Math.round(angle)
  }

  function extractKeypoints(lm) {
    return {
      left_knee:  calculateAngle(lm[23], lm[25], lm[27]),
      right_knee: calculateAngle(lm[24], lm[26], lm[28]),
      left_hip:   calculateAngle(lm[11], lm[23], lm[25]),
      right_hip:  calculateAngle(lm[12], lm[24], lm[26]),
      left_elbow: calculateAngle(lm[11], lm[13], lm[15]),
      right_elbow:calculateAngle(lm[12], lm[14], lm[16]),
      shoulder_diff: Math.round(Math.abs(lm[11].y - lm[12].y) * 100),
      hip_tilt:      Math.round(Math.abs(lm[23].y - lm[24].y) * 100),
      overall_confidence: Math.min(
        lm[25].visibility, lm[26].visibility,
        lm[23].visibility, lm[24].visibility
      ),
    }
  }

  // Stability + movement checker
  const prevKpRef = useRef(null)
  const stableCountRef = useRef(0)
  const MOVEMENT_THRESHOLD = 5 // degrees - same threshold used for both stability and "did they move" detection

  // Returns { stable, moved } - moved is true if movement exceeded the threshold
  // since the previous frame, regardless of stability streak.
  function checkMovement(kp) {
    if (!prevKpRef.current) {
      prevKpRef.current = kp
      return { stable: false, moved: false }
    }
    const movement = Math.max(
      Math.abs(kp.left_knee  - prevKpRef.current.left_knee),
      Math.abs(kp.right_knee - prevKpRef.current.right_knee),
      Math.abs(kp.left_hip   - prevKpRef.current.left_hip)
    )
    prevKpRef.current = kp

    const moved = movement >= MOVEMENT_THRESHOLD

    if (!moved) stableCountRef.current++
    else stableCountRef.current = 0

    return { stable: stableCountRef.current >= 15, moved }
  }

  // Speak feedback
  function speak(text) {
    if (isMutedRef.current || !text) return
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 0.85
    u.pitch = 1.0
    const voices = window.speechSynthesis.getVoices()
    const preferred = voices.find(v => v.lang === "en-US")
    if (preferred) u.voice = preferred
    window.speechSynthesis.speak(u)
  }

  // Capture canvas frame
  function captureFrame() {
    const canvas = canvasRef.current
    if (!canvas) return null
    return canvas.toDataURL("image/jpeg", 0.7).split(",")[1]
  }

  // Call backend — reads/writes refs instead of relying on closures over state
  const analyzepose = useCallback(async (keypoints) => {
    const now = Date.now()
    if (now - lastAPICallRef.current < 4000) return
    if (isAnalyzingRef.current) return

    lastAPICallRef.current = now
    isAnalyzingRef.current = true
    setIsAnalyzing(true)

    try {
      const image = captureFrame()
      const res = await fetch("http://localhost:8000/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keypoints, image }),
      })
      const data = await res.json()
      setFeedback(data.feedback)
      speak(data.feedback)

      // If Gemini says this pose is correct, go silent until movement resumes.
      if (data.is_correct) {
        isLockedRef.current = true
      }
    } catch (e) {
      console.error(e)
      setFeedback("Backend not connected. Start your Python server.")
    } finally {
      isAnalyzingRef.current = false
      setIsAnalyzing(false)
    }
  }, [])

  // MediaPipe setup — runs ONCE on mount. analyzepose is stable (no deps) so
  // this effect never needs to re-run, and pose.onResults always calls the
  // one true analyzepose function which reads fresh ref values every time.
  useEffect(() => {
    let cameraInstance = null

    async function setupMediaPipe() {
      const { Pose, POSE_CONNECTIONS } = window
      const { Camera } = window
      const { drawConnectors, drawLandmarks } = window

      const pose = new Pose({
        locateFile: (file) =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      })

      pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        minDetectionConfidence: 0.6,
        minTrackingConfidence: 0.6,
      })

      pose.onResults((results) => {
        const canvas = canvasRef.current
        const ctx = canvas?.getContext("2d")
        if (!ctx || !results.image) return

        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height)

        if (results.poseLandmarks) {
          drawConnectors(ctx, results.poseLandmarks, POSE_CONNECTIONS,
            { color: "#00FF88", lineWidth: 2 })
          drawLandmarks(ctx, results.poseLandmarks,
            { color: "#FF4444", lineWidth: 1, radius: 4 })

          const keypoints = extractKeypoints(results.poseLandmarks)
          const { stable, moved } = checkMovement(keypoints)

          // Movement while locked immediately unlocks - next stable hold
          // will trigger a fresh analysis as normal.
          if (isLockedRef.current && moved) {
            isLockedRef.current = false
          }

          if (!isLockedRef.current && stable) {
            analyzepose(keypoints)
          }
        }
      })

      if (videoRef.current) {
        cameraInstance = new Camera(videoRef.current, {
          onFrame: async () => {
            await pose.send({ image: videoRef.current })
          },
          width: 640,
          height: 480,
        })
        cameraInstance.start()
      }
    }

    setupMediaPipe()

    return () => {
      if (cameraInstance) cameraInstance.stop()
    }
  }, [analyzepose])

  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center",
      minHeight: "100vh", background: "#0a0a0a", color: "white", padding: "20px",
      fontFamily: "sans-serif"
    }}>
      <h1 style={{ color: "#00FF88", marginBottom: "4px" }}>🧘 Yoga AI Coach</h1>
      <p style={{ color: "#666", marginBottom: "16px", fontSize: "14px" }}>
        Stand back so your full body is visible
      </p>

      {/* Camera feed */}
      <div style={{ position: "relative" }}>
        <video ref={videoRef} style={{ display: "none" }} />
        <canvas
          ref={canvasRef} width={640} height={480}
          style={{ borderRadius: "12px", border: "2px solid #00FF88", display: "block" }}
        />
        {isAnalyzing && (
          <div style={{
            position: "absolute", top: 10, right: 10,
            background: "#00FF88", color: "black",
            padding: "4px 12px", borderRadius: "20px", fontSize: "13px"
          }}>
            Analyzing...
          </div>
        )}
      </div>

      {/* Feedback */}
      <div style={{
        marginTop: "20px", padding: "16px 24px",
        background: "#1a1a1a", borderRadius: "12px",
        border: "1px solid #333", maxWidth: "600px", width: "100%",
        fontSize: "18px", textAlign: "center", lineHeight: 1.6
      }}>
        🎙️ {feedback}
      </div>

      {/* Controls */}
      <button
        onClick={() => setIsMuted(!isMuted)}
        style={{
          marginTop: "16px", padding: "10px 24px",
          borderRadius: "8px", border: "none", cursor: "pointer",
          fontSize: "16px",
          background: isMuted ? "#333" : "#00FF88",
          color: isMuted ? "white" : "black",
        }}
      >
        {isMuted ? "🔇 Unmute" : "🔊 Mute"}
      </button>

      <p style={{ marginTop: "20px", color: "#555", fontSize: "12px", textAlign: "center" }}>
        ⚠️ AI suggestions are for guidance only. Consult a certified instructor for medical concerns.
      </p>
    </div>
  )
}
