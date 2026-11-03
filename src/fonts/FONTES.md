# Fontes self-host — proveniência e medição (20.8 · política 16.18/19.11)

Decisão de mecânica (Lote C da #20): **`next/font/local` com artefatos OFICIAIS versionados
no repo** — determinístico (mesmo byte em todo build/CI, sem rede) contra `next/font/google`
(download no build + versão flutuante do catálogo). Peso MEDIDO antes da pinagem (regra 19.11).

| Família        | Versão | Arquivo                   | Peso medido               | Eixos                         | Origem (URL pinada por tag)                                                                    | Licença                           | SHA-256                                                            |
| -------------- | ------ | ------------------------- | ------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Inter (texto)  | v4.1   | `InterVariable-4.1.woff2` | **352.240 B = 344,0 KiB** | `opsz` 14–32 + `wght` 100–900 | `https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.woff2`        | OFL 1.1 (`LICENCA-Inter-OFL.txt`) | `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3` |
| Lora (display) | v3.021 | `Lora-wght-3.021.woff2`   | **84.272 B = 82,3 KiB**   | `wght` 400–700                | `https://raw.githubusercontent.com/cyrealtype/Lora/v3.021/fonts/webfonts/Lora%5Bwght%5D.woff2` | OFL 1.1 (`LICENCA-Lora-OFL.txt`)  | `e4359fb64060d178a1a2d14e56e6dcba97a79361328e0492b67891e7a454e1e3` |

**Total: 436.512 B = 426,3 KiB** (2 arquivos variable — 1 por família, todos os pesos).

Decisões declaradas:

- **Itálicos NÃO versionados** (YAGNI — nenhum uso especificado na #19; entram por decisão
  quando um consumidor real aparecer).
- **Charset dos artefatos oficiais é maior que latin/latin-ext** (Inter inclui grego/cirílico;
  Lora inclui cirílico). Subset fino exigiria ferramenta nova (fonttools/pyftsubset) →
  **reportado ao gate de 5 passos (⏸ dono)** como otimização opcional (~-40–60% estimado);
  o peso medido acima é o número honesto contra o budget 19.18 (valor numérico `[H]` → #31).
- `font-display: swap` + `adjustFontFallback` (fallback métrico anti-CLS — 16.18) no
  `src/app/layout.tsx`; zero CDN de fonte em runtime (LGPD 12.10).
