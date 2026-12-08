# Logo e favicon

> Objetivo: dizer como o logo e o favicon são gerados e onde ficam. · Ler antes de: mudar nome, slogan ou cor da marca, ou qualquer arquivo de `public/brand/`. · Fonte de verdade de: os arquivos da marca.
> Conferido contra o código em: 2026-12-07, commit dad8b5f (veio do antigo README da pasta de logo, em docs/design/logo).

Gerados por `pnpm brand` (`scripts/brand/generate.ts`) a partir de `src/lib/brand.ts` (nome curto,
destaque, slogan) e das cores de `src/app/(app)/tokens.css`. Trocou o nome ou uma cor da marca →
rodar `pnpm brand`. O teste `tests/int/brand-assets.int.spec.ts` falha se os arquivos ficarem para
trás. Não editar os gerados à mão.

| Arquivo | Uso |
| --- | --- |
| `public/brand/logo-claro.svg` | logo em fundo claro (documento, OG). E-mail não mostra SVG: a etapa 12 gera PNG |
| `public/brand/logo-escuro.svg` | logo em fundo escuro (como o cabeçalho do protótipo) |
| `public/brand/simbolo.svg` | só o heptagrama, cor por `currentColor` (inline ou máscara CSS; como `<img>` sai preto) |
| `public/icon.svg`, `public/favicon.ico` (16/32/48) | favicon: quadrado marrom + heptagrama dourado |
| `public/apple-icon.png` (180) | ícone do iPhone, quadrado cheio (o iOS arredonda) |
| `src/components/brand/logoGeometry.generated.ts` | geometria do `<Logo>` (SVG inline, cor por token) |

Conceito ([D-0025](../10-decisoes/README.md)): heptagrama {7/3} "Sete Linhas", as sete linhas da Umbanda, em traço. Estilo
do `.logo` de `docs/prototypes/home.html`: nome em maiúsculas com tracking largo, "7" dourado em
itálico e maior, slogan em maiúsculas pequenas. Texto em contorno (fontes OFL, ver
`src/fonts/FONTES.md`).
