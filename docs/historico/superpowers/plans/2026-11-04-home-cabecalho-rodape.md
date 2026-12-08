# Home, cabeçalho e rodapé (Etapa 6) Implementation Plan

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **Executado:** etapa 6 fechada em 05/11/2026 (commits `92f55f6` a `docs: close stage 6`, base `60b04d5`), com revisão por tarefa e revisão final independente depois do fechamento. Registro histórico: `[x]` = feito; `[ ]` = não feito, com o motivo ao lado. Onde a execução divergiu do plano, a linha "Desvio" da tarefa diz o que ficou. Regras atuais: `docs/design.md` (Identidade 9, "Cabeçalho e rodapé", Ícones 4 e 6, Acessibilidade 9). Os filtros `pnpm test:int -- <nomes>` dos passos não filtram (o script ignora): os testes focados rodaram com `pnpm exec vitest run --config ./vitest.config.mts <arquivo>`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Home, cabeçalho e rodapé idênticos a `docs/prototypes/home.html`, com todo conteúdo editável no painel, exemplos fictícios só em desenvolvimento e metas medidas de velocidade, acessibilidade e SEO.

**Architecture:** Conteúdo em três lugares do Payload: global `header` (avisos, submenus, institucional, extras), global `footer` (faixa, colunas, SEO, legal) e página `home` (coleção `pages`) montada com blocos novos em `src/blocks/home/`. Todo item fictício leva o campo `isExample`; `isVisible()` esconde exemplo em produção e `ExampleSeal` marca em dev. Cada bloco roda dentro de um `BlockBoundary` (erro de render esconde só o bloco) e busca dados com `safely()` (erro de consulta idem); só as partes interativas são de cliente.

**Tech Stack:** Next.js 16.4 · Payload 3.92 (+ plugin de e-commerce) · Tailwind 4 (tokens) · Embla 8.6 + `embla-carousel-autoplay@8.6.0` (novo, aprovado) · Vitest + Testing Library · Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-04-home-cabecalho-rodape-design.md` (ler inteiro antes de cada tarefa) + `docs/prototypes/home.html` (fonte do visual, dos textos e da ordem) + `docs/design.md`.

## Global Constraints

- Fidelidade: layout, ordem, títulos, itens e textos iguais ao protótipo. Divergências permitidas: correções de WCAG 2.2 AA (lista do spec), as decisões do spec e as deste plano (cabeçalho preso, títulos dos submenus).
- Exemplo nunca em produção: `isVisible(isExample, env)` é `false` quando `env === 'production'` e `isExample === true`. Blocos só de exemplo (Ofertas da semana, Quem compra recomenda, Saberes do axé, Newsletter, Favoritos) nunca renderizam em produção, mesmo com `isExample` desmarcado.
- Produção decidida no servidor: o componente de servidor calcula `isProduction = process.env.NODE_ENV === 'production'` e passa como prop; nenhum componente lê `NODE_ENV` sozinho (assim os testes só passam a prop).
- Tokens só de `src/app/(app)/tokens.css`. Pasta refeita entra **na mesma tarefa** em `tests/helpers/guarded.ts` **e** em `BASE_FILES` de `eslint.config.mjs` (as duas listas andam juntas). Token novo só se nenhum papel existente servir, com motivo escrito no `tokens.css`; mudou token → `pnpm contrast`; proporção nova → `src/utilities/tokenScales.ts`.
- Componentes únicos: `Price`, `StoreImage`, `Icon`, `ui/button` (dourado no máximo 1 por tela), `toast`, `EmptyState`, `Logo`.
- Labels do painel (campos e blocos, singular e plural) em pt-BR; `tests/int/admin-pt-br.int.spec.ts` confere. Código em inglês; tokens e texto em português.
- Carrossel do hero: 6 s; barra de avisos: 5 s; ambos com pausa; movimento reduzido = parado até o usuário pedir.
- Mais vendidos: `BEST_SELLERS = { minDistinctProducts: 8, windowDays: 30, limit: 8 }`; contam pedidos com `status` `processing` ou `completed`.
- Metas: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms (home, celular, rede lenta, build de produção).
- Revalidação: sempre `revalidateTag(tag, 'max')` ou `revalidatePath(path)` (a forma com 1 argumento está obsoleta no Next 16 e quebra o `tsc`), e só quando `!req.context.disableRevalidate` (padrão de `src/collections/Pages/hooks/revalidatePage.ts`). Fora de uma requisição do Next, o `revalidateTag` lança erro: o `vitest.setup.ts` passa a simular `next/cache` (como `tests/net/product-data.net.spec.ts:11`), e todo código de teste/seed que grava pelo Local API num processo fora do Next passa `context: { disableRevalidate: true }`.
- Testes nunca escrevem as frases proibidas pelo `check:launch` (ele varre `tests/`): para provar que não há sobra/exemplo, usar `findLeftovers(html, 'home')` de `scripts/launch/leftovers.ts` e esperar `[]`.
- Depois de mudar coleção/global: `pnpm generate:types`; componente novo do painel: `pnpm generate:importmap`.
- Dependência: `pnpm add embla-carousel-autoplay@8.6.0` (mesma versão do `embla-carousel-react` instalado); registrar em `docs/stack.md`.
- ⚠️ **Parar e pedir ok ao dono antes de:** (a) remover campo de coleção/global (`navItems` do `header` na Task 6 e do `footer` na Task 8): o ajuste automático do Payload apaga a coluna e pode pedir confirmação no terminal (e travar o `pnpm dev` não interativo do e2e) — depois do ok, rodar `pnpm dev` uma vez no terminal com o banco de dev e uma com o de teste, e aceitar; só se perdem os menus do exemplo do Payload; (b) rodar o seed no banco de dev (Task 12): ele **apaga tudo** (pedidos, transações, produtos e as fotos no Cloudinary — `src/endpoints/seed/index.ts:131-140`).
- Commits pequenos, mensagem em inglês, com a linha `Co-Authored-By` da sessão. Sem push.

## Review Focus

1. Banco de dev com exemplos levado para produção → nada fictício aparece. Teste: build de produção com a home semeada (Task 15) confirma que o hero e os blocos reais existem **e** que `findLeftovers` e o selo de exemplo dão vazio.
2. Painel com bloco vazio (hero sem slide, vitrine sem produto, categoria sem ícone, global vazio) → bloco some, página não quebra. Teste: unit de cada bloco com dados vazios retorna `null` (Tasks 9–11) e unit da página com todos os blocos vazios (Task 12).
3. Texto longo do painel (aviso, slide, nome de produto) em 320 px → sem rolagem lateral nem corte do nome. Teste: e2e em 320 px com textos de 120 caracteres (Task 14).
4. Teclado no cabeçalho: submenu, gaveta e paleta abrem/fecham com Enter/Esc e devolvem o foco; foco nunca sob o cabeçalho preso. Teste: e2e de teclado (Task 14).
5. Produto com variação ou esgotado na vitrine → não adiciona variação errada; mostra "Ver opções" ou "Esgotado". Teste: unit do `ProductCard` e da vitrine (Task 10).

---

### Task 1: Base de exemplo, erro isolado e guardas

**Files:**
- Create: `src/lib/example.ts`, `src/fields/isExample.ts`, `src/components/store/ExampleSeal.tsx`, `src/lib/safely.ts`, `src/blocks/BlockBoundary.tsx` (cliente)
- Modify: `scripts/launch/leftovers.ts` (categoria nova), `tests/helpers/guarded.ts` e `eslint.config.mjs` (+ `src/blocks/home`), `vitest.setup.ts` (simula `next/cache`)
- Test: `tests/int/example-content.int.spec.tsx`, `tests/int/safely.int.spec.tsx`, `scripts/launch/leftovers.test.ts`

**Interfaces:**
- Produces: `isVisible(isExample: boolean | null | undefined, env: string): boolean` · `isExampleOnlyVisible(env: string): boolean` (`env !== 'production'`) · `envOf(isProduction: boolean): 'production' | 'development'` · `isExampleField(): CheckboxField` (`name: 'isExample'`, label "Conteúdo de exemplo", `admin.description` "Só aparece no ambiente de desenvolvimento, com o selo EXEMPLO.", `defaultValue: false`) · `<ExampleSeal show={boolean} />` (selo "EXEMPLO" no canto do bloco, texto lido pelo leitor de tela) · `safely<T>(label: string, fn: () => Promise<T>, log?: (msg: string, err: unknown) => void): Promise<T | null>` · `<BlockBoundary name={string}>{children}</BlockBoundary>` (error boundary de cliente: erro de render de um filho, inclusive componente de servidor, vira `null` e `console.error` com o `name`).

- [x] **Step 1: testes que falham.** `example-content`: `isVisible(true,'production')===false`, `isVisible(true,'development')===true`, `isVisible(false,'production')===true`, `isVisible(undefined,'production')===true`, `isExampleOnlyVisible('production')===false`; `ExampleSeal show` mostra "EXEMPLO", `show={false}` nada. `safely`: resolve → valor; lança → `null` e `log` uma vez com o `label`. `BlockBoundary`: filho que lança some e o irmão ao lado continua na tela. `leftovers.test`: linha com `BEMVINDO`, `00.000.000/0001-00` ou `5511999999999` gera sobra "Exemplo do protótipo".
- [x] **Step 2:** `pnpm test:int -- example-content safely leftovers` → FAIL.
- [x] **Step 3:** implementar. Regra nova: `{ category: 'Exemplo do protótipo', pattern: /BEMVINDO|00\.000\.000\/0001-00|5511999999999|\+12 mil/ }` (o `src/endpoints/seed/homeExamples.ts` da Task 12 terá `BEMVINDO` e o CNPJ: o `check:launch` reprova enquanto ele existir). Header, Footer, Banner, `error.tsx` e `not-found.tsx` do exemplo só entram nos guardas quando forem refeitos (Tasks 7, 8 e 13).
- [x] **Step 4:** PASS; `pnpm test:int` inteiro continua verde com o `next/cache` simulado. **Step 5:** quebrar `isVisible` (sempre `true`) → falha; desfazer. Commit `feat: example-content flag, error isolation and launch rule`.

- Desvio: o `BlockBoundary` usa o `catchError` de `next/error` (não engole `notFound`/`redirect`); o erro de componente de servidor é isolado pelo `safely()` da consulta.

### Task 2: Autoplay do carrossel com pausa

**Files:**
- Modify: `package.json` (`pnpm add embla-carousel-autoplay@8.6.0`), `src/components/ui/carousel.tsx`, `src/components/ui/icon.tsx` (`pause`, `play`), `docs/stack.md`, `docs/design.md` (Acessibilidade 9)
- Test: `tests/int/carousel-motion.int.spec.ts` (estender)

**Interfaces:**
- Produces: `<CarouselPlayPause />` (dentro de `<Carousel>`; `ui/button` com rótulo visível "Pausar" / "Reproduzir") · `useCarouselAutoplay(): { available: boolean; playing: boolean; toggle(): void }`. Autoplay: `Autoplay({ delay, stopOnInteraction: false, stopOnMouseEnter: true, stopOnFocusIn: true })`.

- [x] **Step 1: testes que falham:** com movimento reduzido, `withoutAutoMotion` segue tirando o `autoScroll`, mas mantém o `autoplay` com `playOnInit: false` (ajustar o teste atual): nada anda sozinho e o botão nasce "Reproduzir"; "Reproduzir" chama `play()`; "Pausar" chama `stop()` e o rótulo vira "Reproduzir"; sem autoplay, `CarouselPlayPause` não renderiza.
- [x] **Step 2–4:** FAIL → implementar (atualizar o comentário de `withoutAutoMotion` e a regra 9: parado com movimento reduzido, anda só se o usuário pedir) → PASS. **Step 5:** quebrar o `toggle`; desfazer. Commit `feat: carousel autoplay with pause control`.

### Task 3: Ícones das categorias e lista cacheada

**Files:**
- Modify: `src/components/ui/icon.tsx`, `src/collections/Categories.ts` (campo `icon` + hooks), `src/endpoints/seed/index.ts` (categorias criadas **uma a uma**, na ordem de `CATEGORIES`, com o ícone)
- Create: `src/lib/categoryIcons.ts`, `src/utilities/getCategories.ts`
- Test: `tests/int/icon.int.spec.tsx` (estender), `tests/int/category-icons.int.spec.ts`

**Interfaces:**
- Produces: `CATEGORY_ICONS: Record<string, IconName>` (`goblet` Firmas, `medal` Pingentes, `droplet` Aromaterapia, `gem` Pedrarias, `leaf` Naturais, `key` Chaveiros, `flame` Velas, `beads` Guias; padrão `heptagram`) · campo `icon` (select, label "Ícone", opcional) · `type NavCategory = { id: number; title: string; slug: string; icon: IconName; href: string }` (`href` = `/shop?category=<id>`: a `/shop` atual filtra por id) · `getCategories(): Promise<NavCategory[]>` (ordem `createdAt` = ordem do cadastro; a mesma no menu, na fileira e no rodapé; `unstable_cache`, tag `categories`) · hooks `afterChange`/`afterDelete` de `categories`: `revalidateTag('categories', 'max')`.

- [x] **Step 1:** testes que falham: cada valor de `CATEGORY_ICONS` existe em `ICON_NAMES`; sem ícone → `heptagram`; hook chama `revalidateTag('categories', 'max')`; com `context.disableRevalidate` não chama. `goblet` e `beads` próprios via `createLucideIcon`, desenho de `home.html` L1869 e L1918 (Ícones 4).
- [x] **Step 2–4:** FAIL → implementar → PASS; `pnpm generate:types`. **Step 5:** quebra do fallback; commit `feat: category icons and cached category list`.

- Desvio: `medal`/`flame` do Lucide viraram `pendant`/`candle` próprios, e `gem`/`key` também próprios, com o desenho do protótipo (fidelidade); sort `['createdAt','id']` para empate.

### Task 4: Conteúdo do cabeçalho no painel

**Files:**
- Modify: `src/globals/Header.ts`
- Create: `src/globals/hooks/revalidateGlobal.ts`
- Test: `tests/int/header-global.int.spec.ts`

**Interfaces:**
- Produces campos novos do global `header` (o `navItems` antigo continua até a Task 6):
  - `announcements`: array (máx. 5) de `{ text (obrigatório), highlight (trecho em destaque, opcional), isExample }`.
  - `megaMenus`: array de `{ category: relationship categories (obrigatório), columns: array (máx. 2) de { title, links: array de link() }, feature: { kicker, text, link: link() }, isExample }`.
  - `institutional`: grupo `{ label (padrão "Institucional"), columns: array de { title, links }, feature: { kicker, text, link }, isExample }`.
  - `extras`: grupo `{ showFavorites: checkbox, exampleWhatsapp: text, isExample }`.
  - `searchSuggestions`: grupo `{ recent: array de { term }, popular: array de { term }, isExample }`.
- `revalidateGlobal(tag: string): GlobalAfterChangeHook` → `revalidateTag(tag, 'max')` (respeita `disableRevalidate`); `header` usa `global_header` (a tag de `getCachedGlobal`).

- [x] **Step 1:** testes que falham: os campos acima existem com `isExample`; o hook chama `revalidateTag('global_header', 'max')`.
- [x] **Step 2–4:** FAIL → implementar → PASS; `pnpm generate:types`; `admin-pt-br` verde. **Step 5:** quebra proposital; commit `feat: header global content fields`.

### Task 5: Barra de avisos

**Files:**
- Create: `src/components/Header/AnnouncementBar.tsx` (cliente)
- Modify: `src/app/(app)/tokens.css` (`altura-avisos` 38 px, do `--h-announce` do protótipo, com motivo)
- Test: `tests/int/announcement-bar.int.spec.tsx`

**Interfaces:**
- Produces: `<AnnouncementBar items={Announcement[]} isProduction={boolean} />`, `Announcement = { text: string; highlight?: string | null; isExample?: boolean | null }`.

- [x] **Step 1:** testes (timers falsos) que falham: exemplos somem com `isProduction`; troca a cada 5000 ms; "Pausar avisos" para; "Fechar aviso" remove a barra; movimento reduzido → nasce pausada; 0 itens → `null`; 1 item → sem pausa; sem `aria-live`; altura `altura-avisos` fixa.
- [x] **Step 2–4:** FAIL → implementar (visual `.announce`, L90–111) → PASS; `pnpm contrast`. **Step 5:** quebra proposital; commit `feat: announcement bar`.

- Desvio: o mouse em cima e o foco pausam a barra enquanto duram (como o carrossel); fade de saída com o token `duracao-media`; ao fechar, o foco vai ao próximo elemento visível (nunca ao `<body>`).

### Task 6: Cabeçalho principal, busca e mini-carrinho

**Files:**
- Rewrite: `src/components/Header/index.tsx`, `src/components/Header/index.client.tsx`, `src/components/Cart/index.tsx` (passa a exportar o `MiniCart`)
- Create: `src/components/Header/SearchPalette.tsx`, `src/components/Header/AccountLink.tsx`, `src/components/Cart/MiniCart.tsx`
- Delete: `src/components/Header/index.css`, `src/components/Cart/CartModal.tsx` e o que o knip acusar sem uso em `src/components/Cart/` (`EditItemQuantityButton`, `DeleteItemButton`, `OpenCart`); `navItems` do global `header` (⚠️ parar e pedir ok, ver Global Constraints) e as linhas dele em `src/endpoints/seed/index.ts`
- Modify: `src/lib/imageUsages.ts` (uso `cartThumb`), `src/app/(app)/tokens.css` (`altura-menu-categorias` 46 px, do `--h-nav`; `scroll-padding` = altura do que fica preso)
- Test: `tests/int/header.int.spec.tsx`, `tests/int/store-image.int.spec.tsx` (estender)

**Interfaces:**
- Consumes: `Logo`, `getCategories` (Task 3), global `header` (Task 4), `AnnouncementBar` (Task 5), `useCart` de `@payloadcms/plugin-ecommerce/client/react` (como `src/components/Cart/AddToCart.tsx`), `whatsappUrl()` de `src/lib/brand.ts`.
- Produces: `<Header />` (servidor) → `<HeaderClient header categories isProduction />`.
  - **O que fica preso** (`sticky`, `z-fixo`): só a linha principal (`altura-cabecalho` 76 / `altura-cabecalho-movel` 60) e, a partir de `lg`, o menu de categorias (`altura-menu-categorias`). A barra de avisos e a busca do celular rolam com a página. Condensar = sombra e esconder o slogan do logo por opacidade; nenhuma altura muda (sem CLS). `scroll-padding-top` = soma das alturas presas em cada faixa.
  - `SearchPalette`: `ui/dialog`, atalho `/` e o campo do celular, Enter → `router.push('/shop?q=' + encodeURIComponent(term))`, sugestões só com `isVisible`, botão "Fechar busca".
  - `AccountLink`: deslogado "Entrar / ou cadastrar" → `/login`; logado "Olá, <primeiro nome de `user.name`>" → `/account`.
  - `MiniCart`: itens reais (`StoreImage` uso `cartThumb` 1:1 com `sizes` da miniatura do protótipo; nome, qtd, `Price`), "Remover" (`removeItem`), subtotal, "Finalizar compra" → `/checkout`; barra de frete grátis e "Ver carrinho completo" só como exemplo; vazio → `EmptyState` com "Ver produtos". Título do mini-carrinho fica dentro do diálogo (fora da ordem de títulos da página).
- O `logo.tsx` antigo ainda é usado pelo rodapé: sai na Task 8. `src/components/Header` entra nos guardas na Task 7 (o `MobileMenu` antigo ainda existe aqui).

- [x] **Step 1:** testes que falham: logo com nome "Loja 7 Toco" e link `/`; logado "Olá, Maria" para `name: 'Maria Silva'`; `cartThumb` em `IMAGE_USAGES`; botão "Carrinho, N itens"; "Entrar ou cadastrar" com nome acessível no celular; WhatsApp só com `whatsappUrl()` real ou exemplo visível; Favoritos só em dev com `showFavorites`; paleta abre com `/` e pelo campo do celular, Enter → `/shop?q=vela`, Esc e "Fechar busca" fecham e devolvem o foco; mini-carrinho vazio → estado vazio.
- [x] **Step 2–4:** FAIL → implementar (visual `.header-main`, L1355–1430) → PASS; `pnpm generate:types`; `pnpm exec knip`; `pnpm lint`; `pnpm contrast`. **Step 5:** quebra proposital (nome do carrinho); commit `feat: store header with search palette and mini cart`.

- Desvio: ícones do cabeçalho desenhados do protótipo, pulso do contador do carrinho (parado com movimento reduzido), `MiniCart.tsx` nos guardas; "Entrar" visível no celular (decisão do dono no brainstorming). `MobileMenu` antigo adaptado a `NavCategory[]` até a Task 7.

### Task 7: Menu de categorias, submenus e gaveta do celular

**Files:**
- Create: `src/components/Header/CategoryNav.tsx`, `src/components/Header/MegaMenu.tsx`
- Rewrite: `src/components/Header/MobileMenu.tsx`
- Modify: `tests/helpers/guarded.ts` e `eslint.config.mjs` (+ `src/components/Header`)
- Test: `tests/int/category-nav.int.spec.tsx`

**Interfaces:**
- Consumes: `NavCategory[]` (Task 3), `Header['megaMenus']`, `Header['institutional']` (Task 4), `ui/sheet` (foco, inerte, Esc).
- Produces: `<CategoryNav categories megaMenus institutional isProduction />` e `<MobileMenu … />`. Títulos das colunas do submenu ("Por linha", "Por material"…) **não são títulos de seção** (o protótipo usa `h3`): viram texto com `id` que rotula a lista (`aria-labelledby`), para não bagunçar a ordem de títulos da página.

- [x] **Step 1:** testes que falham: categorias na ordem do cadastro com o `href` de `NavCategory`; com submenu visível → botão `aria-expanded` que abre o painel; sem submenu visível (produção + exemplo) → link simples; Esc fecha e devolve o foco; um submenu por vez; "Institucional" some sem coluna visível; nenhum `h1–h6` dentro do submenu; a gaveta lista as categorias e fecha com "Fechar menu".
- [x] **Step 2–4:** FAIL → implementar (visual `.cat-nav`/`.mega` L1440–1720, `.drawer` L1804–1858) → PASS; guardas verdes. **Step 5:** quebra proposital; commit `feat: category nav, mega menus and mobile drawer`.

- Desvio: a linha principal do cabeçalho tem 76 px (`.header-main` do protótipo) e o `scroll-padding` conta a divisória; painel aberto por clique não fecha ao tirar o mouse.

### Task 8: Rodapé

**Files:**
- Modify: `src/globals/Footer.ts` (campos novos; remove `navItems` — ⚠️ parar e pedir ok), `src/endpoints/seed/index.ts` (linhas do `navItems` do rodapé), `tests/helpers/guarded.ts` e `eslint.config.mjs` (+ `src/components/Footer`)
- Rewrite: `src/components/Footer/index.tsx`; Delete: `src/components/Footer/menu.tsx`, `src/components/icons/logo.tsx` (último uso sai aqui)
- Test: `tests/int/footer.int.spec.tsx`

**Interfaces:**
- Consumes: `revalidateGlobal` (Task 4), `getCategories`, `Logo`, `isVisible`, `findLeftovers`.
- Produces campos do global `footer`: `trust` (array de `{ icon: select de IconName, text, isExample }`), `about` (textarea), `paymentMethods` (array de `{ label, isExample }`), `columns` (array de `{ title, links: array de { link(), isExample } }`; a coluna "Categorias" é automática), `seo` (`{ title, text, isExample }`), `legal` (`{ cnpj, isExample, madeWith }`). Hook `revalidateGlobal('global_footer')`.

- [x] **Step 1:** testes que falham: "© {ano em São Paulo} Loja 7 Toco"; CNPJ, "Boleto" e frases da faixa somem com `isProduction`; coluna Categorias real; "Acompanhar pedido" real; `findLeftovers(container.innerHTML, 'footer')` → `[]` (sem escrever as frases proibidas no teste); hook com a tag `global_footer`.
- [x] **Step 2–4:** FAIL → implementar (visual L2523–2600) → PASS; `pnpm generate:types`; `pnpm exec knip`. **Step 5:** quebra proposital; commit `feat: store footer`.

- Desvio: remoção do `navItems` do rodapé em duas fases (só a remoção, depois os campos novos) para o ajuste automático do banco de teste não pedir confirmação; as 4 linhas do exemplo foram esvaziadas pelo Local API antes. Títulos de coluna `h2`.

### Task 9: Blocos do topo da home (categorias, hero, destaques)

**Files:**
- Create: `src/blocks/home/CategoryIcons/{config.ts,Component.tsx}`, `src/blocks/home/HeroOrixas/{config.ts,Component.tsx,Slides.client.tsx}`, `src/blocks/home/FeatureCards/{config.ts,Component.tsx}`
- Modify: `src/collections/Orixas.ts` (campo `throne`), `src/endpoints/seed/index.ts` (`throne` dos 12, texto exato do protótipo), `src/collections/Pages/index.ts` (registrar blocos; `layout` deixa de ser `required`), `src/blocks/RenderBlocks.tsx`, `src/lib/imageUsages.ts` (uso `heroSlide`), `src/app/(app)/tokens.css` (`altura-hero` 400 px e `altura-hero-movel` 230 px, do `.hero`/`.hero-visual` do protótipo)
- Test: `tests/int/home-top-blocks.int.spec.tsx`

**Interfaces:**
- Consumes: `getCategories`, `CarouselPlayPause` (Task 2), `StoreImage`, `Price`, `isVisible`, `safely`, `BlockBoundary`.
- Produces:
  - Campo `throne` em `orixas` (text, label "Trono", ex.: "Trono do Conhecimento", "Trono da Lei e do Tempo"); o seed preenche com o texto do protótipo (L1940–2030). Hook `afterChange` de `orixas`: `revalidatePath('/')`.
  - `categoryIcons` `{ title (padrão "Categorias populares"), viewAllLabel ("Ver todas" → `/shop`) }`.
  - `heroOrixas` `{ kicker, title (o único `h1` da página), text, primaryLink: link(), secondaryLink: link(), slides: array de { orixa: relationship orixas (obrigatório), image: upload media } }`. Rótulo do slide = `orixa.title` + `orixa.throne`; sem foto = desenho provisório (heptagrama + nome + Trono). Foto: uso `heroSlide`, preenche a caixa (`c_fill`, `g_auto`), sem proporção fixa: a altura vem de `altura-hero`/`altura-hero-movel`; `sizes` ≈ 54% de 1176 px a partir de `lg`, `100vw` abaixo; 1º slide com `preload`, os outros lazy.
  - `heroPrimaryLabel(mode: 'bestSellers' | 'picked'): string` → "Ver mais vendidos" / "Ver destaques". O botão primário só aparece quando a página tem um bloco `productShowcase` (leva a `#mais-vendidos`); `RenderBlocks` passa `{ hasShowcase: boolean; showcaseMode: 'bestSellers' | 'picked' }` ao hero (nesta tarefa, `showcaseMode` fixo em `'picked'`; a Task 10 liga ao real).
  - `featureCards` `{ cards: array (máx. 3) de { kicker, title, product: relationship products, priceFromCents, linkLabel, isExample } }` (com produto, preço e link do produto; "a partir de" com `Price`).
  - `RenderBlocks`: cada bloco novo dentro de `<BlockBoundary name={blockType}>`, sem o `my-16` do template (espaço `gap-secao`); `blockName` vira `id` quando existe.

- [x] **Step 1:** testes que falham: cada bloco com dados vazios → `null`; hero com um `h1` igual ao `title`; slides com "Oxóssi" + "Trono do Conhecimento" e "Iansã" + "Trono da Lei e do Tempo"; 1º slide com foto tem `preload`; "Pausar" presente; sem `productShowcase` na página, o botão primário não aparece; cards de exemplo somem com `isProduction`; o hook de `orixas` chama `revalidatePath('/')`.
- [x] **Step 2–4:** FAIL → implementar (visual L1860–2066) → PASS; `pnpm generate:types`; `pnpm contrast`. **Step 5:** quebra proposital; commit `feat: home top blocks (categories, hero, feature cards)`.

- Desvio: espaço entre os blocos da home segue o protótipo (cada bloco com a própria margem: categorias 8 px, hero 20 px, cartões 40 px), não o `gap-secao` uniforme; o botão primário do hero sempre leva a `#mais-vendidos` (sem campo de link no painel), dourado por fidelidade (único dourado da tela; o dono pode rever); helper único de "a partir de" em `src/lib/productPrice.ts`.

### Task 10: Vitrine "Mais vendidos" com sorteio diário

**Files:**
- Create: `src/lib/showcase.ts`, `src/blocks/home/ProductShowcase/{config.ts,Component.tsx,Tabs.client.tsx}`, `src/blocks/home/ExampleProductCard.tsx`
- Modify: `src/components/store/ProductCard.tsx` (disponibilidade `hasOptions`), `src/collections/Products/index.ts` (hook: `revalidateTag('home-showcase', 'max')` e `revalidatePath('/')`), `src/collections/Pages/index.ts`, `src/blocks/RenderBlocks.tsx` (`showcaseMode` real), `src/blocks/home/HeroOrixas/Component.tsx`
- Test: `tests/int/showcase.int.spec.ts`, `tests/int/product-showcase.int.spec.tsx`, `tests/int/store-components.int.spec.tsx` (estender)

**Interfaces:**
- Produces:
  - `pickShowcase(input: { sales: Map<number, number>; candidates: number[]; dayKey: string }): { mode: 'bestSellers' | 'picked'; ids: number[] }` (pura: `bestSellers` quando `sales.size >= BEST_SELLERS.minDistinctProducts`, por quantidade desc e id asc; senão embaralhamento determinístico pela `dayKey`; até `limit`).
  - `saoPauloDayKey(now: Date): string` (`yyyy-MM-dd` em `TIME_ZONE`).
  - `ShowcaseProduct = { id: number; slug: string; title: string; cents: number /* priceInBRL */; category?: string; image?: StoreImageData /* 1ª foto da gallery */; hasVariants: boolean /* enableVariants */; inStock: boolean /* sem variação: inventory > 0; com variação: alguma variante com inventory > 0 */ }`.
  - `getShowcase(): Promise<{ mode: 'bestSellers' | 'picked'; products: ShowcaseProduct[] }>` (pedidos `processing`/`completed` dos últimos 30 dias, soma das quantidades por produto; candidatos = publicados com `inStock`; `unstable_cache` tag `home-showcase`, `revalidate: 3600`).
  - `ProductCard`: nova disponibilidade `hasOptions` → ação vira link "Ver opções" para o `href` do produto (sem `onAddToCart`).
  - Bloco `productShowcase` `{ title (padrão "Mais vendidos"), tabs: checkbox, viewAllLabel, exampleCards: array de { name, category, cents, oldCents, rating, reviews, badge, stockNote }, isExample }`, `id="mais-vendidos"`. Título mostrado: "Mais vendidos" em `bestSellers`, "Destaques" em `picked`. Exemplo visível → `exampleCards` com `ExampleProductCard` (nota, preço antigo, desconto, aviso de estoque, selo) e `ExampleSeal`. Real: `ProductCard` com `onAddToCart` via `useCart().addItem` (sem variação), `hasOptions` (com variação), `soldOut` (sem estoque).

- [x] **Step 1:** testes que falham: 7 produtos vendidos → `picked`; 8 → `bestSellers` na ordem certa; mesma `dayKey` → mesma lista, outra → outra ordem; `saoPauloDayKey(new Date('2026-11-05T02:30:00Z'))` → `2026-11-04`; título "Destaques" em `picked`; `ProductCard` `hasOptions` mostra o link "Ver opções" e não chama `addItem`; esgotado → "Esgotado" bloqueado; lista vazia → `null`; exemplo some com `isProduction`; hero mostra "Ver mais vendidos" com `showcaseMode: 'bestSellers'`.
- [x] **Step 2–4:** FAIL → implementar (visual L2068–2232) → PASS; `pnpm generate:types`. **Step 5:** quebra proposital (mínimo 8 → 7); commit `feat: home product showcase with daily pick and best sellers`.

- Desvio: o hook de `products` revalida só produto publicado (criar no painel quebrava); variações também revalidam; abas da vitrine são rádios nativos; a baixa de estoque do webhook não revalida a vitrine (anotado na etapa 14 do roadmap).

### Task 11: Blocos do meio e do fim da home

**Files:**
- Create em `src/blocks/home/`: `PurposeCards/`, `EditorialStory/`, `WeeklyOffers/`, `SocialProof/`, `BlogTeaser/`, `Newsletter/` (cada um `config.ts` + `Component.tsx`; `Newsletter/Form.client.tsx`)
- Modify: `src/collections/Pages/index.ts`, `src/blocks/RenderBlocks.tsx`
- Test: `tests/int/home-content-blocks.int.spec.tsx`

**Interfaces:**
- Produces blocos (todos recebem `isProduction` do `RenderBlocks`): `purposeCards` `{ title, subtitle, cards: array (máx. 4) de { title, text, linkLabel, link: link() (padrão `/shop`), image } }` (foto pelo uso `category`) · `editorialStory` `{ kicker, title, text, priceFromCents, primaryLink, secondaryLink, image, isExample }` · `weeklyOffers` `{ title, viewAllLabel, cards: array de { name, category, cents, oldCents, discountLabel, rating, reviews, sold, total } }` · `socialProof` `{ title, stats: array de { value, label }, testimonials: array de { quote, name, place } }` · `blogTeaser` `{ title, subtitle, viewAllLabel, posts: array de { tag, title, excerpt, meta } }` · `newsletter` `{ kicker, title, text, buttonLabel, note, successMessage }`. Os quatro últimos renderizam só com `isExampleOnlyVisible(envOf(isProduction))`, sempre com `ExampleSeal`, e têm `id` fixo na seção: `ofertas`, `prova-social`, `blog`, `newsletter` (a Task 15 procura por eles).
- Newsletter: não envia nada; e-mail inválido → erro abaixo do campo (`aria-describedby`), valor mantido, placeholder intacto; válido → `successMessage`.

- [x] **Step 1:** testes que falham: cada bloco vazio → `null`; os quatro de exemplo → `null` com `isProduction`; newsletter com "abc" mantém o valor e mostra o erro ligado ao campo; e-mail válido mostra a mensagem e não chama `fetch`.
- [x] **Step 2–4:** FAIL → implementar (visual L2234–2522) → PASS; `pnpm generate:types`. **Step 5:** quebra proposital; commit `feat: home content blocks`.

- Desvio: gradientes, ilustrações grandes (`Illustration`, `docs/design.md` Ícones 6), marca-d'água e barra dourada do protótipo refeitos com tokens (novos: `arte-provisoria-escura`, `arte-provisoria-quente`); botão da newsletter marrom (o dourado é do hero) na pílula do protótipo.

### Task 12: Montagem da home, seed e SEO

**Files:**
- Modify: `src/app/(app)/[slug]/page.tsx` (home sem hero do template e sem `homeStaticData`), `src/endpoints/seed/home.ts` (conteúdo do protótipo), `src/endpoints/seed/index.ts` (chama `seedHome`)
- Create: `src/endpoints/seed/homeExamples.ts` (todos os textos fictícios num arquivo só), `src/endpoints/seed/seedHome.ts`, `tests/helpers/seedHomeCli.ts` (roda `seedHome` no banco de teste; usado pelo `webServer` do e2e e do perf)
- Delete: `src/endpoints/seed/home-static.ts`
- Test: `tests/int/home-seed.int.spec.ts`, `tests/int/home-page.int.spec.tsx`

**Interfaces:**
- Consumes: blocos (Tasks 9–11), globais (Tasks 4 e 8), `throne` (Task 9).
- Produces: `seedHome(payload: Payload): Promise<void>` — cria/atualiza a home, os globais `header`/`footer`, os 12 Orixás (com `throne`) e as categorias que faltarem (uma a uma, em ordem), tudo com `context: { disableRevalidate: true }`; **não apaga nada e não sobe mídia** (slides e cartões com desenho provisório). Página `home`: `hero.type: 'none'`, blocos na ordem do protótipo, `meta.title`/`meta.description` em pt-BR. Sem home publicada → `EmptyState` "Loja em preparação" com "Ver produtos".

- [x] **Step 1:** testes que falham: depois de `seedHome`, blocos na ordem `categoryIcons, heroOrixas, featureCards, productShowcase, purposeCards, editorialStory, weeklyOffers, socialProof, blogTeaser, newsletter`; itens fictícios com `isExample: true`; hero não é exemplo; `meta.title` preenchido; rodar `seedHome` duas vezes não duplica nada. `home-page`: página com todos os blocos vazios renderiza sem erro (só cabeçalho/rodapé).
- [x] **Step 2–4:** FAIL → implementar → PASS. ⚠️ Antes de rodar o seed completo (botão do painel) no banco de dev, **parar e pedir ok ao dono** (apaga tudo); alternativa sem apagar: `pnpm exec tsx tests/helpers/seedHomeCli.ts` com o banco de dev, depois de confirmar com o dono. Abrir `localhost:3000` e conferir contra o protótipo. **Step 5:** quebra proposital; commit `feat: home page seed matching the prototype`.

- Desvio: a rota de seed revalida depois do seed; o seed completo apaga as páginas e limpa os submenus antes das categorias (chave estrangeira); `cleanup.ts` tira submenus de categorias apagadas. O seed completo no banco de dev foi feito pelo dono, pelo botão do painel.

### Task 13: Páginas de erro, 404 e bloco Banner

**Files:**
- Rewrite: `src/app/(app)/error.tsx`, `src/app/(app)/not-found.tsx`, `src/blocks/Banner/Component.tsx`
- Modify: `tests/int/no-hardcoded-color.int.spec.ts` (sai a exceção `bg-*/30`), `tests/helpers/guarded.ts` e `eslint.config.mjs` (+ Banner, `error.tsx`, `not-found.tsx`)
- Test: `tests/int/error-pages.int.spec.tsx`

- [x] **Step 1:** testes que falham: 404 com `EmptyState` "Página não encontrada" e "Voltar para a página inicial"; erro com "Algo deu errado" e "Tentar de novo", que chama `retry` (prop do Next 16.3+, que busca os dados de novo; não `reset`); Banner sem cor solta (guarda sem exceção).
- [x] **Step 2–4:** FAIL → implementar (ler `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/error.md`) → PASS. **Step 5:** quebra proposital; commit `feat: store error, not-found and banner`.

- Desvio: `EmptyState` ganhou `as="h1"` e o prop `icon`; o Banner mostra o estado pelo ícone (rótulo `sr-only`), não só pela cor.

### Task 14: E2E da home (acessibilidade, teclado, 320 px)

**Files:**
- Create: `tests/e2e/home.e2e.spec.ts`
- Modify: `playwright.config.ts` (`webServer.command`: `pnpm exec tsx tests/helpers/seedHomeCli.ts && pnpm dev` — semeia antes de o servidor subir, então não há cache velho), `tests/e2e/design-system.e2e.spec.ts` e `tests/e2e/checkout.e2e.spec.ts` (axe sem `.include('#conteudo')`; tirar o comentário da etapa 6), `tests/e2e/frontend.e2e.spec.ts` (o que mudou na home), `tests/e2e/shop-images.e2e.spec.ts` e `tests/e2e/admin-locale.e2e.spec.ts` (gravações pelo Local API com `context: { disableRevalidate: true }`), `tests/e2e/design-system-visual.e2e.spec.ts-snapshots/*` (regerar com `--update-snapshots`; conferir a diferença — só cabeçalho e rodapé podem mudar)

- [x] **Step 1: testes:** axe WCAG 2.2 AA na página inteira em 1440 e 320 px, também com submenu, gaveta, paleta e mini-carrinho abertos (um teste cada); 320 px sem rolagem lateral com textos de 120 caracteres no aviso, no slide e no nome do produto (gravados pelo Local API com `disableRevalidate` e lidos depois de recarregar em dev); `smallTouchTargets(page, 'body')` vazio (cabeçalho e rodapé inclusos); um único `h1` e nenhum salto de nível nos títulos visíveis; "Pausar" → o slide ativo não muda em 7 s; `reducedMotion: 'reduce'` → carrossel e barra parados; teclado: Tab alcança "Ir para o conteúdo", submenu (Enter abre, Esc fecha, foco volta), gaveta e paleta; o elemento focado nunca fica sob o cabeçalho preso; selo "EXEMPLO" visível em dev.
- [x] **Step 2:** `pnpm test:e2e` inteiro → verde, sem teste instável. **Step 3:** quebra proposital (tirar o nome do carrinho) → falha; desfazer. Commit `test: home e2e accessibility and keyboard`.

- Desvio: o `webServer` também apaga `.next/dev/cache/fetch-cache` antes do seed; a newsletter empilha abaixo de 18rem (campo de ~40 px em 320 px); `tests/helpers/touch.ts` foca os links que só aparecem com foco; snapshots de `/design-system` regenerados (banco de teste agora semeado).

### Task 15: Metas de velocidade e "exemplo não vai para o ar"

**Files:**
- Create: `playwright.perf.config.ts` (`webServer.command`: `pnpm exec tsx tests/helpers/seedHomeCli.ts && pnpm build && pnpm start`, `env: testEnv`, `reuseExistingServer: false`), `tests/perf/home.perf.spec.ts`
- Modify: `package.json` (script `test:perf`), `CLAUDE.md` (comando novo e item 1 do "Pronto" — mudança no arquivo de regras do dono, aprovada junto com este plano), `docs/stack.md`

- [x] **Step 1: testes:** primeiro confirmar que a home real está lá (`h1` do hero e os blocos `categoryIcons`, `heroOrixas`, `purposeCards` visíveis) — sem isso, o resto não vale; celular (`devices['Moto G4']`, CPU 4× mais lenta e rede "Fast 3G" por CDP): LCP ≤ 2500 ms e CLS ≤ 0,1 (rolando até o rodapé e voltando) por `PerformanceObserver`; INP: maior `event` do clique em "Pausar" e na abertura do menu ≤ 200 ms; em produção: nenhum selo "EXEMPLO", `findLeftovers(html, 'home')` → `[]` e os blocos só de exemplo (`#ofertas`, `#prova-social`, `#blog`, `#newsletter` — ids definidos nas Tasks 11 e 12) ausentes (ids da Task 11).
- [x] **Step 2:** `pnpm test:perf` → ajustar até passar. **Step 3:** quebra proposital (exemplo visível em produção) → falha; desfazer. Commit `test: home performance budget and no examples in production`.

- Desvio: metadados OG com a marca da loja (`src/utilities/mergeOpenGraph.ts`); 404 global por `experimental.globalNotFound` (`src/app/global-not-found.tsx` com CSS e fontes próprios, `preload: false`, e `src/app/not-found.tsx`), para o 404 padrão em inglês sair do HTML; `src/app/(app)/[slug]` `force-dynamic` (o 404 em produção recarregava em laço); o `test:perf` também confere o 404 da loja em produção e o painel sem CSS e fontes da loja (`tests/perf/not-found.prod.spec.ts`).

### Task 16: Documentação, screenshots e fechamento

**Files:**
- Modify: `docs/design.md` (regra de exemplo, cabeçalho/rodapé, cabeçalho preso, carrossel com pausa — sai o "Pendente"), `docs/design-audit.md` (seção "Fora dos protótipos" resolvida), `docs/roadmap.md` (etapa 6 ✅ com resumo; etapa 9: `CartModal` saiu, mini-carrinho existe, falta mudar quantidade; etapa 24: revisar "Proteção" e apagar `homeExamples.ts`), `docs/stack.md`

- [x] **Step 1:** screenshots da home e do protótipo em 1440 e 320 px (página inteira, com e sem submenu aberto), lado a lado, em `~/Downloads` (sandbox desligado nesse passo; ver memória do projeto). Ficou: `~/Downloads/etapa-6-screens/`; submenu aberto só em 1440 px (abaixo de `lg` não há submenu, as categorias ficam na gaveta).
- [x] **Step 2:** "Pronto (toda etapa)": `pnpm lint` (0 erros), `pnpm exec tsc --noEmit`, `pnpm test:int`, `pnpm test:net`, `pnpm test:e2e`, `pnpm test:perf`, `pnpm contrast`, `pnpm exec knip`, `pnpm build` — saída real no relatório.
- [ ] **Step 3:** revisor independente (subagente sem o contexto da sessão) revisa só o que a etapa mudou; corrigir o que ele achar. Não feito neste commit: a revisão final independente é disparada depois dele, e as correções entram em commits próprios.
- [x] **Step 4:** commit `docs: close stage 6`. Mostrar ao dono os screenshots e o relatório (depois da revisão final).
