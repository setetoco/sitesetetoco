# Stack do projeto

Decisões de tecnologia. Não trocar nem adicionar ferramentas sem perguntar antes.

Ferramentas do Claude Code (plugins, skills e MCPs que ajudam a construir, fora do código do projeto) ficam em `docs/claude-tools.md`.

## Ferramentas

| Item do escopo | Ferramenta | Estado |
|---|---|---|
| 16 Base | Next.js 16.4.6 (>= 16.3.3, exigência do Payload 3.92.1) + TypeScript + pnpm + ESLint + Prettier; `experimental.globalNotFound` ligado (`src/app/global-not-found.tsx`: o 404 de endereço sem rota, porque o app tem duas root layouts; entra no bundle de toda rota, por isso tem CSS próprio (`global-not-found.css`) e instâncias próprias do `next/font` com `preload: false`, para o painel não pré-carregar CSS nem fontes da loja); `src/app/(app)/[slug]` é `force-dynamic` (ISR + `notFound()` recarregava em laço no Next 16.4) | instalado |
| 16/26 Núcleo + painel admin | Payload 3 (coleções, painel, permissões) | instalado |
| 19 Visual | Tailwind 4 + shadcn/ui | instalado |
| 18 Banco + backup | Postgres via `@payloadcms/db-postgres`: **Neon** na produção; **Postgres 18 local** (pacote `postgresql` do Arch, `systemctl` ligado no boot) no desenvolvimento e nos testes desde 12/11/2026, quando a cota grátis de transferência do Neon (5 GB/mês) estourou e o compute ficou suspenso até 01/12/2026. Bancos `sitesetetoco_dev` (`.env`) e `sitesetetoco_test` (`.env.test`), papel `ghost` sem senha só em `localhost`, `pg_trgm` criado pelo adaptador, `synchronous_commit = off` em cada banco (neste disco cada commit levava ~160 ms; não corrompe, só pode perder os últimos milissegundos numa queda: nunca na produção). Banco vazio: o 1º usuário criado vira admin (`ensureFirstUserIsAdmin`). **Provisório** (decisão do dono, 24/11/2026): o Postgres local vale só enquanto a loja é criada, configurada e refinada; pronta, ela usa o Neon, e o banco de produção nasce pelas migrações (nada é copiado do dev). Fica para o fim decidir se os testes automáticos vão para o Neon ou continuam no local | instalado |
| 18 Imagens | Cloudinary (plugin do Payload) | instalado |
| 25 Login | Auth do próprio Payload (admin e clientes) | instalado |
| 24 Carrinho e pedidos | Plugin de e-commerce do Payload | instalado |
| 30 Validação | Zod + React Hook Form (formulários da loja) via `@hookform/resolvers` | instalado |
| 30 Campos BR | `@brazilian-utils/brazilian-utils` (CPF com dígitos, CEP, celular com DDD válido) + `react-number-format` (máscara) | instalado |
| 30 Anti-robô | Cloudflare Turnstile: widget pelo script oficial (`src/components/Checkout/useTurnstile.ts`, sem pacote npm) e conferência do token no servidor (`siteverify`, `src/lib/turnstile.ts`). Variáveis `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (a chave pública, a única que vai ao navegador) e `TURNSTILE_SECRET_KEY`: obrigatórias em produção; fora dela, a que faltar cai na chave de teste pública da Cloudflare | instalado (etapa 11); chaves reais antes do lançamento |
| 24/27 Pagamento | Mercado Pago: API de Orders (`/v1/orders`, desde 05/12/2026; antes, a de Payments) pelo cliente `Order` do SDK `mercadopago` (criar, ler, cancelar e buscar por `external_reference`), adaptador próprio em `src/payments/mercadopago/` (só `client.ts` fala com o Mercado Pago e traduz a order para o formato da loja, `orderMapping.ts`; a recusa do cartão, HTTP 402, é relida uma vez por `fetch` direto, porque o SDK descarta o corpo dela; o id da order fica em `mercadopago.paymentId` e o `status_detail` é guardado como veio; a tentativa sem resposta fechada porque a busca ainda volta vazia depois de 2 min leva o detalhe próprio `nao_encontrado_no_mp`, nunca um código de recusa). Chaves `APP_USR-` da conta vendedor de teste no dev e nos testes (na Orders, teste e produção têm o mesmo prefixo); na tela, o Pix é nosso e o cartão é o Card Payment Brick (SDK JS v2 pelo script oficial, sem pacote npm; decisão do dono, 01/12/2026). Identificação do aparelho: o script de segurança oficial do Mercado Pago (`security.js`, sem pacote npm), baixado pelos painéis do Pix e do Cartão (`src/components/Checkout/useDeviceId.ts`), cria `MP_DEVICE_SESSION_ID`; ele vai ao servidor como `deviceId` e ao Mercado Pago no cabeçalho `X-Meli-Session-Id` (`meliSessionId` do SDK); script que falha ou atrasa não segura o pagamento, que segue sem ela. Chave pública `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`: obrigatória em produção, validada na subida (`src/lib/mercadoPagoPublicKey.ts`, chamado em `src/plugins/index.ts`), então a CI e a hospedagem precisam dela (o build de produção também para sem ela; o `test:perf` passa uma fictícia, `playwright.perf.config.ts`); fora de produção, vazia, o Cartão mostra a falha de carga e o Pix segue | adaptador e webhook instalados na etapa 5; Brick do cartão na 11 (Tarefa 16) |
| 27 Webhooks em dev | Túnel cloudflared (`~/.local/bin/cloudflared`): `cloudflared tunnel --url http://localhost:3000` dá uma URL `https://<algo>.trycloudflare.com`, que muda a cada túnel rápido; cadastrar `https://<algo>.trycloudflare.com/api/payments/mercadopago/webhooks` em Suas integrações → Webhooks (URL modo teste, evento "Order (Mercado Pago)"; a assinatura confere com o id da order em minúsculas) e copiar a chave secreta para `MERCADOPAGO_WEBHOOK_SECRET` | instalado (etapa 5) |
| 14 Frete | Melhor Envio (sandbox em dev) + ViaCEP, por `fetch` direto (sem SDK). Cotação só no servidor, pela rota `POST /carrinho/frete` (`src/app/(app)/carrinho/frete/route.ts`; regra em `quoteCart`, `src/lib/shipping/`): o Melhor Envio cota por produtos (`POST /api/v2/me/shipment/calculate`; usa só `price` e `delivery_range`, nunca `custom_price`/`custom_delivery_range`) e o ViaCEP confirma cidade/UF (`GET /ws/{cep}/json/`). Serviços em `SHIPPING_SERVICES` (`src/lib/shipping/services.ts`): Correios PAC (id 1) e SEDEX (id 2). Global "Frete" (`shipping`, `src/globals/Shipping.ts`, só o admin lê): CEP de origem, dias úteis para postar e serviços cotados. Variáveis `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ENV` (`sandbox` ou `production`) e `MELHOR_ENVIO_CONTACT_EMAIL` (vai no `User-Agent`) validadas na subida (`src/lib/shipping/env.ts`, chamado em `src/plugins/index.ts`). `MELHOR_ENVIO_BASE_URL` e `VIACEP_BASE_URL` valem só fora de produção (`NODE_ENV !== 'production'`): apontam para o servidor falso dos e2e (`tests/helpers/fakeShipping.ts`, porta 3999, subido pelo `webServer` do `playwright.config.ts`) | instalado (etapa 10) |
| 21 Busca | Plugin de busca do Payload `@payloadcms/plugin-search` 3.92.1 (`src/plugins/search.ts`: coleção `search` "Índice de busca" com `searchText` = nome, SKU, categorias, Orixás, finalidades e materiais do produto publicado, gravado já normalizado: minúsculas, sem acento, pontuação → espaço; renomear ou apagar uma lista reindexa os produtos dela; produtos antigos por `scripts/backfill-search-index.ts`) + extensão do Postgres `pg_trgm` (`extensions: ['pg_trgm']` do `postgresAdapter`: o adaptador a cria ao conectar e no `migrate`; dá o `word_similarity` da consulta e o índice GIN `gin_trgm_ops` do `search_text`, declarado no schema por `afterSchemaInit`). Sem `unaccent`: o texto chega sem acento do JS (`normalizePhrase`); a extensão saiu da configuração em 09/11/2026 (`/code-review`) e não é apagada de nenhum banco. Consulta própria em SQL com parâmetros (`src/lib/search/query.ts`) pelo Drizzle do adaptador; sinônimos do global `catalog` | instalado (etapa 7) |
| 34 SEO | Nativo do Next.js + plugin de SEO do Payload | plugin instalado; SEO técnico na etapa 18 |
| E-mails | Resend (adaptador do Payload) + React Email | etapa 12 |
| 31 Testes | Vitest + Testing Library + Playwright + @axe-core/playwright (acessibilidade nos e2e) + GitHub Actions; metas de velocidade da home, da categoria e do produto com o próprio Playwright (`pnpm test:perf`, `playwright.perf.config.ts`: build de produção, celular Moto G4, CPU 4× e rede "Fast 3G" por CDP, LCP/CLS/INP por `PerformanceObserver`, em `tests/helpers/slowPhone.ts`; a categoria usa o catálogo do e2e e mede o INP ao abrir a gaveta de filtros e marcar uma Linha; o produto usa o 13 do catálogo do e2e, com LCP na foto principal (uma foto real subida à pasta de teste do Cloudinary a cada rodada e apagada no `tests/helpers/globalTeardown.ts`, então o `test:perf` usa a internet) e INP ao trocar de Grande para Pequena, `tests/perf/product.perf.spec.ts`; também o 404 da loja em produção (inclusive produto inexistente e rascunho), o produto à venda com 200 e o painel sem CSS/fontes da loja, `tests/perf/not-found.prod.spec.ts`; e as páginas do checkout com `Cache-Control: no-store`, `tests/perf/checkout-cache.prod.spec.ts`). O `test:net` também cota no sandbox do Melhor Envio e consulta o ViaCEP real (`tests/net/melhor-envio.net.spec.ts`); o `test:e2e` sobe o Melhor Envio e o ViaCEP falsos (`tests/helpers/fakeShipping.ts`, porta 3999) e aponta o `pnpm dev` para eles | instalados; GitHub Actions na etapa 20 |
| 31 Código morto | knip (`pnpm exec knip`; `knip.json` ignora `prettier`, usado só pelo editor via `.prettierrc.json`, e `tests/e2e/screenshot.css`, que o e2e visual carrega por `path.join`, invisível ao knip; `tests/helpers/fakeShipping.ts` não entra no `knip.json`: o knip o acha pelo `command` do `webServer` do `playwright.config.ts`) | instalado |
| 19 Contraste e marca | scripts próprios: `pnpm contrast` (`scripts/contrast/`), `pnpm brand` (`scripts/brand/`) | instalado |
| 19 Fontes | fonttools `pyftsubset` 4.68.0 por `uvx` (uso único: recorte latin + latin-ext da Inter e da Lora; comando e faixas em `src/fonts/FONTES.md`); não é dependência do projeto, nada no `package.json` | usado na etapa 8 |
| 16 Datas do painel | plugin próprio `src/plugins/adminDates.ts` + `src/components/admin/AdminDates.tsx`: datas das listas e metadados de todas as coleções no horário de São Paulo (`TIME_ZONE` de `src/lib/locale.ts`); "Publicado em" com fuso fixo pelo `timezone` do campo | instalado (etapa 1, ajuste de 04/11/2026) |
| 32 Erros | Sentry | etapa 19 |
| 37 Analytics | PostHog | etapa 19 |

## Pacotes do `package.json`

Todo pacote instalado e para que serve. Pacote novo entra aqui no mesmo commit.

| Pacote | Para quê |
|---|---|
| `next`, `react`, `react-dom` | framework |
| `payload`, `@payloadcms/next`, `@payloadcms/ui`, `@payloadcms/db-postgres`, `@payloadcms/richtext-lexical`, `graphql` | Payload e o banco (`graphql` é exigido pelo Payload) |
| `@payloadcms/translations` | painel em pt-BR |
| `@payloadcms/plugin-ecommerce` | carrinho, pedidos, variações (com um patch da loja: ver "Pendências" 1) |
| `@payloadcms/plugin-seo` | campos de SEO |
| `@payloadcms/plugin-form-builder` | formulários do CMS (bloco Form do exemplo) |
| `@payloadcms/plugin-search` | índice de busca dos produtos (coleção `search`, `src/plugins/search.ts`) |
| `@payloadcms/admin-bar`, `@payloadcms/live-preview-react` | barra do admin e pré-visualização ao vivo (exemplo) |
| `@jhb.software/payload-cloudinary-plugin`, `@payloadcms/plugin-cloud-storage` | mídia no Cloudinary (o segundo é exigido pelo primeiro) |
| `next-cloudinary` | foto da loja (`StoreImage`) |
| `cloudinary` (dev) | testes de mídia (conferem e apagam arquivos de teste no Cloudinary) |
| `sharp` | `pnpm brand` e testes de foto (`media-rules`, rede); o Payload não o usa (as fotos ficam no Cloudinary, sem redimensionar aqui) |
| `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `@tailwindcss/typography`, `tw-animate-css` | estilo, texto do CMS (`prose`) e animações dos componentes shadcn |
| `@radix-ui/react-*`, `class-variance-authority`, `clsx`, `tailwind-merge` | base dos componentes shadcn (`src/components/ui`) e `cn` |
| `lucide-react` | ícones (só por `ui/icon`) |
| `sonner` | toast (só por `ui/sonner`) |
| `embla-carousel-react`, `embla-carousel-auto-scroll`, `embla-carousel-autoplay` | carrossel (autoplay com pausa) |
| `prism-react-renderer` | bloco Code do CMS (exemplo) |
| `react-hook-form`, `@hookform/resolvers`, `zod` | formulários e validação |
| `@brazilian-utils/brazilian-utils`, `react-number-format` | CPF, CEP e celular |
| `mercadopago` | SDK do Mercado Pago: cria, lê, cancela e busca orders (`Order`, busca por `external_reference` na reconciliação da tentativa anterior do carrinho) e valida a assinatura do webhook; só no servidor (`src/payments/mercadopago/client.ts` e `webhook.ts`; `tests/int/mercadopago-secrets.int.spec.ts` impede import, mesmo indireto, por componente de navegador) |
| `cross-env`, `dotenv` | variáveis de ambiente dos scripts e do Playwright |
| `typescript`, `@types/*`, `tsx` | tipos e execução de TS (`tsx` carrega os e2e e o `test:perf` e roda `tests/helpers/seedHomeCli.ts`, que grava a home do protótipo no banco de teste antes do e2e e do `test:perf`, e o servidor falso de frete do e2e, `tests/helpers/fakeShipping.ts`) |
| `eslint`, `eslint-config-next`, `prettier` | lint e formatação |
| `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react` | testes de unidade/integração (`test:int`, ambiente jsdom) e os que usam a internet (`test:net`: sandbox do Mercado Pago, Cloudinary, mídia, sandbox do Melhor Envio, ViaCEP; `vitest.net.config.mts`) |
| `@playwright/test`, `@axe-core/playwright` | testes e2e, acessibilidade e metas de velocidade (`test:perf`) |
| `knip` | código e dependência sem uso |
| `pg-connection-string` (dev) | lê a `DATABASE_URL` como o próprio `pg` (host, porta e banco) na guarda que impede os testes de rodarem no banco de dev (`tests/helpers/testEnv.ts`) |
| `fontkit`, `png-to-ico` (dev) | `pnpm brand` (texto do logo em contorno, favicon `.ico`) |
| `dompurify` (só em `pnpm.overrides`, 3.4.17) | não é dependência direta: vem do editor de código do painel do Payload (`monaco-editor`, por `@payloadcms/ui`). Versão fixada na atualização de segurança de 03/11/2026; tirar o override quando o Payload trouxer sozinho uma versão igual ou mais nova |

## Não usar

- Better Auth (o Payload já faz login)
- Drizzle direto (o Payload gerencia o banco). Exceção da busca (etapa 7, aprovada pelo dono em 09/11/2026): o SQL de trigramas de `src/lib/search/query.ts` roda pelo `payload.db.drizzle` do próprio adaptador (`sql` de `@payloadcms/db-postgres`, sempre com parâmetros) e o índice GIN entra pelo `afterSchemaInit`; nenhum pacote do Drizzle no `package.json`
- TanStack Table (o painel do Payload já tem listas)
- Cloudflare R2 (pede cartão; usar Cloudinary)
- Construir à mão o que uma ferramenta acima já faz

## Dependências: idade mínima de 7 dias

- `pnpm-workspace.yaml` tem `minimumReleaseAge: 10080` (minutos = 7 dias). O pnpm só instala versão publicada há pelo menos 7 dias, inclusive dependência transitiva: versão maliciosa costuma ser retirada do registro antes disso.
- Versão nova de uma lib = a mais nova com 7+ dias (o próprio pnpm escolhe).
- Exceção só com `nome@versão` exato em `minimumReleaseAgeExclude`, com motivo e data de validade.
- Exceção atual: nenhuma. A lista temporária do lockfile anterior à regra saiu em 09/11/2026; o `test:int` falha se `minimumReleaseAgeExclude` voltar sem atualizar `tests/int/pnpm-release-age.int.spec.ts`.

## Cache do Next

- Limpeza só por `revalidateStoreTag` (`src/lib/cacheTags.ts`; o ESLint proíbe `revalidateTag` fora dele): `catalog` e `home-showcase` (preço, estoque, publicado) expiram na hora (`{ expire: 0 }`), as outras tags com `'max'` (a 1ª visita ainda recebe a página guardada). Nunca `'max'` numa tag "na hora": cancelaria a expiração pendente.

### Entre bancos

- Um build não pode reaproveitar o `.next/cache` feito com outro banco (prévia × produção, dev × teste): o cabeçalho, o rodapé e as categorias ficam no cache de dados (`unstable_cache`) sem prazo e só saem pelos hooks de revalidação do banco que os gravou. Trocou de banco: apagar `.next/cache/fetch-cache` antes do `pnpm build` (o `test:perf` já faz; o e2e apaga `.next/dev/cache/fetch-cache` antes do `pnpm dev`).

## Requisitos

- Node.js `^22.23.4 || >=24.22.1`
- pnpm

## Pendências (conferir ao construir)

1. Maturidade do plugin de e-commerce do Payload e como ligar o Mercado Pago nele. Conferido na etapa 2 (03/11/2026): o plugin **não** valida preço (aceita vazio, 0 ou decimal) nem a coerência das opções da variação (aceita duas opções do mesmo tipo); o projeto valida nos overrides (`src/fields/price.ts`, `src/fields/variantOptions.ts`). Produto com variações também precisa de preço (base; a variação vale na venda). SKU é único só dentro de cada coleção (produtos e variações têm índices separados; aceito: produto com variações não é vendido direto). Campo de preço do painel só aceita ponto decimal (etapa 14). Mercado Pago ligado na etapa 5 (04/11/2026) por `payments.paymentMethods` com adaptador próprio: o pedido nasce só no servidor, a partir do pagamento lido no Mercado Pago (`settlePayment`, chamada pelo webhook e pela reconciliação em `/checkout/estado` e em um novo `initiate` do mesmo carrinho), e o `confirmOrder` do plugin fica desligado (409). Desde 05/11/2026 o adaptador também busca pela `external_reference` para reconciliar a tentativa anterior do mesmo carrinho antes de cobrar de novo (desde 05/12/2026 na API de Orders, `order.search`, numa janela ancorada na data da tentativa). Em erro esperado, o endpoint `initiatePayment` do plugin responde HTTP 200 com o `{ error: true, status, message }` do adaptador, e o `initiatePayment` do cliente React do plugin lança `Error("true")` (passa o `error` booleano ao `Error`) e perde a mensagem; por isso as telas do checkout (Pix e Cartão) não usam o cliente do plugin: chamam o endpoint por `fetch` próprio (`initiateCheckoutPayment`, `src/components/Checkout/api.ts`), que lê sempre o corpo e mostra a `message` em pt-BR do servidor (etapa 11). **Patch no plugin (etapa 9, 11/11/2026):** `patches/@payloadcms__plugin-ecommerce@3.92.1.patch` (`pnpm patch`, registrado em `patchedDependencies` do `package.json`) corrige o `refreshCart()` do provider React, que no 3.92.1 relê o carrinho sem o segredo do convidado (toda outra leitura manda `secret`), é recusado pelo servidor e lança; a loja usa o `refreshCart()` para reler o carrinho que mudou em outra aba (`useCartActions`). O patch vale só para a versão exata: ao trocar a versão do plugin ele deixa de ser aplicado, e `tests/int/plugin-refresh-cart.int.spec.tsx` falha se o defeito continuar. Remover o patch quando o plugin corrigir o `refreshCart()` para carrinho de convidado (o teste continua). **Segredo do carrinho fora da URL (etapa 11, 07/12/2026, decisão do dono):** o mesmo patch faz o provider mandar o segredo do convidado no cabeçalho `X-Cart-Secret`, nunca na URL (a leitura do carrinho, `GET /api/carts/<id>`, e a transferência do carrinho no login, `PATCH`; antes, `?secret=`, que fica no log da hospedagem e no do `next dev`); no servidor, sem patch, o hook `cartSecretFromHeader` dos carrinhos (`src/collections/Carts/`, `beforeOperation`, antes da conferência de acesso) copia o cabeçalho para o `req.context.cartSecret` que a regra de acesso do plugin já lê. Provas: `tests/int/plugin-refresh-cart.int.spec.tsx` (o provider instalado sem `?secret=`), `tests/int/cart-secret-header.int.spec.ts` (a API pelo cabeçalho) e o e2e do Pagamento (nenhuma requisição com o segredo na URL). Ao trocar a versão do plugin, refazer as duas mudanças no patch novo. **StrictMode do dev (etapa 11, 26/11/2026):** com `reactStrictMode` (`next.config.ts`), o dev roda de novo os efeitos do provider do plugin ao montar a página, e o efeito que grava a chave `cart` no `localStorage` a apaga (o id do carrinho ainda não chegou; ela volta com ele). Por isso, só fora de produção, o `useCartState` (`src/components/Cart/useCartState.ts`) continua esperando pela chave vista no 1º desenho até a chave ou o carrinho aparecerem; na produção (sem a 2ª rodada do StrictMode) a espera não existe e nada mudou (commits `c4f7d9f` e `0e1a589`).
2. Plugin do Cloudinary (é da comunidade). Conferido na etapa 3: funciona com `disablePayloadAccessControl`; apagar mídia só pelo `payload.delete` (o hook apaga o arquivo; `payload.db.deleteMany` deixa órfão). O id público é o nome do arquivo sem extensão: `vela.jpg` e `vela.png` seriam o mesmo arquivo e um apagaria o outro, por isso `src/collections/Media.ts` recusa nome repetido com outra extensão. Variáveis validadas na subida (`src/lib/cloudinaryEnv.ts`).
3. Login com Google (o Payload não traz nativo): depois da 1ª venda (decisão do dono, 03/12/2026)
4. Banner de cookies (LGPD): etapa 21 do `docs/roadmap.md`
5. WhatsApp/contato para atendimento: etapa 21 do `docs/roadmap.md`

## Custo

- Desenvolvimento: zero (tudo local ou em plano grátis sem cartão)
- Lançamento: hospedagem (~US$ 5/mês), domínio e emissor de nota fiscal
