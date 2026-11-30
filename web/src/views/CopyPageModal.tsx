import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api, pageUrl, type Page } from "../api";

/** Copy a page next to the original (same space and parent), optionally with its child pages. */
export function CopyPageModal({ page, onClose }: { page: Page; onClose: () => void }) {
  const nav = useNavigate();
  const [title, setTitle] = useState(`Copy of ${page.title}`);
  const [children, setChildren] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post<{ id: number }>(`/api/pages/${page.id}/copy`, { title: title.trim(), includeChildren: children });
      window.dispatchEvent(new Event("minerva:tree"));
      onClose();
      nav(pageUrl(page.space_key, r.id));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>Copy page</h2>
        <label className="field">
          <span>Title of the copy</span>
          <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {page.children.length > 0 && (
          <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
            <input type="checkbox" checked={children} onChange={(e) => setChildren(e.target.checked)} />
            <span>
              Include child pages ({page.children.length} direct, with everything under them)
            </span>
          </label>
        )}
        <p className="muted" style={{ fontSize: "0.9em", marginTop: 0 }}>
          The copy is placed next to this page in {page.space_name} and starts a new page history.
        </p>
        {err && <div className="error-msg">{err}</div>}
        <div className="actions">
          <button type="button" className="btn subtle" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !title.trim()}>
            Copy
          </button>
        </div>
      </form>
    </div>
  );
}
