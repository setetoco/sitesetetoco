# Migração do pagamento para a API de Orders — levantamento e plano

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a loja cria, lê, cancela e busca pagamentos pela API de Orders do Mercado Pago (`/v1/orders`), no lugar da API de Payments (`/v1/payments`), sem mudar a regra da loja (pedido só nasce no servidor, do pagamento lido no Mercado Pago).

**Architecture:** tradução na borda. Só `src/payments/mercadopago/client.ts` fala com o Mercado Pago; ele passa a usar a API de Orders pelo cliente `Order` do SDK (com uma releitura por `fetch` direto só para ler o motivo de uma recusa) e traduz a order para o mesmo formato que o resto da loja já lê (`MercadoPagoGateway` continua com os 4 métodos). `initiatePayment.ts`, `settle.ts`, `status.ts` e os testes que trocam o gateway mudam pouco. O webhook passa a ouvir o evento `order`.

**Tech Stack:** SDK `mercadopago` 3.6.1 (já instalado; tem `Order` com `create`, `get`, `cancel`, `refund`, `search`), Payload 3.92.1, Vitest, Playwright. Nenhuma dependência nova.

**Spec:** este arquivo é o desenho: o levantamento (seções 1 a 5), as decisões aprovadas pelo dono (seção 6) e as medições da Tarefa 1 (seção 7). O desenho de origem do checkout é `docs/superpowers/specs/2026-11-16-checkout-design.md`.

**Estado (05/12/2026, noite):** Tarefas 1 a 7 feitas e com commit, sem push; o `test:net` do Mercado Pago roda com frete falso, sem depender do sandbox do Melhor Envio. O "Pronto" inteiro roda no fechamento da etapa 11.

## Global Constraints

- Pagamento só pelo `PaymentAdapter` (`src/payments/mercadopago/`); pedido só no servidor, por `settlePayment` (webhook, `/checkout/estado`, novo `initiate`). O navegador nunca confirma pagamento. Valores sempre recalculados no servidor.
- Segredos só no arquivo de ambiente local; nunca em log, teste ou commit. Log sem dado do pagador nem do cartão (`safeErrorFields`).
- Teste antes do código; todo teste novo é provado quebrando o código de propósito.
- Mudança de pagamento: 2 revisores (`code-reviewer` + `mp-integration-expert` em Opus) + `/code-review` + `/mp-review` + `/security-review` antes do commit final de cada tarefa.
- Texto para o cliente: os já aprovados em `src/lib/checkout/cardMessages.ts`; nenhuma frase nova sem o dono.
- Não voltar às chaves `TEST-` sem ordem do dono. Não usar `mercadopago:mp-integrate`.
- O MCP do Mercado Pago está na conta vendedor de teste, a mesma das chaves do projeto (dono, 05/12/2026): pode ser usado para a documentação e para consultar essa conta. O que mexe na conta (`save_webhook`, `create_application`) continua só com pedido do dono.
- Parcelamento: até 3x sem juros, a loja paga (dono, 05/12/2026). Valores e taxas ficam para depois.
- e2e sempre sozinho (sem revisor, tsc ou lint junto).

## Review Focus

1. **Cartão recusado volta como HTTP 402, com a order criada dentro do erro.** Hoje todo 4xx significa "nada foi criado lá" (`mercadoPagoRejected`). Medido: o SDK 3.6.1 lança `MPPaymentError` e descarta o corpo (sem o id da order nem o motivo). Esperado: 402 vira recusa com `status_detail`, a tentativa fecha como recusada e o cliente vê o texto da recusa. Testes nas Tarefas 2 e 3.
2. **Tentativa sem resposta do Mercado Pago.** A proteção contra cobrar duas vezes é a chave de idempotência (a referência da tentativa) mais o id da order salvo no banco; a busca pela referência é só apoio. Medido: a busca acha a order em 4 a 13 segundos, nunca na hora. Esperado: a loja repete a mesma chamada com a mesma chave até ter o id, e nunca fecha como "sem cobrança" uma tentativa que pode existir. Testes nas Tarefas 3 e 4.
3. **Repetição com a mesma chave e corpo diferente dá 409 `idempotency_key_already_used`.** Esperado: tratado como "pode existir", nunca como recusa. O 409 já está na lista `MAYBE_CREATED` de `initiatePayment.ts`; o teste da Tarefa 4 fixa isso para a Orders.
4. **Cartão em análise (`processing`).** Medido: a criação é assíncrona (`capture_mode: automatic_async`). O mesmo cartão voltou ora já aprovado, ora `processing/in_process`, e aí o resultado (aprovado ou recusado) chegou depois: uma vez em ~22 segundos, outra em mais de 40. Esperado: a tentativa fica pendente com o id salvo e a tela espera pelo resultado, como hoje no `in_process`; a recusa que chega depois mostra o texto da recusa. Testes nas Tarefas 2 e 4.
5. **Notificação de um evento que a loja não usa** (`order.refunded`, contestação, tópico `payment` antigo). Esperado: assinatura conferida, resposta 200 e nada muda, ou o estado é aplicado como hoje. Teste na Tarefa 5.

---

## 1. Arquivos e testes afetados

Medido em `etapa-11-checkout`, HEAD `42d055a`.

| Arquivo | Linhas hoje | O que muda | Tamanho |
|---|---|---|---|
| `src/payments/mercadopago/client.ts` | 52 | Usa `Order` no lugar de `Payment`; trata o 402 | ~150 novas |
| `src/payments/mercadopago/orderMapping.ts` (novo) | 0 | Traduz o corpo de ida e a order de volta; tabela de status | ~200 |
| `src/payments/mercadopago/webhook.ts` | 100 | Aceita `type=order`; `data.id` é o id da order | ~20 |
| `src/payments/mercadopago/initiatePayment.ts` | 813 | Corpo de ida vira dado neutro; caminho do erro (402 e 409) | ~50 |
| `src/payments/mercadopago/settle.ts` | 403 | Só tipos, se a tradução devolver o mesmo formato | ~10 |
| `src/lib/checkout/status.ts`, `src/app/(app)/checkout/pix-aberto/route.ts` | 253 + 156 | Só tipos | ~10 |
| `src/lib/checkout/cardMessages.ts` | 52 | Chaves novas de recusa (os textos são os mesmos) | ~40 |
| `src/components/Checkout/CardPanel.tsx`, `api.ts`, `src/lib/checkout/contract.ts` | 661 + 306 + 101 | Manda o tipo do cartão (`paymentTypeId` do Brick) | ~30 |
| `docs/stack.md`, `docs/roadmap.md`, `docs/claude-tools.md`, `CLAUDE.md` | — | API de Orders, chaves, evento do webhook | ~80 |

| Teste | Linhas hoje | O que muda | Tamanho |
|---|---|---|---|
| `tests/int/mercadopago-order-mapping.int.spec.ts` (novo) | 0 | Tradução de ida e de volta, status, 402 | ~350 |
| `tests/int/mercadopago-client.int.spec.ts` | 96 | Reescrito para `Order` | ~250 |
| `tests/int/mercadopago-webhook.int.spec.ts` + `tests/helpers/mercadopagoWebhook.ts` | 915 + 35 | Notificação `order`; o resto vale | ~100 |
| `tests/int/mercadopago-initiate.int.spec.ts` | 2834 | Só os casos de erro (402, 409) e o corpo de ida | ~120 |
| `tests/int/card-messages.int.spec.ts` | 95 | Chaves novas | ~80 |
| `tests/net/mercadopago.net.spec.ts` | 326 | Lê a order real; Pix aprovado de ponta a ponta (novo) | ~200 |
| `tests/net/card-brick.net.spec.ts` | 658 | Chave pública nova; conferir o `paymentTypeId` | ~30 |
| `tests/int/checkout-status`, `checkout-pix-open`, `checkout-*` (tela) | ~9 000 | Nada, se o formato interno não mudar | 0 |

**Total estimado:** ~500 linhas de código, ~1 100 de teste, ~80 de documentação. Cerca de 4 grupos do tamanho dos do lote (2 a 3 sessões), mais as revisões de pagamento.

Por que é contido: os testes trocam o `MercadoPagoGateway` (`adapter.ts:61`, `status.ts:33`), não o SDK. Mantido o formato que o gateway devolve, os ~19 000 linhas de teste de pagamento continuam valendo.

## 2. O que a Orders suporta no Brasil

| Meio | Suporte | Fonte |
|---|---|---|
| Cartão de crédito | Sim. Medido: aprovado 5 de 5 com as chaves do vendedor de teste | sonda de 05/12 |
| Parcelamento | Sim (`payment_method.installments`). Medido: 3x de R$ 30,00 cobrou R$ 33,37 (juros para o comprador na conta de teste) | sonda de 05/12 |
| Pix | Sim (`id: pix`, `type: bank_transfer`). Medido: QR, copia e cola e link voltam; validade `PT1H` aceita (mínimo 30 min) | sonda de 05/12 e doc |
| Boleto | Sim, pela doc. Fora do escopo (depois da 1ª venda) | guia de migração |
| Débito | Só Elo e débito virtual Caixa (na Payments eram todas as bandeiras) | guia de migração |

- **Brick:** o Card Payment Brick funciona com Orders. A doc de cartões da Orders traz o exemplo oficial com ele; a única novidade é ler `additionalData.paymentTypeId` para o campo `type`.
- **Pix em produção:** a conta precisa de chave Pix cadastrada (já é nota da etapa 24).
- **Débito:** a loja hoje só aceita crédito; o limite da Orders só importa se o dono quiser débito depois.

## 3. Webhook

- **Evento no painel:** "Order (Mercado Pago)" (hoje está "Pagamentos (legacy)"). Ação do dono, na aplicação nova.
- **Formato:** `type: "order"`, `action` como `order.processed`, `data.id` com o id da order (prefixo `ORD`), também na query string. Fonte: doc de notificações da Orders.
- **Assinatura:** a mesma de hoje. `x-signature` (`ts` e `v1`), `x-request-id`, manifest `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, HMAC-SHA256 com a chave secreta. O `WebhookSignatureValidator` do SDK, que a loja já usa, serve.
- **Resposta:** 200 ou 201 em até 22 segundos; reenvio a cada 15 minutos.
- **Medido (05/12/2026):** o id chega em maiúsculas (`ORD…`) na query e no corpo, mas a assinatura só confere com o id **em minúsculas** no manifest. Detalhes na seção 7, medição 4.

## 4. Idempotência e status

**Idempotência** (medido em 05/12):

- `X-Idempotency-Key` é obrigatório em criar, cancelar e reembolsar.
- Mesma chave e mesmo corpo: devolve a mesma order (201). A regra de hoje, chave = referência da tentativa, continua valendo.
- Mesma chave e corpo diferente: 409 `idempotency_key_already_used`.

**Status** (guia de migração e sonda):

| Payments (hoje) | Orders | Observação |
|---|---|---|
| `approved` | `processed` / `accredited` | medido |
| `pending` (Pix) | `action_required` / `waiting_transfer` | medido |
| `in_process` | `processing` / `in_process` | doc |
| `rejected` | `failed`, e a criação responde **HTTP 402** com a order em `data` | medido: `rejected_by_issuer`, `insufficient_amount` |
| `cancelled` | `canceled` (um L) / `canceled` ou `expired` | medido |
| `refunded` | `refunded` | medido |
| `charged_back` | `charged_back` | doc |

**Outras diferenças medidas:**

- Cancelar: `POST /v1/orders/{id}/cancel`. Já cancelada dá 409 `order_already_canceled`; paga dá 409 `cannot_cancel_order`.
- Reembolso total: `POST /v1/orders/{id}/refund` com corpo vazio (etapa 15).
- Busca: `GET /v1/orders` com `external_reference`, `begin_date` e `end_date` obrigatórios. `GET /v1/orders/search` não existe (404). A busca não achou uma order criada 1 segundo antes.
- Pix de teste com `payer.first_name: "APRO"` se aprova sozinho em cerca de 8 segundos. Hoje a loja não consegue testar um Pix pago de ponta a ponta; com a Orders consegue.
- Códigos de recusa mudam de nome (`cc_rejected_insufficient_amount` vira `insufficient_amount`).
- Sem `notification_url`, `binary_mode` e `issuer_id` no corpo. `additional_info` vira `items[]`, `payer` e `shipment`.

## 5. Riscos e o que muda no plano da etapa 11

**Riscos:**

1. **Recusa em 402 (decidido pelas medições 1, 7 e 12).** O SDK 3.6.1 descarta o corpo do 402. A criação fica no SDK (item `back_end_sdk` da lista de qualidade) e a recusa é relida uma vez por `fetch` direto, com a mesma chave e o mesmo corpo.
2. **Cobrança dupla (revisto com o dono, 05/12/2026).** A proteção principal é a chave de idempotência mais o id da order salvo; a busca pela referência fica de apoio. Regra nova na Tarefa 4. O risco que sobra é o processo morrer antes de gravar o id: aí vale a busca, com a espera de 2 minutos.
3. **Chave de teste igual à de produção no formato.** As duas são `APP_USR-`; a nota da etapa 24 que reprova chave `TEST-` em produção perde o sentido. Nova regra: conferir a conta pela API (`test_user`).
4. **Juros no parcelado.** 3x cobrou juros do comprador na conta de teste (R$ 30,00 viraram R$ 33,37); a loja promete até 3x sem juros, pagos por ela. Como configurar: seção 6, decisão 5.
5. **API de Payments segue quebrada no teste.** Enquanto a migração não chega à Tarefa 6, o `test:net` do Mercado Pago fica vermelho e o pagamento no dev falha (401 com as chaves novas).
6. **E-mail do comprador (resolvido pela medição 3).** Qualquer e-mail válido serve: 3 de 3 orders com `comprador-<ts>@gmail.com` terminaram aprovadas. O `test:net` não precisa mudar o e-mail.
7. **Resultado do cartão pode demorar (medição 1).** A tela precisa esperar bem um cartão que fica `processing` por dezenas de segundos. O caminho existe (`/checkout/estado`); conferir o texto e o tempo de espera na Tarefa 7, no navegador.

**O que muda na etapa 11:**

- Entra um grupo novo, "GM — migração para Orders", **antes** de G10a, G11c e da divisão do `initiatePayment.ts` (os três mexem no mesmo código).
- G11a, G11b e G11d (testes de tela) não dependem da migração e podem ir antes.
- G12 (docs) fica por último e passa a incluir a troca de API.
- O "Pronto" da etapa deixa de depender do suporte do Mercado Pago e passa a depender da migração. O chamado deixa de bloquear.
- Notas do roadmap a reescrever: etapa 15 (reembolso por `order.refund`), etapa 24 (chaves, evento do webhook, lista de qualidade: na Orders ela aceita uma order de teste dos últimos 7 dias, então dá para medir antes do lançamento).

## 6. Decisões de desenho (aprovadas pelo dono em 05/12/2026)

1. **Tradução na borda: aprovado.** A alternativa (trocar o vocabulário da loja inteira para o da Orders) é 3 a 4 vezes maior e não muda nada para o cliente.
2. **Id da order no campo atual (`mercadopago.paymentId`, texto): aprovado.** Sem coluna nova.
   - Reembolso total: só o id da order (`POST /v1/orders/{id}/refund`, corpo vazio). Medido.
   - Reembolso parcial: a doc pede o valor **e o id da transação** (`PAY…`) no corpo.
   - Contestação: a order traz `chargebacks[].transaction_id`; a notificação aponta para a order.
   - O id da transação vem em toda leitura da order (`transactions.payments[].id`), então não precisa ficar no banco: a etapa 15 lê a order e usa o id na hora.
   - Proposta: não guardar agora. Se o dono quiser ver o id da transação no painel, entra um campo `mercadopago.transactionId` (texto, só leitura) na etapa 15, com a coluna na lista da etapa 16.
3. **Sem período de transição: aprovado.** A loja não tem venda real; troca direto de `payment` para `order`.
4. **Tabela de recusas: aprovado.** Mostrar ao dono a tabela "código novo → texto já aprovado" antes de aplicar (Tarefa 6). Código sem texto equivalente cai no genérico de hoje.
5. **Parcelamento: até 3x sem juros, a loja paga.** Como configurar, pelo material oficial consultado: é uma opção da **conta** do Mercado Pago (parcelamento sem acréscimo, o vendedor assume o custo), ligada no painel ou no aplicativo, onde se escolhe o limite de parcelas. Não achei campo da API de Orders que faça isso por pedido. A fazer: ligar até 3x na conta de teste e conferir que uma order em 3x volta com `total_paid_amount` igual a `total_amount` (Tarefa 7); repetir na conta de produção (nota da etapa 24). Valores e taxas: depois.

## 7. Medições da Tarefa 1 (05/12/2026, conta vendedor de teste)

| Medição | Resultado |
|---|---|
| 1. Recusa pelo SDK 3.6.1 | O 402 vira `MPPaymentError` com `status: 402` e mais nada: o corpo (`errors`, `data` com a order) é descartado. Pela chamada direta o corpo vem inteiro: `errors[0].details` com o motivo (`rejected_by_issuer`) e `data` com a order `failed`. |
| 1b. Resposta assíncrona | A criação pode voltar `processing/in_process` para qualquer cartão e fechar depois (aprovado em ~22 s numa vez; mais de 40 s em outra). Não depende de usar o SDK ou a chamada direta. |
| 1c. Idempotência pelo SDK | Mesma chave e mesmo corpo: a mesma order. Corpo diferente: `MPIdempotencyError`, `status: 409`. |
| 2. Atraso da busca | 5 de 5 achadas, em 4, 6, 7, 10 e 13 segundos. Nenhum erro. Na hora (1 s), não acha. |
| 3. E-mail qualquer | 3 de 3 orders com e-mail `@gmail.com` criadas e aprovadas. |
| 5. Itens × total | A Orders recusa com HTTP 400 `order_items_total_amount_mismatch` quando os itens não somam o `total_amount`. No Pix com desconto eles não somam (os itens levam o preço cheio). Decisão da Tarefa 2: os itens vão só quando a conta fecha; o resto (comprador, entrega) vai sempre. O corpo de criação não tem campo de desconto (tipos do SDK 3.6.1). |
| 6. Corpo traduzido de verdade | Os 4 corpos que o `orderMapping.ts` produz foram aceitos: cartão aprovado, cartão recusado (402 lido), Pix cheio e Pix com desconto. O Pix aceita `statement_descriptor` e a validade `PT60M`. O nome na fatura volta inteiro (`LOJA 7 TOCO`, 11 letras). |
| 7. Repetir uma recusa | Repetir a criação recusada com a mesma chave e o mesmo corpo devolve o mesmo 402, com a mesma order; nenhuma order nova é criada. |
| 8. Repetição do SDK | O SDK 3.6.1 já repete sozinho a chamada sem resposta (rede, tempo esgotado) e as respostas 429, 500, 502, 503 e 504: 3 repetições por padrão, com espera de 1, 2 e 4 segundos, sempre com a mesma chave e o mesmo corpo. É configurável por chamada (`retries`, `timeout`). |
| 9. Busca | Janela máxima de 1 mês (31 dias dá 400 `invalid_search_params`). O resultado da busca traz status, valor, moeda, referência e meio, mas **não** traz o QR nem a validade do Pix: para esses, ler a order pelo id. |
| 10. Campos na leitura | `currency` (`BRL`), `total_amount` e `external_reference` voltam na criação, na leitura, na busca e no cancelamento. A validade e o QR do Pix voltam na criação e na leitura. |
| 11. `capture_mode: automatic` | É aceito e a order volta com esse modo. Não deu para provar que ele elimina o `processing`: na hora da medição as duas formas respondiam em ~2 s. Fica como opção para o dono; o desenho não muda. |
| 12. Lista de qualidade | A lista oficial do Mercado Pago tem o item `back_end_sdk` ("usa SDK de backend"). Criar a order por `fetch` direto poderia perdê-lo: a criação fica no SDK (Tarefa 3). |
| 4. Webhook real | 4 notificações reais pelo túnel (2 por order: um Pix e um cartão aprovados). Query: `type=order` e `data.id` em maiúsculas (32 caracteres). Corpo: `type: "order"`, `action: "order.processed"`, `data.id` igual ao da query. `ts` do `x-signature` em segundos (10 dígitos). **Assinatura: com o id como veio, falha (4 de 4); com o id em minúsculas, confere (4 de 4)**, tanto no HMAC feito à mão quanto no `WebhookSignatureValidator` do SDK. A loja de hoje respondeu 401 às quatro. Chegaram duas notificações iguais por order, no mesmo segundo; nenhuma `order.action_required` do Pix foi vista. |

---

## Tarefas

### Task 1: Medições que decidem o desenho (sem código da loja)

**Files:** nenhum arquivo do projeto. Script temporário fora do repositório, apagado no fim.

- [x] **Step 1:** criar uma order recusada (`OTHE`) pelo SDK 3.6.1 e anotar o que o erro traz. Feito em 05/12/2026: seção 7, medições 1, 1b e 1c.
- [x] **Step 2:** criar uma order e repetir `order.search` pela referência a cada 5 segundos até achar. Feito: seção 7, medição 2.
- [x] **Step 3:** criar uma order de cartão com `comprador-<ts>@gmail.com`. Feito: seção 7, medição 3.
- [x] **Step 4:** com o túnel ligado e o evento "Order (Mercado Pago)" marcado pelo dono, receber uma notificação real e conferir a assinatura com o `data.id` como veio e em minúsculas. Anotar qual passa. Feito em 05/12/2026: seção 7, medição 4.
- [x] **Step 5:** registrar o resultado do passo 4 na seção 7 e levar ao dono o que mudar a Tarefa 5. Feito em 05/12/2026.

### Task 2: Tradução da order (`orderMapping.ts`)

**Files:**
- Create: `src/payments/mercadopago/orderMapping.ts`
- Test: `tests/int/mercadopago-order-mapping.int.spec.ts`

**Interfaces:**
- Produces: `toOrderBody(input: GatewayCreateInput): OrderCreateRequest` e `fromOrder(order: OrderResponse): GatewayPayment`, onde `GatewayPayment` tem os campos que a loja já lê (`id`, `status`, `status_detail`, `external_reference`, `transaction_amount`, `payment_method_id`, `date_of_expiration`, `point_of_interaction.transaction_data`).
- Produces: `fromRefusalBody(body: unknown): GatewayPayment | null`: o corpo de um 402 com a order em `data` vira recusa, com o motivo de `transactions.payments[0].status_detail`; qualquer outro corpo, `null`.

- [x] **Step 1:** testes que falham: `processed/accredited → approved`; `action_required/waiting_transfer → pending` com QR, copia e cola e validade; `processing → in_process`; `failed → rejected` com o `status_detail` da transação; `canceled → cancelled`; `refunded`; `charged_back`; `in_review → in_process`; Pix vencido → `cancelled/expired` (só no Pix; cartão encerrado por tempo é recusa); status desconhecido **passa como veio** (fora de `NOT_CHARGING`, conta como cobrança: na dúvida, não cobra de novo; virar `pending` faria um Pix desconhecido parecer "não cobra").
- [x] **Step 2:** testes que falham para a ida: valor como texto `"30.00"`; Pix com `expiration_time: "PT60M"` vindo de `PAYMENT.pixExpirationMinutes`; cartão com `token`, `installments`, `type` e `statement_descriptor`; itens, comprador e entrega nos campos novos; itens só quando somam o total (medição 5); pedido sem valor é erro. O frete de R$ 0 sem item continua sendo regra do `initiatePayment` (`shippingItems`), com teste na Tarefa 4.
- [x] **Step 3:** testes que falham para o corpo do erro: 402 com `data` (order `failed`, pagamento `rejected_by_issuer`) → recusa com esse motivo; corpo com `errors` e sem `data` → `null`; corpo que não é objeto → `null`.
- [x] **Step 4:** rodar `pnpm test:int tests/int/mercadopago-order-mapping.int.spec.ts`. Esperado: tudo falha por função inexistente.
- [x] **Step 5:** implementar as três funções. Rodar de novo. Esperado: tudo passa.
- [x] **Step 6:** quebrar de propósito cada linha da tabela de status e ver o teste dela falhar; desfazer editando.
- [x] **Step 7:** commit (`21d2029`).

### Task 3: Gateway pela API de Orders (`client.ts`)

**Files:**
- Modify: `src/payments/mercadopago/client.ts`
- Test: `tests/int/mercadopago-client.int.spec.ts` (reescrito, rede falsa por baixo do SDK)
- Dublês de teste que mudam junto (mesmos valores, formato novo): `tests/int/mercadopago-initiate.int.spec.ts`, `tests/int/mercadopago-webhook.int.spec.ts`, `tests/int/checkout-status.int.spec.ts` (id do pagamento em texto), `tests/int/checkout-pix-open.int.spec.ts` e `tests/int/mercadopago-initiate-body-cap.int.spec.ts` (o cliente `Order` do SDK no lugar do `Payment`), `tests/net/mercadopago.net.spec.ts` (lê a order real).

**Interfaces:**
- Consumes: `toOrderBody`, `fromOrder`, `fromRefusalBody` (Tarefa 2).
- Produces: `MercadoPagoGateway` com os mesmos 4 métodos e o mesmo corpo de entrada (`PaymentCreateRequest`, até a Tarefa 4). Os tipos `PaymentResponse` e `PaymentSearchResult` continuam exportados, agora como o `GatewayPayment` da tradução (o id é texto).

Desenho final (mudou com as medições 7, 8 e 12 da seção 7):

- **Tudo pelo SDK**, com um cliente `Order` novo por operação: o SDK guarda no cliente as opções da chamada anterior (chave de idempotência, identificação do aparelho), e elas iriam na chamada seguinte.
- **Repetição: a do próprio SDK**, limitada por chamada: 7 s de tempo limite, 2 repetições (3 chamadas), 1 s e 2 s de espera, espera máxima de 2 s. Pior caso: 24 s. Ele repete falha de rede, tempo esgotado, 500, 502, 503, 504, 429 (a espera que o Mercado Pago pede no `Retry-After` é encurtada para 2 s, para caber no teto) e 423 (a chave ainda travada pela chamada anterior), sempre com a mesma chave e o mesmo corpo. (O plano anterior dizia 10 s por chamada; com 3 chamadas isso passaria do teto de 25 s.)
- **Teto de 25 s garantido:** o tempo limite do SDK só vale até os cabeçalhos da resposta; a chamada do SDK corre contra um prazo próprio de 25 s. Estourou: erro sem `status` (a order pode existir).
- **Sucesso sem o id da order** (corpo cortado ou ilegível): erro sem `status`, nunca um pagamento sem id.
- **Ler e buscar:** 10 s por chamada e 1 repetição (21 s no pior caso, dentro dos 22 s do webhook). **Cancelar:** sem repetição automática (a mesma chave devolveria a mesma falha).
- Chave de idempotência = referência da tentativa.
- **O corpo repetido é idêntico, byte a byte** (dono, 05/12/2026): montado uma vez só antes da 1ª chamada. Nada de hora, validade ou valor recalculado: corpo diferente com a mesma chave dá 409. A validade do Pix vai como duração (`PT60M`).
- **Recusa (402):** o SDK descarta o corpo, então a mesma chamada é repetida uma vez por `fetch` direto (mesma chave, mesmo corpo) só para ler a order recusada; o Mercado Pago devolve o mesmo 402 e não cria nada (medição 7). A recusa volta como pagamento `rejected`, sem lançar. Se não der para ler (rede, tempo, outra resposta), segue o erro 402: a order existe e não se sabe como ficou. A leitura usa o que sobra dos 25 s.
- Nunca repete os outros 4xx. 409 lança com `status: 409` (a chave já foi usada: a order pode existir).
- Buscar: janela de 29 dias atrás até amanhã (o máximo da API é 1 mês).

- [x] **Step 1:** testes que falham para `createPayment` (endereço, cabeçalhos, corpo, tradução, aparelho que não vaza, `processing`, 402 lido e 402 ilegível, 4xx sem repetir, 5xx/429/rede/tempo com repetição idêntica, 3 falhas, 7 s por chamada, teto de 25 s, pedido sem valor, erro sem segredo nem dado do comprador).
- [x] **Step 1b:** testes que falham para ler (404 incluso), cancelar (chave nova a cada vez, sem o aparelho) e buscar (referência, janela, lista vazia).
- [x] **Step 2:** rodar o arquivo. Falhou (22 de 36).
- [x] **Step 3:** implementar. 46 de 46 no gateway e 71 de 71 na tradução; `--changed`: 60 arquivos, 1 542 testes; travas de segredo e log: 136.
- [x] **Step 4:** prova de quebra: 51 quebras no gateway e 4 na tradução, todas pegas, mais 5 das correções da re-revisão (duas apontaram uma linha morta, removida, e uma regra sem teste, que ganhou teste).
- [x] **Step 5 (novo):** `pnpm test:net tests/net/mercadopago.net.spec.ts` no sandbox: 8 de 8, saída 0 (cartão aprovado vira pedido, recusado, 3x, Pix, troca de Pix, "S/N", busca pela referência em ~5,7 s).
- [x] **Step 6:** revisões de pagamento (2 revisores, `/code-review`, `/mp-review`, `/security-review`): nenhum Critical; corrigidos aqui o 423, a espera do 429, o teto garantido, a resposta sem id, as leituras sem limite de repetição e o cartão cancelado por tempo que aparecia como "Pix vencido". Re-revisão das correções: a espera do 429 também na leitura e na busca, e a chamada abandonada no teto que ainda podia mandar outro POST depois (o `onRetry` do SDK a encerra). Commit.

Expectativas de testes antigos que mudaram (com o motivo):

- `tests/net/mercadopago.net.spec.ts`, Pix: antes conferia que os itens iam e somavam mais que o valor do Pix; agora confere que **não** vão (medição 5). A conferência dos itens passou para o teste do cartão.
- `tests/net/mercadopago.net.spec.ts`, "S/N": antes lia o número de volta no Mercado Pago; a Orders só devolve o endereço na resposta da criação, então a prova é a order criada e o número na transação.

### Task 4: Criação e reconciliação (`initiatePayment.ts`, `settle.ts`, `status.ts`)

**Files:**
- Modify: `src/payments/mercadopago/initiatePayment.ts`, `src/payments/mercadopago/settle.ts`, `src/lib/checkout/status.ts`, `src/app/(app)/checkout/pix-aberto/route.ts`
- Test: `tests/int/mercadopago-initiate.int.spec.ts`, `tests/int/checkout-status.int.spec.ts`

**Interfaces:**
- Consumes: `MercadoPagoGateway` (Tarefa 3). Os erros da criação são os do SDK, com `status` numérico, ou um erro sem `status` quando não houve resposta legível (a order pode existir).

Regra contra a cobrança dupla (revista com o dono em 05/12/2026):

1. **Proteção principal: chave de idempotência + id da order salvo.** A repetição da Tarefa 3 faz quase toda chamada sem resposta terminar com o id na mão; ele é gravado na tentativa. Com o id salvo, toda decisão lê a order pelo id (`getPayment`): a resposta é na hora, sem depender da busca.
2. **Apoio: busca pela referência.** Só para a tentativa que ficou sem id (o processo caiu, ou as 3 chamadas falharam).
3. **`PREVIOUS_ATTEMPT_GRACE_MS` continua em 120 000, valendo só para a tentativa sem id.** Motivo: a busca achou a order em até 13 segundos em 5 medições na conta de teste, não há medida de produção, e o caso ficou raro; 2 minutos dão uma folga de 9 vezes. Antes de a espera passar, a tentativa nova é recusada com "em andamento", como hoje. O comentário da constante passa a dizer isso.
4. **Busca vazia depois da espera** fecha a tentativa como falha, como hoje. Se a order aparecer depois (webhook), o `settlePayment` a aplica na tentativa fechada, como hoje.
5. **409 na criação** (chave já usada): a order pode existir. A tentativa fica pendente e a resposta é "aguarde"; nunca recusa.
7. **Pendente de decisão do dono (Parada 1; dinheiro, raro, já existia na API de Payments):** uma chamada sem resposta seguida de um 429 final sai do SDK como erro 429, que a loja trata como "nada foi criado" e fecha a tentativa; se a 1ª chamada tinha criado e aprovado a order, a tentativa nova cobra de novo. Opções: (a) recomendada: o gateway marca que houve chamada sem resposta (`onRetry` do SDK) e, nesse caso, lança o erro final sem `status` (a order pode existir); (b) pôr 429 em `MAYBE_CREATED`, ao custo de 2 minutos de espera em todo 429.
8. **Busca de tentativa antiga (achado do `/code-review`):** a busca olha os últimos 29 dias. Uma tentativa sem id mais velha que isso voltaria vazia e seria fechada como "sem cobrança". Correção: a busca recebe a data da tentativa e ancora a janela nela (1 dia antes até 29 dias depois).
9. **Outros ajustes do corpo de ida:** bairro e complemento do endereço (a Orders tem os campos; a Payments não tinha); o `initiatePayment` deixa de montar a data de validade do Pix (a duração vem do `PAYMENT`); teste de que, no cartão, os itens sempre somam o total (se não somarem, é erro de cálculo da loja, e hoje sairiam em silêncio).
6. **`processing`** (cartão em análise; dono, 05/12/2026): pendente com id salvo. A tela mostra "em análise" e não trava: o resultado chega pelo webhook (e, de apoio, pelo `/checkout/estado`, que lê pelo id). Aprovado leva à Confirmação; recusado mostra o texto da recusa e deixa pagar de novo. A tradução `processing → in_process` é da Tarefa 2; o texto e o comportamento da tela são conferidos na Tarefa 6 (teste) e na Tarefa 7 (navegador).

Decisões do dono na Parada 1 (05/12/2026):

- **Chamada sem resposta seguida de recusa:** opção (a). O gateway marca, pelo `onRetry` do SDK, a chamada que ficou sem resposta definitiva (rede, tempo, 500/502/503/504, 423; o 429 não conta, porque aquela chamada não foi processada). Se a última resposta for um 4xx que não seja o 402, o erro sai sem `status`.
- **A marca fica no banco, na própria tentativa** (ajuste do dono: memória do processo não serve, por causa de reinício e de outra instância). A marca é a linha da tentativa: `pending`, sem o id do pagamento. O erro sem `status` faz o `initiatePayment` deixá-la assim, em vez de gravar `failed`; qualquer instância lê essa linha e não cobra de novo (recusa "sendo confirmado" dentro da espera; depois, busca pela referência). Nenhum campo novo: um segundo campo dizendo o mesmo poderia ficar diferente da linha. Se o dono quiser um campo visível no painel, entra na etapa 14, com a coluna na lista da etapa 16.
- **Pix com desconto sem a lista de itens:** opção (a), mantido.

Feito:

- [x] **Gateway:** marca de chamada sem resposta; busca ancorada na data da tentativa (1 dia antes a 29 dias depois), recebida de quem chama.
- [x] **`initiatePayment` e `/checkout/estado`:** passam a data da tentativa à busca; o corpo de ida deixou de levar a data de validade do Pix (a duração vem da tradução) e o emissor do cartão (sem campo na Orders); o tipo do corpo é o `GatewayCreateInput`; 402 e 429 puro fecham a tentativa como recusada; comentários de `MAYBE_CREATED` e `PREVIOUS_ATTEMPT_GRACE_MS` atualizados.
- [x] **Teste da marca entre instâncias** (`tests/int/mercadopago-initiate.int.spec.ts`, "a marca fica no banco"): adaptador e gateway de verdade, criados do zero a cada chamada, com a rede do Mercado Pago falsa. 1ª chamada 500 e as outras 429 → tentativa `pending` no banco; instância nova logo depois → recusa sem cobrar; instância nova 3 min depois, com a order aprovada no Mercado Pago → pedido criado, "já comprado", nenhuma criação nova. Prova de quebra: sem a marca no gateway, o teste falha.
- [x] **Provas de quebra:** 22 quebras (gateway, `initiatePayment`, `/checkout/estado`), todas pegas; uma apontou uma guarda redundante, removida.
- [x] **Verificação:** `--changed`: 59 arquivos, 1 488 testes; travas de segredo e log: 136; tsc, lint (47 avisos) e knip limpos; `test:net` 8 de 8.
- [x] **Revisões de pagamento** (2 revisores, `/code-review`, `/mp-review`, `/security-review`): nenhum Critical. Corrigido: o teste da queda de rede usava um erro sem `status`, e o SDK lança `status: 0` (agora os testes cobrem 0, 500, 503 e sem status); a repetição que ainda podia sair depois do teto (o `onRetry` não deixa repetir sem tempo para a espera); comentários; restauração da variável de ambiente nos testes. Commit.

Pendente de decisão do dono (Parada 2; dinheiro, raro):

- **Busca vazia depois de 2 minutos fecha a tentativa como "sem cobrança".** A documentação não diz em quanto tempo a busca passa a achar uma order nova; os 4 a 13 s são da conta de teste. Se em produção passar de 2 minutos, a tentativa nova cobra de novo (o dinheiro não some: o webhook aplica a order antiga e o pedido nasce "pagamento em dobro — reembolsar"). Opções: (a) no cartão, só fechar depois de duas buscas vazias separadas por alguns minutos (pede gravar na tentativa a hora da 1ª busca vazia: um campo novo); (b) manter como está e medir o atraso da busca em produção antes do lançamento (etapa 24).

Ficou de fora, de propósito:

- **Bairro e complemento no corpo de ida** (achado menor do especialista): pediria trocar o formato do corpo que o `initiatePayment` monta e as dezenas de testes que o conferem. Fica como nota para a lista de qualidade da etapa 24.
- **Renomear os tipos `PaymentResponse`/`PaymentSearchResult`** nos arquivos que os usam: são só nomes; ficam como estão.
- **O emissor do cartão (`issuerID`)**: saiu do contrato e da tela na Tarefa 6.
- **Pedido sem valor a cobrar** (erro de cálculo da loja, hoje inalcançável): a tradução lança antes de qualquer chamada, mas a tentativa fica pendente por 2 minutos em vez de fechar na hora. É o lado seguro; fica assim.
- **`docs/stack.md` e o comentário de `adapter.ts`** ainda citam a API de Payments: entram nos documentos da Tarefa 7.

Expectativas de testes antigos que mudaram (com o motivo):

- `tests/int/mercadopago-initiate.int.spec.ts`: o corpo do Pix não leva mais `date_of_expiration`, e o do cartão não leva `issuer_id`; a validade conferida passou a ser a da resposta (a do Mercado Pago, ou a calculada aqui quando ela não vem).

### Task 5: Webhook do evento `order`

**Files:**
- Modify: `src/payments/mercadopago/webhook.ts`, `tests/helpers/mercadopagoWebhook.ts`
- Test: `tests/int/mercadopago-webhook.int.spec.ts`

Regras medidas na Tarefa 1 (seção 7, medição 4):

- A assinatura é conferida com o `data.id` **em minúsculas**; a order é lida no Mercado Pago com o id **como veio** (maiúsculas). São dois usos do mesmo valor: o helper de teste (`tests/helpers/mercadopagoWebhook.ts`) assina como o Mercado Pago, com o id em minúsculas.
- Chegam notificações repetidas da mesma order no mesmo segundo: aplicar duas vezes dá o mesmo resultado (um pedido só).
- O corpo da notificação traz o status, mas a loja nunca confia nele: lê a order pelo id.

- [x] **Step 1:** testes que falham (37 falharam): `type=order` com o id em maiúsculas e a assinatura feita sobre o id em minúsculas é aceita, e a order é lida com o id em maiúsculas; a mesma notificação assinada sobre o id em maiúsculas responde 401; status do corpo diferente do da order lida: vale o da order; `payment`, `merchant_order` e contestação respondem 200 e são ignorados, sem ler nada. Duas notificações iguais ao mesmo tempo criando um pedido só e a assinatura inválida ou vencida já tinham teste.
- [x] **Step 2:** implementar: `webhook.ts` aceita `type=order`, confere a assinatura com `data.id` em minúsculas e lê a order com o id como veio; o helper `tests/helpers/mercadopagoWebhook.ts` monta a notificação como a real (medição 4). 56 de 56.
- [x] **Step 3:** prova de quebra: 4 quebras, todas pegas. `--changed`: 58 arquivos, 1 439 testes; travas: 136; tsc, lint (47 avisos) e knip limpos; `test:net` 8 de 8 (as notificações do teste de rede já vão como `order`).
- [x] **Step 4:** revisões de pagamento (`code-reviewer`, `mp-integration-expert`, `/security-review`, `/code-review`): nenhum Critical. Corrigido o que o `/code-review` achou: ler, buscar e cancelar com teto de tempo; leitura ou cancelamento que volta sem a order pedida é erro sem `status` (`theOrder`); evento ignorado deixa aviso no log. Commit `c8e2780`. Depois do commit (05/12, tarde): 6 provas de quebra das correções finais, todas pegas (`theOrder`, teto de ler, cancelar e buscar, teto que não cabe a repetição, aviso do evento ignorado); `--changed 42d055a`: 60 arquivos, 1 574 de 1 575 (o que falhou foi `home-top-blocks`, tempo de 5 s estourado sob carga; sozinho, 35 de 35); tsc 0, lint 0/47, knip 0. **`test:net` pendente:** o sandbox do Melhor Envio não cota (2 vezes; `melhor-envio.net` 4 de 6 vermelhos com "Serviço indisponível no momento"; frete não mudou desde `42d055a`). Rodar de novo quando ele voltar.
- Da revisão do especialista: (1) não se sabe se o reenvio da notificação traz o `ts` novo ou o antigo; com o antigo, a janela de 5 min recusaria todo reenvio: medir na Tarefa 7; (2) estorno e contestação não mudam o pedido: nota na etapa 15 do `docs/roadmap.md`.

### Task 6: Recusas do cartão e tipo do cartão na tela

**Files:**
- Modify: `src/lib/checkout/cardMessages.ts`, `src/lib/checkout/contract.ts`, `src/components/Checkout/CardPanel.tsx`, `src/components/Checkout/api.ts`
- Test: `tests/int/card-messages.int.spec.ts`, `tests/int/checkout-card.int.spec.tsx`, `tests/int/checkout-api.int.spec.ts`

- [x] **Step 1:** tabela "código novo → texto" aprovada pelo dono (05/12/2026), com os códigos medidos no sandbox por titular de teste: OTHE/BLAC/UNSU `rejected_by_issuer`; CALL `required_call_for_authorize`; FUND `insufficient_amount`; SECU/EXPI/FORM/CARD `bad_filled_card_data`; INST `invalid_installments`; DUPL `processing_error`; LOCK `card_disabled`; CTNA `invalid_card_token`; ATTE `max_attempts_exceeded`; CONT `processing/in_process`. Textos novos do dono: `processing_error` → "Não conseguimos confirmar este pagamento. Antes de tentar de novo, confira no app do seu cartão se a compra foi aprovada." (também na Confirmação; ele é erro técnico na doc e o duplicado no sandbox); `invalid_card_token` → "Confira os dados do cartão e tente de novo.".
- [x] **Step 1b:** decisão do dono: o `status_detail` fica gravado como o Mercado Pago o mandou e a tela aprende os códigos novos (`cardMessages.ts`). A Confirmação só mostra o motivo do cartão com `forma: 'card'` (saiu o atalho pelo prefixo `cc_`); `PANEL_ONLY` = `invalid_installments` e `cc_rejected_duplicated_payment`. Saíram as chaves que só a API de Payments mandava; ficam `cc_rejected_other_reason` e `cc_rejected_duplicated_payment`, que a página oficial da Orders lista.
- [x] **Step 2:** testes vermelhos para cada código, a Confirmação, o `issuerID` fora do contrato e da tela, e o alerta da busca vazia (Parada 2, decisão 3 do dono: manter a espera de 2 min e registrar no log, só com o id da transação, cada tentativa fechada como "sem cobrança" por busca vazia). **Fora, por decisão minha:** a tela mandar o tipo do cartão e o servidor recusar o que não for crédito; o Brick já recusa débito (provado no `card-brick.net`) e um débito que passasse seria recusado pelo próprio Mercado Pago, com o texto de recusa.
- [x] **Step 3:** implementado; 23 provas de quebra, todas pegas; `--changed f00ba66`: 66 arquivos, 1 875 testes; tsc 0, lint 0/47, knip 0; e2e do pagamento e da Confirmação sozinho: 26 de 26 na 2ª rodada (na 1ª, o "recusado → Voltar ao pagamento" estourou os 30 s esperando a rota do Pagamento; sozinho 6 de 6; anotado para o fechamento da etapa). Revisões: `code-reviewer`, `mp-integration-expert`, `/security-review`, `/code-review`, `/mp-review` local; nenhum Critical; Important corrigidos (a referência saiu do log do alerta; o teste da recusa no painel passou a provar o texto); re-revisão das correções sem achado. Commit.

### Task 7: Sandbox real e fechamento

**Files:**
- Modify: `tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts`, `docs/stack.md`, `docs/roadmap.md`, `docs/claude-tools.md`, `CLAUDE.md`

- [x] **Step 1:** `test:net` do Mercado Pago com frete falso e fixo, sem rede (decisão do dono, 05/12/2026: não depender do sandbox do Melhor Envio): `tests/helpers/fakeShippingRoutes.ts` (respostas do servidor falso do e2e, agora compartilhadas, e o `fakeShippingFetch` no próprio processo), injetado no adaptador (`checkoutDeps`) e na cotação do teste. Novo: Pix aprovado (comprador `APRO`) → webhook → pedido pago. 9 de 9, saída 0. Provas de quebra: o adaptador sem o frete falso falha (com o Melhor Envio fora); o Pix sem o nome `APRO` falha. O servidor falso do e2e responde igual antes e depois (12 respostas comparadas). `card-brick.net`: a chave pública agora é `APP_USR-` (conferida só pelo prefixo); o cartão de débito de teste passou a ser reconhecido e recusado pelo próprio Mercado Pago (a quebra da exclusão da loja não o mudou: o teste diz agora só o que prova; a exclusão da loja é provada pelo teste do débito forçado). 10 de 10.
- [x] **Step 2:** compras de ponta a ponta no `pnpm dev` com o Brick real e o túnel (05/12/2026): 1x e 3x aprovados, pedidos criados pelo webhook (antes de qualquer leitura do `/checkout/estado`); 3x com "Sem acréscimo" no Brick e, na order, total pago igual ao total (R$ 45,34; o pagamento registra R$ 45,33 pelo arredondamento das parcelas: nota da etapa 24). Reenvio do webhook: notificações que falharam 5 h antes passaram na assinatura ao chegar de novo, então o reenvio traz `ts` novo (medição indireta).
- [x] **Step 3:** `docs/stack.md` (pagamento, webhook em dev, pacote `mercadopago`, pendência 1), `docs/roadmap.md` (etapa 24: checklist da conta real; etapa 15 já anotada na Tarefa 5), comentário do `adapter.ts`. O "Pronto" inteiro fica para o fechamento da etapa (decisão do dono, 05/12/2026).
- [x] **Step 4:** revisões (`code-reviewer`, `mp-integration-expert`, `/security-review`, `/code-review`, `/mp-review` local): nenhum Critical. Corrigido: a order com o próprio status `expired` fecha como vencida (antes travaria o carrinho); o `test:net` só roda em conta de teste (`test_user` em `GET /users/me`, medido) e grava a origem do frete do seed; notas da etapa 24 (ativar credenciais de produção, webhook HTTPS no modo produção). Medido e sem mudança: a busca com janela de 30 dias cruzando fevereiro responde 200 (o achado do `/code-review` não se confirma). Re-revisão das correções sem achado. `--changed 221b128`: 60 arquivos, 1 579 testes; `test:net` Mercado Pago + Brick 19 de 19; tsc 0, lint 0/47, knip 0. Commit.

## Ferramentas

| Entra | Por quê |
|---|---|
| `superpowers:test-driven-development` | toda tarefa muda comportamento de pagamento |
| Context7 | API do SDK `mercadopago` e doc da Orders antes de escrever |
| `pr-review-toolkit:code-reviewer` + `mercadopago:mp-integration-expert` (Opus) | dinheiro: dois revisores |
| `/code-review`, `/mp-review`, `/security-review` | regra do "Pronto" para pagamento |
| MCP do Mercado Pago (`search_documentation`, `notifications_history`, `quality_checklist`) | documentação da Orders, histórico do webhook e lista de qualidade; está na conta vendedor de teste, a das chaves do projeto |
| `superpowers:systematic-debugging` | se uma medição ou um teste de rede falhar ou der resultado estranho |
| Script temporário fora do repositório | medições no sandbox; apagado no fim |

| Fica fora | Por quê |
|---|---|
| `mercadopago:mp-integrate` | monta integração do zero; a da loja existe |
| MCP do Mercado Pago que mexe na conta (`save_webhook`, `create_application`) | só com pedido do dono |
| skill `payload` | nenhuma coleção ou campo muda (decisão 2 da seção 6) |

## Bloqueios

1. Dono: marcar o evento "Order (Mercado Pago)" no webhook da aplicação nova e manter o túnel ligado na Tarefa 1 (passo 4) e na Tarefa 7 (passo 2).
2. Dono: aprovar a tabela de recusas (Tarefa 6) e ligar o parcelamento sem acréscimo até 3x na conta de teste (decisão 5).
3. O túnel rápido muda de endereço a cada vez: na Tarefa 7 o dono salva a URL nova no painel. As 4 notificações de teste de 05/12 receberam 401 e o Mercado Pago vai reenviá-las por um tempo para um endereço que não existe mais; não afeta nada.
4. Hospedagem (etapa 23): a criação pode levar até 25 segundos (repetição da Tarefa 3); o limite de tempo da função precisa caber.
