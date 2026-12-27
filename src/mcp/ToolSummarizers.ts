/**
 * Feature 024 — Otimização de Tokens e Lotes do Servidor MCP.
 *
 * Módulo PURO de serialização de apresentação (sem DOM, sem zod, sem domínio):
 * resume resultados de escrita (`summarizeWriteResult`), projeta cues em tabela
 * colunar (`compactCueTable`) e monta o envelope de `batch_execute`
 * (`batchResultEnvelope`). Reutilizado pelas tools de `createMcpServer`, pelo
 * dispatcher interno do batch e pelos testes unitários (FR-018).
 */

/** Limite de avisos únicos preservados no summary (data-model.md §1). */
export const SUMMARY_WARNINGS_LIMIT = 10;

/**
 * Chaves canônicas de `InspectedCueDetail` (`src/show/ShowDiagnostics.ts`), na
 * ordem padrão das colunas da tabela compacta (data-model.md §5 / R6).
 */
export const CUE_DETAIL_CANONICAL_FIELDS: readonly string[] = [
  'id',
  'layerId',
  'trackId',
  'type',
  'colorPalette',
  'customColorHex',
  'seed',
  'startTime',
  'ascentSec',
  'burstTime',
  'afterglowSec',
  'endTime',
  'totalDurationSec',
  'x',
  'y',
  'customAscentSec',
  'customAfterglowSec',
  'launchX',
  'launchAngleDeg',
  'swayIntensity',
  'launchXMode',
  'launchAngleMode',
  'swayMode',
  'explosionScalePct',
  'ascent',
];

export type ResponseMode = 'summary' | 'full';

export interface WriteSummaryInput {
  revision: number;
  /** Itens afetados (cues criados/atualizados/removidos/compostos). */
  affectedCount: number;
  /** IDs afetados na ordem da chamada (ou identificador natural da tool). */
  ids?: string[];
  /** Contexto mínimo, ex. `{ layerId }` quando aplicável. */
  context?: Record<string, unknown>;
  /** Avisos BRUTOS gerados pela operação (contagem total preservada). */
  warnings?: string[];
}

export interface WriteSummary {
  ok: true;
  tool: string;
  affectedCount: number;
  revision: number;
  context?: Record<string, unknown>;
  /** Contagem TOTAL de avisos gerados (mesmo com a lista truncada). */
  warningsTotal: number;
  /** Até 10 únicos, deduplicados preservando ordem de ocorrência. */
  warnings: string[];
  firstId?: string;
  lastId?: string;
}

/** Dedup preservando ordem de ocorrência, primeiros `limit` únicos. */
function dedupeWarnings(warnings: string[], limit: number): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const w of warnings) {
    if (seen.has(w)) continue;
    seen.add(w);
    unique.push(w);
    if (unique.length >= limit) break;
  }
  return unique;
}

/** Envelope de sucesso padrão das 4 tools de escrita (data-model.md §1). */
export function summarizeWriteResult(
  tool: string,
  input: WriteSummaryInput
): WriteSummary {
  const warnings = input.warnings ?? [];
  const summary: WriteSummary = {
    ok: true,
    tool,
    affectedCount: input.affectedCount,
    revision: input.revision,
    ...(input.context !== undefined ? { context: input.context } : {}),
    warningsTotal: warnings.length,
    warnings: dedupeWarnings(warnings, SUMMARY_WARNINGS_LIMIT),
  };
  if (input.affectedCount > 0 && input.ids && input.ids.length > 0) {
    summary.firstId = input.ids[0];
    summary.lastId = input.ids[input.ids.length - 1];
  }
  return summary;
}

export interface CompactCueTable {
  /** Campos canônicos, ou exatamente `fields` na ordem pedida. */
  columns: string[];
  /** Uma linha por cue, alinhada a `columns`. */
  rows: unknown[][];
}

/**
 * Tabela colunar de cues: emite cada valor UMA vez (sem repetição de chaves
 * JSON por cue) — base do ≥60% de redução em `format: "compact"` (SC-002).
 */
export function compactCueTable(
  cues: ReadonlyArray<Record<string, unknown>>,
  fields?: readonly string[]
): CompactCueTable {
  const columns = (fields ?? CUE_DETAIL_CANONICAL_FIELDS).slice();
  const rows = cues.map((cue) => columns.map((col) => cue[col] ?? null));
  return { columns, rows };
}

export interface BatchStepResult {
  index: number;
  ok: boolean;
  /** Presente quando ok. */
  result?: unknown;
  /** Presente quando falhou (payload exato de `McpDomainError`). */
  error?: { code: string; message: string };
}

export type BatchStatus = 'ok' | 'partial' | 'error';

export interface BatchResultEnvelope {
  status: BatchStatus;
  completedCount: number;
  totalCount: number;
  results: BatchStepResult[];
}

/**
 * Envelope de `batch_execute` (data-model.md §4): ok = todas concluíram;
 * partial = ≥1 concluiu e ≥1 falhou; error = nenhuma concluiu.
 */
export function batchResultEnvelope(
  totalCount: number,
  results: BatchStepResult[]
): BatchResultEnvelope {
  const completedCount = results.filter((r) => r.ok).length;
  const status: BatchStatus =
    completedCount === totalCount && totalCount > 0
      ? 'ok'
      : completedCount === 0
        ? 'error'
        : 'partial';
  return {
    status,
    completedCount,
    totalCount,
    results,
  };
}