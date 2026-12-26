# 0001 — Marcar os módulos de servidor com `server-only`

> Status: proposta. · Data: 2026-12-08. · Decisão no registro: nenhuma ainda (espera o dono).

## Contexto

O segredo e o banco só podem rodar no servidor. Hoje a fronteira é vigiada por quatro testes que seguem a cadeia de imports (`tests/int/mercadopago-secrets.int.spec.ts`, `tests/int/shipping-secrets.int.spec.ts`, `tests/int/checkout-secrets.int.spec.ts` e `tests/int/client-imports.int.spec.ts`, sobre `tests/helpers/imports.ts`). Eles cobrem só o pagamento, o frete e o checkout: um módulo novo com segredo ou banco fica sem trava até alguém lembrar de pô-lo num teste ([camadas](../../03-arquitetura/camadas.md)).

O Next tem a trava pronta (segue no 16.5.3): `import 'server-only'` no topo de um módulo faz o build falhar se um componente de navegador o importar. O Next trata esse import por conta própria; o pacote do npm serve para o editor, o TypeScript e as ferramentas de fora do Next (`node_modules/next/dist/docs/app/guides/data-security.md`, "Preventing client-side execution of server-only code").

Em 04/11/2026 o dono decidiu não usar o pacote no pagamento: ele lança erro fora do Next, e os e2e carregam o `payload.config` direto no Node (`tsx`), o que os quebraria. Esta proposta só vale com o apelido da opção 2 também nos testes do Playwright.

## Opções consideradas

1. **Só os testes de hoje.** Prós: nada muda. Contras: cobre só as áreas de hoje; módulo novo fica fora sem ninguém perceber.
2. **`server-only` nos módulos de servidor e os testes de hoje continuam.** Prós: a trava vem do build, vale para todo módulo marcado e aponta o import errado na hora. Contras: o pacote (0.0.1) lança erro quando importado fora da condição `react-server` (conferido no `index.js` do pacote): o Vitest (jsdom) e os scripts por `tsx` que importam esses módulos precisam de um apelido para um arquivo vazio.
3. **Regra de ESLint por pasta.** Prós: aviso no editor. Contras: só vê import direto, não a cadeia; já existe o teste que faz melhor.

## Decisão

Proposta: opção 2. Marcar com `import 'server-only'` os módulos que leem segredo ou banco (`src/payments/mercadopago/`, menos o `adapterClient.ts`, que é do navegador; `src/lib/shipping/` do servidor, `src/lib/turnstile.ts`, leitores de cache e banco de `src/lib/`), instalar `server-only` e apontá-lo para um arquivo vazio no `vitest.config.mts` e onde mais um script o carregar. Os quatro testes ficam: eles também travam log e credencial escrita no código, que o `server-only` não vê.

## Consequências

- Mais fácil: módulo novo de servidor ganha trava com uma linha.
- Mais difícil: cada ferramenta fora do Next (Vitest, `tsx`) precisa do apelido.
- Vigiar: o pacote novo segue as regras de [dependências](../../09-engenharia/dependencias.md).
- Quando: espera o OK do dono. Nada muda no código antes dele.
