# WXT Vue File Input Ownership Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove global ID lookup from Vue-owned book and annotation file-picker actions while preserving their browser and accessibility behavior.

**Architecture:** `ReaderStore` carries a monotonically increasing transient file-picker request token. `OverlayControls.vue`, which owns the book input, watches that token and clicks a template ref; `ToolsPanel.vue` directly uses a template ref for its annotation import input.

**Tech Stack:** WXT, Vue 3, TypeScript, Pinia, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-11-wxt-vue-file-input-ownership-design.md`

## Global Constraints

- Preserve existing input IDs, accepted formats, `label[for]` associations and accessible names.
- Preserve one picker action per Enter, Space or retry activation and one import per file change.
- Do not change root extension entry, IndexedDB schema v2, backup format, AI disabled state or visual design.
- Keep Foliate/PDF.js host and rendered-root lookup outside this slice.

## Review Focus

- A request emitted before `OverlayControls` mounts must not replay unexpectedly after mount; the token watch is non-immediate.
- Repeated requests in one mount must each open the picker exactly once; component tests exercise four keyboard requests and one retry request.
- Native label mouse activation must not be doubled by the request channel; existing `for="file-input"` behavior remains untouched.
- An inactive annotation session must not open its import picker; existing capture guard remains ahead of the ref click.
- Unmount/remount must not retain stale DOM nodes; Vue template refs and watcher lifecycle provide automatic cleanup.

---

### Task 1: Route book picker requests through the input owner

**Files:**
- Modify: `tests/vue-shell.test.ts`
- Modify: `entrypoints/reader/stores/reader.ts`
- Modify: `entrypoints/reader/components/TopBar.vue`
- Modify: `entrypoints/reader/components/WelcomeLibrary.vue`
- Modify: `entrypoints/reader/components/ReaderWorkspace.vue`
- Modify: `entrypoints/reader/components/OverlayControls.vue`

**Interfaces:**
- Produces: `ReaderStore.filePickerRequest: number` and `requestFilePicker(): void`.
- Consumes: `OverlayControls` watches `filePickerRequest` and clicks `fileInput: HTMLInputElement | null`.

- [x] Add a mounted-app test that throws if `document.getElementById('file-input')` is called, then verifies TopBar/Welcome keyboard activation and error retry each click the real hidden input exactly once.
- [x] Run the focused test and confirm failure on the current global ID lookup.
- [x] Add the transient request token/action, route the three requesters through it, and give the input owner a template ref plus non-immediate watcher.
- [x] Run `npx vitest run tests/vue-shell.test.ts`; expect all Vue shell tests to pass.

### Task 2: Give annotation import to its template owner

**Files:**
- Modify: `tests/pdf-annotation-components.test.ts`
- Modify: `entrypoints/reader/components/ToolsPanel.vue`
- Modify: `CHANGELOG.md`
- Modify: `docs/MIGRATION.md`
- Modify: `docs/ROADMAP.md`

**Interfaces:**
- Consumes: active annotation session guard already enforced by `captureAnnotationControl(event)`.
- Produces: `annotationImportInput: HTMLInputElement | null` template ref used only inside `ToolsPanel.vue`.

- [x] Add a component test that throws if `annotation-import-input` is queried globally and verifies the active import button clears and clicks the actual input once.
- [x] Run the focused test and confirm failure on the current global ID lookup.
- [x] Replace the lookup with a Vue template ref without changing the capture guard or change handler.
- [x] Update changelog, migration notes, roadmap progress and Vitest count after the final suite.
- [x] Run `npm run check`, `npm test`, `npm run build:wxt:verify`, and related WXT Edge Playwright specs; expect all gates green.
- [x] Request one independent whole-diff review and resolve all Critical/Important findings.

Delivery: commit this completed slice, push `main`, and verify the remote SHA against the local commit.
