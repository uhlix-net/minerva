import { hash } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "./config.js";
import { one, q } from "./db.js";
import type { ExternalIdentity } from "./modules/types.js";

export const SESSION_COOKIE = "minerva_session";

export interface SessionUser {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  is_admin: boolean;
  auth_source: string;
  prefs: Record<string, unknown>;
  /** Directory / SSO groups from the last sign-in (lower case). */
  groups: string[];
  /** Set when the request was authenticated with a personal access token (API) instead of a session. */
  token?: { id: number; scopes: string[] };
}

/** API token scopes: read = GET; write = read + create/edit/delete pages, attachments, stars, edit spaces; spaces = read + create spaces. */
export const TOKEN_SCOPES = ["read", "write", "spaces"] as const;
export const TOKEN_PREFIX = "mnv_";
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => TOKEN_PREFIX + randomBytes(32).toString("base64url");
const bearerOf = (req: FastifyRequest) => /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? "")?.[1];
export const hasBearer = (req: FastifyRequest) => /^Bearer\s/i.test(req.headers.authorization ?? "");

export const hashPassword = (pw: string) => hash(pw, { algorithm: 2 /* argon2id */ });

export async function createSession(userId: number, reply: FastifyReply) {
  const id = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  await q(`INSERT INTO sessions(id, user_id, expires_at) VALUES ($1, $2, $3)`, [id, userId, expires]);
  await q(`UPDATE users SET last_login = now() WHERE id = $1`, [userId]);
  reply.setCookie(SESSION_COOKIE, id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: config.baseUrl.startsWith("https"),
    signed: true,
    expires,
  });
}

export async function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const sid = sessionId(req);
  if (sid) await q(`DELETE FROM sessions WHERE id = $1`, [sid]);
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

function sessionId(req: FastifyRequest): string | undefined {
  const raw = req.cookies[SESSION_COOKIE];
  if (!raw) return undefined;
  const u = req.unsignCookie(raw);
  return u.valid ? (u.value ?? undefined) : undefined;
}

export async function currentUser(req: FastifyRequest): Promise<SessionUser | undefined> {
  // A Bearer header means API-token authentication ONLY: a bad token is a 401, never a fall-back to the cookie.
  if (hasBearer(req)) {
    const tok = bearerOf(req);
    if (!tok || !tok.startsWith(TOKEN_PREFIX)) return undefined;
    const r = await one(
      `SELECT t.id AS token_id, t.scopes, u.id, u.username, u.display_name, u.email, u.is_admin, u.auth_source, u.prefs, u.groups
         FROM api_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1 AND (t.expires_at IS NULL OR t.expires_at > now()) AND NOT u.disabled`,
      [hashToken(tok)],
    );
    if (!r) return undefined;
    await q(`UPDATE api_tokens SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, [r.token_id]);
    const { token_id, scopes, ...u } = r;
    return { ...u, token: { id: token_id, scopes } } as SessionUser;
  }
  const sid = sessionId(req);
  if (!sid) return undefined;
  return one<SessionUser>(
    `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.auth_source, u.prefs, u.groups
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now() AND NOT u.disabled`,
    [sid],
  );
}

/** Routes an API token can never call, whatever its scopes (no minting tokens, no password or preference changes, no administration). */
const SESSION_ONLY = ["/api/admin", "/api/me/tokens", "/api/me/password", "/api/me/prefs", "/api/auth", "/api/users", "/api/groups"];

/** Why this token may not make this request, or undefined if it may. */
function tokenDenied(req: FastifyRequest, scopes: string[]): string | undefined {
  const url = (req.routeOptions?.url ?? req.url.split("?")[0]) as string;
  // changing who can access a space (the permissions endpoints) is never available to a token
  if (SESSION_ONLY.some((p) => url === p || url.startsWith(p + "/")) || url.endsWith("/permissions")) return "not available to API tokens";
  if (req.method === "GET" || req.method === "HEAD") return scopes.length ? undefined : "token has no scopes";
  if (req.method === "POST" && url === "/api/spaces") return scopes.includes("spaces") ? undefined : "token needs the 'spaces' scope";
  return scopes.includes("write") ? undefined : "token needs the 'write' scope";
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const u = await currentUser(req);
  if (!u) return reply.code(401).send({ error: hasBearer(req) ? "invalid or expired API token" : "not signed in" });
  if (u.token) {
    const why = tokenDenied(req, u.token.scopes);
    if (why) return reply.code(403).send({ error: why });
  }
  (req as any).user = u;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const u = await currentUser(req);
  if (!u) return reply.code(401).send({ error: hasBearer(req) ? "invalid or expired API token" : "not signed in" });
  if (u.token) return reply.code(403).send({ error: "not available to API tokens" });
  if (!u.is_admin) return reply.code(403).send({ error: "administrators only" });
  (req as any).user = u;
}

/**
 * Find or create the local user row for an external identity. External users are keyed by
 * (auth_source, external_id); admin rights follow the identity provider's groups on every login.
 */
export async function upsertExternalUser(id: ExternalIdentity): Promise<number> {
  if (id.source === "local") return Number(id.externalId);
  const existing = await one(`SELECT id FROM users WHERE auth_source = $1 AND external_id = $2`, [id.source, id.externalId]);
  if (existing) {
    await q(`UPDATE users SET display_name = $2, email = $3, admin_idp = $4, is_admin = ($4 OR admin_manual), groups = $5 WHERE id = $1`, [
      existing.id,
      id.displayName,
      id.email ?? null,
      id.isAdmin,
      id.groups ?? [],
    ]);
    return existing.id;
  }
  // Usernames are unique across sources; suffix the source if the name is taken.
  let username = id.username;
  if (await one(`SELECT 1 FROM users WHERE lower(username) = lower($1)`, [username])) username = `${id.username}@${id.source}`;
  const r = await one(
    `INSERT INTO users(username, display_name, email, auth_source, external_id, is_admin, admin_idp, groups)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $7) RETURNING id`,
    [username, id.displayName, id.email ?? null, id.source, id.externalId, id.isAdmin, id.groups ?? []],
  );
  return r.id;
}

/** Create the default admin account when the database has no users. */
export async function bootstrapAdmin(log: (m: string) => void) {
  const n = await one(`SELECT count(*)::int AS n FROM users`);
  if (n.n > 0) return;
  const { username, password } = config.bootstrapAdmin;
  await q(`INSERT INTO users(username, display_name, password_hash, auth_source, is_admin) VALUES ($1, $2, $3, 'local', true)`, [
    username,
    "Administrator",
    await hashPassword(password),
  ]);
  log(`created default admin account '${username}'`);
}
