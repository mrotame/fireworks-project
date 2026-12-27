import { describe, expect, it } from 'vitest';
import { ShowStore, cloneShowProject } from '../../src/show/ShowStore';
import { UndoHistory, buildUndoRestorePatch } from '../../src/show/UndoHistory';

describe('ShowStore — decisões de ascensão por camada/cue (feature 023 / T005)', () => {
  it('setLayerAscent: patch isolado por campo com igualdade estrita e null = herdar', () => {
    const store = new ShowStore();
    const layer = store.getProject().layers[0]!;

    expect(store.setLayerAscent(layer.id, { hideAscentVisuals: true })).toBe(true);
    expect(layer.hideAscentVisuals).toBe(true);
    expect(layer.muteLaunchAudio).toBeUndefined();

    // No-op (mesmo valor) não emite/marca.
    expect(store.setLayerAscent(layer.id, { hideAscentVisuals: true })).toBe(false);

    expect(store.setLayerAscent(layer.id, { muteLaunchAudio: false })).toBe(true);
    expect(layer.muteLaunchAudio).toBe(false);

    // null remove o override (volta a herdar) sem afetar o outro canal.
    expect(store.setLayerAscent(layer.id, { hideAscentVisuals: null })).toBe(true);
    expect(layer.hideAscentVisuals).toBeUndefined();
    expect(layer.muteLaunchAudio).toBe(false);

    // Campos undefined = leave unchanged.
    expect(store.setLayerAscent(layer.id, {})).toBe(false);
    expect(store.getAuthorialRevision() > 0).toBe(true);
  });

  it('setLayerAscent recusa camadas de áudio e ids desconhecidos', () => {
    const store = new ShowStore();
    const audio = store.addLayer('Música', { kind: 'audio' })!;
    expect(store.setLayerAscent(audio.layer.id, { hideAscentVisuals: true })).toBe(false);
    expect(audio.layer.hideAscentVisuals).toBeUndefined();
    expect(store.setLayerAscent('layer-x', { muteLaunchAudio: true })).toBe(false);
  });

  it('updateCue aplica e remove (null) os dois canais independentemente', () => {
    const store = new ShowStore();
    const cue = store.addCue({
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
    })!;

    expect(
      store.updateCue(cue.id, { hideAscentVisuals: true, muteLaunchAudio: false })
    ).not.toBeNull();
    expect(cue.hideAscentVisuals).toBe(true);
    expect(cue.muteLaunchAudio).toBe(false);

    expect(store.updateCue(cue.id, { hideAscentVisuals: null })).not.toBeNull();
    expect(cue.hideAscentVisuals).toBeUndefined();
    expect(cue.muteLaunchAudio).toBe(false);
  });

  it('addCue aceita os campos opcionais de ascensão', () => {
    const store = new ShowStore();
    const cue = store.addCue({
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
      hideAscentVisuals: true,
      muteLaunchAudio: true,
    })!;
    expect(cue.hideAscentVisuals).toBe(true);
    expect(cue.muteLaunchAudio).toBe(true);
  });

  it('undo restaura decisões de camada e cue (snapshot estrutural pré-mutação)', () => {
    const store = new ShowStore();
    const history = new UndoHistory();
    const layer = store.getProject().layers[0]!;

    history.capture(store.getProject(), 'esconder subida');
    store.setLayerAscent(layer.id, { hideAscentVisuals: true });
    const cue = store.addCue({
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
    })!;
    history.capture(store.getProject(), 'cue escondido');
    store.updateCue(cue.id, { muteLaunchAudio: true });

    const entry = history.undo();
    expect(entry).not.toBeNull();
    store.applyStructuralPatch(buildUndoRestorePatch(entry!));

    // Undo restaura o estado da SEGUNDA captura: camada já com a decisão e cue
    // ainda sem o override de áudio (que foi desfeito pelo undo).
    const restoredLayer = store.getLayerById(layer.id)!;
    expect(restoredLayer.hideAscentVisuals).toBe(true);
    const restoredCue = store.getProject().cues.find((c) => c.id === cue.id);
    expect(restoredCue?.muteLaunchAudio).toBeUndefined();

    const entry2 = history.undo();
    expect(entry2).not.toBeNull();
    store.applyStructuralPatch(buildUndoRestorePatch(entry2!));
    expect(store.getLayerById(layer.id)!.hideAscentVisuals).toBeUndefined();
  });

  it('cloneShowProject preserva os campos de camada (fireworks) e cue; descarta em áudio', () => {
    const store = new ShowStore();
    const layer = store.getProject().layers[0]!;
    store.setLayerAscent(layer.id, { hideAscentVisuals: true, muteLaunchAudio: false });
    const audio = store.addLayer('Música', { kind: 'audio' })!;
    // Estado inválido defensivo: campo em camada de áudio nunca sobrevive ao clone.
    (audio.layer as { hideAscentVisuals?: boolean }).hideAscentVisuals = true;
    const cue = store.addCue({
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
      hideAscentVisuals: false,
    })!;

    const cloned = cloneShowProject(store.getProject());
    expect(cloned.layers[0]!.hideAscentVisuals).toBe(true);
    expect(cloned.layers[0]!.muteLaunchAudio).toBe(false);
    const clonedAudio = cloned.layers.find((l) => l.id === audio.layer.id)!;
    expect(clonedAudio.hideAscentVisuals).toBeUndefined();
    expect(cloned.cues[0]!.hideAscentVisuals).toBe(false);
    expect(cue.id).toBeTruthy();
  });
});