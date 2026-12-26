// Feature 019 (T004) — RED: gates puros de apresentação de ascensão (research R2/R3).
// Contratos: data-model.md §"Modo de reprodução"; tasks T004. Falhas devem ser
// atribuíveis à AUSÊNCIA dos gates (hideAscentVisuals/muteLaunchAudio em RocketSystem),
// não a bugs dos dublês mínimos.
import { describe, expect, it, vi } from 'vitest';
import type { FireworkAudioEvents } from '../../src/types';
import type { SparkPool } from '../../src/engine/pools/SparkPool';
import type { SmokePool } from '../../src/engine/pools/SmokePool';
import {
  RocketSystem,
  type RocketDetonationCallback,
} from '../../src/engine/systems/RocketSystem';

const DT = 1 / 60;

function makeSparks() {
  return {
    spawn: vi.fn(() => 0),
    setFlicker: vi.fn(),
    replayTargetTime: -1,
    replayCurrentTime: -1,
  };
}

function makeSmoke() {
  return { spawn: vi.fn() };
}

/** Dublê mínimo de FireworkAudioEvents cobrindo apenas onLaunch (o gate de R3). */
function makeAudio(): { events: FireworkAudioEvents; onLaunch: ReturnType<typeof vi.fn> } {
  const onLaunch = vi.fn();
  const events = { onLaunch } as unknown as FireworkAudioEvents;
  return { events, onLaunch };
}

interface Harness {
  rs: RocketSystem;
  sparks: ReturnType<typeof makeSparks>;
  smoke: ReturnType<typeof makeSmoke>;
  audio: ReturnType<typeof makeAudio>;
  detonations: unknown[][];
  onDetonate: RocketDetonationCallback;
}

function makeHarness(): Harness {
  const rs = new RocketSystem();
  const sparks = makeSparks();
  const smoke = makeSmoke();
  const audio = makeAudio();
  const detonations: unknown[][] = [];
  const onDetonate: RocketDetonationCallback = (...args) => {
    detonations.push(args);
  };
  return { rs, sparks, smoke, audio, detonations, onDetonate };
}

/** Lança um foguete com ascensão e roda o update até a detonação. */
function runAscent(
  h: Harness,
  opts: { useSurfaceFlash?: boolean } = {}
): { onSurfaceLaunchFlash: ReturnType<typeof vi.fn> | undefined } {
  const flashSpy = vi.fn();
  let elapsed = 0;
  h.rs.launch(
    30, // targetX
    60, // targetY
    -20, // targetZ
    0, // bottomY
    0.1, // pan
    'peony',
    'gold',
    h.onDetonate,
    h.audio.events,
    false, // waterEnabled
    -2.0, // waterY
    2.0, // customFlightTime — janela curta e determinística
    1.0, // particleTimeScale
    42, // seed
    undefined, // customColorHex
    false, // silent
    undefined, // forcedSpectrumIndex
    {
      usesSurfaceOrigin: opts.useSurfaceFlash ?? false,
      onSurfaceLaunchFlash: opts.useSurfaceFlash ? flashSpy : undefined,
      visualScale: 1.0,
      explosionScaleFactor: 1.0,
      launchPlaneZ: -20,
      visibleFloorY: 0,
      launchDist3D: 70,
    }
  );
  // Roda até esgotar (detonação remove o foguete); limite generoso p/ flightTime=2.
  while (h.rs.rockets.length > 0 && elapsed < 10) {
    h.rs.update(
      DT,
      h.sparks as unknown as SparkPool,
      h.smoke as unknown as SmokePool,
      h.onDetonate
    );
    elapsed += DT;
  }
  return { onSurfaceLaunchFlash: opts.useSurfaceFlash ? flashSpy : undefined };
}

/** Ativa um gate futuro via cast: o campo ainda NÃO existe em RocketSystem (RED). */
function setGate(rs: RocketSystem, field: string, value: boolean): void {
  (rs as unknown as Record<string, boolean>)[field] = value;
}

describe('Feature 019 — gates de apresentação de ascensão (T004 / research R2/R3)', () => {
  it('hideAscentVisuals: zero sparks (cabeça/cauda), zero fumaça durante a subida', () => {
    // Pré-condição do builder: sem o gate, a ascensão produz spawns (sanidade).
    const h1 = makeHarness();
    runAscent(h1);
    expect(h1.sparks.spawn.mock.calls.length).toBeGreaterThan(0);
    expect(h1.smoke.spawn.mock.calls.length).toBeGreaterThan(0);

    // Regime oculto: nenhum spawn de ascensão; detonação AINDA acontece (FR-004/FR-006).
    const h2 = makeHarness();
    setGate(h2.rs, 'hideAscentVisuals', true);
    const res = runAscent(h2, { useSurfaceFlash: true });
    expect(h2.sparks.spawn.mock.calls.length).toBe(0);
    expect(h2.smoke.spawn.mock.calls.length).toBe(0);
    // Clarão/local de disparo na base nunca invocado quando a flag está ativa (R2 item 3).
    expect(res.onSurfaceLaunchFlash!.mock.calls.length).toBe(0);
    expect(h2.detonations.length).toBe(1);
  });

  it('hideAscentVisuals: onDetonate dispara nos mesmos alvos/args com a flag ativa vs. inativa', () => {
    const h1 = makeHarness();
    runAscent(h1);
    const h2 = makeHarness();
    setGate(h2.rs, 'hideAscentVisuals', true);
    runAscent(h2);

    expect(h2.detonations.length).toBe(1);
    expect(h1.detonations.length).toBe(1);
    expect(h2.detonations[0]).toEqual(h1.detonations[0]);
  });

  it('muteLaunchAudio: audio.onLaunch não é chamado e a detonação permanece', () => {
    const h1 = makeHarness();
    runAscent(h1);
    expect(h1.audio.onLaunch.mock.calls.length).toBeGreaterThan(0); // sanidade do builder

    const h2 = makeHarness();
    setGate(h2.rs, 'muteLaunchAudio', true);
    runAscent(h2);
    expect(h2.audio.onLaunch.mock.calls.length).toBe(0);
    expect(h2.detonations.length).toBe(1);
  });

  it('Mine (ascentStyle "none"): intocado pelas duas flags — detonação imediata sem gates de subida', () => {
    const h = makeHarness();
    setGate(h.rs, 'hideAscentVisuals', true);
    setGate(h.rs, 'muteLaunchAudio', true);

    let detCount = 0;
    h.rs.launch(
      10, // targetX
      5, // targetY
      -20, // targetZ
      0, // bottomY
      0.0, // pan
      'mine',
      'gold',
      (...args) => {
        detCount += 1;
        h.onDetonate(...args);
      },
      h.audio.events,
      false, // waterEnabled
      -2.0, // waterY
      undefined, // customFlightTime
      1.0, // particleTimeScale
      7, // seed
      undefined, // customColorHex
      false, // silent
      undefined, // forcedSpectrumIndex
      { visualScale: 1.0, explosionScaleFactor: 1.0, launchDist3D: 60 }
    );

    // Mine detona na hora (caminho próprio), sem rocket em voo, sem sparks de subida.
    expect(detCount).toBe(1);
    expect(h.rs.rockets.length).toBe(0);
    expect(h.sparks.spawn.mock.calls.length).toBe(0);
    expect(h.audio.onLaunch.mock.calls.length).toBe(0);
  });
});