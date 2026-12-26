import { describe, expect, it } from 'vitest';
import {
  CACHE_SCHEMA_VERSION,
  CacheRecord,
  createSessionAutosaveState,
  hasAuthorialChange,
  isProjectNonEmpty,
  isValidCacheRecord,
  markQuotaWarned,
  markWritten,
  observeRevision,
  realignAfterProjectReplace,
  shouldOfferRestore,
} from '../../src/show/SessionAutosavePolicy';
import { createDefaultShowProject, ShowStore } from '../../src/show/ShowStore';

function makeRecord(overrides: Partial<CacheRecord> = {}): CacheRecord {
  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    fw: new ArrayBuffer(8),
    ...overrides,
  };
}

describe('SessionAutosavePolicy — gating de pendingSave por authorialRevision', () => {
  it('marca pendingSave somente quando a revisão autoral avança', () => {
    const state = createSessionAutosaveState(0);
    expect(observeRevision(state, 0)).toBe(false);
    expect(state.pendingSave).toBe(false);
    // Avanço autoral: marca e realinha a baseline.
    expect(observeRevision(state, 3)).toBe(true);
    expect(state.pendingSave).toBe(true);
    expect(state.lastSeenAuthorialRevision).toBe(3);
    // Reemite sem avanço (ex.: emit repetido do mesmo mutator): não remarca.
    state.pendingSave = false;
    expect(observeRevision(state, 3)).toBe(false);
    expect(state.pendingSave).toBe(false);
  });

  it('emits puramente visuais com dirty === true não marcam pendingSave', () => {
    // Mutação autoral deixa dirty=true e avança a revisão; emits subsequentes
    // puramente visuais (updateView markDirty=false, toggleLayerCollapsed) NÃO
    // avançam authorialRevision, então o agendador nunca agenda gravação extra.
    const store = new ShowStore();
    store.addCue({
      trackId: store.getProject().tracks[0].id,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
    });
    expect(store.isDirty()).toBe(true);
    const authorialRevision = store.getAuthorialRevision();
    // Colapsar camada é transitório: nem dirty muda (já true) nem revisão avança.
    const revisionAfterCollapse = (store.toggleLayerCollapsed(
      store.getProject().layers[0].id
    ), store.getAuthorialRevision());
    expect(revisionAfterCollapse).toBe(authorialRevision);
    store.updateView({ playheadSec: 3 });
    const state = createSessionAutosaveState(revisionAfterCollapse);
    expect(observeRevision(state, store.getAuthorialRevision())).toBe(false);
    expect(state.pendingSave).toBe(false);
  });

  it('mutação autoral via ShowStore avança a revisão observada', () => {
    const store = new ShowStore();
    const before = store.getAuthorialRevision();
    store.addCue({
      trackId: store.getProject().tracks[0].id,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
    });
    expect(store.getAuthorialRevision()).toBeGreaterThan(before);
    const state = createSessionAutosaveState(before);
    expect(observeRevision(state, store.getAuthorialRevision())).toBe(true);
    expect(state.pendingSave).toBe(true);
  });

  it('markSaved() NÃO limpa pendingSave; escrita bem-sucedida limpa', () => {
    const state = createSessionAutosaveState(0);
    observeRevision(state, 1);
    // markSaved zera dirty no store mas é imune à política:
    expect(hasAuthorialChange(1, state.lastSeenAuthorialRevision)).toBe(false);
    expect(state.pendingSave).toBe(true);
    markWritten(state);
    expect(state.pendingSave).toBe(false);
  });

  it('resetNew/loadProject cancelam pendência e realinham a baseline', () => {
    const state = createSessionAutosaveState(5);
    observeRevision(state, 9);
    expect(state.pendingSave).toBe(true);
    realignAfterProjectReplace(state, 0); // resetNew ⇒ revisão atual 0
    expect(state.pendingSave).toBe(false);
    expect(state.lastSeenAuthorialRevision).toBe(0);
  });
});

describe('SessionAutosavePolicy — isProjectNonEmpty', () => {
  const fixedNow = '1970-01-01T00:00:00.000Z';

  it('projeto default (com timestamps/view diferentes) é vazio', () => {
    const store = new ShowStore();
    // Diferir timestamps e view não conta como conteúdo autoral.
    store.updateView({ playheadSec: 5, zoomPxPerSec: 120 });
    expect(isProjectNonEmpty(store.getProject())).toBe(false);
    expect(isProjectNonEmpty(createDefaultShowProject(fixedNow))).toBe(false);
  });

  it('ignora view e layer.collapsed', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;
    store.toggleLayerCollapsed(layerId);
    store.updateView({ selectedCueIds: ['x'], timelineHeightPx: 400 });
    expect(isProjectNonEmpty(store.getProject())).toBe(false);
  });

  it('detecta cues, camadas extras, áudio, título, duração e settings', () => {
    const base = createDefaultShowProject(fixedNow);
    expect(isProjectNonEmpty(base)).toBe(false);

    const withCue = structuredClone(base);
    withCue.cues.push({
      id: 'cue-1',
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      seed: 42,
      startTime: 1,
      x: 0.5,
      y: 0.4,
    });
    expect(isProjectNonEmpty(withCue)).toBe(true);

    const renamed = structuredClone(base);
    renamed.title = 'Show da Praia';
    expect(isProjectNonEmpty(renamed)).toBe(true);

    const longer = structuredClone(base);
    longer.durationSec = 60;
    expect(isProjectNonEmpty(longer)).toBe(true);

    const extraLayer = structuredClone(base);
    extraLayer.layers.push({
      id: 'layer-9',
      name: 'Camada 9',
      collapsed: true, // mesmo colapsado não oculta a camada extra
      visible: true,
    });
    expect(isProjectNonEmpty(extraLayer)).toBe(true);

    const audio = structuredClone(base);
    audio.audioAssets = [
      { id: 'audio-1', name: 'trilha.mp3', format: 'mp3', durationSec: 10, blobId: 'b1' },
    ];
    expect(isProjectNonEmpty(audio)).toBe(true);

    const scenarioChanged = structuredClone(base);
    scenarioChanged.settings.scenario = 'night-beach';
    expect(isProjectNonEmpty(scenarioChanged)).toBe(true);

    // collapsed=true sozinho não torna o projeto não vazio.
    const onlyCollapsed = structuredClone(base);
    onlyCollapsed.layers[0].collapsed = true;
    expect(isProjectNonEmpty(onlyCollapsed)).toBe(false);
  });
});

describe('SessionAutosavePolicy — decisão de oferta no boot', () => {
  it('record ausente ⇒ sem oferta', () => {
    expect(shouldOfferRestore(null, null)).toBe(false);
    expect(isValidCacheRecord(null)).toBe(false);
  });

  it('record válido com conteúdo não vazio ⇒ oferta', () => {
    const store = new ShowStore();
    store.addCue({
      trackId: store.getProject().tracks[0].id,
      type: 'ring',
      colorPalette: 'silver',
      startTime: 2,
    });
    expect(shouldOfferRestore(makeRecord(), store.getProject())).toBe(true);
  });

  it('conteúdo vazio (mesmo com savedAt distinto) ⇒ sem oferta', () => {
    const fresh = createDefaultShowProject('2026-12-26T12:00:00.000Z');
    expect(shouldOfferRestore(makeRecord({ savedAt: '2026-12-25T09:00:00.000Z' }), fresh)).toBe(false);
  });

  it('schemaVersion desconhecido ⇒ record inválido (invalidação a cargo do chamador)', () => {
    expect(isValidCacheRecord(makeRecord({ schemaVersion: 999 }))).toBe(false);
    const store = new ShowStore();
    store.addCue({
      trackId: store.getProject().tracks[0].id,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
    });
    expect(shouldOfferRestore(makeRecord({ schemaVersion: 999 }), store.getProject())).toBe(false);
  });

  it('payload não decodificável (projeto null) ⇒ sem oferta', () => {
    expect(shouldOfferRestore(makeRecord(), null)).toBe(false);
  });
});

describe('SessionAutosavePolicy — quotaWarned e descarte', () => {
  it('aviso de cota é único por sessão (FR-008)', () => {
    const state = createSessionAutosaveState(0);
    expect(markQuotaWarned(state)).toBe(true);
    expect(markQuotaWarned(state)).toBe(false);
    expect(state.quotaWarned).toBe(true);
  });

  it('descarte em "Começar do zero": clear + realinhamento zeram pendência', () => {
    const state = createSessionAutosaveState(4);
    observeRevision(state, 7);
    // "Começar do zero" ⇒ resetNew-like: realinha com revisão atual (0).
    realignAfterProjectReplace(state, 0);
    expect(state.pendingSave).toBe(false);
    // Sem novas edições autorais, nenhuma gravação futura é agendada.
    expect(observeRevision(state, 0)).toBe(false);
  });
});