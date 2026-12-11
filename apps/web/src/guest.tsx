import { demoLinkMetadataSchema, sessionStartResponseSchema } from "@metamate/shared";
import { ArrowRight, LockKeyhole, MonitorPlay } from "lucide-react";
import { useEffect, useState, type SyntheticEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { apiRequest, livekitUrl } from "./api.js";

type Metadata = ReturnType<typeof demoLinkMetadataSchema.parse>;

export function GuestEntry() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [metadata, setMetadata] = useState<Metadata>();
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!slug) { setLoading(false); setError("This demo link is incomplete."); return; }
    void apiRequest(`/api/v1/demo-links/${encodeURIComponent(slug)}`, demoLinkMetadataSchema)
      .then((data) => { if (active) setMetadata(data); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "This demo link is unavailable.");
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  function start(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!slug || !consent || !metadata || starting) return;
    if (!livekitUrl.startsWith("wss://")) {
      setError("The live room URL is not configured for this preview.");
      return;
    }
    setStarting(true); setError("");
    void apiRequest("/api/v1/sessions", sessionStartResponseSchema, {
      method: "POST", body: { slug, participantId: crypto.randomUUID(), consent: true },
    }).then((session) => {
      void navigate("/meeting", { state: {
        url: livekitUrl, token: session.token, sessionId: session.sessionId,
        sessionState: session.state, guestSlug: slug,
      } });
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Unable to start this demo.");
    }).finally(() => { setStarting(false); });
  }

  return <section className="guest-page">
    <div className="guest-card"><div className="guest-icon"><MonitorPlay size={26} /></div>
      <span className="eyebrow">LIVE PRODUCT DEMO</span>
      <h1>{metadata ? `Meet ${metadata.productName} live.` : "Join an authorized demo."}</h1>
      {loading ? <p role="status">Checking this invitation…</p> : metadata ? <>
        <p>A product operator and AI guide can show the real sandbox in one call. The operator may need to activate the selected tab before its screen appears.</p>
        <div className="guest-meta"><span><LockKeyhole size={16} /> Scoped invitation</span><span>Expires {new Date(metadata.expiresAt).toLocaleString()}</span></div>
        <div className="guest-readiness" role="status">Worker {metadata.readiness.workerReady ? "ready for allocation" : "not currently ready"}. {metadata.readiness.reasons.join("; ")}.</div>
        <form onSubmit={start} className="guest-consent"><label><input type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); }} /> I consent to a live product demo and the use of my microphone if I enable it.</label>
          <button className="mm-button mm-button--primary" type="submit" disabled={!consent || starting}>{starting ? "Preparing your room…" : "Start live demo"} <ArrowRight size={18} /></button>
        </form>
      </> : <p>This link may be expired, revoked, or unavailable.</p>}
      {error && <div className="form-alert" role="alert">{error}</div>}
      <Link className="text-link" to="/">Back to MetaMate <ArrowRight size={16} /></Link>
    </div>
  </section>;
}
