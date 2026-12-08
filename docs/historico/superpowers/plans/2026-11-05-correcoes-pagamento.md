# Correções do pagamento (etapa 5) Implementation Plan

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os 6 achados da revisão externa da etapa 5 (Mercado Pago): cobrança em dobro após falha de rede, recuperação de transação errada, variação desligada vendável, estoque de linhas repetidas, histórico do pedido sem nome/preço e mensagens em inglês.

**Architecture:** Cada tentativa de pagamento ganha uma referência própria (UUID) gravada na transação e enviada ao MP como `external_reference` e chave de idempotência; o webhook acha a transação por essa referência e confere valor antes de gravar qualquer coisa. Antes de cobrar de novo o mesmo carrinho, o `initiatePayment` reconcilia a tentativa anterior pela busca de pagamentos do MP. O webhook tem rede de segurança: pagamento aprovado de carrinho já comprado vira pedido marcado para reembolso, sem baixar estoque.

**Tech Stack:** Payload 3 + plugin de e-commerce, SDK `mercadopago` (Payments API: `create`, `get`, `search`), Zod 4, Vitest (`test:int` com gateway falso; `test:net` no sandbox).

**Spec:** achados da revisão externa (05/11/2026), confirmados no código: (1) `initiatePayment.ts:146` chave aleatória por tentativa → repetir após tempo esgotado cobra 2× e cria 2 pedidos; (2) `settle.ts:73-104` recupera pela referência numérica (colide entre bancos dev/teste com as mesmas credenciais) e grava o `paymentId` antes de conferir o valor; (3) `amount.ts:98-114` aceita variação com `enableVariants` desligado; (4) `amount.ts:117` confere estoque por linha, sem somar linhas repetidas; (5) itens da transação e do pedido sem nome e preço da compra; (6) `initiatePayment.ts:80-82` mensagens padrão do zod em inglês.

## Global Constraints

- Todo texto para o cliente em pt-BR; dinheiro em centavos inteiros no banco.
- Pedido nasce só no webhook; valor sempre recalculado no servidor (CLAUDE.md, "Project rules").
- Nunca ler nem imprimir o `.env`/`.env.test`. Log sem dados do pagador.
- Teste antes do código; todo teste novo provado quebrando o código de propósito (quebra desfeita).
- Sem dependência nova. Sem migração manual: colunas novas são opcionais (o Payload ajusta o banco de dev/teste sozinho).
- Após mudar coleções: `pnpm generate:types`.
- Documentação da API do MP (Context7 `/websites/mercadopago_br_developers_pt`): mesma `X-Idempotency-Key` com corpo diferente → 409 `idempotency_key_already_used`; por isso a chave **não** é reaproveitada entre tentativas (o token do cartão muda a cada tentativa). Busca: `GET /v1/payments/search?external_reference=…` (SDK: `payment.search({ options: { external_reference } })`).
- Comandos do "Pronto" no CLAUDE.md. Commits em inglês com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Duplo clique / duas abas: duas chamadas simultâneas para o mesmo carrinho → no máximo um pagamento no MP. Task 2: tentativa anterior sem resposta e com menos de 2 min recusa a nova. Rodada final (`final-fix-findings.md`, B–D): a transação nova nasce com a linha do carrinho travada até o commit e as tentativas são relidas sob a trava (a 2ª chamada vê a 1ª → 409); carrinho já comprado ou transação `succeeded` nesse meio-tempo → 409 "Este carrinho já foi comprado."; cartão `pending` com `paymentId` há mais de 2 min é lido no MP e aplicado como o webhook antes de decidir (falha na leitura → 503).
2. Busca do MP fora do ar durante a reconciliação → não cria pagamento novo (Task 2: 503 em pt-BR).
3. Pix pago duas vezes (dois QR do mesmo carrinho) → segundo pedido nasce marcado "pagamento em dobro — reembolsar", sem baixar estoque (Task 2).
4. Transação fechada como `failed` pela reconciliação e aprovação chegando depois → vira pedido mesmo assim (Task 2: `approve` aceita `failed`).
5. Webhook de pagamento com referência antiga (número, formato da etapa 5) → ignorado sem gravar nada (Task 1).

---

### Task 1: Referência própria por tentativa e recuperação segura (achado 2)

**Files:**
- Modify: `src/payments/mercadopago/adapter.ts` (campo `reference` no grupo `mercadopago`)
- Modify: `src/payments/mercadopago/initiatePayment.ts:98-149`
- Modify: `src/payments/mercadopago/settle.ts:25-105`
- Test: `tests/int/mercadopago-initiate.int.spec.ts`, `tests/int/mercadopago-webhook.int.spec.ts`; conferir `tests/net/mercadopago.net.spec.ts`

**Interfaces:**
- Produces: campo `mercadopago.reference` (text, `index: true`, `readOnly`, label "Referência no Mercado Pago") na transação; `initiatePayment` grava `reference = crypto.randomUUID()` na criação da transação e usa o mesmo valor como `external_reference` e como chave de idempotência. `settlePayment` acha a transação por `mercadopago.paymentId` ou, sem ele, por `mercadopago.reference === payment.external_reference` (com `paymentId` inexistente) e compara `payment.external_reference` com `transaction.mercadopago.reference`.

- [ ] **Step 1: Testes que falham**
  - initiate: `external_reference` enviado ao MP é igual a `transaction.mercadopago.reference`, é um UUID, e a chave de idempotência é a mesma string.
  - webhook: transação `pending` sem `paymentId` + pagamento aprovado com `external_reference` = referência dela → pedido criado e `paymentId` gravado.
  - webhook: pagamento com `external_reference` = `String(transaction.id)` (formato antigo) → `ignored`, transação intacta.
  - webhook: referência certa mas valor diferente → `ignored` e **nenhum** `paymentId` gravado na transação.
- [ ] **Step 2:** `pnpm exec vitest run --config vitest.config.mts tests/int/mercadopago-initiate.int.spec.ts tests/int/mercadopago-webhook.int.spec.ts` → falham pelo motivo esperado.
- [ ] **Step 3:** Implementar. Em `recoverByReference`, conferir valor e moeda (mesma regra de `approve`) antes do `update`; divergência → log de erro sem dados do pagador e `undefined`. Atualizar comentários (sufixo aleatório e "id da transação como referência" deixam de valer). `pnpm generate:types`.
- [ ] **Step 4:** Testes da Step 2 + `pnpm test:int` passam; `pnpm test:net` passa (sandbox usa a referência nova).
- [ ] **Step 5:** Commit `fix(payments): per-attempt Mercado Pago reference, check amount before recovering`.

### Task 2: Sem cobrança em dobro (achado 1)

**Files:**
- Modify: `src/payments/mercadopago/client.ts` (gateway ganha busca)
- Modify: `src/payments/mercadopago/initiatePayment.ts`
- Modify: `src/payments/mercadopago/settle.ts` (`approve`)
- Modify: `src/plugins/index.ts` (label do `stockIssue`: "Problema no pedido")
- Test: `tests/int/mercadopago-initiate.int.spec.ts`, `tests/int/mercadopago-webhook.int.spec.ts`, `tests/int/mercadopago-client.int.spec.ts`; os gateways falsos dos testes ganham `searchPayments`

**Interfaces:**
- Consumes: `mercadopago.reference` (Task 1).
- Produces: `MercadoPagoGateway.searchPayments(externalReference: string): Promise<PaymentResponse[]>` (SDK `payment.search({ options: { external_reference } })`, devolve `results ?? []`). Constante `PREVIOUS_ATTEMPT_GRACE_MS = 120_000` em `initiatePayment.ts`.

Regra, antes de criar a transação nova (depois de `cartCharge`), olhando as transações do mesmo `cart` com status `pending` ou `processing`:
- `processing` → 409 "Seu pagamento está sendo confirmado. Não pague de novo: avisaremos por e-mail."
- `pending` com `paymentId` e `paymentMethodId !== 'pix'` (cartão em análise) → mesmo 409.
- `pending` com `paymentId` de Pix → segue (comportamento atual: novo QR).
- `pending` sem `paymentId` criada há menos de `PREVIOUS_ATTEMPT_GRACE_MS` → 409 "Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo."
- `pending` sem `paymentId` mais velha → `searchPayments(reference)`: algum resultado com status fora de `rejected`/`cancelled` → mesmo 409 do "sendo confirmado"; nenhum (ou só recusados) → fecha a antiga como `failed` (troca atômica `pending` → `failed`) e segue; busca falhou → 503 "Não conseguimos confirmar seu pagamento anterior. Tente de novo em instantes." sem criar nada.

Rede de segurança no `approve` (`settle.ts`): aceita transação `pending` **ou** `failed` sem pedido (aprovação tardia vira pedido). Se o carrinho já tem `purchasedAt`, o pedido nasce sem baixar estoque e com `stockIssue: 'pagamento em dobro — reembolsar'` (constante ao lado de `STOCK_ISSUE`).

- [ ] **Step 1: Testes que falham** (um por regra acima, nomes descritivos), incluindo: (a) 1ª tentativa sem resposta do MP e 2ª tentativa após 2 min com o MP mostrando pagamento aprovado na busca → 409 e `createPayment` chamado uma vez só no total; (b) busca vazia → antiga `failed`, nova criada; (c) busca lança erro → 503 e nenhuma transação nova; (d) tentativa anterior com menos de 2 min → 409; (e) dois webhooks aprovados de transações diferentes do mesmo carrinho → 2 pedidos, o 2º com "pagamento em dobro — reembolsar" e estoque baixado uma vez só; (f) transação `failed` + webhook aprovado → pedido criado. Para "criada há X min", ajustar `createdAt` pela Local API (sem relógio falso global).
- [ ] **Step 2:** Rodar os arquivos de teste → falham pelo motivo esperado.
- [ ] **Step 3:** Implementar. Mensagem do catch final (falha sem resposta, antes de `paymentCreated`) passa a "Não foi possível confirmar o pagamento. Aguarde um instante e tente de novo." (repetir agora é seguro pela regra acima).
- [ ] **Step 4:** `pnpm test:int` e `pnpm test:net` passam.
- [ ] **Step 5:** Commit `fix(payments): reconcile previous attempt before charging the same cart again`.

### Task 3: Variação desligada e estoque somado (achados 3 e 4)

**Files:**
- Modify: `src/payments/mercadopago/amount.ts:82-127`
- Test: `tests/int/payment-amount.int.spec.ts`

- [ ] **Step 1: Testes que falham:** variação publicada de produto com `enableVariants: false` → `PaymentError` 409 "Um item do carrinho não está mais disponível."; duas linhas do mesmo produto (3 + 3) com estoque 5 → 409 "Estoque insuficiente para um item do carrinho."; idem para a mesma variação; duas linhas (2 + 3) com estoque 5 → passa e cobra 5 unidades.
- [ ] **Step 2:** Rodar → falham.
- [ ] **Step 3:** Implementar: recusar `variantID` quando `!product.enableVariants`; conferir o estoque pela soma das quantidades por unidade de estoque (`variants:<id>` ou `products:<id>`), mantendo as linhas cobradas como estão.
- [ ] **Step 4:** `pnpm test:int` passa.
- [ ] **Step 5:** Commit `fix(payments): reject variant of product without variants, sum stock across repeated lines`.

### Task 4: Mensagens de validação em pt-BR (achado 6)

**Files:**
- Modify: `src/payments/mercadopago/initiatePayment.ts:15-31,80-82`
- Test: `tests/int/mercadopago-initiate.int.spec.ts`

- [ ] **Step 1: Teste que falha:** `test.each` com entradas ruins — sem `payment`; `payment: {}`; cartão com `token: ''`; `paymentMethodID: ''`; `installments: '3'`; `installments: 1.5`; `issuerID: 'abc'`; sem `payer`; `payer.cpf` inválido — cada uma responde `{ error: true, status: 400 }` com mensagem que não casa `/\b(expected|received|invalid|too small|too big|required|input)\b/i` e está em pt-BR. Mensagens: cartão → "Não foi possível ler os dados do cartão. Confira e tente de novo."; parcelas → "Número de parcelas indisponível para este valor." (a mesma de `chargeFor`); pagador sem CPF → mensagem do `cpfSchema`; qualquer outra → "Dados de pagamento inválidos."
- [ ] **Step 2:** Rodar → falha (hoje vem a mensagem padrão do zod em inglês).
- [ ] **Step 3:** Mensagem explícita em cada campo do `inputSchema` (sem mudar o locale global do zod).
- [ ] **Step 4:** `pnpm test:int` passa.
- [ ] **Step 5:** Commit `fix(payments): Portuguese messages for every payment validation error`.

### Task 5: Nome e preço da compra no pedido (achado 5)

**Files:**
- Create: `src/fields/itemSnapshot.ts`
- Modify: `src/plugins/index.ts` (overrides de `transactions` e `orders`)
- Modify: `src/payments/mercadopago/initiatePayment.ts:105`, `src/payments/mercadopago/settle.ts` (itens do pedido)
- Modify: `src/payload-types.ts` (gerado)
- Test: `tests/int/mercadopago-webhook.int.spec.ts`, `tests/int/admin-pt-br.int.spec.ts` (se os rótulos novos entrarem na checagem)

**Interfaces:**
- Produces: `withItemSnapshot(fields: Field[]): Field[]` — devolve os campos com dois subcampos a mais no array `items` (dentro da 1ª aba): `title` (text, label "Nome na compra", `readOnly`) e `unitPrice` (number, label "Preço unitário na compra (centavos)", `readOnly`, inteiro). Erro claro se não achar o array `items` (o plugin mudou).

- [ ] **Step 1: Testes que falham:** transação criada pelo `initiatePayment` guarda `title` e `unitPrice` (centavos) de cada item; depois do webhook aprovado, renomear o produto e mudar o preço não muda `title`/`unitPrice` dos itens do pedido; `withItemSnapshot` sem array `items` lança erro.
- [ ] **Step 2:** Rodar → falham.
- [ ] **Step 3:** Implementar e `pnpm generate:types`.
- [ ] **Step 4:** `pnpm test:int` e `pnpm test:net` passam.
- [ ] **Step 5:** Commit `feat(payments): keep item name and unit price on transaction and order`.

### Task 6: Documentação e provas finais

**Files:**
- Modify: `docs/roadmap.md` (etapa 5: linha "Correções de 05/11/2026" com os 6 achados; etapa 14: a transação `pending` sem `paymentId` agora também é fechada pela reconciliação do carrinho — manter o item da etapa 14 só para carrinho abandonado; etapa 15: "pagamento em dobro — reembolsar" entra no estorno)
- Modify: `docs/stack.md` se algo da API do MP usada mudou (busca de pagamentos)

- [ ] **Step 1:** Atualizar os docs.
- [ ] **Step 2:** "Pronto": `pnpm lint` (0 erros), `pnpm exec tsc --noEmit`, `pnpm test:int`, `pnpm test:net`, `pnpm test:e2e`, `pnpm test:perf`, `pnpm contrast`, `pnpm exec knip`, `pnpm build`, `pnpm check:launch` sem sobra nova.
- [ ] **Step 3:** Commit `docs: stage 5 payment fixes`.
