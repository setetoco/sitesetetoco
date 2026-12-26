# Camadas do código

> Objetivo: dizer onde cada tipo de código mora hoje e onde deve morar. · Ler antes de: criar arquivo novo, mover código ou reorganizar uma pasta de `src/`. · Fonte de verdade de: a regra de camadas e a lista do que está fora dela.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## As camadas

De cima para baixo. Uma camada só usa as de baixo dela, menos Regras e Dados, que se usam entre si. É regra combinada: nenhum teste nem lint a cobra.

| Camada | Pasta | Pode usar | Não pode |
| --- | --- | --- | --- |
| 1. Rotas e páginas | `src/app/(app)/`, `src/app/(payload)/` | Componentes, regras, dados | Ter regra de negócio própria: só ler o pedido, chamar a regra e responder |
| 2. Componentes | `src/components/`, `src/blocks/` (o `Component.tsx` e o `Server.tsx` de cada bloco; o `config.ts` do bloco é da camada 4), `src/heros/`, `src/providers/` | Regras e dados (componente de servidor); só regras puras e contratos de tipo (componente de navegador, `'use client'`) | Componente de navegador importar módulo de servidor (banco, segredo, serviço de fora) |
| 3. Regras | `src/lib/`, `src/payments/` | Dados, serviços de fora | Importar componente, nem só o tipo |
| 4. Dados | `src/collections/`, `src/globals/`, `src/fields/`, `src/access/`, `src/plugins/`, o `config.ts` de cada bloco em `src/blocks/` | Regras de `src/lib/` e `src/payments/` (hooks e endpoints) | Importar componente; o painel cita componente só pelo caminho em texto (`'@/components/admin/…'`) |

Dentro de `src/lib/`, cada assunto tem a sua pasta (`auth/`, `cart/`, `catalog/`, `checkout/`, `forms/`, `http/`, `order/`, `preview/`, `product/`, `rateLimit/`, `search/`, `shipping/`, `startup/`, `stock/`). Um arquivo de contrato (`contract.ts`) guarda só tipos e esquemas que o navegador e o servidor compartilham, sem código de servidor. `src/utilities/` guarda só ajudante sem assunto e sem banco (`cn`, `toKebabCase`, datas, metadados da página, hooks de tela sem assunto; a pasta sai com a P-2405); o que lê o banco ou o cache mora em `src/lib/`.

Fora das 4 camadas: `src/proxy.ts`, `src/instrumentation.ts` e `src/instrumentation-client.ts` são entradas do Next: as duas primeiras só chamam regras de `src/lib/`, e a terceira só configura o Zod; `src/payload.config.ts` e os arquivos soltos de `src/app/` (`robots.ts` e as páginas de erro) também ficam fora; `src/endpoints/seed/` é o conteúdo de exemplo do dev.

## Como a fronteira navegador × servidor é vigiada

O projeto não usa o pacote `server-only`. A fronteira é vigiada por testes que seguem a cadeia de imports:

| Teste | O que trava |
| --- | --- |
| `tests/int/mercadopago-secrets.int.spec.ts` | Nenhum componente de navegador alcança um módulo de `src/payments/mercadopago/`. A fila (`src/payments/jobs/`), o e-mail e o Cloudinary ficam fora do teste (P-1739) |
| `tests/int/shipping-secrets.int.spec.ts` | Nenhum componente de navegador alcança os clientes do Melhor Envio e do ViaCEP; nenhum log recebe o token |
| `tests/int/checkout-secrets.int.spec.ts` | O segredo do Turnstile fica fora do navegador e dos logs; os dados pessoais do checkout e do pedido, fora dos logs |
| `tests/int/client-imports.int.spec.ts` | As regras que rodam no navegador (`src/lib/product/selection.ts`, `src/lib/cart/lines.ts`) não alcançam o `payload` de servidor por import de valor, só por `import type` |

Módulo novo com segredo ou banco precisa entrar no teste da área dele.

## Onde o código está fora da regra

Achados conferidos no código, ainda sem data para arrumar.

| Achado | Onde | O que fazer |
| --- | --- | --- |
| Regra de pagamento em vários lugares | `src/payments/`, `src/lib/checkout/`, `src/lib/payment.ts`, as rotas de `src/app/(app)/checkout/`, `src/plugins/index.ts` | Nada a mover hoje: mexeu num, conferir os outros. A lista inteira está em [pedido e pagamento](fluxos/pedido-e-pagamento.md#arquivos-do-pagamento) e na regra `.claude/rules/pagamento.md` |
| Arquivo grande demais | `src/payments/mercadopago/settle.ts` (mais de 1.300 linhas) e `src/payments/mercadopago/initiate/previousAttempts.ts` (mais de 1.200) | Dividir por assunto, como o `initiatePayment.ts` (P-1111), sem mudar comportamento |
| Rota com regra própria | As rotas `/checkout/pix-aberto` (o que reabre, cancela ou acompanha), `/checkout/tentativa`, `/checkout/anterior` e `/carrinho/estoque` (monta o estoque), em `src/app/(app)/` | Mover para `src/lib/` ou abrir a exceção na regra (P-1424) |
| Sobras do template ainda ligadas | O bloco `src/blocks/Content/`, `src/heros/`, as camisetas e o boné do seed em `src/endpoints/seed/` | Ver a tabela de sobras em [lançamento](../02-planejamento/lancamento.md) |
| Regra que importa tipo de componente | `IconName` de `src/components/ui/icon.tsx` em `src/lib/imageUsages.ts`, `src/lib/categoryIcons.ts`, `src/lib/showcase.ts`, `src/lib/catalog/load.ts`, `src/lib/catalog/getCategories.ts`, `src/lib/catalog/types.ts`, `src/lib/product/types.ts`, `src/lib/cart/lines.ts`, `src/lib/order/read.ts`, `src/lib/search/suggestions.ts` e `src/globals/Footer.ts` | Pôr a lista de nomes em `src/lib/` e o componente conferir o mapa contra ela (hoje o tipo nasce das chaves do mapa de ícones) |
| Regra que importa tipo de rota | `PreviewSearchParams` de `src/app/(app)/next/preview/route.ts` em `src/lib/preview/previewPath.ts` | Pôr o tipo em `src/lib/preview/` e a rota importar dele |
