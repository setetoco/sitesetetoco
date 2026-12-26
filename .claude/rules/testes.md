---
paths:
  - 'tests/**'
  - 'vitest.config.mts'
  - 'vitest.net.config.mts'
  - 'vitest.setup.ts'
  - 'playwright.config.ts'
  - 'playwright.perf.config.ts'
  - 'scripts/**/*.test.ts'
  - 'playwright.sandbox.config.ts'
---

# Testes

Como as suítes funcionam: `docs/07-qualidade/testes.md`. O que precisa passar em cada momento: `docs/07-qualidade/pronto.md`.

- Todo teste que toca o banco usa o banco de teste; quem garante é `loadTestEnv` (`tests/helpers/testEnv.ts`). Nunca apontar teste para o banco de dev.
- O `test:int` nunca fala com serviço de fora. Mercado Pago de verdade só no `test:net` e no `test:sandbox`; Melhor Envio e ViaCEP de verdade, só no `test:net` (no `test:sandbox` o frete é falso).
- Arquivo novo em `tests/e2e/`: pôr no grupo mais leve de `.github/ci/e2e-grupos.txt`, senão a CI reprova.
- Teste novo de servidor em `tests/int/` começa com `// @vitest-environment node`: sem essa linha, roda como navegador (jsdom).
- De Testing Library, só `@testing-library/react` está instalada: `fireEvent` e `expect` comum, sem `user-event` nem `toBeInTheDocument`.
- "Não aconteceu" se prova com um sinal (contador de chamadas, espera da trava), nunca só com um tempo fixo: numa máquina lenta, o teste passaria com o erro de volta.
- Chave inventada com o formato das do Mercado Pago reprova o guarda dos segredos: montar o valor em pedaços.
- Teste novo: provar quebrando o código de propósito e desfazer a quebra.
- Reaproveitar os ajudantes de `tests/helpers/` (seed, limpeza, axe, celular lento, simulações) antes de criar outro.
- Teste instável reprova: achar a causa, não aumentar o tempo limite às cegas.
