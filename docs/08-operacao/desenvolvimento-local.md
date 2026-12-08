# Desenvolvimento local

> Objetivo: subir a loja na máquina e trabalhar sem estragar o banco nem o cache. · Ler antes de: rodar a loja ou os testes pela primeira vez numa máquina. · Fonte de verdade de: requisitos, comandos do dia a dia, portas e o túnel do webhook.
> Conferido contra o código em: 2026-12-08, commit 73e07d0.

## Requisitos

| Item | Versão | Onde está escrito |
| --- | --- | --- |
| Node.js | `^22.23.4 \|\| >=24.22.1` | `engines` do `package.json` |
| pnpm | 10 (a regra dos 7 dias pede 10.16 ou mais nova) | Não está fixado: o `package.json` não tem `packageManager` (P-2028) |
| Postgres | 18, local | [banco e migrações](banco-e-migracoes.md) |
| Contas de teste | Mercado Pago, Cloudinary, Melhor Envio sandbox | [lançamento](../02-planejamento/lancamento.md) para as reais |

## Primeira vez

1. `pnpm install`. Nunca `pnpm ii` nem `pnpm reinstall`: os dois desligam a regra dos 7 dias (P-2027).
2. Criar os bancos `sitesetetoco_dev` e `sitesetetoco_test` ([banco e migrações](banco-e-migracoes.md)).
3. Copiar o `.env.example` para o arquivo de ambiente local e preencher ([variáveis](ambiente.md)). Fazer o mesmo para o arquivo de ambiente de teste, com o banco de teste e `CLOUDINARY_FOLDER=test`.
4. `pnpm dev` e abrir `http://localhost:3000/admin`. Em banco vazio, o primeiro usuário criado vira admin.

## Comandos

| Comando | Faz |
| --- | --- |
| `pnpm dev` | Loja em `http://localhost:3000`, painel em `/admin` |
| `pnpm build` / `pnpm start` | Build e servidor de produção |
| `pnpm dev:prod` | Apaga `.next`, faz o build e sobe em produção |
| `pnpm generate:types` | Regera `src/payload-types.ts`: rodar depois de mudar coleção ou global |
| `pnpm generate:importmap` | Regera o mapa de componentes do painel: rodar depois de criar componente do admin |
| `pnpm brand` | Regera logo e favicon a partir de `src/lib/brand.ts` e dos tokens ([logo](../04-frontend/logo.md)) |
| `pnpm payload` | CLI do Payload (migrações na etapa 16) |
| `node --import=tsx/esm scripts/backfill-search-index.ts` | Põe no índice de busca os produtos publicados que faltam (uso único; pode repetir; `--test` usa o banco de teste) |
| `node --import=tsx/esm scripts/backfill-catalog-slugs.ts` | Dá slug às listas do catálogo sem slug (uso único; pode repetir; `--test` usa o banco de teste) |

Testes e travas: [testes](../07-qualidade/testes.md) e [guardas](../07-qualidade/guardas.md).

## Portas

| Porta | Quem usa |
| --- | --- |
| 3000 | `pnpm dev`, `pnpm start`, o e2e e o `test:perf` |
| 3999 | Frete falso do e2e (`tests/helpers/fakeShipping.ts`) |

Antes de um e2e ou `test:perf`, conferir com `ss -ltnp`. Servidor que você deixou de pé: parar pelo PID. O `pnpm dev` de outra pessoa: perguntar antes.

## Cache do dev

`pnpm dev` e o e2e dividem `.next/dev/cache` (P-2005). Loja vazia depois de um e2e é o cache do teste:

1. Pedir de novo, sem cache: `curl -H 'cache-control: no-cache'` em `/busca/sugestoes?q=ogun` e em `/shop`.
2. Se não resolver: apagar `.next/dev/cache/fetch-cache` e reiniciar o servidor (só o que você subiu, ou com o OK do dono).

Trocou de banco (dev × teste × produção)? Apagar `.next/cache/fetch-cache` antes do `pnpm build` ([cache](../03-arquitetura/cache.md)).

## Webhook do Mercado Pago no dev

O Mercado Pago só alcança a máquina por um túnel público:

1. `cloudflared tunnel --url http://localhost:3000` dá um endereço `https://<algo>.trycloudflare.com`, novo a cada túnel.
2. Em Suas integrações → Webhooks do Mercado Pago, no modo teste, cadastrar `https://<algo>.trycloudflare.com/api/payments/mercadopago/webhooks` com o evento "Order (Mercado Pago)".
3. Copiar a chave secreta de lá para `MERCADOPAGO_WEBHOOK_SECRET`.

O dev e os testes usam a mesma conta de teste: o dev pode receber avisos de pagamentos dos testes ([Mercado Pago](../06-integracoes/mercado-pago.md)).

## Dados de exemplo

O botão do painel inicial chama `POST /next/seed` e recria os dados de exemplo do template (só admin; 403 em produção). Apaga o que existe: nunca usar com dados reais ([rotas](../05-backend/rotas-e-api.md)).
