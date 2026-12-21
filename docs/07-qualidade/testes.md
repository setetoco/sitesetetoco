# Testes

> Objetivo: as quatro suítes, o que cada uma prova e como rodar sem estragar nada. · Ler antes de: escrever ou rodar teste. · Fonte de verdade de: suítes, configs, banco de teste, ajudantes.
> Conferido contra o código em: 2026-12-20, commit 70517b9 (os specs do carrinho comprado no `test:perf`, P-1214).

O que precisa passar em cada momento (mudança, commit, push) está no [Pronto](pronto.md). Este doc diz como as suítes funcionam.

## As suítes

| Comando | Ferramenta e config | O que roda | Fala com | Ritmo |
| --- | --- | --- | --- | --- |
| `pnpm test:int` | Vitest 5.1, `vitest.config.mts`, ambiente jsdom | Os `*.int.spec.ts(x)` de `tests/int/`, mais os `*.test.ts` de `scripts/check/`, `scripts/contrast/` e `scripts/launch/` | Banco de teste. Nunca serviço de fora | Um arquivo por vez (`fileParallelism: false`); 60 s por gancho |
| `pnpm test:net` | Vitest 5.1, `vitest.net.config.mts` (cópia da base, `include` próprio) | Os `*.net.spec.ts(x)` de `tests/net/` | Internet: sandbox do Mercado Pago, Cloudinary (pasta `test`), sandbox do Melhor Envio, ViaCEP | 60 s por teste, 120 s por gancho |
| `pnpm test:e2e` | Playwright 1.66, `playwright.config.ts`, Chromium de computador | Os `*.e2e.spec.ts` de `tests/e2e/` | `pnpm dev` na porta 3000 e o frete falso na 3999 | 1 worker; 1 nova tentativa e instável reprova |
| `pnpm test:sandbox` | Playwright, `playwright.sandbox.config.ts` (o do e2e, com outra pasta de testes, o segredo do aviso e a conta do Mercado Pago conferida antes, `tests/helpers/sandboxSetup.ts`) | Os `*.sandbox.spec.ts` de `tests/sandbox/`: a compra inteira de verdade (abaixo) | O mesmo servidor do e2e (portas 3000 e 3999) e a internet: sandbox do Mercado Pago (SDK, Brick e API de Orders) e a Cloudflare (o `siteverify`) | 1 worker; 1 nova tentativa e instável reprova |
| `pnpm test:perf` | Playwright, `playwright.perf.config.ts`, celular Moto G4 (os specs do carrinho comprado e do F5, no computador) | Os `*.spec.ts` de `tests/perf/` (abaixo) | `pnpm build` + `pnpm start` na porta 3000; Cloudinary (uma foto real por rodada) | 1 worker; 1 nova tentativa e instável reprova |

`pnpm test` roda só `test:int` e depois `test:e2e`.

### Por que um por vez

- Vitest: em paralelo, os arquivos disputam o ajuste automático do schema do Payload no mesmo banco (comentário em `vitest.config.mts`).
- E2e: o mesmo motivo; paralelo só depois das migrações (D-0008, P-2006).
- Perf: duas abas juntas dividem CPU e rede e mudam os números.

### O que cada Playwright sobe

| Config | Antes de subir | Servidor | Ao acabar |
| --- | --- | --- | --- |
| `playwright.config.ts` | Apaga `.next-e2e/dev/cache/fetch-cache`; grava no banco de teste a home do protótipo, o global "Frete" e o catálogo do e2e (`tests/helpers/seedHomeCli.ts --catalog-fixtures`) | Frete falso (`tests/helpers/fakeShipping.ts`, 3999) e `pnpm dev` (3000) na pasta de build própria `.next-e2e` (`E2E_DIST_DIR`), com `MELHOR_ENVIO_BASE_URL` e `VIACEP_BASE_URL` apontados para o falso. `globalSetup` (`tests/helpers/globalSetup.ts`) abre uma vez cada rota da lista dele, para nenhum teste pagar a compilação do dev | `globalTeardown` apaga o catálogo do e2e e a foto real |
| `playwright.perf.config.ts` | Apaga `.next/cache/fetch-cache`; grava home, um aviso real e o catálogo do e2e | `pnpm build` + `pnpm start`, com as chaves de teste do Turnstile e uma chave pública fictícia do Mercado Pago (o build para sem elas) | O mesmo `globalTeardown` |

Os dois recusam servidor já de pé (`reuseExistingServer: false`): ele pode estar ligado ao banco de dev.

O endereço da loja nos dois configs é um só: `STORE_URL` em `tests/helpers/storeUrl.ts` (`http://localhost:3000`), usado como `baseURL` e pelos testes.

No `test:perf`, o `next start` roda em produção, que exige `TRUSTED_IP_HEADER`: o config usa `x-forwarded-for` quando o arquivo de ambiente de teste não traz outro ([variáveis](../08-operacao/ambiente.md)).

### Metas do `test:perf`

Nome do arquivo: `*.perf.spec.ts` mede velocidade no celular lento; `*.prod.spec.ts` confere o comportamento do build de produção, sem medir tempo. Os dois rodam no mesmo `pnpm test:perf`. Os `*.prod.spec.ts` usam o catálogo que a subida grava, uma vez: na produção o cache do catálogo não se refaz pelo `no-cache` dos ajudantes do dev (`tests/helpers/devCache.ts`), então nenhum deles o regrava nem o apaga. O limite do login (10 por IP a cada 15 min) vale na produção e fica na tabela do banco de teste entre rodadas: a rodada inteira faz 2 logins (e 1 a mais em cada nova tentativa depois de uma falha).

Celular lento (`tests/helpers/slowPhone.ts`): Moto G4, CPU 4× mais lenta e rede "Fast 3G" por CDP; LCP, CLS e INP medidos por `PerformanceObserver`.

| Arquivo | Mede |
| --- | --- |
| `tests/perf/home.perf.spec.ts` | Home: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms |
| `tests/perf/category.perf.spec.ts` | Categoria do catálogo do e2e; INP ao abrir a gaveta de filtros e marcar uma Linha |
| `tests/perf/product.perf.spec.ts` | Produto 13 do catálogo do e2e, LCP na foto principal real (meta provisória de 2700 ms até a etapa 20, D-0061); INP ao trocar de Grande para Pequena |
| `tests/perf/not-found.prod.spec.ts` | 404 da loja (rota sem página, produto inexistente e rascunho); produto à venda com 200; painel sem CSS nem fontes da loja |
| `tests/perf/checkout-cache.prod.spec.ts` | Páginas do checkout (e o RSC delas) com `Cache-Control: no-store`; o `/carrinho` fora da regra |
| `tests/perf/purchased-cart.prod.spec.ts` | O carrinho comprado na produção (P-1214), sem a espera do StrictMode que o e2e tem no dev: a Confirmação paga com o carrinho comprado ainda chegando (a leitura dele presa até o `pago`) recarrega uma vez e tira as chaves; reaberta com um carrinho novo, e o `pago` de outro carrinho, deixam as chaves; o carrinho já comprado no banco leva a Entrega ao `/carrinho` vazio com o aviso, e no produto deixa o cliente nele, com o "Adicionar" criando um carrinho novo. Uma cliente e um login só no arquivo; o carrinho novo vai até a Entrega (sem frete falso no perf) |
| `tests/perf/cart-reload.prod.spec.ts` | O F5 no `/carrinho` na produção (P-1214), com a leitura do carrinho presa até o login responder: o esqueleto, nunca "vazio", para o convidado (a chave salva segura a tela) e para a cliente logada (o carrinho da conta), e o carrinho chega. Um login |
| `tests/perf/security-headers.prod.spec.ts` | Cabeçalhos de segurança (com HSTS) e sem `X-Powered-By` na loja, no painel, na API, no 404, no redirecionamento do checkout e no JS do Next. O redirecionamento do `redirects.ts` sai sem os cabeçalhos (o Next não aplica o `headers()` a ele): ali o teste confere só o destino e a falta do `X-Powered-By` |

A folga do LCP é pequena (P-2004, P-1101).

## Banco de teste

Todo teste que toca o banco usa o banco do arquivo de ambiente de teste (`sitesetetoco_test`), nunca o de dev. Quem garante é `loadTestEnv` em `tests/helpers/testEnv.ts`, chamado pelo `vitest.setup.ts` e pelos dois configs do Playwright. Ele para a rodada quando:

- o arquivo de ambiente de teste não existe ou não tem `DATABASE_URL`;
- a `DATABASE_URL` de teste aponta para o mesmo banco do dev. Compara host, porta e nome como o `pg` lê a URL (`sameDatabase`), ignorando senha, parâmetros e o sufixo `-pooler` do Neon;
- `CLOUDINARY_FOLDER` não é `test`.

Provado por `tests/int/test-env.int.spec.ts` (só URLs de mentira; não lê os arquivos de ambiente).

## Simulações

| Simula | Onde | Usado por |
| --- | --- | --- |
| `next/cache`: `revalidateTag` e `revalidatePath` viram `vi.fn()`, `unstable_cache` vira passagem direta | `vitest.setup.ts` (provado por `tests/int/next-cache-mock.int.spec.ts`) | Todo o `test:int` e o `test:net` |
| Melhor Envio e ViaCEP | `tests/helpers/fakeShipping.ts`, `tests/helpers/fakeShippingRoutes.ts` | E2e |
| A rota da cotação da loja (`POST /carrinho/frete`) no `fetch` da página, com o `signal` abortado rejeitando como o de verdade | `fakeQuoteRoute` em `tests/helpers/fakeQuoteRoute.ts` | Int da Entrega e do frete |
| SDK JS do Mercado Pago e o Card Payment Brick | `tests/helpers/fakeMercadoPagoSdk.ts`, `tests/helpers/brickMarkup.ts` | E2e do checkout |
| Turnstile | `tests/helpers/fakeTurnstile.ts` | E2e do checkout |
| Provider React do plugin de e-commerce | `tests/helpers/fakeEcommerce.tsx` | Int dos componentes do carrinho e do checkout |
| O painel do Cartão no Pagamento: a guarda, o carrinho do plugin, o roteador, o Turnstile, a identificação do aparelho e o cliente do pagamento falsos (ligados pelo `vi.mock` de cada arquivo), o SDK do Mercado Pago falso em `window.MercadoPago` e o preparo de cada teste (`setupCardPanel`) | `tests/helpers/cardPanelFakes.ts`, `tests/helpers/cardPanel.tsx`; o comum aos dois painéis em `tests/helpers/paymentStep.tsx` | Int do Cartão (`checkout-card-*`) |
| O painel do Pix no Pagamento: a guarda, o carrinho do plugin, o roteador, a conta, o Turnstile e a identificação do aparelho falsos (ligados pelo `vi.mock` de cada arquivo), o `fetch` falso (o `initiate`, o Pix aberto, o estado da compra e o pagamento anterior), o relógio falso e o preparo de cada teste (`setupPixPanel`) | `tests/helpers/pixPanelFakes.ts`, `tests/helpers/pixPanel.tsx`; o comum aos dois painéis em `tests/helpers/paymentStep.tsx` | Int do painel do Pix (`checkout-pix-generate`, `-errors`, `-wait` e `-turnstile`) |
| Foto sem arquivo nem Cloudinary | `fakeMedia` em `tests/helpers/media.ts` | Int que precisa de produto com foto |
| Aviso de webhook assinado | `tests/helpers/mercadopagoWebhook.ts` | Int e net do pagamento |
| Mercado Pago (a API: criar, ler, cancelar, buscar e a conta), Turnstile, ViaCEP e Melhor Envio do `initiate`, sem rede | `setupInitiateTests` em `tests/helpers/mercadopagoInitiate.ts` | Int do `initiate` (`mercadopago-initiate-create`, `-retry`, `-old-pix`, `-inputs`, `-attempt` e `-card`) |
| Limites por IP desligados (`RATE_LIMITS_OFF=1`) | `vitest.setup.ts` e o `webServer` do `playwright.config.ts`; os testes do limite os ligam de novo | `test:int`, `test:net`, e2e e `test:sandbox` (o config do `test:perf` não a define) |

Os e2e do checkout não pagam de verdade: usam o SDK falso e respondem o `initiate`, o estado da compra e o Pix aberto pelo `page.route`; o carrinho comprado é marcado direto no banco (`markCartPurchased` em `tests/helpers/checkoutE2e.ts`). Pagamento real no sandbox só no `test:net` (`tests/net/mercadopago.net.spec.ts`, `tests/net/card-brick.net.spec.ts`, sem a loja no navegador) e no `test:sandbox`.

O `test:sandbox` (`tests/sandbox/compra.sandbox.spec.ts`, parte 7 do checkout) é a compra inteira com tudo de verdade menos o frete e o Turnstile na tela: cliente nova, carrinho, Entrega digitada, Pagamento com o Brick real (cartão `APRO` aprovado, `OTHE` recusado) ou o Pix do comprador "APRO" (o sandbox o aprova sozinho; quando o deixa `pending` por mais de 60 s, o teste cancela esse Pix no Mercado Pago, anota no registro e compra de novo com uma cliente nova, uma vez só; o "Pix aprovado no sandbox" do `test:net` faz o mesmo: P-2036, escolha do dono em 21/12/2026, `tests/helpers/stuckPix.ts`), a order criada pelo servidor na conta de teste e o aviso entregue pelo próprio teste ao webhook, por HTTP, assinado (`signedNotification` em `tests/helpers/mercadopagoWebhook.ts`), só depois que a API diz que aprovou. Para provar que o pedido nasceu do aviso, o teste segura no navegador as consultas do estado da compra até o aviso (`holdStatus`; sozinha, a tela leria o Mercado Pago depois de 10 s e criaria o pedido antes) e confere a origem no histórico (`paymentEvents.source`: `webhook`, ou `conferencia` no aviso perdido). Confere 1 pedido só (o aviso vai 2 vezes, como o Mercado Pago reenvia), o valor exato (cartão R$ 57,80; Pix R$ 56,16, com o desconto só no produto) na tentativa, no pago do Mercado Pago e no pedido, o estoque com 1 unidade a menos (volta a 5 no começo de cada projeto), a Confirmação com o código, "Meus pedidos" e nenhuma violação da CSP (pelo evento `securitypolicyviolation` da página, nos 3 navegadores, e pelo console do Chromium); no recusado, nada de pedido nem de baixa, e o axe do Pagamento com o Brick real (1440 e 320 px). O aviso perdido: cartão aprovado sem aviso, e a conferência periódica (`runPaymentCheck`, a mesma função da fila) lê a order no Mercado Pago e cria o pedido. As duas abas: o Pix gerado numa, reaberto na outra (o mesmo código), trocado pelo cartão e pago; o Pix sai no Mercado Pago, a 1ª aba avisa "Este código Pix foi cancelado…" e sai 1 pedido só. Roda no computador, no Chromium e no Firefox (escolha do dono, 17/12/2026; o Firefox se instala uma vez com `pnpm exec playwright install firefox`), e no celular (Moto G4, o perfil do `test:perf`, só Chromium); o axe só no computador; o aviso perdido e as duas abas, que são regra do servidor, só no Chromium do computador. Limites: o servidor é o `pnpm dev`, com a CSP do desenvolvimento (`'unsafe-eval'` a mais), então a CSP de produção com o Brick real não é provada aqui; e cada rodada deixa na conta de teste do Mercado Pago 12 orders (mais as das repetições) (numa rodada que falha no meio, pode sobrar um Pix pendente, que vence sozinho em até 60 min). Sem túnel: o túnel (aviso real do Mercado Pago) é teste de mão ([desenvolvimento local](../08-operacao/desenvolvimento-local.md)).

## Ajudantes

Tudo em `tests/helpers/`. Os principais:

| Ajudante | Para quê |
| --- | --- |
| `testEnv.ts` | Banco e pasta de teste (acima) |
| `seedHomeCli.ts`, `catalogFixtures.ts`, `realAnnouncement.ts`, `shippingData.ts` | Dados gravados antes do e2e e do perf |
| `cleanup.ts`, `globalTeardown.ts` | Apagam o que os testes gravaram, dependentes primeiro |
| `seedUser.ts`, `login.ts` | Usuário de teste e login |
| `devCache.ts` | Relê o cache do dev depois de mudar dados (contorno a revisar, P-2023) |
| `axe.ts` | axe-core no jsdom, para testes de acessibilidade no `test:int` (sem contraste: o jsdom não calcula cor) |
| `slowPhone.ts` | Celular lento e medidas do `test:perf` |
| `guarded.ts`, `imports.ts` | Base dos guardas de código (ver [guardas](guardas.md)) |
| `tokens.ts` | Cor de um token como o navegador a calcula (e2e do design system) |
| `productPhoto.ts` | Foto real no Cloudinary de teste e a limpeza dela (`test:perf`) |
| `touch.ts`, `browserFocus.ts`, `scriptless.ts` | Alvo de toque, foco e página sem JavaScript |
| `settle.ts` | Int de tela: deixa as promessas e os timers curtos rodarem dentro do `act` (relógio real) |
| `hydration.ts` | E2e: espera a hidratação (`expectHydrated`) e as fotos e fontes (`expectImagesAndFonts`), no lugar do `networkidle` (P-2010) |
| `storeUrl.ts` | Endereço da loja nos testes de navegador (acima) |
| `cartE2e.ts`, `catalogE2e.ts`, `checkoutE2e.ts` | E2e: o carrinho (o 13 na Pequena, "Adicionar", o mini-carrinho até a `/carrinho`), o catálogo do e2e gravado e apagado pelo spec (`registerCatalogFixtures`) e o checkout (conta, Entrega pronta, axe, carrinho comprado) |
| `logCalls.ts` | Cada chamada de log inteira, mesmo em várias linhas: base da trava de segredo em log ([guardas](guardas.md)) |

## Acessibilidade nos testes

- E2e: `@axe-core/playwright` em 8 arquivos (home, catálogo, busca, produto, carrinho, frete, 404, design system) e no ajudante do checkout (`tests/helpers/checkoutE2e.ts`). No checkout o fundo do `<main>` (e o número das etapas da Entrega) é um gradiente, e o axe deixa o contraste do texto em `incomplete`: o ajudante mede esse texto à parte, contra cada cor do gradiente, e reprova abaixo do mínimo (P-1216).
- Int: o mesmo axe-core pelo `tests/helpers/axe.ts`, nos testes de tela (por exemplo `error-summary`, `brick-a11y`, `checkout-card-*` e `checkout-delivery-*`).
- Contraste: o gate `pnpm contrast` (ver [guardas](guardas.md)).

## Portas e cuidados

- `test:e2e` e `test:sandbox` precisam das portas 3000 e 3999 livres; `test:perf`, da 3000. Conferir com `ss -ltnp`. Servidor de outra pessoa (o `pnpm dev` do dono) só se para com o OK dele.
- Não rodar tsc, lint nem knip durante um e2e: a carga deixa testes instáveis.
- O e2e usa a pasta `.next-e2e`, separada da `.next` do `pnpm dev` do dono; como limpar o cache do dev está em [desenvolvimento local](../08-operacao/desenvolvimento-local.md).
- `test:e2e` grava em `test-results/e2e`, `test:sandbox` em `test-results/sandbox` e `test:perf` em `test-results/perf`. O relatório HTML do e2e não abre sozinho: `pnpm exec playwright show-report`.

## CI

`.github/workflows/ci.yml`, em todo pull request e em todo push na `main`. Ainda não rodou nenhuma vez: a `main` ainda não tem o arquivo e o trabalho segue nos ramos `claude/project-thread-*`, sem pull request ([git](../09-engenharia/git.md)). A 1ª execução confere a P-2003.

- Um job (`verificar`, Ubuntu 24.04, 30 min no máximo), Node 24 e o pnpm do `packageManager`, `pnpm install --frozen-lockfile`.
- Na ordem: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm format:check`, `pnpm exec knip`, `pnpm contrast` e `pnpm test:int`.
- Banco: Postgres 16.15 de serviço, com o banco `sitesetetoco_test`.
- O passo "Ambiente de teste" escreve o arquivo de ambiente de teste só com valores falsos (o `test:int` nunca fala com serviço de fora) e põe os mesmos valores no ambiente dos passos seguintes: o `knip` carrega o `payload.config`, que para sem as variáveis.
- O log inteiro do `test:int` fica como artefato (`test-int-log`, 14 dias).
- Ações fixadas por SHA; permissão só de leitura; um push novo no mesmo ramo cancela a rodada anterior.
- O e2e, o perf, o `test:net` e o build ainda não entram (precisam de chaves de sandbox): P-2001.

## O que falta

As pendências de teste e CI estão na etapa 20 das [pendências](../02-planejamento/pendencias.md): o resto da CI (P-2001), a 1ª execução da CI (P-2003), instáveis (P-2002 no e2e do carrinho, P-2038 no `tests/int/shipping-calculator.int.spec.tsx` com a CPU ocupada), contornos de cache do e2e (P-2023), paralelo (P-2006) e as esperas do pagamento (P-2010).
