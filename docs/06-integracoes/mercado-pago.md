# Mercado Pago

> Objetivo: dizer como a loja fala com o Mercado Pago: API, chaves, webhook e testes. · Ler antes de: mexer em `src/payments/mercadopago/`, nas telas de pagamento ou nas chaves do Mercado Pago. · Fonte de verdade de: a integração; o fluxo da compra está em [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md).
> Conferido contra o código em: 2026-12-23, commit 03f5385.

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
| `MERCADOPAGO_ACCESS_TOKEN` | Só no servidor | Todas as chamadas à API. Ausente: o pagamento responde 503 "Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos." (`pagamento_indisponivel`). Na loja no ar, a conta dona dele é conferida antes do 1º pagamento de cada servidor (`GET /users/me`, `src/payments/mercadopago/account.ts`): a conta de teste traz a marca `test_user` (medida em 05/12/2026); com ela, sem o id, de fora do Brasil (`site_id` diferente de `MLB`) ou sem resposta, o pagamento fica indisponível, com o aviso `mp-conta` ao dono; a falha vale 1 min, e o pagamento seguinte lê de novo. A resposta traz dados pessoais da conta: nunca vai ao log |
| `MERCADOPAGO_WEBHOOK_SECRET` | Só no servidor | Conferir a assinatura do webhook. Ausente: o webhook responde 503 |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | Navegador | SDK do cartão. Em produção é obrigatória na subida; fora dela, ausente deixa o cartão sem carregar e o Pix segue |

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
| 3DS (cartão, D-0039) | `config.online.transaction_security` com `validation: on_fraud_risk` (o desafio só quando o Mercado Pago vê risco; sem o campo, o padrão é `never`) e `liability_shift: required` (o único aceito com o 3DS), e `capture_mode: automatic_async`. Com o desafio, a order vem `action_required`/`pending_challenge` e a página do banco em `transactions.payments[0].payment_method.transaction_security.url`; a loja só a aceita se for https de `mercadopago.com`, `.com.br` ou `.com.ar`, sem usuário nem porta (`challengeUrl` em `src/lib/checkout/challenge.ts`), e a manda à tela (`desafio.url`). A cliente tem 40 min; a página avisa o fim por `postMessage` (`status: COMPLETE`), mas o status da order não muda na hora: quem decide é a leitura da order. Recusa: `failed`/`cc_rejected_3ds_challenge`. O vencimento a documentação dá de 3 jeitos (`canceled`/`expired`, `failed`/`3ds_challenge_expired` e `expired`): a tradução trata os 3, e a tela mostra nos 3 e na recusa o mesmo texto (`autenticacao`, D-0054). |
| Itens, comprador, entrega, nome na fatura | Dados de apoio ao antifraude; os itens só vão quando somam o total (no Pix com desconto, não somam) |

Tempo e repetição: até 3 chamadas de 7 s, com 1 s e 2 s de espera, teto de 25 s; quem repete é o SDK, sempre com a mesma chave e o mesmo corpo. Ler e buscar: uma repetição, teto de 21 s (cabe nos 22 s que o Mercado Pago dá ao webhook: os outros Pix do carrinho são cancelados pela fila, depois da resposta). Cancelar: sem repetição, 10 s. Ler a conta: sem repetição, 8 s. Os números estão em `client.ts`.

A leitura de uma order guarda também as parcelas, o total pago (`total_paid_amount`, com juros, se houver; nunca o `paid_amount` do pagamento) e a última mudança (`last_updated_date`, que a tradução chama `date_last_updated`). A API de Orders não tem `date_approved`: a hora da aprovação gravada na tentativa é essa última mudança, lida quando a loja liquida a order aprovada.

A busca pela referência usa uma janela de 1 dia antes a 29 dias depois da criação da tentativa (a API aceita no máximo 30 dias).

Cartão recusado: o Mercado Pago cria a order e responde HTTP 402. O SDK descarta o corpo dessa resposta (o id da order e o motivo), então `client.ts` repete a mesma chamada uma vez por `fetch` direto, com a mesma chave, para lê-lo (`readRefusal`, dentro do que sobra dos 25 s). Sem conseguir ler, segue o erro 402 sem o motivo.

## Webhook

| Item | Valor |
| --- | --- |
| Endereço | `POST /api/payments/mercadopago/webhooks` |
| Evento a marcar no painel do Mercado Pago | "Order (Mercado Pago)" (`type=order`) |
| Assinatura | HMAC do `x-signature`, conferido pelo `WebhookSignatureValidator` do SDK, com o id em minúsculas (o Mercado Pago assina assim) |
| Anti-replay | Um só `ts` no cabeçalho, dentro de 5 min (aceita segundos ou milissegundos) |
| Resposta | 200 para tudo que não deve ser reenviado (evento ignorado, order inexistente); 400 aviso de order sem o id (com erro no log, nunca 200 calado); 401 assinatura ruim ou vencida (no log, 1 linha a cada 10 min por servidor, com quantas chegaram: `BAD_SIGNATURE_LOG_MS`); 500 só quando vale o Mercado Pago tentar de novo; 503 sem a chave |

O webhook nunca usa o status do corpo: lê a order na API e chama `settlePayment`. A order lida vale se o id dela é o pedido, sem diferenciar maiúsculas (`theOrder` em `client.ts`). Valores da order são lidos em centavos exatos: casas além da 2ª só se forem zeros ("36.050" vale R$ 36,05; "36.051" não é valor, e a conferência reprova); moeda diferente de BRL também reprova (`amountMatches` em `settle.ts`): o aprovado não vira pedido, a tentativa ganha a marca `valor diferente` e o dono é avisado ([a liquidação](../03-arquitetura/fluxos/pedido-e-pagamento.md#a-liquidação-de-um-aprovado)).

No desenvolvimento, o webhook só chega com um túnel público até a máquina. O dev e os testes usam a mesma conta de teste: o dev pode receber avisos de pagamentos criados pelos testes, e o log mostra "sem tentativa livre: ignorado".

## Comportamento conferido no sandbox (11/12/2026)

Teste com avisos reais chegando por túnel ao PC do dono (P-1147), contra a conta de teste e a API de Orders, sem o código da loja no meio. O que a documentação não dizia ou dizia diferente:

| Assunto | O que o sandbox mostrou | Consequência para o código |
| --- | --- | --- |
| Assinatura | 37 de 37 avisos conferem com o id em minúsculas, nenhum com o id cru | Confirma a regra do webhook |
| Reenvio | Resposta 500: nova entrega em menos de 1 s, com o mesmo `ts`; depois, cerca de 17 min e 35 min, cada uma com `ts` novo (a hora do envio, em segundos). `X-Retry` nunca veio. Resposta 200: um aviso só | A janela de 5 min aceita os reenvios. O `x-request-id` muda a cada entrega e não serve para tirar duplicata |
| Formato do aviso | Query com `data.id`, `type=order` e `data.external_reference`. Corpo com `action` (`order.processed`, `order.failed`, `order.action_required`, `order.canceled`), `type`, `live_mode` e um resumo da order em `data` | O webhook continua lendo a order na API, nunca o corpo |
| Pix cancelado durante a aprovação | Ora o cancelamento recusa (409) e a order termina paga; ora o cancelamento responde 200 com `in_review`, e a order fica em `in_review` sem aviso (mais de 30 min) | `in_review` não está na lista de status da documentação: a tradução o trata como em análise (`in_process`, `STORE_STATUS`), e a conferência periódica acompanha o caso |
| Pix pendente cancelado | `canceled`, com `status_detail` `canceled_transaction` (fora da lista da documentação) e aviso `order.canceled` | A tradução lê o status, não esse motivo: `canceled` vira cancelado; só o motivo `expired` vira vencido |
| Pix pago depois de cancelado | Não deu para testar: o sandbox não deixa pagar depois, e a simulação de status recusa a aplicação | Coberto pela regra da D-0045 e pela conferência |
| 3DS `on_fraud_risk` | Titular `APRO-CHOK` aprovou direto, sem desafio; `OTHE-CHNO` recusou (402, `rejected_by_issuer`). O desafio não apareceu com o cartão Master de teste. De novo em 15/12/2026, com `capture_mode: automatic_async`, Master e Visa: nenhum desafio (`transaction_security` volta sem `url`); outros cartões de teste deram 422 sem order | A tela do desafio é testada com a resposta da documentação (`action_required`, `pending_challenge`, URL em `transaction_security`). Antes do lançamento: conferir se o 3DS precisa ser liberado na conta e ver um desafio de verdade (P-2425) |
| Limites de valor | A documentação da Orders não dá mínimo nem máximo; o sandbox aceitou cartão de R$ 0,50 e Pix de R$ 0,01 | Sem mínimo próprio (D-0048); a produção é conferida na compra real |
| Parcelas | R$ 100,00 em 3x: parcela R$ 33,33, sem juros (a loja paga); `total_paid_amount` da order 100,00, mas `paid_amount` do pagamento 99,99. De 4x em diante, com juros | O valor pago é o `total_paid_amount` da order, nunca o `paid_amount` do pagamento |
| Valor da parcela (15/12/2026) | `GET /v1/payment_methods/installments` e o formulário do cartão arredondam a parcela para o centavo mais próximo: R$ 32,90 em 3x = R$ 10,97; R$ 57,80 em 3x = R$ 19,27; R$ 10,01 em 2x = R$ 5,01 (`total_amount` sempre o valor da compra). O meio centavo em 2x vai para cima em 8 de 9 valores; R$ 10,03 dá R$ 5,01 (a conta em reais com fração binária: `Math.round((reais / parcelas) * 100)` bate nos 44 medidos). A documentação não diz qual parcela leva a sobra. O Visa de teste só recebeu 1x; o Mastercard, as 3 | A vitrine mostra a mesma parcela (`installmentPlan`, decisão do dono); o Visa: P-2428 |
| Pix criado sem código (17/12/2026, P-1106) | A documentação do Pix da Orders diz que a criação pode ficar assíncrona: a order nasce `processing`/`in_process`, "sem informações", e o código chega depois (leitura `GET /v1/orders/{id}` ou aviso `order`). Visto 1 vez numa compra do `test:sandbox`. Medido no PC com um script avulso, corpo mínimo e sem a sessão do aparelho: 0 em 80 Pix (50 do comprador `APRO`), todos `action_required`/`waiting_transfer` com o código, criação de 1,3 a 1,9 s; o `APRO` pago em até 15 s em 35 de 40 | Raro e sem tempo medido: tratado pelo lado seguro. A tradução separa o caso da análise (`pixAwaitingCode`, em `orderMapping.ts`); a tela espera o código (estado `gerando`), o pagamento novo recebe 409 `pix_gerando`, e a fila e a conferência o acompanham ([pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md)) |
| Status Screen Brick | A documentação pede o id da API de Payments; a da Orders não cita o Brick, e os ids da order não são numéricos. Não testado no navegador | Fica a tela própria da D-0010 |

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/mercadopago-client.int.spec.ts` | Repetições, tetos de tempo, erros do cliente |
| `tests/int/mercadopago-order-mapping.int.spec.ts` | Tradução Orders ↔ loja |
| `tests/int/mercadopago-webhook.int.spec.ts` | Assinatura, anti-replay, respostas |
| `tests/int/mercadopago-initiate-<assunto>.int.spec.ts` (preparo comum em `tests/helpers/mercadopagoInitiate.ts`) | O `initiate` de ponta a ponta com o Mercado Pago falso, um arquivo por assunto: `create` (a criação), `retry` (nova tentativa no mesmo carrinho), `old-pix` (Pix antigo cancelado), `inputs` (o que a tela manda, o que vai ao MP e a conta do MP), `attempt` (a tentativa em curso e a corrida na criação), `card` (teto de recusas e 3DS), `guard` (limite, login e teto do corpo) |
| `tests/int/mercadopago-secrets.int.spec.ts` | Segredos fora do navegador e dos logs |
| `tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts` (`pnpm test:net`) | Chamadas reais à conta de teste e o formulário do cartão |
| `tests/sandbox/compra.sandbox.spec.ts` (`pnpm test:sandbox`) | A compra inteira na loja, no navegador do computador (Chromium e Firefox) e do celular: Brick real, order na conta de teste, aviso assinado ao webhook (repetido), pedido, estoque e Confirmação; o aviso perdido resolvido pela conferência periódica |

## Ao mudar a integração

Mudança aqui é mudança de pagamento: antes do commit, as revisões de pagamento do [Pronto](../07-qualidade/pronto.md) (seção Revisões). Ler a documentação atual do Mercado Pago antes: a API de Orders muda.
