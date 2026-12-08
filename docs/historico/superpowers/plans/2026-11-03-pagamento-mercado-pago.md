# Pagamento com Mercado Pago (etapa 5) Implementation Plan

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar o Stripe por um adaptador do Mercado Pago no plugin de e-commerce do Payload, com webhook assinado e idempotente que é o único caminho para pagar um pedido, testado de ponta a ponta no sandbox.

**Architecture:** Adaptador próprio (`src/payments/mercadopago/`) no `payments.paymentMethods` do plugin, sobre a **API de Payments** (`/v1/payments`, a que o Payment Brick e o Status Screen Brick da etapa 11 usam). `initiatePayment` recalcula o valor pelo banco, cria a transação `pending` e o pagamento no MP. O pedido nasce **só no webhook** (pagamento `approved`), numa liquidação atômica e idempotente igual à do plugin (trava a transação, cria o pedido, marca o carrinho, baixa estoque). O `confirmOrder` do navegador fica desligado.

**Tech Stack:** Payload 3.92.1 + `@payloadcms/plugin-ecommerce` 3.92.1 · SDK `mercadopago` 3.6.1 (09/09/2026; tem `WebhookSignatureValidator`) · Vitest (`test:int` e novo `test:net`) · cloudflared (já instalado em `~/.local/bin`).

**Spec:** pedido do dono (etapa 5) + `docs/roadmap.md` (etapa 5) + `docs/stack.md` + `CLAUDE.md` (seção Pronto).

## Decisões do dono (03/11/2026)

1. Métodos: Pix + cartão. Boleto fica para depois da 1ª venda (registrar no roadmap).
2. Desconto Pix 5% e até 3x sem juros: **PROVISÓRIOS**; decisão final antes do lançamento (escopo 9), com as taxas do painel.
3. Validade do Pix: 1 hora (`PAYMENT.pixExpirationMinutes = 60`).
4. Pedido nasce só quando pago (webhook). A transação pendente aparece no admin; reabrir o Pix enquanto válido fica para a etapa 11 (registrar no roadmap).
5. Último item: a baixa de estoque no webhook é atômica. Se o estoque acabou entre o pagamento e o webhook, o pedido nasce marcado **"sem estoque — reembolsar"**, com alerta no admin; estorno automático é a etapa 15.
6. Plugin oficial do Mercado Pago para Claude Code (`mercadopago@claude-plugins-official` 4.3.2, commit `755d337`, escopo project): conferido e instalado. Referências: `/mp-integrate` (adaptado ao PaymentAdapter), `/mp-test-cards` e `/mp-test-setup` (aprovado e recusado), `/mp-webhooks` (simular), `/mp-review` junto com o `/code-review` antes do commit (pronto = aprovado sem bloqueios). **Tudo que pedir `/mp-connect` (login na conta do dono) para e espera o dono.**

## Global Constraints

- Valor sempre calculado no servidor, em centavos inteiros, a partir de produto/variante no banco. Desconto do Pix e parcelas só de `src/lib/payment.ts` (`pixPrice`, `installmentPlan`).
- Status do pedido e da transação muda só pelo webhook. O navegador nunca confirma pagamento.
- Access Token e segredo do webhook só no servidor (`server-only`), nunca `NEXT_PUBLIC_`, nunca em log, código ou git. Public Key pode ser `NEXT_PUBLIC_`.
- Variáveis: `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` (em `.env` e `.env.test`, credenciais **de teste**).
- Nenhuma ocorrência de "stripe" sobra no repositório (`pnpm check:launch`, categoria Stripe = 0).
- Sem tela de checkout (etapa 11). `/checkout` vira página provisória em PT-BR.
- Frete fica fora do valor até a etapa 10 (valor = itens).
- Texto para o cliente em PT-BR; mensagens de erro do servidor também.

## Review Focus

1. Mesmo webhook entregue 2× ou ao mesmo tempo → exatamente 1 pedido e 1 baixa de estoque (Task 5, teste "webhook duplicado").
2. Pagamento aprovado com valor diferente da transação (preço mudou ou adulteração) → nenhum pedido; transação fica `pending` e o erro vai para o log sem dados do pagador (Task 5).
3. Carrinho alterado depois do `initiatePayment` → o pedido usa o retrato dos itens guardado na transação, não o carrinho (Task 5).
4. Variável do MP ausente → `initiatePayment` responde erro claro em PT-BR, o app sobe normalmente e nenhum valor de segredo aparece (Task 3).
5. Estoque zerou entre o início e a aprovação → o pedido é criado (o cliente pagou) com `stockIssue: 'sem estoque — reembolsar'`, o estoque **não** fica negativo e o admin mostra o alerta (estorno é etapa 15) (Task 5).

---

### Task 1: `test:net` separado do `test:int`

**Files:**
- Create: `vitest.net.config.mts` (mesma base do `vitest.config.mts`; `include: ['tests/net/**/*.net.spec.{ts,tsx}']`, `testTimeout: 60_000`)
- Move: `tests/int/media-cloudinary.int.spec.ts` → `tests/net/media-cloudinary.net.spec.ts`; `tests/int/store-image-cloudinary.int.spec.tsx` → `tests/net/`; `tests/int/product-data.int.spec.ts` → `tests/net/` (o seed sobe imagens ao Cloudinary)
- Modify: `package.json` (`"test:net": "cross-env NODE_OPTIONS=--no-deprecation vitest run --config ./vitest.net.config.mts"`), `CLAUDE.md` (Commands e Pronto 1 com `test:net`)

- [ ] Step 1: mover os 3 arquivos e criar a config; `pnpm test:int` → passa sem nenhum arquivo que chame Cloudinary (conferir com `grep -l cloudinary tests/int` vazio, salvo mocks).
- [ ] Step 2: `pnpm test:net` → os 3 passam.

### Task 2: Valor da compra pelo banco

**Files:**
- Create: `src/payments/mercadopago/amount.ts`
- Test: `tests/int/payment-amount.int.spec.ts` (banco de teste)

**Interfaces:**
- Produces: `type ChargeItem = { product: number; variant?: number; quantity: number; unitCents: number }`;
  `cartCharge(req: PayloadRequest, cart: Cart): Promise<{ items: ChargeItem[]; totalCents: number }>` — lê preço (`priceInBRL`) e estoque de produto **e** variante no banco; lança `PaymentError` (PT-BR) se item sumiu, sem preço, sem estoque suficiente, ou carrinho já comprado (`purchasedAt`).
  `chargeFor(method: 'pix' | 'card', totalCents: number, installments?: number): { amountCents: number; installments: number }` — Pix = `pixPrice(total)`, 1 parcela; cartão = total, `installments` entre 1 e `installmentPlan(total)?.count ?? 1`, senão `PaymentError`.
  `class PaymentError extends Error { status: number }`

- [ ] Step 1: testes que falham: preço vem do banco mesmo com `cart.subtotal` adulterado; variante usa o preço da variante; quantidade > estoque da **variante** reprova; carrinho com `purchasedAt` reprova; `chargeFor('pix', 10000)` → 9500; `chargeFor('card', 10000, 3)` → 10000/3x; `chargeFor('card', 10000, 4)` reprova; `chargeFor('card', 900, 2)` reprova (parcela < R$ 5).
- [ ] Step 2: implementar; testes passam.

### Task 3: Cliente do Mercado Pago só no servidor

**Files:**
- Create: `src/payments/mercadopago/client.ts` (`import 'server-only'`)
- Modify: `package.json` (`mercadopago` 3.6.1 exato), `.env.example`, `docs/stack.md`
- Test: `tests/int/mercadopago-client.int.spec.ts`, guarda em `tests/int/mercadopago-secrets.int.spec.ts`

**Interfaces:**
- Produces: `type MercadoPagoGateway = { createPayment(body: PaymentCreateRequest, idempotencyKey: string): Promise<PaymentResponse>; getPayment(id: string): Promise<PaymentResponse> }`;
  `mercadoPagoGateway(): MercadoPagoGateway` — lê `MERCADOPAGO_ACCESS_TOKEN` na chamada (não no boot); ausente → `PaymentError(500, 'Pagamento indisponível no momento.')`.

- [ ] Step 1: testes que falham: sem token → `PaymentError` e a mensagem não contém o valor de nenhuma variável; guarda: nenhum arquivo `'use client'` importa `src/payments/mercadopago/client`; nenhum `NEXT_PUBLIC_` com TOKEN/SECRET no repo; nenhum `console.log`/`logger.*` em `src/payments/` recebe o objeto de config ou o token.
- [ ] Step 2: instalar `pnpm add -E mercadopago@3.6.1`; implementar; testes passam.
- Desvio (04/11/2026, decisão do dono): **sem** `import 'server-only'`. O pacote lança erro fora do Next e os e2e carregam o `payload.config` direto no Node (`tsx`), o que quebraria o `test:e2e`. No lugar, `tests/int/mercadopago-secrets.int.spec.ts` segue a cadeia de imports estáticos de cada arquivo `'use client'` e reprova se chegar em qualquer módulo de `src/payments/mercadopago/` que não seja o `adapterClient.ts`.

### Task 4: Adaptador: iniciar pagamento

**Files:**
- Create: `src/payments/mercadopago/adapter.ts`, `src/payments/mercadopago/adapterClient.ts`, `src/payments/mercadopago/initiatePayment.ts`
- Test: `tests/int/mercadopago-initiate.int.spec.ts` (gateway falso injetado)

**Interfaces:**
- Consumes: `cartCharge`, `chargeFor`, `PaymentError` (Task 2); `MercadoPagoGateway` (Task 3).
- Produces: `mercadoPagoAdapter(opts?: { gateway?: () => MercadoPagoGateway }): PaymentAdapter` com `name: 'mercadopago'`, grupo `mercadopago` na transação (`paymentId`, `paymentMethodId`, `statusDetail` → colunas `mercadopago_payment_id`, `mercadopago_payment_method_id`, `mercadopago_status_detail`; retrato dos itens em `items` da própria transação), `initiatePayment`, `confirmOrder` que lança `PaymentError(409, 'O pedido é confirmado pelo Mercado Pago.')`, `endpoints: [webhook]` (Task 5).
  `mercadoPagoAdapterClient(): PaymentAdapterClient` com `initiatePayment: true, confirmOrder: false`.
  Corpo esperado em `req.data.payment`: `{ method: 'pix' } | { method: 'card'; token: string; paymentMethodID: string; issuerID?: string; installments: number }` + `payer: { email, cpf }`. Se o dono aprovar boleto: `{ method: 'boleto' }` (`payment_method_id: 'bolbradesco'`, validade `PAYMENT.boletoExpirationDays`, valor cheio) entra nesta task e no `chargeFor`.
  Retorno: `{ message, transactionID, paymentID, status, pix?: { qrCode, qrCodeBase64, ticketUrl, expiresAt } }`.

- [ ] Step 1: testes que falham: transação nasce `pending` **antes** do pagamento e o `external_reference` e a chave de idempotência são o id dela (`tx-<id>`); Pix envia `transaction_amount` com desconto e `date_of_expiration` = agora + `PAYMENT.pixExpirationMinutes`; cartão envia o total sem desconto e as parcelas pedidas; erro do MP → transação `failed` e resposta em PT-BR sem detalhe interno; `confirmOrder` responde 409.
- [ ] Step 2: implementar (`PAYMENT.pixExpirationMinutes` entra em `src/lib/payment.ts`, valor da decisão do dono); ligar em `src/plugins/index.ts` e `src/providers/index.tsx` no lugar do Stripe; testes passam.
- Desvio (04/11/2026, `/code-review`): a chave de idempotência é `tx-<id da transação>-<uuid>`, não só `tx-<id>`. Dev e o branch de teste do Neon usam as mesmas credenciais de teste do MP e geram os mesmos ids seriais; sem o sufixo, a chave colidiria entre ambientes. O `external_reference` continua sendo só o id da transação.

### Task 5: Webhook assinado e liquidação idempotente

**Files:**
- Create: `src/payments/mercadopago/webhook.ts`, `src/payments/mercadopago/settle.ts`
- Test: `tests/int/mercadopago-webhook.int.spec.ts` (banco de teste, gateway falso, assinatura gerada no teste com o segredo do `.env.test`)

**Interfaces:**
- Consumes: `MercadoPagoGateway.getPayment`.
- Produces: endpoint `POST /api/payments/mercadopago/webhooks`.
  `settlePayment(req, payment: PaymentResponse): Promise<'order-created' | 'already-settled' | 'failed' | 'cancelled' | 'ignored'>`.
  Baixa de estoque atômica por item, sem Drizzle direto (`docs/stack.md`, Não usar): `payload.db.updateOne({ collection, where: { id: { equals }, inventory: { greater_than_equal: q } }, data: { inventory: { $inc: -q } }, req })`, como o plugin faz, dentro da mesma transação; `null` = sem estoque. Se alguma linha não baixar, nenhuma baixa daquele pedido fica (rollback) e o pedido nasce com `stockIssue`. O teste de concorrência prova a atomicidade no Postgres; se falhar, parar e avisar o dono antes de qualquer alternativa.
  Pedidos ganham o campo `stockIssue` (texto, só leitura no admin, na lateral) e uma coluna/filtro na lista; o painel mostra o alerta no topo do pedido (componente de admin `StockIssueBanner`, `pnpm generate:importmap`).
  Transações: lista do admin com `status` e `mercadopago.paymentId` visíveis (a pendente aparece).
  Mapa: `approved` → pedido `processing` + transação `succeeded`; `rejected` → `failed`; `cancelled` (Pix vencido) → `expired`; `pending`/`in_process` → nada; `refunded`/`charged_back` → nada (etapa 15).

- [ ] Step 1: testes que falham: assinatura inválida, sem `x-signature` ou `ts` fora de 300 s → 401 e nada muda; `type` diferente de `payment` → 200 e nada muda; aprovado → 1 pedido com os itens do **retrato da transação**, carrinho com `purchasedAt`, estoque baixado; **mesmo webhook 2× em paralelo → 1 pedido, 1 baixa**; recusado → transação `failed`, sem pedido; valor do MP ≠ transação → sem pedido, 200, log sem e-mail/CPF; pagamento desconhecido → 200; estoque zerado antes da aprovação → pedido criado com `stockIssue`, estoque **intacto** (nunca negativo); 2 webhooks de pagamentos diferentes disputando o último item ao mesmo tempo → 1 pedido normal e 1 com `stockIssue`, estoque 0.
- [ ] Step 2: implementar (validação pelo `WebhookSignatureValidator` do SDK com `toleranceSeconds: 300`; o status sempre vem do `getPayment`, nunca do corpo da notificação; trava atômica `pending → processing` como o `finalizeTransactionOrder` do plugin, dentro de `initTransaction`/`commitTransaction`); testes passam.
- Desvio (04/11/2026): a janela de 300 s é conferida em `webhook.ts` (`fresh`), não pelo `toleranceSeconds` do SDK: a documentação do MP mostra o `ts` em milissegundos e o SDK supõe segundos; o código aceita os dois (testes "ts em milissegundos" e "ts em segundos"). O HMAC continua sendo do `WebhookSignatureValidator`.
- Revisão (04/11/2026): o `initiatePayment` só marca a transação `failed` em erro 4xx do MP; sem resposta (rede, tempo esgotado, 5xx) ela fica `pending` e o webhook a acha pela `external_reference` (`recoverByReference` em `settle.ts`). A baixa de estoque é sempre na ordem (coleção, id), contra deadlock entre webhooks.

### Task 6: Stripe sai

**Files:**
- Delete: `src/components/checkout/*`, `src/components/forms/CheckoutForm/`, `src/app/(app)/checkout/confirm-order/`
- Modify: `src/app/(app)/checkout/page.tsx` (provisória: "A finalização da compra ainda está em construção." + link para o carrinho), `src/components/BeforeDashboard/index.tsx`, `src/endpoints/seed/index.ts` (transações de exemplo com `mercadopago`), `package.json` (sai `stripe`, `@stripe/*`, script `stripe-webhooks`), `knip.json`, `.env.example`, `README.md` (trechos do Stripe), `tests/e2e/frontend.e2e.spec.ts` (saem os e2e de checkout), `scripts/launch/leftovers.ts` (lista)
- [ ] Step 1: `pnpm check:launch` → categoria Stripe = 0 (hoje 62).
- [ ] Step 2: lint, tsc, knip, `test:int`, `test:e2e` passam; screenshots 1440 e 320 de `/checkout` em `~/Downloads` (sandbox desligado nesse passo).

### Task 7: Ponta a ponta no sandbox (`test:net`)

**Files:**
- Create: `tests/net/mercadopago.net.spec.ts`

- [ ] Step 0: cartões de teste por `/mp-test-cards` (offline). Usuários de teste por `/mp-test-setup` só se o dono fizer `/mp-connect`; senão, credenciais de teste da própria conta (Payments API aceita).
- [ ] Step 1: testes (MP real com credenciais de teste do `.env.test`; produto e carrinho criados no banco de teste e apagados no fim):
  - cartão `APRO` (token pela API de card tokens com a Public Key) → pagamento real `approved` → notificação assinada entregue ao endpoint local → o endpoint busca o pagamento **real** no MP → pedido `processing`.
  - cartão `OTHE` → `rejected` → transação `failed`, sem pedido.
  - Pix → pagamento real `pending` com QR e `date_of_expiration` = validade decidida. A confirmar na execução: se o sandbox da API de Payments aprova Pix sozinho; se não aprovar, a aprovação de Pix fica no teste manual da Task 8.
- [ ] Step 2: `pnpm test:net` passa 2× seguidas.
- Achado (04/11/2026): com credencial de teste, a API de Payments recusa pagador com e-mail `@testuser.com` (403, código 4390 "Payer email forbidden"); o teste usa `@gmail.com`. O Mastercard de teste do Brasil na documentação oficial é 5480 8328 0103 3311 (o 5031 4332 1540 6351 das referências do plugin do Claude Code responde 400 `bin_not_found`). A API de Payments do sandbox devolveu 500 `internal_error` por alguns minutos depois de uma rajada de chamadas (Pix e Visa), e voltou sozinha: se o `test:net` falhar com 500 sem causa, esperar e repetir antes de investigar. Aplicação "Loja 7 Toco site" (Checkout Bricks, loja própria) criada pelo MCP do plugin; a "7 Toco" ficou intacta.
- Desvio (04/11/2026): o token do cartão no teste é gerado com o Access Token de teste (não com a Public Key, como o plano dizia). A API de card tokens aceita os dois; no servidor do teste o Access Token já está disponível e a Public Key não é necessária. O Brick da etapa 11 usa a Public Key no navegador, como manda a documentação.

### Task 8: Túnel e entrega real do webhook (com o dono)

Referência: `/mp-webhooks` (padrão de validação, offline). Simular pelo painel/MCP exige `/mp-connect`: avisar o dono e esperar.

- [ ] Step 1: `cloudflared tunnel --url http://localhost:3000` → URL `https://<algo>.trycloudflare.com`.
- [ ] Step 2: dono cadastra em Suas integrações → Webhooks → **URL modo teste** `https://<algo>.trycloudflare.com/api/payments/mercadopago/webhooks`, evento **Pagamentos**, e copia a chave secreta para `MERCADOPAGO_WEBHOOK_SECRET` no `.env`.
- [ ] Step 3: pagamento de teste com cartão `APRO` → log do servidor mostra o webhook com 200 e o pedido criado; "Simular notificação" do painel → 200.
- [ ] Step 4: registrar no `docs/stack.md` como subir o túnel e que a URL muda a cada túnel rápido (atualizar no painel).
- Feito (04/11/2026): túnel rápido sem conta no Cloudflare; webhook de teste cadastrado pelo `save_webhook` do MCP (evento Pagamentos) na aplicação "Loja 7 Toco site"; chave secreta copiada pelo dono do painel para o `.env`. Prova: chamada sem assinatura pelo túnel → 401; pagamento real com cartão APRO pelo adaptador no banco de dev → o MP entregou a notificação pelo túnel (200 em 0,9 s), transação `succeeded`, pedido criado, estoque 50 → 49. O ajuste automático do schema do banco de dev apagou `focal_x`/`focal_y` da tabela `media` (ponto focal desligado na etapa 3), aceito pelo dono.

### Task 9: Docs e fechamento

- [ ] `docs/stack.md` (pendência 1 resolvida, `mercadopago`, sai Stripe, plugin do MP para Claude Code), `docs/roadmap.md` (✅ etapa 5, contagem do `check:launch`, boleto depois da 1ª venda, reabrir Pix na etapa 11, estorno do "sem estoque" na 15), `CLAUDE.md` (regra de pagamento sem "Stripe"), `docs/design.md` (Pix: validade).
- [ ] Pronto do `CLAUDE.md` inteiro, revisor independente, `/code-review` + `/mp-review` (sem bloqueios), commit `feat: pagamento com Mercado Pago`, push.
- `/mp-review` (04/11/2026): sem bloqueio; 9/9 segurança. Do checklist oficial, o que cabia no adaptador entrou na hora: `statement_descriptor` (`brand.statementDescriptor`, "LOJA 7 TOCO") e `additional_info.items` (id, título, quantidade, preço, `category_id: 'others'`). O resto é tela (etapa 11: SDK frontend, secure fields, nome/endereço/telefone do pagador, logo), deploy (23: SSL/TLS) ou estorno (15). `quality_evaluation` oficial não verificada: o avaliador do MP respondeu 404 para o pagamento de teste 1354722817; repetir quando as credenciais de produção estiverem ativas (etapa 24).
