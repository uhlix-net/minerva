# Changelog

All notable changes to Minerva. Versions follow [semantic versioning](https://semver.org/).

## 0.4.0 (2026-12-09)

### Added
- **Role-based access control.** Every space has a permissions list with three roles: **Viewer** (read pages and
  history, search, star), **Editor** (plus create, edit, move, copy, delete pages and upload files) and **Space admin**
  (plus change the space's permissions, name and colour). Site administrators have full access everywhere and remain
  the only ones who can delete a space.
- Roles can be granted to **a person**, to **a directory / single sign-on group** (the groups your OpenID Connect or LDAP
  provider reports at each sign-in; an LDAP group may be named by its CN or full DN) or to **everyone signed in**. A
  person gets the highest role of every row that applies to them.
- **Permissions dialog**: the shield button on a space card or *Space permissions* in a page's `…` menu, for space
  administrators. A space a person has no role in is invisible to them: left out of the space list, search, Recent and
  Starred, and its pages, history and attachments answer 404. Viewers don't see Edit, Copy, Delete, add-page or
  drag-and-drop.
- New spaces start open to everyone signed in as editors; the creator is the space admin.
- **User management** for site admins: Settings > Users has a filter box and a **Manage** panel per person: edit a local
  user's name and email, reset password (signs them out), disable/enable, make or remove site admin, see groups and the
  effective role in every space, sign out everywhere, list and revoke API tokens, and **delete the user** (their pages
  and files stay, with no author). The last active site admin cannot be demoted, disabled or deleted, and you cannot
  delete yourself.
- Site admin can be granted by hand to **single sign-on users** as well; a grant made in Manage survives sign-ins, while
  admin that comes from an identity-provider group is removed by taking the person out of that group. The **built-in
  local administrator** always keeps site admin and cannot be deleted.
- **API tokens** (personal access tokens) for scripts and automation: create them under **Preferences > API tokens**
  with a name, scopes and an expiry (30 days, 90 days, 1 year or never). The token is shown once; only a hash is
  stored. Revoke one at any time; disabling a user disables their tokens.
- **Scopes**: `read` (all GET requests), `write` (read, plus create/edit/move/copy/delete pages, attachments, stars,
  edit a space) and `spaces` (read, plus create spaces). A token has its owner's access, never more (scope and the
  owner's role in each space both apply), and can never use the administration endpoints, delete a space, change a
  password or preferences, manage tokens, change permissions or list users and groups.
- **Bearer authentication**: `Authorization: Bearer mnv_...` on every `/api/` call. No login and no `X-Minerva`
  header are needed; a request with a token never falls back to the browser session (a bad or expired token is a 401).
- **Help** has a new **Permissions** tab and **User Guide** now has two tabs, **Markdown** and **API** (quick start,
  scopes, one card per endpoint, copyable curl examples, the version-conflict rule for edits).

### Changed
- Upgrading keeps today's behaviour: every existing space stays editable by everyone signed in, and its creator
  becomes its space admin. Restrict a space by editing its permissions. Only space admins can now rename or recolour a
  space.
- Uploading an attachment now requires the page it belongs to (`pageId`) and the editor role in that space.
- Moving a page under a parent in a different space is rejected.
- Settings > Users: the Admin column is read-only; use Manage.
- Three database migrations run automatically at start: `api_tokens`; `space_permissions` and `users.groups`;
  `users.admin_manual` / `users.admin_idp`.

## 0.3.3 (2026-11-30)

### Added
- **Delete a space**: administrators get a trash button on each space card on the **Spaces** page. Deleting asks
  you to type the space key, then removes the space, its pages, their history and the attachments uploaded to
  them (database rows and files).
- **Starred pages**: a star button next to *Edit* stars or unstars a page for you. Starred pages are listed in a
  **Starred** section at the top of the sidebar.
- **Recent**: the sidebar's **Recent** section lists the last 10 pages you opened (from every space; a coloured dot
  shows each page's space). Starred and Recent can be folded away; the sidebar remembers it.
- **Copy page** (page menu `…`): copies the page next to the original under a new title, optionally with all of
  its child pages. The copy starts its own page history; images and files are shared with the original.

### Changed
- **Copy link** is a button on the page bar instead of an item in the page menu, and shows a tick once copied.
- **Page history** moved from the page bar into the page menu (`…`).

## 0.3.2 (2026-11-22)

### Added
- **Print**: a printer button on every page (or Ctrl+P) prints just the page: title, byline and content in
  light colours across the whole sheet, with expand sections opened and long code lines wrapped. The top bar,
  sidebar, breadcrumbs and page buttons are left out.

### Changed
- **Preferences** (theme, page width, spacing, default editor, password) moved out of Settings to its own page,
  opened from the account menu (top right), where the *Settings* link is renamed **Preferences** (`/preferences`).
  It now uses the same width as the other settings pages.
- **Settings** is for administrators only, with tabs **Users**, **Authentication** and **System Status**; the top-bar
  link is hidden for other users.
- **Settings → Authentication** puts OpenID Connect and LDAP / Active Directory on separate tabs.

## 0.3.1 (2026-11-22)

### Changed
- **New logo**: the Minerva portrait cropped to a circle (`assets/minerva-mark.png`, full artwork
  `assets/minerva-portrait.jpg`), used for the app icon, top bar, sign-in page, Help page and Helm chart icon.
- **Rosewood** theme, sign-in page and avatars recoloured to match the logo: deeper purple, wine red and amber gold.
- **Help** now has tabs: **About** and **User Guide**. The User Guide moved off the top bar; `/guide` redirects to it.
- Published as open source under the Apache License 2.0 (`LICENSE`).
- The site-specific Helm values file is no longer in the repository; pass your own values file to
  `deploy/k3s-helmchart.sh`. The User Guide table example uses generic server names.

### Fixed
- The breadcrumb bar no longer slides up before it sticks when you follow a link further down the page, and the
  window itself never scrolls (only the page area does), so the top bar stays put.
- A small gap under the breadcrumb bar keeps scrolled page content from running right up against it.

## 0.3.0 (2026-11-22)

### Added
- **Settings → Authentication** (administrators): configure OpenID Connect and LDAP / Active Directory in the
  browser. Values start from the environment (Helm values and secrets); saving stores them in the database,
  where they override the environment, and they apply without a restart. *Use environment settings* goes back.
  Secrets are write-only. **Test** checks the connection (OIDC discovery, LDAP service-account bind) and, for
  LDAP, can try a real sign-in.
- **User Guide** (top bar): every markdown option and page element, with the markdown next to the rendered result.
- **Help** (top bar): version, what Minerva is, and the sign-in methods on this site.
- **Settings → Users** and **Settings → System Status** (health checks, modules) for administrators.
- `OIDC_ENABLED` and `LDAP_ENABLED` environment variables (default `true`).

### Changed
- Top bar: logo, Spaces, Create and Search on the left; Settings, User Guide, Help, appearance and account on
  the right.
- *Administration* moved from the account menu into Settings (Users, System Status). `/admin` and `/about`
  redirect.
- Table of contents title "Table of Contents" in the page H2 font.
- Auth modules register their routes even when not configured at startup, so a provider configured later in
  the UI works without a restart.
- Release workflow: pre-release tags (`v0.3.0-rc.1`) don't move the `latest` image tag and are marked as
  pre-releases on GitHub.

### Fixed
- Table of contents links scrolled the heading under the sticky breadcrumb bar (or the editor toolbar).
- Opening a page from the sidebar kept the previous page's scroll position instead of starting at the top.

## 0.2.5 (2026-11-22)
- Table of contents title in the H2 font. (0.2.4 used the H1 font.)

## 0.2.1 – 0.2.3 (2026-11-16)
- Table of contents and child pages box: transparent background, no border, flush with the page.

## 0.2.0 (2026-11-16)
- Page elements, each with a markdown form: table of contents `{{toc}}`, child pages `{{children}}`,
  panels (GitHub alerts `> [!NOTE]` … `> [!CAUTION]`), expand sections (`<details>`), status labels
  `{{status:color:Text}}`.
- Docker Hub image `docker.io/uhlix/minerva` and a synced Docker Hub overview.

## 0.1.0 (2026-11-16)
- First release: spaces and page trees, visual editor with a markdown view, version history, full-text search,
  themes, page width and spacing, local / OIDC / LDAP sign-in, modules, install-time checks, Helm chart.
