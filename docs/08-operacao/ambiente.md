# Variáveis de ambiente

> Objetivo: toda variável que o código lê, para que serve e o que acontece sem ela. · Ler antes de: mexer em configuração, criar um ambiente ou subir a loja. · Fonte de verdade de: os nomes das variáveis e quem as lê.
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

Os valores nunca entram em doc, log, commit ou mensagem. O modelo é o `.env.example` na raiz: só nomes e comentários. Cada ambiente tem o seu arquivo: o arquivo de ambiente local (dev) e o arquivo de ambiente de teste (testes; ver [testes](../07-qualidade/testes.md)). Os dois ficam fora do git.

Variável com `NEXT_PUBLIC_` vai ao navegador e fica fixada no `pnpm build`: trocar o valor exige novo build.

## Da loja

| Variável | Para quê | Lida em | Sem ela |
| --- | --- | --- | --- |
| `PAYLOAD_SECRET` | Assina o login do Payload; é a base do resumo protegido das chaves dos limites (trocá-lo zera os contadores, só isso) | `src/payload.config.ts` | O Payload para na subida ("missing secret key") |
| `DATABASE_URL` | Postgres | `src/payload.config.ts`, `scripts/backfill-search-index.ts` | Falha ao conectar |
| `NEXT_PUBLIC_SERVER_URL` | Endereço público da loja: links absolutos, metadados, e-mail de acesso ao pedido. O navegador não a usa: login, conta, barra do admin e pré-visualização chamam pelo mesmo endereço da página (camada 5) | `getServerSideURL` em `src/utilities/getURL.ts` e `next.config.ts` (imagens) | `getServerSideURL` cai em `http://localhost:3000` sem aviso (P-1713) |
| `PREVIEW_SECRET` | Segredo da pré-visualização de rascunho (`/next/preview`) | `src/lib/preview/previewPath.ts`, `src/app/(app)/next/preview/route.ts` | Pré-visualização recusada (403). Não conferida na subida (P-1713) |
| `MERCADOPAGO_ACCESS_TOKEN` | Token de acesso do Mercado Pago (só servidor) | `src/payments/mercadopago/client.ts` | A loja no ar não sobe sem ele (`src/instrumentation.ts`); fora dela, o pagamento responde 503 "Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos." Na loja no ar, conta de teste também deixa o pagamento indisponível ([Mercado Pago](../06-integracoes/mercado-pago.md)) |
| `MERCADOPAGO_WEBHOOK_SECRET` | Confere a assinatura do webhook (só servidor) | `src/payments/mercadopago/webhook.ts` | O webhook responde 503 a todo aviso e grava um erro no log (P-1713) |
| `CRON_SECRET` | Segredo do agendador da hospedagem que roda a fila do pagamento pela rota `/api/payload-jobs/run?queue=pagamentos` (cabeçalho `Authorization: Bearer <valor>`); 32 caracteres ou mais, diferente dos outros segredos | `canRunJobs` em `src/payments/jobs/access.ts` | A loja no ar não sobe (`src/lib/startup/readyToServe.ts`, P-1156): sem ele a rota recusa o agendador, e a fila não cancela os outros Pix, não confere os pagamentos nem limpa os limites. Fora dela: só o admin roda a fila pela rota |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | Chave pública do Card Payment Brick | `src/lib/mercadoPagoPublicKey.ts`, `src/components/Checkout/CardPanel.tsx` | Produção: a subida e o build param. Fora dela: o Cartão mostra a falha de carga e o Pix segue |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Fotos no Cloudinary | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` | A subida para |
| `CLOUDINARY_FOLDER` | Pasta do ambiente: `dev`, `test` ou `prod` | `cloudinaryEnv` | A subida para; valor fora da lista também |
| `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_CONTACT_EMAIL` | Cotação de frete; o e-mail vai no `User-Agent` | `melhorEnvioEnv` em `src/lib/shipping/env.ts` | A subida para |
| `MELHOR_ENVIO_ENV` | `sandbox` ou `production` | `melhorEnvioEnv` | A subida para; valor fora da lista também |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Anti-robô do pagamento e dos 4 formulários que mandam e-mail (cadastro, reenviar código, esqueci a senha, contato) | `src/lib/turnstile.ts`; a chave pública também em `src/components/Turnstile/useHumanToken.ts`, gravada no código no build | Produção: a subida e o build param; com a chave de teste, só avisa no log (a loja no ar, a subida recusa). A chave pública vale a do build: trocar na hospedagem pede build novo, senão a subida para (`builtPublicValues`). Fora dela: usa a chave de teste pública da Cloudflare |
| `RESEND_API_KEY` | Chave do Resend, que envia o e-mail (só servidor) | `emailAdapter` em `src/lib/email.ts` | Produção: a subida e o build param. Fora dela: o e-mail não sai (o log diz só que não enviou). Nos testes (`NODE_ENV=test`) nunca envia, mesmo com ela; o e2e sobe com ela vazia e o perf com uma falsa |
| `EMAIL_FROM` | Endereço do remetente, num domínio verificado no Resend (o nome é o da marca, `brand.name`) | `emailAdapter` | Produção: a subida e o build param; também se não for só um endereço ou for o de teste do Resend. Fora dela: o de teste do Resend (`onboarding@resend.dev`), que só entrega no e-mail da conta |
| `TRUSTED_IP_HEADER` | Nome do cabeçalho com o IP do cliente que a hospedagem põe e o cliente não forja (ex.: `cf-connecting-ip`), para os limites por IP | `clientAddress` e `checkTrustedIpHeaderAtStartup` em `src/lib/rateLimit/clientIp.ts` | Produção: a subida para (o `next build` não confere). Fora dela: usa o último item do `x-forwarded-for` |

As conferências da subida estão em [visão geral](../03-arquitetura/visao-geral.md), "Conferências na subida". Valor com espaço no começo ou no fim também para a subida (Cloudinary e Melhor Envio sempre; Turnstile e chave pública do Mercado Pago em qualquer ambiente quando a variável está definida, por `readKey` em `src/lib/envKey.ts`; fora de produção, só a variável ausente ou vazia cai na chave de teste).

## Derivada

| Variável | De onde vem |
| --- | --- |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Copiada de `CLOUDINARY_CLOUD_NAME` pelo `env` do `next.config.ts`. Não se define à mão |

## Só fora de produção

Ignoradas quando `NODE_ENV` é `production` (`src/lib/shipping/env.ts`, `src/lib/rateLimit/index.ts`), menos `PAYMENT_QUEUE_AUTORUN_OFF`, que vale sempre (`src/payments/jobs/index.ts`) e nunca vai para a hospedagem.

| Variável | Para quê | Quem define |
| --- | --- | --- |
| `MELHOR_ENVIO_BASE_URL` | Aponta a cotação para o frete falso do e2e (`http://localhost:3999`) | `playwright.config.ts` |
| `VIACEP_BASE_URL` | Aponta o ViaCEP para o falso do e2e | `playwright.config.ts` |
| `PAYMENT_QUEUE_AUTORUN_OFF` | `1`: a fila do pagamento não roda sozinha (`autoRunOn` em `src/payments/jobs/index.ts`); o servidor do e2e e do perf usa o banco de teste e não deve rodar o que os testes deixaram nem a conferência periódica. Vale mesmo com `next start` (o perf). Nunca na hospedagem: lá a fila não rodaria. Nos testes do Vitest a fila nunca roda sozinha (`NODE_ENV=test`) | `playwright.config.ts` e `playwright.perf.config.ts` |
| `RATE_LIMITS_OFF` | `1` desliga os limites por IP (`rateLimitsOff` em `src/lib/rateLimit/index.ts`) | `vitest.setup.ts` e `playwright.config.ts`; os testes do limite a põem em `0` |
| `LOCAL_PRODUCTION_TEST` | `1`, junto do endereço da loja em `http://localhost`: o `next start` do PC não é a loja no ar, e a trava da subida e as regras da loja no ar ficam de fora (`isStoreLive` em `src/lib/startup/readyToServe.ts`, D-0057). Vale também em produção, mas só com os 2 sinais juntos | `playwright.perf.config.ts` |
| `REAL_SITEVERIFY` | `1`: o `test:net` confere o Turnstile na Cloudflare de verdade; sem ela, o `test:int` usa a resposta falsa (`installFakeSiteverify`) | `vitest.net.config.mts` |

Ninguém precisa pô-las no arquivo de ambiente.

## Do sistema

| Variável | Quem define | Uso |
| --- | --- | --- |
| `NODE_ENV` | O Next (`dev`, `build`, `start`) | Liga as regras de produção |
| `CI` | O serviço de CI | Os configs do Playwright proíbem `test.only` |
| `NEXT_PHASE` | O Next | No `next build`, a conferência do `TRUSTED_IP_HEADER` fica de fora |
| `TZ` | A máquina | Só os testes do Pix a trocam (os do painel, `checkout-pix-generate`, `-errors`, `-wait` e `-turnstile` em `tests/int/`, para UTC, e `tests/int/checkout-pix-result.int.spec.tsx` para Manaus); a loja fixa o fuso em `TIME_ZONE` de `src/lib/locale.ts` |
| `E2E_DIST_DIR` | O `playwright.config.ts` (`.next-e2e`) | Pasta de build do `pnpm dev` do e2e (`distDirFor` em `distDir.ts`, lido pelo `next.config.ts`); outro valor para a subida |
| `CHECK_BASE` | Quem roda o `pnpm check` | Ponto de partida do ramo ([Pronto](../07-qualidade/pronto.md)) |

## Sobras do template

Estavam no `.env.example` ou estão no código, mas a loja não precisa delas.

| Variável | Situação |
| --- | --- |
| `PAYLOAD_PUBLIC_SERVER_URL`, `COMPANY_NAME`, `SITE_NAME`, `TWITTER_CREATOR`, `TWITTER_SITE` | Saíram do `.env.example` (camada de configuração); nada as lê. Se as quatro últimas ainda estiverem no arquivo de ambiente local com o valor do exemplo, o `pnpm check:launch` reprova (`scripts/launch/leftovers.ts`) |
| `VERCEL_PROJECT_PRODUCTION_URL` | Variável automática da Vercel, lida por `src/utilities/getURL.ts`. A hospedagem não foi escolhida (etapa 23) |
| `NEXT_PUBLIC_VERCEL_URL` | Nada lê mais: o `src/app/robots.ts` usa o endereço da loja (`getServerSideURL`, camada 5) |

## Por ambiente

| Ambiente | Banco | `CLOUDINARY_FOLDER` | Mercado Pago | Melhor Envio |
| --- | --- | --- | --- | --- |
| Dev | Postgres local `sitesetetoco_dev` | `dev` | Credenciais da conta de teste | `sandbox` |
| Testes | Postgres local `sitesetetoco_test` | `test` (obrigatório) | Conta de teste (só o `test:net` e o `test:sandbox` cobram de verdade) | `sandbox` |
| CI | Postgres de serviço `sitesetetoco_test` | `test` | Valores falsos | Valores falsos (`sandbox`) |
| Produção | Neon | `prod` | Conta real (etapa 24) | `production` |

As contas e chaves de produção estão no checklist do [lançamento](../02-planejamento/lancamento.md).

## Conferir uma credencial

Nunca ler o arquivo de ambiente nem imprimir um valor. Para diagnosticar, rodar um script que mostre só o prefixo e o tamanho.
