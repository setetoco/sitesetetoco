# Logo "7 Toco" — variações para a ⏸ [DONO] (20.8 · 19.12 decisão 3)

**STATUS: ⏸ CUMPRIDA — HEPTAGRAMA "SETE LINHAS" ACEITO PELO DONO (ADR-0016, 2026-07-17;
Lote 0.3 #21) · REFIXADO (2026-07-17).** `logo-heptagrama-sete-linhas.svg` é o símbolo oficial
da Loja 7 Toco. V1/V2/V3 (`logo-v1-encruzilhada.svg`, `logo-v2-caminho-que-abre.svg`,
`logo-v3-gesto-de-abrir.svg`) permanecem no diretório como rastro histórico das decisões
anteriores (preteridos, não usar) — o V2 "Caminho que abre" foi o símbolo oficial entre
2026-07-12 e 2026-07-17. Refixação executada: favicon (`public/icon.svg` + `public/apple-icon.png`
— PNG colhido do prerender do build; servidos de `public/` + `metadata.icons` porque rota de
metadata em `app/`, mesmo estática, custa +183,23 KiB gzip de maquinaria no worker) e marca no
header (`src/app/componentes/marca-loja.tsx`, símbolo + wordmark "7 Toco" + tagline "artigos de
umbanda" como link para a home) e imagem OG (`public/opengraph-image.png` 1200×630 +
`openGraph.images` manual — PNG colhido 1× do prerender do build; a rota `next/og` em runtime
custaria +961,78 KiB gzip no worker; regenerar o PNG só se símbolo/copy mudarem).

Conceito ATUAL (ADR-0016, herdando ADR-0004): heptagrama {7/3} "Sete Linhas" — estrela de 7
pontas em stroke, referência às sete linhas da Umbanda · simbologia inclusiva/equilibrada
(guard ADR-0004 conferido, não revogado — não restringe visualmente à linha de esquerda) ·
lockup "7 Toco" (numeral como elemento gráfico, herdado de 19.12 decisão 3) + tagline "artigos
de umbanda". O conceito V1-V3 ("caminhos/encruzilhada e/ou gesto de abrir") deixou de ser o
mote do símbolo em 2026-07-17 (nota material em `docs/categorias/06-marca-identidade-tom.md`
6.18) — traços mantidos como rastro histórico abaixo.

| Arquivo | Leitura do conceito | Traços | Status |
|---|---|---|---|
| `logo-heptagrama-sete-linhas.svg` | estrela {7/3} em stroke — sete linhas da Umbanda | 1 | **oficial (ADR-0016)** |
| `logo-v1-encruzilhada.svg` | a perna do 7 é um caminho cruzado por outro — encruzilhada explícita | 3 | rastro histórico |
| `logo-v2-caminho-que-abre.svg` | a perna do 7 bifurca — caminho que se abre (une os dois gestos) | 3 | rastro histórico (oficial 2026-07-12 a 2026-07-17) |
| `logo-v3-gesto-de-abrir.svg` | duas curvas espelhadas abrindo-se, emoldurando o 7 | 3 | rastro histórico |

Regras de uso (todas as variações):

- **Cor via token, nunca hardcoded:** os SVGs usam `currentColor` — o consumidor aplica
  `color: var(--color-acao-primaria)` (terracota sobre creme) ou `--color-texto-primario`
  /`--color-texto-inverso` (versões monocromáticas). Padrão standalone = mono.
- **Sem raster embutido**; traço proporcional ao viewBox (V1-V3: 2/24; heptagrama: 1.5/32 —
  escala uniforme em 16/24/48/96 px).
- Lockup completo (símbolo + wordmark "7 Toco" em Lora) é composto no consumo — o wordmark é
  texto real (HTML), não path, para permanecer selecionável/acessível.
- Prévia visual para a pausa: `previa.html` (cópia inline dos SVGs canônicos — descartável).
