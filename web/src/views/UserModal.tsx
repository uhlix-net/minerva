import { useCallback, useEffect, useState } from "react";
import { api, timeAgo } from "../api";
import { useSession } from "../App";

interface Detail {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  auth_source: string;
  is_admin: boolean;
  disabled: boolean;
  created_at: string;
  last_login: string | null;
  groups: string[];
  builtin: boolean;
  admin_manual: boolean;
  admin_idp: boolean;
  sessions: { created_at: string; expires_at: string }[];
  tokens: { id: number; name: string; prefix: string; scopes: string[]; created_at: string; last_used_at: string | null; expired: boolean }[];
  spaces: { key: string; name: string; role: "viewer" | "editor" | "admin" | null }[];
}

const ROLE = { viewer: "Viewer", editor: "Editor", admin: "Space admin" } as const;

/** Settings > Users: everything about one person, with the admin actions. Site administrators only. */
export function UserModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { me } = useSession();
  const [d, setD] = useState<Detail | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const base = `/api/admin/users/${id}`;

  const load = useCallback(() => {
    api
      .get<Detail>(base)
      .then((x) => {
        setD(x);
        setName(x.display_name);
        setEmail(x.email ?? "");
      })
      .catch((e) => setErr(e.message));
  }, [base]);
  useEffect(load, [load]);

  const run = async (what: () => Promise<unknown>, done: string) => {
    setErr("");
    setMsg("");
    try {
      await what();
      setMsg(done);
      load();
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (!d) return <Shell onClose={onClose}>{err ? <div className="error-msg">{err}</div> : <p className="muted">Loading…</p>}</Shell>;
  const local = d.auth_source === "local";
  const self = d.id === me?.id;
  const dirty = name.trim() !== d.display_name || email.trim() !== (d.email ?? "");

  return (
    <Shell onClose={onClose}>
      <h2 style={{ marginTop: 0 }}>
        {d.display_name} <span className="muted" style={{ fontSize: "0.7em", fontWeight: 400 }}>{d.username}</span>
      </h2>
      <p className="muted" style={{ marginTop: -8 }}>
        <span className="lozenge">{d.auth_source}</span> {d.is_admin && <span className="lozenge">site admin</span>} {d.disabled && <span className="lozenge fail">disabled</span>} · created{" "}
        {new Date(d.created_at).toLocaleDateString()} · last sign-in {d.last_login ? timeAgo(d.last_login) : "never"}
      </p>
      {msg && <div className="banner" style={{ marginBottom: 10 }}>{msg}</div>}
      {err && <div className="error-msg" style={{ marginBottom: 10 }}>{err}</div>}

      <div className="section-title">Profile</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label className="field" style={{ margin: 0 }}>
          <span>Display name</span>
          <input className="input" value={name} disabled={!local} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>Email</span>
          <input className="input" value={email} disabled={!local} onChange={(e) => setEmail(e.target.value)} />
        </label>
      </div>
      {!local && <p className="muted" style={{ fontSize: "0.85em" }}>Name, email and groups come from the identity provider at each sign-in.</p>}
      {d.builtin && <p className="muted" style={{ fontSize: "0.85em" }}>The built-in administrator always keeps site admin and cannot be deleted.</p>}
      {!local && d.is_admin && d.admin_idp && <p className="muted" style={{ fontSize: "0.85em" }}>Site admin comes from an identity provider group; remove the person from that group to take it away.{d.admin_manual ? " It was also granted here by hand." : ""}</p>}
      {!local && d.is_admin && !d.admin_idp && <p className="muted" style={{ fontSize: "0.85em" }}>Site admin was granted here and stays across sign-ins until you remove it.</p>}
      <div style={{ display: "flex", gap: 8, margin: "10px 0 16px", flexWrap: "wrap" }}>
        {local && (
          <button className="btn primary" disabled={!dirty || !name.trim()} onClick={() => run(() => api.put(base, { displayName: name.trim(), email: email.trim() }), "Profile saved")}>
            Save profile
          </button>
        )}
        {local && (
          <button
            className="btn"
            onClick={() => {
              const pw = window.prompt(`New password for ${d.username} (min 5 characters). They are signed out everywhere.`);
              if (pw) run(() => api.put(base, { password: pw }), "Password reset; user signed out");
            }}
          >
            Reset password
          </button>
        )}
        {!self && (
          <button className="btn" onClick={() => run(() => api.put(base, { disabled: !d.disabled }), d.disabled ? "User enabled" : "User disabled and signed out")}>
            {d.disabled ? "Enable" : "Disable"}
          </button>
        )}
        {!self && !d.builtin && !(d.is_admin && !local && d.admin_idp) && (
          <button className="btn" onClick={() => run(() => api.put(base, { isAdmin: !d.is_admin }), d.is_admin ? "Site admin removed" : "Made site admin")}>
            {d.is_admin ? "Remove site admin" : "Make site admin"}
          </button>
        )}
      </div>

      <div className="section-title">Groups</div>
      <p style={{ marginTop: 0 }}>{d.groups.length ? d.groups.map((g) => <span key={g} className="lozenge" style={{ marginRight: 6 }}>{g}</span>) : <span className="muted">None</span>}</p>

      <div className="section-title">Access to spaces</div>
      <table className="data" style={{ marginBottom: 16 }}>
        <tbody>
          {d.spaces.map((s) => (
            <tr key={s.key}>
              <td>
                {s.name} <span className="muted">{s.key}</span>
              </td>
              <td>{s.role ? ROLE[s.role] : <span className="muted">No access</span>}</td>
            </tr>
          ))}
          {d.spaces.length === 0 && (
            <tr>
              <td className="muted">No spaces yet</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="muted" style={{ marginTop: -8, fontSize: "0.85em" }}>
        {d.is_admin ? "Site admins have full access everywhere. " : ""}Change a space's grants from the Spaces page (shield button).
      </p>

      <div className="section-title">Sign-ins</div>
      <p style={{ marginTop: 0 }}>
        {d.sessions.length} active session{d.sessions.length === 1 ? "" : "s"}{" "}
        <button className="btn subtle" disabled={!d.sessions.length} onClick={() => run(() => api.post(`${base}/signout`, {}), "Signed out everywhere")}>
          Sign out everywhere
        </button>
      </p>

      <div className="section-title">API tokens</div>
      {d.tokens.length === 0 ? (
        <p className="muted" style={{ marginTop: 0 }}>None</p>
      ) : (
        <>
          <table className="data">
            <tbody>
              {d.tokens.map((t) => (
                <tr key={t.id}>
                  <td>
                    {t.name} <span className="muted">{t.prefix}…</span> {t.expired && <span className="lozenge fail">expired</span>}
                  </td>
                  <td className="muted">{t.scopes.join(", ")}</td>
                  <td className="muted">{t.last_used_at ? `used ${timeAgo(t.last_used_at)}` : "never used"}</td>
                  <td style={{ textAlign: "right" }}>
                    <button className="btn subtle danger" onClick={() => run(() => api.del(`${base}/tokens/${t.id}`), "Token revoked")}>
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn subtle danger" onClick={() => window.confirm(`Revoke all ${d.tokens.length} tokens of ${d.username}?`) && run(() => api.del(`${base}/tokens`), "All tokens revoked")}>
            Revoke all tokens
          </button>
        </>
      )}

      {!self && !d.builtin && (
        <>
          <div className="section-title" style={{ marginTop: 20 }}>Delete user</div>
          {!deleting ? (
            <button className="btn danger" onClick={() => setDeleting(true)}>
              Delete user…
            </button>
          ) : (
            <div>
              <p style={{ marginTop: 0 }}>
                Deletes the account, its sessions, tokens, stars and space grants. Pages and files they wrote stay, with no author.
                {!local && " They get a fresh account if they sign in through the identity provider again (use Disable to block them instead)."} Type{" "}
                <strong>{d.username}</strong> to confirm.
              </p>
              <input className="input" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} style={{ maxWidth: 260, marginRight: 8 }} />
              <button
                className="btn danger"
                disabled={typed !== d.username}
                onClick={async () => {
                  try {
                    await api.del(base);
                    onChanged();
                    onClose();
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Delete permanently
              </button>
            </div>
          )}
        </>
      )}
      <div className="actions">
        <button className="btn subtle" onClick={onClose}>
          Close
        </button>
      </div>
    </Shell>
  );
}

function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 760, width: "94vw", maxHeight: "90vh", overflowY: "auto" }}>
        {children}
      </div>
    </div>
  );
}
