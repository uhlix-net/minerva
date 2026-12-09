import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api, type Role, type Space } from "../api";

interface Grant {
  principal: "authenticated" | "user" | "group";
  role: Role;
  group?: string | null;
  user_id?: number | null;
  username?: string | null;
  display_name?: string | null;
}
interface Found {
  id: number;
  username: string;
  display_name: string;
}

const ROLE_LABEL: Record<Role, string> = { viewer: "Viewer (read)", editor: "Editor (read + edit)", admin: "Space admin (+ permissions, settings)" };

const label = (g: Grant) =>
  g.principal === "authenticated" ? "Everyone signed in" : g.principal === "user" ? `${g.display_name} (${g.username})` : `Group: ${g.group}`;

/** Space permissions: who can read, edit and administer a space. Space administrators and global administrators only. */
export function PermissionsModal({ space, onClose }: { space: Space; onClose: () => void }) {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [type, setType] = useState<"user" | "group" | "authenticated">("user");
  const [role, setRole] = useState<Role>("viewer");
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/api/spaces/${encodeURIComponent(space.key)}/permissions`;

  useEffect(() => {
    api.get<Grant[]>(base).then(setGrants).catch((e) => setErr(e.message));
    api.get<string[]>("/api/groups").then(setGroups).catch(() => {});
  }, [base]);

  useEffect(() => {
    if (type !== "user" || text.trim().length < 2) return setFound([]);
    const t = setTimeout(() => api.get<Found[]>(`/api/users/search?q=${encodeURIComponent(text.trim())}`).then(setFound).catch(() => setFound([])), 200);
    return () => clearTimeout(t);
  }, [text, type]);

  const has = (g: Grant) => grants?.some((x) => x.principal === g.principal && x.user_id === g.user_id && (x.group ?? "") === (g.group ?? ""));
  const add = (g: Grant) => {
    if (!grants || has(g)) return setErr("Already in the list");
    setErr("");
    setGrants([...grants, g]);
    setText("");
    setFound([]);
  };

  const save = async () => {
    if (!grants) return;
    setBusy(true);
    setErr("");
    try {
      await api.put(base, {
        grants: grants.map((g) =>
          g.principal === "authenticated" ? { principal: "authenticated", role: g.role } : g.principal === "user" ? { principal: "user", userId: g.user_id, role: g.role } : { principal: "group", group: g.group, role: g.role },
        ),
      });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" style={{ maxWidth: 720, width: "92vw" }}>
        <h2>Permissions: {space.name}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          A person gets the highest role of every row that applies to them. Administrators of the whole site always have full access. Group changes take effect at a
          person's next sign-in.
        </p>
        {grants && (
          <table className="data" style={{ marginBottom: 12 }}>
            <thead>
              <tr>
                <th>Who</th>
                <th>Role</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {grants.map((g, i) => (
                <tr key={i}>
                  <td>{label(g)}</td>
                  <td>
                    <select className="input" value={g.role} onChange={(e) => setGrants(grants.map((x, j) => (j === i ? { ...x, role: e.target.value as Role } : x)))}>
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button className="btn subtle icon danger" title="Remove" aria-label="Remove" onClick={() => setGrants(grants.filter((_, j) => j !== i))}>
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
              {grants.length === 0 && (
                <tr>
                  <td colSpan={3} className="muted">
                    Nobody except site administrators can see this space.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        <div className="section-title" style={{ marginTop: 0 }}>
          Add
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          <select className="input" style={{ width: 230 }} value={type} onChange={(e) => (setType(e.target.value as typeof type), setText(""), setFound([]))}>
            <option value="user">A person</option>
            <option value="group">A directory / SSO group</option>
            <option value="authenticated">Everyone signed in</option>
          </select>
          {type === "user" && (
            <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
              <input className="input" placeholder="Search name or username" value={text} onChange={(e) => setText(e.target.value)} />
              {found.length > 0 && (
                <div className="menu" style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 5 }}>
                  {found.map((u) => (
                    <button key={u.id} className="item" onClick={() => add({ principal: "user", role, user_id: u.id, username: u.username, display_name: u.display_name })}>
                      {u.display_name} ({u.username})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {type === "group" && (
            <>
              <input className="input" style={{ flex: 1, minWidth: 200 }} list="mnv-groups" placeholder="Group name" value={text} onChange={(e) => setText(e.target.value)} />
              <datalist id="mnv-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </>
          )}
          <select className="input" style={{ width: 150 }} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
            <option value="admin">Space admin</option>
          </select>
          {type !== "user" && (
            <button
              className="btn"
              disabled={type === "group" && !text.trim()}
              onClick={() => add(type === "authenticated" ? { principal: "authenticated", role } : { principal: "group", role, group: text.trim().toLowerCase() })}
            >
              Add
            </button>
          )}
        </div>
        {err && <div className="error-msg" style={{ marginTop: 10 }}>{err}</div>}
        <div className="actions">
          <button className="btn subtle" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={busy || !grants}>
            Save permissions
          </button>
        </div>
      </div>
    </div>
  );
}
