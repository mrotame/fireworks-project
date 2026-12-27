// Feature 023 (T006) — RED: gates de apresentação POR-FOGUETE em RocketSystem
// (research R2). As flags globais da feature 019 continuam como default; os novos
// parâmetros apêndice de launch() gravam no entry Rocket e os gates do loop leem
// r.* em vez dos globais. Falhas devem ser atribuíveis à AUSÊNCIA dos parâmetros
// por-foguete, não a bugs dos dublês mínimos (mesma família de ascent-presentation).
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
  return { spawn: vi.fn((_x?: number, ..._rest: unknown[]) => {}) };
}

interface Harness {
  rs: RocketSystem;
  sparks: ReturnType<typeof makeSparks>;
  smoke: ReturnType<typeof makeSmoke>;
  audioEvents: FireworkAudioEvents;
  onLaunch: ReturnType<typeof vi.fn>;
  detonations: unknown[][];
  onDetonate: RocketDetonationCallback;
}

function makeHarness(): Harness {
  const rs = new RocketSystem();
  const onLaunch = vi.fn();
  const audioEvents = { onLaunch } as unknown as FireworkAudioEvents;
  const detonations: unknown[][] = [];
  const onDetonate: RocketDetonationCallback = (...args) => {
    detonations.push(args);
  };
  return { rs, sparks: makeSparks(), smoke: makeSmoke(), audioEvents, onLaunch, detonations, onDetonate };
}

/** Lança um foguete com presentation POR-FOGUETE (T007 adiciona os parâmetros apêndice). */
function launchScoped(
  h: Harness,
  targetX: number,
  scoped: { hideVisuals?: boolean; muteAudio?: boolean } = {}
): void {
  const args: unknown[] = [
    targetX, // targetX
    60, // targetY
    -20, // targetZ
    0, // bottomY
    0.1, // pan
    'peony',
    'gold',
    h.onDetonate,
    h.audioEvents,
    false, // waterEnabled
    -2.0, // waterY
    2.0, // customFlightTime — janela curta e determinística
    1.0, // particleTimeScale
    42, // seed (igual nos dois foguetes => balística idêntica salvo targetX)
    undefined, // customColorHex
    false, // silent
    undefined, // forcedSpectrumIndex
    {
      usesSurfaceOrigin: true,
      onSurfaceLaunchFlash: vi.fn(),
      visualScale: 1.0,
      explosionScaleFactor: 1.0,
      launchPlaneZ: -20,
      visibleFloorY: 0,
      launchDist3D: 70,
    },
    scoped.hideVisuals, // hideAscentVisuals por-foguete — undefined = herdar o global (T027)
    scoped.muteAudio, // muteLaunchAudio por-foguete — undefined = herdar o global (T027)
  ];
  (h.rs.launch as (...a: unknown[]) => void)(...args);
}

function runUntilEmpty(h: Harness): void {
  let elapsed = 0;
  while (h.rs.rockets.length > 0 && elapsed < 10) {
    h.rs.update(
      DT,
      h.sparks as unknown as SparkPool,
      h.smoke as unknown as SmokePool,
      h.onDetonate
    );
    elapsed += DT;
  }
}

describe('Feature 023 — gates de apresentação por-foguete (T006 / research R2)', () => {
  it('foguete escondido na MESMA simulação não emite sparks/fumaça; o vizinho visível emite', () => {
    const h = makeHarness();
    launchScoped(h, 30, { hideVisuals: true });
    launchScoped(h, 50, {}); // vizinho sem override
    runUntilEmpty(h);

    expect(h.detonations.length).toBe(2);
    expect(h.sparks.spawn.mock.calls.length).toBeGreaterThan(0); // vizinho emite
    // Todo spawn de subida vem do foguete visível: nenhum spark nasce em x≈30.
    const spawnXs = h.sparks.spawn.mock.calls.map((c) => c[0] as number);
    expect(spawnXs.some((x) => Math.abs(x - 30) < 6)).toBe(false);
    // Fumaça de lançamento também só do visível.
    const smokeXs = h.smoke.spawn.mock.calls.map((c) => c[0] as number);
    expect(smokeXs.some((x) => Math.abs(x - 30) < 6)).toBe(false);
    expect(smokeXs.length).toBeGreaterThan(0);
  });

  it('muteLaunchAudio por-foguete silencia só o morteiro do marcado; detonações intactas', () => {
    const h = makeHarness();
    launchScoped(h, 30, { muteAudio: true });
    launchScoped(h, 50, {});
    runUntilEmpty(h);

    // Sanidade: sem o gate, cada lançamento emite onLaunch.
    expect(h.onLaunch.mock.calls.length).toBe(1); // só o vizinho
    expect(h.detonations.length).toBe(2);
  });

  it('flags globais da feature 019 permanecem como default (clássico bit a bit)', () => {
    const h = makeHarness();
    h.rs.hideAscentVisuals = true; // global ativo
    launchScoped(h, 30, {}); // cue em "herdar" => herda o global
    runUntilEmpty(h);
    expect(h.sparks.spawn.mock.calls.length).toBe(0);
    expect(h.detonations.length).toBe(1);
  });

  it('parametro por-foguete true com global false esconde só aquele foguete', () => {
    const h = makeHarness();
    launchScoped(h, 30, { hideVisuals: true });
    runUntilEmpty(h);
    expect(h.sparks.spawn.mock.calls.length).toBe(0);
    expect(h.detonations.length).toBe(1);
  });

  it('override explícito false vence o global true (T027, FR-003/SC-003): visual, áudio e luz ativos', () => {
    const h = makeHarness();
    h.rs.hideAscentVisuals = true; // global esconde
    h.rs.muteLaunchAudio = true; // global silencia
    launchScoped(h, 30, { hideVisuals: false, muteAudio: false }); // cue força mostrar+audível
    const rocket = h.rs.rockets[0];
    expect(rocket.hideVisualsEffective).toBe(false);
    expect(rocket.muteAudioEffective).toBe(false);
    expect(rocket.hideAscentVisual).toBe(false); // luz dinâmica de subida ativa
    runUntilEmpty(h);
    expect(h.detonations.length).toBe(1);
    // Subida visível: sparks nascem perto de x≈30.
    const spawnXs = h.sparks.spawn.mock.calls.map((c) => c[0] as number);
    expect(spawnXs.some((x) => Math.abs(x - 30) < 6)).toBe(true);
    // Áudio de subida audível.
    expect(h.onLaunch.mock.calls.length).toBe(1);
  });

  it('undefined herda o global em ambos os canais (canais independentes)', () => {
    const h = makeHarness();
    h.rs.hideAscentVisuals = true;
    launchScoped(h, 30, {}); // sem override em nenhum canal => ambos globais
    const rocket = h.rs.rockets[0];
    expect(rocket.hideVisualsEffective).toBe(true);
    expect(rocket.muteAudioEffective).toBe(false);
    runUntilEmpty(h);
    expect(h.sparks.spawn.mock.calls.length).toBe(0);
    expect(h.onLaunch.mock.calls.length).toBe(1); // áudio não foi silencioso
  });
});