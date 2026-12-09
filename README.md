<p align="center"><img src="assets/minerva-mark.png" width="120" alt="Minerva"></p>

# Minerva

A modular, self-hosted knowledge base in the spirit of Confluence: spaces, a page tree, a
word-processor editor with a Markdown source view, page history, search, diagrams, themes and
single sign-on. Runs on Kubernetes from one container plus PostgreSQL.

## Features

- **Spaces and page trees** with drag-and-drop reordering, breadcrumbs, child pages.
- **Editor**: headings, colors, highlight, alignment, lists, task lists, tables, images, code blocks
  with highlighting, Mermaid diagrams. Switch to **Markdown** at any time (`Visual` / `Markdown`).
- **Page elements** (toolbar *Insert…* menu), each with a markdown form:

  | Element | Markdown |
  |---|---|
  | Table of contents (live list of the page's headings) | `{{toc}}` on its own line |
  | Child pages list | `{{children}}` on its own line |
  | Panel: note, tip, important, warning, caution | GitHub alerts: `> [!WARNING]` then `> text` lines (`INFO` = note, `DANGER` = caution) |
  | Expand section (collapsed when reading) | `<details>`, `<summary>Title</summary>`, blank line, body, blank line, `</details>` |
  | Status label (grey, blue, green, yellow, red, purple) | `{{status:green:Done}}`, also inside table cells |
- **History**: every publish is a version; view and restore old versions. Optimistic locking stops
  silent overwrites.
- **Search**: PostgreSQL full-text search with highlighted snippets.
- **Print** any page (printer button or Ctrl+P): just the content, in light colours, expand sections opened.
- **Themes**: Daylight, Midnight, Rosewood, Nord, Solarized, High contrast.
  **Page width** (Narrow, Standard, Wide, Full width) and **spacing** (Compact, Comfortable,
  Spacious) per user, under **Preferences** in the account menu.
- **Authentication**: internal accounts (argon2id), OpenID Connect (Authentik, Keycloak, Entra ID, ...),
  LDAP / Active Directory. Admin rights can follow IdP groups. Administrators configure OIDC and LDAP in
  the web UI under **Settings → Authentication** (with a connection test and an LDAP test sign-in);
  values saved there are stored in the database and override the Helm values / environment.
- **Help → User Guide** shows every markdown option and page element, with the markdown next to
  the rendered result.
- **Permissions**: per-space roles (Viewer, Editor, Space admin) for people, SSO/LDAP groups or everyone signed in; spaces you have no
  role in are invisible (lists, search, Recent) and API tokens never exceed their owner's role.
- **API tokens**: create personal access tokens (Preferences) with `read`, `write` and `spaces` scopes and an expiry, and use
  `Authorization: Bearer ...` to read and edit pages and create spaces from scripts. Help → User Guide → API has the curl examples.
- **Modules**: auth providers, environment checks and features are modules; third-party modules load
  from `MINERVA_PLUGIN_DIR`.
- **Install checks**: the Helm chart refuses to install when the StorageClass, TLS secret or referenced
  secrets are missing, and a pre-install Job checks DNS, the certificate (host name, expiry) and the
  IdP/LDAP before anything changes. The same checks run under *Settings → System Status*.

## Screenshots

| | |
|---|---|
| ![Reading a runbook in the Rosewood theme](docs/screenshots/page-rosewood.png) | ![Home: spaces and recently updated pages](docs/screenshots/home.png) |
| Reading a page (Rosewood theme) | Home: spaces and recent pages |
| ![Mermaid diagram and status labels in the Daylight theme](docs/screenshots/diagram-daylight.png) | ![Visual editor in the Midnight theme](docs/screenshots/editor-midnight.png) |
| Diagrams and status labels (Daylight) | Visual editor (Midnight) |
| ![Page history](docs/screenshots/history.png) | ![User Guide: panels](docs/screenshots/user-guide.png) |
| Page history | Built-in User Guide |

The screenshots use made-up demo content.

## Install with Helm

```bash
kubectl create namespace minerva
kubectl -n minerva create secret tls minerva-tls --cert=tls.crt --key=tls.key
# chart: minerva-<version>.tgz from https://github.com/uhlix-net/minerva/releases
helm install minerva https://github.com/uhlix-net/minerva/releases/download/v0.3.3/minerva-0.3.3.tgz \
  --namespace minerva \
  --set baseUrl=https://wiki.example.com \
  --set ingress.tls.secretName=minerva-tls
```

The first start creates the administrator `admin` / `admin` (`admin.*` values). See
[`charts/minerva/values.yaml`](charts/minerva/values.yaml) for OIDC, LDAP, storage and resources.
OIDC and LDAP can also be set later in the web UI (*Settings → Authentication*).

## Development

```bash
npm install
podman run -d --name minerva-pg -e POSTGRES_USER=minerva -e POSTGRES_PASSWORD=minerva -p 5432:5432 postgres:16
npm run dev:server   # API on :8080
npm run dev:web      # UI on :5173 (proxies /api)
```

Layout: `server/` (Fastify, TypeScript), `web/` (React, TipTap), `charts/minerva/` (Helm),
`deploy/` (site-specific values and the k3s HelmChart generator).

## Writing a module

A module is an ES module whose default export is a `MinervaModule` (see
[`server/src/modules/types.ts`](server/src/modules/types.ts)): an id, a kind (`auth`, `checks`,
`feature`), and any of `authProvider()`, `checks[]`, `register(ctx)` (add API routes).

## License

Apache License 2.0. See [LICENSE](LICENSE).
