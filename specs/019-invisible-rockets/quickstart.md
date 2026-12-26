# Quickstart: validação da feature 019 (Foguetes Invisíveis em Ascensão)

Guia de validação end-to-end. Detalhes de formato em [contracts/fw-format-v10.md](./contracts/fw-format-v10.md), de MCP em [contracts/mcp-settings-parity.md](./contracts/mcp-settings-parity.md), de campos em [data-model.md](./data-model.md).

## Pré-requisitos

```bash
cd /home/otame/dev/fireworks-project
export PATH="$HOME/.local/node/bin:$PATH"
npm install   # se necessário
```

## 1. Gates automatizados (obrigatórios a cada tarefa)

```bash
npm run build                       # TypeScript estrito verde
npm test                            # suíte Vitest completa (inclui matriz legada .fw sem edições)
npm run typecheck:mcp && npm run build:mcp   # paridade MCP (src/show e src/mcp tocados)
python3 scripts/mcp-stdio-smoke.py --expect-tools 19   # smoke stdio: handshake + contagem + chamada viva
```

Suítes estendidas: `tests/unit/fw-format.test.ts` (round-trip v10 + legada), `tests/unit/show-store.test.ts` (updateSettings), `tests/unit/mcp-server-tools.test.ts` (paridade), nova `tests/unit/ascent-presentation.test.ts` (gates puros: Mine intocado, explosão inalterada com flags ativas).

## 2. Comportamento clássico por padrão (US1 cenário 4 / SC-003)

1. `./dev.sh` → Planejador. Criar show com 3+ fogos, Play Preview sem ativar nada: ascensão visível, áudio de morteiro presente — idêntico ao comportamento atual.

## 3. Opção visual (US1 / SC-001)

1. `Arquivo ▾ → Configurações…` → ativar "Ocultar foguetes na subida" → Play Preview e Play Show.
2. Esperado: nenhum rastro/corpo, nenhum clarão de disparo na base (Praia à Noite), nenhuma fumaça de lançamento; explosões nos mesmos pontos e tempos (tolerância 1 frame). Marcadores 2D e guias de trajetória no Planejador permanecem visíveis (FR-008).
3. Praia à Noite + `Reflexo / Horizonte` e oceano 3D: reflexo da subida ausente; reflexo da explosão presente.
4. Modo Teste: opção respeitada (clique no céu → só explosão).

## 4. Opção acústica (US1 cenário 3 / SC-002)

1. Ativar apenas "Silenciar áudio de subida": nenhum som de morteiro/apito em Play Preview/Play Show/Modo Teste; explosões com timbre/sincronia intactos; jato contínuo do `Mine` inalterado (Q4).
2. Alternância durante reprodução: vale imediatamente para os próximos lançamentos, sem reiniciar (FR-007).

## 5. Independência e undo (edge cases)

1. Ativar só uma opção ⇒ a outra permanece clássica.
2. Desfazer (Ctrl+Z / toast "Desfazer") restaura o estado anterior de cada campo (FR-010).
3. Scrub/pausa da timeline com opções ativas: reconstrução determinística intacta (`deterministic-scrub` verde; explosões não corrompem).

## 6. Persistência `.fw` (US2 / SC-003)

1. Ativar ambas → Salvar `.fw` → fechar → Abrir: ambas ativas, independentes.
2. Abrir um `.fw` antigo (v1–v9, ex. gerado antes da feature): abre sem erros, opções desativadas.

## 7. MCP (US3 / SC-006)

Via `scripts/mcp-stdio-smoke.py` ou cliente MCP: `create_show` com `settings.hideAscentVisuals/muteLaunchAudio` ⇒ `inspect_show` confere; `update_show_settings` alterna; valor inválido ⇒ erro com hint. Ponte ao vivo: espelhar no navegador e confirmar as preferências no snapshot.

## 8. Desempenho (SC-005)

Show padrão de teste em Play Show com opções ativas vs. clássicas: mesma taxa de quadros (sem queda > 5%) — na prática, custo menor (menos sparks/eventos de áudio).

## Critérios de aceite mapeados

SC-001 → §3; SC-002 → §4; SC-003 → §6 + gate §1.3; SC-004 → §3.1 (descoberta em < 15s no menu); SC-005 → §8; SC-006 → §7.