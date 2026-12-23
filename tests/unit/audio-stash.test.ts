import { describe, expect, it } from 'vitest';
import {
  clampTrimSegment,
  detectAudioFile,
  generateCopyName,
  purgeAssetReferences,
  resolveImportAction,
} from '../../src/show/AudioStash';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';

describe('AudioStash — allowlist de formatos (FR-006/Q10)', () => {
  it('detecta os 5 formatos da allowlist por extensão (case-insensitive)', () => {
    expect(detectAudioFile({ fileName: 'cancao.mp3' }).ok && detectAudioFile({ fileName: 'cancao.mp3' }).format).toBe('mp3');
    expect(detectAudioFile({ fileName: 'trilha.WAV' })).toMatchObject({ ok: true, format: 'wav' });
    expect(detectAudioFile({ fileName: 'loop.ogg' })).toMatchObject({ ok: true, format: 'ogg' });
    expect(detectAudioFile({ fileName: 'loop.opus' })).toMatchObject({ ok: true, format: 'ogg' });
    expect(detectAudioFile({ fileName: 'trecho.m4a' })).toMatchObject({ ok: true, format: 'm4a' });
    expect(detectAudioFile({ fileName: 'trecho.aac' })).toMatchObject({ ok: true, format: 'm4a' });
    expect(detectAudioFile({ fileName: 'flac-sem-perda.flac' })).toMatchObject({ ok: true, format: 'flac' });
  });

  it('mapeia MIMEs da allowlist quando a extensão não resolve', () => {
    expect(detectAudioFile({ fileName: 'sem-extensao', mimeType: 'audio/mpeg' })).toMatchObject({ ok: true, format: 'mp3' });
    expect(detectAudioFile({ fileName: 'sem-extensao', mimeType: 'audio/wav' })).toMatchObject({ ok: true, format: 'wav' });
    expect(detectAudioFile({ fileName: 'sem-extensao', mimeType: 'audio/ogg' })).toMatchObject({ ok: true, format: 'ogg' });
    expect(detectAudioFile({ fileName: 'sem-extensao', mimeType: 'audio/mp4' })).toMatchObject({ ok: true, format: 'm4a' });
    expect(detectAudioFile({ fileName: 'sem-extensao', mimeType: 'audio/flac' })).toMatchObject({ ok: true, format: 'flac' });
  });

  it('recusa .pdf/.txt e MIMEs fora da lista com mensagem acionável em pt-BR', () => {
    const pdf = detectAudioFile({ fileName: 'partitura.pdf' });
    expect(pdf.ok).toBe(false);
    if (pdf.ok) return;
    expect(pdf.reason).toBe('UNSUPPORTED_FORMAT');
    expect(pdf.message.length).toBeGreaterThan(0);

    const txt = detectAudioFile({ fileName: 'notas.txt' });
    expect(txt.ok).toBe(false);

    const mime = detectAudioFile({ fileName: 'qualquer', mimeType: 'text/plain' });
    expect(mime.ok).toBe(false);

    const zip = detectAudioFile({ fileName: 'musica.zip' });
    expect(zip.ok).toBe(false);
  });

  it('recusa nome vazio/aps trim como INVALID_NAME', () => {
    const empty = detectAudioFile({ fileName: '   ' });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.reason).toBe('INVALID_NAME');

    const onlyExt = detectAudioFile({ fileName: '.mp3' });
    expect(onlyExt.ok).toBe(false);
  });

  it('limita o nome a MAX_AUDIO_NAME_LEN preservando a identidade original', () => {
    const longBase = 'a'.repeat(SHOW_LIMITS.MAX_AUDIO_NAME_LEN + 40);
    const result = detectAudioFile({ fileName: `${longBase}.mp3` });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.name.length).toBeLessThanOrEqual(SHOW_LIMITS.MAX_AUDIO_NAME_LEN);
    expect(result.name.toLowerCase().endsWith('.mp3')).toBe(true);
  });
});

describe('AudioStash — identidade por nome original (Q9/FR-017)', () => {
  it('resolveImportAction: nome livre ⇒ import; nome existente ⇒ conflict', () => {
    const existing = new Set(['cancao.mp3', 'trilha.wav']);
    expect(resolveImportAction(existing, 'nova.mp3')).toBe('import');
    expect(resolveImportAction(existing, 'cancao.mp3')).toBe('conflict');
    // A identidade compara o nome original exatamente (case-sensitive).
    expect(resolveImportAction(existing, 'Cancao.mp3')).toBe('import');
  });

  it('generateCopyName produz "cópia N" incremental preservando a extensão', () => {
    expect(generateCopyName('cancao.mp3', new Set(['cancao.mp3']))).toBe('cancao cópia 2.mp3');
    expect(
      generateCopyName('cancao.mp3', new Set(['cancao.mp3', 'cancao cópia 2.mp3']))
    ).toBe('cancao cópia 3.mp3');
    // Nome livre: cópia ainda é gerada a partir do índice 2.
    expect(generateCopyName('livre.wav', new Set())).toBe('livre cópia 2.wav');
  });

  it('generateCopyName respeita MAX_AUDIO_NAME_LEN', () => {
    const base = 'b'.repeat(SHOW_LIMITS.MAX_AUDIO_NAME_LEN - 1) + '.mp3';
    const copy = generateCopyName(base, new Set([base]));
    expect(copy.length).toBeLessThanOrEqual(SHOW_LIMITS.MAX_AUDIO_NAME_LEN);
  });
});

describe('AudioStash — clamp de trim (FR-009/edge case)', () => {
  const min = SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC;

  it('mantém trechos já válidos inalterados', () => {
    expect(clampTrimSegment(1, 4, 10)).toEqual({ trimStartSec: 1, trimEndSec: 4 });
  });

  it('clampa início negativo e fim além da duração do arquivo', () => {
    expect(clampTrimSegment(-2, 99, 10)).toEqual({ trimStartSec: 0, trimEndSec: 10 });
  });

  it('impede cruzamento/inversão/trecho nulo respeitando MIN_AUDIO_BLOCK_SEC', () => {
    const crossed = clampTrimSegment(5, 4.9, 10);
    expect(crossed.trimEndSec - crossed.trimStartSec).toBeGreaterThanOrEqual(min - 1e-9);
    expect(crossed.trimStartSec).toBeGreaterThanOrEqual(0);
    expect(crossed.trimEndSec).toBeLessThanOrEqual(10);

    const zero = clampTrimSegment(3, 3, 10);
    expect(zero.trimEndSec - zero.trimStartSec).toBeGreaterThanOrEqual(min - 1e-9);
  });

  it('resolve arquivo mais curto que o trecho mínimo sem trechos inválidos', () => {
    const tiny = clampTrimSegment(0, 5, min / 2);
    expect(tiny.trimStartSec).toBe(0);
    expect(tiny.trimEndSec).toBeCloseTo(min / 2, 6);
    expect(tiny.trimEndSec).toBeLessThanOrEqual(min / 2 + 1e-9);
  });

  it('clampTrimsForNewDuration encolhe/expande trims de blocos existentes após Substituir', () => {
    // (regra reaproveitável: mesmo clamp aplicado bloco a bloco na nova duração)
    const oldClamped = clampTrimSegment(8, 12, 12);
    expect(oldClamped).toEqual({ trimStartSec: 8, trimEndSec: 12 });
    const afterReplace = clampTrimSegment(oldClamped.trimStartSec, oldClamped.trimEndSec, 5);
    expect(afterReplace.trimEndSec).toBeLessThanOrEqual(5);
    expect(afterReplace.trimEndSec - afterReplace.trimStartSec).toBeGreaterThanOrEqual(min - 1e-9);
  });
});

describe('AudioStash — deleção em cascata FR-014 (pura)', () => {
  it('purgeAssetReferences remove o asset e SOMENTE os blocos que o referenciam', () => {
    const audioAssets = [
      { id: 'audio-1', name: 'a.mp3', format: 'mp3' as const, durationSec: 10, blobId: 'blob-1' },
      { id: 'audio-2', name: 'b.wav', format: 'wav' as const, durationSec: 8, blobId: 'blob-2' },
    ];
    const audioCues = [
      { id: 'acue-1', trackId: 't1', assetId: 'audio-1', startTime: 0, trimStartSec: 0, trimEndSec: 5 },
      { id: 'acue-2', trackId: 't1', assetId: 'audio-2', startTime: 6, trimStartSec: 0, trimEndSec: 4 },
      { id: 'acue-3', trackId: 't2', assetId: 'audio-1', startTime: 12, trimStartSec: 1, trimEndSec: 3 },
    ];
    const result = purgeAssetReferences('audio-1', audioAssets, audioCues);
    expect(result.assets.map((a) => a.id)).toEqual(['audio-2']);
    expect(result.cues.map((c) => c.id)).toEqual(['acue-2']);
    expect(result.removedCueIds.sort()).toEqual(['acue-1', 'acue-3']);
    // Entrada original não mutada (pureza para o snapshot de undo).
    expect(audioCues).toHaveLength(3);
  });

  it('asset sem referências remove só o asset', () => {
    const audioAssets = [
      { id: 'audio-1', name: 'a.mp3', format: 'mp3' as const, durationSec: 10, blobId: 'blob-1' },
    ];
    const result = purgeAssetReferences('audio-1', audioAssets, []);
    expect(result.assets).toHaveLength(0);
    expect(result.cues).toHaveLength(0);
    expect(result.removedCueIds).toEqual([]);
  });

  it('asset inexistente é no-op', () => {
    const audioAssets = [
      { id: 'audio-1', name: 'a.mp3', format: 'mp3' as const, durationSec: 10, blobId: 'blob-1' },
    ];
    const audioCues = [
      { id: 'acue-1', trackId: 't1', assetId: 'audio-1', startTime: 0, trimStartSec: 0, trimEndSec: 5 },
    ];
    const result = purgeAssetReferences('audio-9', audioAssets, audioCues);
    expect(result.assets).toHaveLength(1);
    expect(result.cues).toHaveLength(1);
    expect(result.removedCueIds).toEqual([]);
  });
});