# Contract: Armazenamento do Cache de Sessão (IndexedDB)

Implementado por `src/ui/SessionCacheStore.ts` (único ponto do app com IndexedDB). API assíncrona mínima:

| Operação | Assinatura conceitual | Comportamento |
|----------|----------------------|---------------|
| `open()` | `() => Promise<Db>` | abre/cria DB `pyrolab-session`, store `session` (keyPath none, key `"current"` fixa); idempotente. Implementação: função interna `openDb()` com memoização via `dbPromise` — não exportada; a superfície pública do módulo (`src/ui/SessionCacheStore.ts`) usa nomes namespaced: `readSessionCache()`, `writeSessionCache(record)`, `clearSessionCache()` |
| `read()` | `() => Promise<CacheRecord \| null>` | resolve `null` quando não há record; nunca rejeita por "ausente"; rejeita só por erro de infra (tratado como inválido pelo chamador) |
| `write(record)` | `(r: CacheRecord) => Promise<void>` | gravação atômica do record único; `QuotaExceededError` propaga ao chamador (aviso FR-008); record anterior é preservado em caso de falha |
| `clear()` | `() => Promise<void>` | remove o record (usado em "Começar do zero" e em cache inválido) |

## Record persistido

```text
CacheRecord {
  schemaVersion: 1
  savedAt: string (ISO 8601, UTC)
  fw: ArrayBuffer   // payload .fw v9 (encodeFwFile), decodificado por decodeFwFileWithBlobs
}
```

## Garantias

- Nunca escreve payload parcial: só há `put` com encode completo bem-sucedido.
- Falha de escrita não destrói o último bom record (write único atômico por key).
- Erros de infra não-cota (ex.: `SecurityError`/modo anônimo sem IndexedDB) degradam graciosamente sem impedir abertura ou edição do app.
- Nenhuma sincronização entre abas (last-write-wins); sem BroadcastChannel.
- Versão de schema desconhecida no decode ⇒ tratado como inválido pelo chamador (FR-007), que emite `clear()`.