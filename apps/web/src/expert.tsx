import { expertInvitationDecisionSchema, expertInvitationListSchema, expertJoinVerificationSchema,
  userLoginResponseSchema } from "@metamate/shared";
import { CheckCircle2, RefreshCw, UserRoundCheck } from "lucide-react";
import { useEffect, useState, type SyntheticEvent } from "react";
import { z } from "zod";

import { apiRequest, livekitUrl } from "./api.js";
import { LiveMeeting, type MeetingConnection } from "./meeting.js";

const expertLogoutSchema = z.strictObject({ loggedOut: z.literal(true) });

type Invitations = ReturnType<typeof expertInvitationListSchema.parse>;
type ExpertMeeting = MeetingConnection & { invitationId: string };

export function ExpertWorkspace() {
  const [workspaceId, setWorkspaceId] = useState("workspace_logiflow");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [employeeToken, setEmployeeToken] = useState("");
  const [invitations, setInvitations] = useState<Invitations>([]);
  const [meeting, setMeeting] = useState<ExpertMeeting>();
  const [joinStatus, setJoinStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!employeeToken) return;
    let active = true;
    const refresh = async () => {
      try {
        const rows = await apiRequest("/api/v1/invitations", expertInvitationListSchema,
          { token: employeeToken });
        if (active) setInvitations(rows);
      } catch { if (active) setError("Invitations could not be refreshed."); }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 4_000);
    return () => { active = false; clearInterval(timer); };
  }, [employeeToken]);

  useEffect(() => {
    if (!meeting || !employeeToken) return;
    let active = true;
    const verify = async () => {
      try {
        const presence = await apiRequest(`/api/v1/invitations/${encodeURIComponent(meeting.invitationId)}/verify-join`,
          expertJoinVerificationSchema, { method: "POST", token: employeeToken });
        if (active) setJoinStatus(presence.joined ? "Your presence is verified in the original room." :
          "Connecting; presence has not been verified yet.");
      } catch { if (active) setJoinStatus("Presence verification is temporarily unavailable."); }
    };
    void verify();
    const timer = setInterval(() => { void verify(); }, 3_000);
    return () => { active = false; clearInterval(timer); };
  }, [meeting, employeeToken]);

  function signIn(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    void apiRequest("/api/v1/auth/login", userLoginResponseSchema, {
      method: "POST", body: { workspaceId, email, password },
    }).then(async (response) => {
      if (response.principal.role !== "employee") {
        await apiRequest("/api/v1/auth/logout", expertLogoutSchema, {
          method: "POST", token: response.token,
        }).catch(() => undefined);
        throw new Error("An employee account is required.");
      }
      setEmployeeToken(response.token); setPassword("");
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Expert sign-in failed.");
    }).finally(() => { setBusy(false); });
  }

  function respond(invitationId: string, decision: "accept" | "decline"): void {
    if (busy) return;
    setBusy(true); setError("");
    void apiRequest(`/api/v1/invitations/${encodeURIComponent(invitationId)}/respond`,
      expertInvitationDecisionSchema, { method: "POST", token: employeeToken, body: { decision } })
      .then((response) => {
        setInvitations((current) => current.map((item) => item.id === invitationId
          ? { ...item, state: response.state } : item));
        if (decision === "accept") {
          if (!response.token || !response.roomName || !livekitUrl.startsWith("wss://")) {
            throw new Error("Accepted invitation has no configured live room.");
          }
          const invitation = invitations.find((item) => item.id === invitationId);
          if (!invitation || response.roomName !== `metamate-${invitation.sessionId}`) {
            throw new Error("Invitation room did not match the assigned session.");
          }
          setJoinStatus("Connecting to the original room…");
          setMeeting({ invitationId, sessionId: invitation.sessionId,
            token: response.token, url: livekitUrl });
        }
      }).catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Invitation response failed.");
      }).finally(() => { setBusy(false); });
  }

  function signOut(): void {
    const token = employeeToken;
    setMeeting(undefined); setJoinStatus(""); setEmployeeToken(""); setInvitations([]);
    void fetchLogout(token);
  }

  if (meeting) return <>
    <div className="expert-banner"><strong>Expert handover</strong><span>{joinStatus}</span></div>
    <LiveMeeting connection={meeting} onLeave={() => { setMeeting(undefined); setJoinStatus(""); }} />
  </>;

  return <section className="expert-page">
    <div className="studio-intro"><span className="eyebrow">EMPLOYEE WORKSPACE</span><h1>Expert invitations</h1>
      <p>Sign in as the employee assigned to the invitation. Accepting joins the same live room; presence is verified from LiveKit before the guest sees you as joined.</p></div>
    {!employeeToken ? <div className="studio-card expert-login"><div className="expert-icon"><UserRoundCheck size={24} /></div>
      <h2>Employee sign-in</h2>
      <form className="form-stack" onSubmit={signIn}>
        <label>Workspace ID<input value={workspaceId} required onChange={(event) => { setWorkspaceId(event.target.value); }} /></label>
        <label>Email<input type="email" value={email} required onChange={(event) => { setEmail(event.target.value); }} /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} required onChange={(event) => { setPassword(event.target.value); }} /></label>
        <button className="mm-button mm-button--primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div> : <div className="expert-inbox">
      <div className="expert-inbox-head"><h2>Assigned to you</h2><div className="inline-actions">
        <button type="button" onClick={() => { void apiRequest("/api/v1/invitations", expertInvitationListSchema,
          { token: employeeToken }).then(setInvitations).catch(() => { setError("Invitations could not be refreshed."); }); }}><RefreshCw size={15} /> Refresh</button>
        <button type="button" onClick={signOut}>Sign out</button></div></div>
      {invitations.length ? invitations.map((invitation) => <article className="studio-card expert-invitation" key={invitation.id}>
        <span className="step-label">{invitation.expertise.replaceAll("_", " ").toUpperCase()} · {invitation.state.toUpperCase()}</span>
        <h3>{invitation.question}</h3>
        <p>Invitation expires {new Date(invitation.expiresAt).toLocaleString()}. Your answer is shared with the prospect in the original room.</p>
        {invitation.state === "invited" && <div className="inline-actions">
          <button type="button" disabled={busy} onClick={() => { respond(invitation.id, "accept"); }}><CheckCircle2 size={16} /> Accept and join</button>
          <button type="button" disabled={busy} onClick={() => { respond(invitation.id, "decline"); }}>Decline</button>
        </div>}
      </article>) : <div className="studio-card"><p>No invitations are assigned to this employee right now.</p></div>}
    </div>}
    {error && <p className="form-alert" role="alert">{error}</p>}
  </section>;
}

async function fetchLogout(token: string): Promise<void> {
  if (!token) return;
  try { await apiRequest("/api/v1/auth/logout", expertLogoutSchema, { method: "POST", token }); }
  catch { /* local token is already cleared */ }
}
