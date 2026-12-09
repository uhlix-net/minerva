import type { FastifyReply } from "fastify";
import type { SessionUser } from "./auth.js";
import { one } from "./db.js";

/** Space roles, lowest to highest. Global administrators have `admin` in every space. */
export const ROLES = ["viewer", "editor", "admin"] as const;
export type Role = (typeof ROLES)[number];
const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };

/**
 * SQL expression for the signed-in user's effective role in the space aliased `alias` (NULL = no access).
 * It uses the parameters $1 = user id, $2 = group names (text[]), $3 = is global admin: put `rbacParams(u)` first in the parameter list.
 */
export const roleSql = (alias: string) => `(CASE WHEN $3::boolean THEN 'admin' ELSE (
    SELECT sp.role FROM space_permissions sp
     WHERE sp.space_id = ${alias}.id AND (sp.principal = 'authenticated' OR sp.user_id = $1 OR sp.group_name = ANY($2::text[]))
     ORDER BY CASE sp.role WHEN 'admin' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END DESC LIMIT 1) END)`;

export const rbacParams = (u: SessionUser): unknown[] => [u.id, u.groups ?? [], u.is_admin];

/** The user's role in a space, or null if they cannot see it. */
export async function roleIn(u: SessionUser, spaceId: number): Promise<Role | null> {
  const r = await one(`SELECT ${roleSql("s")} AS role FROM spaces s WHERE s.id = $4`, [...rbacParams(u), spaceId]);
  return (r?.role as Role | undefined) ?? null;
}

export async function spaceOfPage(pageId: number): Promise<number | null> {
  const r = await one(`SELECT space_id FROM pages WHERE id = $1`, [pageId]);
  return r?.space_id ?? null;
}

/**
 * Check that `u` has at least `min` in the space. Replies 404 when they cannot see the space at all (so its existence is not
 * revealed) and 403 when they can see it but lack the role; returns the role on success, null after replying.
 */
export async function needRole(reply: FastifyReply, u: SessionUser, spaceId: number | null, min: Role, what = "page"): Promise<Role | null> {
  const role = spaceId === null ? null : await roleIn(u, spaceId);
  if (!role) {
    reply.code(404).send({ error: `${what} not found` });
    return null;
  }
  if (RANK[role] < RANK[min]) {
    reply.code(403).send({ error: min === "admin" ? "space administrators only" : "you only have read access to this space" });
    return null;
  }
  return role;
}
