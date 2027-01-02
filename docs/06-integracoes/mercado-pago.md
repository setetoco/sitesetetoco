# Mercado Pago

> Objetivo: dizer como a loja fala com o Mercado Pago: API, chaves, webhook e testes. · Ler antes de: mexer em `src/payments/mercadopago/`, nas telas de pagamento ou nas chaves do Mercado Pago. · Fonte de verdade de: a integração; o fluxo da compra está em [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md).
> Conferido contra o código em: 2026-12-26, commit c11f37b2.

## O que usamos

| Peça | Detalhe | Onde |
| --- | --- | --- |
| API | Orders (`https://api.mercadopago.com/v1/orders`), nunca a de Payments | `src/payments/mercadopago/client.ts` |
| SDK do servidor | `mercadopago` (cliente `Order`): criar, ler, cancelar, buscar pela referência; cliente `User`: a conta dona do token (`GET /users/me`) | `mercadoPagoGateway` |
| Formulário do cartão | SDK do navegador (`https://sdk.mercadopago.com/js/v2`), que gera o token do cartão | `src/components/Checkout/useMercadoPago.ts` |
| Identificação do aparelho | Script `https://www.mercadopago.com/v2/security.js`; vai como `X-Meli-Session-Id`. O servidor só aceita de 1 a 200 caracteres visíveis de ASCII (sem espaço nem quebra de linha, P-1709); fora disso, segue sem ela | `src/components/Checkout/useDeviceId.ts`, `src/payments/mercadopago/initiate/input.ts` |
| Meios | Pix e cartão de crédito (até 3x sem juros) | `src/lib/payment.ts` |

O resto da loja fala os status da API de Payments (`approved`, `pending`, `rejected`…). Só `src/payments/mercadopago/orderMapping.ts` conhece os da Orders e traduz nos dois sentidos (`fromOrder`, `toOrderBody`, `fromRefusalBody`).

## Chaves

| Variável | Onde vive | Para quê |
| --- | --- | --- |
| `MERCADOPAGO_ACCESS_TOKEN` | Só no servidor | Todas as chamadas à API. Ausente: o pagamento responde 503 no corpo (HTTP 200, como todo erro do `initiate`) "Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos." (`pagamento_indisponivel`). Na loja no ar, a conta dona dele é conferida antes do 1º pagamento de cada servidor (`GET /users/me`, `src/payments/mercadopago/account.ts`): a conta de teste traz a marca `test_user` (medida em 05/12/2026); com ela, sem o id, de fora do Brasil (`site_id` diferente de `MLB`) ou sem resposta, o pagamento fica indisponível, com o aviso `mp-conta` ao dono; a falha vale 1 min, e o pagamento seguinte lê de novo. A resposta traz dados pessoais da conta: nunca vai ao log |
| `MERCADOPAGO_WEBHOOK_SECRET` | Só no servidor | Conferir a assinatura do webhook. Ausente: o webhook responde 503 |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | Navegador | SDK do cartão. Fora da loja no ar, ausente deixa o cartão sem carregar e o Pix segue |

Na loja no ar, as 3 são obrigatórias na subida: sem uma delas, ou com o token ou a chave pública de teste (`TEST-`), a loja não sobe (`startupProblems` em `src/lib/startup/readyToServe.ts`). Os 503 por chave ausente só valem fora dela.

Nenhum valor vai para log ou para o navegador, salvo a chave pública (testes em [segurança](../03-arquitetura/seguranca.md)). No desenvolvimento e nos testes, a conta é a de teste do Mercado Pago; a conta real entra no lançamento (P-24xx em [lançamento](../02-planejamento/lancamento.md)).

## Criar a cobrança

`toOrderBody` monta o `POST /v1/orders`:

| Campo | Regra |
| --- | --- |
| Valor | Em reais, como texto (`"36.05"`), vindo de `chargeFor` |
| `external_reference` | A referência da tentativa (UUID); é também a chave de idempotência |
| Pix | Validade como duração (`PT60M`), não como data: a chamada repetida precisa do corpo idêntico |
| Cartão | Token do SDK, bandeira, parcelas e o CPF do titular |
| Parcelas sem juros (cartão) | `config.payment_method`: o máximo de parcelas do plano para o valor (`chargeFor`) e o "sem juros" de 1 até ele: a loja paga os juros (P-1125). O tipo do SDK (3.7.0) tem o campo; a documentação da Orders só o mostra no Checkout Pro, e o teste de rede confere no sandbox |
| 3DS (cartão, D-0039) | `config.online.transaction_security` com `validation: on_fraud_risk` (o desafio só quando o Mercado Pago vê risco; sem o campo, o padrão é `never`) e `liability_shift: required` (o único aceito com o 3DS), e `capture_mode: automatic_async`. Com o desafio, a order vem `action_required`/`pending_challenge` e a página do banco em `transactions.payments[0].payment_method.transaction_security.url`; a loja só a aceita se for https de `mercadopago.com`, `.com.br` ou `.com.ar`, sem usuário nem porta (`challengeUrl` em `src/lib/checkout/challenge.ts`), e a manda à tela (`desafio.url`). O prazo da cliente está nos [prazos](../03-arquitetura/fluxos/pedido-e-pagamento.md#prazos); a página avisa o fim por `postMessage` (`status: COMPLETE`), mas o status da order não muda na hora: quem decide é a leitura da order. Recusa: `failed`/`cc_rejected_3ds_challenge`. O vencimento a documentação dá de 3 jeitos (`canceled`/`expired`, `failed`/`3ds_challenge_expired` e `expired`): a tradução trata os 3, e a tela mostra nos 3 e na recusa o mesmo texto (`autenticacao`, D-0054). |
| Itens, comprador, entrega, nome na fatura | Dados de apoio ao antifraude; os itens só vão quando somam o total (no Pix com desconto, não somam) |

Tempo e repetição: até 3 chamadas de 7 s, com 1 s e 2 s de espera, teto de 25 s; quem repete é o SDK, sempre com a mesma chave e o mesmo corpo. Ler e buscar: uma repetição, teto de 21 s (cabe nos 22 s que o Mercado Pago dá ao webhook: os outros Pix do carrinho são cancelados pela fila, depois da resposta). Cancelar: chave de idempotência nova a cada chamada, sem repetição, 10 s; quem chama lê a order de novo. Ler a conta: sem repetição, 8 s. Os números estão em `client.ts`.

A leitura de uma order guarda também as parcelas, o total pago (`total_paid_amount`, com juros, se houver; nunca o `paid_amount` do pagamento) e a última mudança (`last_updated_date`, que a tradução chama `date_last_updated`). A API de Orders não tem `date_approved`: a hora da aprovação gravada na tentativa é essa última mudança, lida quando a loja liquida a order aprovada.

A busca pela referência usa uma janela de 1 dia antes a 29 dias depois da criação da tentativa (a API aceita no máximo 30 dias).

Cartão recusado: o Mercado Pago cria a order e responde HTTP 402. O SDK descarta o corpo dessa resposta (o id da order e o motivo), então `client.ts` repete a mesma chamada uma vez por `fetch` direto, com a mesma chave, para lê-lo (`readRefusal`, dentro do que sobra dos 25 s). Sem conseguir ler, segue o erro 402 sem o motivo.

## Webhook

| Item | Valor |
| --- | --- |
| Endereço | `POST /api/payments/mercadopago/webhooks` |
| Eventos a marcar no painel do Mercado Pago | "Order (Mercado Pago)" (`type=order`), "Contestações" (`topic_chargebacks_wh`, ou o corpo `order.charged_back`), "Alertas de fraude" (`stop_delivery_op_wh`) e "Reclamações" (`claim`, `topic_claims_integration_wh`). Cada um com a sua tarefa ou e-mail ([estorno e contestação](../03-arquitetura/fluxos/pedido-e-pagamento.md#estorno-e-contestação)). Outro evento: 200 e ignorado, com o tipo no log (nível aviso) só se é um que o Mercado Pago documenta (`KNOWN_TYPES` em `src/payments/mercadopago/notice.ts`); senão, "desconhecido": o tipo vem fora da assinatura |
| Entrega repetida | A mesma assinatura (`v1`) de novo em 10 min: 200 `repeated`, sem ler nada (`webhookSeen`, na tabela dos limites). A entrega que respondeu 500, ou que quebrou no meio, não conta como vista. O reenvio do Mercado Pago vem 15 min depois, quando a assinatura do 1º envio já venceu: tem de vir com outra, e passa |
| Aviso opcional | Vai para a fila antes do 200: o alerta de fraude uma vez por número do alerta e do pagamento, a reclamação uma vez por número; a contestação, a cada aviso (a leitura dos casos avisa o dono uma vez por caso). A fila que não grava responde 500. Sem o id que ele precisa: 400, com erro no log. Na contestação vale o `ORD…` do endereço, que é o assinado; sem ele no formato, o do corpo |
| Assinatura | HMAC do `x-signature`, conferido pelo `WebhookSignatureValidator` do SDK, com o id em minúsculas (o Mercado Pago assina assim), com um `ts` e um `v1` só. Medida no painel de teste em 02/01/2027 nos 3 avisos opcionais: assinados como os de order |
| Anti-replay | Um só `ts` no cabeçalho, dentro de 5 min (aceita segundos ou milissegundos) |
| Resposta | 200 para tudo que não deve ser reenviado (evento ignorado, order inexistente, entrega repetida); 400 aviso sem o id (com erro no log, nunca 200 calado); 401 assinatura ruim ou vencida (no log, 1 linha a cada 10 min por servidor, com quantas chegaram: `BAD_SIGNATURE_LOG_MS`); 500 só quando vale o Mercado Pago tentar de novo; 503 sem a chave |

O webhook nunca usa o status do corpo: lê a order na API e chama `settlePayment`. No estorno ou na contestação de uma compra com dinheiro sem pedido, chama depois `confirmHeldRefund`, que lê os outros pagamentos dela: só aí a resposta pode passar dos 22 s (P-2096). A order lida vale se o id dela é o pedido, sem diferenciar maiúsculas (`theOrder` em `client.ts`). Valores da order são lidos em centavos exatos: casas além da 2ª só se forem zeros ("36.050" vale R$ 36,05; "36.051" não é valor, e a conferência reprova); moeda diferente de BRL também reprova (`amountMatches` em `settle.ts`): o aprovado não vira pedido, a tentativa ganha a marca `valor diferente` e o dono é avisado ([a liquidação](../03-arquitetura/fluxos/pedido-e-pagamento.md#a-liquidação-de-um-aprovado)).

Fora da API de Orders, a loja lê só duas coisas, por `fetch` direto, com prazo de 10 s, Zod e o "não sei" separado do "não existe" (`src/payments/mercadopago/disputes.ts`): o pagamento no formato antigo, `GET /v1/payments/{id}`, do número que o alerta de fraude traz, para chegar à referência da tentativa; e o caso de contestação, `GET /v1/chargebacks/{id}`, com o `X-Caller-Id` (o id da conta, lido uma vez em `GET /users/me` e guardado por servidor), que o SDK 3.7.0 não manda.

No desenvolvimento, o webhook só chega com um túnel público até a máquina. O dev e os testes usam a mesma conta de teste: o dev pode receber avisos de pagamentos criados pelos testes, e o log mostra "sem tentativa livre: ignorado" ou, se o pagamento está aprovado, o erro "Pagamento aprovado sem pedido: conferir e reembolsar", sem e-mail.

## Reembolso parcial e inteiro

Lido na documentação oficial em 26/12/2026; os 2 primeiros, também medidos no sandbox em 11/12/2026 (P-1122; o inteiro traz `refunded_amount` no pagamento e a lista `transactions.refunds`). Quem traduz é o `fromOrder`.

| A order diz | Onde está escrito | Para a loja |
| --- | --- | --- |
| `refunded` / `refunded` | "Status da order": o valor voltou inteiro | Reembolso inteiro |
| `processed` / `partially_refunded` | "Status da order" e "Status da transação" | Aprovado com parte devolvida |
| `processed` / `refunded` | O exemplo da resposta de `POST /v1/orders/{id}/refund` com valor (a página não explica o par) | O mesmo |
| `refunded`, com `partially_refunded` na order ou no pagamento | Em lugar nenhum | O mesmo: na dúvida, o resto segue com a loja |

A documentação não diz como a order fica depois de vários reembolsos parciais que somam o total. Medido no cartão em 26/12/2026 (R$ 100,00 em 1x e em 3x, 40 + 60; R$ 87,40, 30 + o resto), na leitura da order: `processed`/`partially_refunded` depois da 1ª parte, `refunded`/`refunded` depois da 2ª (esta, também na busca), com `refunded_amount` igual ao total. No Pix, no mesmo dia (R$ 100,00, 40 + 60; R$ 90,00, 40 + 50; R$ 87,40, 30 + o resto; R$ 50,00 de uma vez), igual. A 2ª parte pode ficar alguns segundos em `processing` na lista de reembolsos: até ela terminar, a order segue parcial e a loja segue barrando.

## Comportamento conferido no sandbox

O que a documentação não diz ou diz diferente, e a regra que ficou no código. As medidas (datas, quantidades, cartões) estão no [histórico](../historico/roadmap-historico.md), etapa 11.

| Assunto | Regra |
| --- | --- |
| Assinatura | O Mercado Pago assina com o id em minúsculas: a conferência também usa minúsculas |
| Reenvio do aviso | Resposta 500: ele reenvia em menos de 1 s, com o mesmo `ts`, e depois cerca de 17 min e 35 min, cada uma com `ts` novo; a janela de 5 min aceita os reenvios. Resposta 200: não reenvia. O `x-request-id` muda a cada entrega e não serve para tirar duplicata; `X-Retry` não vem |
| Formato do aviso | Query com `data.id`, `type=order` e `data.external_reference`; corpo com `action` (`order.processed`, `order.failed`, `order.action_required`, `order.canceled`), `type`, `live_mode` e um resumo da order em `data`. O webhook lê a order na API, nunca o corpo |
| Pix cancelado durante a aprovação | Ora o cancelamento recusa (409) e a order termina paga; ora responde 200 com `in_review`, que fica sem aviso por mais de 30 min. `in_review` não está na lista de status da documentação: a tradução o trata como em análise (`in_process`, `STORE_STATUS`), e a conferência periódica acompanha o caso |
| Pix pendente cancelado | Vem `canceled`, com `status_detail` `canceled_transaction` (fora da lista da documentação) e aviso `order.canceled`. A tradução lê o status, não esse motivo: `canceled` vira cancelado; só o motivo `expired` vira vencido |
| Pix pago depois de cancelado | Não deu para testar (o sandbox não deixa). Coberto pela regra da D-0045 e pela conferência |
| 3DS `on_fraud_risk` | O desafio nunca apareceu no sandbox: a tela dele é testada com a resposta da documentação (`action_required`, `pending_challenge`, URL em `transaction_security`). Antes do lançamento: conferir se o 3DS precisa ser liberado na conta e ver um desafio de verdade (P-2425) |
| Limites de valor | A documentação da Orders não dá mínimo nem máximo, e o sandbox aceita centavos. Sem mínimo próprio (D-0048); a produção é conferida na compra real |
| Parcelas | Até 3x, sem juros (a loja paga); de 4x em diante, com juros. O valor pago é o `total_paid_amount` da order, nunca o `paid_amount` do pagamento, que pode vir 1 centavo menor |
| Valor da parcela | O Mercado Pago arredonda para o centavo mais próximo, no formulário do cartão e na API de parcelas (R$ 32,90 em 3x = R$ 10,97). O meio centavo em 2x segue a conta em reais com fração binária (`Math.round((reais / parcelas) * 100)`). A vitrine mostra a mesma parcela (`installmentPlan`, decisão do dono, D-0063). A documentação não diz qual parcela leva a sobra; o Visa de teste só recebeu 1x (P-2428) |
| Pix criado sem código (P-1106) | A criação pode ficar assíncrona: a order nasce `processing`/`in_process`, "sem informações", e o código chega depois (leitura `GET /v1/orders/{id}` ou aviso `order`). Raro e sem tempo medido: tratado pelo lado seguro. A tradução separa o caso da análise (`pixAwaitingCode`, em `orderMapping.ts`); a tela espera o código (estado `gerando`), o pagamento novo recebe 409 `pix_gerando`, e a fila e a conferência o acompanham ([pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md)) |
| Status Screen Brick | A documentação pede o id da API de Payments; a da Orders não cita o Brick, e os ids da order não são numéricos. Não testado no navegador: fica a tela própria da D-0010 |

## Respostas sem o suporte

Nada vai ao suporte do Mercado Pago (D-0116): a dúvida se responde pela documentação oficial e por fontes públicas. Estas são as respostas às perguntas dos avisos opcionais, lidas em 02/01/2027. O que ficou sem resposta se confere na 1ª compra real (P-2434).

- **Alerta de fraude** (`stop_delivery_op_wh`): o aviso traz `data.payment_id` e `data.merchant_order`, números ([notificações opcionais](https://www.mercadopago.com.ar/developers/en/docs/checkout-api-orders/optional-notifications.md)). A documentação da API de Orders copia o exemplo antigo e não diz se o `payment_id` é o de `GET /v1/payments/{id}`; o "Obter order" não tem esse número ([Obter order](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/get-order/get)). Por isso a loja procura pelo número e, sem achar, manda o e-mail com os números. Sobre Pix, nada.
- **Assinatura:** a mesma chave e o mesmo cálculo dos outros avisos, com o `data.id` do endereço ([notificações opcionais](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/optional-notifications); "idêntico entre as duas APIs", no [guia de migração](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/resources/migrate-payments-to-orders)).
- **Contestação, o número:** o `data.id` é a order (`ORD…`), e o `case_id` vem em `chargebacks[]` ([notificações de contestações](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/chargebacks/notifications)).
- **Contestação, o resultado:** vem depois da análise da bandeira e do banco, em até 6 meses, e não da revisão das provas; no fim, `coverage_applied` verdadeiro é a favor do vendedor ([gerenciar contestações](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/chargebacks/management)). O fim aparece como `settled` (contra o vendedor) ou `reimbursed` (a favor) ([status da transação](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/status/transaction-status); [Checkout Pro, Argentina](https://omega.mercadopago.com.ar/developers/es/docs/checkout-pro/chargebacks/manage)). Só o [status da order](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/status/order-status) diz o contrário de `reimbursed`: por isso a loja pede os dois sinais juntos ([estorno e contestação](../03-arquitetura/fluxos/pedido-e-pagamento.md#estorno-e-contestação)). As provas vão uma vez por caso, até 10 arquivos e 10 MB, na API ([gerenciar](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/chargebacks/manage)).
- **Reclamação:** a [Compra Garantida](https://www.mercadopago.com.br/compragarantida/negocios) não cobre quem paga sem entrar na conta do Mercado Pago nem o Pix, o caso das compras da loja; é ela que fala em resposta "em até 3 dias úteis". A reclamação pode chegar assim mesmo. Pelo guia de migração, o `in_mediation` antigo vira `charged_back` com `in_process` na order: uma reclamação em mediação pode parecer contestação sem caso (não confirmado).

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/mercadopago-client.int.spec.ts` | Repetições, tetos de tempo, erros do cliente |
| `tests/int/mercadopago-order-mapping.int.spec.ts` | Tradução Orders ↔ loja |
| `tests/int/mercadopago-webhook.int.spec.ts` | Assinatura, anti-replay, respostas |
| `tests/int/mercadopago-initiate-<assunto>.int.spec.ts` (preparo comum em `tests/helpers/mercadopagoInitiate.ts`) | O `initiate` de ponta a ponta com o Mercado Pago falso, um arquivo por assunto: `create` (a criação), `retry` (nova tentativa no mesmo carrinho), `old-pix` (Pix antigo cancelado), `inputs` (o que a tela manda, o que vai ao MP e a conta do MP), `attempt` (a tentativa em curso e a corrida na criação), `card` (teto de recusas e 3DS), `guard` (limite, login e teto do corpo), `database` (o banco falha no meio) e `held-money` (dinheiro sem pedido) |
| `tests/int/mercadopago-secrets.int.spec.ts` | Segredos fora do navegador e dos logs |
| `tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts` (`pnpm test:net`) | Chamadas reais à conta de teste e o formulário do cartão |
| `tests/sandbox/compra.sandbox.spec.ts` (`pnpm test:sandbox`) | A compra inteira na loja, no navegador do computador (Chromium e Firefox) e do celular: Brick real, order na conta de teste, aviso assinado ao webhook (repetido), pedido, estoque e Confirmação; o aviso perdido resolvido pela conferência periódica |

## Ao mudar a integração

Mudança aqui é mudança de pagamento: antes do commit, as revisões de pagamento do [Pronto](../07-qualidade/pronto.md) (seção Revisões). Ler a documentação atual do Mercado Pago antes: a API de Orders muda.
