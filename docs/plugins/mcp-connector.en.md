# MCP Connector (`oco_mcp`)

`oco_mcp` turns an owncloud.online instance into an **MCP server** (Model
Context Protocol). AI assistants such as **Claude** (Desktop/Code), editors, or
your own agents connect to it and work with the files, shares, tags, and
comments of the logged-in user, with exactly that user's permissions and
**read-only** by default.

The app lives in `apps/oco_mcp/` in the server repository and is part of the
core; owncloud.online 11.1.5 ships version 1.1.3. A short version with the setup
is under [MCP Connector](apps/oco_mcp.en.md).

---

## Contents

1. [What is MCP?](#1-was-ist-mcp)
2. [Quick start](#2-schnellstart)
3. [How it works (protocol)](#3-wie-es-funktioniert-protokoll)
4. [Authentication](#4-authentifizierung)
5. [Permission model](#5-rechte-modell)
6. [Tool reference](#6-werkzeug-referenz-tools)
7. [Resources (files as context)](#7-ressourcen-dateien-als-kontext)
8. [AI document search `ai_ask` (optional)](#8-ki-dokumentensuche-ai_ask-optional)
9. [Connecting clients](#9-clients-anbinden)
10. [Configuration](#10-konfiguration)
11. [Security](#11-sicherheit)
12. [Troubleshooting](#12-fehlerbehebung)
13. [Adding your own tools](#13-eigene-tools-erganzen)

---

## 1. What is MCP? {#1-was-ist-mcp}

The **Model Context Protocol** is an open standard through which AI models talk
to external systems. An MCP server offers the model three things:

- **Tools**: functions it can call ("list my files", "create a public link").
- **Resources**: content the client can attach as context (here: the user's
  files).
- **Sessions**: the client initializes once and then calls any number of tools
  in this session.

`oco_mcp` implements the MCP transport **Streamable HTTP** (JSON-RPC 2.0 over
`POST`). To the model, the user's cloud looks like a toolbox: it can search,
read, (if enabled) write, and share, but never more than the user could do
themselves.

## 2. Quick start {#2-schnellstart}

```bash
# 1. Enable the app (it ships with the server in apps/oco_mcp)
occ app:enable oco_mcp

# 2. Optional: enable the write and management tools (default: read-only).
#    BOTH keys are required: enable_write alone does not enable anyone
#    as long as write_groups is empty.
occ config:app:set oco_mcp enable_write --value=yes
occ config:app:set oco_mcp write_groups --value=mcp-writers

# 3. Create an app password in owncloud.online:
#    Settings -> Personal -> Security -> App passwords / tokens
```

Endpoint: `POST https://<server>/apps/oco_mcp/mcp`
(without rewrite rules: `https://<server>/index.php/apps/oco_mcp/mcp`)

## 3. How it works (protocol) {#3-wie-es-funktioniert-protokoll}

An MCP session consists of three steps:

**Step 1: `initialize`.** The client introduces itself; the server answers with
its capabilities and assigns a **session ID** in the `Mcp-Session-Id` response
header.

```bash
curl -u "user:app-password" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -D - \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{
        "protocolVersion":"2025-11-25","capabilities":{},
        "clientInfo":{"name":"my-client","version":"1.0"}}}' \
  https://cloud.example.com/apps/oco_mcp/mcp
```

Response (shortened); the session ID is in the header:

```
Mcp-Session-Id: f1fff858-70bc-49ed-bdfc-bed963d5b57b

{"jsonrpc":"2.0","id":1,"result":{
  "protocolVersion":"2025-11-25",
  "serverInfo":{"name":"owncloud.online","version":"1.1.3"},
  "instructions":"You are connected to an owncloud.online instance as user \"…\" …"}}
```

**Step 2: list and call tools.** Every further request sends the session ID in
the `Mcp-Session-Id` header:

```bash
curl -u "user:app-password" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: f1fff858-…" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  https://cloud.example.com/apps/oco_mcp/mcp
```

Tool call:

```bash
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
        "name":"files_list","arguments":{"path":"/"}}}'
```

**Step 3: end the session (optional).** A `DELETE` on the endpoint with the
session ID ends the session. Otherwise, sessions expire automatically after
**one hour** of inactivity (file-based session store in the server's data
directory, folder `oco_mcp-sessions`).

A session is only valid for the account that opened it. An account can have at
most **50 sessions**; the 51st ends the one that has been idle the longest. If a
session was ended, has expired, or belongs to another account, the server answers
with **404**. The client then has to `initialize` again.

Ready-made MCP clients (Claude, `mcp-remote`, MCP SDKs) do all of this
automatically; the curl examples only show what happens under the hood.

## 4. Authentication {#4-authentifizierung}

The endpoint accepts **only**:

- **Basic auth with an app password** (recommended):
  `Authorization: Basic base64("user:app-password")`.
  Every user creates app passwords themselves under
  *Settings → Personal → Security*, section *App passwords / tokens*.

The Basic credentials are validated again on every request. Plain browser
cookie sessions, bearer headers, and arbitrary placeholder headers are
rejected. This way, a session sent along by the browser cannot trigger MCP calls
behind the user's back.

The normal account password is rejected as well. Only a revocable app password
is allowed; this keeps an active two-factor requirement in force.

## 5. Permission model {#5-rechte-modell}

| Level | Rule |
|---|---|
| Identity | Every call runs **as the authenticated user**, with the same file visibility and permissions as in the web interface. |
| Read/write | **Read-only** by default. Write tools (`files_write`, `shares_create_*`, `tags_assign`, …) are only offered when **both** apply: an admin has set `enable_write` to `yes` **and** the calling user is a member of one of the groups named in `write_groups`. If `write_groups` is empty, **nobody** writes, not even an administrator. |
| Administration | The `users_*` and `groups_*` tools are offered **only to administrators**; a non-admin does not even see them in `tools/list`. The **changing** ones among them (`users_create`, `users_disable`, `users_enable`, `users_set_quota`, `groups_add_member`, `groups_remove_member`) also require the write mode from the row above; being an admin is not enough for them. |
| Limits | A request may be at most **2 MiB**; `files_write` accepts at most **1 MiB** of content. `files_read` returns **1 MB** by default (up to **10 MB** with `max_bytes`); pictures (`files_view_image`) and resources are limited to **5 MB**. `files_delete` deletes through the normal file API; with the trash bin app enabled (default), the file goes to the **trash bin**. |

Errors appear as regular MCP tool errors that the model can read and explain to
the user, not as a silent abort.

Paths are checked **strictly**: `.` and `..` are forbidden in every tool (not
resolved but rejected), and this happens before the server accesses the
storage at all. Errors from connected backends, above all `ai_ask`, reach the
client only as a short, general message; the full cause is written only to the
[server log](../administration/logging.en.md). This way, neither gateway
addresses nor database errors nor internal file paths can leak through an MCP
client.

**New names** have to follow the same rules as over WebDAV. The extensions
`.part` and `.filepart` are reserved for unfinished uploads and forbidden
anywhere in the target path, also as a folder. Names blocked by the server
(default: `.htaccess`), control characters, and names over 255 bytes are
forbidden too. A refused call creates nothing, not even parent folders. Existing
files and folders with the two extensions can still be read, renamed, and deleted
(`.part` without the trash bin).

**Locked files:** if another program has locked a file over WebDAV (`LOCK`), for
example because it is open in an office program, the tools do not overwrite,
move, or delete it. If a folder is locked together with its contents, they do not
create anything in it either. Copying out of a locked file works. Your own locks
count as well, because an MCP client cannot send a lock token.

## 6. Tool reference {#6-werkzeug-referenz-tools}

**Files (read):**

| Tool | Purpose |
|---|---|
| `files_list` | list folder contents (`path`) |
| `files_info` | metadata of a file or folder |
| `files_read` | read a text file (default 1 MB, up to 10 MB with `max_bytes`) |
| `files_view_image` | return a picture as visual content (the model "sees" the picture, up to 5 MB) |
| `files_search` | search files by name |

**Files (write):** requires the write mode, `enable_write=yes` *and* a matching
group in `write_groups` (see section 10). The same applies to all tools marked
"write" further down.

| Tool | Purpose |
|---|---|
| `files_write` | create or overwrite a text file |
| `files_mkdir` | create a folder |
| `files_move` / `files_copy` | move / copy, without overwriting an existing target |
| `files_delete` | delete (with the trash bin app enabled: to the trash bin) |

**Shares:**

| Tool | Purpose |
|---|---|
| `shares_list` | list your own shares (read) |
| `shares_create_link` | create a public link (write) |
| `shares_create_user` | share with a user (write) |
| `shares_delete` | remove a share (write) |

**Tags and comments:**

| Tool | Purpose |
|---|---|
| `tags_list` | tags of a file (read) |
| `tags_assign` / `tags_remove` | set or remove a tag (write) |
| `comments_list` | read comments |
| `comments_add` | add a comment (write) |

**Administration (administrators only):**

| Tool | Purpose |
|---|---|
| `users_list` / `users_get` | list users / details (read) |
| `users_create` / `users_disable` / `users_enable` / `users_set_quota` | manage users (write) |
| `groups_list` / `groups_members` | groups / members (read) |
| `groups_add_member` / `groups_remove_member` | manage members (write) |

**Meta:**

| Tool | Purpose |
|---|---|
| `whoami` | Who am I? (user, display name, admin yes/no) |
| `quota` | storage space and usage |
| `capabilities` | server capabilities |
| `ai_ask` | AI question about your own documents; only present when the `ai_documents` app is enabled (see below) |

`tools/list` returns the exact parameters of every tool as a JSON schema; MCP
clients show them automatically.

## 7. Resources (files as context) {#7-ressourcen-dateien-als-kontext}

In addition to tools, the server exposes the user's files as MCP
**resources**, so that clients can browse them natively and attach them to the
context:

- `owncloud:///`: JSON listing of the root folder; every entry carries a `uri`
  that can be read directly.
- `owncloud:///{path}`: any file (text or binary) or folder listing by path.
  **Important:** because URI template variables only match a single segment
  without a slash, nested paths are written with `%2F` instead of `/`
  (RFC 6570), for example `owncloud:///Documents%2Freport.txt`.

Binary files come as Base64, text as UTF-8. The read limit is 5 MB, strictly
confined to the storage of the logged-in user.

## 8. AI document search `ai_ask` (optional) {#8-ki-dokumentensuche-ai_ask-optional}

If the optional **`ai_documents`** app is installed and enabled, the `ai_ask`
tool appears as well: retrieval-augmented generation over the **user's indexed
documents** (with the user's permissions), with the answer including the cited
sources.

Parameters: `question`, `scope` (`all` | `folder` | `selection`), `path` (for
`folder`), `file_ids` (comma-separated, for `selection`), `mode` (`qa` |
`summary` | `extract` | `report`).

`oco_mcp` has **no hard dependency** on ai_documents; on servers without the
app, the tool is simply missing (no error).

## 9. Connecting clients {#9-clients-anbinden}

### Claude Desktop (via `mcp-remote`)

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "owncloud": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://cloud.example.com/apps/oco_mcp/mcp",
        "--header", "Authorization: Basic <base64 of user:app-password>",
        "--transport", "http-only"
      ]
    }
  }
}
```

`--transport http-only` matches the server: it answers with Streamable HTTP
JSON and deliberately has no SSE GET stream. Verified end to end with
`mcp-remote` (the same bridge that Claude Desktop uses): initialize →
notifications/initialized → tools/list → tools/call.

### Claude Code (CLI)

```bash
claude mcp add owncloud \
  --transport http \
  https://cloud.example.com/apps/oco_mcp/mcp \
  --header "Authorization: Basic <base64 of user:app-password>"
```

### Your own client or script

Any MCP SDK (TypeScript, Python, PHP, …) with the "Streamable HTTP" transport
works; alternatively, send JSON-RPC over HTTP directly as in
[section 3](#3-wie-es-funktioniert-protokoll).

**Create the Base64 value for the Basic header:**

```bash
echo -n "user:app-password" | base64
```

## 10. Configuration {#10-konfiguration}

| Key (occ `config:app:set oco_mcp …`) | Values | Default | Effect |
|---|---|---|---|
| `enable_write` | `yes` / `no` | `no` | First of **two** switches for the write tools (writing files, shares, writing tags and comments, user and group management). On its own it does nothing: without `write_groups`, every connection stays read-only. |
| `write_groups` | group IDs, comma-separated | *(empty)* | Second switch: only members of the named groups get the write mode. **Empty = nobody**, not even an administrator. Non-members stay read-only. |

Both keys must be set before anyone can write at all:

```bash
occ config:app:set oco_mcp enable_write --value=yes
occ config:app:set oco_mcp write_groups --value=mcp-writers
```

The empty value explicitly means **nobody**, not "everyone". A configuration
that names no group must not allow anyone anything; otherwise every app or
device token of any account would get the write tools, and every admin token
would also get user and group management.

> **Existing installations:** If you have been running with `enable_write=yes`
> and **without** `write_groups`, you have had no write access since this
> change. That is intended. The server log shows a warning about it under
> `app: oco_mcp` at most once a day, naming the missing key. Fix: enter the
> authorized group in `write_groups`.

There is nothing else to configure; authentication and permissions come
entirely from owncloud.online itself.

## 11. Security {#11-sicherheit}

- **No cookie access:** Basic credentials are checked per request; browser
  sessions and arbitrary substitute headers are rejected → no CSRF.
- **App passwords instead of the login password:** revocable one by one under
  *Settings → Personal → Security*.
- **Read-only by default:** writing is a deliberate admin decision and needs
  **two** switches, `enable_write=yes` and a group in `write_groups`. An empty
  group list allows nobody anything; a lost token of a group that is not named
  cannot change anything.
- **User scope:** every tool runs with the identity and permissions of the
  authenticated user, never beyond.
- **Log:** write calls appear in the
  [server log](../administration/logging.en.md) with account and target, errors
  with their cause. The connector does not write passwords, file contents, the
  text of comments, or questions to the AI from the calls to the log, not even
  with `loglevel` 0 or 1.
- **Vendor isolation:** the bundled libraries (MCP SDK and others) are loaded
  **lazily**, only for MCP requests, and through composer `replace` contain
  **no Guzzle and no psr/* duplicates**; by design they cannot shadow core
  libraries.
- **Limits:** requests at most 2 MiB, `files_write` at most 1 MiB, read limits
  (1 MB default / 10 MB maximum for `files_read`, 5 MB for pictures and
  resources), deleting goes to the trash bin when the trash bin app is enabled.
- **Sessions:** each one belongs to one account and expires after 1 hour without a
  request. An account has at most 50 sessions of up to 1 MiB each, so no account
  can fill the data directory with them. The answers of the tools are not part of
  the session files.

## 12. Troubleshooting {#12-fehlerbehebung}

| Symptom | Cause / fix |
|---|---|
| `A valid session id is REQUIRED for non-initialize requests.` | The `Mcp-Session-Id` header is missing. Call `initialize` first, take the ID from the response header, and send it with every following request. |
| HTTP 404, `Session not found or has expired.` | The session has expired (1 hour without a request), was replaced by newer ones (at most 50 per account), or belongs to another account. Call `initialize` again, or reconnect the client. This can also happen once to connected clients right after an update. |
| HTTP 401 | Wrong Basic credentials, a browser cookie was used, or a bearer header was sent. Use Basic auth with an app password. |
| `MCP requires HTTP Basic authentication …` | The Basic header is missing or invalid. Send the login name and an app password. |
| `-32601` / "Tool not found" for `files_write`, `shares_create_*`, `tags_assign` … | Read-only mode: write tools are not visible. Admin: set **both** keys, `occ config:app:set oco_mcp enable_write --value=yes` and `occ config:app:set oco_mcp write_groups --value=<group>`, add the calling user to this group, and reconnect the client (initialize) so that the tool list is loaded again. |
| Write tools are missing even though `enable_write=yes` is set | `write_groups` is empty, or the calling user is in none of the named groups. Empty means **nobody**. The log shows the warning "MCP write tools are unavailable: `enable_write` is set but `write_groups` is empty …" under `app: oco_mcp` (at most once a day). |
| `-32601` / "Tool not found" for `users_*` / `groups_*` | The reading ones (`users_list`, `users_get`, `groups_list`, `groups_members`) are offered only to administrators; connect as an admin. The changing ones also need the write mode (rows above). |
| `Write access is disabled on this MCP connection.` / `This tool requires owncloud.online administrator privileges.` | Internal safeguard message in case a tool is reached directly after all (for example a stale session after `enable_write` or `write_groups` was switched). Reconnect the client. |
| The `ai_ask` tool is missing | The `ai_documents` app is not installed or not enabled; intended, not an error. |
| `AI query failed. Ask an administrator to check the server log.` | Deliberately general. The real cause (gateway not reachable, wrong model or key, empty index) is in the [server log](../administration/logging.en.md) under `app: oco_mcp`, with the full stack trace. |
| `Relative path segments (".", "..") are forbidden.` | The client sent a non-canonical path. Always give paths relative to the user's root and without `.`/`..`. |
| `This extension is reserved for unfinished uploads and not allowed: …` / `This name is not allowed …` | The name is forbidden over WebDAV too (see [section 5](#5-rechte-modell)). Choose another one. If an existing folder in the path has such a name, rename it with `files_move` first. |
| `The item is locked (WebDAV lock) and cannot be changed until the lock is released: …` | Another program has locked the file or a folder above it. Close it there and try again. The web interface shows the lock in the details of the file under **Locks** and can release it there. |
| The client reports SSE or stream errors | Set the transport to HTTP (only); the server offers no SSE GET stream. |

## 13. Adding your own tools {#13-eigene-tools-erganzen}

Two steps, no framework glue; described in detail (with a code example) in the
[README](https://github.com/BWTECH-github/owncloud.online/blob/main/apps/oco_mcp/README.md#extending-it--add-your-own-tool):

1. Create a **public method** in a class under `lib/Tools/`; the signature and
   DocBlock automatically become the tool schema. Gate write and admin access
   with `$this->assertWrite()` and `$this->assertAdmin($this->isAdmin)`.
2. Register it in `lib/Mcp/ServerFactory.php`:
   `$builder->addTool([FilesTool::class, 'countFiles'], 'files_count');`

For tools that connect an **optional third-party app**, `AiDocumentsTool` shows
the pattern: class name only as a string, a `class_exists` guard, and
registration only when the app is enabled.

---

**License:** AGPL-3.0-only · **Author:** BW-Tech GmbH ·
Modified by BW-Tech GmbH for owncloud.online (PHP 8.4).
