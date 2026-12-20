# Contratos Públicos, Eventos e UI — Evolução do PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Spec**: [`../spec.md`](../spec.md)

Define as fronteiras desacopladas entre motor físico, áudio, UI e configuração de URL.

---

## 1. Contrato de Áudio (`FireworkAudioEvents` em `src/types.ts` — `INV-07`)

O motor (`src/engine/`) nunca importa `AudioContext`, `GainNode` ou qualquer módulo de `src/audio/`.

| Método | Assinatura | Semântica |
| :--- | :--- | :--- |
| `onLaunch` | `(pan: number, style: AscentStyle, flightTimeSec?: number) => void` | Dispara som de morteiro + propulsão. Quando `style === 'whistle'`, usa `dur = clamp(flightTimeSec ?? 0.72, 0.50, 1.35)` com pico em `dur * 0.48` e decaimento em `dur`. Quando `style === 'none'` (`mine`), não é chamado. |
| `onBurst` | `(pan: number, dist3D: number, weight: number, type: FireworkTypeId) => void` | `dist3D` em metros de mundo a partir de `camera.position`. Atraso acústico: `max(0.02, ((dist3D - 45) / 343) * 0.65)`. LPF: `clamp(14000 * exp(-0.018 * (dist3D - 50)), 1400, 14000)` Hz. Slot pool `'long'` (`0..7`). |
| `onCrossetteSnap` | `(pan: number, dist3D?: number) => void` | Throttle `0.022 s`. Slot pool `'short'` (`8..15`). |
| `onCracklePop` | `(pan: number, dist3D?: number) => void` | Throttle `0.014 s`. Slot pool `'short'` (`8..15`). Usado por `crackling` e `timerain`. |
| `onSalute` | `(pan: number, dist3D: number, weight: number) => void` | Pulso seco de alta pressão (`bandpass 180 Hz, Q 1.2` + sub `118→26 Hz`). Slot pool `'long'` (`0..7`). Acionado por `multibreak` (quebra final) e `mine`. |

**Invariante de silêncio/bloqueio:** se `muted === true` ou `ctx === null`, todos os métodos retornam imediatamente sem exceção.

---

## 2. Contrato da Sidebar (`SidebarCallbacks` em `src/ui/Sidebar.ts`)

```typescript
export interface SidebarCallbacks {
  onSelectType(id: FireworkTypeId): void;
  onSelectColor(id: ColorPaletteId): void;
  onToggleMute(): boolean;
  onToggleWater(enabled: boolean): void; // M10: sempre inicia false, sem localStorage
}
```

### Controles e Atalhos Obrigatórios

| Controle / Tecla | Efeito | Fase |
| :--- | :--- | :---: |
| `1–0` | Seleciona um dos 10 fogos clássicos | Existente |
| `Q, W, E, R, T, Y, U` | Seleciona `falling-leaves`, `ring`, `heart`, `saturn`, `multibreak`, `timerain`, `mine` (case-insensitive) | Fase 2 |
| `M` | Alterna mudo (`onToggleMute`) | Existente |
| `Tab` | Recolhe / expande sidebar | Existente |
| Botão "Reflexo / Horizonte" | Alterna camada de água `M10` (`onToggleWater`); inicia `false` em todo carregamento; **sem** atalho de teclado | Fase 3 |

---

## 3. Contrato de Telemetria e Flags de URL (`src/main.ts`)

- **Flags de query string (somente leitura na inicialização):**
  - `?cpu=1` → força `GpuSparkSystem` desligado (`mode: 'cpu'`, caminho `SparkPool` + `M14`).
  - `?debug=1` → monta mini overlay discreto (`pointer-events: none`, canto inferior/superior oposto à sidebar) exibindo `EngineStats` atualizado em baixa frequência (`~4 Hz`, evitando reflow por frame). Sem `?debug=1`, nenhum DOM de telemetria é criado.
- **Formato de `EngineStats`:**
  ```typescript
  export interface EngineStats {
    rockets: number;
    sparks: number;
    gpuSparks: number;
    ribbons: number;
    stateless: number;
    smoke: number;
    lodScale: number;
    emaDtMs: number;
    mode: 'cpu' | 'gpu-tf';
  }
  ```

---

## 4. Contrato de Inicialização (`SceneRenderer` e `FireworkEngine`)

- `SceneRenderer`: `constructor(canvas: HTMLCanvasElement, options?: { forceCpu?: boolean })` — quando `forceCpu` é `true` (`?cpu=1`), não inicializa `GpuSparkSystem` nem aloca os `38,4 MB` VRAM de Transform Feedback.
- `FireworkEngine`: `constructor(renderer: SceneRenderer, audio?: FireworkAudioEvents, options?: { forceCpu?: boolean })`
- `launchAtScreenPoint(clientX: number, clientY: number, type: FireworkTypeId, palette: ColorPaletteId): void`
- `update(dt: number): void` — clampa `dt = Math.min(dt, 0.05)` internamente, atualiza `AdaptiveLOD`, `RocketSystem`, `PhysicsSystem`, `SmokePool`, `FlashPool`, `LightManager`, `GpuSparkSystem` (se ativo) e envia buffers via `renderer.commitBuffers(...)`.
- `getStats(): EngineStats`
