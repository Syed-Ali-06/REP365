import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, ArrowUpRight, Camera, Check, ChevronRight, Dumbbell, Flame, Footprints, HeartPulse, Home, Plus, Trophy, Users, X, Video, RotateCcw } from "lucide-react";
import "./style.css";

const STORAGE_KEY = "rep365.activityLogs.v1";

function getChallengeDay(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 1);
  start.setHours(0, 0, 0, 0);
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((today - start) / 86400000) + 1;
}

function getDaysInYear(year = new Date().getFullYear()) {
  return new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
}
const exercises = [
  { name: "Push-ups", icon: Dumbbell, unit: "reps", group: "Strength" },
  { name: "Squats", icon: Activity, unit: "reps", group: "Strength" },
  { name: "Star jumps", icon: Flame, unit: "reps", group: "Cardio" },
  { name: "Sit-ups", icon: HeartPulse, unit: "reps", group: "Strength" },
  { name: "Burpees", icon: Flame, unit: "reps", group: "Cardio" },
  { name: "Running", icon: Footprints, unit: "km", group: "Distance" },
  { name: "Cycling", icon: Footprints, unit: "km", group: "Distance" },
  { name: "Swimming", icon: Activity, unit: "lengths", group: "Distance" },
  { name: "Plank", icon: Activity, unit: "seconds", group: "Strength" },
  { name: "Pull-ups", icon: Dumbbell, unit: "reps", group: "Strength" }
];

function readSavedLogs() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function PushUpCamera({ onClose, onSave }) {
  const videoRef = useRef(null);
  const landmarkerRef = useRef(null);
  const streamRef = useRef(null);
  const frameRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const phaseRef = useRef("up");
  const repsRef = useRef(0);
  const [reps, setReps] = useState(0);
  const [phase, setPhase] = useState("Position yourself");
  const [status, setStatus] = useState("Preparing camera and pose detection…");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let startupStage = "checking camera support";
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          const secure = window.isSecureContext ? "secure" : "not secure";
          throw new Error(`This Android WebView cannot access the camera API (context: ${secure}). Please update Android System WebView and Chrome, then reopen REP365.`);
        }

        startupStage = "requesting camera permission";
        setStatus("Requesting camera access…");
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }
          });
        } catch (cameraError) {
          if (cameraError?.name === "OverconstrainedError" || cameraError?.name === "NotFoundError") {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
          } else {
            throw cameraError;
          }
        }
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        startupStage = "starting camera preview";
        const video = videoRef.current;
        if (!video) throw new Error("Camera started, but the video preview could not be found.");
        video.srcObject = stream;
        await video.play();

        startupStage = "loading the pose-detection library";
        setStatus("Camera connected. Loading on-device pose detection…");
        const vision = await import("@mediapipe/tasks-vision");
        startupStage = "downloading MediaPipe's vision runtime";
        const wasmPath = new URL("mediapipe/wasm", document.baseURI).href;
        const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
        startupStage = "loading the pose model";
        const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
            delegate: "CPU"
          },
          runningMode: "VIDEO",
          numPoses: 1
        });
        if (cancelled) { landmarker.close(); return; }
        landmarkerRef.current = landmarker;
        setStatus("Camera ready. Turn sideways so your shoulders, elbows and hips are visible.");
        const detect = () => {
          if (cancelled || !videoRef.current || !landmarkerRef.current) return;
          const currentVideo = videoRef.current;
          if (currentVideo.readyState >= 2 && currentVideo.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = currentVideo.currentTime;
            const result = landmarkerRef.current.detectForVideo(currentVideo, performance.now());
            const points = result.landmarks?.[0];
            if (points) {
              const left = [points[11], points[13], points[15]];
              const right = [points[12], points[14], points[16]];
              const visible = p => p && (p.visibility ?? 1) > 0.45;
              const side = left.every(visible) ? left : right.every(visible) ? right : null;
              if (side) {
                const [shoulder, elbow, wrist] = side;
                const a = Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x);
                const b = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
                let angle = Math.abs((a - b) * 180 / Math.PI);
                if (angle > 180) angle = 360 - angle;
                if (angle < 95 && phaseRef.current === "up") {
                  phaseRef.current = "down";
                  setPhase("Down — push back up");
                } else if (angle > 155 && phaseRef.current === "down") {
                  phaseRef.current = "up";
                  repsRef.current += 1;
                  setReps(repsRef.current);
                  setPhase("Up — good rep");
                } else if (phaseRef.current === "up") {
                  setPhase("Lower your body with control");
                }
              } else {
                setPhase("Move into side view — keep arm visible");
              }
            } else {
              setPhase("No person detected — adjust camera position");
            }
          }
          frameRef.current = requestAnimationFrame(detect);
        };
        frameRef.current = requestAnimationFrame(detect);
      } catch (err) {
        const messages = {
          NotAllowedError: "Android blocked camera access. Check REP365's camera permission, then close and reopen the app.",
          NotFoundError: "No camera was found on this device.",
          NotReadableError: "The camera is busy in another app. Close other camera apps and try again.",
          SecurityError: "Android WebView blocked camera access. Update Android System WebView and reopen REP365.",
          AbortError: "The camera could not start. Close other apps using the camera and try again."
        };
        const eventTarget = err?.target || err?.currentTarget;
        const eventSource = eventTarget?.src || eventTarget?.href || eventTarget?.currentSrc;
        const detail = messages[err?.name]
          || err?.message
          || err?.error?.message
          || (err instanceof Event
            ? `${err.type || "unknown"} event${eventSource ? ` from ${eventSource}` : ""}${eventTarget?.tagName ? ` on ${eventTarget.tagName}` : ""}`
            : String(err))
          || "No technical error details were provided.";
        if (streamRef.current) {
          setError(`The camera connected, but REP365 failed while ${startupStage}. Details: ${detail}`);
          setStatus("Camera is connected. Pose detection did not finish loading.");
        } else {
          setError(`REP365 failed while ${startupStage}. Details: ${detail}`);
          setStatus("");
        }
      }
    }
    start();
    return () => {
      cancelled = true;
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach(track => track.stop());
      landmarkerRef.current?.close();
    };
  }, []);

  function finish() {
    onSave(repsRef.current);
    onClose();
  }

  return <div className="modal-backdrop camera-backdrop">
    <section className="camera-modal">
      <div className="modal-top">
        <div><p className="eyebrow">AI WORKOUT CHECK</p><h2>Push-up verification</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close camera"><X/></button>
      </div>
      <div className="camera-view">
        <video ref={videoRef} autoPlay playsInline muted />
        {!status && error && <div className="camera-placeholder"><Camera size={32}/><p>Camera unavailable</p></div>}
      </div>
      {error ? <p className="camera-error">{error}</p> : <p className="hint">{status || "Loading pose detection…"}</p>}
      <div className="camera-stats"><div><strong>{reps}</strong><small>DETECTED REPS</small></div><div><strong>{phase}</strong><small>POSE STATUS</small></div></div>
      <p className="hint">For best results, place your phone side-on with your full upper body visible. This is an early pose-estimation feature, so check the count yourself.</p>
      <button className="primary full" onClick={finish}><Check size={17}/> Save {reps} detected reps</button>
    </section>
  </div>;
}

function App() {
  const [tab, setTab] = useState("Today");
  const day = getChallengeDay();
  const daysInYear = getDaysInYear();
  const [logs, setLogs] = useState(readSavedLogs);
  const [modal, setModal] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [exercise, setExercise] = useState("Push-ups");
  const [amount, setAmount] = useState("12");
  const [mode, setMode] = useState("Practice");
  const total = useMemo(() => logs.filter(item => item.date === new Date().toISOString().slice(0, 10)).reduce((n, item) => n + Number(item.amount), 0), [logs]);
  const selected = exercises.find(e => e.name === exercise) || exercises[0];

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(logs)); }
    catch (err) { console.error("Could not save REP365 activity logs", err); }
  }, [logs]);

  function addLog(name, value, verified = false) {
    if (!Number.isFinite(value) || value <= 0) return;
    const item = {
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      exercise: name,
      amount: value,
      unit: (exercises.find(e => e.name === name) || exercises[0]).unit,
      mode: verified ? "Verified" : mode,
      verified,
      date: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };
    setLogs(items => [item, ...items]);
  }

  function saveLog(e) {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return;
    addLog(exercise, value, false);
    setModal(false);
  }

  const todayLogs = logs.filter(item => item.date === new Date().toISOString().slice(0, 10));
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">R</span>REP<span>365</span></a><div className="avatar">SA</div></header>
    <main>
      <section className="welcome"><div><p className="eyebrow">YOUR DAILY EDGE</p><h1>Make today<br/> <em>count.</em></h1><p className="muted">Small wins. Every day. Together.</p></div><div className="streak"><Flame size={18}/><b>7</b><small>DAY STREAK</small></div></section>
      <section className="challenge-card"><div className="card-head"><div><span className="eyebrow">THE 365 CHALLENGE</span><h2>Day {day}<span> / {daysInYear}</span></h2></div><span className="live-pill"><i/> IN PROGRESS</span></div><div className="progress-track"><span style={{width:(day/daysInYear*100)+"%"}}/></div><div className="challenge-foot"><span><b>{day}</b> push-ups target</span><span>{Math.round(day/daysInYear*100)}% complete</span></div><div className="challenge-actions"><button className="primary" onClick={()=>{setExercise("Push-ups");setModal(true)}}><Camera size={17}/> Start challenge <ArrowUpRight size={16}/></button></div><p className="hint">Your activity is saved on this device. Cloud sharing will be added separately.</p></section>
      <section className="section-head"><div><p className="eyebrow">KEEP MOVING</p><h2>Quick log</h2></div><button className="text-button" onClick={()=>setModal(true)}>All exercises <ChevronRight size={15}/></button></section>
      <div className="exercise-grid">{exercises.slice(0,4).map(item=>{const Icon=item.icon;return <button className="exercise-tile" key={item.name} onClick={()=>{setExercise(item.name);setAmount("10");setModal(true)}}><span className="exercise-icon"><Icon size={19}/></span><b>{item.name}</b><small>{item.group}</small></button>})}</div>
      <section className="section-head activity-title"><div><p className="eyebrow">YOUR PROGRESS</p><h2>Today so far</h2></div><span className="total">{total} <small>total units</small></span></section>
      <div className="activity-list">{todayLogs.slice(0,8).map(item=><div className="activity-row" key={item.id}><span className="tick"><Check size={16}/></span><div><b>{item.exercise}{item.verified ? " · AI checked" : ""}</b><small>{item.time} · {item.mode || "Practice"}</small></div><strong>{item.amount} <small>{item.unit}</small></strong></div>)}{todayLogs.length===0 && <p className="hint">No activities logged today. Start with a quick session.</p>}</div>
      <section className="friend-card"><div className="friend-avatars"><span>SA</span><span>FR</span></div><div><b>Better together.</b><p>Challenge a friend and keep each other moving.</p></div><button onClick={()=>setTab("Friends")}><Users size={17}/></button></section>
    </main>
    <nav className="bottom-nav">{[{name:"Today",icon:Home},{name:"Activity",icon:Activity},{name:"Friends",icon:Users},{name:"Stats",icon:Trophy}].map(item=>{const Icon=item.icon;return <button className={tab===item.name?"active":""} key={item.name} onClick={()=>setTab(item.name)}><Icon size={19}/><span>{item.name}</span></button>})}</nav>
    {tab!=="Today" && <div className="tab-note"><button className="close-note" onClick={()=>setTab("Today")}><X size={16}/></button><p className="eyebrow">{tab.toUpperCase()}</p><h2>{tab==="Friends"?"Your training circle":tab==="Stats"?"Your progress":"Recent activity"}</h2><p>{tab==="Activity" ? "Your recent sessions are saved on this device." : "Shared accounts, live leaderboards and synced stats still need backend integration."}</p>{tab==="Activity" && logs.slice(0,10).map(item=><p key={item.id}>{item.date} · {item.exercise}: {item.amount} {item.unit}</p>)}</div>}
    {modal && <div className="modal-backdrop" onClick={()=>setModal(false)}><form className="log-modal" onSubmit={saveLog} onClick={e=>e.stopPropagation()}><div className="modal-top"><div><p className="eyebrow">RECORD A SESSION</p><h2>Log activity</h2></div><button type="button" className="icon-button" onClick={()=>setModal(false)}><X/></button></div><label>Exercise<select value={exercise} onChange={e=>setExercise(e.target.value)}>{exercises.map(x=><option key={x.name}>{x.name}</option>)}</select></label><label>Amount ({selected.unit})<input type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} required/></label><div className="mode-switch"><button type="button" className={mode==="Practice"?"chosen":""} onClick={()=>setMode("Practice")}>Practice</button><button type="button" className={mode==="Official"?"chosen":""} onClick={()=>setMode("Official")}>Official</button></div><p className="hint">Manual entries are saved locally. Camera verification is an experimental feature and may miscount reps.</p>{exercise==="Push-ups" && <button type="button" className="secondary-action" onClick={()=>{setModal(false);setCameraOpen(true)}}><Video size={17}/> Verify push-ups with camera</button>}<button className="primary full" type="submit"><Plus size={17}/> Save activity</button></form></div>}
    {cameraOpen && <PushUpCamera onClose={()=>setCameraOpen(false)} onSave={count=>{if(count>0)addLog("Push-ups",count,true)}}/>}
  </div>;
}
createRoot(document.getElementById("root")).render(<App />);
