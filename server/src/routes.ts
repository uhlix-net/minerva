import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, promises as fsp } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createSession, destroySession, hashPassword, hashToken, newToken, requireAdmin, requireUser, TOKEN_SCOPES, upsertExternalUser, type SessionUser } from "./auth.js";
import { config } from "./config.js";
import { one, q, tx } from "./db.js";
import { AUTH_KINDS, authSettingsView, resetAuthSettings, saveAuthSettings, type AuthKind } from "./auth-settings.js";
import { authProviders, isConfigured, loaded, runChecks } from "./modules/registry.js";
import type { ModuleContext, PasswordAuthProvider } from "./modules/types.js";
import { copyPage, createPage, pageTree, updatePage, VersionConflict } from "./pages.js";
import { needRole, rbacParams, ROLES, roleSql, spaceOfPage } from "./rbac.js";

const user = (req: unknown) => (req as { user: SessionUser }).user;
const bad = (reply: any, msg: string, code = 400) => reply.code(code).send({ error: msg });

const PREFS = z.object({
  theme: z.string().max(40).optional(),
  width: z.enum(["narrow", "standard", "wide", "full"]).optional(),
  density: z.enum(["compact", "comfortable", "spacious"]).optional(),
  editorMode: z.enum(["visual", "markdown"]).optional(),
});

export async function registerRoutes(app: FastifyInstance, ctx: ModuleContext) {
  // ---- health -------------------------------------------------------------------------
  app.get("/healthz", { logLevel: "warn" }, async () => ({ ok: true }));
  app.get("/readyz", { logLevel: "warn" }, async (req, reply) => {
    try {
      await one("SELECT 1");
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  // ---- meta / auth --------------------------------------------------------------------
  app.get("/api/meta", async () => ({
    siteName: config.siteName,
    version: config.version,
    providers: authProviders(ctx).map((p) => ({
      id: p.id,
      type: p.type,
      label: p.label,
      loginPath: p.type === "redirect" ? p.loginPath : undefined,
    })),
  }));

  app.post("/api/auth/login", async (req, reply) => {
    const b = z.object({ username: z.string().min(1), password: z.string(), provider: z.string().optional() }).safeParse(req.body);
    if (!b.success) return bad(reply, "username and password required");
    const pw = authProviders(ctx).filter((p): p is PasswordAuthProvider => p.type === "password");
    const order = b.data.provider ? pw.filter((p) => p.id === b.data.provider) : pw;
    for (const p of order) {
      try {
        const id = await p.authenticate(b.data.username, b.data.password);
        if (id) {
          const uid = await upsertExternalUser(id);
          const u = await one(`SELECT disabled FROM users WHERE id = $1`, [uid]);
          if (u?.disabled) return bad(reply, "account disabled", 403);
          await createSession(uid, reply);
          return { ok: true };
        }
      } catch (e) {
        req.log.warn(`login via ${p.id} failed: ${(e as Error).message}`);
      }
    }
    return bad(reply, "invalid username or password", 401);
  });

  ctx.loginExternal = async (identity, reply) => {
    const uid = await upsertExternalUser(identity);
    const u = await one(`SELECT disabled FROM users WHERE id = $1`, [uid]);
    if (u?.disabled) throw new Error("account disabled");
    await createSession(uid, reply);
  };

  app.post("/api/auth/logout", async (req, reply) => {
    await destroySession(req, reply);
    return { ok: true };
  });

  app.get("/api/me", { preHandler: requireUser }, async (req) => user(req));

  app.put("/api/me/prefs", { preHandler: requireUser }, async (req, reply) => {
    const p = PREFS.safeParse(req.body);
    if (!p.success) return bad(reply, "invalid preferences");
    const r = await one(`UPDATE users SET prefs = prefs || $2::jsonb WHERE id = $1 RETURNING prefs`, [user(req).id, JSON.stringify(p.data)]);
    return r.prefs;
  });

  app.put("/api/me/password", { preHandler: requireUser }, async (req, reply) => {
    const b = z.object({ current: z.string(), next: z.string().min(5) }).safeParse(req.body);
    if (!b.success) return bad(reply, "new password must be at least 5 characters");
    const u = user(req);
    if (u.auth_source !== "local") return bad(reply, "password is managed by your identity provider");
    const local = authProviders(ctx).find((p) => p.id === "local") as PasswordAuthProvider | undefined;
    if (!local || !(await local.authenticate(u.username, b.data.current))) return bad(reply, "current password is wrong", 403);
    await q(`UPDATE users SET password_hash = $2 WHERE id = $1`, [u.id, await hashPassword(b.data.next)]);
    return { ok: true };
  });

  // ---- API tokens (personal access tokens; managed from a signed-in session only) --------
  app.get("/api/me/tokens", { preHandler: requireUser }, async (req) =>
    q(
      `SELECT id, name, prefix, scopes, created_at, last_used_at, expires_at, (expires_at IS NOT NULL AND expires_at <= now()) AS expired
         FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
      [user(req).id],
    ),
  );

  app.post("/api/me/tokens", { preHandler: requireUser }, async (req, reply) => {
    const b = z
      .object({
        name: z.string().trim().min(1).max(80),
        scopes: z.array(z.enum(TOKEN_SCOPES)).min(1),
        expiresInDays: z.number().int().min(1).max(3650).nullable().default(null),
      })
      .safeParse(req.body);
    if (!b.success) return bad(reply, "name and at least one scope (read, write, spaces) required");
    const uid = user(req).id;
    if ((await one(`SELECT count(*)::int AS n FROM api_tokens WHERE user_id = $1`, [uid])).n >= 25) return bad(reply, "at most 25 tokens per user");
    const token = newToken();
    const expires = b.data.expiresInDays ? new Date(Date.now() + b.data.expiresInDays * 86400_000) : null;
    const t = await one(
      `INSERT INTO api_tokens(user_id, name, prefix, token_hash, scopes, expires_at) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, prefix, scopes, created_at, last_used_at, expires_at`,
      [uid, b.data.name, token.slice(0, 12), hashToken(token), [...new Set(b.data.scopes)], expires],
    );
    return { ...t, token }; // the only time the token itself is shown
  });

  app.delete("/api/me/tokens/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const r = await q(`DELETE FROM api_tokens WHERE id = $1 AND user_id = $2 RETURNING id`, [id, user(req).id]);
    return r.length ? { ok: true } : bad(reply, "token not found", 404);
  });

  // ---- space permissions (space administrators; session only, never via API tokens) -----
  const spaceByKey = async (key: string) => one(`SELECT id, key FROM spaces WHERE key = $1`, [key]);

  app.get("/api/spaces/:key/permissions", { preHandler: requireUser }, async (req, reply) => {
    const sp = await spaceByKey((req.params as { key: string }).key);
    if (!(await needRole(reply, user(req), sp?.id ?? null, "admin", "space"))) return;
    return q(
      `SELECT sp.principal, sp.role, sp.group_name AS "group", u.id AS user_id, u.username, u.display_name
         FROM space_permissions sp LEFT JOIN users u ON u.id = sp.user_id
        WHERE sp.space_id = $1 ORDER BY sp.principal, lower(coalesce(u.display_name, sp.group_name, ''))`,
      [sp!.id],
    );
  });

  app.put("/api/spaces/:key/permissions", { preHandler: requireUser }, async (req, reply) => {
    const b = z
      .object({
        grants: z
          .array(
            z.discriminatedUnion("principal", [
              z.object({ principal: z.literal("authenticated"), role: z.enum(ROLES) }),
              z.object({ principal: z.literal("user"), userId: z.number().int(), role: z.enum(ROLES) }),
              z.object({ principal: z.literal("group"), group: z.string().trim().min(1).max(300), role: z.enum(ROLES) }),
            ]),
          )
          .max(500),
      })
      .safeParse(req.body);
    if (!b.success) return bad(reply, "invalid permissions");
    const sp = await spaceByKey((req.params as { key: string }).key);
    if (!(await needRole(reply, user(req), sp?.id ?? null, "admin", "space"))) return;
    const seen = new Set<string>();
    for (const g of b.data.grants) {
      const k = g.principal === "authenticated" ? "a" : g.principal === "user" ? `u${g.userId}` : `g${g.group.toLowerCase()}`;
      if (seen.has(k)) return bad(reply, "each user, group and 'everyone signed in' can appear once");
      seen.add(k);
    }
    // Replace the whole list. A space administrator cannot remove their own admin access by mistake: global admins are exempt.
    const me = user(req);
    const stays = me.is_admin || b.data.grants.some((g) => g.role === "admin" && (g.principal === "user" ? g.userId === me.id : g.principal === "group" ? (me.groups ?? []).includes(g.group.toLowerCase()) : g.principal === "authenticated"));
    if (!stays) return bad(reply, "this would remove your own administrator access to the space");
    await tx(async (c) => {
      await c.query(`DELETE FROM space_permissions WHERE space_id = $1`, [sp!.id]);
      for (const g of b.data.grants)
        await c.query(`INSERT INTO space_permissions(space_id, principal, user_id, group_name, role) VALUES ($1, $2, $3, $4, $5)`, [
          sp!.id,
          g.principal,
          g.principal === "user" ? g.userId : null,
          g.principal === "group" ? g.group.toLowerCase() : null,
          g.role,
        ]);
    });
    return { ok: true };
  });

  // Pickers for the permissions editor: only people who can administer some space may list users and groups.
  const mayManage = async (u: SessionUser) =>
    u.is_admin || !!(await one(`SELECT 1 FROM space_permissions sp WHERE sp.role = 'admin' AND (sp.user_id = $1 OR sp.group_name = ANY($2::text[]))`, [u.id, u.groups ?? []]));

  app.get("/api/users/search", { preHandler: requireUser }, async (req, reply) => {
    if (!(await mayManage(user(req)))) return bad(reply, "administrators only", 403);
    const term = String((req.query as { q?: string }).q ?? "").trim();
    if (!term) return [];
    return q(
      `SELECT id, username, display_name FROM users WHERE NOT disabled AND (username ILIKE '%' || $1 || '%' OR display_name ILIKE '%' || $1 || '%') ORDER BY display_name LIMIT 10`,
      [term],
    );
  });

  app.get("/api/groups", { preHandler: requireUser }, async (req, reply) => {
    if (!(await mayManage(user(req)))) return bad(reply, "administrators only", 403);
    return (await q(`SELECT DISTINCT g AS name FROM users, unnest(groups) AS g ORDER BY g`)).map((r) => r.name);
  });

  // ---- spaces -------------------------------------------------------------------------
  app.get("/api/spaces", { preHandler: requireUser }, async (req) =>
    q(
      `SELECT * FROM (SELECT s.id, s.key, s.name, s.description, s.color, s.home_page_id,
              (SELECT count(*)::int FROM pages p WHERE p.space_id = s.id) AS page_count,
              (SELECT max(updated_at) FROM pages p WHERE p.space_id = s.id) AS updated_at,
              ${roleSql("s")} AS my_role
         FROM spaces s) x WHERE my_role IS NOT NULL ORDER BY name`,
      rbacParams(user(req)),
    ),
  );

  app.post("/api/spaces", { preHandler: requireUser }, async (req, reply) => {
    const b = z
      .object({
        key: z.string().regex(/^[A-Z][A-Z0-9]{1,15}$/, "key: 2-16 capitals/digits, starting with a letter"),
        name: z.string().min(1).max(100),
        description: z.string().max(500).default(""),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#7a1838"),
      })
      .safeParse(req.body);
    if (!b.success) return bad(reply, b.error.issues[0].message);
    if (await one(`SELECT 1 FROM spaces WHERE key = $1`, [b.data.key])) return bad(reply, "space key already used", 409);
    const s = await one(`INSERT INTO spaces(key, name, description, color, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [
      b.data.key,
      b.data.name,
      b.data.description,
      b.data.color,
      user(req).id,
    ]);
    // New spaces start open to every signed-in user as editors; the creator administers the space.
    await q(`INSERT INTO space_permissions(space_id, principal, role) VALUES ($1, 'authenticated', 'editor')`, [s.id]);
    await q(`INSERT INTO space_permissions(space_id, principal, user_id, role) VALUES ($1, 'user', $2, 'admin')`, [s.id, user(req).id]);
    const home = await createPage(
      { spaceId: s.id, parentId: null, title: b.data.name, bodyMd: `Welcome to **${b.data.name}**.\n\n${b.data.description}` },
      user(req).id,
    );
    await q(`UPDATE spaces SET home_page_id = $2 WHERE id = $1`, [s.id, home]);
    return { key: b.data.key, homePageId: home };
  });

  app.get("/api/spaces/:key", { preHandler: requireUser }, async (req, reply) => {
    const { key } = req.params as { key: string };
    const s = await one(`SELECT id, key, name, description, color, home_page_id, ${roleSql("s")} AS my_role FROM spaces s WHERE key = $4`, [
      ...rbacParams(user(req)),
      key,
    ]);
    if (!s || !s.my_role) return bad(reply, "space not found", 404);
    return { ...s, tree: await pageTree(s.id) };
  });

  app.put("/api/spaces/:key", { preHandler: requireUser }, async (req, reply) => {
    const { key } = req.params as { key: string };
    const b = z
      .object({ name: z.string().min(1).max(100), description: z.string().max(500), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
      .partial()
      .safeParse(req.body);
    if (!b.success) return bad(reply, "invalid space");
    const sp = await one(`SELECT id FROM spaces WHERE key = $1`, [key]);
    if (!(await needRole(reply, user(req), sp?.id ?? null, "admin", "space"))) return;
    await q(`UPDATE spaces SET name = coalesce($2, name), description = coalesce($3, description), color = coalesce($4, color) WHERE key = $1`, [
      key,
      b.data.name ?? null,
      b.data.description ?? null,
      b.data.color ?? null,
    ]);
    return { ok: true };
  });

  // Deletes the space, all of its pages (with their history) and the attachments uploaded to those pages.
  app.delete("/api/spaces/:key", { preHandler: requireAdmin }, async (req, reply) => {
    const { key } = req.params as { key: string };
    const files = await tx(async (c) => {
      const s = (await c.query(`SELECT id FROM spaces WHERE key = $1`, [key])).rows[0];
      if (!s) return null;
      const att = await c.query(
        `DELETE FROM attachments WHERE page_id IN (SELECT id FROM pages WHERE space_id = $1) RETURNING path`,
        [s.id],
      );
      await c.query(`DELETE FROM spaces WHERE id = $1`, [s.id]);
      return att.rows.map((r) => r.path as string);
    });
    if (!files) return bad(reply, "space not found", 404);
    for (const f of files) await fsp.rm(path.join(attDir, f), { force: true }).catch(() => {});
    return { ok: true, attachments: files.length };
  });

  // ---- pages --------------------------------------------------------------------------
  app.get("/api/pages/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await one(
      `SELECT p.id, p.space_id, s.key AS space_key, s.name AS space_name, p.parent_id, p.title, p.body, p.body_md, p.version,
              p.created_at, p.updated_at, cu.display_name AS created_by, uu.display_name AS updated_by
         FROM pages p JOIN spaces s ON s.id = p.space_id
         LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users uu ON uu.id = p.updated_by
        WHERE p.id = $1`,
      [id],
    );
    if (!p) return bad(reply, "page not found", 404);
    const myRole = await needRole(reply, user(req), p.space_id, "viewer");
    if (!myRole) return;
    const ancestors = await q(
      `WITH RECURSIVE a(id, parent_id, title, depth) AS (
         SELECT id, parent_id, title, 0 FROM pages WHERE id = $1
         UNION ALL SELECT p.id, p.parent_id, p.title, a.depth + 1 FROM pages p JOIN a ON p.id = a.parent_id)
       SELECT id, title FROM a WHERE depth > 0 ORDER BY depth DESC`,
      [id],
    );
    const children = await q(`SELECT id, title FROM pages WHERE parent_id = $1 ORDER BY position, title`, [id]);
    const uid = user(req).id;
    // ?view=1 (the page view, not the editor) records the visit for the sidebar's Recent list.
    if ((req.query as { view?: string }).view === "1")
      await q(
        `INSERT INTO page_views(user_id, page_id) VALUES ($1, $2) ON CONFLICT (user_id, page_id) DO UPDATE SET viewed_at = now()`,
        [uid, id],
      );
    const starred = !!(await one(`SELECT 1 FROM page_stars WHERE user_id = $1 AND page_id = $2`, [uid, id]));
    return { ...p, ancestors, children, starred, my_role: myRole };
  });

  // ---- stars / recently viewed (per user) ---------------------------------------------
  app.put("/api/pages/:id/star", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "viewer"))) return;
    await q(`INSERT INTO page_stars(user_id, page_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [user(req).id, id]);
    return { starred: true };
  });

  app.delete("/api/pages/:id/star", { preHandler: requireUser }, async (req) => {
    await q(`DELETE FROM page_stars WHERE user_id = $1 AND page_id = $2`, [user(req).id, Number((req.params as { id: string }).id)]);
    return { starred: false };
  });

  app.get("/api/me/stars", { preHandler: requireUser }, async (req) =>
    q(
      `SELECT p.id, p.title, s.key AS space_key, s.name AS space_name, s.color AS space_color
         FROM page_stars st JOIN pages p ON p.id = st.page_id JOIN spaces s ON s.id = p.space_id
        WHERE st.user_id = $1 AND ${roleSql("s")} IS NOT NULL ORDER BY lower(p.title)`,
      rbacParams(user(req)),
    ),
  );

  app.get("/api/me/recent", { preHandler: requireUser }, async (req) =>
    q(
      `SELECT p.id, p.title, s.key AS space_key, s.name AS space_name, s.color AS space_color, v.viewed_at
         FROM page_views v JOIN pages p ON p.id = v.page_id JOIN spaces s ON s.id = p.space_id
        WHERE v.user_id = $1 AND ${roleSql("s")} IS NOT NULL ORDER BY v.viewed_at DESC LIMIT 10`,
      rbacParams(user(req)),
    ),
  );

  app.post("/api/pages/:id/copy", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ title: z.string().trim().min(1).max(255), includeChildren: z.boolean().default(false) }).safeParse(req.body);
    if (!b.success) return bad(reply, "title required");
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "editor"))) return;
    const newId = await copyPage(id, b.data.title, b.data.includeChildren, user(req).id);
    return newId ? { id: newId } : bad(reply, "page not found", 404);
  });

  app.post("/api/pages", { preHandler: requireUser }, async (req, reply) => {
    const b = z
      .object({ space: z.string(), parentId: z.number().int().nullable().default(null), title: z.string().min(1).max(255) })
      .safeParse(req.body);
    if (!b.success) return bad(reply, "space and title required");
    const s = await one(`SELECT id FROM spaces WHERE key = $1`, [b.data.space]);
    if (!(await needRole(reply, user(req), s?.id ?? null, "editor", "space"))) return;
    if (b.data.parentId && !(await one(`SELECT 1 FROM pages WHERE id = $1 AND space_id = $2`, [b.data.parentId, s.id])))
      return bad(reply, "parent page not in this space");
    const id = await createPage({ spaceId: s.id, parentId: b.data.parentId, title: b.data.title, bodyMd: "" }, user(req).id);
    return { id };
  });

  app.put("/api/pages/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z
      .object({
        title: z.string().min(1).max(255),
        body: z.any().nullable(),
        bodyMd: z.string().nullable(),
        bodyText: z.string().max(2_000_000).optional(),
        version: z.number().int(),
      })
      .safeParse(req.body);
    if (!b.success) return bad(reply, "invalid page");
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "editor"))) return;
    try {
      return await updatePage(id, b.data, user(req).id);
    } catch (e) {
      if (e instanceof VersionConflict) return bad(reply, `Someone else saved this page first (${e.message}). Reload to see their changes.`, 409);
      if ((e as Error).message === "not found") return bad(reply, "page not found", 404);
      throw e;
    }
  });

  app.delete("/api/pages/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await one(`SELECT p.id, s.home_page_id FROM pages p JOIN spaces s ON s.id = p.space_id WHERE p.id = $1`, [id]);
    if (!p) return bad(reply, "page not found", 404);
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "editor"))) return;
    if (p.home_page_id === id) return bad(reply, "the space home page cannot be deleted");
    await q(`DELETE FROM pages WHERE id = $1`, [id]);
    return { ok: true };
  });

  app.post("/api/pages/:id/move", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ parentId: z.number().int().nullable(), position: z.number().int().min(0) }).safeParse(req.body);
    if (!b.success) return bad(reply, "parentId and position required");
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "editor"))) return;
    return tx(async (c) => {
      const p = (await c.query(`SELECT space_id FROM pages WHERE id = $1`, [id])).rows[0];
      if (!p) return bad(reply, "page not found", 404);
      if (b.data.parentId !== null && !(await c.query(`SELECT 1 FROM pages WHERE id = $1 AND space_id = $2`, [b.data.parentId, p.space_id])).rowCount)
        return bad(reply, "parent page not in this space");
      if (b.data.parentId !== null) {
        const cyc = await c.query(
          `WITH RECURSIVE a(id, parent_id) AS (SELECT id, parent_id FROM pages WHERE id = $1
             UNION ALL SELECT p.id, p.parent_id FROM pages p JOIN a ON p.id = a.parent_id)
           SELECT 1 FROM a WHERE id = $2`,
          [b.data.parentId, id],
        );
        if (cyc.rowCount) return bad(reply, "cannot move a page under itself");
      }
      const sib = (
        await c.query(`SELECT id FROM pages WHERE space_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND id <> $3 ORDER BY position, title`, [
          p.space_id,
          b.data.parentId,
          id,
        ])
      ).rows.map((r) => r.id as number);
      sib.splice(Math.min(b.data.position, sib.length), 0, id);
      await c.query(`UPDATE pages SET parent_id = $2 WHERE id = $1`, [id, b.data.parentId]);
      for (let i = 0; i < sib.length; i++) await c.query(`UPDATE pages SET position = $2 WHERE id = $1`, [sib[i], i]);
      return { ok: true };
    });
  });

  app.get("/api/pages/:id/versions", { preHandler: requireUser }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!(await needRole(reply, user(req), await spaceOfPage(id), "viewer"))) return;
    return q(
      `SELECT v.version, v.title, v.created_at, u.display_name AS updated_by
         FROM page_versions v LEFT JOIN users u ON u.id = v.updated_by WHERE v.page_id = $1 ORDER BY v.version DESC`,
      [id],
    );
  });

  app.get("/api/pages/:id/versions/:v", { preHandler: requireUser }, async (req, reply) => {
    const { id, v } = req.params as { id: string; v: string };
    if (!(await needRole(reply, user(req), await spaceOfPage(Number(id)), "viewer"))) return;
    const r = await one(
      `SELECT v.version, v.title, v.body, v.body_md, v.created_at, u.display_name AS updated_by
         FROM page_versions v LEFT JOIN users u ON u.id = v.updated_by WHERE v.page_id = $1 AND v.version = $2`,
      [Number(id), Number(v)],
    );
    return r ?? bad(reply, "version not found", 404);
  });

  // ---- search / recent ----------------------------------------------------------------
  app.get("/api/search", { preHandler: requireUser }, async (req) => {
    const who = rbacParams(user(req));
    const term = String((req.query as { q?: string }).q ?? "").trim();
    if (!term) return [];
    return q(
      `SELECT p.id, p.title, s.key AS space_key, s.name AS space_name, p.updated_at,
              ts_headline('english', p.body_text, websearch_to_tsquery('english', $4),
                          'MaxWords=30, MinWords=10, StartSel=<mark>, StopSel=</mark>') AS snippet
         FROM pages p JOIN spaces s ON s.id = p.space_id
        WHERE (p.search @@ websearch_to_tsquery('english', $4) OR p.title ILIKE '%' || $4 || '%') AND ${roleSql("s")} IS NOT NULL
        ORDER BY ts_rank(p.search, websearch_to_tsquery('english', $4)) DESC, p.updated_at DESC
        LIMIT 30`,
      [...who, term],
    );
  });

  app.get("/api/recent", { preHandler: requireUser }, async (req) =>
    q(
      `SELECT p.id, p.title, s.key AS space_key, s.name AS space_name, s.color AS space_color, p.updated_at, u.display_name AS updated_by
         FROM pages p JOIN spaces s ON s.id = p.space_id LEFT JOIN users u ON u.id = p.updated_by
        WHERE ${roleSql("s")} IS NOT NULL
        ORDER BY p.updated_at DESC LIMIT 20`,
      rbacParams(user(req)),
    ),
  );

  // ---- attachments --------------------------------------------------------------------
  const attDir = path.resolve(config.dataDir, "attachments");
  app.post("/api/attachments", { preHandler: requireUser }, async (req, reply) => {
    const file = await req.file();
    if (!file) return bad(reply, "no file");
    const pageId = Number((file.fields.pageId as any)?.value) || null;
    if (pageId) {
      if (!(await needRole(reply, user(req), await spaceOfPage(pageId), "editor"))) return;
    } else if (!user(req).is_admin) return bad(reply, "pageId required (send it before the file in the form)");
    const month = new Date().toISOString().slice(0, 7);
    await fsp.mkdir(path.join(attDir, month), { recursive: true });
    const safe = path.basename(file.filename).replace(/[^\w.\-]+/g, "_").slice(-100) || "file";
    const rel = path.join(month, `${randomBytes(8).toString("hex")}-${safe}`);
    await pipeline(file.file, createWriteStream(path.join(attDir, rel)));
    if (file.file.truncated) {
      await fsp.rm(path.join(attDir, rel));
      return bad(reply, "file too large", 413);
    }
    const size = (await fsp.stat(path.join(attDir, rel))).size;
    const r = await one(
      `INSERT INTO attachments(page_id, filename, mime, size, path, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [pageId, safe, file.mimetype, size, rel, user(req).id],
    );
    return { id: r.id, url: `/api/attachments/${r.id}/${encodeURIComponent(safe)}` };
  });

  app.get("/api/attachments/:id/*", { preHandler: requireUser }, async (req, reply) => {
    const a = await one(`SELECT filename, mime, path, page_id, created_by FROM attachments WHERE id = $1`, [Number((req.params as { id: string }).id)]);
    if (!a) return bad(reply, "not found", 404);
    // Access follows the space of the page the file was uploaded to; a file whose page is gone is for its uploader and administrators.
    const u = user(req);
    if (a.page_id) {
      if (!(await needRole(reply, u, await spaceOfPage(a.page_id), "viewer", "attachment"))) return;
    } else if (!u.is_admin && a.created_by !== u.id) return bad(reply, "not found", 404);
    const inline = /^image\/(png|jpe?g|gif|webp)$/.test(a.mime);
    reply
      .header("Content-Type", inline ? a.mime : "application/octet-stream")
      .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${a.filename}"`)
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("Cache-Control", "private, max-age=86400");
    return reply.send(createReadStream(path.join(attDir, a.path)));
  });

  // ---- admin --------------------------------------------------------------------------
  app.get("/api/admin/users", { preHandler: requireAdmin }, async () =>
    q(`SELECT id, username, display_name, email, auth_source, is_admin, disabled, created_at, last_login, groups FROM users ORDER BY username`),
  );

  app.post("/api/admin/users", { preHandler: requireAdmin }, async (req, reply) => {
    const b = z
      .object({
        username: z.string().regex(/^[\w.@-]{2,64}$/),
        displayName: z.string().min(1).max(100),
        email: z.string().email().optional().or(z.literal("")),
        password: z.string().min(5),
        isAdmin: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!b.success) return bad(reply, b.error.issues[0].message);
    if (await one(`SELECT 1 FROM users WHERE lower(username) = lower($1)`, [b.data.username])) return bad(reply, "username taken", 409);
    const r = await one(
      `INSERT INTO users(username, display_name, email, password_hash, auth_source, is_admin) VALUES ($1, $2, $3, $4, 'local', $5) RETURNING id`,
      [b.data.username, b.data.displayName, b.data.email || null, await hashPassword(b.data.password), b.data.isAdmin],
    );
    return { id: r.id };
  });

  // The built-in local administrator (created at first start) always keeps site admin.
  const isBuiltin = (u: { auth_source: string; username: string }) => u.auth_source === "local" && u.username.toLowerCase() === config.bootstrapAdmin.username.toLowerCase();

  // Refuse changes that would leave nobody able to administer the site.
  const lastAdmin = async (id: number) =>
    !(await one(`SELECT 1 FROM users WHERE is_admin AND NOT disabled AND id <> $1`, [id]));

  app.get("/api/admin/users/:id", { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const u = await one(
      `SELECT id, username, display_name, email, auth_source, is_admin, admin_manual, admin_idp, disabled, created_at, last_login, groups FROM users WHERE id = $1`,
      [id],
    );
    if (!u) return bad(reply, "user not found", 404);
    u.builtin = isBuiltin(u);
    const [sessions, tokens, spaces] = await Promise.all([
      q(`SELECT created_at, expires_at FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY created_at DESC`, [id]),
      q(
        `SELECT id, name, prefix, scopes, created_at, last_used_at, expires_at, (expires_at IS NOT NULL AND expires_at <= now()) AS expired
           FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
        [id],
      ),
      // The role this person has in every space, as the permission rules resolve it (null: cannot see it).
      q(
        `SELECT * FROM (SELECT s.key, s.name, ${roleSql("s")} AS role FROM spaces s) x ORDER BY (role IS NULL), name`,
        [u.id, u.groups ?? [], u.is_admin],
      ),
    ]);
    return { ...u, sessions, tokens, spaces };
  });

  app.put("/api/admin/users/:id", { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z
      .object({
        isAdmin: z.boolean(),
        disabled: z.boolean(),
        password: z.string().min(5),
        displayName: z.string().trim().min(1).max(100),
        email: z.string().email().or(z.literal("")),
      })
      .partial()
      .safeParse(req.body);
    if (!b.success) return bad(reply, "invalid update");
    const t = await one(`SELECT username, auth_source, is_admin, admin_idp, disabled FROM users WHERE id = $1`, [id]);
    if (!t) return bad(reply, "user not found", 404);
    if (b.data.isAdmin !== undefined && isBuiltin(t)) return bad(reply, "the built-in administrator always keeps site admin");
    if (b.data.isAdmin === false && t.auth_source !== "local" && t.admin_idp) return bad(reply, "admin comes from an identity provider group: remove the person from that group");
    if (id === user(req).id && (b.data.isAdmin === false || b.data.disabled)) return bad(reply, "you cannot demote or disable yourself");
    if (t.is_admin && !t.disabled && (b.data.isAdmin === false || b.data.disabled) && (await lastAdmin(id)))
      return bad(reply, "this is the last active administrator");
    if ((b.data.displayName !== undefined || b.data.email !== undefined) && t.auth_source !== "local")
      return bad(reply, "name and email of single sign-on users come from the identity provider");
    if (b.data.isAdmin !== undefined) {
      if (t.auth_source === "local") await q(`UPDATE users SET is_admin = $2 WHERE id = $1`, [id, b.data.isAdmin]);
      else await q(`UPDATE users SET admin_manual = $2, is_admin = ($2 OR admin_idp) WHERE id = $1`, [id, b.data.isAdmin]);
    }
    if (b.data.displayName !== undefined) await q(`UPDATE users SET display_name = $2 WHERE id = $1`, [id, b.data.displayName]);
    if (b.data.email !== undefined) await q(`UPDATE users SET email = $2 WHERE id = $1`, [id, b.data.email || null]);
    if (b.data.disabled !== undefined) {
      await q(`UPDATE users SET disabled = $2 WHERE id = $1`, [id, b.data.disabled]);
      if (b.data.disabled) await q(`DELETE FROM sessions WHERE user_id = $1`, [id]);
    }
    if (b.data.password) {
      await q(`UPDATE users SET password_hash = $2 WHERE id = $1 AND auth_source = 'local'`, [id, await hashPassword(b.data.password)]);
      await q(`DELETE FROM sessions WHERE user_id = $1`, [id]); // a reset signs the person out everywhere
    }
    return { ok: true };
  });

  // Sign a user out everywhere (their API tokens are separate).
  app.post("/api/admin/users/:id/signout", { preHandler: requireAdmin }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await q(`DELETE FROM sessions WHERE user_id = $1 RETURNING 1`, [id]);
    return { ok: true, sessions: r.length };
  });

  app.delete("/api/admin/users/:id/tokens", { preHandler: requireAdmin }, async (req) => {
    const r = await q(`DELETE FROM api_tokens WHERE user_id = $1 RETURNING 1`, [Number((req.params as { id: string }).id)]);
    return { ok: true, tokens: r.length };
  });

  app.delete("/api/admin/users/:id/tokens/:tid", { preHandler: requireAdmin }, async (req, reply) => {
    const { id, tid } = req.params as { id: string; tid: string };
    const r = await q(`DELETE FROM api_tokens WHERE id = $1 AND user_id = $2 RETURNING 1`, [Number(tid), Number(id)]);
    return r.length ? { ok: true } : bad(reply, "token not found", 404);
  });

  // Delete a person. Pages, versions and files they created are kept (their author becomes blank); their sessions,
  // tokens, stars, history and space grants go with them. A single sign-on user who signs in again gets a fresh account.
  app.delete("/api/admin/users/:id", { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const t = await one(`SELECT username, auth_source, is_admin, disabled FROM users WHERE id = $1`, [id]);
    if (!t) return bad(reply, "user not found", 404);
    if (id === user(req).id) return bad(reply, "you cannot delete yourself");
    if (isBuiltin(t)) return bad(reply, "the built-in administrator cannot be deleted");
    if (t.is_admin && !t.disabled && (await lastAdmin(id))) return bad(reply, "this is the last active administrator");
    await q(`DELETE FROM users WHERE id = $1`, [id]);
    return { ok: true };
  });

  app.get("/api/admin/modules", { preHandler: requireAdmin }, async () =>
    loaded.map((l) => ({
      id: l.module.id,
      name: l.module.name,
      description: l.module.description,
      kind: l.module.kind,
      enabled: l.enabled,
      configured: isConfigured(l, ctx),
      source: l.source,
      checks: (l.module.checks ?? []).length,
    })),
  );

  app.get("/api/admin/checks", { preHandler: requireAdmin }, async () => runChecks(ctx, { withDb: true }));

  // ---- authentication settings (Settings > Authentication) ----------------------------
  // Group lists: an array, or text with one group per line (LDAP DNs contain commas).
  const groupList = z
    .union([z.array(z.string().max(500)).max(100), z.string().max(20000)])
    .transform((v) => (Array.isArray(v) ? v : v.split(/\r?\n/)).map((s) => s.trim()).filter(Boolean));
  const url = z.string().trim().max(500);
  const text = z.string().trim().max(500);
  const AUTH_SCHEMAS = {
    oidc: z
      .object({
        enabled: z.boolean(),
        issuer: url.refine((v) => !v || /^https?:\/\//.test(v), "issuer must be an http(s) URL"),
        clientId: text,
        clientSecret: z.string().max(500),
        displayName: text.min(1, "button label required"),
        scopes: text.min(1, "scopes required"),
        usernameClaim: text.min(1),
        groupsClaim: text.min(1),
        adminGroups: groupList,
        allowedGroups: groupList,
      })
      .partial(),
    ldap: z
      .object({
        enabled: z.boolean(),
        url: url.refine((v) => !v || /^ldaps?:\/\//.test(v), "URL must start with ldap:// or ldaps://"),
        bindDn: text,
        bindPassword: z.string().max(500),
        userBase: text,
        userFilter: text.refine((v) => !v || v.includes("{{username}}"), "filter must contain {{username}}"),
        usernameAttr: text.min(1),
        displayNameAttr: text.min(1),
        emailAttr: text.min(1),
        adminGroups: groupList,
        allowedGroups: groupList,
        displayName: text.min(1, "label required"),
        caFile: text,
      })
      .partial(),
  };
  const kindOf = (req: unknown) => (req as { params: { kind: string } }).params.kind as AuthKind;
  const CHECK_ID = { oidc: "oidc-discovery", ldap: "ldap-bind" } as const;

  app.get("/api/admin/auth", { preHandler: requireAdmin }, async () => ({
    oidc: { ...authSettingsView("oidc"), redirectUri: `${config.baseUrl}/api/auth/oidc/callback` },
    ldap: authSettingsView("ldap"),
    modules: Object.fromEntries(
      AUTH_KINDS.map((k) => {
        const l = loaded.find((m) => m.module.id === `auth-${k}`);
        return [k, { loaded: Boolean(l?.enabled), active: l ? isConfigured(l, ctx) : false }];
      }),
    ),
  }));

  app.put("/api/admin/auth/:kind", { preHandler: requireAdmin }, async (req, reply) => {
    const kind = kindOf(req);
    if (!AUTH_KINDS.includes(kind)) return bad(reply, "unknown provider", 404);
    const b = AUTH_SCHEMAS[kind].safeParse(req.body);
    if (!b.success) return bad(reply, b.error.issues[0].message);
    await saveAuthSettings(kind, b.data);
    req.log.info(`auth settings for ${kind} changed by ${user(req).username}`);
    return authSettingsView(kind);
  });

  app.delete("/api/admin/auth/:kind", { preHandler: requireAdmin }, async (req, reply) => {
    const kind = kindOf(req);
    if (!AUTH_KINDS.includes(kind)) return bad(reply, "unknown provider", 404);
    await resetAuthSettings(kind);
    req.log.info(`auth settings for ${kind} reset to environment by ${user(req).username}`);
    return authSettingsView(kind);
  });

  /** Connection test with the saved settings; for LDAP, optionally a test sign-in. */
  app.post("/api/admin/auth/:kind/test", { preHandler: requireAdmin }, async (req, reply) => {
    const kind = kindOf(req);
    if (!AUTH_KINDS.includes(kind)) return bad(reply, "unknown provider", 404);
    const l = loaded.find((m) => m.module.id === `auth-${kind}`);
    const check = l?.module.checks?.find((c) => c.id === CHECK_ID[kind]);
    if (!l?.enabled || !check) return { status: "fail", detail: `Module auth-${kind} is not loaded (MINERVA_MODULES).` };
    let result;
    try {
      result = await check.run(ctx);
    } catch (e) {
      result = { status: "fail", detail: (e as Error).message };
    }
    const b = z.object({ username: z.string().min(1), password: z.string().min(1) }).safeParse(req.body);
    if (kind === "ldap" && b.success && result.status === "ok") {
      const p = l.module.authProvider!(ctx) as PasswordAuthProvider;
      try {
        const id = await p.authenticate(b.data.username, b.data.password);
        result = id
          ? { status: "ok", detail: `${result.detail} Signed in as ${id.username} (${id.displayName})${id.isAdmin ? ", admin" : ""}.` }
          : { status: "fail", detail: `${result.detail} Sign-in failed: wrong password, user not found, or not in an allowed group.` };
      } catch (e) {
        result = { status: "fail", detail: `Sign-in error: ${(e as Error).message}` };
      }
    }
    return result;
  });
}
