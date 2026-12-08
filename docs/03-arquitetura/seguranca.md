# Segurança

> Objetivo: listar o que protege a loja hoje e o que ainda falta. · Ler antes de: mexer em pagamento, login, rota, endpoint, cabeçalho, log ou variável de ambiente. · Fonte de verdade de: o mapa das proteções; cada uma tem prova no código ou num teste citado.
> Conferido contra o código em: 2026-12-07, commit d7e1eb7.

## Segredos

| Regra | Como é garantida |
| --- | --- |
| Segredos só no arquivo de ambiente local, nunca no repositório | `.gitignore`; `.env.example` traz só os nomes (`tests/int/checkout-secrets.int.spec.ts`) |
| Nenhum segredo no navegador | Testes que seguem os imports: `tests/int/mercadopago-secrets.int.spec.ts`, `tests/int/shipping-secrets.int.spec.ts`, `tests/int/checkout-secrets.int.spec.ts` |
| Só três valores públicos vão ao navegador | A chave pública do Mercado Pago, a chave do site do Turnstile e o nome da nuvem do Cloudinary (`NEXT_PUBLIC_*`) |
| Nenhum segredo em log; erro só pelos campos seguros | `safeErrorFields` em `src/lib/safeErrorFields.ts`; mesmos testes |
| Variável faltando para a subida, com o nome e nunca o valor | Ver "Conferências na subida" em [visão geral](visao-geral.md) |
| `PAYLOAD_SECRET` vazio | O Payload não sobe ("missing secret key") |

## Dado pessoal

| Regra | Como é garantida |
| --- | --- |
| CPF, e-mail, telefone, endereço e a referência da tentativa nunca vão para log | `tests/int/checkout-secrets.int.spec.ts`; `tests/int/order-access-logs.int.spec.ts` |
| CPF só o admin lê | `contactFields` em `src/fields/checkoutData.ts` |
| CEP do cliente fora dos logs do frete | `src/lib/shipping/melhorEnvio.ts`, `src/lib/shipping/viaCep.ts` |
| Estado da compra e Confirmação mostram só primeiro nome e cidade/UF | `src/lib/checkout/status.ts` |

## Pagamento

| Proteção | Onde |
| --- | --- |
| Valor sempre do banco; o navegador não confirma | [Pedido e pagamento](fluxos/pedido-e-pagamento.md) |
| Webhook: assinatura HMAC conferida pelo SDK, `ts` dentro de 5 min e um só, pagamento lido de novo na API | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |
| Anti-robô antes de ler o carrinho e de falar com o Mercado Pago | `verifyTurnstile` em `src/lib/turnstile.ts`, chamado no `initiate` |
| Corpo do `initiate` com teto de 16 KB | `capInitiateBody` em `src/payments/mercadopago/initiateBodyCap.ts` |
| Corpo validado com Zod e tetos de tamanho por campo | `inputSchema` em `src/payments/mercadopago/initiatePayment.ts` |
| Segredo do carrinho no cabeçalho, não na URL | `cartSecretFromHeader`; patch do plugin |

## Acesso

Ver [controle de acesso](controle-de-acesso.md). Rotas internas:

| Rota | Guarda |
| --- | --- |
| `POST /next/seed` | 403 em produção; fora dela, só admin logado |
| `GET /next/preview` | `PREVIEW_SECRET` e admin logado |

## Dependências

| Regra | Onde |
| --- | --- |
| Pacote novo só com 7 dias de publicado | `minimumReleaseAge` em `pnpm-workspace.yaml`; teste `tests/int/pnpm-release-age.int.spec.ts` |
| Patch no plugin de e-commerce registrado | `patches/@payloadcms__plugin-ecommerce@3.92.1.patch` |

## O que falta

| Lacuna | Pendência |
| --- | --- |
| Nenhum limite de pedidos por IP | P-1701 (bloqueia o lançamento) |
| Nenhum cabeçalho de segurança (CSP, HSTS) | P-1704 |
| Login: só a trava por conta do Payload (5 tentativas, 10 min) | P-1705 |
| Cookie de login sem `Secure` | P-1711 |
| API GraphQL ligada sem uso | P-1712 |
| `X-Payload-HTTP-Method-Override` lê corpo sem teto | P-1707 |
| IP do Turnstile vem de cabeçalho forjável fora da Cloudflare | P-1708 |
| `deviceId` aceito só por tamanho | P-1709 |
| Token do pedido na URL | P-1314 |
| `legacy-peer-deps=true` e os scripts que desligam a regra dos 7 dias | P-2027 |
| Backup do banco e `/security-review` antes do lançamento | P-1706 |

Todas em [pendências](../02-planejamento/pendencias.md).
