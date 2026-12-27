import { describe, expect, it } from 'vitest';
import {
  invertAscentOverride,
  isValidAscentToggle,
  resolveAscentPresentation,
} from '../../src/show/AscentCascade';
import type { ShowCue, ShowLayer, ShowSettings } from '../../src/show/ShowTypes';

/** Minimal cue for resolution tests (fields irrelevant to the cascade). */
function cue(over: Partial<ShowCue> = {}): ShowCue {
  return {
    id: 'cue-1',
    trackId: 'track-1',
    type: 'peony',
    colorPalette: 'authentic',
    seed: 42,
    startTime: 0,
    x: 0.5,
    y: 0.4,
    ...over,
  };
}

function layer(over: Partial<ShowLayer> = {}): ShowLayer {
  return {
    id: 'layer-1',
    name: 'Camada 1',
    collapsed: false,
    visible: true,
    ...over,
  };
}

function settings(over: Partial<ShowSettings> = {}): ShowSettings {
  return {
    waterEnabled: false,
    loopShow: false,
    muted: false,
    scenario: 'black',
    ...over,
  };
}

describe('AscentCascade — resolver puro cue → camada → projeto (feature 023)', () => {
  // Matriz de prioridade completa por canal: 3 níveis × 3 estados (herdar/true/false).
  const tri = [undefined, true, false] as const;

  for (const visual of [true, false]) {
    const channel = visual ? 'hideAscentVisuals' : 'muteLaunchAudio';
    const effKey = visual ? 'hideVisuals' : 'muteAudio';

    it(`canal ${channel}: matriz completa cue × camada × projeto (27 combinações)`, () => {
      for (const proj of tri) {
        for (const lay of tri) {
          for (const c of tri) {
            const s = settings({ [channel]: proj } as Partial<ShowSettings>);
            const l = lay === undefined ? layer() : layer({ [channel]: lay });
            const cu = c === undefined ? cue() : cue({ [channel]: c });
            const r = resolveAscentPresentation(cu, l, s);
            // Primeira decisão explícita na ordem cue → camada → projeto.
            const expected = c !== undefined ? c : lay !== undefined ? lay : proj === true;
            expect(r[effKey]).toBe(expected);
          }
        }
      }
    });
  }

  it('herança total (tudo ausente) = decisão do projeto (comportamento clássico da feature 019)', () => {
    expect(
      resolveAscentPresentation(cue(), layer(), settings())
    ).toEqual({ hideVisuals: false, muteAudio: false });
    expect(
      resolveAscentPresentation(cue(), layer(), settings({ hideAscentVisuals: true }))
    ).toEqual({ hideVisuals: true, muteAudio: false });
    expect(
      resolveAscentPresentation(cue(), undefined, settings({ muteLaunchAudio: true }))
    ).toEqual({ hideVisuals: false, muteAudio: true });
  });

  it('cue sem camada (undefined) herda direto do projeto', () => {
    expect(
      resolveAscentPresentation(cue({ hideAscentVisuals: undefined }), undefined, settings({
        hideAscentVisuals: true,
      }))
    ).toEqual({ hideVisuals: true, muteAudio: false });
  });

  it('camadas de áudio são ignoradas pelo resolver (parity com a política de profundidades)', () => {
    const audioLayer = layer({ kind: 'audio', hideAscentVisuals: true });
    expect(
      resolveAscentPresentation(cue(), audioLayer, settings()).hideVisuals
    ).toBe(false);
  });

  it('canais são independentes (edge case da spec)', () => {
    const r = resolveAscentPresentation(
      cue({ hideAscentVisuals: true }), // cue esconde visual apenas
      layer({ muteLaunchAudio: true }), // camada silencia áudio apenas
      settings()
    );
    expect(r).toEqual({ hideVisuals: true, muteAudio: true });
  });

  it('camada explícita vence projeto; cue explícito vence ambos', () => {
    const s = settings({ hideAscentVisuals: false, muteLaunchAudio: false });
    expect(
      resolveAscentPresentation(cue(), layer({ hideAscentVisuals: true }), s).hideVisuals
    ).toBe(true);
    expect(
      resolveAscentPresentation(
        cue({ hideAscentVisuals: false }),
        layer({ hideAscentVisuals: true }),
        s
      ).hideVisuals
    ).toBe(false);
  });

  it('invertAscentOverride: efetivo true ⇒ grava false; senão grava true; nunca undefined', () => {
    expect(invertAscentOverride(true)).toBe(false);
    expect(invertAscentOverride(false)).toBe(true);
    expect(invertAscentOverride(undefined as unknown as boolean)).toBe(true);
  });

  it('isValidAscentToggle: aceita booleano ou undefined; recusa o resto', () => {
    expect(isValidAscentToggle(undefined)).toBe(true);
    expect(isValidAscentToggle(true)).toBe(true);
    expect(isValidAscentToggle(false)).toBe(true);
    expect(isValidAscentToggle(null)).toBe(false);
    expect(isValidAscentToggle('true')).toBe(false);
    expect(isValidAscentToggle(1)).toBe(false);
  });
});