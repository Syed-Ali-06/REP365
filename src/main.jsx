import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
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
              const left = [points[11], points[13], points[15]];
              const right = [points[12], points[14], points[16]];
              const visible = p => p && (p.visibility ?? 1) > 0.32;
              const side = left.every(visible) ? left : right.every(visible) ? right : null;
              if (side) {
                const [shoulder, elbow, wrist] = side;
                const a = Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x);
                const b = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
                let angle = Math.abs((a - b) * 180 / Math.PI);
                if (angle > 180) angle = 360 - angle;
                const now = performance.now();
                if (!startedRef.current) {
                  setPhase("Ready — tap Start set when positioned");
                } else if (angle > 140) {
                  downSinceRef.current = 0;
                  if (!upSinceRef.current) upSinceRef.current = now;
                  if (!stableSinceRef.current) stableSinceRef.current = now;
                  if (now - stableSinceRef.current > 450 && phaseRef.current === "waiting") {
                    phaseRef.current = "up";
                    setPhase("Starting position detected — begin your first rep");
                  } else if (phaseRef.current === "down" && now - upSinceRef.current > 180 && now - lastRepAtRef.current > 600) {
                    phaseRef.current = "up";
                    lastRepAtRef.current = now;
                    repsRef.current += 1;
                    setReps(repsRef.current);
                    setPhase("Rep counted — lower with control");
                  }
                } else if (angle < 110) {
                  stableSinceRef.current = 0;
                  upSinceRef.current = 0;
                  if (!downSinceRef.current) downSinceRef.current = now;
                  if (phaseRef.current === "up" && now - downSinceRef.current > 180) {
                    phaseRef.current = "down";
                    setPhase("Bottom position — push back up");
                  }
                } else {
                  stableSinceRef.current = 0;
                  downSinceRef.current = 0;
                  upSinceRef.current = 0;
                  setPhase(phaseRef.current === "down" ? "Complete the push-up to the top" : "Move into your starting position");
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
      <p className="hint">For best results, place your phone side-on with your full upper body visible. This is an early pose-estimation feature, so check the count yourself.</p>
      <div className="camera-actions">{!started ? <button className="primary full" onClick={beginSet}><Check size={17}/> Start set</button> : <button className="secondary-action" onClick={beginSet}><RotateCcw size={16}/> Reset count</button>}<button className="primary full" onClick={finish}><Check size={17}/> Save {reps} reps</button></div>
    </section>
  </div>;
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

function App() {
  const [tab,setTab]=useState("Today"),day=getChallengeDay(),daysInYear=getDaysInYear();
  const [logs,setLogs]=useState(readSavedLogs),[modal,setModal]=useState(false),[cameraOpen,setCameraOpen]=useState(false);
  const [exercise,setExercise]=useState("Push-ups"),[amount,setAmount]=useState("12"),[mode,setMode]=useState("Practice");
  const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[friends,setFriends]=useState([]);
  const [incoming,setIncoming]=useState([]),[outgoing,setOutgoing]=useState([]),[friendSearch,setFriendSearch]=useState("");
  const [searchResults,setSearchResults]=useState([]),[friendActivity,setFriendActivity]=useState([]);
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
      setProfile(p.data);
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

  useEffect(()=>{if(tab==="Friends"&&user)loadCloudData(user);},[tab,user?.id]);

  async function addLog(name,value,verified=false) {
    if(!Number.isFinite(value)||value<=0)return;
    const item={id:makeId(),exercise:name,amount:value,unit:(exercises.find(e=>e.name===name)||exercises[0]).unit,mode:verified?"Verified":mode,verified,date:localDate(),createdAt:new Date().toISOString(),time:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),...(user?{userId:user.id}:{})};
    setLogs(old=>[item,...old]);
    if(user&&supabase){
      const q=await supabase.from("activity_logs").insert({id:item.id,user_id:user.id,exercise:item.exercise,amount:item.amount,unit:item.unit,mode:verified?"practice":mode.toLowerCase(),verified:item.verified,activity_date:item.date,created_at:item.createdAt});
      if(q.error){setNotice("Saved on this device, but cloud upload failed: "+q.error.message);setSyncStatus("Not synced");}else setSyncStatus("Synced");
    }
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
  function saveLog(e){e.preventDefault();const value=Number(amount);if(!Number.isFinite(value)||value<=0)return;addLog(exercise,value,false);setModal(false);}

  if(!supabase)return <div className="auth-wrap"><div className="auth-card"><h2>Cloud setup required</h2><p>Supabase connection details were not included in this build. Please rebuild the APK from the latest GitHub Actions run.</p></div></div>;
  if(!user)return <AuthPanel/>;

  const friendIds=friends.map(x=>x.id),visibleFriendActivity=friendActivity.filter(x=>friendIds.includes(x.userId));
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">R</span>REP<span>365</span></a><div className="account-chip"><span>{profile?.display_name||user.email}</span><button onClick={signOut}>Sign out</button></div></header>
    <main>
      <section className="welcome"><div><p className="eyebrow">YOUR DAILY EDGE</p><h1>Make today<br/><em>count.</em></h1><p className="muted">Small wins. Every day. Together.</p></div><div className="streak"><Flame size={18}/><b>{streak}</b><small>DAY STREAK</small></div></section>
      <section className="challenge-card"><div className="card-head"><div><span className="eyebrow">THE 365 CHALLENGE</span><h2>Day {day}<span> / {daysInYear}</span></h2></div><span className="live-pill"><i/> IN PROGRESS</span></div><div className="progress-track"><span style={{width:(day/daysInYear*100)+"%"}}/></div><div className="challenge-foot"><span><b>{day}</b> push-ups target</span><span>{Math.round(day/daysInYear*100)}% complete</span></div><div className="challenge-actions"><button className="primary" onClick={()=>{setExercise("Push-ups");setModal(true)}}><Camera size={17}/> Start challenge <ArrowUpRight size={16}/></button></div><p className="hint">Challenge day follows the calendar year. Cloud status: {syncStatus}.</p></section>
      <section className="section-head"><div><p className="eyebrow">KEEP MOVING</p><h2>Quick log</h2></div><button className="text-button" onClick={()=>setModal(true)}>All exercises <ChevronRight size={15}/></button></section>
      <div className="exercise-grid">{exercises.slice(0,4).map(item=>{const Icon=item.icon;return <button className="exercise-tile" key={item.name} onClick={()=>{setExercise(item.name);setAmount("10");setModal(true)}}><span className="exercise-icon"><Icon size={19}/></span><b>{item.name}</b><small>{item.group}</small></button>})}</div>
      <section className="section-head activity-title"><div><p className="eyebrow">YOUR PROGRESS</p><h2>Today so far</h2></div><span className="total">{total} <small>total units</small></span></section>
      <div className="activity-list">{todayLogs.slice(0,8).map(item=><div className="activity-row" key={item.id}><span className="tick"><Check size={16}/></span><div><b>{item.exercise}{item.verified?" · AI checked":""}</b><small>{item.time} · {item.mode||"Practice"}</small></div><strong>{item.amount} <small>{item.unit}</small></strong></div>)}{todayLogs.length===0&&<p className="hint">No activities logged today. Start with a quick session.</p>}</div>
      <section className="friend-card"><div className="friend-avatars"><span>YOU</span><span>{friends[0]?.username?.slice(0,2).toUpperCase()||"FR"}</span></div><div><b>{friends.length?friends.length+" friend(s) connected.":"Better together."}</b><p>Find friends and compare training progress.</p></div><button onClick={()=>setTab("Friends")}><Users size={17}/></button></section>
      {notice&&<p className="notice-line">{notice}</p>}
    </main>
    <nav className="bottom-nav">{[{name:"Today",icon:Home},{name:"Activity",icon:Activity},{name:"Friends",icon:Users},{name:"Stats",icon:Trophy}].map(item=>{const Icon=item.icon;return <button className={tab===item.name?"active":""} key={item.name} onClick={()=>setTab(item.name)}><Icon size={19}/><span>{item.name}</span></button>})}</nav>
    {tab==="Friends"&&<div className="tab-note friends-panel"><button className="close-note" onClick={()=>setTab("Today")}><X size={16}/></button><p className="eyebrow">YOUR TRAINING CIRCLE</p><h2>Friends</h2><button className="auth-toggle" onClick={()=>loadCloudData(user)}>Refresh friends and activity</button>
      <form className="friend-search" onSubmit={searchFriends}><input value={friendSearch} onChange={e=>setFriendSearch(e.target.value)} placeholder="Search username"/><button className="primary" disabled={busy}>Find</button></form>
      {searchResults.map(person=><div className="friend-entry" key={person.id}><div><b>{person.display_name||person.username}</b><small>@{person.username}</small></div><button onClick={()=>sendRequest(person)} disabled={busy}>Add friend</button></div>)}
      {incoming.length>0&&<><h3>Friend requests</h3>{incoming.map(row=><div className="friend-entry" key={row.id}><div><b>Incoming request</b><small>Respond to connect</small></div><span><button onClick={()=>respond(row,"accepted")} disabled={busy}>Accept</button><button className="reject" onClick={()=>respond(row,"rejected")} disabled={busy}>Decline</button></span></div>)}</>}
      {outgoing.length>0&&<><h3>Sent requests</h3>{outgoing.map(row=><div className="friend-entry" key={row.id}><div><b>Pending request</b><small>Awaiting response</small></div></div>)}</>}
      <h3>Connected friends ({friends.length})</h3>{friends.map(person=><div className="friend-entry" key={person.id}><div><b>{person.display_name||person.username}</b><small>@{person.username}</small></div><span className="connected-label">Connected</span></div>)}
      {friends.length===0&&incoming.length===0&&<p className="hint">Search for your friend's username to send an invitation.</p>}
      <h3>Friends' recent activity</h3>{visibleFriendActivity.slice(0,12).map(item=><div className="friend-entry" key={item.id}><div><b>{friends.find(f=>f.id===item.userId)?.display_name||"Friend"} · {item.exercise}</b><small>{item.date} · {item.time}</small></div><strong>{item.amount} {item.unit}</strong></div>)}
      {notice&&<p className="notice-line">{notice}</p>}
    </div>}
    {tab==="Activity"&&<div className="tab-note"><button className="close-note" onClick={()=>setTab("Today")}><X size={16}/></button><p className="eyebrow">YOUR HISTORY</p><h2>Recent activity</h2>{logs.slice(0,12).map(item=><p key={item.id}>{item.date} · {item.exercise}: {item.amount} {item.unit}</p>)}</div>}
    {tab==="Stats"&&<div className="tab-note"><button className="close-note" onClick={()=>setTab("Today")}><X size={16}/></button><p className="eyebrow">YOUR PROGRESS</p><h2>Stats</h2><p>{logs.length} logged sessions · {friends.length} friends</p><p>Challenge day {day} of {daysInYear}.</p></div>}
    {modal&&<div className="modal-backdrop" onClick={()=>setModal(false)}><form className="log-modal" onSubmit={saveLog} onClick={e=>e.stopPropagation()}><div className="modal-top"><div><p className="eyebrow">RECORD A SESSION</p><h2>Log activity</h2></div><button type="button" className="icon-button" onClick={()=>setModal(false)}><X/></button></div><label>Exercise<select value={exercise} onChange={e=>setExercise(e.target.value)}>{exercises.map(x=><option key={x.name}>{x.name}</option>)}</select></label><label>Amount ({selected.unit})<input type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} required/></label><div className="mode-switch"><button type="button" className={mode==="Practice"?"chosen":""} onClick={()=>setMode("Practice")}>Practice</button><button type="button" className={mode==="Official"?"chosen":""} onClick={()=>setMode("Official")}>Official</button></div><p className="hint">Activities sync to your account when online. Camera verification is experimental.</p>{exercise==="Push-ups"&&<button type="button" className="secondary-action" onClick={()=>{setModal(false);setCameraOpen(true)}}><Video size={17}/> Verify push-ups with camera</button>}<button className="primary full" type="submit"><Plus size={17}/> Save activity</button></form></div>}
    {cameraOpen&&<PushUpCamera onClose={()=>setCameraOpen(false)} onSave={count=>{if(count>0)addLog("Push-ups",count,true)}}/>}
    {busy&&<div className="sync-indicator">Syncing…</div>}
  </div>;
}
createRoot(document.getElementById("root")).render(<App />);
