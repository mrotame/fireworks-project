import { describe, expect, it } from 'vitest';
import {
  batchResultEnvelope,
  compactCueTable,
  CUE_DETAIL_CANONICAL_FIELDS,
  summarizeWriteResult,
} from '../../src/mcp/ToolSummarizers';

describe('Feature 024 — ToolSummarizers (pure serialization)', () => {
  describe('summarizeWriteResult — dedup de avisos', () => {
    it('deduplica preservando ordem e trunca em 10 únicos mantendo warningsTotal total', () => {
      const warnings = [
        'w1', 'w2', 'w1', 'w3', 'w2', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9', 'w10',
        'w11', 'w3', 'w1',
      ];
      const summary = summarizeWriteResult('add_cues', {
        revision: 3,
        affectedCount: warnings.length,
        warnings,
      });
      expect(summary.ok).toBe(true);
      expect(summary.tool).toBe('add_cues');
      expect(summary.warningsTotal).toBe(15);
      expect(summary.warnings).toHaveLength(10);
      // primeiros 10 únicos na ordem de ocorrência
      expect(summary.warnings).toEqual([
        'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9', 'w10',
      ]);
    });

    it('warnings ausentes ⇒ warningsTotal 0 e lista vazia', () => {
      const summary = summarizeWriteResult('remove_cues', {
        revision: 1,
        affectedCount: 0,
      });
      expect(summary.warningsTotal).toBe(0);
      expect(summary.warnings).toEqual([]);
    });
  });

  describe('summarizeWriteResult — firstId/lastId', () => {
    it('emite firstId/lastId na ordem da chamada', () => {
      const summary = summarizeWriteResult('add_cues', {
        revision: 5,
        affectedCount: 300,
        ids: ['cue-0001', 'cue-0002', 'cue-0300'],
        context: { layerId: 'layer-abc' },
      });
      expect(summary.firstId).toBe('cue-0001');
      expect(summary.lastId).toBe('cue-0300');
      expect(summary.context).toEqual({ layerId: 'layer-abc' });
    });

    it('omite firstId/lastId quando affectedCount === 0', () => {
      const summary = summarizeWriteResult('update_cues', {
        revision: 2,
        affectedCount: 0,
        ids: [],
      });
      expect(summary.firstId).toBeUndefined();
      expect(summary.lastId).toBeUndefined();
    });

    it('context é opcional e omitido quando não aplicável', () => {
      const summary = summarizeWriteResult('remove_cues', {
        revision: 1,
        affectedCount: 2,
      });
      expect(summary.context).toBeUndefined();
    });
  });

  describe('compactCueTable — tabela colunar de cues', () => {
    const cueA = {
      id: 'cue-1',
      layerId: 'layer-1',
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'gold',
      seed: 42,
      startTime: 1.5,
      burstTime: 3.5,
      x: 0.5,
      y: 0.3,
    };
    const cueB = { ...cueA, id: 'cue-2', type: 'willow', seed: 7 };

    it('sem fields usa as colunas canônicas na ordem padrão', () => {
      const table = compactCueTable([cueA, cueB]);
      expect(table.columns).toEqual(CUE_DETAIL_CANONICAL_FIELDS);
      expect(table.rows).toHaveLength(2);
      expect(table.rows[0][0]).toBe('cue-1');
      expect(table.rows[1][table.columns.indexOf('type')]).toBe('willow');
    });

    it('com fields projeção exatamente na ordem pedida (campos canônicos)', () => {
      const table = compactCueTable([cueA, cueB], ['type', 'id', 'seed']);
      expect(table.columns).toEqual(['type', 'id', 'seed']);
      expect(table.rows[0]).toEqual(['peony', 'cue-1', 42]);
    });

    it('lista vazia ⇒ colunas canônicas e zero linhas', () => {
      const table = compactCueTable([]);
      expect(table.columns).toEqual(CUE_DETAIL_CANONICAL_FIELDS);
      expect(table.rows).toEqual([]);
    });
  });

  describe('batchResultEnvelope — três estados', () => {
    it('ok quando todas concluíram', () => {
      const env = batchResultEnvelope(3, [
        { index: 0, ok: true, result: { a: 1 } },
        { index: 1, ok: true, result: { b: 2 } },
        { index: 2, ok: true, result: {} },
      ]);
      expect(env.status).toBe('ok');
      expect(env.completedCount).toBe(3);
      expect(env.totalCount).toBe(3);
    });

    it('partial quando ≥1 concluiu e ≥1 falhou', () => {
      const env = batchResultEnvelope(4, [
        { index: 0, ok: true, result: {} },
        { index: 1, ok: false, error: { code: 'INVALID_INPUT', message: 'boom' } },
        { index: 2, ok: true, result: {} },
      ]);
      expect(env.status).toBe('partial');
      expect(env.completedCount).toBe(2);
      expect(env.totalCount).toBe(4);
    });

    it('error quando nenhuma concluiu', () => {
      const env = batchResultEnvelope(2, [
        { index: 0, ok: false, error: { code: 'CUE_NOT_FOUND', message: 'x' } },
      ]);
      expect(env.status).toBe('error');
      expect(env.completedCount).toBe(0);
      expect(env.totalCount).toBe(2);
    });
  });
});