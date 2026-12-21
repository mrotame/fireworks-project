# Contract: MCP Tools & Resources Extensions (`src/mcp/*`)

**Feature**: `009-scenarios-night-beach`  
**Scope**: Backward-compatible extensions to existing PyroLab MCP tools/resources (keeping the 17-tool registry clean and atomic).

---

## 1. `get_pyrolab_catalog` (Tool) & `pyrolab://catalog` (Resource)

Adds two top-level/limit fields to `PyroLabCatalog`:

```json
{
  "scenarios": [
    {
      "id": "black",
      "name": "Fundo Preto",
      "shortDescription": "Céu noturno minimalista totalmente preto",
      "includesWaterSurface": false,
      "hasAmbientAnimation": false
    },
    {
      "id": "night-beach",
      "name": "Praia à Noite",
      "shortDescription": "Cenário 3D costeiro noturno com nuvens volumétricas, ondas quebrando e areia úmida",
      "includesWaterSurface": true,
      "hasAmbientAnimation": true
    }
  ],
  "limits": {
    "camera": {
      "defaultPose": { "x": 0, "y": 17, "z": 66, "yawDeg": 0, "pitchDeg": 4.33 },
      "x": { "min": -180, "max": 180 },
      "y": { "min": 0.2, "max": 110, "surfaceClearance": 1.8 },
      "z": { "min": -140, "max": 180 },
      "yawDeg": { "min": -180, "max": 180, "zeroMeaning": "0° olha de frente para o mar/palco (-Z), +90° direita, -90° esquerda, ±180° costas" },
      "pitchDeg": { "min": -82, "max": 82, "zeroMeaning": "0° horizontal; positivo olha para cima, negativo olha para baixo" }
    }
  }
}
```

---

## 2. `create_show` (Tool)

Extends `settings` input object (all fields optional, 100% backward compatible):

```ts
settings?: {
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: 'black' | 'night-beach';
  camera?: {
    x?: number;
    y?: number;
    z?: number;
    yawDeg?: number;
    pitchDeg?: number;
  };
}
```

- Omitted `scenario` defaults to `'black'`.
- Omitted `camera` defaults to `undefined` (`DEFAULT_CAMERA_POSE`).
- Partial `camera` fills unspecified axes from `DEFAULT_CAMERA_POSE` and validates every provided field against `CAMERA_LIMITS` (throwing `McpDomainError('INVALID_INPUT')` on invalid values).

---

## 3. `update_show_settings` (Tool)

Extends input schema (all fields optional):

```ts
{
  title?: string;
  durationSec?: number;
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: 'black' | 'night-beach';
  /** Partial or full 3D camera pose (merges over current resolved pose); pass null to reset camera to default */
  camera?: {
    x?: number;
    y?: number;
    z?: number;
    yawDeg?: number;
    pitchDeg?: number;
  } | null;
}
```

**Validation & Behavior**:
- Invalid `scenario` → `McpDomainError('INVALID_SCENARIO', ..., validScenarios: SCENARIO_ORDER)`.
- Out-of-bounds or non-finite `camera` component → `McpDomainError('INVALID_INPUT', ...)` with actionable bounds guidance.
- `camera: null` → clears custom camera (resets to default frontal framing).
- Partial `camera` object (e.g. `{ y: 28, pitchDeg: -8 }`) merges over the show's current resolved camera pose, then validates and applies coastal floor clearance if `scenario === 'night-beach'`.
- Response payload includes `settings` plus resolved `cameraView: { mode: 'default' | 'custom', pose: CameraPose }` and `warnings` (optional non-blocking warning if `waterEnabled: true` is set while `scenario === 'night-beach'`, noting that the 3D beach already includes its own ocean surface).

---

## 4. `inspect_show` (Tool) & `pyrolab://show/current` (Resource)

`ShowInspectionSummary` includes:
- `settings`: `{ waterEnabled, loopShow, muted, scenario, camera? }`
- `cameraView`: `{ mode: 'default' | 'custom', pose: { x, y, z, yawDeg, pitchDeg } }`

---

## 5. `open_fw_show`, `save_fw_show`, & Live Bridge Sync (`sync_to_browser` / `pull_from_browser`)

- `open_fw_show` reads `.fw` v1–v5 and returns updated `show` inspection including `settings.scenario` and `cameraView`.
- `save_fw_show` writes `.fw` v5 preserving `scenario` and custom `camera`.
- `sync_to_browser` and `pull_from_browser` serialize over `.fw` v5 automatically, syncing scenario switches and 3D camera changes bidirectionally in real time between MCP session and browser tab (respecting Play Show protection and AI Undo snapshots).
