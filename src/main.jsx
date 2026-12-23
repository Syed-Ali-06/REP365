import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, ArrowUpRight, Camera, Check, ChevronRight, Dumbbell, Flame, Footprints, HeartPulse, Home, Plus, Trophy, Users, X } from "lucide-react";
import "./style.css";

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

function App() {
  const [tab, setTab] = useState("Today");
  const [day, setDay] = useState(12);
  const [logs, setLogs] = useState([{ exercise: "Push-ups", amount: 12, unit: "reps", time: "Today" }, { exercise: "Squats", amount: 20, unit: "reps", time: "Today" }]);
  const [modal, setModal] = useState(false);
  const [exercise, setExercise] = useState("Push-ups");
  const [amount, setAmount] = useState("12");
  const [mode, setMode] = useState("Practice");
  const total = useMemo(() => logs.reduce((n, item) => n + Number(item.amount), 0), [logs]);
  const selected = exercises.find(e => e.name === exercise) || exercises[0];
  function saveLog(e) {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return;
    setLogs(items => [{ exercise, amount: value, unit: selected.unit, time: "Just now" }, ...items]);
    setModal(false);
  }
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">R</span>REP<span>365</span></a><div className="avatar">SA</div></header>
    <main>
      <section className="welcome"><div><p className="eyebrow">YOUR DAILY EDGE</p><h1>Make today<br/> <em>count.</em></h1><p className="muted">Small wins. Every day. Together.</p></div><div className="streak"><Flame size={18}/><b>7</b><small>DAY STREAK</small></div></section>
      <section className="challenge-card"><div className="card-head"><div><span className="eyebrow">THE 365 CHALLENGE</span><h2>Day {day}<span> / 365</span></h2></div><span className="live-pill"><i/> IN PROGRESS</span></div><div className="progress-track"><span style={{width:(day/365*100)+"%"}}/></div><div className="challenge-foot"><span><b>{day}</b> push-ups target</span><span>{Math.round(day/365*100)}% complete</span></div><div className="challenge-actions"><button className="primary" onClick={()=>{setExercise("Push-ups");setAmount(String(day));setModal(true)}}><Camera size={17}/> Start challenge <ArrowUpRight size={16}/></button><button className="icon-button" aria-label="Next day" onClick={()=>setDay(d=>Math.min(365,d+1))}><ChevronRight/></button></div><p className="hint">Demo progress control — challenge dates will be linked to your shared start date.</p></section>
      <section className="section-head"><div><p className="eyebrow">KEEP MOVING</p><h2>Quick log</h2></div><button className="text-button" onClick={()=>setModal(true)}>All exercises <ChevronRight size={15}/></button></section>
      <div className="exercise-grid">{exercises.slice(0,4).map(item=>{const Icon=item.icon;return <button className="exercise-tile" key={item.name} onClick={()=>{setExercise(item.name);setAmount("10");setModal(true)}}><span className="exercise-icon"><Icon size={19}/></span><b>{item.name}</b><small>{item.group}</small></button>})}</div>
      <section className="section-head activity-title"><div><p className="eyebrow">YOUR PROGRESS</p><h2>Today so far</h2></div><span className="total">{total} <small>total units</small></span></section>
      <div className="activity-list">{logs.slice(0,5).map((item,i)=><div className="activity-row" key={i}><span className="tick"><Check size={16}/></span><div><b>{item.exercise}</b><small>{item.time}</small></div><strong>{item.amount} <small>{item.unit}</small></strong></div>)}</div>
      <section className="friend-card"><div className="friend-avatars"><span>SA</span><span>FR</span></div><div><b>Better together.</b><p>Challenge a friend and keep each other moving.</p></div><button onClick={()=>setTab("Friends")}><Users size={17}/></button></section>
    </main>
    <nav className="bottom-nav">{[{name:"Today",icon:Home},{name:"Activity",icon:Activity},{name:"Friends",icon:Users},{name:"Stats",icon:Trophy}].map(item=>{const Icon=item.icon;return <button className={tab===item.name?"active":""} key={item.name} onClick={()=>setTab(item.name)}><Icon size={19}/><span>{item.name}</span></button>})}</nav>
    {tab!=="Today" && <div className="tab-note"><button className="close-note" onClick={()=>setTab("Today")}><X size={16}/></button><p className="eyebrow">{tab.toUpperCase()}</p><h2>{tab==="Friends"?"Your training circle":tab==="Stats"?"Your progress":"Recent activity"}</h2><p>This section is part of the interface prototype. Shared accounts, live leaderboards and synced stats still need backend integration.</p></div>}
    {modal && <div className="modal-backdrop" onClick={()=>setModal(false)}><form className="log-modal" onSubmit={saveLog} onClick={e=>e.stopPropagation()}><div className="modal-top"><div><p className="eyebrow">RECORD A SESSION</p><h2>Log activity</h2></div><button type="button" className="icon-button" onClick={()=>setModal(false)}><X/></button></div><label>Exercise<select value={exercise} onChange={e=>setExercise(e.target.value)}>{exercises.map(x=><option key={x.name}>{x.name}</option>)}</select></label><label>Amount ({selected.unit})<input type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} required/></label><div className="mode-switch"><button type="button" className={mode==="Practice"?"chosen":""} onClick={()=>setMode("Practice")}>Practice</button><button type="button" className={mode==="Official"?"chosen":""} onClick={()=>setMode("Official")}>Official</button></div><p className="hint">Camera-based verification is not connected in this build. Logs entered here are demo data and are not verified.</p><button className="primary full" type="submit"><Plus size={17}/> Save activity</button></form></div>}
  </div>;
}
createRoot(document.getElementById("root")).render(<App />);
