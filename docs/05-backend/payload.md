# Payload: como está montado

> Objetivo: mostrar a configuração do Payload, os plugins e o que a loja mudou neles. · Ler antes de: mexer em `src/payload.config.ts`, em `src/plugins/`, ou atualizar o Payload. · Fonte de verdade de: o mapa da configuração; o detalhe é o código citado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

Versão: Payload 3.97.0 com Next.js 16.5.3 (`package.json`). Todos os pacotes `@payloadcms/*` andam juntos na mesma versão.

## A configuração

`src/payload.config.ts`:

| Item | Valor |
| --- | --- |
| Coleções da loja | `users`, `pages`, `categories`, `orixas`, `purposes`, `materials`, `media`, `paymentEvents` (histórico do pagamento), `stockMovements` (histórico do estoque, só de acréscimo) |
| Globais | `header`, `footer`, `catalog`, `shipping` |
| Banco | Postgres (`@payloadcms/db-postgres`), extensão `pg_trgm`, índice da busca em `afterSchemaInit`, tabela `rate_limits` do limite por IP em `beforeSchemaInit` (`src/lib/rateLimit/table.ts`), até 10 conexões com prazo de 10 s para conseguir uma |
| Editor | Lexical, com tabela e links internos só para páginas |
| Idioma do painel | Só português (`pt`), com a tradução do e-commerce (`ecommercePt`) |
| Datas no painel | `dd/MM/yyyy HH:mm`, fuso de São Paulo (`TIME_ZONE` em `src/lib/locale.ts`) |
| Fila (Jobs) | `paymentJobs` em `src/payments/jobs/index.ts`: fila `pagamentos` ([abaixo](#a-fila)) |
| E-mail | `emailAdapter` em `src/lib/email.ts`: Resend em produção (sem a chave ou o remetente, a loja não sobe); nos testes, e fora de produção sem a chave, nunca envia ([Resend](../06-integracoes/resend.md)) |
| `sharp` | Não é passado ao Payload: as fotos ficam no Cloudinary, sem redimensionar aqui. O pacote serve ao `pnpm brand` e a testes ([dependências](../09-engenharia/dependencias.md)) |
| GraphQL | Desligada (`graphQL.disable`); a loja usa só a REST ([rotas e API](rotas-e-api.md)) |
| Componentes do painel | `beforeLogin`, `beforeDashboard` e a tela do "esqueci a senha" (`views.forgot`) ([painel](painel-admin.md)) |
| `serverURL` | O endereço público (`getServerSideURL`): link do "esqueci a senha" e lista `csrf` |
| Depois do `buildConfig` | `adminOnlyDocumentLocks` (`src/access/adminOnlyDocumentLocks.ts`): as travas de edição do painel só para o admin; `adminOnlyJobStats` (`src/access/adminOnlyJobStats.ts`): a agenda da fila só para o admin; `closedJobs` (`src/access/closedJobs.ts`): as tarefas da fila fechadas a todos pela API; `adminOnlyPreferences` (`src/access/adminOnlyPreferences.ts`): as preferências do painel só para o admin, na coleção e em todas as rotas dela; `capRestReads` (`src/lib/http/readCaps.ts`), em todas as coleções e globais: os tetos da leitura pela API ([rotas e API](rotas-e-api.md)); por último, `cleanRestErrors` (`src/lib/http/cleanRestErrors.ts`), em toda rota: o erro que sobe vai limpo ao log ([segurança](../03-arquitetura/seguranca.md#segredos)) |
| Tipos gerados | `src/payload-types.ts` (`pnpm generate:types`) |

### A fila

- As 5 tarefas, os prazos e quem roda: [fila e avisos](../03-arquitetura/fluxos/fila-e-avisos.md).
- Uma tarefa por chave de cada vez (`enableConcurrencyControl`).
- O `schedule` das periódicas cria o global `payload-jobs-stats`, só do admin.
- `autoRun` a cada minuto, nunca nos testes nem no servidor do e2e e do perf ([ambiente](../08-operacao/ambiente.md)); quem roda fora de um servidor de pé: P-1156.
- Quem roda pela rota, enfileira e cancela: [controle de acesso](../03-arquitetura/controle-de-acesso.md).

## Plugins, em ordem

A ordem importa: os três últimos precisam do que o e-commerce cria. Lista em `plugins` de `src/plugins/index.ts`.

| # | Plugin | Para quê | Mudanças da loja |
| --- | --- | --- | --- |
| 1 | Cloudinary (`@jhb.software/payload-cloudinary-plugin`) | Fotos da coleção `media` no Cloudinary | Pasta por ambiente; arquivo servido direto do CDN. Ver [Cloudinary](../06-integracoes/cloudinary.md) |
| 2 | SEO | Título e URL do Google em produtos e páginas | `generateTitle` (nome + marca), `generateURL` |
| 3 | Formulários | Formulário de contato | Sem campo de pagamento, país e estado; textos em pt-BR; só o admin lê os envios; no envio, o limite `contact` por IP e depois o anti-robô (`requireHumanSubmission`); nenhum e-mail a endereço digitado pelo visitante (`src/lib/forms/contactGuard.ts`) |
| 4 | E-commerce | Produtos, variações, carrinho, pagamento, pedidos | Muitas: tabela abaixo |
| 5 | `guardInitiate` (da loja) | Conta logada com o e-mail confirmado (senão 401 `login`, gastando só o contador de fora do `paymentPix`, P-2078), o limite geral `api` da conta logada e teto de 16 KB no corpo do `initiate`, nessa ordem; o limite por IP de cada meio conta depois, no `initiatePayment` | `src/payments/mercadopago/initiateGuard.ts` |
| 6 | Busca (`productSearchPlugin`) | Índice dos produtos publicados | `src/plugins/search.ts`; ver [busca](../03-arquitetura/fluxos/busca.md) |
| 7 | `adminDatesPlugin` (da loja) | Datas de criação e mudança no padrão brasileiro em toda coleção à vista no painel (as ocultas e os globais, não). Em toda coleção, também nas ocultas, fecha as duas datas para pedidos de fora (`docs/03-arquitetura/controle-de-acesso.md`) | `src/plugins/adminDates.ts`, `src/components/admin/AdminDates.tsx` |

## O que a loja mudou no e-commerce

Tudo em `ecommercePlugin` (`src/plugins/index.ts`), salvo indicação.

| Coleção | Mudança |
| --- | --- |
| `products` | Coleção própria (`src/collections/Products/index.ts`): campos da loja, listas, peso e medidas, revalidação da vitrine (também depois da venda e do ajuste), versões só para o admin (`readVersions`), estoque real em todo salvar (`keepRealStock`), `GET`/`POST /:id/estoque` (`stockEndpoints`) e o campo do estoque do painel (`withStockField`). A validação de preço e estoque do plugin é desligada (`validation: () => {}`): a de verdade é `cartCharge` |
| `variants` | Preço, SKU, peso e medidas validados ao publicar; o mesmo estoque real, os mesmos endpoints e o mesmo campo dos produtos; opções coerentes com os tipos do produto; revalidação da vitrine; versões só para o admin (`readVersions`) |
| `variantTypes`, `variantOptions` | Revalidação do catálogo; valor da opção único por tipo; fora do admin, leitura só do que não está na lixeira (`adminOrOutsideTrash`, P-1719) |
| `carts` | Endpoints envelopados, limites, hooks e campos só do servidor ([abaixo](#o-carrinho-carts)). No painel, só para olhar: o admin não cria, não muda nem apaga o de ninguém; a conta dele segue comprando na loja, no próprio carrinho (`cartWriteAccess` em `src/collections/Carts/cartWriteAccess.ts`, D-0100) |
| `transactions` | Retrato dos itens, entrega, frete, contato, `checkoutFingerprint`, `checkoutClick`; `paymentIssue` com alerta (`ATTEMPT_ISSUES` em `src/lib/orderIssue.ts`) e o histórico (`history`); `billingAddress` escondido; hooks do histórico (`recordTransactionChange`, `refuseDeleteWithHistory`). Ninguém cria, muda nem apaga pela API ou pelo painel: o `access` de criar, mudar e apagar é sempre negado (D-0100; [o que o dono muda à mão](../03-arquitetura/fluxos/pedido-e-pagamento.md#o-que-o-dono-muda-à-mão)) |
| `orders` | `code` (o código curto, sorteado quando o pedido nasce), `stockIssue`, `paymentIssue` e a desistência (`withdrawalRequestedAt`, `withdrawalReason`) com alerta, só o servidor grava (`keepServerMarks` relê as marcas ao salvar); retrato dos itens com `variantTitle`, entrega, frete, contato; `shippingAddress` e `customerEmail` escondidos; o título do registro é o código; coluna da cliente (`customer`). O dono muda só o andamento e o endereço de entrega (`withOwnerEdits` em `src/lib/order/ownerEdits.ts`, `checkDeliveryEdit` em `src/lib/order/checkDeliveryEdit.ts`); ninguém cria nem apaga (D-0100) |
| `addresses` | Até 200 caracteres por campo e, pela API, até 20 endereços por conta (`withAddressLimits` em `src/collections/Addresses.ts`, P-1731) |
| Pagamento | Só o adaptador do Mercado Pago (`mercadoPagoAdapter`); ver [Mercado Pago](../06-integracoes/mercado-pago.md) |
| Moeda | Só BRL (`currenciesConfig` em `src/lib/locale.ts`) |

### O carrinho (`carts`)

O fluxo está em [carrinho](../03-arquitetura/fluxos/carrinho.md).

- **Endpoints:** envelopados (`lockCartEdits`); o `/:id/merge` do plugin tirado (`withoutPluginMerge`; a junção do login é a rota `/conta/carrinho`); sem cópia (`disableDuplicate`) nem exclusão de vários de uma vez (`disableBulkDelete`, P-1728).
- **Porta da `/api`:** limite por IP e teto de 16 KB do corpo (`cart`, `src/lib/http/apiGuard.ts`, P-1134).
- **Hooks:**
  - `cartSecretFromHeader`;
  - `accountCartOnCreate`: a cliente logada que cria sem dono fica com o carrinho da conta (P-2050);
  - `lockCartUpdate` e `guardCartItems`, na escrita pela API: trava, comprado não muda, itens só pelas rotas travadas;
  - `normalizeCartItems`: linhas juntadas e, vindas de fora, no máximo 50, antes de consultar produto;
  - `guardCartStock`;
  - `cartSubtotal`: troca o `beforeChange` do plugin, lê o preço com o `req`;
  - `refuseDeleteWithTransactions`.
- **Campos:** `purchasedAt` só pelo servidor, nem o admin (D-0100); `customer` só ao criar, pela conta logada pondo a si mesma, e depois ninguém troca (`src/fields/cartServerFields.ts`).

### Preço e opções da variação

O plugin não valida preço (aceita vazio, 0 ou decimal) nem a coerência das opções da variação (aceita duas do mesmo tipo). A loja valida nos campos: `withPriceValidation` (`src/fields/price.ts`) em produtos e variações, `withVariantOptionsValidation` (`src/fields/variantOptions.ts`) nas variações. Publicado exige preço ativo, inteiro e maior que zero (rascunho pode ficar sem). Produto com variações também precisa: é o preço base do "a partir de" quando nenhuma variação está à venda; com alguma à venda, vale a menor (`lowestPriceCents`).

### Patch no plugin

`patches/@payloadcms__plugin-ecommerce@3.97.0.patch` muda o provider do navegador do plugin (segredo do convidado no cabeçalho e `refreshCart` corrigido). O que ele faz, as provas e o que refazer ao trocar de versão: [dependências](../09-engenharia/dependencias.md), "Patch".

## Ao atualizar o Payload

1. Ler as notas de versão de todos os `@payloadcms/*` e do `payload`.
2. Refazer o patch do e-commerce para a versão nova (P-9002).
3. Conferir as pendências P-9001, P-9002 e P-1710 em [pendências](../02-planejamento/pendencias.md).
4. `pnpm generate:types` e `pnpm generate:importmap`; depois o nível 2 do [Pronto](../07-qualidade/pronto.md).

As conferências na subida param o app se o plugin mudar o que a loja envelopa: os endpoints (`guardInitiate`, `lockCartEdits`, `withoutPluginMerge`), os campos e hooks (`withCartServerFields`, `withCartSubtotal`, `hidePluginField`, `withItemSnapshot`), a coleção das travas de edição (`adminOnlyDocumentLocks`), a das preferências do painel (`adminOnlyPreferences`), o global da agenda da fila (`adminOnlyJobStats`), a coleção das tarefas (`closedJobs`) e as travas da D-0100 (`cartWriteAccess` e `withOwnerEdits`).
