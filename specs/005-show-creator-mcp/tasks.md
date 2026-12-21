---

description: "Actionable dependency-ordered task list for PyroLab MCP implementation"
---

# Tasks: Integração MCP para Criação Assistida de Shows Pirotécnicos

**Input**: Design documents from `/specs/005-show-creator-mcp/`
**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/mcp-tools.md`, `contracts/live-bridge-protocol.md`, `quickstart.md`

**Tests**: Automated Vitest unit and integration tests are included per `plan.md` and `AGENTS.md` (pure domain modules, MCP tools, `.fw` security guard, and local HTTP+SSE bridge).

**Organization**: Tasks are grouped by user story (in priority order from `spec.md`) so each increment can be implemented and validated independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`..`[US5]`), applied strictly to user story phases
- Exact file paths are included in every task description

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configure MCP dependencies, isolated TypeScript/esbuild compilation for Node.js, and local CLI launcher without contaminating the 100% client-side Vite bundle.

- [X] T001 Add `@modelcontextprotocol/sdk`, `zod` (dependencies), `@types/node` (devDependency), `bin.pyrolab-mcp`, and scripts `typecheck:mcp` / `build:mcp` (self-contained single-file bundle to `dist-mcp/index.mjs` and `public/mcp/pyrolab-mcp.mjs`) in `package.json`, then install dependencies
- [X] T002 [P] Exclude `src/mcp` from `tsconfig.json` and create Node/ESM strict `tsconfig.mcp.json` covering `src/mcp` and `src/show`
- [X] T003 [P] Add `dist-mcp/` and `public/mcp/pyrolab-mcp.mjs` to `.gitignore` and create executable local MCP launcher script `mcp.sh`
- [X] T004 [P] Verify baseline frontend build (`npm run build`) and existing Vitest suite (`npm test`) defined in `package.json` pass before code changes

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Decouple `src/show/*` from Three.js so the MCP server shares a single source of truth with zero 3D/DOM dependencies, and build the core MCP session, `.fw` file guard, and `stdio` server shell.

**⚠️ CRITICAL**: Complete this phase before starting any User Story phase.

- [X] T005 Create Three.js-free pure catalog and analytical flight-time module in `src/show/FireworkCatalog.ts` defining `FireworkCatalogEntry.id`, `FireworkCatalogEntry.shortcut`, `FireworkCatalogEntry.ascentStyle`, `FireworkCatalogEntry.hasAscent`, `FireworkCatalogEntry.defaultAscentSec`, `FireworkCatalogEntry.defaultAfterglowSec`, `FireworkCatalogEntry.defaultTotalDurationSec`, `FireworkCatalogEntry.recommendedRoles`, `ColorCatalogEntry.id`, `PyroLabCatalog.fireworks`, `PyroLabCatalog.colors`, `PyroLabCatalog.limits`, and `PyroLabCatalog.coordinateGuide` per `data-model.md`
- [X] T006 Update `src/engine/presets.ts`, `src/engine/systems/RocketSystem.ts`, and `src/show/FireworkTiming.ts` to re-export and consume `FIREWORK_PRESETS`, `COLOR_OPTIONS`, and pure `estimateRocketFlightTime` from `src/show/FireworkCatalog.ts`
- [X] T007 [P] Implement strict `.fw` disk access guard in `src/mcp/FwFileAccess.ts` enforcing `.fw`-only extension validation, mandatory explicit destination path, `overwrite=false` default protection, atomic temp-file write, and v1/v2 decode/encode via `src/show/FwFormat.ts`
- [X] T008 [P] Implement active show session state manager in `src/mcp/ShowSession.ts` wrapping `ShowStore` with `McpShowSession.revision`, `McpShowSession.lastSavedPath`, `McpShowSession.lastMutationSource`, and domain validation for `ShowProject.title`, `ShowProject.durationSec`, `ShowProject.layers`, `ShowProject.cues`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, `ShowSettings.muted`, `TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`, and `TimelineViewState.timelineHeightPx` per `data-model.md`
- [X] T009 Create MCP server factory with structured actionable error formatting in `src/mcp/createMcpServer.ts` and CLI `StdioServerTransport` entrypoint with graceful shutdown in `src/mcp/index.ts`
- [X] T010 [P] Add unit tests for the pure catalog and `.fw` file guard in `tests/unit/firework-catalog.test.ts` and `tests/unit/fw-file-access.test.ts`

**Checkpoint**: Foundation ready — `src/show/*` runs in pure Node.js without `three`, `.fw` file security rules are tested, and User Story phases can proceed.

---

## Phase 3: User Story 1 - Criação Completa de um Show Personalizado por IA em Arquivo `.fw` (Priority: P1) 🎯 MVP

**Goal**: Enable an AI via MCP to create complete multi-layer firework shows with non-overlapping tracks, custom ascent/afterglow timings, and valid `.fw` v2 output, and allow the user to open them in the 100% client-side PyroLab planner via button or drag-and-drop.

**Independent Test**: Invoke `create_show`, `manage_layer`, `add_cues` (with simultaneous cues and custom timings), and `save_fw_show` to produce a `.fw` file; verify overwrite refusal without `overwrite: true`, open the `.fw` via drag-and-drop and "Abrir .fw" in PyroLab offline, and confirm all layers, tracks, timings, and settings reproduce accurately.

- [X] T011 [US1] Register `create_show`, `update_show_settings`, and `save_fw_show` tools in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`, enforcing `ShowProject.title`, `ShowProject.durationSec`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, and `ShowSettings.muted` per `data-model.md` and instructing the AI to ask the user for the destination path before saving
- [X] T012 [US1] Register `manage_layer` and `manage_track` tools in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`, validating `ShowProject.tracks`, `ShowLayer.id`, `ShowLayer.name`, `ShowLayer.collapsed`, `ShowLayer.visible`, `ShowTrack.id`, `ShowTrack.layerId`, and `ShowTrack.name` per `data-model.md` while maintaining at least 1 layer and 1 track per layer
- [X] T013 [US1] Register batch `add_cues` tool in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`, supporting `startTime` or `burstTime` synchronization, automatic non-overlapping track allocation, and validation of `ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `ShowCue.customAscentSec`, and `ShowCue.customAfterglowSec` per `data-model.md`
- [X] T014 [P] [US1] Implement offline `.fw` drag-and-drop window overlay in `src/ui/FileDropOverlay.ts` and add its minimalist dark styles in `src/style.css`
- [X] T015 [US1] Integrate `FileDropOverlay` in `src/main.ts` (active in `builder` mode, disabled in `play-show`, routing valid `.fw` drops through `handleOpenFile` with dirty confirmation and rejecting non-`.fw`/corrupt files with a discreet toast)
- [X] T016 [P] [US1] Add MCP integration tests for `create_show`, `update_show_settings`, `manage_layer`, `manage_track`, `add_cues` (including `burstTime` and `mine` validation), and `save_fw_show` in `tests/unit/mcp-server-tools.test.ts`

**Checkpoint**: MVP complete — an AI can create full `.fw` shows from scratch and users can drag-and-drop them into the 100% client-side PyroLab web app.

---

## Phase 4: User Story 2 - Consulta Guiada do Catálogo Pirotécnico e Regras do PyroLab pela IA (Priority: P1)

**Goal**: Give any AI with zero codebase context full structured discovery of all 17 firework types, 9 chemical color palettes, timing profiles, sky coordinates, domain limits, and a guided creation prompt.

**Independent Test**: Connect a fresh MCP client without repository context, call `get_pyrolab_catalog`, read `pyrolab://catalog`, inspect `create_custom_fireworks_show` prompt, and trigger invalid-input calls verifying clear, actionable error responses.

- [X] T017 [US2] Register `get_pyrolab_catalog` tool and `pyrolab://catalog` read-only resource in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`, returning `PyroLabCatalog.fireworks`, `PyroLabCatalog.colors`, `PyroLabCatalog.limits`, and `PyroLabCatalog.coordinateGuide` from `src/show/FireworkCatalog.ts` per `data-model.md`
- [X] T018 [US2] Register guided workflow prompt `create_custom_fireworks_show` in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`
- [X] T019 [P] [US2] Extend `tests/unit/mcp-server-tools.test.ts` to verify `get_pyrolab_catalog`, `pyrolab://catalog`, `create_custom_fireworks_show`, and actionable validation errors for invalid types, palettes, coordinates, and `mine` ascent overrides

**Checkpoint**: User Stories 1 and 2 (both P1) are independently functional and verified.

---

## Phase 5: User Story 3 - Composição Coreográfica de Alto Nível, Inspeção e Diagnóstico de Qualidade (Priority: P2)

**Goal**: Provide 6 high-level choreography pattern composers (`salvo`, `fan`, `wave`, `symmetric_pair`, `rhythm`, `finale`), token-efficient show inspection (`inspect_show` + `pyrolab://show/current`), and deterministic non-blocking quality diagnostics (`diagnose_show`).

**Independent Test**: Build a multi-act show using `compose_choreography`, verify balanced coordinates and zero track overlap, run `inspect_show`, and run `diagnose_show` against controlled fixtures (long gap, spatial cluster, launch overload, horizontal imbalance, hidden layer with cues, trailing silence) confirming every warning is reported without blocking `save_fw_show`.

- [X] T020 [P] [US3] Implement the 6 high-level choreography composers (`salvo`, `fan`, `wave`, `symmetric_pair`, `rhythm`, `finale`) in `src/show/ShowChoreography.ts`, validating `ChoreographyPatternSpec.pattern`, `ChoreographyPatternSpec.count`, `ChoreographyPatternSpec.timeSec`, `ChoreographyPatternSpec.startTime`, `ChoreographyPatternSpec.types`, `ChoreographyPatternSpec.colors`, `ChoreographyPatternSpec.stepSec`, `ChoreographyPatternSpec.direction`, `ChoreographyPatternSpec.durationSec`, `ChoreographyPatternSpec.pairs`, `ChoreographyPatternSpec.spreadX`, `ChoreographyPatternSpec.y`, `ChoreographyPatternSpec.beats`, `ChoreographyPatternSpec.bpm`, `ChoreographyPatternSpec.intervalSec`, `ChoreographyPatternSpec.xPattern`, `ChoreographyPatternSpec.intensity`, and `ChoreographyPatternSpec.includeGroundMines` per `data-model.md`
- [X] T021 [P] [US3] Implement deterministic non-blocking `diagnoseShow()` and compact `inspectShow()` in `src/show/ShowDiagnostics.ts` covering `DiagnosticIssue.severity`, `DiagnosticIssue.category`, `ShowDiagnosticsReport.ok`, `ShowDiagnosticsReport.metrics`, `ShowDiagnosticsReport.issues`, `DiagnoseOptions.maxGapSec`, `DiagnoseOptions.maxClusterBursts`, `DiagnoseOptions.maxConcurrentLaunches`, `DiagnoseOptions.imbalanceThresholdPct`, and `DiagnoseOptions.maxTrailingSilenceSec` per `data-model.md`
- [X] T022 [US3] Register `compose_choreography`, `inspect_show`, `diagnose_show` tools and `pyrolab://show/current` resource in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`
- [X] T023 [P] [US3] Add unit tests covering all 6 choreography patterns, sky bounds, burst-time alignment, and non-overlapping track allocation in `tests/unit/show-choreography.test.ts`
- [X] T024 [P] [US3] Add unit tests covering all 7 diagnostic categories, configurable thresholds, non-blocking semantics, and `inspectShow()` timeline buckets in `tests/unit/show-diagnostics.test.ts`
- [X] T025 [US3] Extend `tests/unit/mcp-server-tools.test.ts` to test `compose_choreography`, `inspect_show`, `diagnose_show`, and `pyrolab://show/current` end-to-end

**Checkpoint**: AI can rapidly compose expressive multi-act shows, inspect timeline structure, and self-diagnose choreography quality.

---

## Phase 6: User Story 4 - Refinamento Iterativo e Edição Completa de Shows `.fw` Existentes (Priority: P2)

**Goal**: Enable opening existing `.fw` shows (v1 and v2) and selectively updating or removing cues/layers/settings while preserving 100% of untouched authorial state.

**Independent Test**: Load a pre-saved `.fw` file with custom layer names, a hidden layer, collapsed state, and custom ascent/afterglow timings via `open_fw_show`; selectively update one layer's color palette and shift a time window via `update_cues`; remove specific cues via `remove_cues`; save and verify all untouched attributes match bit-for-bit.

- [X] T026 [US4] Implement selective batch cue update (`updateCues` with IDs/filters, `burstTime`, `shiftTimeSec`, `targetLayerId`, and nullable custom timing resets) and filtered cue removal (`removeCues`) in `src/mcp/ShowSession.ts` preserving untouched `ShowLayer`, `ShowTrack`, `ShowCue`, `ShowSettings`, and `TimelineViewState` fields per `data-model.md`
- [X] T027 [US4] Register `open_fw_show`, `update_cues`, and `remove_cues` tools in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`
- [X] T028 [P] [US4] Extend `tests/unit/mcp-server-tools.test.ts` with v1/v2 `.fw` open-edit-save round-trip tests confirming 100% preservation of unmodified layers, visibility, collapsed state, custom timings, and global settings

**Checkpoint**: Iterative editing of existing user-made and AI-made `.fw` shows is complete and lossless.

---

## Phase 7: User Story 5 - Sincronização ao Vivo Opcional com a Aba Aberta do PyroLab (Priority: P2)

**Goal**: Add an opt-in, loopback-only (`127.0.0.1`) live sync bridge protected by a short pairing code so the open PyroLab browser tab and local MCP stay bidirectionally synchronized with quick `"Desfazer"` undo and preview-only playback control, while keeping PyroLab 100% offline with zero network calls when disconnected.

**Independent Test**: Verify 0 network requests when PyroLab opens normally; start bridge via `get_live_bridge_status`, connect using the pairing code (or `?mcpToken` prefilled link stripped from URL), push an AI show update (`sync_to_browser`) confirming `<1s` UI update + `"Desfazer"` undo, make a manual browser edit verifying bidirectional mirroring (`pull_from_browser`), test `control_browser_preview`, enter `Play Show` verifying updates/commands are safely rejected (`play-show-active`), and disconnect confirming show preservation.

- [X] T029 [P] [US5] Implement loopback-only (`127.0.0.1`) HTTP+SSE bridge server in `src/mcp/LiveBridgeServer.ts` per `contracts/live-bridge-protocol.md` (preserving non-empty MCP drafts on `reason: 'handshake'` while mirroring `reason: 'manual_edit'` immediately), enforcing `LiveBridgeState.host`, `LiveBridgeState.port`, `LiveBridgeState.pairingCode`, `LiveBridgeState.connectUrl`, `BrowserTabStatus.mode`, `BrowserTabStatus.playbackState`, `BrowserTabStatus.playheadSec`, `BrowserTabStatus.isDirty`, and `BrowserTabStatus.audioUnlocked` per `data-model.md`
- [X] T030 [US5] Register `get_live_bridge_status`, `sync_to_browser`, `pull_from_browser`, and `control_browser_preview` tools in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md` and wire `LiveBridgeServer` lifecycle/shutdown into `src/mcp/index.ts`
- [X] T031 [P] [US5] Extend `src/ui/ToastOverlay.ts` and `src/style.css` to support an optional inline action button (e.g., `"Desfazer"`) on discreet toast notifications
- [X] T032 [P] [US5] Implement optional client-side bridge connector in `src/ui/McpBridgeClient.ts` per `contracts/live-bridge-protocol.md` (OFF by default with 0 network calls until explicit connect, SSE + `fetch` with `reason: 'handshake' | 'manual_edit' | 'status'`, 150ms debounce and echo suppression, `AiUndoSnapshot.previousProject`, `AiUndoSnapshot.previousDirty`, `AiUndoSnapshot.receivedAtIso`, and `AiUndoSnapshot.label` per `data-model.md`, and strict `Play Show` protection)
- [X] T033 [US5] Add discrete `"MCP"` status button and pairing/status/undo popover to `src/ui/TopBar.ts` and responsive dark styling (compatible with half-screen 16:9 layout) in `src/style.css`
- [X] T034 [US5] Wire `McpBridgeClient`, `?mcpToken`/`?mcpPort` immediate URL stripping + popover prefill, bidirectional store sync, quick `"Desfazer"` undo restore, and preview-only command handling (including suspended-audio toast notice and `Play Show` lock) in `src/main.ts`
- [X] T035 [P] [US5] Add integration tests for `LiveBridgeServer` (`127.0.0.1` binding, 401/200 pairing auth, SSE push, handshake preservation vs manual-edit mirroring, `play-show-active` rejection, and clean disconnect) in `tests/unit/live-bridge.test.ts` and client unit tests (`0` network calls when disconnected, `?mcpToken` strip, echo suppression, undo stack, and `play-show-active` guard) in `tests/unit/mcp-bridge-client.test.ts`
- [X] T036 [US5] Extend `tests/unit/mcp-server-tools.test.ts` to test `get_live_bridge_status`, `sync_to_browser`, `pull_from_browser`, and `control_browser_preview` against a running local bridge instance

**Checkpoint**: All 5 user stories (file-based `.fw` workflow, catalog discovery, choreography/diagnostics, iterative `.fw` editing, and optional local live sync) are independently complete and tested.

---

## Phase 8: User Story 6 - Auto-Instalação Assistida do MCP por Prompt/Link a partir do Site Estático (Priority: P2)

**Goal**: Deliver the MCP server as a single zero-install static artifact (`public/mcp/pyrolab-mcp.mjs`, supporting both default `stdio` and optional `--http` loopback mode) alongside a static agent-first guide (`public/mcp/install.md`) and a 1-click **"Copiar prompt para IA"** section inside the `MCP` popover so AI agents can self-install and configure the MCP locally without any backend server.

**Independent Test**: Open the static PyroLab build, open the `MCP` popover, click **"Copiar prompt para IA"** and verify the copied prompt points to the current site's `/mcp/install.md` and `/mcp/pyrolab-mcp.mjs`; copy `public/mcp/pyrolab-mcp.mjs` into an isolated temp folder with no `node_modules` and verify it runs cleanly in both `stdio` and `--http` (`127.0.0.1`) modes answering `get_pyrolab_catalog`.

- [X] T037 [US6] Add optional `--http` loopback Streamable HTTP transport (`127.0.0.1`, configurable `--port` / `PYROLAB_MCP_PORT`, default `47822`) alongside default `stdio` in `src/mcp/index.ts` and configure self-contained bundling (all dependencies embedded, zero external `node_modules`) into `dist-mcp/index.mjs` and `public/mcp/pyrolab-mcp.mjs` in `package.json`
- [X] T038 [P] [US6] Create static agent-first installation guide (with step-by-step self-install commands for `stdio` and `--http`, verification via `get_pyrolab_catalog`, and manual fallback instructions) in `public/mcp/install.md`
- [X] T039 [US6] Add `"Instalar via IA"` section inside the `MCP` popover in `src/ui/TopBar.ts` and `src/style.css` with 1-click **"Copiar prompt para IA"** (dynamically using `window.location.origin` for `/mcp/install.md` and `/mcp/pyrolab-mcp.mjs`), direct guide link, and manual `.mjs` download link
- [X] T040 [P] [US6] Add standalone bundle and `--http` loopback MCP verification tests (executing the bundled `public/mcp/pyrolab-mcp.mjs` outside the repo with zero `node_modules` in both `stdio` and `--http` modes) in `tests/unit/mcp-standalone.test.ts`

**Checkpoint**: Any user can copy 1 prompt from the 100% static PyroLab site and have their local AI agent self-install, configure, and verify the PyroLab MCP automatically.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: User documentation, repository guide updates, full build/bundle isolation checks, and end-to-end smoke validation per `quickstart.md`.

- [X] T041 [P] Write concise Portuguese user documentation in `README-MCP.md` covering 1-click AI prompt self-install, manual MCP client configuration (`stdio` and `--http`), `.fw` workflow/drag-and-drop, and optional live sync pairing (`FR-015`, `FR-016`)
- [X] T042 [P] Update `AGENTS.md` with the new `src/mcp/` structure, `public/mcp/` static distribution, `src/show/` additions (`FireworkCatalog.ts`, `ShowChoreography.ts`, `ShowDiagnostics.ts`), `src/ui/` additions (`FileDropOverlay.ts`, `McpBridgeClient.ts`), and `build:mcp` / `typecheck:mcp` commands
- [X] T043 Run full verification suite from `package.json`: `npm test`, `npm run typecheck:mcp`, `npm run build:mcp`, and `npm run build` (confirming frontend JS in `dist/assets/` has zero Node.js/MCP imports and `dist/mcp/` contains `install.md` + `pyrolab-mcp.mjs`)
- [X] T044 Run end-to-end smoke validation matching `specs/005-show-creator-mcp/quickstart.md` (standalone `pyrolab-mcp.mjs` over `stdio` and `--http`, catalog + choreography + diagnostics + `.fw` save guard, and loopback live bridge pairing/rejection)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately.
- **Foundational (Phase 2)**: Depends on Setup (Phase 1) — **BLOCKS all User Stories**.
- **User Stories (Phases 3–8)**: All depend on Foundational (Phase 2):
  - **US1 (P1 🎯 MVP)** and **US2 (P1)** can run in parallel once Phase 2 is done (note: shared edits to `src/mcp/createMcpServer.ts` should be sequenced or split cleanly).
  - **US3 (P2)** (`ShowChoreography.ts`, `ShowDiagnostics.ts`) can be developed in parallel with US1/US2 and wired into `createMcpServer.ts`.
  - **US4 (P2)** depends on `ShowSession.ts` and `FwFileAccess.ts` (Phase 2) and extends `createMcpServer.ts`.
  - **US5 (P2)** (`LiveBridgeServer.ts`, `McpBridgeClient.ts`, `TopBar.ts`, `ToastOverlay.ts`) is largely independent of US3/US4 and can proceed after Phase 2.
  - **US6 (P2)** (`public/mcp/install.md`, self-contained `pyrolab-mcp.mjs`, `--http` mode, `"Instalar via IA"` in `TopBar.ts`) extends `src/mcp/index.ts` and `TopBar.ts` after US5.
- **Polish (Phase 9)**: Depends on completion of all desired User Story phases.

### Parallel Execution Examples

**Foundational (Phase 2)**:
```text
T005 → T006 (catalog decoupling)
  in parallel with:
T007 (FwFileAccess.ts)
T008 (ShowSession.ts)
```

**User Story 1 (Phase 3)**:
```text
T011 → T012 → T013 (MCP core authoring tools in src/mcp/createMcpServer.ts)
  in parallel with:
T014 → T015 (FileDropOverlay.ts + src/main.ts drag-and-drop)
```

**User Story 3 (Phase 5)**:
```text
T020 (src/show/ShowChoreography.ts) + T023 (tests/unit/show-choreography.test.ts)
  in parallel with:
T021 (src/show/ShowDiagnostics.ts) + T024 (tests/unit/show-diagnostics.test.ts)
```

**User Story 5 (Phase 7)**:
```text
T029 (src/mcp/LiveBridgeServer.ts) + T035 (tests/unit/live-bridge.test.ts)
  in parallel with:
T031 (src/ui/ToastOverlay.ts)
T032 (src/ui/McpBridgeClient.ts)
```

---

## Implementation Strategy

### MVP First (User Stories 1 & 2 — P1)

1. Complete **Phase 1 (Setup)** and **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** and **Phase 4 (US2)** — delivers a fully usable, self-documenting MCP server that creates valid `.fw` shows plus offline drag-and-drop in PyroLab.
3. Validate independently via `npm test`, `npm run build`, and `npm run build:mcp`.

### Incremental Delivery (P2 Enhancements)

4. Add **Phase 5 (US3)**: high-level choreography composers + `inspect_show` + non-blocking `diagnose_show`.
5. Add **Phase 6 (US4)**: full iterative `.fw` v1/v2 open/edit/save workflow.
6. Add **Phase 7 (US5)**: optional loopback-only live sync bridge with pairing code, bidirectional mirroring, quick `"Desfazer"`, and `Play Preview` control.
7. Add **Phase 8 (US6)**: self-contained static MCP distribution (`public/mcp/pyrolab-mcp.mjs` + `public/mcp/install.md`), `--http` loopback transport, and 1-click **"Copiar prompt para IA"** in `TopBar`.
8. Finish with **Phase 9 (Polish)**: `README-MCP.md`, `AGENTS.md`, full build checks, and `quickstart.md` smoke test.
