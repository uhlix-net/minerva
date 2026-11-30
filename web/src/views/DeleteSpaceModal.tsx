import { useState, type FormEvent } from "react";
import { api, type Space } from "../api";

/** Confirms deleting a whole space by typing its key. Admins only (the API enforces it). */
export function DeleteSpaceModal({ space, onClose, onDeleted }: { space: Space; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (typed !== space.key) return;
    setBusy(true);
    try {
      await api.del(`/api/spaces/${encodeURIComponent(space.key)}`);
      onDeleted();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>Delete space</h2>
        <p>
          This permanently deletes <strong>{space.name}</strong> ({space.key}),{" "}
          {space.page_count === undefined ? "all of its pages" : space.page_count === 1 ? "its only page" : `all ${space.page_count} of its pages`}, their history
          and their attachments. It cannot be undone.
        </p>
        <label className="field">
          <span>
            Type the space key <strong>{space.key}</strong> to confirm
          </span>
          <input className="input" autoFocus value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} />
        </label>
        {err && <div className="error-msg">{err}</div>}
        <div className="actions">
          <button type="button" className="btn subtle" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy || typed !== space.key}>
            Delete space
          </button>
        </div>
      </form>
    </div>
  );
}
