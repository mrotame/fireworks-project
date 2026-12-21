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
