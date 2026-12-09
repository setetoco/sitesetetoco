# Mercado Pago

> Objetivo: dizer como a loja fala com o Mercado Pago: API, chaves, webhook e testes. · Ler antes de: mexer em `src/payments/mercadopago/`, nas telas de pagamento ou nas chaves do Mercado Pago. · Fonte de verdade de: a integração; o fluxo da compra está em [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md).
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

## O que usamos

| Peça | Detalhe | Onde |
| --- | --- | --- |
| API | Orders (`https://api.mercadopago.com/v1/orders`), desde 05/12/2026; antes, Payments | `src/payments/mercadopago/client.ts` |
| SDK do servidor | `mercadopago` (cliente `Order`): criar, ler, cancelar, buscar pela referência | `mercadoPagoGateway` |
| Formulário do cartão | SDK do navegador (`https://sdk.mercadopago.com/js/v2`), que gera o token do cartão | `src/components/Checkout/useMercadoPago.ts` |
| Identificação do aparelho | Script `https://www.mercadopago.com/v2/security.js`; vai como `X-Meli-Session-Id` | `src/components/Checkout/useDeviceId.ts` |
| Meios | Pix e cartão de crédito (até 3x sem juros) | `src/lib/payment.ts` |

O resto da loja fala os status da API de Payments (`approved`, `pending`, `rejected`…). Só `src/payments/mercadopago/orderMapping.ts` conhece os da Orders e traduz nos dois sentidos (`fromOrder`, `toOrderBody`, `fromRefusalBody`).

## Chaves

| Variável | Onde vive | Para quê |
| --- | --- | --- |
| `MERCADOPAGO_ACCESS_TOKEN` | Só no servidor | Todas as chamadas à API. Ausente: o pagamento responde 503 "Pagamento indisponível no momento." |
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
| Itens, comprador, entrega, nome na fatura | Dados de apoio ao antifraude; os itens só vão quando somam o total (no Pix com desconto, não somam) |

Tempo e repetição: até 3 chamadas de 7 s, com 1 s e 2 s de espera, teto de 25 s; quem repete é o SDK, sempre com a mesma chave e o mesmo corpo. Ler e buscar: uma repetição, teto de 21 s (cabe nos 22 s que o Mercado Pago dá ao webhook). Cancelar: sem repetição, 10 s. Os números estão em `client.ts`.

A busca pela referência usa uma janela de 1 dia antes a 29 dias depois da criação da tentativa (a API aceita no máximo 30 dias).

Cartão recusado: o Mercado Pago cria a order e responde HTTP 402. O SDK descarta o corpo dessa resposta (o id da order e o motivo), então `client.ts` repete a mesma chamada uma vez por `fetch` direto, com a mesma chave, para lê-lo (`readRefusal`, dentro do que sobra dos 25 s). Sem conseguir ler, segue o erro 402 sem o motivo.

## Webhook

| Item | Valor |
| --- | --- |
| Endereço | `POST /api/payments/mercadopago/webhooks` |
| Evento a marcar no painel do Mercado Pago | "Order (Mercado Pago)" (`type=order`) |
| Assinatura | HMAC do `x-signature`, conferido pelo `WebhookSignatureValidator` do SDK, com o id em minúsculas (o Mercado Pago assina assim) |
| Anti-replay | Um só `ts` no cabeçalho, dentro de 5 min (aceita segundos ou milissegundos) |
| Resposta | 200 para tudo que não deve ser reenviado (evento ignorado, order inexistente); 401 assinatura ruim ou vencida; 500 só quando vale o Mercado Pago tentar de novo; 503 sem a chave |

O webhook nunca usa o status do corpo: lê a order na API e chama `settlePayment`.

No desenvolvimento, o webhook só chega com um túnel público até a máquina. O dev e os testes usam a mesma conta de teste: o dev pode receber avisos de pagamentos criados pelos testes, e o log mostra "sem tentativa livre: ignorado".

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/mercadopago-client.int.spec.ts` | Repetições, tetos de tempo, erros do cliente |
| `tests/int/mercadopago-order-mapping.int.spec.ts` | Tradução Orders ↔ loja |
| `tests/int/mercadopago-webhook.int.spec.ts` | Assinatura, anti-replay, respostas |
| `tests/int/mercadopago-initiate.int.spec.ts` | O `initiate` de ponta a ponta com o Mercado Pago falso |
| `tests/int/mercadopago-secrets.int.spec.ts` | Segredos fora do navegador e dos logs |
| `tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts` (`pnpm test:net`) | Chamadas reais à conta de teste e o formulário do cartão |

## Ao mudar a integração

Mudança aqui é mudança de pagamento: antes do commit, as revisões de pagamento do [Pronto](../07-qualidade/pronto.md) (seção Revisões). Ler a documentação atual do Mercado Pago antes: a API de Orders muda.
