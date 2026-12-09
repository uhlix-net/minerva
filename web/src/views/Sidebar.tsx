import { ChevronDown, ChevronRight, Clock, FileText, Plus, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, pageUrl, type PageRef, type Space, type TreeNode } from "../api";

type SpaceTree = Space & { tree: TreeNode[] };

function useSpace(key: string) {
  const [space, setSpace] = useState<SpaceTree | null>(null);
  const load = useCallback(() => {
    api.get<SpaceTree>(`/api/spaces/${key}`).then(setSpace).catch(() => setSpace(null));
  }, [key]);
  useEffect(() => {
    load();
    window.addEventListener("minerva:tree", load);
    return () => window.removeEventListener("minerva:tree", load);
  }, [load]);
  return space;
}

/** The signed-in user's starred or recently viewed pages (all spaces); reloads on the given window event. */
function usePageRefs(url: string, event: string) {
  const [list, setList] = useState<PageRef[]>([]);
  useEffect(() => {
    const load = () => api.get<PageRef[]>(url).then(setList).catch(() => {});
    load();
    window.addEventListener(event, load);
    window.addEventListener("minerva:tree", load);
    return () => {
      window.removeEventListener(event, load);
      window.removeEventListener("minerva:tree", load);
    };
  }, [url, event]);
  return list;
}

const FOLD_KEY = "minerva.sidebar.folded";
function useFolded() {
  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]"));
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setFolded((f) => {
      const n = new Set(f);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify([...n]));
      } catch {
        /* private mode: not remembered */
      }
      return n;
    });
  return { folded, toggle };
}

function RefSection({ id, title, icon, list, empty, current, spaceKey, folded, onToggle }: {
  id: string;
  title: string;
  icon: ReactNode;
  list: PageRef[];
  empty: string;
  current: number;
  spaceKey: string;
  folded: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="side-section">
      <button className="side-title side-fold" aria-expanded={!folded} onClick={() => onToggle(id)}>
        <span>
          {icon} {title}
        </span>
        {folded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
      </button>
      {!folded &&
        (list.length ? (
          <ul className="tree">
            {list.map((p) => (
              <li key={p.id}>
                <div className={`tree-row ref-row${p.id === current ? " active" : ""}`}>
                  <span className="ref-dot" style={{ background: p.space_color }} title={p.space_name} />
                  <Link to={pageUrl(p.space_key, p.id)} title={p.space_key === spaceKey ? p.title : `${p.title} (${p.space_name})`}>
                    {p.title}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="muted ref-empty">{empty}</div>
        ))}
    </div>
  );
}

export function Sidebar({ spaceKey, collapsed }: { spaceKey: string; collapsed: boolean }) {
  const space = useSpace(spaceKey);
  const { id } = useParams();
  const current = Number(id);
  const nav = useNavigate();
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const stars = usePageRefs("/api/me/stars", "minerva:stars");
  const recent = usePageRefs("/api/me/recent", "minerva:recent");
  const { folded, toggle } = useFolded();

  const kids = useMemo(() => {
    const m = new Map<number | null, TreeNode[]>();
    for (const n of space?.tree ?? []) m.set(n.parent_id, [...(m.get(n.parent_id) ?? []), n]);
    return m;
  }, [space]);

  // Expand the path to the current page.
  useEffect(() => {
    if (!space || !current) return;
    const byId = new Map(space.tree.map((n) => [n.id, n]));
    const s = new Set(open);
    let n = byId.get(current);
    while (n?.parent_id) {
      s.add(n.parent_id);
      n = byId.get(n.parent_id);
    }
    if (space.home_page_id) s.add(space.home_page_id);
    setOpen(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space, current]);

  const canEdit = space?.my_role === "editor" || space?.my_role === "admin";
  const addChild = async (parentId: number) => {
    const title = window.prompt("Title of the new page");
    if (!title) return;
    const r = await api.post<{ id: number }>("/api/pages", { space: spaceKey, parentId, title });
    window.dispatchEvent(new Event("minerva:tree"));
    nav(pageUrl(spaceKey, r.id) + "/edit");
  };

  const drop = async (target: number) => {
    if (drag === null || drag === target) return;
    try {
      await api.post(`/api/pages/${drag}/move`, { parentId: target, position: 9999 });
      setOpen((s) => new Set(s).add(target));
      window.dispatchEvent(new Event("minerva:tree"));
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const render = (parent: number | null) => (
    <ul className="tree">
      {(kids.get(parent) ?? []).map((n) => {
        const has = kids.has(n.id);
        const isOpen = open.has(n.id);
        return (
          <li key={n.id}>
            <div
              className={`tree-row${n.id === current ? " active" : ""}${over === n.id ? " drop-into" : ""}`}
              draggable={canEdit && n.id !== space?.home_page_id}
              onDragStart={() => setDrag(n.id)}
              onDragEnd={() => {
                setDrag(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (drag !== null && drag !== n.id) {
                  e.preventDefault();
                  setOver(n.id);
                }
              }}
              onDragLeave={() => setOver((o) => (o === n.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                drop(n.id);
              }}
            >
              <button
                className="twisty"
                aria-label={isOpen ? "Collapse" : "Expand"}
                onClick={() => setOpen((s) => {
                  const c = new Set(s);
                  if (c.has(n.id)) c.delete(n.id);
                  else c.add(n.id);
                  return c;
                })}
                style={{ visibility: has ? "visible" : "hidden" }}
              >
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <Link to={pageUrl(spaceKey, n.id)} title={n.title}>
                {n.title}
              </Link>
              <button className="twisty add" title="Add child page" aria-label="Add child page" hidden={!canEdit} onClick={() => addChild(n.id)}>
                <Plus size={14} />
              </button>
            </div>
            {has && isOpen && render(n.id)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <aside className={`sidebar${collapsed ? " collapsed" : ""}`}>
      {space && (
        <>
          <Link to={`/s/${space.key}`} className="space-head" style={{ color: "inherit", textDecoration: "none" }}>
            <span className="space-badge" style={{ background: space.color }}>
              {space.key.slice(0, 2)}
            </span>
            <span>
              <div className="name">{space.name}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {space.tree.length} pages
              </div>
            </span>
          </Link>
          <RefSection
            id="starred"
            title="Starred"
            icon={<Star size={12} style={{ verticalAlign: -1 }} />}
            list={stars}
            empty="Star a page to keep it here."
            current={current}
            spaceKey={spaceKey}
            folded={folded.has("starred")}
            onToggle={toggle}
          />
          <RefSection
            id="recent"
            title="Recent"
            icon={<Clock size={12} style={{ verticalAlign: -1 }} />}
            list={recent}
            empty="Pages you open show up here."
            current={current}
            spaceKey={spaceKey}
            folded={folded.has("recent")}
            onToggle={toggle}
          />
          <div className="side-section">
            <div className="side-title">
              <span>
                <FileText size={12} style={{ verticalAlign: -1 }} /> Content
              </span>
            </div>
            {render(null)}
          </div>
        </>
      )}
    </aside>
  );
}
