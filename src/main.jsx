import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { Activity, ArrowUpRight, Camera, Check, ChevronRight, Copy, Dumbbell, Flame, Footprints, HeartPulse, Home, MapPin, Plus, Trophy, Users, X, Video, RotateCcw, Timer, Route } from "lucide-react";
import { App as CapacitorApp } from "@capacitor/app";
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
  const startedRef = useRef(false);
  const stableSinceRef = useRef(0);
  const downSinceRef = useRef(0);
  const upSinceRef = useRef(0);
  const lastRepAtRef = useRef(0);
  const [started, setStarted] = useState(false);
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
        setStatus("Camera ready. Secure your phone, get into position, then tap Start set.");
        phaseRef.current = "waiting";
        const detect = () => {
          if (cancelled || !videoRef.current || !landmarkerRef.current) return;
          const currentVideo = videoRef.current;
          if (currentVideo.readyState >= 2 && currentVideo.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = currentVideo.currentTime;
            const result = landmarkerRef.current.detectForVideo(currentVideo, performance.now());
            const points = result.landmarks?.[0];
            if (points) {
              const arms = [
                [points[11], points[13], points[15]],
                [points[12], points[14], points[16]]
              ];
              const confidence = arm => Math.min(...arm.map(p => p?.visibility ?? 0));
              const usable = arms.filter(arm => arm.every(p => p && (p.visibility ?? 1) > 0.22))
                .sort((a,b) => confidence(b)-confidence(a));
              const side = usable[0];
              if (side) {
                const [shoulder, elbow, wrist] = side;
                const a = Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x);
                const b = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
                let angle = Math.abs((a - b) * 180 / Math.PI);
                if (angle > 180) angle = 360 - angle;
                const now = performance.now();
                if (!startedRef.current) {
                  setPhase("Ready — tap Start set when positioned");
                } else if (angle >= 132) {
                  downSinceRef.current = 0;
                  if (!upSinceRef.current) upSinceRef.current = now;
                  if (!stableSinceRef.current) stableSinceRef.current = now;
                  if (now - stableSinceRef.current > 300 && phaseRef.current === "waiting") {
                    phaseRef.current = "up";
                    setPhase("Starting position detected — begin your first rep");
                  } else if (phaseRef.current === "down" && now - upSinceRef.current > 110 && now - lastRepAtRef.current > 450) {
                    phaseRef.current = "up";
                    lastRepAtRef.current = now;
                    repsRef.current += 1;
                    setReps(repsRef.current);
                    setPhase("Rep counted — lower with control");
                  }
                } else if (angle <= 124) {
                  stableSinceRef.current = 0;
                  upSinceRef.current = 0;
                  if (!downSinceRef.current) downSinceRef.current = now;
                  if (phaseRef.current === "up" && now - downSinceRef.current > 110) {
                    phaseRef.current = "down";
                    setPhase("Bottom position — push back up");
                  }
                } else {
                  stableSinceRef.current = 0;
                  downSinceRef.current = 0;
                  upSinceRef.current = 0;
                  setPhase(phaseRef.current === "down" ? "Almost there — extend your arms" : "Move through the full range");
                }
              } else {
                setPhase("Turn side-on and keep one shoulder, elbow and wrist visible");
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

  function beginSet() {
    repsRef.current = 0; setReps(0); phaseRef.current = "waiting";
    stableSinceRef.current = 0; downSinceRef.current = 0; upSinceRef.current = 0; lastRepAtRef.current = 0;
    startedRef.current = true; setStarted(true); setPhase("Hold the top position briefly to calibrate");
  }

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
      <p className="hint">Place the phone side-on at roughly elbow height, far enough away to see your shoulder, elbow and wrist. One visible arm is enough; showing your whole body also helps future form checks.</p>
      <div className="rep-adjust"><button type="button" className="secondary-action" onClick={()=>{repsRef.current=Math.max(0,repsRef.current-1);setReps(repsRef.current);}}>− Remove rep</button><button type="button" className="secondary-action" onClick={()=>{repsRef.current+=1;setReps(repsRef.current);}}>+ Add missed rep</button></div>
      <div className="camera-actions">{!started ? <button className="primary full" onClick={beginSet}><Check size={17}/> Start set</button> : <button className="secondary-action" onClick={beginSet}><RotateCcw size={16}/> Reset count</button>}<button className="primary full" onClick={finish}><Check size={17}/> Save {reps} reps</button></div>
    </section>
  </div>;
}


function haversineKm(a,b) {
  const rad=n=>n*Math.PI/180, dLat=rad(b.lat-a.lat), dLon=rad(b.lon-a.lon);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
function RunTracker({onClose,onSave}) {
  const [kind,setKind]=useState("Outdoor");
  const [running,setRunning]=useState(false);
  const [distance,setDistance]=useState(0);
  const [elapsed,setElapsed]=useState(0);
  const [manualDistance,setManualDistance]=useState("5");
  const [manualMinutes,setManualMinutes]=useState("30");
  const [gpsStatus,setGpsStatus]=useState("Ready to track");
  const watchRef=useRef(null), lastPointRef=useRef(null), startRef=useRef(0), timerRef=useRef(null);
  useEffect(()=>()=>{if(watchRef.current!==null){if(Capacitor.isNativePlatform())Geolocation.clearWatch({id:watchRef.current});else navigator.geolocation?.clearWatch(watchRef.current);}if(timerRef.current)clearInterval(timerRef.current);},[]);
  const onPosition=pos=>{
    const {latitude,longitude,accuracy}=pos.coords;
    if(accuracy>35){setGpsStatus("GPS accuracy is low — finding a clearer signal");return;}
    const point={lat:latitude,lon:longitude};
    if(lastPointRef.current){const segment=haversineKm(lastPointRef.current,point);if(segment>0.003&&segment<0.25)setDistance(v=>v+segment);}
    lastPointRef.current=point;setGpsStatus("GPS tracking active");
  };
  async function start() {
    if(kind==="Outdoor"&&!Capacitor.isNativePlatform()&&!navigator.geolocation){setGpsStatus("GPS is unavailable on this device.");return;}
    setDistance(0);setElapsed(0);lastPointRef.current=null;startRef.current=Date.now();setRunning(true);setGpsStatus(kind==="Outdoor"?"Waiting for GPS signal…":"Treadmill session in progress");
    timerRef.current=setInterval(()=>setElapsed(Math.floor((Date.now()-startRef.current)/1000)),1000);
    if(kind==="Outdoor"){
      try{
        if(Capacitor.isNativePlatform()){
          const permission=await Geolocation.requestPermissions();
          if(permission.location!=="granted"){setGpsStatus("Location permission denied. Allow location access for REP365.");setRunning(false);return;}
          watchRef.current=await Geolocation.watchPosition({enableHighAccuracy:true,timeout:15000},(pos,err)=>{if(err){setGpsStatus(err.message||"GPS signal unavailable.");return;}if(pos)onPosition(pos);});
        }else{
          watchRef.current=navigator.geolocation.watchPosition(onPosition,err=>setGpsStatus(err.code===1?"Location permission denied. Allow location access for REP365.":"GPS signal unavailable. Try an open outdoor area."),{enableHighAccuracy:true,maximumAge:1000,timeout:15000});
        }
      }catch(err){setGpsStatus(err.message||"Could not start GPS.");setRunning(false);}
    }
  }
  async function stopAndSave(){
    if(kind==="Outdoor"){
      if(watchRef.current!==null){if(Capacitor.isNativePlatform())await Geolocation.clearWatch({id:watchRef.current});else navigator.geolocation.clearWatch(watchRef.current);}
      watchRef.current=null;if(timerRef.current)clearInterval(timerRef.current);timerRef.current=null;
      setRunning(false);const mins=Math.max(1,Math.round(elapsed/60));const km=Number(distance.toFixed(3));
      if(km<=0){setGpsStatus("No distance recorded. Keep GPS active for longer before saving.");return;}
      onSave(km,mins,"Outdoor");
    } else {
      const km=Number(manualDistance),mins=Number(manualMinutes);
      if(!Number.isFinite(km)||km<=0||!Number.isFinite(mins)||mins<=0){setGpsStatus("Enter a valid distance and duration.");return;}
      onSave(km,mins,"Treadmill");
    }
  }
  const pace=distance>0?Math.floor(elapsed/60/distance)+":"+String(Math.floor((elapsed/60/distance%1)*60)).padStart(2,"0"):"—";
  return <div className="modal-backdrop"><section className="camera-modal run-modal">
    <div className="modal-top"><div><p className="eyebrow">RUN TRACKER</p><h2>{kind==="Outdoor"?"Outdoor run":"Treadmill run"}</h2></div><button className="icon-button" onClick={onClose}><X/></button></div>
    <div className="mode-switch"><button type="button" className={kind==="Outdoor"?"chosen":""} onClick={()=>{if(!running)setKind("Outdoor")}}>Outdoor GPS</button><button type="button" className={kind==="Treadmill"?"chosen":""} onClick={()=>{if(!running)setKind("Treadmill")}}>Treadmill</button></div>
    {kind==="Outdoor"?<div className="run-metrics"><div><strong>{distance.toFixed(2)}</strong><small>DISTANCE · KM</small></div><div><strong>{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,"0")}</strong><small>TIME</small></div><div><strong>{pace}</strong><small>PACE · MIN/KM</small></div></div>:<div className="run-inputs"><label>Distance (km)<input type="number" min="0.01" step="0.01" value={manualDistance} onChange={e=>setManualDistance(e.target.value)}/></label><label>Duration (minutes)<input type="number" min="1" step="1" value={manualMinutes} onChange={e=>setManualMinutes(e.target.value)}/></label></div>}
    <p className="hint">{gpsStatus}</p>
    {!running?<button className="primary full" onClick={kind==="Outdoor"?start:stopAndSave}>{kind==="Outdoor"?"Start GPS run":"Save treadmill run"}</button>:<button className="primary full" onClick={stopAndSave}>Finish and save run</button>}
    <button className="auth-toggle" onClick={onClose}>Cancel</button>
  </section></div>;
}

function makeId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
  });
}
function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
function calculateStreak(activityLogs) {
  const dates = new Set(activityLogs.map(item => item.date).filter(Boolean));
  const cursor = new Date(); cursor.setHours(0,0,0,0);
  if (!dates.has(localDate(cursor))) cursor.setDate(cursor.getDate()-1);
  let count = 0;
  while (dates.has(localDate(cursor))) { count++; cursor.setDate(cursor.getDate()-1); }
  return count;
}
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

function AuthPanel() {
  const [signup,setSignup]=useState(false),[email,setEmail]=useState(""),[password,setPassword]=useState("");
  const [username,setUsername]=useState(""),[displayName,setDisplayName]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[showPassword,setShowPassword]=useState(false);
  async function submit(e) {
    e.preventDefault();setBusy(true);setMessage("");
    try {
      if(!supabase) throw new Error("Cloud connection is missing from this build.");
      if(signup) {
        const clean=username.trim().toLowerCase().replace(/[^a-z0-9_]/g,"");
        if(clean.length<3) throw new Error("Username must contain at least 3 letters, numbers or underscores.");
        if(password.length<12 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) throw new Error("Use at least 12 characters with uppercase and lowercase letters, a number and a symbol.");
        const {data,error}=await supabase.auth.signUp({email:email.trim(),password,options:{data:{username:clean,display_name:displayName.trim()||clean}}});
        if(error) throw error;
        setMessage(data.session?"Account created. Signing you in…":"Account created. Check your email to confirm it, then sign in.");
      } else {
        const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});
        if(error) throw error;
      }
    } catch(err) {setMessage(err.message||"Could not complete account request.");}
    finally {setBusy(false);}
  }
  async function sendReset() {
    if(!email.trim()){setMessage("Enter your account email first.");return;}
    setBusy(true);setMessage("");
    try {
      const {error}=await supabase.auth.resetPasswordForEmail(email.trim());
      if(error)throw error;
      setMessage("If an account exists for this email, a password reset email has been sent. Check your inbox and spam folder.");
    } catch(err){setMessage(err.message||"Could not request a password reset.");}
    finally{setBusy(false);}
  }
  return <div className="auth-wrap"><div className="auth-card"><p className="eyebrow">YOUR REP365 ACCOUNT</p><h2>{signup?"Create your account":"Welcome back"}</h2><p className="hint">Sign in to save workouts to the cloud and connect with friends.</p>
    <form onSubmit={submit}>
      {signup&&<><label>Display name<input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Your name"/></label><label>Username<input value={username} onChange={e=>setUsername(e.target.value)} placeholder="e.g. rep365user" required/></label></>}
      <label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="you@example.com"/></label>
      <label>Password<input type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} minLength={signup?12:1} required placeholder={signup?"12+ characters, mixed case, number and symbol":"Your password"}/></label><button type="button" className="auth-toggle" onClick={()=>setShowPassword(v=>!v)}>{showPassword?"Hide password":"Show password"}</button>
      {message&&<p className="auth-message">{message}</p>}
      <button className="primary full" disabled={busy}>{busy?"Please wait…":signup?"Create account":"Sign in"}</button>
    </form>
    {!signup&&<button type="button" className="auth-toggle" onClick={sendReset} disabled={busy}>Forgot password?</button>}<button type="button" className="auth-toggle" onClick={()=>{setSignup(!signup);setMessage("");}}>{signup?"Already registered? Sign in":"New to REP365? Create an account"}</button>
  </div></div>;
}

function ProgressChart({ownLogs,friendLogs=[],exercise,friendName}) {
 const dates=[...new Set([...ownLogs,...friendLogs].map(x=>x.date).filter(Boolean))].sort();
 const points=dates.map(date=>({date,own:ownLogs.filter(x=>x.date===date).reduce((n,x)=>n+Number(x.amount),0),friend:friendLogs.filter(x=>x.date===date).reduce((n,x)=>n+Number(x.amount),0)}));
 if(!points.length)return <div className="chart-empty">Log {exercise.toLowerCase()} to start building your progress graph.</div>;
 const max=Math.max(1,...points.flatMap(x=>[x.own,x.friend])),w=320,h=150,pad=22;
 const xy=(v,i)=>({x:pad+(points.length===1?(w-pad*2)/2:i*(w-pad*2)/(points.length-1)),y:h-pad-(v/max)*(h-pad*2)});
 const path=key=>points.map((v,i)=>{const p=xy(v[key],i);return (i?"L":"M")+" "+p.x+" "+p.y;}).join(" ");
 return <div className="chart-wrap"><svg viewBox="0 0 320 150" role="img" aria-label={exercise+" progress graph"}>
 {[0,.5,1].map(v=><line key={v} x1={pad} x2={w-pad} y1={h-pad-v*(h-pad*2)} y2={h-pad-v*(h-pad*2)} stroke="#29445b" strokeDasharray="3 4"/>)}
 <path d={path("own")} fill="none" stroke="#70d4ff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
 {friendLogs.length>0&&<path d={path("friend")} fill="none" stroke="#b39aff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>}
 {points.map((v,i)=>{const p=xy(v.own,i);return <circle key={v.date} cx={p.x} cy={p.y} r="3.5" fill="#70d4ff"/>;})}
 <text x={pad} y={h-3} fill="#93a7b9" fontSize="9">{points[0].date.slice(5)}</text><text x={w-pad} y={h-3} fill="#93a7b9" fontSize="9" textAnchor="end">{points[points.length-1].date.slice(5)}</text>
 </svg><div className="chart-legend"><span><i/> You</span>{friendLogs.length>0&&<span className="friend-legend"><i/> {friendName||"Friend"}</span>}</div>
 <div className="chart-latest"><span>Latest: <b>{points[points.length-1].own} {ownLogs[0]?.unit||"reps"}</b></span>{friendLogs.length>0&&<span>{friendName}: <b>{points[points.length-1].friend}</b></span>}</div></div>;
}
function App() {
  const [tab,setTab]=useState("Today"),day=getChallengeDay(),daysInYear=getDaysInYear();
  const [logs,setLogs]=useState(readSavedLogs),[modal,setModal]=useState(false),[cameraOpen,setCameraOpen]=useState(false);
  const [exercise,setExercise]=useState("Push-ups"),[amount,setAmount]=useState("12"),[mode,setMode]=useState("Practice");
  const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[friends,setFriends]=useState([]);
  const [runOpen,setRunOpen]=useState(false),[inviteLink,setInviteLink]=useState(""),[inviteBusy,setInviteBusy]=useState(false),[pendingInviteUrl,setPendingInviteUrl]=useState(()=>localStorage.getItem("rep365.pendingInvite")||"");
  const [incoming,setIncoming]=useState([]),[outgoing,setOutgoing]=useState([]),[friendSearch,setFriendSearch]=useState("");
  const [searchResults,setSearchResults]=useState([]),[friendActivity,setFriendActivity]=useState([]);
  const [editingLog,setEditingLog]=useState(null),[editDate,setEditDate]=useState(localDate());
  const [graphExercise,setGraphExercise]=useState("Push-ups"),[compareFriendId,setCompareFriendId]=useState("");
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[syncStatus,setSyncStatus]=useState("Checking…");
  const user=session?.user||null;
  const selected=exercises.find(e=>e.name===exercise)||exercises[0];
  const todayLogs=logs.filter(item=>item.date===localDate()&&(!item.userId||!user||item.userId===user.id));
  const total=todayLogs.reduce((n,item)=>n+Number(item.amount),0);
  const streak=calculateStreak(logs);

  useEffect(()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(logs));}catch(err){console.error(err);}},[logs]);
  useEffect(()=>{
    if(!supabase){setSyncStatus("Cloud not configured");return;}
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);

  async function loadCloudData(currentUser) {
    if(!supabase||!currentUser)return;
    setBusy(true);
    try {
      const [p,f]=await Promise.all([
        supabase.from("profiles").select("id,username,display_name").eq("id",currentUser.id).maybeSingle(),
        supabase.from("friendships").select("*").or("requester_id.eq."+currentUser.id+",addressee_id.eq."+currentUser.id)
      ]);
      if(p.error)throw p.error;if(f.error)throw f.error;
      let ownProfile=p.data;
      const metadata=currentUser.user_metadata||{};
      const metadataUsername=String(metadata.username||"").toLowerCase().replace(/[^a-z0-9_]/g,"");
      if(metadataUsername.length>=3&&(!ownProfile||!ownProfile.username)){
        const created=await supabase.from("profiles").upsert({id:currentUser.id,username:metadataUsername,display_name:ownProfile?.display_name||metadata.display_name||metadataUsername},{onConflict:"id"}).select("id,username,display_name").maybeSingle();
        if(created.error)throw created.error;ownProfile=created.data;
      }
      setProfile(ownProfile);
      const rows=f.data||[],accepted=rows.filter(x=>x.status==="accepted");
      setIncoming(rows.filter(x=>x.status==="pending"&&x.addressee_id===currentUser.id));
      setOutgoing(rows.filter(x=>x.status==="pending"&&x.requester_id===currentUser.id));
      const ids=accepted.map(x=>x.requester_id===currentUser.id?x.addressee_id:x.requester_id);
      let people=[];
      if(ids.length){const q=await supabase.from("profiles").select("id,username,display_name").in("id",ids);if(q.error)throw q.error;people=q.data||[];}
      setFriends(people);
      const q=await supabase.from("activity_logs").select("*").order("created_at",{ascending:false}).limit(500);
      if(q.error)throw q.error;
      const cloud=(q.data||[]).map(r=>({id:r.id,userId:r.user_id,exercise:r.exercise,amount:r.amount,unit:r.unit,mode:r.mode==="official"?"Official":"Practice",verified:r.verified,date:r.activity_date,createdAt:r.created_at,time:new Date(r.created_at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}));
      const local=readSavedLogs().filter(x=>!x.userId||x.userId===currentUser.id);
      const missing=local.filter(x=>!cloud.some(y=>y.id===x.id));
      if(missing.length){
        const payload=missing.map(x=>({id:x.id,user_id:currentUser.id,exercise:x.exercise,amount:Number(x.amount),unit:x.unit||"reps",mode:(x.mode||"Practice").toLowerCase()==="official"?"official":"practice",verified:Boolean(x.verified),activity_date:x.date||localDate(),created_at:x.createdAt||new Date().toISOString()}));
        const up=await supabase.from("activity_logs").upsert(payload,{onConflict:"id"});if(up.error)throw up.error;
      }
      setLogs([...cloud.filter(x=>x.userId===currentUser.id),...missing.map(x=>({...x,userId:currentUser.id}))].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)));
      setFriendActivity(cloud.filter(x=>x.userId!==currentUser.id));
      setSyncStatus("Synced");setNotice("");
    } catch(err){setSyncStatus("Sync issue");setNotice(err.message||"Could not sync data.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    if(user)loadCloudData(user);
    else {setProfile(null);setFriends([]);setIncoming([]);setOutgoing([]);setFriendActivity([]);setSyncStatus(supabase?"Sign in to sync":"Cloud not configured");}
  },[user?.id]);

  useEffect(()=>{
    let listener;
    const remember=url=>{if(url){localStorage.setItem("rep365.pendingInvite",url);setPendingInviteUrl(url);}};
    CapacitorApp.getLaunchUrl().then(result=>{if(result?.url)remember(result.url);}).catch(()=>{});
    CapacitorApp.addListener("appUrlOpen",event=>remember(event.url)).then(l=>{listener=l;});
    return ()=>{listener?.remove();};
  },[]);
  useEffect(()=>{
    if(!user||!supabase||!pendingInviteUrl)return;
    let cancelled=false;
    const accept=async()=>{
      try{
        const parsed=new URL(pendingInviteUrl);const token=parsed.searchParams.get("token")||parsed.pathname.split("/").filter(Boolean).pop();
        if(!token)throw new Error("The invitation link is missing its token.");
        const {error}=await supabase.rpc("accept_owner_invite",{invite_token:token});
        if(error)throw error;
        localStorage.removeItem("rep365.pendingInvite");if(!cancelled)setPendingInviteUrl("");
        setNotice("Invitation accepted — you're now connected!");
        await loadCloudData(user);
      }catch(err){
        localStorage.removeItem("rep365.pendingInvite");if(!cancelled)setPendingInviteUrl("");
        setNotice("Invitation could not be accepted: "+(err.message||"Please ask the inviter for a new link."));
      }
    };
    accept();
    return ()=>{cancelled=true;};
  },[user?.id,pendingInviteUrl]);

  useEffect(()=>{if(tab==="Friends"&&user)loadCloudData(user);},[tab,user?.id]);

  async function addLog(name,value,verified=false,customUnit=null) {
    if(!Number.isFinite(value)||value<=0)return;
    const item={id:makeId(),exercise:name,amount:value,unit:customUnit||(exercises.find(e=>e.name===name)||exercises[0]).unit,mode:verified?"Verified":mode,verified,date:localDate(),createdAt:new Date().toISOString(),time:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),...(user?{userId:user.id}:{})};
    setLogs(old=>[item,...old]);
    if(user&&supabase){
      const q=await supabase.from("activity_logs").insert({id:item.id,user_id:user.id,exercise:item.exercise,amount:item.amount,unit:item.unit,mode:verified?"practice":mode.toLowerCase(),verified:item.verified,activity_date:item.date,created_at:item.createdAt});
      if(q.error){setNotice("Saved on this device, but cloud upload failed: "+q.error.message);setSyncStatus("Not synced");}else setSyncStatus("Synced");
    }
  }
  async function updateLog(e){
    e.preventDefault();if(!editingLog)return;const value=Number(amount);
    if(!Number.isFinite(value)||value<=0||!editDate)return;
    const updated={...editingLog,amount:value,date:editDate};setLogs(old=>old.map(x=>x.id===updated.id?updated:x));setEditingLog(null);setModal(false);
    if(user&&supabase){const q=await supabase.from("activity_logs").update({amount:value,activity_date:editDate}).eq("id",updated.id).eq("user_id",user.id);if(q.error){setNotice("Activity changed on this device, but cloud update failed: "+q.error.message);setSyncStatus("Not synced");}else setSyncStatus("Synced");}
  }
  async function deleteLog(item){
    if(!window.confirm("Delete "+item.exercise+" logged on "+item.date+"?"))return;
    setLogs(old=>old.filter(x=>x.id!==item.id));
    if(user&&supabase){const q=await supabase.from("activity_logs").delete().eq("id",item.id).eq("user_id",user.id);if(q.error){setNotice("Could not delete this cloud activity: "+q.error.message);await loadCloudData(user);}}
  }
  function startEdit(item){
    setEditingLog(item);setExercise(exercises.some(x=>x.name===item.exercise)?item.exercise:"Push-ups");
    setAmount(String(item.amount));setMode(item.mode==="Official"?"Official":"Practice");setEditDate(item.date||localDate());setModal(true);
  }
  async function searchFriends(e) {
    e.preventDefault();setNotice("");setBusy(true);
    try{
      const term=friendSearch.trim().replace(/[%_]/g,"");
      if(!term)throw new Error("Enter your friend's username.");
      const q=await supabase.from("profiles").select("id,username,display_name").ilike("username",term+"%").neq("id",user.id).limit(10);
      if(q.error)throw q.error;setSearchResults(q.data||[]);
      if(!q.data?.length)setNotice("No matching username found. Check the spelling.");
    }catch(err){setNotice(err.message);}finally{setBusy(false);}
  }
  async function sendRequest(person) {
    setBusy(true);setNotice("");
    try{
      const q=await supabase.from("friendships").select("id,status").or("and(requester_id.eq."+user.id+",addressee_id.eq."+person.id+"),and(requester_id.eq."+person.id+",addressee_id.eq."+user.id+")");
      if(q.error)throw q.error;
      if(q.data?.length){setNotice("A request or friendship already exists.");return;}
      const r=await supabase.from("friendships").insert({requester_id:user.id,addressee_id:person.id,status:"pending"});
      if(r.error)throw r.error;
      setNotice("Friend request sent to @"+person.username);setSearchResults([]);await loadCloudData(user);
    }catch(err){setNotice(err.message);}finally{setBusy(false);}
  }
  async function respond(row,status) {
    setBusy(true);setNotice("");
    try{const q=await supabase.from("friendships").update({status}).eq("id",row.id);if(q.error)throw q.error;await loadCloudData(user);}
    catch(err){setNotice(err.message);}finally{setBusy(false);}
  }
  async function signOut(){await supabase.auth.signOut();setTab("Today");}
  async function createInvite(){
    setInviteBusy(true);setNotice("");
    try{
      const {data,error}=await supabase.rpc("create_owner_invite");
      if(error)throw error;
      const token=typeof data==="string"?data:data?.token||data?.invite_token;
      if(!token)throw new Error("The invitation function returned no token. Run the REP365 invite SQL setup first.");
      const link="https://syed-ali-06.github.io/REP365/invite.html?token="+encodeURIComponent(token);
      setInviteLink(link);
      try{await navigator.clipboard.writeText(link);setNotice("Private invitation link copied. Share it with your friend.");}
      catch{setNotice("Invitation created. Copy the link below to share it.");}
    }catch(err){setNotice(err.message||"Could not create invitation.");}
    finally{setInviteBusy(false);}
  }
  function saveLog(e){if(editingLog){updateLog(e);return;}e.preventDefault();const value=Number(amount);if(!Number.isFinite(value)||value<=0)return;addLog(exercise,value,false);setModal(false);}
  function saveRun(km,minutes,kind){
    const pace=Math.floor(minutes/km)+":"+String(Math.round((minutes/km%1)*60)).padStart(2,"0");
    addLog(kind+" Run · "+minutes+" min · "+pace+"/km",km,false,"km");
    setRunOpen(false);setNotice(kind+" run saved — "+km.toFixed(2)+" km.");
  }

  if(!supabase)return <div className="auth-wrap"><div className="auth-card"><h2>Cloud setup required</h2><p>Supabase connection details were not included in this build. Please rebuild the APK from the latest GitHub Actions run.</p></div></div>;
  if(!user)return <AuthPanel/>;

  const friendIds=friends.map(x=>x.id),visibleFriendActivity=friendActivity.filter(x=>friendIds.includes(x.userId));
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">R</span>REP<span>365</span></a><div className="account-chip"><span>@{profile?.username||user.user_metadata?.username||user.email?.split("@")[0]||"member"}</span><button onClick={signOut}>Sign out</button></div></header>
    {tab==="Today"&&<main>
      <section className="welcome"><div><p className="eyebrow">YOUR DAILY EDGE</p><h1>Make today<br/><em>count.</em></h1><p className="muted">Small wins. Every day. Together.</p></div><div className="streak"><Flame size={18}/><b>{streak}</b><small>DAY STREAK</small></div></section>
      <section className="challenge-card"><div className="card-head"><div><span className="eyebrow">THE 365 CHALLENGE</span><h2>Day {day}<span> / {daysInYear}</span></h2></div><span className="live-pill"><i/> IN PROGRESS</span></div><div className="progress-track"><span style={{width:(day/daysInYear*100)+"%"}}/></div><div className="challenge-foot"><span><b>{day}</b> push-ups target</span><span>{Math.round(day/daysInYear*100)}% complete</span></div><div className="challenge-actions"><button className="primary" onClick={()=>{setExercise("Push-ups");setModal(true)}}><Camera size={17}/> Start challenge <ArrowUpRight size={16}/></button></div><p className="hint">Challenge day follows the calendar year. Cloud status: {syncStatus}.</p></section>
      <section className="section-head"><div><p className="eyebrow">KEEP MOVING</p><h2>Quick log</h2></div><button className="text-button" onClick={()=>setModal(true)}>All exercises <ChevronRight size={15}/></button></section>
      <div className="exercise-grid">{exercises.slice(0,4).map(item=>{const Icon=item.icon;return <button className="exercise-tile" key={item.name} onClick={()=>{setExercise(item.name);setAmount("10");setModal(true)}}><span className="exercise-icon"><Icon size={19}/></span><b>{item.name}</b><small>{item.group}</small></button>})}</div>
      <section className="section-head activity-title"><div><p className="eyebrow">YOUR PROGRESS</p><h2>Today so far</h2></div><span className="total">{total} <small>total units</small></span></section>
      <div className="activity-list">{todayLogs.slice(0,8).map(item=><div className="activity-row" key={item.id}><span className="tick"><Check size={16}/></span><div><b>{item.exercise}{item.verified?" · AI checked":""}</b><small>{item.time} · {item.mode||"Practice"}</small></div><strong>{item.amount} <small>{item.unit}</small></strong></div>)}{todayLogs.length===0&&<p className="hint">No activities logged today. Start with a quick session.</p>}</div>
      <section className="friend-card"><div className="friend-avatars"><span>YOU</span><span>{friends[0]?.username?.slice(0,2).toUpperCase()||"FR"}</span></div><div><b>{friends.length?friends.length+" friend(s) connected.":"Better together."}</b><p>Find friends and compare training progress.</p></div><button onClick={()=>setTab("Friends")}><Users size={17}/></button></section>
      {notice&&<p className="notice-line">{notice}</p>}
    </main>}
    <nav className="bottom-nav">{[{name:"Today",icon:Home},{name:"Activity",icon:Activity},{name:"Friends",icon:Users},{name:"Stats",icon:Trophy}].map(item=>{const Icon=item.icon;return <button className={tab===item.name?"active":""} key={item.name} onClick={()=>setTab(item.name)}><Icon size={19}/><span>{item.name}</span></button>})}</nav>
    {tab==="Friends"&&<div className="tab-note friends-panel"><p className="eyebrow">YOUR TRAINING CIRCLE</p><h2>Friends</h2>
      {user.id==="0871694f-a6b6-4760-a3ab-c4335d315965"&&<section className="invite-card"><h3>Invite your training partner</h3><p>Only the REP365 owner account can generate private invitations. Your friend must install the app before opening the invite link.</p><button className="primary full" onClick={createInvite} disabled={inviteBusy}><Users size={16}/>{inviteBusy?"Creating invite…":"Create private invite link"}</button>{inviteLink&&<div className="invite-link"><code>{inviteLink}</code><button onClick={()=>navigator.clipboard?.writeText(inviteLink)} aria-label="Copy invitation link"><Copy size={16}/></button></div>}<a className="download-link" href="https://github.com/Syed-Ali-06/REP365/releases/download/latest/app-debug.apk" target="_blank" rel="noreferrer">Download REP365 APK</a><p className="hint">Share this one invitation link. It opens a page where your friend can download REP365, install it, then open the invite to connect automatically after signing in.</p></section>}
      <button className="auth-toggle" onClick={()=>loadCloudData(user)}>Refresh friends and activity</button>
      {user.id==="0871694f-a6b6-4760-a3ab-c4335d315965"&&<>
        <form className="friend-search" onSubmit={searchFriends}><input value={friendSearch} onChange={e=>setFriendSearch(e.target.value)} placeholder="Search username"/><button className="primary" disabled={busy}>Find</button></form>
        {searchResults.map(person=><div className="friend-entry" key={person.id}><div><b>{"@"+(person.username||person.display_name||"member")}</b><small>@{person.username}</small></div><button onClick={()=>sendRequest(person)} disabled={busy}>Add friend</button></div>)}
        {outgoing.length>0&&<><h3>Sent requests</h3>{outgoing.map(row=><div className="friend-entry" key={row.id}><div><b>Pending request</b><small>Awaiting response</small></div></div>)}</>}
      </>}}
      {incoming.length>0&&<><h3>Friend requests</h3>{incoming.map(row=><div className="friend-entry" key={row.id}><div><b>Incoming friend request</b><small>Accept to connect with your training partner.</small></div><span><button onClick={()=>respond(row,"accepted")} disabled={busy}>Accept</button><button className="reject" onClick={()=>respond(row,"blocked")} disabled={busy}>Decline</button></span></div>)}</>}
      <h3>Connected friends ({friends.length})</h3>{friends.map(person=><div className="friend-entry" key={person.id}><div><b>{"@"+(person.username||person.display_name||"member")}</b><small>@{person.username}</small></div><span className="connected-label">Connected</span></div>)}
      {friends.length===0&&incoming.length===0&&<p className="hint">{user.id==="0871694f-a6b6-4760-a3ab-c4335d315965"?"Search for your friend's username or share your private invite link.":"Your friend connection will appear here after you accept an invitation."}</p>}
      <h3>Friends' recent activity</h3>{visibleFriendActivity.slice(0,12).map(item=><div className="friend-entry" key={item.id}><div><b>{"@"+(friends.find(f=>f.id===item.userId)?.username||friends.find(f=>f.id===item.userId)?.display_name||"friend")} · {item.exercise}</b><small>{item.date} · {item.time}</small></div><strong>{item.amount} {item.unit}</strong></div>)}
      {notice&&<p className="notice-line">{notice}</p>}
    </div>}
    {tab==="Activity"&&<div className="tab-note page-panel"><p className="eyebrow">YOUR HISTORY</p><h2>Activity</h2><div className="stats-grid"><div><strong>{logs.length}</strong><small>SESSIONS</small></div><div><strong>{logs.filter(x=>x.unit==="reps").reduce((n,x)=>n+Number(x.amount),0)}</strong><small>TOTAL REPS</small></div><div><strong>{logs.filter(x=>x.unit==="km").reduce((n,x)=>n+Number(x.amount),0).toFixed(1)}</strong><small>KM LOGGED</small></div><div><strong>{streak}</strong><small>DAY STREAK</small></div></div><button className="primary full" onClick={()=>setRunOpen(true)}><Route size={17}/> Track a run or jog</button><h3>All logged sessions</h3><p className="hint">Your history stays here across previous days. Tap an entry to edit it; use the delete control to remove it.</p>{logs.map(item=><div className="activity-row editable-row" key={item.id}><span className="tick"><Check size={16}/></span><div onClick={()=>startEdit(item)} role="button" tabIndex="0"><b>{item.exercise}</b><small>{item.date} · {item.time||""} · {item.mode||"Practice"}</small></div><strong>{item.amount} <small>{item.unit}</small></strong><button className="row-delete" onClick={()=>deleteLog(item)} aria-label="Delete activity"><X size={15}/></button></div>)}</div>}
    {tab==="Stats"&&<div className="tab-note page-panel"><p className="eyebrow">YOUR PERFORMANCE</p><h2>Progress</h2><div className="stats-grid"><div><strong>{streak}</strong><small>DAY STREAK</small></div><div><strong>{friends.length}</strong><small>TRAINING FRIENDS</small></div></div><h3>Exercise improvement</h3><label className="field-label">Choose exercise<select className="graph-select" value={graphExercise} onChange={e=>setGraphExercise(e.target.value)}>{exercises.map(x=><option key={x.name} value={x.name}>{x.name}</option>)}</select></label><ProgressChart ownLogs={logs.filter(x=>x.exercise===graphExercise)} exercise={graphExercise}/><h3>Friend comparison</h3>{friends.length>0?<><label className="field-label">Compare with<select className="graph-select" value={compareFriendId||friends[0].id} onChange={e=>setCompareFriendId(e.target.value)}>{friends.map(x=><option key={x.id} value={x.id}>@{x.username||x.display_name||"friend"}</option>)}</select></label><ProgressChart ownLogs={logs.filter(x=>x.exercise===graphExercise)} friendLogs={friendActivity.filter(x=>x.userId===(compareFriendId||friends[0].id)&&x.exercise===graphExercise)} exercise={graphExercise} friendName={friends.find(x=>x.id===(compareFriendId||friends[0].id))?.username||"Friend"}/><div className="comparison-table"><div className="comparison-head"><span>Date</span><b>You</b><b>Friend</b></div>{[...new Set([...logs.filter(x=>x.exercise===graphExercise).map(x=>x.date),...friendActivity.filter(x=>x.exercise===graphExercise&&x.userId===(compareFriendId||friends[0].id)).map(x=>x.date)])].sort().reverse().slice(0,10).map(date=>{const mine=logs.filter(x=>x.exercise===graphExercise&&x.date===date).reduce((n,x)=>n+Number(x.amount),0);const theirs=friendActivity.filter(x=>x.exercise===graphExercise&&x.date===date&&x.userId===(compareFriendId||friends[0].id)).reduce((n,x)=>n+Number(x.amount),0);return <div className="comparison-row" key={date}><span>{date}</span><b>{mine}</b><b>{theirs}</b></div>;})}</div><h3>Friend's recent sessions</h3>{friendActivity.filter(x=>x.userId===(compareFriendId||friends[0].id)).slice(0,8).map(x=><div className="friend-entry" key={x.id}><div><b>{x.exercise}</b><small>{x.date} · {x.time}</small></div><strong>{x.amount} {x.unit}</strong></div>)}</>:<p className="hint">Connect with a friend to unlock side-by-side training comparisons.</p>}</div>}
    {modal&&<div className="modal-backdrop" onClick={()=>{setModal(false);setEditingLog(null)}}><form className="log-modal" onSubmit={saveLog} onClick={e=>e.stopPropagation()}><div className="modal-top"><div><p className="eyebrow">{editingLog?"UPDATE YOUR SESSION":"RECORD A SESSION"}</p><h2>{editingLog?"Edit activity":"Log activity"}</h2></div><button type="button" className="icon-button" onClick={()=>{setModal(false);setEditingLog(null)}}><X/></button></div><label>Exercise<select value={exercise} onChange={e=>setExercise(e.target.value)} disabled={Boolean(editingLog)}>{exercises.map(x=><option key={x.name}>{x.name}</option>)}</select></label><label>Amount ({selected.unit})<input type="number" min="0.01" step="any" value={amount} onChange={e=>setAmount(e.target.value)} required/></label>{editingLog&&<label>Activity date<input type="date" value={editDate} onChange={e=>setEditDate(e.target.value)} required/></label>}{!editingLog&&<><div className="mode-switch"><button type="button" className={mode==="Practice"?"chosen":""} onClick={()=>setMode("Practice")}>Practice</button><button type="button" className={mode==="Official"?"chosen":""} onClick={()=>setMode("Official")}>Official</button></div><p className="hint">Activities sync to your account when online. Camera verification is experimental.</p>{exercise==="Push-ups"&&<button type="button" className="secondary-action" onClick={()=>{setModal(false);setCameraOpen(true)}}><Video size={17}/> Verify push-ups with camera</button>}</>}<button className="primary full" type="submit"><Check size={17}/>{editingLog?"Save changes":"Save activity"}</button></form></div>}
    {cameraOpen&&<PushUpCamera onClose={()=>setCameraOpen(false)} onSave={count=>{if(count>0)addLog("Push-ups",count,true)}}/>}
    {runOpen&&<RunTracker onClose={()=>setRunOpen(false)} onSave={saveRun}/>} 
    {busy&&<div className="sync-indicator">Syncing…</div>}
  </div>;
}
createRoot(document.getElementById("root")).render(<App />);
