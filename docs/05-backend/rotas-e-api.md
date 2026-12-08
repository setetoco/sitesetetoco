# Rotas e API

> Objetivo: listar tudo que o servidor responde fora das páginas: as rotas próprias e os endpoints do Payload que a loja usa. · Ler antes de: criar, mudar ou chamar uma rota ou endpoint. · Fonte de verdade de: a lista de rotas; o contrato de cada uma é o código e o comentário do `route.ts`.
> Conferido contra o código em: 2026-12-07, commit 73e07d0.

## Regras de toda rota própria

1. Fica em `src/app/(app)/<caminho>/route.ts`, fora de `/api` (lá quem responde é o Payload).
2. Só lê o pedido, chama a regra em `src/lib/` ou `src/payments/` e responde. Nada de regra de negócio no `route.ts`.
3. Valida a entrada com Zod ou com um teto de tamanho; entrada inválida → 400 sem detalhe.
4. Erro do banco ou de serviço de fora → 503 (ou 500), com o log só por `safeErrorFields`, nunca dado do cliente. Exceções hoje, que logam o erro inteiro: `/busca/sugestoes`, `/carrinho/estoque` e `/carrinho/frete`, e as páginas `/categoria/[slug]` e `/shop` (P-1714). Só as rotas de `/checkout` usam `safeErrorFields`.
5. Diz o `Cache-Control` em toda resposta (ver [cache](../03-arquitetura/cache.md)).
6. Nenhuma tem limite de pedidos por IP ainda (P-1701, bloqueia o lançamento).

## Rotas próprias da loja

| Método e caminho | Entrada | Resposta | Acesso | Onde |
| --- | --- | --- | --- | --- |
| `GET /busca/sugestoes?q=` | `q` até 64 caracteres | 200 `{ total, items }` (até 5 produtos); `q` fora do formato vira busca vazia; 500 | Público | `src/app/(app)/busca/sugestoes/route.ts` |
| `GET /carrinho/estoque?produtos=&variacoes=` | Ids inteiros, até 50 no total | 200 `{ produtos, variacoes }` (id → estoque; fora de venda = 0); 400; 500 | Público | `src/app/(app)/carrinho/estoque/route.ts` |
| `POST /carrinho/frete` | `{ cep, itens: [{ produto, variacao?, quantidade }] }` | 200 opções; 400 `cep` ou `itens`; 404 `naoEncontrado`; 503 `indisponivel` | Público | `src/app/(app)/carrinho/frete/route.ts` |
| `GET /checkout/estado?ref=` | Referência da tentativa (UUID) | 200 `CheckoutStatus`; 400; 404; 503 | Quem tem a referência | `src/app/(app)/checkout/estado/route.ts` |
| `POST /checkout/pix-aberto` | `{ cartID, secret?, email, contact, delivery, shipping }`, sem CPF | 200 `{ reference, pix, days }` ou `{ reference: null }`; 400; 404 | Dono do carrinho ou convidado com o segredo | `src/app/(app)/checkout/pix-aberto/route.ts` |
| `POST /checkout/tentativa` | `{ cartID, secret?, click }` | 200 `{ estado: 'encontrada' \| 'comprado' \| 'processando' \| 'nenhuma' }`; 400; 404 | Dono do carrinho ou convidado com o segredo | `src/app/(app)/checkout/tentativa/route.ts` |
| `GET /next/preview` | `path` (só deste site) e `previewSecret` | Liga o modo rascunho e redireciona; 403; 404 sem caminho | Admin logado + `PREVIEW_SECRET` | `src/app/(app)/next/preview/route.ts` |
| `GET /next/exit-preview` | — | Desliga o modo rascunho | — | `src/app/(app)/next/exit-preview/route.ts` |
| `POST /next/seed` | — | Recria os dados de exemplo | Admin logado; 403 em produção | `src/app/(app)/next/seed/route.ts` |

Os tipos de resposta do checkout ficam em `src/lib/checkout/contract.ts` (`CheckoutStatus`, `CheckoutAttempt`); os do frete em `src/lib/shipping/contract.ts`.

### Estado da compra

`CheckoutStatus.estado`:

| Estado | Quer dizer |
| --- | --- |
| `aguardando` | Pagamento ainda sem resposta final (ou aprovado com o pedido ainda nascendo); no Pix, traz o QR |
| `pago` | Pedido criado; traz `pedido` e o `resumo` |
| `em_analise` | Cartão em análise no Mercado Pago |
| `recusado` | Recusado; `forma` e `statusDetail` escolhem a mensagem |
| `expirado` | Pix vencido |
| `cancelado` | Cancelado |
| `sem_cobranca` | Fechada sem resposta do Mercado Pago depois da espera; não é recusa |

## Endpoints do Payload que a loja usa

Base `/api`, servidos por `src/app/(payload)/api/[...slug]/route.ts`.

| Endpoint | Quem chama | Observação |
| --- | --- | --- |
| `POST /api/carts`, `GET /api/carts/:id` | Provider do plugin | Segredo do convidado no cabeçalho `X-Cart-Secret` |
| `POST /api/carts/:id/add-item`, `update-item`, `remove-item`, `clear` | Provider do plugin | Envelopados por `lockCartEdits` |
| `POST /api/carts/:id/merge` | Provider, no login | Envelopado por `refuseMergeWithPayment` |
| `POST /api/payments/mercadopago/initiate` | Tela de pagamento (`src/components/Checkout/api.ts`) | Ver [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md) |
| `POST /api/payments/mercadopago/confirm-order` | Ninguém | Nunca cria pedido: o adaptador lança `PaymentError` 409, mas o endpoint do plugin troca por 500 "Error confirming order." (antes disso, 400 ou 404 nas conferências do plugin) |
| `POST /api/payments/mercadopago/webhooks` | Mercado Pago | Assinado; ver [Mercado Pago](../06-integracoes/mercado-pago.md) |
| `/api/users/*` (login, logout, `me`, criar conta, esqueci a senha) | Telas de conta | Padrão do Payload; telas do template, refeitas na etapa 13 |
| `/api/addresses`, `/api/orders` | Telas de conta | Do plugin; regra de acesso em [controle de acesso](../03-arquitetura/controle-de-acesso.md) |

A API GraphQL está desligada (`graphQL.disable` em `src/payload.config.ts`) e as rotas dela saíram: a loja usa só a REST (P-1712).

Toda escrita na `/api` (POST, PATCH, PUT, DELETE) passa antes pelo `withApiGuard` (`src/lib/http/apiGuard.ts`): limite geral por IP (300 por minuto) e teto de corpo (1 MB em JSON, 10 MB em upload). Login, cadastro, "esqueci a senha", contato, carrinho e pagamento têm limite próprio, e as rotas da loja fora da `/api` (busca, estoque, frete, checkout) também (`src/lib/rateLimit/`). Passou do limite: 429 com a frase aprovada e `Retry-After`.
