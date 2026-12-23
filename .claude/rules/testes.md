---
paths:
  - 'tests/**'
  - 'vitest.config.mts'
  - 'vitest.net.config.mts'
  - 'vitest.setup.ts'
  - 'playwright.config.ts'
  - 'playwright.perf.config.ts'
  - 'playwright.sandbox.config.ts'
---

# Testes

Como as suítes funcionam: `docs/07-qualidade/testes.md`. O que precisa passar em cada momento: `docs/07-qualidade/pronto.md`.

- Todo teste que toca o banco usa o banco de teste; quem garante é `loadTestEnv` (`tests/helpers/testEnv.ts`). Nunca apontar teste para o banco de dev.
- O `test:int` nunca fala com serviço de fora. Mercado Pago, Melhor Envio e ViaCEP de verdade só no `test:net` e no `test:sandbox`.
- Arquivo novo em `tests/e2e/`: pôr no grupo mais leve de `.github/ci/e2e-grupos.txt`, senão a CI reprova.
- Teste novo: provar quebrando o código de propósito e desfazer a quebra.
- Reaproveitar os ajudantes de `tests/helpers/` (seed, limpeza, axe, celular lento, simulações) antes de criar outro.
- Teste instável reprova: achar a causa, não aumentar o tempo limite às cegas.
