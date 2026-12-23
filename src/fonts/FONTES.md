# Fontes self-host: origem e peso

`next/font/local` com os arquivos oficiais versionados no repo: o mesmo byte em todo build,
sem rede e sem CDN de fonte em runtime (LGPD).

| Família        | Versão | Arquivo no site                 | Peso                      | Eixos                         | Licença                           | SHA-256                                                            |
| -------------- | ------ | ------------------------------- | ------------------------- | ----------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Inter (texto)  | v4.1   | `InterVariable-4.1-latin.woff2` | **208.468 B = 203,6 KiB** | `opsz` 14–32 + `wght` 100–900 | OFL 1.1 (`LICENCA-Inter-OFL.txt`) | `9eab9b60c76ac86439bdf8331707bfa0d89792c370fd1effb5174cae56e9685f` |
| Lora (display) | v3.021 | `Lora-wght-3.021-latin.woff2`   | **46.852 B = 45,8 KiB**   | `wght` 400–700                | OFL 1.1 (`LICENCA-Lora-OFL.txt`)  | `6db3eee80f02c12be5fb9de24cc1e7e7c634c9df9758e904d134f2aa9f33b198` |

**Total: 255.320 B = 249,3 KiB** (2 arquivos variable, 1 por família, todos os pesos). Antes do
recorte: 436.512 B (Inter 352.240 B, Lora 84.272 B).

Decisões:

- **Itálicos não versionados**: nenhum uso hoje; entram quando um consumidor real aparecer.
- **Recorte latin + latin-ext** (etapa 8, 10/11/2026): o arquivo cheio da Inter traz grego e
  cirílico, que a loja não usa, e disputava a rede com a foto principal (o LCP) no celular lento.
  Ficam todos os caracteres do pt-BR, os eixos variáveis e todos os recursos OpenType (`tnum`,
  docs/04-frontend/marca.md, Identidade 6). O `rvrn` da Lora sai sozinho: ele só trocava o `Ђ` (cirílico)
  nos pesos altos. `tests/int/fonts-subset.int.spec.ts` prende caracteres, eixos, `tnum`,
  ausência de grego/cirílico e o teto de tamanho da Inter.
- `display: swap` + fallback métrico (`adjustFontFallback`) contra salto de layout, em
  `src/app/(app)/fonts.ts` (e as instâncias de `src/app/global-not-found.tsx`).

## Origem (arquivo cheio, URL pinada por tag)

| Arquivo cheio             | Origem                                                                                         | SHA-256                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `InterVariable-4.1.woff2` | `https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.woff2`        | `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3` |
| `Lora-wght-3.021.woff2`   | `https://raw.githubusercontent.com/cyrealtype/Lora/v3.021/fonts/webfonts/Lora%5Bwght%5D.woff2` | `e4359fb64060d178a1a2d14e56e6dcba97a79361328e0492b67891e7a454e1e3` |

## Recorte: faixas e comando

Ferramenta: `pyftsubset` do fonttools **4.68.0** (PyPI, 27/10/2026) com `brotli` 1.2.1 (extra
`woff`), rodado uma vez por `uvx` (uv 0.9.26). Não é dependência do projeto: nada no
`package.json`, nada instalado no sistema. `--exclude-newer` faz o uv escolher só pacotes com 7+
dias, como a regra que a loja tinha no pnpm até 23/12/2026 (D-0079).

Faixas: `latin` + `latin-ext` do Google Fonts (CSS da Inter e da Lora em
`fonts.googleapis.com/css2`, iguais para as duas, lidas em 10/11/2026), mais o que o `latin` do
Google não tem e o site mostra: `U+2190`, `U+2192` (← →, "Ver todos →"), `U+21B5` (↵, tecla da
busca) e `U+2264-2265` (≤ ≥, breakpoints do /design-system). A Lora não tem setas nem no arquivo
cheio.

- latin: `U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD`
- latin-ext: `U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF`
- acréscimo: `U+2190, U+2192, U+21B5, U+2264-2265`

Como regenerar (o resultado é byte a byte igual aos SHA-256 acima):

1. Baixar os 2 arquivos cheios das URLs da tabela "Origem" para uma pasta fora do repo e conferir
   o SHA-256 (`sha256sum`).
2. Nessa pasta, para cada fonte (`InterVariable-4.1` e `Lora-wght-3.021`):

```sh
U='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD,U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF,U+2190,U+2192,U+21B5,U+2264-2265'
uvx --exclude-newer 2026-11-03T00:00:00Z --from 'fonttools[woff]==4.68.0' pyftsubset \
  InterVariable-4.1.woff2 --unicodes="$U" --layout-features='*' --flavor=woff2 \
  --output-file=InterVariable-4.1-latin.woff2
```

3. Copiar os `-latin.woff2` para `src/fonts/` e rodar `pnpm test:int tests/int/fonts-subset.int.spec.ts`.
   Fonte nova (outra versão): atualizar esta página, os nomes em `fonts.ts` e
   `global-not-found.tsx`, e o teto de tamanho do teste (recorte + 5 %).

## Fontes do script do logo (não vão para o site)

`pnpm brand` desenha o texto do logo em contorno e precisa das instâncias estáticas, porque o
fontkit falha com WOFF2 variável. Ficam em `scripts/brand/fonts/` (fora de `src/`, o site não
carrega), com as licenças OFL ao lado.

| Arquivo                     | Uso no logo    | Origem (URL pinada por tag)                                                                         | SHA-256                                                            |
| --------------------------- | -------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Lora-SemiBold.woff2`       | nome           | `https://raw.githubusercontent.com/cyrealtype/Lora/v3.021/fonts/webfonts/Lora-SemiBold.woff2`       | `dfdfaf7165466ec43b74ea36e7333157433082362f55b97279518545e1ce0ee3` |
| `Lora-SemiBoldItalic.woff2` | "7" em itálico | `https://raw.githubusercontent.com/cyrealtype/Lora/v3.021/fonts/webfonts/Lora-SemiBoldItalic.woff2` | `5ffb85da42339a14aa0f573bd924cb43bea0bb4e24d68f025109f9c4eeea3d7b` |
| `Inter-Medium.woff2`        | slogan         | `https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/Inter-Medium.woff2`              | `0ff3e94614e1493eb556314fd247ae6c4a85a7783b4cc86be539940cf83f2a48` |
