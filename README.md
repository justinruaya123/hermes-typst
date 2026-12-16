# Hermes for Typst

**Edit a passage without leaving the Typst web editor.** Select text, describe the change, and review the proposed lines beside the original. Accept one change, revise the next, or keep your wording.

![Two inline suggestions in a sample Typst file. Line 303 changes the heading size from 16pt to 18pt. Line 305 changes the gutter.](docs/inline-review.png)

> Try this: select a proof and ask, “Explain the last step in one sentence. Keep my notation.” With **Context on**, Hermes can read the surrounding passage and up to two nearby worked examples. Only your selection is editable by default.

| While you write | What you can do |
| --- | --- |
| Complete a command | Type `#fig` and press **Tab** when `ure()` appears. Suggestions run locally. |
| Review an edit | **Tab** moves between changes, **Enter** accepts one, **Esc** rejects one. Use **⌘Z** to undo. |
| Discuss the PDF | Draw a box around a figure and send a question. The mark stays out of the exported PDF. |
| Work with others | If the source changes during review, the companion stops the edit instead of guessing where it belongs. |

## Quick start

**For Apple Silicon Macs running Brave.** A free Typst account works. You'll need [Hermes Agent](https://hermes-agent.nousresearch.com/docs/), access to its OpenAI Codex provider, Apple Command Line Tools, and [Typst CLI](https://github.com/typst/typst) installed with `brew install typst`. Model usage may cost extra.

### 1. Get the project

Choose **Code → Download ZIP** on GitHub. Unzip it in a permanent folder and open a terminal there. Use the full repository, which includes both the browser extension and the Hermes plugin.

### 2. Set up a separate Hermes profile

```sh
hermes profile create typst --no-alias --no-credentials --no-skills
hermes -p typst model
```

Already have a `typst` profile? Skip the first command. Choose **OpenAI Codex** and a GPT model. Hermes may reuse an existing sign-in. On first run, let Hermes finish installing its default plugins.

### 3. Install the companion

Run this from the project root in a terminal that uses **Hermes’s Python environment**. The first check stops the install if a required module is missing. [Python setup and troubleshooting](docs/guide.md#python-environment)

```sh
(
  set -eu
  PY="${TYPST_PYTHON:-python3}"
  "$PY" -c 'import hermes_cli, mcp, websockets, sympy, PIL'
  clang -fobjc-arc -framework Foundation -framework PDFKit host/pdf.m -o host/readpdf
  HERMES_HOME="$HOME/.hermes/profiles/typst" "$PY" packaging/install_profile.py
  hermes -p typst plugins enable typst-companion --no-allow-tool-override
  "$PY" packaging/local.py
  "$PY" packaging/doctor.py
)
```

Look for **Authenticated relay** with `'chat': True` and **PDF reader executable: True**. The installer starts a local service and generates a private key. Keep this folder in place and never share `extension/local.js`.

### 4. Connect Brave

Open `brave://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `extension/` folder. Reload [Typst](https://typst.app/), open a project, and choose **Hermes → Connect this tab**. Try `/math factor 1 0 -4` in Chat. You should see `(x - 2)*(x + 2)` without a model call.

## What leaves your Mac?

**Send** starts an online request immediately. It can include selected text, nearby context, project guidance, attachments, and chat history. Use **Selection only** to omit automatic nearby excerpts. Review attached files separately. **Stop** cancels an active request but cannot recall data already sent.

The local bridge handles editor access, completion, symbolic math, and compilation. It does not sync a local folder to the Typst cloud. Review a proposed edit before accepting it into a shared file.

[Usage, troubleshooting and MCP](docs/guide.md) · [Shared documents and undo](docs/collaboration.md)

Independent integration. Tested with Brave on macOS; changes to the Typst editor or Hermes APIs can affect compatibility.
