# Testes

> Objetivo: as cinco suítes, o que cada uma prova e como rodar sem estragar nada. · Ler antes de: escrever ou rodar teste. · Fonte de verdade de: suítes, configs, banco de teste, ajudantes.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

O que precisa passar em cada momento (mudança, commit, push) está no [Pronto](pronto.md). Este doc diz como as suítes funcionam.

## As suítes

| Comando | Ferramenta e config | O que roda | Fala com | Ritmo |
| --- | --- | --- | --- | --- |
| `pnpm test:int` | Vitest 5.1, `vitest.config.mts`, ambiente jsdom | Os `*.int.spec.ts(x)` de `tests/int/`, mais os `*.test.ts` de `scripts/check/`, `scripts/contrast/` e `scripts/launch/` | Banco de teste. Nunca serviço de fora | Um arquivo por vez (`fileParallelism: false`); 60 s por gancho |
| `pnpm test:net` | Vitest 5.1, `vitest.net.config.mts` (cópia da base, `include` próprio) | Os `*.net.spec.ts(x)` de `tests/net/` | Internet: sandbox do Mercado Pago, Cloudinary (pasta `test`), sandbox do Melhor Envio, ViaCEP e o `siteverify` da Cloudflare (`REAL_SITEVERIFY=1`) | 60 s por teste, 120 s por gancho |
| `pnpm test:e2e` | Playwright 1.66, `playwright.config.ts`, Chromium de computador | Os `*.e2e.spec.ts` de `tests/e2e/` | `pnpm dev` na porta 3000 e o frete falso na 3999; o servidor chama o `siteverify` da Cloudflare (chaves de teste) no cadastro (o `initiate` do pagamento é respondido pelo teste), e sobe fotos ao Cloudinary de teste (`admin`, `frontend` e `shop-images`) | 1 worker; 1 nova tentativa e instável reprova |
| `pnpm test:sandbox` | Playwright, `playwright.sandbox.config.ts` (o do e2e, com outra pasta de testes, o segredo do aviso e a conta do Mercado Pago conferida antes, `tests/helpers/sandboxSetup.ts`) | Os `*.sandbox.spec.ts` de `tests/sandbox/`: a compra inteira de verdade (abaixo) | O mesmo servidor do e2e (portas 3000 e 3999) e a internet: sandbox do Mercado Pago (SDK, Brick e API de Orders) e a Cloudflare (o `siteverify`) | 1 worker; 1 nova tentativa e instável reprova |
| `pnpm test:perf` | Playwright, `playwright.perf.config.ts`, celular Moto G4 (os specs do carrinho comprado, do F5 e do "Voltar" depois de sair, no computador; o `sign-out-cache`, no Moto G4 e também no Firefox de computador) | Os `*.spec.ts` de `tests/perf/` (abaixo) | `pnpm build` + `pnpm start` na porta 3000; Cloudinary (uma foto real por rodada) | 1 worker; 1 nova tentativa e instável reprova |

`pnpm test` roda só `test:int` e depois `test:e2e`.

### Por que um por vez

- Vitest: em paralelo, os arquivos disputam o ajuste automático do schema do Payload no mesmo banco (comentário em `vitest.config.mts`).
- E2e: o mesmo motivo; paralelo só depois das migrações (D-0008, P-2006).
- Perf: duas abas juntas dividem CPU e rede e mudam os números.

### O que cada Playwright sobe

| Config | Antes de subir | Servidor | Ao acabar |
| --- | --- | --- | --- |
| `playwright.config.ts` | Apaga `.next-e2e/dev/cache/fetch-cache`; grava no banco de teste a home do protótipo, o global "Frete" e o catálogo do e2e (`tests/helpers/seedHomeCli.ts --catalog-fixtures`) | Frete falso (`tests/helpers/fakeShipping.ts`, 3999) e `pnpm dev` (3000) na pasta de build própria `.next-e2e` (`E2E_DIST_DIR`), com `MELHOR_ENVIO_BASE_URL` e `VIACEP_BASE_URL` apontados para o falso. `globalSetup` (`tests/helpers/globalSetup.ts`) abre uma vez cada rota da lista dele, para nenhum teste pagar a compilação do dev | `globalTeardown` apaga o catálogo do e2e e a foto real |
| `playwright.perf.config.ts` | Apaga `.next/cache/fetch-cache`; grava home, um aviso real e o catálogo do e2e | `pnpm build` + `pnpm start`, com as chaves de teste do Turnstile e uma chave pública fictícia do Mercado Pago (o build para sem elas), uma chave falsa do Resend e `LOCAL_PRODUCTION_TEST=1`, que com o endereço em `http://localhost` dispensa a trava da subida da loja no ar (D-0057) | O mesmo `globalTeardown` |

Os dois sobem a loja sem o agendador da fila do pagamento (`PAYMENT_QUEUE_AUTORUN_OFF=1`; as tarefas curtas ainda rodam logo depois da resposta, pelo `kickPaymentQueue`) e nunca enviam e-mail. Também recusam servidor já de pé (`reuseExistingServer: false`): ele pode estar ligado ao banco de dev.

O endereço da loja nos dois configs é um só: `STORE_URL` em `tests/helpers/storeUrl.ts` (`http://localhost:3000`), usado como `baseURL` e pelos testes.

No `test:perf`, o `next start` roda em produção, que exige `TRUSTED_IP_HEADER`: o config usa `x-forwarded-for` quando o arquivo de ambiente de teste não traz outro ([variáveis](../08-operacao/ambiente.md)).

### Metas do `test:perf`

Nome do arquivo: `*.perf.spec.ts` mede velocidade no celular lento; `*.prod.spec.ts` confere o comportamento do build de produção, sem medir tempo. Os dois rodam no mesmo `pnpm test:perf`.

- Os `*.prod.spec.ts` usam o catálogo que a subida grava, uma vez. Nenhum deles o regrava nem o apaga: na produção o cache do catálogo não se refaz pelo `no-cache` dos ajudantes do dev (`tests/helpers/devCache.ts`).
- Os limites do login valem na produção e ficam na tabela do banco de teste entre rodadas: 10 senhas erradas por IP e 5 entradas por conta no mesmo IP, a cada 15 min. Teste que entra muitas vezes sorteia o IP (`signInFromNewIp` em `tests/helpers/fullAccount.ts`).

Celular lento (`tests/helpers/slowPhone.ts`): Moto G4, CPU 4× mais lenta e rede "Fast 3G" por CDP; LCP, CLS e INP medidos por `PerformanceObserver`.

| Arquivo | Mede |
| --- | --- |
| `tests/perf/home.perf.spec.ts` | Home: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms; e nenhum conteúdo de exemplo na home de produção |
| `tests/perf/category.perf.spec.ts` | Categoria do catálogo do e2e; INP ao abrir a gaveta de filtros e marcar uma Linha |
| `tests/perf/product.perf.spec.ts` | Produto 13 do catálogo do e2e, LCP na foto principal real (meta provisória de 2700 ms até a etapa 20, D-0061); INP ao trocar de Grande para Pequena |
| `tests/perf/not-found.prod.spec.ts` | 404 da loja (rota sem página, produto inexistente e rascunho); produto à venda com 200; painel sem CSS nem fontes da loja |
| `tests/perf/checkout-cache.prod.spec.ts` | Páginas do checkout (e o RSC delas) com `Cache-Control: no-store`; o `/carrinho` fora da regra |
| `tests/perf/sign-out-back.prod.spec.ts` | Sair da conta e apertar "Voltar": nada da conta aparece, nem por um quadro; quem segue logada volta à mesma página. Também com 2 abas: entrar, sair e trocar de conta em outra, com a internet boa e ruim. Só ele liga a memória de voltar do navegador, que o Playwright desliga; no Firefox dele não dá para ligar (P-2436 para o Safari) |
| `tests/perf/sign-out-cache.prod.spec.ts` | No Chromium e no Firefox: depois de sair, o navegador não guarda nenhuma resposta com dado da cliente, e o "Voltar" com a página lenta não mostra nada dela, em 8 páginas. Toda leitura (`GET`) com dado dela tem `no-store`, da `/api` ou não |
| `tests/perf/purchased-cart.prod.spec.ts` | O carrinho comprado na produção (P-1214), sem a espera do StrictMode que o e2e tem no dev: a Confirmação paga com o carrinho comprado ainda chegando (a leitura dele presa até o `pago`) recarrega uma vez e tira as chaves; reaberta com um carrinho novo, e o `pago` de outro carrinho, deixam as chaves; o carrinho já comprado no banco leva a Entrega ao `/carrinho` vazio com o aviso, e no produto deixa o cliente nele, com o "Adicionar" criando um carrinho novo. Uma cliente e um login só no arquivo; o carrinho novo vai até a Entrega (sem frete falso no perf) |
| `tests/perf/cart-reload.prod.spec.ts` | O F5 no `/carrinho` na produção (P-1214), com a leitura do carrinho presa até o login responder: o esqueleto, nunca "vazio", para o convidado (a chave salva segura a tela) e para a cliente logada (o carrinho da conta), e o carrinho chega. Um login |
| `tests/perf/security-headers.prod.spec.ts` | A CSP (rígida, com nonce em todo script, no checkout, na conta e no 404 de lá; básica na vitrine). Cabeçalhos de segurança (com HSTS) e sem `X-Powered-By` na loja, no painel, na API, no 404, no redirecionamento do checkout e no JS do Next. O redirecionamento do `redirects.ts` sai sem os cabeçalhos (o Next não aplica o `headers()` a ele): ali o teste confere só o destino e a falta do `X-Powered-By` |

A folga do LCP só é pequena no produto (P-2004).

## Banco de teste

Todo teste que toca o banco usa o banco do arquivo de ambiente de teste (`sitesetetoco_test`), nunca o de dev. Quem garante é `loadTestEnv` em `tests/helpers/testEnv.ts`, chamado pelo `vitest.setup.ts` e pelos configs do Playwright (o do sandbox, ao importar o do e2e). Ele para a rodada quando:

- o arquivo de ambiente de teste não existe ou não tem `DATABASE_URL`;
- a `DATABASE_URL` de teste aponta para o mesmo banco do dev. Compara host, porta e nome como o `pg` lê a URL (`sameDatabase`), ignorando senha, parâmetros e o sufixo `-pooler` do Neon;
- `CLOUDINARY_FOLDER` não é `test`.

A comparação dos bancos é provada por `tests/int/test-env.int.spec.ts` (só URLs de mentira; não lê os arquivos de ambiente); as outras paradas ainda não têm teste (P-2438).

## Simulações

| Simula | Onde | Usado por |
| --- | --- | --- |
| `next/cache`: `revalidateTag` e `revalidatePath` viram `vi.fn()`, `unstable_cache` vira passagem direta | `vitest.setup.ts` (provado por `tests/int/next-cache-mock.int.spec.ts`) | Todo o `test:int` e o `test:net` |
| O `siteverify` da Cloudflare (só o token de teste passa) | `installFakeSiteverify` em `tests/helpers/fakeSiteverify.ts`, ligado pelo `vitest.setup.ts` | Todo o `test:int`; o `test:net` usa o de verdade |
| Melhor Envio e ViaCEP | `tests/helpers/fakeShipping.ts`, `tests/helpers/fakeShippingRoutes.ts` | E2e e `test:sandbox` (o servidor falso); `tests/net/mercadopago.net.spec.ts` (as mesmas respostas, pelo `fakeShippingFetch`) |
| A rota da cotação da loja (`POST /carrinho/frete`) no `fetch` da página, com o `signal` abortado rejeitando como o de verdade | `fakeQuoteRoute` em `tests/helpers/fakeQuoteRoute.ts` | Int da Entrega e do frete |
| SDK JS do Mercado Pago e o Card Payment Brick | `tests/helpers/fakeMercadoPagoSdk.ts`, `tests/helpers/brickMarkup.ts` | E2e do checkout; o `brickMarkup.ts`, também no int (`brick-a11y`, `checkout-card-brick`) |
| Turnstile na tela | `tests/helpers/fakeTurnstile.ts` | E2e do checkout e do cadastro (`frontend.e2e.spec.ts`) e `test:sandbox` |
| Provider React do plugin de e-commerce | `tests/helpers/fakeEcommerce.tsx` | Int dos componentes do carrinho e do checkout, e de quem mostra o botão de compra (`catalog-results`, `product-showcase`, `product-view`, `shipping-calculator`) |
| O painel do Cartão no Pagamento: a guarda, o carrinho do plugin, o roteador, o Turnstile, a identificação do aparelho e o cliente do pagamento falsos (ligados pelo `vi.mock` de cada arquivo), o SDK do Mercado Pago falso em `window.MercadoPago` e o preparo de cada teste (`setupCardPanel`) | `tests/helpers/cardPanelFakes.ts`, `tests/helpers/cardPanel.tsx`; o comum aos dois painéis em `tests/helpers/paymentStep.tsx` | Int do Cartão (`checkout-card-*`) |
| O painel do Pix no Pagamento: a guarda, o carrinho do plugin, o roteador, a conta, o Turnstile e a identificação do aparelho falsos (ligados pelo `vi.mock` de cada arquivo), o `fetch` falso (o `initiate`, o Pix aberto, o estado da compra e o pagamento anterior), o relógio falso e o preparo de cada teste (`setupPixPanel`) | `tests/helpers/pixPanelFakes.ts`, `tests/helpers/pixPanel.tsx`; o comum aos dois painéis em `tests/helpers/paymentStep.tsx` | Int do painel do Pix (`checkout-pix-generate`, `-errors`, `-wait` e `-turnstile`) |
| Foto sem arquivo nem Cloudinary | `fakeMedia` em `tests/helpers/media.ts` | Int que precisa de produto com foto |
| Aviso de webhook assinado | `tests/helpers/mercadopagoWebhook.ts` | Int e net do pagamento, `test:sandbox` |
| Mercado Pago (a API: criar, ler, cancelar, buscar e a conta), Turnstile, ViaCEP e Melhor Envio do `initiate`, sem rede | `setupInitiateTests` em `tests/helpers/mercadopagoInitiate.ts` | Int do `initiate` (`mercadopago-initiate-*`, menos o `-guard`) e mais 3: `checkout-paid-pix-other-account`, `order-cancelled` e `mercadopago-two-payments` |
| O e-mail: com `NODE_ENV=test` a loja usa o adaptador que nunca envia (`QUIET_EMAIL_ADAPTER`, `src/lib/email.ts`), provado por `tests/int/email-adapter.int.spec.ts` | `src/lib/email.ts` | Todo o `test:int` e o `test:net`; o e2e sobe com a chave do Resend vazia e o perf com uma falsa |
| Limites por IP desligados (`RATE_LIMITS_OFF=1`) | `vitest.setup.ts` e o `webServer` do `playwright.config.ts`; os testes do limite os ligam de novo | `test:int`, `test:net`, e2e e `test:sandbox` (o config do `test:perf` não a define) |

Os e2e do checkout não pagam de verdade: usam o SDK falso e respondem o `initiate`, o estado da compra e o Pix aberto pelo `page.route`; o carrinho comprado é marcado direto no banco (`markCartPurchased` em `tests/helpers/checkoutE2e.ts`). Pagamento real no sandbox só no `test:net` (`tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts`, que testa o formulário real do cartão sem cobrar; sem a loja no navegador) e no `test:sandbox`.

### A compra no sandbox

O `test:sandbox` (`tests/sandbox/compra.sandbox.spec.ts`, D-0059) é a compra inteira com tudo de verdade menos o frete e o Turnstile na tela: cliente nova, carrinho, Entrega digitada, Pagamento com o Brick real ou o Pix, a order criada pelo servidor na conta de teste e o aviso entregue ao webhook.

| Caso | O que confere | Onde roda |
| --- | --- | --- |
| Cartão aprovado (titular `APRO`) | O pedido nasce do aviso, e 1 só, com o aviso entregue 2 vezes, como o Mercado Pago reenvia. R$ 57,80 na tentativa, no pago do Mercado Pago e no pedido; o estoque com 1 unidade a menos; a Confirmação com o código e "Meus pedidos" | Chromium, Firefox e celular |
| Cartão recusado (titular `OTHE`) | O motivo na tela, nada de pedido nem de baixa; o axe do Pagamento com o Brick real (1440 e 320 px), só no computador | Chromium, Firefox e celular |
| Pix aprovado (comprador "APRO") | O mesmo do cartão aprovado, com R$ 56,16 (o desconto só no produto) | Chromium, Firefox e celular |
| Aviso perdido | Cartão aprovado sem aviso: a conferência periódica (`runPaymentCheck`, a mesma função da fila) lê a order no Mercado Pago e cria o pedido | Só o Chromium do computador (regra do servidor) |
| Duas abas | O Pix gerado numa, reaberto na outra (o mesmo código), trocado pelo cartão e pago: o Pix sai no Mercado Pago, a 1ª aba avisa "Este código Pix foi cancelado…" e sai 1 pedido só | Só o Chromium do computador (regra do servidor) |

Como funciona:

- **O aviso** é entregue pelo próprio teste, por HTTP, assinado (`signedNotification` em `tests/helpers/mercadopagoWebhook.ts`), só depois que a API diz que aprovou.
- **Quem criou o pedido:** o teste segura no navegador as consultas do estado da compra até o aviso (`holdStatus`; sozinha, a tela leria o Mercado Pago depois de 10 s e criaria o pedido antes) e confere a origem no histórico (`paymentEvents.source`: `webhook`, ou `conferencia` no aviso perdido).
- **A CSP:** nenhuma violação em todos os casos, menos no aviso perdido, que não a olha. Pelo evento `securitypolicyviolation` da página, nos 3 navegadores, e pelo console do Chromium.
- **O Pix que o sandbox deixa `pending`** por mais de 60 s (P-2036): o teste o cancela no Mercado Pago, anota no registro e compra de novo com uma cliente nova, uma vez só (`tests/helpers/stuckPix.ts`). O "Pix aprovado no sandbox" do `test:net` faz o mesmo.
- **O estoque** do produto volta a 5 no começo de cada projeto.
- **O celular** é o Moto G4, o perfil do `test:perf`. O Firefox se instala uma vez com `pnpm exec playwright install firefox` (o `test:perf` também o usa, no `sign-out-cache`).

Limites:

- O servidor é o `pnpm dev`, com a CSP do desenvolvimento (`'unsafe-eval'` a mais): a CSP de produção com o Brick real não é provada aqui.
- Cada rodada deixa na conta de teste do Mercado Pago 12 orders, mais as das repetições. Numa rodada que falha no meio, pode sobrar um Pix pendente, que vence sozinho em até 60 min.
- O aviso real do Mercado Pago, pelo túnel, é teste de mão ([desenvolvimento local](../08-operacao/desenvolvimento-local.md)).

## Ajudantes

Tudo em `tests/helpers/`. Os principais:

| Ajudante | Para quê |
| --- | --- |
| `testEnv.ts` | Banco e pasta de teste (acima) |
| `seedHomeCli.ts`, `catalogFixtures.ts`, `realAnnouncement.ts` | Dados gravados antes do e2e e do perf |
| `shippingData.ts` | SKU, peso e medidas que um produto publicado exige |
| `checkoutData.ts`, `checkoutDelivery.tsx`, `paidOrder.ts` | Int: endereço, frete e contato válidos de um checkout; o preparo da Entrega (par do `cardPanel` e do `pixPanel`); e um pedido pago da conta, gravado como a liquidação o grava |
| `memoryStorage.ts`, `dropsSavedCartKeys.tsx` | Int de componente: um `localStorage` de memória (o do Node esconde o do jsdom) e o efeito do StrictMode que apaga as chaves do carrinho |
| `sandboxPurchase.ts` | O segredo com que o `test:sandbox` assina o aviso do Mercado Pago |
| `docs.ts` | Leitura dos documentos para os testes que os protegem (`docs-*.int.spec.ts`) |
| `cleanup.ts`, `globalTeardown.ts` | Apagam o que os testes gravaram, dependentes primeiro |
| `seedUser.ts`, `login.ts`, `emailCode.ts` | Usuário de teste, login e o código do e-mail |
| `devCache.ts` | Relê o cache do dev depois de mudar dados (fica: sem ele, 13 e2e leem dado velho; P-2023) |
| `axe.ts` | axe-core no jsdom, para testes de acessibilidade no `test:int` (sem contraste: o jsdom não calcula cor) |
| `slowPhone.ts` | Celular lento e medidas do `test:perf` |
| `guarded.ts`, `imports.ts`, `guardedFiles.mjs` | Base dos guardas de código (ver [guardas](guardas.md)) |
| `tokens.ts` | Cor de um token como o navegador a calcula (e2e do design system) |
| `productPhoto.ts` | Foto real no Cloudinary de teste e a limpeza dela (`test:perf`) |
| `touch.ts`, `browserFocus.ts`, `scriptless.ts` | Alvo de toque, foco e página sem JavaScript |
| `paymentQueue.ts` | Roda e esvazia a fila do pagamento, que não anda sozinha nos testes |
| `mercadopagoTestAccount.ts` | Confere que a conta do Mercado Pago é de teste antes de criar order (`test:net`, `test:sandbox`, `pnpm mp:test-account`) |
| `settle.ts` | Int de tela: deixa as promessas e os timers curtos rodarem dentro do `act` (relógio real) |
| `hydration.ts` | E2e: espera a hidratação (`expectHydrated`) e as fotos e fontes (`expectImagesAndFonts`), no lugar do `networkidle` (P-2010) |
| `storeUrl.ts` | Endereço da loja nos testes de navegador (acima) |
| `cartE2e.ts`, `catalogE2e.ts`, `checkoutE2e.ts` | E2e: o carrinho (o 13 na Pequena, "Adicionar", o mini-carrinho até a `/carrinho`), o catálogo do e2e gravado e apagado pelo spec (`registerCatalogFixtures`) e o checkout (conta, Entrega pronta, axe, carrinho comprado) |
| `logCalls.ts` | Cada chamada de log inteira, mesmo em várias linhas: base da trava de segredo em log ([guardas](guardas.md)) |

## Acessibilidade nos testes

- E2e: `@axe-core/playwright` em 8 arquivos (home, catálogo, busca, produto, carrinho, frete, 404, design system) e no ajudante do checkout (`tests/helpers/checkoutE2e.ts`). No checkout o fundo do `<main>` (e o número das etapas da Entrega) é um gradiente, e o axe deixa o contraste do texto em `incomplete`: o ajudante mede esse texto à parte, contra cada cor do gradiente, e reprova abaixo do mínimo (P-1216).
- Int: o mesmo axe-core pelo `tests/helpers/axe.ts`, nos testes de tela (por exemplo `error-summary`, `brick-a11y`, `checkout-card-*` e `checkout-delivery-*`). O `vitest.setup.ts` põe no jsdom o `AnimationEvent` que falta nele: sem isso o `onAnimationEnd` nunca dispara no teste.
- Com o Brick real do Mercado Pago: o axe roda também no `tests/net/card-brick.net.spec.ts` e no `test:sandbox`.
- Contraste: o gate `pnpm contrast` (ver [guardas](guardas.md)).

## Portas e cuidados

- `test:e2e` e `test:sandbox` precisam das portas 3000 e 3999 livres; `test:perf`, da 3000. Conferir com `ss -ltnp`. Servidor de outra pessoa (o `pnpm dev` do dono) só se para com o OK dele.
- Não rodar tsc, lint nem knip durante um e2e: a carga deixa testes instáveis.
- O e2e usa a pasta `.next-e2e`, separada da `.next` do `pnpm dev` do dono; como limpar o cache do dev está em [desenvolvimento local](../08-operacao/desenvolvimento-local.md).
- `test:e2e` grava em `test-results/e2e`, `test:sandbox` em `test-results/sandbox` e `test:perf` em `test-results/perf`. O relatório HTML do e2e não abre sozinho: `pnpm exec playwright show-report`.

## CI

Dois workflows em `.github/workflows/`:

- **Quando:** em todo push na `main` e nos ramos `claude/**`, e à mão (Actions > o workflow > "Run workflow").
- **Sem `pull_request`:** o trabalho é todo em ramos deste repositório, e a proteção da `main` confere os checks do commit, que o `push` já dá. Com os dois, cada push rodaria tudo duas vezes e passaria do limite de 20 máquinas ao mesmo tempo do plano grátis.
- **Pull request de fora ou com outro nome de ramo:** o de fork não roda nada. O de um ramo com outro nome (`dependabot/**`, `patch-N` da edição pela web) também não ganha o check: rodar "Run workflow" naquele ramo (o check fica no commit) ou levar o trabalho a um ramo `claude/…`.
- **A proteção da `main`** ("Proteger main"): só aceita um commit com o check "CI completa" verde, em modo estrito (o topo do ramo já contém a `main`) e sem fila de merge (P-2001). O caminho até ela: [git](../09-engenharia/git.md).
- **As máquinas:** as do GitHub (Ubuntu 24.04; repositório público: 4 CPU e 16 GB cada, sem custo), com o Node 26 (o do PC), o pnpm do `packageManager` e `pnpm install --frozen-lockfile`. Cada job que usa banco tem o seu Postgres 16.15 de serviço, com o banco `sitesetetoco_test`.

`ci.yml` (o que não depende de serviço de fora instável):

| Job | Máquinas | Roda | Segredos |
| --- | --- | --- | --- |
| `verificar` | 1 | `pnpm lint`, `tsc`, `format:check`, `knip`, `contrast` e a conferência dos grupos do e2e | Nenhum |
| `test-int` | 4 | `pnpm test:int --shard=N/4` (o Vitest ordena os arquivos pelo hash do caminho e dá a mesma quantidade a cada parte, não o mesmo tempo; um arquivo por vez em cada máquina, como no PC). O log inteiro de cada parte vira artefato (`test-int-log-N`, 14 dias) | Nenhum |
| `e2e` | 6 | `pnpm test:e2e` com os arquivos de um grupo de `.github/ci/e2e-grupos.txt` (abaixo), 1 worker, o próprio `pnpm dev` e o frete falso. Um push novo no mesmo ramo cancela a rodada anterior do `ci.yml` | Cloudinary de teste só no grupo 6 (o único que sobe fotos) |
| `perf` | 1 | `pnpm test:perf`: o `next build` dele é a prova do build | Cloudinary de teste |
| `resultado` ("CI completa") | 1 | Verde só com todos os de cima verdes; falha, cancelado ou pulado reprova: o nome único para a proteção da `main` (P-2001) | Nenhum |

`internet.yml` ("Testes com internet"), separado para a falha de um serviço de fora não se confundir com a do código:

| Job | Roda | Segredos |
| --- | --- | --- |
| `test-net` | `pnpm test:net` (com o Chromium: o `card-brick.net` abre o formulário do cartão) | Mercado Pago, Cloudinary e Melhor Envio de teste |
| `sandbox` | `pnpm test:sandbox` (Chromium, Firefox e celular) | Mercado Pago de teste |

- **Uma rodada do `internet.yml` por vez**, de qualquer ramo (`concurrency: testes-com-internet`): as compras de dois ramos nunca se misturam na conta de teste do Mercado Pago. Dentro dela, os dois jobs rodam juntos (cada um só lê o que criou, pela própria referência).
- **A que já começou nunca é cancelada** (uma compra cortada deixa um Pix pendente); das que esperam, o GitHub mantém só a mais nova.
- **Fica fora da "CI completa"** e da proteção da `main`: um vermelho ali se lê à mão (o Pix do sandbox às vezes fica pendente, P-2036).

A rodada inteira leva uns 11 min (medido em 17/12/2026): os jobs esperam máquina livre.

### Grupos do e2e

O e2e roda com 1 worker (P-2006), e a divisão é por arquivo, em grupos fixos (`.github/ci/e2e-grupos.txt`), pelo tempo medido. O `--shard` do Playwright divide pela quantidade de testes, e os arquivos do checkout, os mais lentos, cairiam juntos.

- Cada arquivo roda sozinho (os que usam o catálogo do e2e o gravam eles mesmos).
- O `verificar` roda `.github/ci/conferir-grupos-e2e.sh`, que reprova se um arquivo de teste de `tests/e2e/` (o padrão do Playwright, também em subpasta) ficar fora dos grupos, aparecer em dois ou não existir. Cada máquina do e2e confere também a quantidade de grupos contra a matriz (`strategy.job-total`).
- O grupo 6 é o único que recebe o Cloudinary: `admin`, `frontend` e `shop-images` ficam nele.
- Arquivo novo: pôr no grupo mais leve.

### Foto de referência da CI

O Ubuntu da CI desenha a borda das letras diferente do Arch do PC (medido: 1% dos pixels do `/design-system`). Na CI (`GITHUB_ACTIONS`), o `playwright.config.ts` compara com uma referência própria, com `-ci` no nome (`design-system-1440-chromium-linux-ci.png`); no PC, com a de sempre. Sem a referência da CI no repositório, o teste de foto falha na CI (sem nova tentativa: não conta como instável) e o artefato `e2e-5` traz a imagem tirada lá: conferir a olho contra a do PC e fazer o commit. Mudança visual de propósito regera as duas.

### Ambiente e segredos

`.github/ci/ambiente-de-teste.sh` escreve o arquivo de ambiente de teste da máquina (os configs do Vitest e do Playwright o leem sozinhos, pelo `loadTestEnv`).

- Cada job passa só os segredos de que precisa; o resto fica com valor falso. Só o `verificar`, sem segredo, copia as variáveis para os passos seguintes (o `knip` precisa).
- Segredo pedido e vazio, ou com espaço, quebra de linha ou caractere especial (o leitor do arquivo corta o valor no `#`), para o job com o NOME, nunca o valor.

Os segredos (Settings > Secrets and variables > Actions > Repository secrets), cada um com o mesmo valor do arquivo de ambiente de teste do PC:

| Segredo | Usado por |
| --- | --- |
| `TESTE_CLOUDINARY_CLOUD_NAME`, `TESTE_CLOUDINARY_API_KEY`, `TESTE_CLOUDINARY_API_SECRET` | `e2e` (grupo 6), `perf`, `test-net` |
| `TESTE_MERCADOPAGO_ACCESS_TOKEN`, `TESTE_MERCADOPAGO_PUBLIC_KEY` (da conta de TESTE; o `test:sandbox` confere antes de comprar) | `test-net`, `sandbox` |
| `TESTE_MELHOR_ENVIO_TOKEN`, `TESTE_MELHOR_ENVIO_CONTACT_EMAIL` (sandbox) | `test-net` |

Fixos, sem segredo: o segredo do aviso do Mercado Pago (os testes assinam o aviso com o valor do próprio arquivo; o `test:sandbox` usa o dele), as chaves de teste públicas do Turnstile e o `CLOUDINARY_FOLDER=test`.

### Segurança

- Permissão só de leitura (`contents: read`), `persist-credentials: false`, nenhum `pull_request_target`.
- Ações só oficiais (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`) e a do pnpm, fixadas por SHA; o comentário diz a versão.
- Sem `pull_request`: código de fora (fork) não roda na CI nem chega perto dos segredos. Os segredos ficam fora do `$GITHUB_ENV`: só no `env:` do passo que escreve o arquivo de ambiente de teste e nos processos de teste que o leem.
- Dependabot ([ADR 0003](../10-decisoes/adr/0003-atualizacao-de-dependencias.md)), se entrar: hoje os ramos dele nem disparam a CI; ao ligar, os runs dele recebem só os segredos do Dependabot (cadastrar lá os `TESTE_*` ou pular os jobs com segredo para `dependabot[bot]`).
- O repositório é público: o log de cada job e os artefatos ficam visíveis. O GitHub mascara os segredos no log; por isso nenhum log do `test:net` nem do `test:sandbox` vira artefato. Do sandbox, na falha, saem as gravações do Playwright (`sandbox`, 7 dias). Os artefatos (log do `test:int`; relatório e gravações, só na falha) só têm valores falsos ou o que o navegador vê (chave pública, cartões de teste).

### O que fica fora da CI

- O túnel com o aviso real do Mercado Pago: teste de mão ([desenvolvimento local](../08-operacao/desenvolvimento-local.md)).
- `pnpm check:launch`: fora do `check:full` também (roda antes do lançamento).
- As revisões e os screenshots de 1440 e 320 px das telas tocadas ([Pronto](pronto.md)) e o olho do dono.
- O e2e não fica 100% sem internet: o cadastro chama o `siteverify` da Cloudflare de verdade no servidor (chaves de teste públicas), no PC e na CI. O `initiate` do pagamento é respondido pelo teste (o único que chega ao servidor é recusado pelo login, antes do anti-robô): quem prova o anti-robô do pagamento são o `test:net` e o `test:sandbox`.

## O que falta

As pendências de teste e CI estão nas [pendências](../02-planejamento/pendencias.md): seções 11.2 e 20. As que mais aparecem numa rodada: instáveis no e2e (P-2002 no carrinho, P-2068 no catálogo, P-2046 no checkout), no `tests/int/shipping-calculator.int.spec.tsx` com a CPU ocupada (P-2038) e no `test:net` (P-2069); contornos de cache do e2e (P-2023); paralelo (P-2006).
