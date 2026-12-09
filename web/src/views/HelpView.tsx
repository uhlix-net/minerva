import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useSession } from "../App";
import { DocView } from "../editor/Doc";

/** One markdown example: the source on the left, rendered by the real page renderer on the right. */
function Example({ md, note }: { md: string; note?: ReactNode }) {
  const doc = useMemo(() => ({ body: null, body_md: md }), [md]);
  return (
    <>
      {note && <p style={{ margin: "10px 0 0" }}>{note}</p>}
      <div className="help-example">
        <div>
          <div className="help-label">Markdown</div>
          <pre className="help-src">{md}</pre>
        </div>
        <div>
          <div className="help-label">Result</div>
          <div className="help-out">
            <DocView doc={doc} />
          </div>
        </div>
      </div>
    </>
  );
}

const SECTIONS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "editing",
    title: "Editing pages",
    body: (
      <>
        <ul>
          <li>
            Open a page and click <strong>Edit</strong>. Save with <strong>Publish</strong> (or Ctrl+S). Every save keeps the previous version in{" "}
            <strong>Page history</strong> (clock icon on the page).
          </li>
          <li>
            The editor has two views: <strong>Visual</strong> (word processor, with a toolbar) and <strong>Markdown</strong> (the source). Switch at any time;
            the page is the same. Your default view is under Preferences (account menu, top right).
          </li>
          <li>
            In the visual view you can type markdown shortcuts and they turn into formatting as you type: <code># </code> for a heading, <code>- </code> for a
            list, <code>**bold**</code>, <code>```</code> for a code block, <code>&gt; </code> for a quote.
          </li>
          <li>
            The <strong>Insert…</strong> menu at the end of the toolbar adds the page elements described below (table of contents, panels, expand sections,
            status labels, child page list).
          </li>
          <li>
            Leave a blank line between blocks (paragraphs, lists, tables, panels). Without it, markdown often joins them together.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "text",
    title: "Text formatting",
    body: (
      <>
        <Example md={"**Bold**, *italic*, ~~strikethrough~~, <u>underline</u>,\n==highlight== and `inline code`."} />
        <Example
          md={"First line,  \nsecond line of the same paragraph.\n\nA new paragraph."}
          note={
            <>
              A line break inside a paragraph needs two spaces at the end of the line. A blank line starts a new paragraph.
            </>
          }
        />
        <Example md={"Show a literal \\*asterisk\\* or \\_underscore\\_ with a backslash."} note="Put a backslash before a character to stop it formatting." />
        <p className="muted">Text color and alignment (left / center / right) are set with the toolbar; they have no markdown form.</p>
      </>
    ),
  },
  {
    id: "headings",
    title: "Headings",
    body: (
      <>
        <Example md={"# Heading 1\n## Heading 2\n### Heading 3\n#### Heading 4"} />
        <p className="muted">
          Use <code>#</code> to <code>######</code>. The page title is shown above the page, so sections usually start at Heading 2. Headings are what the
          table of contents lists.
        </p>
      </>
    ),
  },
  {
    id: "links",
    title: "Links and images",
    body: (
      <>
        <Example md={"[Minerva on Docker Hub](https://hub.docker.com/r/uhlix/minerva)\n\nBare URLs link too: https://example.com"} />
        <Example
          md={"![Minerva logo](/minerva-mark.png)"}
          note={
            <>
              Images: <code>![alt text](url)</code>. In the visual editor, the Image button uploads a file and attaches it to the page.
            </>
          }
        />
        <p className="muted">
          To link to another Minerva page, open it and copy its address (for example <code>/s/HOMELAB/p/24</code>) into a normal link.
        </p>
      </>
    ),
  },
  {
    id: "lists",
    title: "Lists and task lists",
    body: (
      <>
        <Example md={"- Bullet\n- Another bullet\n  - Nested (indent two spaces)\n\n1. First\n2. Second\n   - Nested under a number (indent three)"} />
        <Example md={"- [ ] Task to do\n- [x] Task done"} note="Task lists show check boxes that can be ticked in the editor." />
      </>
    ),
  },
  {
    id: "tables",
    title: "Tables",
    body: (
      <>
        <Example md={"| Server | Role | Status |\n|---|---|---|\n| web01 | Web server | {{status:green:Up}} |\n| dc01 | Domain controller | {{status:yellow:Patching}} |"} />
        <p className="muted">
          The first row is the header; the second row of dashes is required. Columns don't need to line up. In the visual editor, the Table button inserts a
          table and the table toolbar adds or deletes rows and columns.
        </p>
      </>
    ),
  },
  {
    id: "code",
    title: "Code blocks and diagrams",
    body: (
      <>
        <Example md={"```bash\nkubectl -n minerva get pods\n```"} note="Name the language after the opening fence for syntax highlighting (bash, yaml, json, python, sql, ...)." />
        <Example
          md={"```mermaid\nflowchart LR\n  user[Browser] --> traefik[Traefik]\n  traefik --> minerva[Minerva]\n  minerva --> db[(PostgreSQL)]\n```"}
          note={
            <>
              A <code>mermaid</code> code block is drawn as a diagram (flowcharts, sequence diagrams, and the other{" "}
              <a href="https://mermaid.js.org/intro/" target="_blank" rel="noopener noreferrer">
                Mermaid
              </a>{" "}
              types).
            </>
          }
        />
      </>
    ),
  },
  {
    id: "quotes",
    title: "Quotes and dividers",
    body: (
      <>
        <Example md={"> A quoted paragraph.\n\nText above a divider.\n\n---\n\nText below it."} />
      </>
    ),
  },
  {
    id: "toc",
    title: "Table of contents",
    body: (
      <>
        <Example md={"{{toc}}\n\n## Install\n\n### Prerequisites\n\n## Upgrade"} note={<><code>{"{{toc}}"}</code> on its own line lists every heading on the page, as links. It updates by itself.</>} />
      </>
    ),
  },
  {
    id: "children",
    title: "Child page list",
    body: (
      <>
        <Example md={"{{children}}"} note={<><code>{"{{children}}"}</code> on its own line lists the pages directly under this one in the page tree.</>} />
      </>
    ),
  },
  {
    id: "panels",
    title: "Panels (callouts)",
    body: (
      <>
        <Example md={"> [!NOTE]\n> Background information.\n\n> [!TIP]\n> A helpful hint.\n\n> [!IMPORTANT]\n> Key information.\n\n> [!WARNING]\n> Something to be careful about.\n\n> [!CAUTION]\n> Risk of losing data or breaking things."} />
        <p className="muted">
          Same syntax as GitHub alerts. <code>[!INFO]</code> also works (shown as Note) and <code>[!DANGER]</code> (shown as Caution). A panel can hold any
          content: lists, code, tables. Keep every line of the panel starting with <code>&gt;</code>; use a line with just <code>&gt;</code> for a blank line
          inside it.
        </p>
      </>
    ),
  },
  {
    id: "expand",
    title: "Expand sections",
    body: (
      <>
        <Example md={"<details>\n<summary>Rollback steps</summary>\n\n1. Scale the deployment to 0\n2. Restore the snapshot\n\n</details>"} />
        <p className="muted">
          Collapsed until the reader clicks the title; always open while editing. Leave blank lines around the content. Expand sections can be nested.
        </p>
      </>
    ),
  },
  {
    id: "status",
    title: "Status labels",
    body: (
      <>
        <Example md={"{{status:grey:Not started}} {{status:blue:In progress}} {{status:green:Done}}\n{{status:yellow:Waiting}} {{status:red:Blocked}} {{status:purple:Review}}"} />
        <p className="muted">
          <code>{"{{status:color:Text}}"}</code>, inline anywhere (often in table cells). Colors: grey, blue, green, yellow, red, purple.
        </p>
      </>
    ),
  },
];

function MarkdownGuide() {
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>
        How to write pages: the markdown syntax and the Minerva page elements. Each example shows the markdown on the left and how the page shows it on the
        right.
      </p>
      <div className="help-toc">
        {SECTIONS.map((s) => (
          <a key={s.id} className="lozenge" href={`#help-${s.id}`}>
            {s.title}
          </a>
        ))}
      </div>
      {SECTIONS.map((s) => (
        <section key={s.id} id={`help-${s.id}`} className="help-section">
          <h2>{s.title}</h2>
          {s.body}
        </section>
      ))}
    </>
  );
}

/** A dark code block with a Copy button (API examples). */
function Code({ children, label }: { children: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="api-code">
      <div className="api-code-bar">
        <span>{label ?? "shell"}</span>
        <button
          className="api-copy"
          onClick={() => {
            navigator.clipboard.writeText(children).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

/** One endpoint: coloured method, path, the scope it needs, what it does, then an example. */
function Endpoint({ method, path, scope, children, example }: { method: Method; path: string; scope: "read" | "write" | "spaces"; children: ReactNode; example: string }) {
  return (
    <div className="api-endpoint">
      <div className="api-endpoint-head">
        <span className={`api-method ${method.toLowerCase()}`}>{method}</span>
        <code className="api-path">{path}</code>
        <span className={`api-scope ${scope}`}>{scope}</span>
      </div>
      <p className="api-desc">{children}</p>
      <Code>{example}</Code>
    </div>
  );
}

function Callout({ kind = "info", title, children }: { kind?: "info" | "warn"; title: string; children: ReactNode }) {
  return (
    <div className={`api-callout ${kind}`}>
      <strong>{title}</strong>
      <div>{children}</div>
    </div>
  );
}

const API_SECTIONS = [
  { id: "start", title: "Quick start" },
  { id: "auth", title: "Authentication & scopes" },
  { id: "spaces", title: "Spaces" },
  { id: "pages", title: "Pages" },
  { id: "more", title: "Search, history & files" },
  { id: "errors", title: "Errors" },
];

function ApiGuide() {
  const base = window.location.origin;
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>
        Everything the web app does is available over a JSON API, so scripts and automation can read and write pages and create spaces. Calls run as the
        person who owns the token.
      </p>
      <div className="help-toc">
        {API_SECTIONS.map((x) => (
          <a key={x.id} className="lozenge" href={`#api-${x.id}`}>
            {x.title}
          </a>
        ))}
      </div>

      <section id="api-start" className="help-section">
        <h2>Quick start</h2>
        <ol className="api-steps">
          <li>
            <strong>Create a token</strong>
            <span>
              <Link to="/preferences">Preferences &gt; API tokens</Link>: give it a name, the scopes it needs and an expiry. Copy it when it is shown; it appears only
              once.
            </span>
          </li>
          <li>
            <strong>Send it with every request</strong>
            <span>
              In the <code>Authorization</code> header. No login and no other header is needed.
            </span>
          </li>
          <li>
            <strong>Try it</strong>
            <span>This should print your own account:</span>
          </li>
        </ol>
        <Code>{`export TOKEN=mnv_...                      # the token you copied
curl -H "Authorization: Bearer $TOKEN" ${base}/api/me`}</Code>
      </section>

      <section id="api-auth" className="help-section">
        <h2>Authentication &amp; scopes</h2>
        <p>
          Send <code>Authorization: Bearer mnv_…</code>. A wrong, revoked or expired token returns <code>401</code>; a request that carries a token never falls
          back to a browser session.
        </p>
        <div className="api-scope-grid">
          <div className="api-scope-card">
            <span className="api-scope read">read</span>
            <p>All GET requests: spaces, pages, page history, search, attachments.</p>
          </div>
          <div className="api-scope-card">
            <span className="api-scope write">write</span>
            <p>Everything in read, plus create, edit, move, copy and delete pages, upload attachments, star pages, edit a space.</p>
          </div>
          <div className="api-scope-card">
            <span className="api-scope spaces">spaces</span>
            <p>
              Everything in read, plus create spaces. It does <em>not</em> allow editing pages.
            </p>
          </div>
        </div>
        <Callout title="What a token can never do">
          It has its owner's access, never more: a token owned by a viewer cannot edit, whatever its scopes, and a space the owner cannot see answers <code>404</code>. It cannot use the administration endpoints or delete a space, change a password or preferences, or create and
          revoke tokens (do that on the Preferences page). Disabling the user disables their tokens.
        </Callout>
      </section>

      <section id="api-spaces" className="help-section">
        <h2>Spaces</h2>
        <Endpoint method="GET" path="/api/spaces" scope="read" example={`curl -H "Authorization: Bearer $TOKEN" ${base}/api/spaces`}>
          List every space with its page count.
        </Endpoint>
        <Endpoint method="GET" path="/api/spaces/{key}" scope="read" example={`curl -H "Authorization: Bearer $TOKEN" ${base}/api/spaces/OPS`}>
          One space with its whole page tree (ids, titles, parents).
        </Endpoint>
        <Endpoint
          method="POST"
          path="/api/spaces"
          scope="spaces"
          example={`curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"key":"OPS","name":"Operations","description":"Runbooks","color":"#7a1838"}' \\
  ${base}/api/spaces
# -> {"key":"OPS","homePageId":123}`}
        >
          Create a space and its home page. The key is 2 to 16 capitals or digits, starting with a letter; description and color are optional.
        </Endpoint>
      </section>

      <section id="api-pages" className="help-section">
        <h2>Pages</h2>
        <Callout kind="warn" title="Editing needs the current version">
          A new page is created empty, then filled in with an update. The update must send the page's current <code>version</code>; if someone saved it in the
          meantime the call returns <code>409</code>, so read the page again and retry. Page text is markdown in <code>bodyMd</code> (see the Markdown tab for
          the page elements); always send <code>"body": null</code>.
        </Callout>
        <Endpoint
          method="POST"
          path="/api/pages"
          scope="write"
          example={`curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"space":"OPS","parentId":123,"title":"Backups"}' ${base}/api/pages
# -> {"id":456}`}
        >
          Create an empty page. <code>parentId</code> is a page in the same space, or <code>null</code> for the top level.
        </Endpoint>
        <Endpoint method="GET" path="/api/pages/{id}" scope="read" example={`curl -H "Authorization: Bearer $TOKEN" ${base}/api/pages/456`}>
          Read a page: <code>title</code>, <code>body_md</code>, <code>version</code>, its children and ancestors.
        </Endpoint>
        <Endpoint
          method="PUT"
          path="/api/pages/{id}"
          scope="write"
          example={`curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"title":"Backups","body":null,"bodyMd":"# Backups\\n\\nNightly at 02:00.","version":1}' \\
  ${base}/api/pages/456`}
        >
          Save the title and markdown. Every save keeps the old version in the page history.
        </Endpoint>
        <Endpoint
          method="POST"
          path="/api/pages/{id}/move"
          scope="write"
          example={`curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"parentId":123,"position":0}' ${base}/api/pages/456/move`}
        >
          Move a page under another parent (or <code>null</code>) at a position.
        </Endpoint>
        <Endpoint
          method="POST"
          path="/api/pages/{id}/copy"
          scope="write"
          example={`curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"title":"Backups (copy)","includeChildren":true}' ${base}/api/pages/456/copy`}
        >
          Copy a page next to the original, optionally with its child pages.
        </Endpoint>
        <Endpoint method="DELETE" path="/api/pages/{id}" scope="write" example={`curl -X DELETE -H "Authorization: Bearer $TOKEN" ${base}/api/pages/456`}>
          Delete a page and its children. A space's home page cannot be deleted.
        </Endpoint>
      </section>

      <section id="api-more" className="help-section">
        <h2>Search, history &amp; files</h2>
        <Endpoint method="GET" path="/api/search?q={text}" scope="read" example={`curl -H "Authorization: Bearer $TOKEN" "${base}/api/search?q=backup"`}>
          Full-text search with highlighted snippets.
        </Endpoint>
        <Endpoint
          method="GET"
          path="/api/pages/{id}/versions"
          scope="read"
          example={`curl -H "Authorization: Bearer $TOKEN" ${base}/api/pages/456/versions
curl -H "Authorization: Bearer $TOKEN" ${base}/api/pages/456/versions/2`}
        >
          List the saved versions of a page; add <code>/{"{n}"}</code> for one version's content.
        </Endpoint>
        <Endpoint
          method="POST"
          path="/api/attachments"
          scope="write"
          example={`curl -X POST -H "Authorization: Bearer $TOKEN" -F "pageId=456" -F "file=@diagram.png" ${base}/api/attachments
# -> {"id":7,"url":"/api/attachments/7/diagram.png"}  (use the url as the image link in markdown)`}
        >
          Upload an image or file (up to 25 MB). Put <code>pageId</code> before <code>file</code> in the form.
        </Endpoint>
      </section>

      <section id="api-errors" className="help-section">
        <h2>Errors</h2>
        <p>
          Errors are JSON, <code>{`{"error": "message"}`}</code>, with the usual status:
        </p>
        <table className="data api-errors">
          <tbody>
            <tr>
              <td>
                <span className="api-status">400</span>
              </td>
              <td>Invalid input (missing or malformed field)</td>
            </tr>
            <tr>
              <td>
                <span className="api-status">401</span>
              </td>
              <td>No token, or the token is wrong, revoked or expired</td>
            </tr>
            <tr>
              <td>
                <span className="api-status">403</span>
              </td>
              <td>The token's scopes, or the endpoint itself, do not allow it</td>
            </tr>
            <tr>
              <td>
                <span className="api-status">404</span>
              </td>
              <td>Space, page or token not found</td>
            </tr>
            <tr>
              <td>
                <span className="api-status">409</span>
              </td>
              <td>Conflict: the space key is taken, or the page was saved by someone else first</td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}

/** User Guide: two tabs (?guide=markdown | api). */
function UserGuide() {
  const [params, setParams] = useSearchParams();
  const guide = params.get("guide") === "api" ? "api" : "markdown";
  const pick = (g: string) => {
    const next = new URLSearchParams(params);
    if (g === "markdown") next.delete("guide");
    else next.set("guide", g);
    setParams(next);
  };
  return (
    <>
      <div className="tabs">
        <button className={guide === "markdown" ? "on" : ""} onClick={() => pick("markdown")}>
          Markdown
        </button>
        <button className={guide === "api" ? "on" : ""} onClick={() => pick("api")}>
          API
        </button>
      </div>
      {guide === "api" ? <ApiGuide /> : <MarkdownGuide />}
    </>
  );
}

function About() {
  const { meta, me } = useSession();
  return (
    <>
      <div className="card" style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 20 }}>
        <img src="/minerva-mark.png" alt="" style={{ width: 56, height: 56 }} />
        <div>
          <h3 style={{ margin: 0 }}>{meta?.siteName ?? "Minerva"}</h3>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Minerva {meta?.version}: a self-hosted, Confluence-style wiki and knowledge base.
          </p>
        </div>
      </div>
      <ul>
        <li>
          <strong>Spaces</strong> group related pages; each space has a page tree in the left sidebar.
        </li>
        <li>
          <strong>Pages</strong> are written in a visual editor or as markdown, keep a full version history, and are searchable (top bar).
        </li>
        <li>
          <strong>Appearance</strong> (palette icon) and <strong>Preferences</strong> (account menu): theme, page width, spacing and default editor, saved per user.
        </li>
        <li>
          <strong>Sign-in methods</strong> on this site: Minerva accounts
          {meta?.providers.filter((p) => p.id !== "local").map((p) => `, ${p.label}`)}.
          {me?.is_admin && (
            <>
              {" "}
              Configure them under <Link to="/settings?tab=auth">Settings &gt; Authentication</Link>; users under <Link to="/settings?tab=users">Settings &gt; Users</Link>; server health under{" "}
              <Link to="/settings?tab=status">Settings &gt; System Status</Link>.
            </>
          )}
        </li>
      </ul>
      <h3 style={{ marginBottom: 6 }}>Who can do what in a space</h3>
      <p style={{ marginTop: 0 }}>
        Every space has a list of who may use it (the shield button on a space card, or <em>Space permissions</em> in a page's <code>…</code> menu, for space
        administrators). You can grant a role to a person, to a directory / single sign-on group, or to everyone signed in. A person gets the highest role of every
        row that applies to them; with no row they cannot see the space at all (it is left out of lists, search and Recent).
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Role</th>
            <th>Can</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Viewer</td>
            <td>Read pages and history, search, star pages</td>
          </tr>
          <tr>
            <td>Editor</td>
            <td>Everything a viewer can, plus create, edit, move, copy and delete pages, and upload files</td>
          </tr>
          <tr>
            <td>Space admin</td>
            <td>Everything an editor can, plus change the space's permissions, name and colour</td>
          </tr>
          <tr>
            <td>Site administrator</td>
            <td>Full access to every space, plus Settings; the only role that can delete a space</td>
          </tr>
        </tbody>
      </table>
      <p className="muted">
        New spaces start open to everyone signed in as editors, and the person who creates a space is its space admin. Group grants follow the groups your identity
        provider reports at each sign-in, so a change in the directory applies the next time the person signs in. For LDAP, a group can be named by its CN
        (<code>editors</code>) or its full DN.
      </p>
      <p>
        New to writing pages? The <Link to="/help?tab=guide">User Guide</Link> tab shows all the markdown options and page elements; its <Link to="/help?tab=guide&guide=api">API</Link> tab explains how scripts can use Minerva with an API token.
      </p>
    </>
  );
}

/** Help: one tab per topic (?tab=...); About is the first and default. Add new tabs to HELP_TABS. */
const HELP_TABS: { id: string; label: string; view: () => ReactNode }[] = [
  { id: "about", label: "About", view: () => <About /> },
  { id: "guide", label: "User Guide", view: () => <UserGuide /> },
];

export function HelpView() {
  const [params, setParams] = useSearchParams();
  const tab = HELP_TABS.find((t) => t.id === params.get("tab")) ?? HELP_TABS[0];
  return (
    <div className="dash" style={{ maxWidth: 1100 }}>
      <h1 style={{ marginTop: 0 }}>Help</h1>
      <div className="tabs">
        {HELP_TABS.map((t) => (
          <button key={t.id} className={t.id === tab.id ? "on" : ""} onClick={() => setParams(t.id === HELP_TABS[0].id ? {} : { tab: t.id })}>
            {t.label}
          </button>
        ))}
      </div>
      {tab.view()}
    </div>
  );
}

