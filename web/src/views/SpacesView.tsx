import { Plus, Shield, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../App";
import { api, type Space } from "../api";
import { CreateSpaceModal } from "./CreateSpaceModal";
import { DeleteSpaceModal } from "./DeleteSpaceModal";
import { PermissionsModal } from "./PermissionsModal";
import { SpaceCard } from "./Home";

export function SpacesView() {
  const { me } = useSession();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [filter, setFilter] = useState("");
  const [modal, setModal] = useState(false);
  const [deleting, setDeleting] = useState<Space | null>(null);
  const [perming, setPerming] = useState<Space | null>(null);
  const load = useCallback(() => {
    api.get<Space[]>("/api/spaces").then(setSpaces);
  }, []);
  useEffect(load, [load]);
  const f = filter.toLowerCase();
  const shown = spaces.filter((s) => !f || s.name.toLowerCase().includes(f) || s.key.toLowerCase().includes(f));
  return (
    <div className="dash">
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <h1 style={{ margin: 0, flex: 1 }}>Spaces</h1>
        <input className="input" style={{ maxWidth: 260 }} placeholder="Filter spaces" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="btn primary" onClick={() => setModal(true)}>
          <Plus size={16} /> New space
        </button>
      </div>
      <div className="grid">
        {shown.map((s) => (
          <div key={s.id} className="card-wrap">
            <SpaceCard s={s} />
            {(me?.is_admin || s.my_role === "admin") && (
              <button className="btn subtle icon card-action" style={{ right: me?.is_admin ? 44 : undefined }} title="Permissions" aria-label={`Permissions for ${s.name}`} onClick={() => setPerming(s)}>
                <Shield size={15} />
              </button>
            )}
            {me?.is_admin && (
              <button className="btn subtle icon danger card-action" title="Delete space" aria-label={`Delete space ${s.name}`} onClick={() => setDeleting(s)}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      {perming && <PermissionsModal space={perming} onClose={() => setPerming(null)} />}
      {modal && <CreateSpaceModal onClose={() => setModal(false)} />}
      {deleting && (
        <DeleteSpaceModal
          space={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            load();
          }}
        />
      )}
    </div>
  );
}
