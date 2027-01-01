# Changelog

## Unreleased

- Projects: a folder of blocks, `boards/<project>/<block>.md`; each block has its own chat, step and agent
- Project page shows the live blocks side by side, each canvas next to its chat
- The agent of a block can read sibling blocks but edit only its own file
- New layout: breadcrumbs, step card in the agent panel, colour palette on the canvas
- Long sticker stacks wrap into extra grid columns
- Project page: two blocks per row
- Fix: Safari trackpad pinch zoomed every canvas of a project page at once

## 0.2.0 — 2026-10-30

- Comments panel: agent messages pinned to stickers, questions with answer buttons
- Board agent: headless Claude Code session per board, live status, read-only tools
- Header keys `repo:` and `model:`
- Fix: stickers were deleted when the canvas reset on page load

## 0.1.0 — 2026-10-30

- Plain-text board format with flows, branches, stable ids and attached questions
- Live Excalidraw canvas with snap-to-grid layout
- Mouse edits written back to the file: move, rename, add, delete, duplicate
- Free-form arrows and shapes kept in a sidecar layout file
- Session step strip (`phase:`)
