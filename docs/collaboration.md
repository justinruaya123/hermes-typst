# Accepting changes in a shared document

A selection is a short-lived authorization for **that exact span**, not a search string. A duplicate sentence elsewhere is never an alternate target. Partner activity can arrive while generation, review or acceptance is in progress.

1. Bind the current project URL, editor, file identity when known, original text and offsets. A CodeMirror adapter can additionally hold the immutable document object in the page. It has no network, credential, plugin, or transcript access. The browser isolates page and extension worlds, so the adapter receives only JSON range requests with per-binding tickets.
2. A redecoration may replace DOM nodes. If the CodeMirror document is unchanged, reconstruct the DOM range and check the current selection. Reject an actual content change, focus loss with ambiguous selection, or file switch. Do not guess by searching for text. No background response makes a write.
3. Apply one reviewed patch using an `input.hermes` transaction in supported CodeMirror views and verify editor state and rendered text. When there is no view adapter, the guarded browser fallback does not prove cloud persistence. A failed transaction must never be retried blindly. A change arriving during readback stops the remaining edits; check the document before retrying.
4. Use **Changes** for conflicts and local checkpoints. A revert is a new proposal for the same file and matching post-edit fingerprint. Deny or reselect the exact text if a coauthor intervened. No document-wide reset. Local history can contain excerpts; it is not stored in Git.

## Reading a change

In supported CodeMirror views, source lines retain their editor numbers. A green row is a preview, not editable source. Its number is the destination line if pending changes are accepted, excluding denied edits. For example, a new line before L5 moves its proposed replacement to L6. Denying that insertion restores L5. Control positions follow the active row on the editor scroll surface. A virtualized page can remove the row entirely; the companion hides its controls until the same immutable range is visible again. Ordinary undecorated text fields use a separate review surface, not fabricated file numbers.

## Regression test

Use `npm ci --ignore-scripts`, then run `python3 tests/sandbox.py --cm` with the Hermes interpreter. This bundles real CodeMirror into a temporary browser page and uses an isolated local MCP proposal. It checks redecoration, one change, reject, one-step undo, accept-all, another undo, an incoming document transaction and the retained conflict. No model or real Typst document is used. It is not a two-user Typst server test.