# Variáveis de ambiente

> Objetivo: toda variável que o código lê, para que serve e o que acontece sem ela. · Ler antes de: mexer em configuração, criar um ambiente ou subir a loja. · Fonte de verdade de: os nomes das variáveis e quem as lê.
> Conferido contra o código em: 2026-12-08, commit 73e07d0.

Os valores nunca entram em doc, log, commit ou mensagem. O modelo é o `.env.example` na raiz: só nomes e comentários. Cada ambiente tem o seu arquivo: o arquivo de ambiente local (dev) e o arquivo de ambiente de teste (testes; ver [testes](../07-qualidade/testes.md)). Os dois ficam fora do git.

Variável com `NEXT_PUBLIC_` vai ao navegador e fica fixada no `pnpm build`: trocar o valor exige novo build.

## Da loja

| Variável | Para quê | Lida em | Sem ela |
| --- | --- | --- | --- |
| `PAYLOAD_SECRET` | Assina o login do Payload | `src/payload.config.ts` | O Payload para na subida ("missing secret key") |
| `DATABASE_URL` | Postgres | `src/payload.config.ts`, `scripts/backfill-*.ts` | Falha ao conectar |
| `NEXT_PUBLIC_SERVER_URL` | Endereço público da loja: links absolutos, metadados, e-mail de acesso ao pedido, chamadas de login do provider `src/providers/Auth/index.tsx` | `getServerSideURL` em `src/utilities/getURL.ts`, `next.config.ts` e componentes do template | `getServerSideURL` cai em `http://localhost:3000` sem aviso; o provider de login, que a lê direto, quebra (P-1713) |
| `PREVIEW_SECRET` | Segredo da pré-visualização de rascunho (`/next/preview`) | `src/utilities/generatePreviewPath.ts`, `src/app/(app)/next/preview/route.ts` | Pré-visualização recusada (403). Não conferida na subida (P-1713) |
| `MERCADOPAGO_ACCESS_TOKEN` | Token de acesso do Mercado Pago (só servidor) | `src/payments/mercadopago/client.ts` | O app sobe; o pagamento responde 503 "Pagamento indisponível no momento." (P-1713) |
| `MERCADOPAGO_WEBHOOK_SECRET` | Confere a assinatura do webhook (só servidor) | `src/payments/mercadopago/webhook.ts` | O webhook responde 503 a todo aviso e grava um erro no log (P-1713) |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | Chave pública do Card Payment Brick | `src/lib/mercadoPagoPublicKey.ts`, `src/components/Checkout/CardPanel.tsx` | Produção: a subida e o build param. Fora dela: o Cartão mostra a falha de carga e o Pix segue |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Fotos no Cloudinary | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` | A subida para |
| `CLOUDINARY_FOLDER` | Pasta do ambiente: `dev`, `test` ou `prod` | `cloudinaryEnv` | A subida para; valor fora da lista também |
| `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_CONTACT_EMAIL` | Cotação de frete; o e-mail vai no `User-Agent` | `melhorEnvioEnv` em `src/lib/shipping/env.ts` | A subida para |
| `MELHOR_ENVIO_ENV` | `sandbox` ou `production` | `melhorEnvioEnv` | A subida para; valor fora da lista também |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Anti-robô do pagamento | `src/lib/turnstile.ts` | Produção: a subida e o build param; com a chave de teste, só avisa no log. Fora dela: usa a chave de teste pública da Cloudflare |

As conferências da subida estão em [visão geral](../03-arquitetura/visao-geral.md), "Conferências na subida". Valor com espaço no começo ou no fim também para a subida (Cloudinary e Melhor Envio sempre; Turnstile e chave pública do Mercado Pago em qualquer ambiente quando a variável está definida, por `readKey` em `src/lib/envKey.ts`; fora de produção, só a variável ausente ou vazia cai na chave de teste).

## Derivada

| Variável | De onde vem |
| --- | --- |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Copiada de `CLOUDINARY_CLOUD_NAME` pelo `env` do `next.config.ts`. Não se define à mão |

## Só fora de produção

Ignoradas quando `NODE_ENV` é `production` (`src/lib/shipping/env.ts`).

| Variável | Para quê |
| --- | --- |
| `MELHOR_ENVIO_BASE_URL` | Aponta a cotação para o frete falso do e2e (`http://localhost:3999`) |
| `VIACEP_BASE_URL` | Aponta o ViaCEP para o falso do e2e |

O `playwright.config.ts` as define sozinho; ninguém precisa pô-las no arquivo de ambiente.

## Do sistema

| Variável | Quem define | Uso |
| --- | --- | --- |
| `NODE_ENV` | O Next (`dev`, `build`, `start`) | Liga as regras de produção |
| `CI` | O serviço de CI | Os configs do Playwright proíbem `test.only` |
| `TZ` | A máquina | Só um teste a troca (`tests/int/checkout-pix.int.spec.tsx`); a loja fixa o fuso em `TIME_ZONE` de `src/lib/locale.ts` |

## Sobras do template

Estavam no `.env.example` ou estão no código, mas a loja não precisa delas.

| Variável | Situação |
| --- | --- |
| `PAYLOAD_PUBLIC_SERVER_URL`, `COMPANY_NAME`, `SITE_NAME`, `TWITTER_CREATOR`, `TWITTER_SITE` | Saíram do `.env.example` (camada de configuração); nada as lê. Se as quatro últimas ainda estiverem no arquivo de ambiente local com o valor do exemplo, o `pnpm check:launch` reprova (`scripts/launch/leftovers.ts`) |
| `VERCEL_PROJECT_PRODUCTION_URL` | Variável automática da Vercel, lida por `src/utilities/getURL.ts`. A hospedagem não foi escolhida (etapa 23) |
| `NEXT_PUBLIC_VERCEL_URL` | Variável automática da Vercel, lida por `src/app/(app)/robots.ts`; fora da Vercel o `robots.txt` aponta para `localhost:3000` (P-1804) |

## Por ambiente

| Ambiente | Banco | `CLOUDINARY_FOLDER` | Mercado Pago | Melhor Envio |
| --- | --- | --- | --- | --- |
| Dev | Postgres local `sitesetetoco_dev` | `dev` | Credenciais da conta de teste | `sandbox` |
| Testes | Postgres local `sitesetetoco_test` | `test` (obrigatório) | Conta de teste (só o `test:net` cobra de verdade) | `sandbox` |
| Produção | Neon | `prod` | Conta real (etapa 24) | `production` |

As contas e chaves de produção estão no checklist do [lançamento](../02-planejamento/lancamento.md).

## Conferir uma credencial

Nunca ler o arquivo de ambiente nem imprimir um valor. Para diagnosticar, rodar um script que mostre só o prefixo e o tamanho.
