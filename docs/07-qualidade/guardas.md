# Guardas

> Objetivo: as travas automáticas que reprovam código fora das regras. · Ler antes de: mudar uma regra, um token, uma pasta vigiada ou um segredo. · Fonte de verdade de: o que cada trava cobra e onde ela mora.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

Guarda é um teste ou comando que não prova comportamento: prova que o código segue uma regra. Quando uma regra muda, o guarda muda no mesmo commit.

## Pastas vigiadas

Os guardas de token leem a lista `GUARDED` (escrita em `tests/helpers/guardedFiles.mjs`, exportada também por `tests/helpers/guarded.ts`): o código base da loja (`src/lib`, `src/components/store`, `ui`, `Cart`, `Checkout`, `Shipping`, as páginas da loja e outras). Ficam de fora as telas da conta e de Meus pedidos (já refeitas), o Turnstile, os componentes do painel e as sobras do template: P-1304.

A regra de ícone e foto do ESLint (`BASE_FILES` em `eslint.config.mjs`) usa a mesma lista `GUARDED`, menos os arquivos CSS: uma fonte só.

## Design

| Regra | Guarda | Reprova |
| --- | --- | --- |
| Cor só por token | `tests/int/no-hardcoded-color.int.spec.ts` | Cor literal (hex, `rgb`, nome de cor, paleta do Tailwind) fora de `src/app/(app)/tokens.css`; cor de token com transparência (`bg-x/50`); valor de token repetido à mão num e2e (usar `tests/helpers/tokens.ts`) |
| Raio, sombra e tipografia só por token | `tests/int/no-loose-scale.int.spec.ts` | Valor literal fora de `tokens.css`. Exceção: `token-ok: <motivo>` na própria linha |
| Camadas (z-index) só por token | `tests/int/z-index-tokens.int.spec.ts` | Número solto de `z-index` em componente |
| Breakpoints só os do Tailwind | `tests/int/breakpoints.int.spec.ts` | `min-width`/`width` em px, `rem` ou `em` fora da escala, na classe, no CSS ou em container query; `innerWidth` comparado com número no código |
| Tokens enxutos, papéis de cor, espaços e larguras | `tests/int/design-tokens.int.spec.ts` | Token a mais ou com valor fora da regra |
| Token novo conhecido pelo `cn` | `tests/int/cn.int.spec.ts` | Token de `tokens.css` fora da lista `TOKEN_SCALES`: o `cn` não saberia qual classe vence |
| Movimento reduzido | `tests/int/motion-tokens.int.spec.ts` | Token de duração ou atraso que não zera em `prefers-reduced-motion` |
| Forma do ícone | `tests/int/icon.int.spec.tsx` | Ícone fora dos tamanhos 16, 20, 24 e 32 px ou do traço de 1,5 px; ilustração que não fica oculta do leitor de tela. O "só pelo `Icon`" é do ESLint (abaixo) |
| Ponte shadcn → tokens | `tests/int/shadcn-bridge.int.spec.ts` | Par de cor da ponte sem contraste |
| Fontes recortadas | `tests/int/fonts-subset.int.spec.ts` | Recorte que perde caractere do pt-BR, eixo ou `tnum`, ou que volta a ter grego e cirílico; a Inter recortada acima do teto de tamanho |
| Contraste WCAG | `pnpm contrast` (`scripts/contrast/`) | Par de uso de `scripts/contrast/pairs.ts` abaixo do limite, ou componente que enfraquece o anel de foco. Rodar depois de mudar qualquer cor |

As regras que estes guardas cobram estão em [design system](../04-frontend/design-system.md) e [layout](../04-frontend/layout.md).

## Imports proibidos (ESLint)

`no-restricted-imports` em `eslint.config.mjs`:

| Import | Use | Vale em |
| --- | --- | --- |
| `sonner` | `toast` de `src/components/ui/sonner.tsx` | Todo arquivo, menos o próprio `sonner.tsx` |
| `revalidateTag` de `next/cache` | `revalidateStoreTag` de `src/lib/cacheTags.ts` | Todo arquivo, menos `cacheTags.ts` e os testes |
| `lucide-react` | `Icon` de `src/components/ui/icon.tsx` | Código base (`BASE_FILES`), menos as 3 exceções abaixo |
| `next/image`, `next-cloudinary` | `StoreImage` de `src/components/store/StoreImage.tsx` | Código base, menos as 3 exceções abaixo |

Exceções do ícone e da foto: `icon.tsx` e `StoreImage.tsx`, que embrulham as bibliotecas, e a vitrine da marca (`src/app/(app)/design-system/_sections/BrandSection.tsx`), que mostra os arquivos do logo e do favicon. Fora da lista, com a regra desligada só na linha e o motivo escrito: `src/lib/product/seo.ts`, que monta a URL da imagem de compartilhamento.

Outras regras do `eslint.config.mjs`: as do `eslint-config-next` (`core-web-vitals` e `typescript`), e como aviso, sem reprovar, `ban-ts-comment`, `no-empty-object-type`, `no-explicit-any` e `no-unused-vars` (nome começando por `_` fica de fora). O ESLint ignora `.claude/worktrees/`, `.next/`, `.next-e2e/`, `src/payload-types.ts`, `playwright-report/` e `test-results/`.

O [Pronto](pronto.md) pede 0 erros; os avisos não reprovam.

## Segredos e dados pessoais

| Regra | Guarda | Como prova |
| --- | --- | --- |
| Segredo do Mercado Pago só no servidor | `tests/int/mercadopago-secrets.int.spec.ts` | Nenhum componente de navegador alcança, mesmo por import indireto, o código do pagamento; nenhuma variável secreta com `NEXT_PUBLIC_`; nada em log; nenhuma credencial escrita no código |
| Token do Melhor Envio e cliente do ViaCEP só no servidor | `tests/int/shipping-secrets.int.spec.ts` | O mesmo grafo de imports; o token fora de log |
| Segredo do Turnstile e dados do comprador fora do navegador e do log | `tests/int/checkout-secrets.int.spec.ts` | Lê o fonte pelo TypeScript; CPF, e-mail, telefone e entrega fora de log; o link de acesso ao pedido (e-mail, token) e a referência da tentativa fora de log |
| Log de erro sem dado pessoal | `tests/int/checkout-secrets.int.spec.ts` (bloco do `safeErrorFields`), `tests/int/safe-error-fields.int.spec.ts` | Todo log do servidor (`src/payments`, `src/lib`, `src/app`, coleções, globais, campos, plugins, endpoints, utilidades; fora os módulos `'use client'`) só recebe o erro por `safeErrorFields`, que dá só o nome e o código, nunca os parâmetros da consulta, o e-mail ou o token, ou por `failedFields`, do mesmo arquivo, que dá só os nomes do que o erro recusou (campos, coluna, restrição, tabela); nas telas do pedido e na desistência, que têm a lista mais fechada, só `safeErrorFields` |

O grafo de imports é `tests/helpers/imports.ts`. A trava de log lê cada chamada `console.*` e `logger.*` inteira, mesmo em várias linhas: `logCalls` em `tests/helpers/logCalls.ts` (frete) e o parser do TypeScript no `checkout-secrets` (P-1703). A do Mercado Pago ainda lê linha a linha (P-2438). O projeto não usa o pacote `server-only` (recusado no pagamento em 04/11/2026; proposta nova em [ADR 0001](../10-decisoes/adr/0001-marcar-modulos-de-servidor.md)).

## Navegador e painel

| Regra | Guarda |
| --- | --- |
| Regras que rodam no navegador (`src/lib/product/selection.ts`, `src/lib/cart/lines.ts`) não alcançam o `payload` de servidor: só `import type` | `tests/int/client-imports.int.spec.ts` |
| `fetch` do navegador vai à API pelo mesmo endereço da página, nunca por `${process.env…}` | `tests/int/same-origin-api.int.spec.ts` |
| Nenhuma tela de `src/app/(app)` e de `src/components/Account` tem link para `/admin` (as outras pastas ainda não são lidas: P-2438) | `tests/int/no-admin-links.int.spec.ts` |
| Link de produto só por `productHref` e de categoria só por `categoryHref` (o de produto só acusa o endereço antigo, `/products/`: P-2438) | `tests/int/product-href.int.spec.ts`, `tests/int/category-href.int.spec.ts` |
| Rota do checkout ou da conta com `maxDuration` de 120 s ou mais; a `/api`, 300 s (P-1140) | `tests/int/max-duration.int.spec.ts` |
| GraphQL do Payload desligada (P-1712); cookie de login com `Secure` em produção; `serverURL` no endereço público e na lista `csrf` | `tests/int/api-surface.int.spec.ts` |
| Todo método da rota da `/api` passa pelo `withApiGuard` | `tests/int/api-guard.int.spec.ts` |
| Toda página que só abre com login diz de qual conta são os dados (`PageOwner`) | `tests/int/account-login-gate.int.spec.ts` |
| O `initiate` manda ao Turnstile o IP de `clientAddress` | `tests/int/turnstile.int.spec.ts` |
| Sem `loading.tsx` nas rotas do catálogo: o 404 e o 308 chegam como status HTTP | `tests/int/catalog-page.int.spec.tsx` |
| O seletor de variação não troca de modo na hidratação (sem `useEffect` nem `useSyncExternalStore`) | `tests/int/product-variant-picker.int.spec.tsx` |
| Sem inglês nos componentes do painel e nas páginas de erro | `tests/int/admin-welcome.int.spec.ts`, `tests/int/error-pages.int.spec.tsx` |

## Ambiente e ferramentas

| Regra | Guarda |
| --- | --- |
| Loja no ar não sobe com variável faltando, vazia ou de teste; `LOCAL_PRODUCTION_TEST` só na configuração do perf; `src/instrumentation.ts` não importa o Payload | `tests/int/startup-guard.int.spec.ts`, sobre `src/lib/startup/readyToServe.ts` ([variáveis](../08-operacao/ambiente.md)) |
| Logo, favicon e `themeColor` em dia com `src/lib/brand.ts` e os tokens: mudou um deles, reprova até rodar `pnpm brand` | `tests/int/brand-assets.int.spec.ts`, `scripts/contrast/brand-assets.test.ts` ([logo](../04-frontend/logo.md)) |
| Todo arquivo do e2e em exatamente um grupo da CI | `.github/ci/conferir-grupos-e2e.sh` (ver [testes](testes.md), "Grupos do e2e") |
| Testes nunca no banco de dev | `loadTestEnv` em `tests/helpers/testEnv.ts`, com a comparação dos bancos provada por `tests/int/test-env.int.spec.ts` (ver [testes](testes.md)) |
| Simulação do `next/cache` cobre os usos da loja | `tests/int/next-cache-mock.int.spec.ts` |
| Patch do plugin de e-commerce aplicado | `tests/int/plugin-refresh-cart.int.spec.tsx` falha se o patch deixar de valer (ex.: troca de versão do plugin): o `refreshCart()` do convidado volta a falhar ou o segredo volta à URL. O `tests/int/cart-state.int.spec.tsx` confere a chave `cart` em que o plugin instalado guarda o carrinho |
| Painel em pt-BR, menos os textos de plugin listados em `PLUGIN_TEXT` | `tests/int/admin-pt-br.int.spec.ts` |
| `/design-system` só no desenvolvimento | `tests/int/design-system-enabled.int.spec.ts` |
| Conteúdo de exemplo nunca em produção | `tests/int/example-content.int.spec.tsx` e o `test:perf` (`tests/perf/home.perf.spec.ts`) |
| Docs no índice, com cabeçalho; caminho, link, âncora e seção citada que existem; sem `arquivo:linha`; sem linha de mais de 1.500 caracteres | `tests/int/docs-index.int.spec.ts` (ver [guia de escrita](../09-engenharia/documentacao.md)) |
| Registros que não se contradizem: `P-` e `D-` citados, contas das pendências, bloqueios de lançamento, etapas, decisões (também o "Vale em", que leva a algo que vale hoje), `.env.example` | `tests/int/docs-registros.int.spec.ts` (idem) |
| Arquivos do Claude Code: `CLAUDE.md` e `AGENTS.md` curtos, `AGENTS.md` com todo agente e toda skill e nada inventado, manuais de chefe com a forma inteira e só o que existe, regras com `paths:`, caminhos que existem, revisor só leitura, todo agente no Opus, skill de terceiro com o `LEIA.md` (origem e licença), plugins ligados iguais aos citados no `AGENTS.md`, `settings.json` com bloqueio, confirmação antes do push, sem assinatura, e com o security-guidance da loja oficial | `tests/int/claude-files.int.spec.ts` (ver [Claude Code](../09-engenharia/claude-code.md)) |

## Comandos

| Comando | Reprova | Quando |
| --- | --- | --- |
| `pnpm exec tsc --noEmit` | Erro de tipo (`strict` ligado no `tsconfig.json`) | Nível 3 do [Pronto](pronto.md) sempre; nos níveis 1 e 2, só se mudou TypeScript, `tsconfig.json` ou `package.json` |
| `pnpm lint` | Erro de ESLint | Níveis 1, 2 e 3 (nos 1 e 2, só nos arquivos mudados) |
| `pnpm exec knip` | Arquivo, export ou dependência sem uso. Ignora `tests/e2e/screenshot.css` (carregado por caminho) e `.claude/workflows/` (`knip.json`), e o que o `.gitignore` tira | Níveis 1 e 2 quando mudou código e os dois arquivos de ambiente existem; nível 3 sempre. Carrega os configs, e o `payload.config` para sem as variáveis de ambiente |
| `pnpm format:check` | Arquivo fora do formato do Prettier (`.prettierrc.json`; o `.prettierignore` tira o que é de terceiros em `.claude/` (4 skills, o agente e o workflow do spec-compliance, os guias de formulário), os docs e o código gerado; o `.gitignore` tira o resto, como `.claude/worktrees/`) | Níveis 1 e 2 (só nos arquivos mudados) e 3 |
| `pnpm contrast` | Contraste (acima) | Depois de mudar cor, e no nível 3 |
| `pnpm check:launch` | Sobra do template do Payload em `src`, `tests`, `public`, configs e no ambiente: marca, links, dados de fora do Brasil e frases em inglês (`scripts/launch/`) | Antes do lançamento. Fica fora do `test:int` de propósito: hoje ainda reprova |

O que o `check:launch` não vê (menus e páginas gravados no banco) está no [lançamento](../02-planejamento/lancamento.md).
