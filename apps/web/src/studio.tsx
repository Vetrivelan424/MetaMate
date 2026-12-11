import {
  demoLinkResponseSchema,
  productReadinessSchema,
  registeredProductSchema,
  userLoginResponseSchema,
  workerPairingResponseSchema,
  type ProductReadiness,
  type WorkerPairingResponse,
} from "@metamate/shared";
import { ArrowRight, CheckCircle2, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { Link } from "react-router";

import { apiRequest, apiUrl, livekitUrl } from "./api.js";

interface Product {
  id: string;
  name: string;
  authorizedOrigin: string;
}

interface LinkGrant {
  slug: string;
  expiresAt: string;
}

export function ProductStudio() {
  const [workspaceId, setWorkspaceId] = useState("workspace_logiflow");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [productName, setProductName] = useState("LogiFlow sandbox");
  const [origin, setOrigin] = useState("http://localhost:5174");
  const [product, setProduct] = useState<Product>();
  const [worker, setWorker] = useState<WorkerPairingResponse>();
  const [readiness, setReadiness] = useState<ProductReadiness>();
  const [link, setLink] = useState<LinkGrant>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The request failed."); }
    finally { setBusy(false); }
  }

  function login(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    void run(async () => {
      const response = await apiRequest("/api/v1/auth/login", userLoginResponseSchema, {
        method: "POST", body: { workspaceId, email, password },
      });
      if (response.principal.role !== "admin") throw new Error("An administrator account is required.");
      setAdminToken(response.token);
      setPassword("");
      setNotice("Signed in. Register only an approved sandbox product.");
    });
  }

  function register(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    void run(async () => {
      const registered = await apiRequest("/api/v1/products", registeredProductSchema, {
        method: "POST", token: adminToken,
        body: { name: productName, authorizedOrigin: origin },
      });
      setProduct(registered); setWorker(undefined); setLink(undefined);
      setReadiness(undefined);
      setNotice("Product registered. Pair a dedicated worker before sharing a demo link.");
    });
  }

  function pair(): void {
    if (!product) return;
    void run(async () => {
      const paired = await apiRequest("/api/v1/workers/pair", workerPairingResponseSchema, {
        method: "POST", token: adminToken,
        body: { productId: product.id, authorizedOrigin: product.authorizedOrigin },
      });
      setWorker(paired);
      setReadiness(await apiRequest(`/api/v1/products/${product.id}/readiness`, productReadinessSchema,
        { token: adminToken }));
      setNotice("Worker paired. Enter the one-hour token in the extension setup page on its dedicated browser.");
    });
  }

  function refresh(): void {
    if (!product) return;
    void run(async () => {
      setReadiness(await apiRequest(`/api/v1/products/${product.id}/readiness`, productReadinessSchema,
        { token: adminToken }));
    });
  }

  function publish(): void {
    if (!product) return;
    void run(async () => {
      const grant = await apiRequest("/api/v1/demo-links", demoLinkResponseSchema, {
        method: "POST", token: adminToken, body: { productId: product.id },
      });
      setLink(grant);
      setNotice("Guest link issued. It expires automatically and can be revoked from the API.");
    });
  }

  const guestUrl = link ? `${window.location.origin}/demo/${link.slug}` : "";
  const copy = (value: string): void => { void navigator.clipboard.writeText(value).then(() => { setNotice("Copied."); })
    .catch(() => { setError("Clipboard access was unavailable."); }); };

  return <section className="studio-page">
    <div className="studio-intro"><span className="eyebrow">PRODUCT STUDIO</span><h1>Prepare a real product demo.</h1><p>Register an approved sandbox, pair one dedicated worker browser, and issue a scoped guest link. Media starts only after the worker operator activates the selected tab.</p></div>
    {error && <div className="form-alert" role="alert">{error}</div>}
    {notice && <div className="form-notice" role="status">{notice}</div>}
    <div className="studio-steps">
      <section className="studio-card"><div className="step-label">01 / ADMIN ACCESS</div><h2>Sign in to your workspace</h2>
        {adminToken ? <p className="step-success"><CheckCircle2 size={18} /> Administrator signed in. The session token stays in this tab only.</p>
          : <form onSubmit={login} className="form-stack">
            <label>Workspace ID<input value={workspaceId} onChange={(event) => { setWorkspaceId(event.target.value); }} required /></label>
            <label>Email<input type="email" value={email} onChange={(event) => { setEmail(event.target.value); }} required autoComplete="username" /></label>
            <label>Password<input type="password" value={password} onChange={(event) => { setPassword(event.target.value); }} required autoComplete="current-password" /></label>
            <button className="mm-button mm-button--primary" type="submit" disabled={busy}>Sign in <ArrowRight size={17} /></button>
          </form>}
      </section>
      <section className="studio-card"><div className="step-label">02 / PRODUCT</div><h2>Register an authorized origin</h2>
        {product ? <div className="detail-box"><strong>{product.name}</strong><span>{product.authorizedOrigin}</span><small>Product ID: {product.id}</small></div>
          : <form onSubmit={register} className="form-stack">
            <label>Product name<input value={productName} onChange={(event) => { setProductName(event.target.value); }} required disabled={!adminToken} /></label>
            <label>Approved sandbox origin<input value={origin} onChange={(event) => { setOrigin(event.target.value); }} required disabled={!adminToken} placeholder="http://localhost:5174" /></label>
            <button className="mm-button mm-button--primary" type="submit" disabled={!adminToken || busy}>Register product <ArrowRight size={17} /></button>
          </form>}
      </section>
      <section className="studio-card"><div className="step-label">03 / WORKER</div><h2>Pair the browser worker</h2>
        <p>Pairing grants one dedicated extension a short-lived connection to this product. Use the extension Options page to select the signed-in product tab.</p>
        {!worker && <button className="mm-button mm-button--secondary" type="button" onClick={pair} disabled={!product || busy}>Issue worker pairing</button>}
        {worker && <div className="detail-box"><strong>Worker ID: {worker.workerId}</strong><span>Workspace: {worker.workspaceId}</span>
          <label>One-hour pairing token<input type="password" readOnly value={worker.token} aria-label="One-hour pairing token" /></label>
          <div className="inline-actions"><button type="button" onClick={() => { copy(worker.token); }}><Copy size={16} /> Copy token</button><button type="button" onClick={() => { copy(worker.workerId); }}><Copy size={16} /> Copy worker ID</button></div>
          <small>Extension API URL: {apiUrl} · LiveKit URL: {livekitUrl || "Configure VITE_LIVEKIT_URL"}</small></div>}
        {product && <div className="readiness"><div><strong>Measured readiness</strong><button type="button" onClick={refresh} disabled={busy}><RefreshCw size={15} /> Refresh</button></div>
          {readiness ? <p>Worker {readiness.workerOnline ? "online" : "offline"} · {readiness.workerReady ? "ready for allocation" : "not ready"}. {readiness.reasons.join("; ")}.</p>
            : <p>Refresh after the extension connects to see the current worker state.</p>}</div>}
      </section>
      <section className="studio-card"><div className="step-label">04 / GUEST LINK</div><h2>Share a scoped invitation</h2><p>The prospect opens this link in an ordinary browser, consents, and starts a session only if a worker is available. A session can stay in preparation until the operator shares the tab.</p>
        {!link && <button className="mm-button mm-button--primary" type="button" onClick={publish} disabled={!product || busy}>Issue demo link <ArrowRight size={17} /></button>}
        {link && <div className="detail-box"><Link className="guest-link" to={`/demo/${link.slug}`}>{guestUrl}</Link><small>Expires {new Date(link.expiresAt).toLocaleString()}</small><button type="button" onClick={() => { copy(guestUrl); }}><Copy size={16} /> Copy guest link</button></div>}
      </section>
    </div>
    <div className="studio-safety"><ShieldCheck size={20} /><span>Use fictional sandbox accounts and approved product origins. Login credentials do not belong in the worker setup form.</span></div>
  </section>;
}
