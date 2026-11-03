# Fontes self-host: origem e peso

`next/font/local` com os arquivos oficiais versionados no repo: o mesmo byte em todo build,
sem rede e sem CDN de fonte em runtime (LGPD).

| Família        | Versão | Arquivo                   | Peso medido               | Eixos                         | Origem (URL pinada por tag)                                                                    | Licença                           | SHA-256                                                            |
| -------------- | ------ | ------------------------- | ------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Inter (texto)  | v4.1   | `InterVariable-4.1.woff2` | **352.240 B = 344,0 KiB** | `opsz` 14–32 + `wght` 100–900 | `https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.woff2`        | OFL 1.1 (`LICENCA-Inter-OFL.txt`) | `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3` |
| Lora (display) | v3.021 | `Lora-wght-3.021.woff2`   | **84.272 B = 82,3 KiB**   | `wght` 400–700                | `https://raw.githubusercontent.com/cyrealtype/Lora/v3.021/fonts/webfonts/Lora%5Bwght%5D.woff2` | OFL 1.1 (`LICENCA-Lora-OFL.txt`)  | `e4359fb64060d178a1a2d14e56e6dcba97a79361328e0492b67891e7a454e1e3` |

**Total: 436.512 B = 426,3 KiB** (2 arquivos variable — 1 por família, todos os pesos).

Decisões:

- **Itálicos não versionados**: nenhum uso hoje; entram quando um consumidor real aparecer.
- **Charset maior que latin/latin-ext** (Inter traz grego/cirílico; Lora, cirílico). Um subset
  exigiria ferramenta nova (pyftsubset); fica como otimização opcional (~40–60% menor, estimado).
- `display: swap` + fallback métrico (`adjustFontFallback`) contra salto de layout, em
  `src/app/(app)/fonts.ts`.
