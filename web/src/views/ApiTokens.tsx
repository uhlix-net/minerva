import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, type ApiToken } from "../api";

const SCOPES = [
  { id: "read", label: "read", hint: "Read spaces, pages, history, search and attachments" },
  { id: "write", label: "write", hint: "Everything in read, plus create, edit, move, copy and delete pages, upload attachments, edit a space" },
  { id: "spaces", label: "spaces", hint: "Everything in read, plus create spaces" },
];
const EXPIRY: { days: number | null; label: string }[] = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
  { days: null, label: "Never" },
];

const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "never");

/** Preferences > API tokens: personal access tokens for scripts and automation (see Help > User Guide > API). */
export function ApiTokens() {
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["read"]);
  const [days, setDays] = useState<number | null>(90);
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");

  const load = () => api.get<ApiToken[]>("/api/me/tokens").then(setTokens);
  useEffect(() => {
    load().catch((e) => setMsg((e as Error).message));
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      const t = await api.post<ApiToken & { token: string }>("/api/me/tokens", { name, scopes, expiresInDays: days });
      setCreated({ name: t.name, token: t.token });
      setCopied(false);
      setName("");
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const revoke = async (t: ApiToken) => {
    if (!confirm(`Revoke the token "${t.name}"? Anything using it stops working immediately.`)) return;
    await api.del(`/api/me/tokens/${t.id}`);
    await load();
  };

  return (
    <>
      <div className="section-title">API tokens</div>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          A token lets a script or automation use Minerva as you, without your password. It can do only what its scopes allow, and never administration or
          managing tokens. See <Link to="/help?tab=guide&guide=api">Help &gt; User Guide &gt; API</Link>.
        </p>

        {created && (
          <div className="panel-note" style={{ margin: "12px 0", padding: 12, border: "1px solid var(--border, #ccc)", borderRadius: 6 }}>
            <strong>Token "{created.name}" created.</strong> Copy it now: it is shown only once.
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input className="input" readOnly value={created.token} onFocus={(e) => e.currentTarget.select()} style={{ fontFamily: "monospace" }} />
              <button
                className="btn"
                onClick={() => {
                  navigator.clipboard.writeText(created.token).then(() => setCopied(true));
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <button className="btn subtle" onClick={() => setCreated(null)}>
                Done
              </button>
            </div>
          </div>
        )}

        {tokens.length > 0 && (
          <table className="data" style={{ marginBottom: 16 }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Token</th>
                <th>Scopes</th>
                <th>Last used</th>
                <th>Expires</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>
                    <code>{t.prefix}…</code>
                  </td>
                  <td>{t.scopes.join(", ")}</td>
                  <td>{when(t.last_used_at)}</td>
                  <td>{t.expired ? <strong>expired</strong> : t.expires_at ? when(t.expires_at) : "never"}</td>
                  <td>
                    <button className="btn danger" onClick={() => revoke(t)}>
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <form onSubmit={create} style={{ maxWidth: 560 }}>
          <label className="field">
            <span>Token name (what it is for)</span>
            <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. docs sync" />
          </label>
          <div className="field">
            <span>Scopes</span>
            {SCOPES.map((s) => (
              <label key={s.id} style={{ display: "block", margin: "4px 0" }}>
                <input
                  type="checkbox"
                  checked={scopes.includes(s.id)}
                  onChange={(e) => setScopes(e.target.checked ? [...scopes, s.id] : scopes.filter((x) => x !== s.id))}
                />{" "}
                <strong>{s.label}</strong> <span className="muted">{s.hint}</span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>Expires</span>
            <select className="input" value={days ?? ""} onChange={(e) => setDays(e.target.value ? Number(e.target.value) : null)}>
              {EXPIRY.map((x) => (
                <option key={x.label} value={x.days ?? ""}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          {msg && <p className="muted">{msg}</p>}
          <button className="btn primary" disabled={!name.trim() || scopes.length === 0}>
            Create token
          </button>
        </form>
      </div>
    </>
  );
}
