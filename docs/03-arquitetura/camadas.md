# Camadas do código

> Objetivo: dizer onde cada tipo de código mora hoje e onde deve morar. · Ler antes de: criar arquivo novo, mover código ou reorganizar uma pasta de `src/`. · Fonte de verdade de: a regra de camadas e a lista do que está fora dela.
> Conferido contra o código em: 2026-12-07, commit d7e1eb7.

## As camadas

De cima para baixo. Uma camada só usa as de baixo dela.

| Camada | Pasta | Pode usar | Não pode |
| --- | --- | --- | --- |
| 1. Rotas e páginas | `src/app/(app)/`, `src/app/(payload)/` | Componentes, regras, dados | Ter regra de negócio própria: só ler o pedido, chamar a regra e responder |
| 2. Componentes | `src/components/` | Regras e dados (componente de servidor); só regras puras e contratos de tipo (componente de navegador, `'use client'`) | Componente de navegador importar módulo de servidor (banco, segredo, serviço de fora) |
| 3. Regras | `src/lib/`, `src/payments/` | Dados, serviços de fora | Importar componente, nem só o tipo |
| 4. Dados | `src/collections/`, `src/globals/`, `src/fields/`, `src/access/`, `src/plugins/` | Regras de `src/lib/` e `src/payments/` (hooks e endpoints) | Importar componente; o painel cita componente só pelo caminho em texto (`'@/components/admin/…'`) |

Dentro de `src/lib/`, cada assunto tem a sua pasta (`cart/`, `catalog/`, `checkout/`, `product/`, `search/`, `shipping/`). Um arquivo de contrato (`contract.ts`) guarda só tipos e esquemas que o navegador e o servidor compartilham, sem código de servidor.

## Como a fronteira navegador × servidor é vigiada

O projeto não usa o pacote `server-only`. A fronteira é vigiada por testes que seguem a cadeia de imports:

| Teste | O que trava |
| --- | --- |
| `tests/int/mercadopago-secrets.int.spec.ts` | Nenhum componente de navegador alcança um módulo de pagamento do servidor |
| `tests/int/shipping-secrets.int.spec.ts` | Nenhum componente de navegador alcança os clientes do Melhor Envio e do ViaCEP; nenhum log recebe o token |
| `tests/int/checkout-secrets.int.spec.ts` | O segredo do Turnstile e os dados do checkout ficam fora do navegador e dos logs |

Módulo novo com segredo ou banco precisa entrar no teste da área dele.

## Onde o código está fora da regra

Achados conferidos no código. Cada um vira tarefa da reorganização do código (depois da documentação, [D-0022](../10-decisoes/README.md)).

| Achado | Onde | O que fazer |
| --- | --- | --- |
| Duas pastas de utilitários | `src/lib/` e `src/utilities/` (ex.: `getCategories` e `getCachedGlobal` em `src/utilities/` usam cache e banco, como `src/lib/catalog/`) | Juntar em `src/lib/`; deixar em `utilities` só função pura sem assunto (`cn`, `toKebabCase`) |
| Ação de servidor dentro de componentes | `src/components/forms/FindOrderForm/sendOrderAccessEmail.ts` | Mover para `src/lib/` (ou para a rota), refazer na etapa 13 |
| Regra de pagamento em vários lugares | `src/payments/mercadopago/`, `src/lib/checkout/`, `src/lib/payment.ts`, as rotas de `src/app/(app)/checkout/`, `src/plugins/index.ts` | Etapa 11.1 (organização do checkout) |
| Arquivo grande demais | `src/payments/mercadopago/initiatePayment.ts` (939 linhas) e `src/payments/mercadopago/settle.ts` (685) | Etapa 11.1 |
| Ajudantes de acesso repetidos | `adminOnly`, `isAdmin` e `adminOnlyFieldAccess` em `src/access/` fazem a mesma conferência | Ficar com um por tipo (coleção e campo) |
| Ajudante de rota dentro de `lib` | `src/lib/catalog/route.ts` (o que `/shop` e `/categoria` compartilham) | Nome confunde com `route.ts` do Next; renomear |
| Sobras do template ainda ligadas | Os blocos do template em `src/blocks/` (todos menos `src/blocks/home/`, que é a home da loja, e `src/blocks/Form/`, do contato), `src/heros/`, as camisetas do seed em `src/endpoints/seed/`, as rotas GraphQL em `src/app/(payload)/api/`, os comentários em inglês do template em `src/payload.config.ts` (os componentes `BeforeLogin` e `BeforeDashboard` já são da loja) | Ver a tabela de sobras em [lançamento](../02-planejamento/lancamento.md) |
| Comentário com nome antigo | `INITIATE_DEADLINE_MS` citado em `src/payments/mercadopago/client.ts` e `src/lib/turnstile.ts`; o nome hoje é `PAYMENT_DEADLINE_MS` em `src/lib/checkout/deadline.ts` | Corrigir o comentário |
| Comentário que diz "só o webhook" | `mercadoPagoAdapter` em `src/payments/mercadopago/adapter.ts` e o campo `stockIssue` em `src/plugins/index.ts` | O pedido nasce em `settlePayment`, chamado de cinco lugares (ver [pedido e pagamento](fluxos/pedido-e-pagamento.md)); corrigir o comentário |
| Regra que importa tipo de componente | `StoreImageData` de `src/components/store/StoreImage.tsx` em 5 arquivos de `src/lib/`; `IconName` de `src/components/ui/icon.tsx` em `src/lib/imageUsages.ts`, `src/lib/categoryIcons.ts` e `src/globals/Footer.ts` | Mover os tipos para `src/lib/` (o componente importa de lá) |
| Linha comentada do template | `sharp` comentado em `src/payload.config.ts`. O pacote fica: é usado pelo `pnpm brand` e por testes de foto ([dependências](../09-engenharia/dependencias.md)); o Payload não precisa dele, porque as fotos não são redimensionadas no servidor | Apagar a linha comentada |
