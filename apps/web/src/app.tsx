import { ArrowRight, Compass, MonitorPlay, ShieldCheck, UsersRound } from "lucide-react";
import { Card } from "@metamate/ui";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";

import { LiveMeeting, type MeetingConnection } from "./meeting.js";

function Brand() {
  return <Link className="brand" to="/" aria-label="MetaMate home"><span className="brand-mark" aria-hidden="true"><span /></span><span>MetaMate</span></Link>;
}

function Layout({ children }: { children: React.ReactNode }) {
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner"><Brand /><nav aria-label="Main navigation"><NavLink to="/" end>Overview</NavLink><NavLink to="/studio">Product Studio</NavLink></nav><span className="preview-tag">Developer preview</span></div></header>
    <main>{children}</main>
    <footer className="footer"><span>MetaMate</span><span>Live software. Real people. Verified outcomes.</span></footer>
  </div>;
}

function Overview() {
  return <>
    <section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot" /> LIVE PRODUCT DEMOS</div><h1>Show the outcome.<br /><em>Skip the tour.</em></h1><p>MetaMate brings a prospect, an AI guide, your real product, and the right expert into one live conversation.</p><div className="hero-actions"><Link className="mm-button mm-button--primary" to="/studio">Open Product Studio <ArrowRight size={18} /></Link><span>Sandbox setup is required before a live demo.</span></div></div><div className="hero-visual" aria-label="Illustration of a live demo conversation"><div className="visual-glow" /><div className="mock-window"><div className="mock-top"><span /><span /><span /><div>your-product.example</div></div><div className="mock-body"><div className="mock-nav"><b>YOUR PRODUCT</b><i /><i /><i /></div><div className="mock-content"><div className="mock-kicker">LIVE WORKSPACE</div><div className="mock-title" /><div className="mock-line" /><div className="mock-cards"><span /><span /><span /></div></div></div></div><div className="conversation-chip"><div className="chip-avatar">M</div><div><strong>MetaMate</strong><small>What would you like to achieve?</small></div><span className="chip-wave">▂▅▃▆▂</span></div></div></section>
    <section className="principles" aria-label="How MetaMate works"><div className="section-head"><span>THE EXPERIENCE</span><h2>One call, from question to proof.</h2><p>Each step uses the product and people actually available to the session.</p></div><div className="principle-grid"><Card><span className="principle-icon"><Compass size={22} /></span><span className="principle-index">01 / DISCOVER</span><h3>Start with their goal</h3><p>Find an approved path through the authorized product, grounded in current page evidence.</p></Card><Card><span className="principle-icon"><MonitorPlay size={22} /></span><span className="principle-index">02 / DEMONSTRATE</span><h3>Show real software</h3><p>Share the designated product tab while safe actions are checked against fresh results.</p></Card><Card><span className="principle-icon"><UsersRound size={22} /></span><span className="principle-index">03 / CONNECT</span><h3>Bring the right person in</h3><p>Invite an available expert to the same room when a question needs human judgment.</p></Card></div></section>
    <section className="trust-strip"><ShieldCheck size={22} /><p>Built for authorized sandbox demos. Capture and expert handover require explicit consent and an operator.</p></section>
  </>;
}

function StudioPlaceholder() {
  return <section className="placeholder"><span className="eyebrow">PRODUCT STUDIO</span><h1>Prepare an authorized demo.</h1><p>Product registration, worker pairing, and readiness controls are being connected to the API.</p><Link className="text-link" to="/">Return to overview <ArrowRight size={17} /></Link></section>;
}

function NotFound() {
  return <section className="placeholder"><h1>Page not found.</h1><Link className="text-link" to="/">Return to overview <ArrowRight size={17} /></Link></section>;
}

function MeetingRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const state: unknown = location.state;
  const connection = state && typeof state === "object" && "url" in state && "token" in state && "sessionId" in state
    && typeof state.url === "string" && state.url.startsWith("wss://")
    && typeof state.token === "string" && state.token.length > 20
    && typeof state.sessionId === "string"
    ? state as MeetingConnection : undefined;
  if (!connection) return <section className="placeholder"><h1>No active call.</h1><p>Start an authorized demo session before joining the meeting.</p><Link className="text-link" to="/">Return to overview <ArrowRight size={17} /></Link></section>;
  return <LiveMeeting connection={connection} onLeave={() => { void navigate("/", { replace: true }); }} />;
}

export function App() {
  return <Layout><Routes><Route path="/" element={<Overview />} /><Route path="/studio" element={<StudioPlaceholder />} /><Route path="/meeting" element={<MeetingRoute />} /><Route path="*" element={<NotFound />} /></Routes></Layout>;
}
