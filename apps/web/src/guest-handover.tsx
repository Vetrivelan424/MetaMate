import { escalationResponseSchema, expertiseSchema, guestInvitationListSchema,
  type Expertise } from "@metamate/shared";
import { useEffect, useState, type SyntheticEvent } from "react";

import { apiRequest } from "./api.js";

type GuestInvitations = ReturnType<typeof guestInvitationListSchema.parse>;

const expertiseLabels: Record<Expertise, string> = {
  sales: "Sales", business_analysis: "Business analysis", technical: "Technical",
  product: "Product", account: "Account", operations: "Operations",
};

export function GuestHandover({ sessionId, slug }: { sessionId: string; slug: string }) {
  const [expertise, setExpertise] = useState<Expertise>("product");
  const [question, setQuestion] = useState("");
  const [consent, setConsent] = useState(false);
  const [invitations, setInvitations] = useState<GuestInvitations>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const rows = await apiRequest(`/api/v1/sessions/${encodeURIComponent(sessionId)}/invitations`,
          guestInvitationListSchema, { token: slug });
        if (active) setInvitations(rows);
      } catch { if (active) setError("Expert invitation status is temporarily unavailable."); }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 4_000);
    return () => { active = false; clearInterval(timer); };
  }, [sessionId, slug]);

  function requestExpert(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!consent || !question.trim() || busy) return;
    setBusy(true); setError("");
    void apiRequest(`/api/v1/sessions/${encodeURIComponent(sessionId)}/escalate`, escalationResponseSchema, {
      method: "POST", body: { slug, consent: true, expertise, question: question.trim() },
    }).then((invitation) => {
      setQuestion(""); setConsent(false);
      setInvitations((current) => [...current, {
        id: invitation.id, expertName: invitation.expertName, state: invitation.state,
        expiresAt: invitation.expiresAt, joinedAt: null,
      }]);
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "No expert could be invited right now.");
    }).finally(() => { setBusy(false); });
  }

  return <section className="handover-card" aria-label="Ask a product expert">
    <div><span className="meeting-kicker">HUMAN SUPPORT</span><h2>Bring in a product expert</h2>
      <p>Ask a specific question. MetaMate invites an available employee and shows when that person actually joins this room.</p></div>
    {invitations.map((invitation) => <div className="handover-status" role="status" key={invitation.id}>
      <strong>{invitation.expertName}</strong> · {invitation.state === "joined" ? "Joined this call" :
        invitation.state === "accepted" ? "Accepted; connecting" : invitation.state === "invited" ? "Invited" :
          invitation.state === "declined" ? "Declined" : invitation.state === "expired" ? "Invitation expired" :
            invitation.state}
    </div>)}
    <form className="handover-form" onSubmit={requestExpert}>
      <label>Expertise<select value={expertise} onChange={(event) => { setExpertise(expertiseSchema.parse(event.target.value)); }}>
        {expertiseSchema.options.map((item) => <option value={item} key={item}>{expertiseLabels[item]}</option>)}
      </select></label>
      <label>Your question<textarea value={question} maxLength={1_000} required onChange={(event) => { setQuestion(event.target.value); }} placeholder="What should the expert help explain?" /></label>
      <label className="handover-consent"><input type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); }} /> I consent to share this question with an available employee and invite them to this call.</label>
      <button className="mm-button mm-button--secondary" type="submit" disabled={!consent || !question.trim() || busy}>{busy ? "Sending invitation…" : "Invite expert"}</button>
    </form>
    {error && <p className="meeting-error" role="alert">{error}</p>}
  </section>;
}
