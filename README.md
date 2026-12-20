# PyroLab — Simulador de Fogos de Artifício (MVP)

Simulador 3D interativo de fogos de artifício focado em realismo físico, visual e sonoro, construído com **Three.js (WebGL2)**, **Shaders GLSL customizados**, pós-processamento **HDR Mipmap Bloom + AgX Tone Mapping** (`postprocessing`) e síntese de áudio procedural em tempo real via **Web Audio API**.

## Funcionalidades do MVP

- **10 tipos clássicos de shows pirotécnicos** selecionáveis pela sidebar (ou teclas `1`–`0`):
  1. **Peony (Peônia)** — Esfera limpa e vibrante de estrelas coloridas.
  2. **Chrysanthemum (Crisântemo)** — Esfera cheia com longas pétalas luminosas.
  3. **Willow (Salgueiro)** — Arcos dourados lentos que caem em cascata.
  4. **Brocade Crown (Coroa de Brocado)** — Renda dourada cintilante de grande impacto.
  5. **Palm (Palmeira)** — Subida com cauda espessa ("tronco") e grandes ramos arqueados.
  6. **Crossette** — Estrelas que viajam e se dividem simultaneamente em cruzes (`+`).
  7. **Pistil (Pistilo)** — Dupla esfera concêntrica com núcleo em cor contrastante.
  8. **Strobe / Glitter (Estrobo)** — Nuvem flutuante de luz piscante.
  9. **Crackling (Crepitante / Dragon Eggs)** — Estrelas que terminam em micro-explosões caóticas e estaladas.
  10. **Kamuro** — Cúpula japonesa ultra-densa de fios dourados que pairam e caem lentamente.
- **Paleta química de cores:** escolha entre a paleta autêntica de cada bomba, compostos pirotécnicos reais (Ouro, Estrôncio, Bário, Cobre, Sódio, Violeta, Prata) ou modo Multicolor.
- **Disparo realista por clique:** clique em qualquer ponto do céu para lançar um foguete da base que sobe em curva balística e explode exatamente no ponto clicado (segure o clique para rajadas).
- **Fumaça iluminada dinamicamente:** nuvens de fumaça invisíveis no céu preto que só se revelam quando iluminadas pelo clarão das explosões.
- **Áudio procedural (Web Audio API):** disparo de morteiro, assobio de subida, explosão com grave, reverberação de céu aberto e estalos secundários — sem arquivos externos (tecla `M` para mutar).
- **Painel retrátil:** pressione `Tab` ou clique na seta lateral para ocultar a sidebar.

## Como rodar

```bash
cd ~/dev/fireworks-project
./dev.sh
```

Ou, se já tiver `node` e `npm` no seu `PATH`:

```bash
npm run dev
```

Build de produção:

```bash
npm run build
```
