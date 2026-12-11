# Turnstile (Cloudflare)

> Objetivo: dizer como a loja barra robô no pagamento. · Ler antes de: mexer em `src/lib/turnstile.ts`, em `src/components/Checkout/useTurnstile.ts` ou nas chaves do Turnstile. · Fonte de verdade de: a integração.
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

## Onde entra

Só no pagamento. A tela de Pagamento carrega o widget e manda o token junto com o pedido de pagamento; o servidor confere o token antes de ler o carrinho e de falar com o Mercado Pago. Robô recusado não gasta nada além disso (ver [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md)).

| Peça | Onde |
| --- | --- |
| Widget no navegador (`https://challenges.cloudflare.com/turnstile/v0/api.js`, modo explícito) | `src/components/Checkout/useTurnstile.ts` |
| Conferência no servidor (`siteverify`) | `verifyTurnstile` em `src/lib/turnstile.ts` |
| Chamada | No `initiate`, logo depois da conta (só confere a dona do carrinho, compra só com conta) e da validação do corpo, antes de calcular o valor, cotar o frete e falar com o Mercado Pago (`src/payments/mercadopago/initiatePayment.ts`) |
| IP enviado à Cloudflare (opcional) | `clientAddress` em `src/lib/rateLimit/clientIp.ts`: o cabeçalho de `TRUSTED_IP_HEADER` (obrigatório em produção); sem a variável, fora de produção, o último item do `x-forwarded-for` |

## Regra da conferência

Só `success: true` passa. Recusa, resposta estranha, rede fora ou 5 s sem resposta dão "não" (segurança antes de disponibilidade); o cliente vê 403 com código `turnstile`.

| Recusa | Log |
| --- | --- |
| Só `timeout-or-duplicate` (token vencido ou repetido: vem do visitante) | Aviso |
| Qualquer outro código, ou nenhum | Erro (segredo errado, widget trocado, problema da Cloudflare) |

Token e segredo nunca vão para log; dos códigos, só os que têm o formato da Cloudflare.

## Chaves

| Variável | Onde vive | Fora de produção | Em produção |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Navegador | Ausente = chave de teste da Cloudflare | Obrigatória |
| `TURNSTILE_SECRET_KEY` | Só servidor | Ausente = segredo de teste | Obrigatório |

As chaves de teste da Cloudflare (`TURNSTILE_TEST_SITE_KEY`, `TURNSTILE_TEST_SECRET_KEY`) sempre passam. Produção com chave de teste sobe com um aviso, porque o build local e o `test:perf` rodam em modo de produção com elas (`checkTurnstileAtStartup`). As chaves reais entram no lançamento ([lançamento](../02-planejamento/lancamento.md)).

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/turnstile.int.spec.ts` | Conferência, tempos, logs, chaves |
| `tests/int/checkout-secrets.int.spec.ts` | Segredo fora do navegador e dos logs |

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| O CSP precisa liberar `challenges.cloudflare.com` | P-1704 em [pendências](../02-planejamento/pendencias.md) |
