import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  readFwFileFromDisk,
  saveFwFileToDisk,
  validateFwFilePath,
} from '../../src/mcp/FwFileAccess';
import { McpDomainError } from '../../src/mcp/McpError';
import { encodeFwFile } from '../../src/show/FwFormat';
import { ShowStore } from '../../src/show/ShowStore';

describe('FwFileAccess (.fw strict guard and atomic I/O)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pyrolab-fw-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('rejects missing paths and non-.fw extensions', () => {
    expect(() => validateFwFilePath('')).toThrow(McpDomainError);
    expect(() => validateFwFilePath('   ')).toThrow(McpDomainError);

    try {
      validateFwFilePath(path.join(tmpDir, 'notes.txt'));
      expect.fail('Expected INVALID_EXTENSION');
    } catch (err) {
      expect(err).toBeInstanceOf(McpDomainError);
      expect((err as McpDomainError).code).toBe('INVALID_EXTENSION');
    }

    try {
      validateFwFilePath(path.join(tmpDir, 'show.fw.json'));
      expect.fail('Expected INVALID_EXTENSION');
    } catch (err) {
      expect((err as McpDomainError).code).toBe('INVALID_EXTENSION');
    }

    const ok = validateFwFilePath(path.join(tmpDir, 'Festival.FW'));
    expect(ok.endsWith('Festival.FW')).toBe(true);
  });

  it('saves and reads back a full .fw v2 project atomically', async () => {
    const store = new ShowStore();
    store.setTitle('Show de Teste');
    store.setDuration(42);
    store.updateSettings({ waterEnabled: true, loopShow: true, muted: false });
    const l2 = store.addLayer('Final')!;
    store.toggleLayerVisible(l2.layer.id);
    store.addCue({
      trackId: l2.track.id,
      type: 'willow',
      colorPalette: 'gold',
      startTime: 10.5,
      x: 0.48,
      y: 0.25,
      customAscentSec: 2.1,
      customAfterglowSec: 6.4,
    });

    const target = path.join(tmpDir, 'festival.fw');
    const saved = await saveFwFileToDisk(store.getProject(), target, false);
    expect(saved.filePath).toBe(target);
    expect(saved.bytesWritten).toBeGreaterThan(20);

    const read = await readFwFileFromDisk(target);
    expect(read.project.title).toBe('Show de Teste');
    expect(read.project.durationSec).toBe(42);
    expect(read.project.settings).toEqual({
      waterEnabled: true,
      loopShow: true,
      muted: false,
      scenario: 'black',
    });
    expect(read.project.layers).toHaveLength(2);
    expect(read.project.layers[1].visible).toBe(false);
    expect(read.project.cues).toHaveLength(1);
    expect(read.project.cues[0].customAscentSec).toBe(2.1);
    expect(read.project.cues[0].customAfterglowSec).toBe(6.4);
  });

  it('refuses to overwrite existing .fw file unless overwrite=true', async () => {
    const store = new ShowStore();
    store.setTitle('Original');
    const target = path.join(tmpDir, 'protected.fw');
    await saveFwFileToDisk(store.getProject(), target, false);

    store.setTitle('Modified');
    await expect(
      saveFwFileToDisk(store.getProject(), target, false)
    ).rejects.toMatchObject({ code: 'FILE_ALREADY_EXISTS' });

    // Original content must remain untouched
    const stillOriginal = await readFwFileFromDisk(target);
    expect(stillOriginal.project.title).toBe('Original');

    // Overwrite succeeds when explicitly confirmed
    await saveFwFileToDisk(store.getProject(), target, true);
    const updated = await readFwFileFromDisk(target);
    expect(updated.project.title).toBe('Modified');
  });

  it('reports FILE_NOT_FOUND, PATH_IS_DIRECTORY, and INVALID_FW_FILE clearly', async () => {
    await expect(
      readFwFileFromDisk(path.join(tmpDir, 'missing.fw'))
    ).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });

    const dirAsFw = path.join(tmpDir, 'folder.fw');
    await fs.mkdir(dirAsFw);
    await expect(readFwFileFromDisk(dirAsFw)).rejects.toMatchObject({
      code: 'PATH_IS_DIRECTORY',
    });

    const corrupt = path.join(tmpDir, 'corrupt.fw');
    await fs.writeFile(corrupt, Buffer.from('NOT_A_VALID_PYFW_FILE'));
    await expect(readFwFileFromDisk(corrupt)).rejects.toMatchObject({
      code: 'INVALID_FW_FILE',
    });
  });
});

// ---------------------------------------------------------------------------
// Feature 016 (T023 RED → T027 GREEN): `.fwc` guard + audio blob round-trip
// ---------------------------------------------------------------------------

/** Minimal valid WAV (PCM 8 kHz mono 16-bit) with `dataBytes` of payload. */
function buildWavBytes(dataBytes: number): Uint8Array {
  const byteRate = 16000;
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) header[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true); // sample rate
  view.setUint32(28, byteRate, true);
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  const body = new Uint8Array(dataBytes);
  for (let i = 0; i < dataBytes; i += 1) body[i] = i & 0xff;
  const out = new Uint8Array(header.length + body.length);
  out.set(header, 0);
  out.set(body, header.length);
  return out;
}

describe('FwFileAccess (.fwc guard and audio blob round-trip — feature 016)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pyrolab-fwc-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  /** Project with one imported WAV asset + its blob registered in the store. */
  function buildStoreWithAudio(name = 'trilha.wav', dataBytes = 320): {
    store: ShowStore;
    bytes: Uint8Array;
    durationSec: number;
  } {
    const store = new ShowStore();
    store.setTitle('Show com Trilha');
    const bytes = buildWavBytes(dataBytes);
    const durationSec = dataBytes / 16000;
    const result = store.importAudioAsset({
      name,
      format: 'wav',
      durationSec,
      bytes,
    });
    if (!result.ok) throw new Error(`importAudioAsset falhou: ${result.message}`);
    return { store, bytes, durationSec };
  }

  it('validateFwFilePath accepts .fw AND .fwc, rejects others citing both', () => {
    expect(validateFwFilePath(path.join(tmpDir, 'show.fwc')).endsWith('show.fwc')).toBe(true);
    expect(validateFwFilePath(path.join(tmpDir, 'Show.FWC')).endsWith('Show.FWC')).toBe(true);
    expect(validateFwFilePath(path.join(tmpDir, 'show.fw')).endsWith('show.fw')).toBe(true);

    try {
      validateFwFilePath(path.join(tmpDir, 'show.fwx'));
      expect.fail('Expected INVALID_EXTENSION');
    } catch (err) {
      expect(err).toBeInstanceOf(McpDomainError);
      const domainErr = err as McpDomainError;
      expect(domainErr.code).toBe('INVALID_EXTENSION');
      // Mensagem deve citar as DUAS extensões aceitas.
      expect(domainErr.message + ' ' + (domainErr.hint ?? '')).toMatch(/\.fw/);
      expect(domainErr.message + ' ' + (domainErr.hint ?? '')).toMatch(/\.fwc/);
    }
  });

  it('readFwFileFromDisk returns audioBlobs via decodeFwFileWithBlobs', async () => {
    const { store, bytes } = buildStoreWithAudio();
    const target = path.join(tmpDir, 'com-audio.fwc');
    await saveFwFileToDisk(store.getProject(), target, false, store.getAudioBlobs());

    const read = await readFwFileFromDisk(target);
    expect(read.audioBlobs).toBeInstanceOf(Map);
    const assets = read.project.audioAssets ?? [];
    expect(assets).toHaveLength(1);
    expect(assets[0].name).toBe('trilha.wav');
    const decodedBlob = read.audioBlobs.get(assets[0].blobId);
    expect(decodedBlob).toBeDefined();
    expect(Array.from(decodedBlob!)).toEqual(Array.from(bytes));

    // .fw leve: o asset permanece no mapa com 0 bytes (item pendente).
    const fwOnly = path.join(tmpDir, 'sem-audio.fw');
    await saveFwFileToDisk(store.getProject(), fwOnly, false);
    const readFw = await readFwFileFromDisk(fwOnly);
    const fwAssets = readFw.project.audioAssets ?? [];
    expect(fwAssets).toHaveLength(1);
    expect(readFw.audioBlobs.get(fwAssets[0].blobId)?.byteLength ?? -1).toBe(0);
  });

  it('saveFwFileToDisk writes COMPLETE for .fwc and LIGHT for .fw', async () => {
    const { store, bytes, durationSec } = buildStoreWithAudio();
    const project = store.getProject();
    const blobs = store.getAudioBlobs();

    const fwcTarget = path.join(tmpDir, 'completo.fwc');
    const fwTarget = path.join(tmpDir, 'leve.fw');
    await saveFwFileToDisk(project, fwcTarget, false, blobs);
    await saveFwFileToDisk(project, fwTarget, false, blobs);

    const fwcSize = (await fs.stat(fwcTarget)).size;
    const fwSize = (await fs.stat(fwTarget)).size;
    // .fwc embute os bytes de áudio; .fw grava apenas metadados.
    expect(fwcSize).toBeGreaterThan(bytes.length);
    expect(fwSize).toBeLessThan(fwcSize);

    const readBack = await readFwFileFromDisk(fwTarget);
    const assets = readBack.project.audioAssets ?? [];
    expect(assets).toHaveLength(1);
    expect(assets[0].name).toBe('trilha.wav');
    expect(assets[0].durationSec).toBeCloseTo(durationSec, 6);
    // Item vira pendente (0 bytes) no formato leve.
    const blob = readBack.audioBlobs.get(assets[0].blobId);
    expect(blob).toBeDefined();
    expect(blob!.byteLength).toBe(0);
  });

  it('refuses to overwrite an existing .fw WITH embedded audio unless confirmAudioDiscard', async () => {
    const { store, bytes } = buildStoreWithAudio();
    const project = store.getProject();
    const blobs = store.getAudioBlobs();

    // Simula um .fw LEGADO com áudio embutido no destino.
    const legacyTarget = path.join(tmpDir, 'legado-com-audio.fw');
    await fs.writeFile(legacyTarget, Buffer.from(encodeFwFile(project, blobs)));

    // Sem confirmação ⇒ recusa acionável (músicas sairiam do arquivo).
    await expect(
      saveFwFileToDisk(project, legacyTarget, true, blobs)
    ).rejects.toMatchObject({ code: 'AUDIO_DISCARD_REQUIRED' });

    // Conteúdo original intacto após a recusa.
    const stillLegacy = await readFwFileFromDisk(legacyTarget);
    expect((stillLegacy.audioBlobs.get(stillLegacy.project.audioAssets![0].blobId) ?? new Uint8Array()).byteLength).toBe(bytes.length);

    // Com confirmAudioDiscard ⇒ grava leve deliberadamente.
    await saveFwFileToDisk(project, legacyTarget, true, blobs, {
      confirmAudioDiscard: true,
    });
    const afterDiscard = await readFwFileFromDisk(legacyTarget);
    const afterBlob = afterDiscard.audioBlobs.get(afterDiscard.project.audioAssets![0].blobId);
    expect(afterBlob?.byteLength ?? 0).toBe(0);

    // .fw destino SEM áudio embutido não dispara o guard.
    const plainTarget = path.join(tmpDir, 'plain.fw');
    await saveFwFileToDisk(project, plainTarget, false);
    await expect(
      saveFwFileToDisk(project, plainTarget, true)
    ).resolves.toBeDefined();
  });

  it('refuses .fwc with pending (byte-less) assets unless allowIncompleteAudio', async () => {
    const { store } = buildStoreWithAudio('pendente.wav');
    const project = store.getProject();

    // Mapa de blobs SEM o conteúdo do asset ⇒ item pendente.
    await expect(
      saveFwFileToDisk(project, path.join(tmpDir, 'incompleto.fwc'), false, new Map())
    ).rejects.toMatchObject({ code: 'INCOMPLETE_AUDIO' });

    // Recusa cita o nome do item pendente.
    try {
      await saveFwFileToDisk(project, path.join(tmpDir, 'incompleto2.fwc'), false, new Map());
      expect.fail('Expected INCOMPLETE_AUDIO');
    } catch (err) {
      expect(err).toBeInstanceOf(McpDomainError);
      expect((err as McpDomainError).message).toContain('pendente.wav');
    }

    // Com allowIncompleteAudio ⇒ grava com o item pendente (0 bytes).
    await saveFwFileToDisk(project, path.join(tmpDir, 'incompleto.fwc'), false, new Map(), {
      allowIncompleteAudio: true,
    });
    const readBack = await readFwFileFromDisk(path.join(tmpDir, 'incompleto.fwc'));
    expect(readBack.project.audioAssets).toHaveLength(1);
    expect(
      readBack.audioBlobs.get(readBack.project.audioAssets![0].blobId)?.byteLength ?? 0
    ).toBe(0);

    // .fwc com TODOS os bytes presentes não dispara o guard.
    const { store: okStore } = buildStoreWithAudio('completa.wav');
    await expect(
      saveFwFileToDisk(okStore.getProject(), path.join(tmpDir, 'completa.fwc'), false, okStore.getAudioBlobs())
    ).resolves.toBeDefined();
  });

  it('legacy .fw tests stay green: audioBlobs empty map for audio-free shows', async () => {
    const store = new ShowStore();
    store.setTitle('Sem Audio');
    const target = path.join(tmpDir, 'sem-audio.fw');
    await saveFwFileToDisk(store.getProject(), target, false);
    const read = await readFwFileFromDisk(target);
    expect(read.project.title).toBe('Sem Audio');
    expect(read.audioBlobs.size).toBe(0);
  });
});
