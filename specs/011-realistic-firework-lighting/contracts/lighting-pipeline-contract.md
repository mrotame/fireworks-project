# Interface & Shader Contracts: Iluminação Realista de Partículas e Explosões

**Feature**: `011-realistic-firework-lighting`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

---

## 1. Contratos Externos (`.fw`, MCP, UI) — Garantia de Zero Breaking Changes (`FR-012`)

| Interface Externa | Impacto desta Feature | Verificação |
| ----------------- | --------------------- | ----------- |
| Formato binário `.fw` (v1–v6) | **Nenhuma alteração** — 100% de compatibilidade de leitura/escrita preservada | `tests/unit/fw-format.test.ts` passa sem modificação |
| Servidor MCP (`src/mcp/*`, 17 tools) | **Nenhuma alteração** — nenhuma nova ferramenta ou parâmetro exigido | `tests/unit/mcp-server-tools.test.ts` e `mcp-standalone.test.ts` passam sem modificação |
| Interface de usuário (`src/ui/*`) | **Nenhum novo botão, slider ou opção visível** — calibração 100% automática | Play Show 100% limpo; HUD idêntica |
| `FireworkEngine.isIdle()` / Loop | **Contrato preservado** — encerramento do Loop depende apenas de foguetes, faíscas e fumaça | `tests/unit/show-playback.test.ts` passa sem modificação |

---

## 2. Contrato de Uniforms Compartilhados de Luz Dinâmica (`SceneRenderer` → Shaders)

Todos os materiais iluminados (`SMOKE_FRAGMENT_SHADER`, `BEACH_SKY_FRAGMENT_SHADER`, `BEACH_OCEAN_FRAGMENT_SHADER`, `WATER_FRAGMENT_SHADER`) compartilham as mesmas instâncias de arrays uniformes de `SceneRenderer`:

```glsl
#define MAX_LIGHTS 24 // sincronizado com MAX_DYNAMIC_LIGHTS em src/engine/shaders.ts

uniform int  uLightCount;                // [0..MAX_LIGHTS], early-out em loops
uniform vec4 uLightPos[MAX_LIGHTS];      // xyz = worldPos, w = falloff quadrático
uniform vec3 uLightColorFw[MAX_LIGHTS];  // (uLightColor em smoke/water) rgb = HDR color * intensity
uniform vec4 uLightMeta[MAX_LIGHTS];     // x = cloudGain [0..1], y = areaRadius, z = hazeGain [0..1], w = reserved
```

### Garantias de Compatibilidade Retroativa com Contratos Existentes
- `BEACH_SKY_FRAGMENT_SHADER` **mantém** os símbolos já testados por `tests/unit/shaders-contract.test.ts`:
  - `#define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}`
  - `uniform vec4 uLightPos[MAX_LIGHTS];`
  - `uniform vec3 uLightColorFw[MAX_LIGHTS];`
  - `uLightPos[li].w`, `MAX_LOCAL_FW`, `fwPosInvR2`, `odFw`, `beerDirect`.
- `BEACH_OCEAN_FRAGMENT_SHADER` **mantém**:
  - `#define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}`
  - `uniform sampler2D uOceanFoamTex;`
  - `uniform vec4 uLightPos[MAX_LIGHTS];`
  - `uniform vec3 uLightColorFw[MAX_LIGHTS];`
  - `uLightPos[i].w`.
- `SceneRenderer.setDynamicLight(...)` preserva compatibilidade com chamadas de 8 parâmetros e aceita parâmetros opcionais de metadados:
  ```ts
  setDynamicLight(
    index: number,
    x: number,
    y: number,
    z: number,
    falloff: number,
    r: number,
    g: number,
    b: number,
    cloudGain?: number,  // default: falloff > 0.028 ? 0.0 : 1.0
    areaRadius?: number, // default: 2.0
    hazeGain?: number    // default: falloff > 0.028 ? 0.0 : 0.85
  ): void
  ```
- `SceneRenderer.clearDynamicLightsFrom(startIndex: number)` zera os slots `[startIndex..MAX_DYNAMIC_LIGHTS-1]` e atualiza `uLightCount = clamp(startIndex, 0, MAX_DYNAMIC_LIGHTS)`.

---

## 3. Contrato de Reflexo Planar de Partículas (`PlanarReflectionPass` → `BEACH_OCEAN_FRAGMENT_SHADER` e `WATER_FRAGMENT_SHADER`)

```glsl
uniform sampler2D uReflSharpTex; // Reflexo HDR nítido de partículas emissivas (HalfFloat)
uniform sampler2D uReflBlurTex;  // Reflexo HDR suavizado anisotrópico para mar agitado/areia molhada
uniform mat4      uReflViewProj; // projectionMatrix * matrixWorldInverse da câmera espelhada
uniform vec2      uReflUvScale;  // Escala UV ativa [0.5..1.0] conforme tier adaptativo (zero realocação)
uniform float     uHasReflTex;   // 1.0 quando há partículas/clarões ativos refletidos; 0.0 quando ocioso
```

### Invariantes do Passe Planar
1. **Recorte de plano de água**: Durante a renderização em `sharpTarget`, todas as camadas emissivas (`sparkMat`, `statelessMat`, `flashMat`, `ribbons`, `gpuSparks`) aplicam recorte suave em `y = WATER_Y` (`-2.0`) para impedir que partículas submersas apareçam no reflexo.
2. **Margem anti-recorte & Sub-viewport Adaptativo**: `mirrorCamera` usa `fov = min(mainCamera.fov + 16, 116)` e preserva `uReflUvScale` dentro de `[0..uReflUvScale]` com borda suave (`smoothstep`) para eliminar qualquer artefato de borda sob distorção intensa de ondas. `GpuSparkSystem.renderToTarget(...)` aceita sub-viewport opcional `(viewportW, viewportH)` sincronizado com `uReflUvScale` ao desenhar em `sharpTarget`, garantindo alinhamento exato das faíscas GPU-TF em todos os níveis de `AdaptiveLightingTier` (`0`, `1`, `2`).
3. **Coerência Off-Screen (`FR-013`)**: `mirrorCamera` posicionada em `(cam.x, 2 * WATER_Y - cam.y, cam.z)` olhando na direção refletida em Y garante que fogos acima do topo da câmera principal permaneçam dentro do frustum refletido e apareçam normalmente na água.
4. **Ancoragem em `y = WATER_Y` e Híbrido por Zona do Mar (`FR-003`)**:
   - Em `BEACH_OCEAN_FRAGMENT_SHADER`, o ponto base projetado por `uReflViewProj` ancora a coordenada vertical no plano do espelho `y = WATER_Y` (`vec3(vWorldPos.x, WATER_Y, vWorldPos.z)`) — compensando a queda de curvatura `getEarthDrop` em alto-mar e a elevação da areia úmida — antes de aplicar o deslocamento pelas normais das ondas.
   - Na zona de arrebentação/mar próximo (`seaDist` pequeno): maior peso em `uReflBlurTex` + estiramento vertical pelas normais das ondas (`N.z`).
   - No mar aberto mais calmo (`seaDist` maior): aumento gradual do peso de `uReflSharpTex` para maior legibilidade das copas, arcos e cores.
5. **Custo Zero em Repouso / Fundo Preto Sem Água**: Quando `!isSurfaceWaterActive()` ou não há partículas/clarões ativos, nenhum passe planar nem blur é executado (`uHasReflTex = 0.0`).

---

## 4. Contrato de Nuvens Volumétricas & Bruma Costeira (`BEACH_SKY_FRAGMENT_SHADER`)

- **Portão explícito de nuvens (`FR-005`)**:
  - `cloudWeight = uLightMeta[li].x * horizVis * farCloudFade` (junto com guarda `uLightPos[li].w` para compatibilidade).
  - Para foguetes em subida, ignição de morteiro na superfície e `Mine`: `uLightMeta[li].x === 0.0` → **contribuição rigorosamente 0 nas nuvens altas**.
  - Para clarão aéreo de detonação / estágio *Multi-Break*: `uLightMeta[li].x === 1.0`.
  - Para copas sustentadas de partículas aéreas: `uLightMeta[li].x ≈ 0.34` (faixa fotográfica `25%–40%` do clarão inicial).
- **Bruma Costeira Local (`FR-006`, Q2=A)**:
  - Aplicada **exclusivamente** no shader de céu da **"Praia à Noite"** (nunca no **"Fundo Preto"**).
  - Usa `uLightMeta[li].z` (`hazeGain`) e distância angular 3D suave até `uLightPos[li].xyz` expandida por `areaRadius`, modulada por umidade baixa (`exp(-max(dir.y, 0.0) * 2.2)`) e limitada abaixo do limiar de bloom (`<= 0.13`) para criar halo colorido fotográfico sem bordas circulares nem perda de contraste das estrelas.

---

## 5. Contrato da Fumaça Local (`SMOKE_FRAGMENT_SHADER`)

- **Invariante Fundo Preto (`SC-007`)**: `if (totalLight <= 0.002) discard;` — fumaça não iluminada permanece 100% invisível no céu preto.
- **Iluminação Direcional 3D Sutil**: utiliza a posição relativa do fragmento na pluma (`vWorldPos` + `vUv`) contra cada fonte em `uLightPos[0..uLightCount-1]` com raio de área `uLightMeta[i].y`, conferindo volume interno e tonalidade fiel às partículas vizinhas durante toda a queima.
- **Diferenciação por Cenário (`FR-006`, Q2=A)**: `FireworkEngine` consulta `this.renderer.getScenario() === 'night-beach'` ao gerar plumas de fumaça da explosão e de rastros densos (mantendo volume discreto atual em `'black'` e aumentando suavemente ~1.35x na `'night-beach'`).
