# Desenvolvimento local

> Objetivo: subir a loja na máquina e trabalhar sem estragar o banco nem o cache. · Ler antes de: rodar a loja ou os testes pela primeira vez numa máquina. · Fonte de verdade de: requisitos, comandos do dia a dia, portas, a nuvem e o túnel do webhook.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

## Requisitos

| Item | Versão | Onde está escrito |
| --- | --- | --- |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `engines` do `package.json` |
| pnpm | 12.29.0, fixo | `packageManager` do `package.json`: um pnpm mais velho baixa e roda essa versão sozinho ([ADR 0002](../10-decisoes/adr/0002-fixar-versao-do-pnpm.md)), mas sem o binário nativo (aviso "pnpm is running through Node.js"). Instalar o global já na versão fixa e com o script dele liberado: `npm install -g pnpm@12.29.0 --allow-scripts=pnpm` |
| Postgres | 18, local, no PC do dono. A CI usa 16.15 e a nuvem tem 16 | [banco e migrações](banco-e-migracoes.md) |
| Navegadores do Playwright | Chromium (`test:e2e`, `test:perf`, `test:sandbox` e o `card-brick` do `test:net`) e Firefox (o `test:sandbox`, D-0059, e o `sign-out-cache` do `test:perf`): `pnpm exec playwright install chromium firefox`, uma vez e de novo a cada versão nova do Playwright | `playwright.config.ts`, `playwright.perf.config.ts`, `playwright.sandbox.config.ts` |
| Contas de teste | Mercado Pago, Cloudinary, Melhor Envio sandbox | [lançamento](../02-planejamento/lancamento.md) para as reais |

## Primeira vez

1. `pnpm install`.
2. Criar os bancos `sitesetetoco_dev` e `sitesetetoco_test` ([banco e migrações](banco-e-migracoes.md)).
3. Copiar o `.env.example` para o arquivo de ambiente local e preencher ([variáveis](ambiente.md)). Fazer o mesmo para o arquivo de ambiente de teste, com o banco de teste e `CLOUDINARY_FOLDER=test`.
4. `pnpm dev` e abrir `http://localhost:3000/admin`. Em banco novo, criar ali a conta de admin, antes de qualquer outra, com a senha do painel: 15 caracteres ou mais (D-0034).

## Comandos

| Comando | Faz |
| --- | --- |
| `pnpm dev` | Loja em `http://localhost:3000`, painel em `/admin` |
| `pnpm build` / `pnpm start` | Build e servidor de produção |
| `pnpm format` / `pnpm format:check` | Formata com o Prettier / só confere o formato |
| `pnpm generate:types` | Regera `src/payload-types.ts`: rodar depois de mudar coleção ou global |
| `pnpm generate:importmap` | Regera o mapa de componentes do painel: rodar depois de criar componente do admin |
| `pnpm brand` | Regera logo e favicon a partir de `src/lib/brand.ts` e dos tokens ([logo](../04-frontend/logo.md)) |
| `pnpm payload` | CLI do Payload (migrações na etapa 16) |
| `pnpm mp:test-account` | Confere que o Access Token do Mercado Pago do arquivo de ambiente é de uma conta de TESTE (só "ok" ou o motivo; nunca a chave). Antes da compra de teste pelo túnel |
| `pnpm check:launch` | Procura o que não pode ir ao ar: restos do template (marca, Stripe, inglês, dados de fora do Brasil) e exemplos do protótipo. Não reconhece chave de teste: essa, a subida da loja no ar recusa (`scripts/launch/`; [lançamento](../02-planejamento/lancamento.md)) |
| `node --import=tsx/esm scripts/backfill-search-index.ts` | Põe no índice de busca os produtos publicados que faltam (uso único; pode repetir; `--test` usa o banco de teste) |

Verificação (`pnpm check`, `pnpm check:full`): [Pronto](../07-qualidade/pronto.md). Testes e travas: [testes](../07-qualidade/testes.md) e [guardas](../07-qualidade/guardas.md).

## Portas

| Porta | Quem usa |
| --- | --- |
| 3000 | `pnpm dev`, `pnpm start`, o e2e, o `test:sandbox` e o `test:perf` |
| 3999 | Frete falso do e2e e do `test:sandbox` (`tests/helpers/fakeShipping.ts`) |

Antes de um e2e, `test:sandbox` ou `test:perf`, conferir com `ss -ltnp`. Servidor que você deixou de pé: parar pelo PID. O `pnpm dev` de outra pessoa: perguntar antes.

## Cache do dev

O e2e sobe o seu `pnpm dev` na pasta `.next-e2e` (`E2E_DIST_DIR`, `distDir.ts`): o cache do teste não se mistura com o do seu `pnpm dev`, que fica em `.next/dev`. Loja vazia ou velha no dev depois de mudar dados fora do painel:

1. Pedir de novo, sem cache: `curl -H 'cache-control: no-cache'` em `/busca/sugestoes?q=ogun` e em `/shop`.
2. Se não resolver: apagar `.next/dev/cache/fetch-cache` e reiniciar o servidor (só o que você subiu, ou com o OK do dono).

Trocou de banco (dev × teste × produção)? Apagar `.next/cache/fetch-cache` antes do `pnpm build` ([cache](../03-arquitetura/cache.md)).

## Nuvem (threads do projeto)

A nuvem só tem o `.env.example`: nenhum arquivo de ambiente, nenhuma chave. Roda `pnpm install`, ESLint, Prettier, `tsc` e o `pnpm check` (que pula o resto e avisa; ver [Pronto](../07-qualidade/pronto.md)). `test:int`, `knip` e o e2e rodam à mão (abaixo). `test:net`, `test:sandbox`, `test:perf` e o `/pronto` ficam para o PC do dono; depois do push, a CI do GitHub roda as suítes também ([testes](../07-qualidade/testes.md#ci)).

Para rodar `test:int` e `knip` lá, como a CI faz:

1. Subir o Postgres 16 que vem instalado e parado (`/usr/lib/postgresql/16/bin`): como o usuário `postgres` (o `initdb` não roda como root), `initdb` numa pasta temporária, `pg_ctl start` numa porta livre e `createdb sitesetetoco_test`.
2. Escrever um arquivo de ambiente de teste só com valores falsos, como o que a CI escreve (`.github/ci/ambiente-de-teste.sh`), com `DATABASE_URL` no banco do passo 1 e `CLOUDINARY_FOLDER=test`. Ele fica fora do git. Nunca uma chave de verdade.
3. `pnpm test:int` lê esse arquivo sozinho. O `knip` precisa das mesmas variáveis no shell, porque o `payload.config` para sem elas: exportar as do arquivo (`set -a`, ler o arquivo com `.`, `set +a`) antes de `pnpm exec knip`. Só este arquivo de valores falsos, escrito pela própria sessão, pode ser lido assim; arquivo de ambiente com chave de verdade, nunca (`CLAUDE.md`, "Segredo").

E2e na nuvem, com o mesmo Postgres e o mesmo arquivo de valores falsos:

- O Playwright do projeto pede um Chromium mais novo que o da nuvem. Rodar com uma configuração de fora do git, que copia a `playwright.config.ts` e troca, no projeto `chromium`, o `channel` por `launchOptions: { executablePath: '/opt/pw-browsers/chromium' }`: `NODE_OPTIONS="--no-deprecation --import=tsx/esm" pnpm exec playwright test --config=<cópia> <arquivos>`.
- Ficam de fora o grupo 6 de `.github/ci/e2e-grupos.txt` (fotos: pede o Cloudinary de teste), o cadastro com o Turnstile e a foto do design system (`design-system-visual`, no grupo 5): na nuvem ela compara com a referência do PC, e as letras saem diferentes.
- É conferência parcial: não vale como o `/pronto`.

## Worktrees do Claude Code

`.claude/worktrees/` guarda cópias do repositório que o Claude Code cria; elas partem da `main`, não do ramo em curso, e não têm os arquivos de ambiente. Trabalhar sempre na pasta principal, no ramo do trabalho ([git](../09-engenharia/git.md)). Por que nunca em worktree e como o Remote Control abre: [Claude Code](../09-engenharia/claude-code.md).

## Webhook do Mercado Pago no dev

O Mercado Pago só alcança a máquina por um túnel público:

1. `cloudflared tunnel --url http://localhost:3000` dá um endereço `https://<algo>.trycloudflare.com`, novo a cada túnel.
2. Em Suas integrações → Webhooks do Mercado Pago, no modo teste, cadastrar `https://<algo>.trycloudflare.com/api/payments/mercadopago/webhooks` com o evento "Order (Mercado Pago)".
3. Copiar a chave secreta de lá para `MERCADOPAGO_WEBHOOK_SECRET`.

O dev e os testes usam a mesma conta de teste: o dev pode receber avisos de pagamentos dos testes ([Mercado Pago](../06-integracoes/mercado-pago.md)).

Compra de teste com o aviso real (o que o `test:sandbox` não cobre, porque lá o próprio teste assina o aviso):

1. No `pnpm dev` de sempre, nunca no servidor do `test:sandbox`: ele troca o segredo do aviso pelo do teste, e o aviso real levaria 401.
2. Antes, conferir que as credenciais do arquivo de ambiente do dev são da conta de TESTE: `pnpm mp:test-account` (responde só "ok" ou o motivo; nunca mostra a chave). Ele lê só o `.env`: o token do dev precisa estar nele, não noutro arquivo de ambiente nem exportado no shell.
3. Túnel e cadastro como acima; o dono cadastra o endereço e, se a chave secreta mudar, a copia ele mesmo.
4. Comprar no navegador com o cartão `APRO` e fechar a aba logo depois do "Pagar": aberta, a Confirmação leria o Mercado Pago depois de 10 s e criaria o pedido antes do aviso.
5. Prova: no painel, Histórico de pagamentos, o evento "succeeded" da tentativa com a origem "Aviso do Mercado Pago" (`webhook`).

Depois, o Mercado Pago pode reenviar avisos dos testes para o dev por algumas horas: é esperado.

## Dados de exemplo

O botão do painel inicial chama `POST /next/seed` e recria o conteúdo de exemplo da loja (só admin; 403 em produção). Apaga produtos, páginas, pedidos, carrinhos, tentativas e fotos (as fotos, também no Cloudinary da pasta do ambiente; a lista é `SEED_CLEARS`, em `src/endpoints/seed/index.ts`) e regrava cabeçalho, rodapé, "Catálogo" e "Frete". As contas ficam, menos a cliente de exemplo, que é recriada. Nunca usar com dados reais ([rotas](../05-backend/rotas-e-api.md)).
