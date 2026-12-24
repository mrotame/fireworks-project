import { describe, expect, it } from 'vitest';
import { buildFwFilename } from '../../src/show/FwFormat';
import {
  SAVE_FORMAT_EXTENSIONS,
  buildSaveFilename,
  formatFromFileName,
} from '../../src/show/SaveFormat';

// Feature 016 (T002) — RED: src/show/SaveFormat.ts ainda não existe.
// Contract: specs/016-fwc-save-formats/data-model.md §2; contracts/fwc-save-formats.md §3.6.

describe('SaveFormat — formato de salvamento (.fw leve / .fwc completo)', () => {
  it('SAVE_FORMAT_EXTENSIONS mapeia cada formato para sua extensão', () => {
    expect(SAVE_FORMAT_EXTENSIONS.fw).toBe('.fw');
    expect(SAVE_FORMAT_EXTENSIONS.fwc).toBe('.fwc');
  });

  it('formatFromFileName reconhece .fw e .fwc (case-insensitive)', () => {
    expect(formatFromFileName('show.fw')).toBe('fw');
    expect(formatFromFileName('show.fwc')).toBe('fwc');
    expect(formatFromFileName('SHOW.FW')).toBe('fw');
    expect(formatFromFileName('SHOW.FWC')).toBe('fwc');
    expect(formatFromFileName('/tmp/dir/arquivo.FwC')).toBe('fwc');
  });

  it('formatFromFileName cai no default "fw" para extensão desconhecida ou vazia', () => {
    expect(formatFromFileName('show.txt')).toBe('fw');
    expect(formatFromFileName('show.fw.bak')).toBe('fw');
    expect(formatFromFileName('show')).toBe('fw');
    expect(formatFromFileName('')).toBe('fw');
    expect(formatFromFileName('.fw')).toBe('fw'); // só extensão oculta ⇒ sem nome válido
  });

  it('buildSaveFilename reproduz o slug de buildFwFilename com a extensão do formato', () => {
    expect(buildSaveFilename('Réveillon Copacabana 2026!', 'fw')).toBe(
      'reveillon-copacabana-2026.fw'
    );
    expect(buildSaveFilename('Réveillon Copacabana 2026!', 'fwc')).toBe(
      'reveillon-copacabana-2026.fwc'
    );
  });

  it('buildSaveFilename usa fallback "show-pyrolab" para título vazio/só espaços', () => {
    expect(buildSaveFilename('', 'fw')).toBe('show-pyrolab.fw');
    expect(buildSaveFilename('   ', 'fwc')).toBe('show-pyrolab.fwc');
  });

  it('buildSaveFilename limita o slug a 64 caracteres (mesma regra de buildFwFilename)', () => {
    const longTitle = 'a'.repeat(100);
    const name = buildSaveFilename(longTitle, 'fw');
    expect(name.length).toBe('.fw'.length + 64);
    expect(name.startsWith('a'.repeat(64))).toBe(true);
  });

  it('buildSaveFilename mantém compatibilidade bit a bit com buildFwFilename no formato "fw"', () => {
    // Garante que a generalização não mudou o comportamento legado (FR-012).
    const titles = [
      'Show de Réveillon',
      '  ',
      '',
      '!!! ### ???',
      'ÁGUAS-de-Fogo 2027 ÇÃÕ ãõêîôû',
      'UPPER lower MiXeD 123',
    ];
    for (const title of titles) {
      expect(buildSaveFilename(title, 'fw')).toBe(buildFwFilename(title));
    }
  });
});