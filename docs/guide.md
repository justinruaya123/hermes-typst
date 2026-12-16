# Companion guide

[Quick start](../README.md#quick-start) · [How review works](collaboration.md)

## Python environment

Use the Python interpreter that runs your Hermes installation, not the macOS system Python. In a terminal opened by Hermes, check it with:

```sh
python3 -c 'import sys, hermes_cli, mcp, websockets, sympy, PIL; print(sys.executable)'
```

If the command prints an absolute path, you can use that interpreter in another terminal: set `export TYPST_PYTHON="/absolute/path/to/that/python"` using the printed path and rerun step 3. Do not resolve the virtual environment symlink. For a missing dependency, follow the [Hermes installation guide](https://hermes-agent.nousresearch.com/docs/getting-started/installation) for your installation method. The bridge uses the Hermes Python package, MCP, WebSockets, SymPy, and Pillow. It relies on version-sensitive Hermes APIs.

| Symptom | Check |
| --- | --- |
| Profile missing | Run `hermes -p typst config path`. This build expects the standard `~/.hermes/profiles/typst` location. Finish model selection before installing. |
| No models listed | Run `hermes -p typst model` and select OpenAI Codex, then `hermes -p typst plugins show typst-companion`. |
| Bridge unavailable | Run `"${TYPST_PYTHON:-python3}" packaging/doctor.py` from the installed folder. The relay listens on `127.0.0.1:49733`. Allow a few seconds after first launch. |
| Missing local key | Run `"${TYPST_PYTHON:-python3}" packaging/local.py` from that same folder. Reload the extension, then the project. Do not copy keys between machines. |
| Typst not found | The current build expects `/opt/homebrew/bin/typst`. Check `brew install typst` and `xcode-select -p`. |

To stop and unregister this installation’s login service, run `"${TYPST_PYTHON:-python3}" packaging/local.py --remove` in the installed folder. Remove the extension in Brave. This keeps your documents and profile.

## Working in Typst

**Targeted edits:** Context on reads a bounded window of the same document at Send. Only the surrounding item or passage and up to two nearby worked answers are added as read-only examples. Selection only disables these excerpts. The selected range alone is editable. A clarification request is not a valid replacement.

**Project guidance:** The connection watches visible file names and reads an identifiable open standards file, not hidden or unrendered project content. For full coverage, attach a fresh project backup. Review eligible `AGENTS.md` and `SKILL.md` content before enabling it for the current tab. A web snapshot is not a live copy. Reviewed web guidance overrides local project rules and shared skills. Use `@workspace`, `@file:chapter.typ`, `@folder:chapters` and `@problems` against the attached snapshot. Quick fix uses its last local compile diagnostics, not live server diagnostics.

Open a Typst project → **Hermes** beside Help → **Settings**. First connection creates a project workspace or a separately named folder under `~/Documents/Typst/default`. The Typst project ID fixes the binding even if the title changes. The folder is not live cloud synchronization. Reload already-open tabs after updating the extension; save drafts first.

**Clarify and Chat.** In Hermes → Settings, choose model, reasoning and speed, enter a nickname (such as Low or High), then **Save shortcut**. This adds a project-specific preset without changing the default used by Edit. Select a preset or a catalog model in the composer. Picking a catalog entry directly uses default effort and standard speed. Enter or Send starts the request immediately. Thinking replaces the input until completion or Stop. Use the split-panel icon near Share and Download, or ⌥⇧H, to toggle the right sidebar. Opening it leaves the source and preview stationary. The popover and sidebar share the same in-tab history, draft and selection. Highlight code → **Add to chat** to queue a copy with its source location without sending it. Repeat for more passages, even with Chat open. Each × removes one excerpt. Clarify, Edit, Fix and Comment remain on the same selection strip. History lists completed text exchanges for this project, including after a reload. New thread parks a draft and its attachments in this tab only; Back returns to the conversation. Attachments and unsent drafts do not survive a reload. Up to 100 threads per project and 350 kB per thread. Normal chat sends at most the last eight messages (1,800 characters each); a prior context revision is read-only. Stop cancels a stream. Only finished exchanges are recorded. The content of a reply can of course quote a file.

**Threads and Live.** Each new completed chat links to a native session under the `typst` profile. Pin a thread brief (up to 4,000 characters) to guide future companion requests. Click Live to open the same conversation in Hermes Desktop; start GPT Live there. To pull completed Desktop text replies back into Typst, reopen the thread from History. This is a refresh, not live audio mirroring. Incomplete, rewritten, archived, or unsupported transcripts are not silently imported. No attachment blobs, private patches or drafts are copied into messages. Text can include quoted source. No browser microphone, WebRTC or token handling. Voice is not a grant to edit: use an explicit MCP selection to send a proposal back for review.

**Connection.** The local binding gets an AGENTS.md starter only if there are no rules already. No parent traversal. First match: .hermes.md, HERMES.md, AGENTS.override.md, AGENTS.md, agents.md, CLAUDE.md, claude.md. Unsafe, linked, or over-limit (20k characters) rules are skipped with a warning. Settings → rule and skill summary shows what loaded. Project context → Preview excerpts shows the local prompt guidance. Changed guidance fails closed until Settings → Check connection. The web editor is not a filesystem sync. Do not put secrets in guidance.

**Skills.** Shared within this profile: ~/.hermes/profiles/typst/skills/[category/]<name>/SKILL.md. Project overrides are read from .hermes/skills or .agents/skills in that order for a trusted workspace only. If you add project skills, review them first and explicitly trust the exact project root via `hermes -p typst skills trust <path>`. Desktop’s native project discovery also requires a Git root. The connector does not initialize repositories or grant trust. SKILL.md needs matching name and description in YAML frontmatter. Disabled, blocked and quarantined skills are excluded. Auto sends the index and loads applicable Typst, proof or citation instructions if installed. Use `/name` at the beginning of a prompt or the picker for other skills. No automatic skills suppresses the index and implicit choices. No script execution. Immediate annotations and inline revisions stay narrow; /math stays local.

1. **Models.** The editor uses only online models selected from the `typst` Hermes profile's Codex catalog. Choose a context variant, supported reasoning effort, and Standard or eligible Fast processing; Save persists this project's choices. Fast requests priority processing and may cost more. A context window is model capacity, not permission to read more files. A leading ≈ means a fallback estimate. Send authorizes the chosen model, the request, selected context, queued attachments and relevant chat history. There is no additional send dialog. No local language model or local fallback. The authenticated loopback transport still connects the editor and Hermes. Symbolic math (e.g. `/math factor 1 0 -4`), compilation and MCP handoff do not require model inference.
2. **Review.** Highlight Typst → Edit (⌥⇧E). In a review, Tab/Shift+Tab navigates; Enter accepts; Esc denies; Shift+Enter accepts only undecided changes. Click the green proposal to edit locally. Enter saves the draft, not the document. Edit asks the originating agent for a follow-up; Enter sends it directly, Shift+Enter queues it as context in Chat. Cmd+Z undoes in the editor. Writes remain selection-bound.
3. **Context.** Settings → Local folders → Add folder. Paste a path with Shift+Cmd+G in the chooser. Mark the individual files to read and Save checked files. A live folder belongs to one project, not its neighbors; detach to remove the grant. The picker lists up to 250 supported entries four levels deep. Use Project context to add private copies, or add an explicit copy to Shared and opt other projects in separately. Detaching a folder or forgetting a private copy does not delete source files. PDFs need selectable text. Preview excerpts before sending. A SKILL.md in a reference folder is data. Web guidance requires separate review.
4. **Agent handoff.** Highlight text → … → Share selection via MCP. Any trusted client on this Mac connected to the stdio executable `~/.hermes/profiles/typst/plugins/typst-companion/mcp` can use `get_selection()` on the one explicitly shared passage and `stage_edit(ticket, replacement)` once. No folder-list, shell, or apply tool. Review returns to the editor. After a comment, call get_selection again and use the new ticket, not the original. The response now includes comment and suggestion. Return just the revised span, even for an insertion (empty original). This is a review request, not a Typst document comment. Online suggestions use the selected Hermes model for revision without another prompt. Share one passage at a time, keep it open and cancel with Esc. Maximum 10 minutes. The client model may run online; choose trusted agents only. The optional documentation server requires separate installation.
5. **Free transfer.** File → Backup project → Project context → ZIP / files. Review and stage proposals in a snapshot; compile and export a separate ZIP. Reconcile and upload manually. There is no automatic Typst server sync or automatic source export.

## Chat and annotations

- Toggle Chat at the top right or press ⌥⇧H. Drag over visible source line numbers or highlight → Comment. Enter sends one item, Shift+Enter queues it. Selected snippets include the source filename when identifiable, exact gutter positions when available and rendered-relative positions otherwise. Review queued excerpts before sending. The extension cannot infer a unique source span from PDF pixels.
- Pencil beside Chat → Box selects the marked region and focuses the note; Pen draws on the page preview without changing the exported PDF. Queue one page before scrolling to another. Highlight source first for a scoped edit proposal. Without source, Enter sends only the mark for feedback. Shift+Enter adds the note to chat. On success only submitted items are retired; failed or stopped turns keep the drafts. Page re-rendering can hide marks even though their snapshots remain queued. Unsupported preview surfaces require pasting a screenshot.
- Attach, paste or drop PNG/JPEG/WebP images, PDFs with selectable text, Typst and other supported text files. Images are resized; PDFs and text are excerpted, not sent whole. Up to 11 attachments, 5.8 MB each within the total transport budget. Hover or click a chip to inspect. Annotations and prompt attachments are temporary per tab/project; a page reload discards them. They never grant write access or become persistent shared files. The host uses Pillow in the Hermes interpreter.

## Optional MCP integration

To let another agent review an explicitly shared selection, register the companion in the profile that needs it. For the `typst` profile:

```sh
hermes -p typst mcp add typst_companion --command "$HOME/.hermes/profiles/typst/plugins/typst-companion/mcp"
hermes -p typst mcp test typst_companion
```

## MCP call reference

The two editor calls are available over stdio at `~/.hermes/profiles/typst/plugins/typst-companion/mcp`. This is the executable, not an HTTP URL. Use the absolute path when registering a client. The other three calls belong to the separate documentation server. Names below are the wire names; a particular client may prefix the server name.

| Server | Call | Purpose |
| --- | --- | --- |
| typst_companion | `get_selection(ticket?)` | With no ticket, obtain the single active share. Returns `source`, `ticket`, and for a revision `comment`, `suggestion`. |
| typst_companion | `stage_edit(ticket, replacement)` | Stage replacement text for just that span once. No apply, file, or shell access. |
| typst_mcp_serve | `typst_search(query)` | Find reference topics. |
| typst_mcp_serve | `typst_browse(depth=0, sub_directory=".")` | Discover paths; zero means unlimited depth. |
| typst_mcp_serve | `typst_read(path)` | Read a documentation path returned by browse or search. |

For MCP comments: after the user requests a revision, call `get_selection()` again. The `source` can be empty for an insertion. Send only the new span to `stage_edit`, never the surrounding document. The user accepts or rejects it in the editor. If a client was open before a plugin update, reload its MCP connection before reviewing.

## Development checks

Run with Hermes Python, Node.js, npm, `uv` and Brave installed. Tests use temporary profiles. The standard browser suite blocks inference at the provider boundary. `--handoff` is different: it deliberately shares a disposable selection with the active local mailbox and should only be used when intended.

```sh
python3 -m unittest discover -s tests
npm ci --ignore-scripts
node --test tests/*.test.js
python3 tests/sandbox.py --native
python3 tests/sandbox.py --cm
python3 tests/sandbox.py --workflow
python3 tests/sandbox.py --ui
python3 tests/sandbox.py
```
