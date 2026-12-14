# WXT PDF Host Ownership Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use Vue-owned PDF hosts for rendering, search and annotations.

**Architecture:** ReaderWorkspace exposes its template refs as a typed pair and binds the search root to its own lifecycle. App forwards the getter, and main retrieves the pair once after preflight and passes it to the engine and annotation synchronization.

**Tech Stack:** Vue 3, WXT, Pinia, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-wxt-pdf-host-ownership-design.md`

## Global Constraints

- Preserve DOM IDs, search and annotation behavior, PDF.js host contract, stable root entry, paused AI and persistence format.
- Never pass a host to the engine before preflight passes or without both nodes.

## Review Focus

- An earlier same-ID element cannot intercept search cleanup.
- Unmount removes search marks without touching unrelated content; failed preflight makes the exposed getter return null.
- Edge PDF rendering, search, annotations and reopening must continue to work with the same page root.

### Task 1: Hand off PDF hosts from the workspace

**Files:** `tests/vue-shell.test.ts`, `entrypoints/reader/App.vue`, `entrypoints/reader/main.ts`, `entrypoints/reader/components/ReaderWorkspace.vue`, `entrypoints/reader/components/ToolsPanel.vue`, changelog and migration/roadmap docs.

**Interfaces:** Workspace and App expose `getPdfHost(): PdfSessionHost | null`; Workspace owns `pdfSearch.attachRoot(HTMLElement | null)`.

- [x] Add a mounted regression with an earlier duplicate ID: completed PDF search marks the active text, clearing it removes its mark, and an unrelated mark remains untouched. Cover getter availability across the failed-preflight view.
- [x] Run focused Vitest. Expected: RED on the wrong search root.
- [x] Bind viewport/pages with template refs, move search attach/detach to ReaderWorkspace, forward the getter from App, and reuse the returned host in main for PDF.js and annotations.
- [x] Run focused Vitest. Expected: both regressions pass.
- [x] Run full Vitest, static checks, WXT build parity and PDF/data-continuity Edge specs. Expected: all pass (402 unit tests, 220 build files checked, 14 Edge tests).
- [x] Update the changelog, migration notes and roadmap.

Delivery gate: independently review the complete diff before fast-forwarding into main and pushing.
