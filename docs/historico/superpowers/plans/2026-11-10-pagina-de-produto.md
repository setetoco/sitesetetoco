# Etapa 8 — Página de produto: plano de implementação

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** página de produto da loja em `/produto/<slug>`, igual a `docs/prototypes/produto.html`, com variação no endereço, conteúdo editável no painel e a mesma regra de preço/estoque da home e do catálogo.

**Architecture:** o servidor lê o produto por uma função cacheada (`unstable_cache`, tag `catalog`) e monta a página a cada pedido com a variação de `?variacao` (funciona sem JavaScript). Um componente de navegador (`ProductView`) guarda a variação escolhida e troca preço, selo, SKU e foto na hora, atualizando o endereço. Regras puras (endereço, escolha padrão, estoque) ficam em `src/lib/product/`, testadas sem banco.

**Tech Stack:** Next.js 16.4 (App Router), Payload 3.92.1 + plugin de e-commerce, Postgres (Neon), Tailwind 4 + shadcn, Vitest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-10-pagina-de-produto-design.md` (ler inteiro antes de cada rodada).

## Global Constraints

- Texto para o cliente e para o painel em pt-BR; dinheiro em centavos inteiros, formatado só por `src/lib/locale.ts` (`formatBRL`); Pix/parcelas só por `src/lib/payment.ts` via `Price`.
- Preço "a partir de" só por `lowestPriceCents` (`src/lib/productPrice.ts`); estoque/variação vendável só pela função única da Tarefa 2.
- Foto só por `StoreImage`; visual só por tokens de `src/app/(app)/tokens.css` e componentes de `src/components/store` e `src/components/ui`; botões sempre com `variant` e `size` explícitos (`primary`/`highlight`/`secondary`/`link`, `md`/`lg`); dourado (`highlight`) 1 por tela.
- Ícones só por `ui/icon` (`lucide-react` só lá).
- Next 16.4: ler o guia em `node_modules/next/dist/docs/` antes de usar cada API.
- Nenhuma dependência nova.
- TDD: teste primeiro, ver falhar, código mínimo, ver passar; cada teste novo provado quebrando o código de propósito (e desfazendo).
- ESLint: código novo com 0 aviso; arquivo tocado sai sem aviso; total ≤ 59 (base de 10/11/2026).
- Nunca ler `.env*`. Commit pequeno ao fim de cada tarefa (mensagem em inglês, rodapé `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`); nunca push.
- Durante a rodada: só testes rápidos da parte mexida (`pnpm test:int <arquivo>`, `pnpm test:e2e <arquivo>`, `pnpm exec tsc --noEmit`, `pnpm lint`). "Pronto" inteiro só depois do Codex limpo.
- Tudo fácil de mudar: texto por produto vem do painel; o que só muda por código é dito no relatório.

## Review Focus

1. Produto com variações ligadas mas nenhuma variação publicada → página abre com "Esgotado", sem seletor e sem botão que compra (Tarefa 6).
2. `?variacao` repetido (`?variacao=a&variacao=b`), vazio, gigante ou com acento/maiúscula (`Verde`) → ignorado ou normalizado, nunca erro (Tarefa 6).
3. Opção de variação renomeada no painel → link antigo com `?variacao=<antigo>` abre na escolha padrão, sem erro (Tarefa 6).
4. Galeria com 1 foto → sem miniaturas; foto só de variação → a principal é a primeira foto geral (Tarefa 10).
5. Clique duplo em "Adicionar ao carrinho" → um só pedido ao carrinho (`pending` enquanto espera) (Tarefa 9).

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/lib/product/href.ts` | `productHref`: o único construtor de link de produto |
| `src/lib/product/stock.ts` | variações publicadas, agrupamento e "em estoque" (home, catálogo, produto) |
| `src/lib/product/types.ts` | `ProductPageData` e tipos da página |
| `src/lib/product/load.ts` | leitura do produto por slug (+ versão cacheada) |
| `src/lib/product/selection.ts` | `?variacao`: montar, ler, escolha padrão |
| `src/lib/product/specs.ts` | linhas da ficha (Material, Peso, Dimensões, Origem, SKU) |
| `src/app/(app)/produto/[slug]/page.tsx` | rota, metadados, 404, redirecionamento do `?variant` antigo |
| `src/components/product/ProductView.client.tsx` | estado da variação; compõe galeria, compra e ficha |
| `src/components/product/VariantPicker.client.tsx` | grupo de rádio por tipo + formulário sem JS |
| `src/components/product/ProductGallery.client.tsx` | foto principal, miniaturas, zoom |
| `src/components/product/ProductSpecs.tsx` | ficha do produto (`dl`) |
| `src/components/product/ProductStory.tsx` | "Sobre este produto" e "Uso e cuidados" |
| `src/components/Cart/AddToCart.tsx` | botão de compra refeito |

## Rodada 8A — base (endereço, dados, regras)

### Task 1: Endereço `/produto/<slug>` e `productHref`

**Files:**
- Create: `src/lib/product/href.ts`, `tests/int/product-href.int.spec.ts`
- Move: `src/app/(app)/products/` → `src/app/(app)/produto/` (`git mv`; a página do exemplo segue funcionando até a Tarefa 7)
- Modify: `redirects.ts`, `src/components/catalog/CatalogCard.tsx:82`, `src/components/Header/SearchPalette.tsx:167`, `src/components/ProductItem/index.tsx:59`, `src/blocks/home/FeatureCards/Component.tsx:81`, `src/blocks/Carousel/Component.client.tsx:35`, `src/blocks/ThreeItemGrid/Component.tsx:25`, `src/plugins/index.ts:36-40` (`generateURL`), `src/utilities/generatePreviewPath.ts`
- Modify (expectativas antigas): `tests/int/catalog-results.int.spec.tsx:262`, `header.int.spec.tsx:522,545`, `home-top-blocks.int.spec.tsx:446,497`, `product-showcase.int.spec.tsx:134,147`; e2e `search.e2e.spec.ts:49,152`, `frontend.e2e.spec.ts:125,302,308,493`, `catalog.e2e.spec.ts:217`, `shop-images.e2e.spec.ts:72`

**Interfaces:**
- Produces: `PRODUCT_PATH = '/produto'`; `productHref(slug: string, variacao?: string): string` → `/produto/<encodeURIComponent(slug)>` e, com `variacao`, `?variacao=<valor>`.

- [ ] **Step 1: testes que falham** em `tests/int/product-href.int.spec.ts`:
  - `productHref('vela-7-dias')` → `'/produto/vela-7-dias'`; `productHref('vela', 'verde')` → `'/produto/vela?variacao=verde'`; slug com espaço é codificado.
  - `redirects()` (de `redirects.ts`) contém `{ source: '/products/:slug', destination: '/produto/:slug', permanent: true }` (permanent = 308; o Next mantém a query).
  - `generatePreviewPath({ collection: 'products', slug: 'vela', req })` contém `path=%2Fproduto%2Fvela`; para `pages` continua `/<slug>`.
  - Guarda: nenhum arquivo de `src/` (exceto `src/lib/product/href.ts` e `redirects.ts`) contém o texto `` `/products/`` ou `'/products/` (varrer com `filesUnder` de `tests/helpers/guarded.ts` ou `fs` recursivo).
- [ ] **Step 2:** `pnpm test:int tests/int/product-href.int.spec.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** criar `href.ts`; trocar os 6 construtores de link por `productHref` (o `ProductItem` mantém o `?variant=<id>` antigo, aceito pela página; ele é refeito na etapa 13); `generateURL` de produto usa `getServerSideURL() + productHref(slug)` (páginas seguem `/<slug>`); `generatePreviewPath` usa `productHref` para `products`; adicionar o redirecionamento em `redirects.ts`; `git mv` da rota.
- [ ] **Step 4:** atualizar as expectativas antigas listadas para `/produto/...`; rodar os int tocados + `pnpm exec tsc --noEmit` → PASS.
- [ ] **Step 5:** e2e rápido: em `tests/e2e/search.e2e.spec.ts` acrescentar o teste "endereço antigo `/products/<slug>?x=1` responde 308 para `/produto/<slug>?x=1`" (`request.get(..., { maxRedirects: 0 })`); `pnpm test:e2e tests/e2e/search.e2e.spec.ts` → PASS.
- [ ] **Step 6: Commit** `feat(product): /produto/<slug> address with 308 from /products and a single productHref`

### Task 2: Função única de variações e estoque

**Files:**
- Create: `src/lib/product/stock.ts`, `tests/int/product-stock.int.spec.ts`
- Modify: `src/lib/catalog/load.ts:19-27,99-142`, `src/lib/showcase.ts:98-106,177-204`, `src/fields/variantOptions.ts:29` (usar `idOf`)

**Interfaces:**
- Produces:
  - `type StockVariant = Pick<Variant, 'product' | '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL' | 'inventory'>`
  - `idOf(value: unknown): number | undefined`
  - `isVariantInStock(variant: StockVariant): boolean` — `fromPriceCents(variant) !== null && (variant.inventory ?? 0) > 0`
  - `groupVariantsByProduct<V extends StockVariant>(variants: V[]): { byProduct: Map<number, V[]>; inStock: Set<number> }`
  - `findPublishedVariants(payload: Payload): Promise<StockVariant[]>` — `where _status = published`, `draft: false`, `overrideAccess: false`, `depth: 0`, `pagination: false`, `select` dos 6 campos.

- [ ] **Step 1: testes que falham** (puros, sem banco): `idOf(7)`→7, `idOf({ id: 7 })`→7, `idOf('7')`→undefined; `isVariantInStock` falso sem preço, com preço 0, com estoque 0, rascunho ou apagada; `groupVariantsByProduct` agrupa por produto e só põe em `inStock` o produto com ≥ 1 variação vendável com estoque.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** implementar; trocar a lógica repetida de `load.ts` e `showcase.ts` por `findPublishedVariants` + `groupVariantsByProduct` (a vitrine passa a ter `draft: false`/`overrideAccess: false` explícitos).
- [ ] **Step 4:** `pnpm test:int tests/int/product-stock.int.spec.ts tests/int/catalog-load.int.spec.ts tests/int/product-showcase.int.spec.tsx` e os `catalog-*`/`showcase*` → PASS (mesmos números de antes).
- [ ] **Step 5: Commit** `refactor(product): one variants/stock helper for home, catalog and product page`

### Task 3: Campos novos do produto; saem "Seções" e "Produtos relacionados"

**Files:**
- Modify: `src/collections/Products/index.ts` (aba "Detalhes do produto"; remover `layout` e `relatedProducts`), `src/endpoints/seed/index.ts:277`, `product-vela.ts:32,50`, `product-guia.ts:23,37,48,64`, `catalogProducts.ts:179,200`, `tests/helpers/catalogFixtures.ts:244`, `tests/int/product-model.int.spec.ts` (fábrica `product()` sem `layout`), `src/payload-types.ts` (gerado)
- Test: `tests/int/product-model.int.spec.ts`, `tests/int/admin-pt-br.int.spec.ts` (deve seguir verde)

**Interfaces:**
- Produces: campos `origin` (text), `safetyNotice` (textarea), `usageCare` (richText: parágrafo, lista, negrito) em `Product`; `layout` e `relatedProducts` deixam de existir.

- [ ] **Step 1: testes que falham** em `product-model.int.spec.ts`: criar produto com `origin: 'Brasil'`, `safetyNotice: 'Nunca deixe a vela acesa sem supervisão.'`, `usageCare` (estado Lexical mínimo) e ler de volta iguais; a coleção não tem campo `layout` nem `relatedProducts` (procurar nos `fields` da config sanitizada).
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** adicionar os 3 campos com rótulo e ajuda exatos do spec ("Origem" — "Onde o produto é feito. Ex.: Brasil"; "Aviso de segurança" — "Aparece em destaque na página. Obrigatório por lei (CDC art. 31) para produto com risco, como vela (fogo) ou objeto cortante."; "Uso e cuidados" — "Como usar e conservar. Não prescreva prática religiosa."); remover `layout`/`relatedProducts` do modelo, do seed e das fixtures; `pnpm generate:types`.
  - ⚠️ Ao subir o `pnpm dev`/testes, o ajuste automático do Payload apaga as tabelas dos blocos e a ligação de "relacionados" no banco de dev e de teste (dono aprovou; no dev: 0 blocos, 1 ligação de exemplo).
- [ ] **Step 4:** `pnpm test:int tests/int/product-model.int.spec.ts tests/int/admin-pt-br.int.spec.ts tests/int/catalog-seed.int.spec.ts` + tsc → PASS.
- [ ] **Step 5: Commit** `feat(product): origin, safety notice and usage-care fields; drop example layout and related products`

### Task 4: Opções de variação com slug único por tipo

**Files:**
- Modify: `src/plugins/index.ts` (`variants.variantOptionsCollectionOverride`), `tests/int/admin-pt-br.int.spec.ts:21-56` (tirar de `PLUGIN_TEXT` a entrada `variantOptions.value (descrição)`, agora em pt-BR)
- Test: `tests/int/variant-options.int.spec.ts`

**Interfaces:**
- Consumes: `slugifyPt` (`src/fields/slug.ts`).
- Produces: validação do campo `value` — recusa outra opção do mesmo `variantType` com o mesmo `slugifyPt(value)`; mensagem "Já existe uma opção com esse valor neste tipo de variação."; descrição do campo em pt-BR: "Aparece no endereço da página (ex.: ?variacao=verde). Use um valor por opção."

- [ ] **Step 1: testes que falham** (com banco, padrão de `product-model`): criar tipo + opção `Verde Musgo`; criar outra `verde musgo` no mesmo tipo → `invalidFields` = `['value']`; no outro tipo → aceita; editar a própria opção sem mudar o valor → aceita.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** override com `...defaultCollection`, `value` com `validate` (consulta `variantOptions` por `variantType` e compara `slugifyPt`) e `admin.description` pt-BR.
- [ ] **Step 4:** `pnpm test:int tests/int/variant-options.int.spec.ts tests/int/admin-pt-br.int.spec.ts` → PASS.
- [ ] **Step 5: Commit** `feat(variants): option value is unique per type as a URL slug`

### Task 5: Leitura do produto da página

**Files:**
- Create: `src/lib/product/types.ts`, `src/lib/product/load.ts`, `tests/int/product-load.int.spec.ts`

**Interfaces:**
- Consumes: `findPublishedVariants`/`idOf` (Task 2), `lowestPriceCents`, `fromPriceCents`.
- Produces (`types.ts`):
  - `VariantChoice = { id: number; label: string; slug: string }`
  - `VariantGroup = { typeId: number; label: string; options: VariantChoice[] }` (ordem do cadastro)
  - `PageVariant = { id: number; optionIds: number[]; cents: number | null; inventory: number; sku: string | null }` (`cents` = `fromPriceCents(variant)`)
  - `GalleryPhoto = { image: StoreImageData; optionId: number | null }`
  - `ProductPageData = { id: number; slug: string; title: string; isDraft: boolean; cents: number; hasVariants: boolean; inventory: number; sku: string | null; groups: VariantGroup[]; variants: PageVariant[]; gallery: GalleryPhoto[]; category: { title: string; slug: string } | null; materials: string[]; weightGrams: number | null; dimensionsCm: { height: number; width: number; length: number } | null; origin: string | null; safetyNotice: string | null; description: SerializedEditorState | null; usageCare: SerializedEditorState | null; meta: { title: string | null; description: string | null; image: { url: string; width: number; height: number; alt: string } | null } }`
- Produces (`load.ts`):
  - `loadProductPage(payload: Payload, slug: string, options: { draft: boolean }): Promise<ProductPageData | null>` — `null` se não existe, se é rascunho fora do modo rascunho, se apagado, ou se `lowestPriceCents` é `null` (fora do modo rascunho). Fora do rascunho: `draft: false`, `overrideAccess: false`. Variações: **todas** as publicadas do produto por consulta própria (nunca o join de 10). `depth` mínimo com `populate`/`select` só do que `ProductPageData` usa. Strings vazias viram `null`.
  - `getProductPage(slug: string): Promise<ProductPageData | null>` — `unstable_cache(fn, ['product-page'], { tags: ['catalog'], revalidate: 3600 })`; a tag `catalog` já é revalidada ao salvar produto, variação, categoria e listas (renomear e trocar slug incluídos).

- [ ] **Step 1: testes que falham** (com banco): produto com 12 variações publicadas → 12 em `variants`; variação rascunho não aparece; `groups` na ordem do cadastro com `slug = slugifyPt(value)`; rascunho → `null` com `draft: false` e objeto com `draft: true` (`isDraft: true`); produto sem preço vendável → `null`; `category` = primeira categoria; `origin: ''` → `null`; `cents` = `lowestPriceCents`.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar → PASS; tsc.
- [ ] **Step 5: Commit** `feat(product): product page loader with all published variants, cached under the catalog tag`

### Task 6: `?variacao` e escolha padrão

**Files:**
- Create: `src/lib/product/selection.ts`, `tests/int/product-selection.int.spec.ts`

**Interfaces:**
- Consumes: `ProductPageData`, `PageVariant` (Task 5).
- Produces:
  - `VARIANT_PARAM = 'variacao'`, `LEGACY_VARIANT_PARAM = 'variant'`
  - `variantValue(groups: VariantGroup[], variant: PageVariant): string` — slugs das opções na ordem dos grupos, unidos por `_` (`verde`, `verde_grande`)
  - `isBuyable(variant: PageVariant): boolean` — `cents !== null && inventory > 0`
  - `defaultVariant(data: ProductPageData): PageVariant | null` — mais barata comprável (empate → ordem do cadastro); nenhuma comprável → mais barata com preço; nenhuma com preço → `null`
  - `variantFromParam(data: ProductPageData, raw: string | string[] | undefined): PageVariant | null` — só string; normaliza com `slugifyPt` por parte; desconhecido → `null`
  - `variantFromLegacyId(data: ProductPageData, raw: string | string[] | undefined): PageVariant | null`

- [ ] **Step 1: testes que falham** (puros, dados montados à mão): padrão = mais barata em estoque; todas esgotadas → mais barata com "Esgotado"; sem variações publicadas → `null` (Review Focus 1); `variantValue` com 1 e 2 grupos; `variantFromParam` aceita `Verde` (normaliza), ignora array, vazio, valor de 500 caracteres e valor antigo de opção renomeada (Review Focus 2 e 3); `variantFromLegacyId('7')` acha pelo id, `'abc'` → `null`.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar. **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `feat(product): ?variacao read/write and default variant (cheapest in stock)`

**Fim da rodada 8A:** tsc, lint (≤ 59), `pnpm exec knip`, int tocados → relatório curto ao dono → Codex revisa o branch.

## Rodada 8B — a página

### Task 7: Rota, metadados, caminho, 404 e JSON-LD

**Files:**
- Rewrite: `src/app/(app)/produto/[slug]/page.tsx`
- Modify: `src/plugins/index.ts:32-34` (`generateTitle` → `<título> | Loja 7 Toco` por `BRAND.name` de `src/lib/brand.ts`), `tests/helpers/guarded.ts` (+ `src/app/(app)/produto`, `src/components/product`)
- Test: `tests/int/product-page.int.spec.tsx` (padrão de `shop-redirect.int.spec.ts`: mocks de `@/lib/product/load`, `next/navigation`, `next/headers`)

**Interfaces:**
- Consumes: `getProductPage`, `loadProductPage`, `variantFromParam`, `variantFromLegacyId`, `defaultVariant`, `variantValue`, `productHref`, `Breadcrumb` (`src/components/catalog/Breadcrumb.tsx`, como está: `aria-label="Você está aqui"`, já com `BreadcrumbList` JSON-LD — mesmo componente do catálogo, em vez do "Caminho" do spec).
- Produces: `ProductPage({ params, searchParams })`, `generateMetadata({ params, searchParams })`. Passa `ProductView` (Task 9) com `{ data, initialVariantId }`.

- [ ] **Step 1: testes que falham:** loader `null` → `notFound()`; `?variant=7` válido → `permanentRedirect('/produto/<slug>?variacao=<valor>')`; metadados: `title` = `meta.title` ou `"<título> | Loja 7 Toco"`, `description` = `meta.description` ou o começo do texto de `description` (até 160 caracteres), `alternates.canonical` = `productHref(slug)` (sem `?variacao`), `openGraph.images` = `meta.image` ou a primeira foto, `robots.index` falso em rascunho; JSON-LD `Product` com `offers.price` = `lowestPriceCents/100` em string `"24.90"`, `priceCurrency: 'BRL'`, `availability` InStock se alguma variação (ou o produto) tem estoque; modo rascunho usa `loadProductPage(..., { draft: true })`, senão `getProductPage`.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar (carregar uma vez por pedido com React `cache`, como `categoria/[slug]/page.tsx`). **Step 4:** rodar → PASS; `no-hardcoded-color`, `no-loose-scale` → PASS.
- [ ] **Step 5: Commit** `feat(product): product route with metadata, breadcrumb, 404 and legacy ?variant redirect`

### Task 8: Seletor de variação

**Files:**
- Create: `src/components/product/VariantPicker.client.tsx`, `tests/int/product-variant-picker.int.spec.tsx`

**Interfaces:**
- Consumes: `VariantGroup`, `PageVariant`, `isBuyable`, `variantValue`, `VARIANT_PARAM`.
- Produces: `VariantPicker(props: { groups: VariantGroup[]; variants: PageVariant[]; selected: PageVariant; action: string; onSelect: (variant: PageVariant) => void })`.

- [ ] **Step 1: testes que falham:** um `role="radiogroup"` por grupo com nome "Cor — Branca selecionada"; opção atual `aria-checked="true"` e `tabindex=0`, demais `-1`; setas ←/→ movem e escolhem (pulam esgotadas); opção que leva a combinação esgotada mostra o texto "esgotada" e `aria-disabled="true"`, segue focável e não chama `onSelect`; combinação inexistente não é escolhível; existe `<form method="get" action={action}>` com `name="variacao"` e botão "Escolher" dentro de `<noscript>`; a região `aria-live="polite"` existe desde o 1º render e, ao escolher, diz "Vermelha: R$ 24,90, disponível".
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar com o visual do `Chip` selecionado (`docs/design.md` Componentes 6: fundo `acao-primaria`, `texto-sobre-acao`, ícone `check`), alvo ≥ 44 px. **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `feat(product): variant radio group with keyboard, sold-out state and no-JS form`

### Task 9: Área de compra e `AddToCart` refeito

**Files:**
- Create: `src/components/product/ProductView.client.tsx`, `tests/int/product-view.int.spec.tsx`
- Rewrite: `src/components/Cart/AddToCart.tsx`

**Interfaces:**
- Consumes: `VariantPicker` (Task 8), `ProductGallery` (Task 10, entra como slot até lá), `ProductSpecs` (Task 11), `Price`, `Badge`, `SecurityNotice`, `useCart().addItem`.
- Produces:
  - `AddToCart(props: { productId: number; variantId?: number; soldOut: boolean; productName: string })` — `Button variant="highlight" size="lg"`; texto "Adicionar ao carrinho"; esgotado: "Esgotado" com `aria-disabled`; `pending` enquanto o `addItem` não volta (Review Focus 5); sucesso: `toast.success('Item adicionado ao carrinho.')`.
  - `ProductView(props: { data: ProductPageData; initialVariantId: number | null })` — estado da variação; troca o endereço com `router.replace(productHref(slug, variantValue(...)), { scroll: false })`.

- [ ] **Step 1: testes que falham:** linha da categoria "Velas"; `h1` = título; selo "Disponível" (`success`) ou "Esgotado" (`error`); preço da variação + linha Pix + parcelas; "unidade · 700 g" só com peso; aviso só com `safetyNotice`; "Compra segura · Mercado Pago" abaixo do botão; trocar variação muda preço, selo e SKU e chama `router.replace` com `?variacao=`; clique duplo chama `addItem` 1 vez; produto sem variação não renderiza `VariantPicker`.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar (grade do protótipo: galeria × compra lado a lado a partir de `lg`, 1 coluna abaixo; galeria presa ao rolar só a partir de `lg`, com `top` pelo token de cabeçalho). **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `feat(product): buy panel (badge, price, variant, safety notice) and store AddToCart`

### Task 10: Galeria e zoom

**Files:**
- Create: `src/components/product/ProductGallery.client.tsx`, `tests/int/product-gallery.int.spec.tsx`
- Modify: `src/lib/imageUsages.ts` (+ `productThumb`: `aspect-produto`, `1:1`, `contain`, `package`, `sizes: '72px'`), `src/components/ui/icon.tsx` (+ `zoomIn` = `ZoomIn` do lucide)

**Interfaces:**
- Produces: `ProductGallery(props: { photos: GalleryPhoto[]; activeOptionIds: number[]; productName: string })`.

- [ ] **Step 1: testes que falham:** principal com `usage="productMain"` e `preload`; com 1 foto não há miniaturas (Review Focus 4); com 4, botões "Foto 2 de 4" (papel `button`, sem `listitem`), `aria-current` na atual; `activeOptionIds` com foto daquela opção → principal vira essa foto; botão "Ampliar foto" abre `Dialog` com a foto grande e nome acessível; Esc fecha e o foco volta ao botão.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar (miniaturas 72 px com rolagem horizontal no celular). **Step 4:** rodar → PASS; `store-image`/`design-tokens` → PASS.
- [ ] **Step 5: Commit** `feat(product): gallery with thumbnails, per-variant photo and zoom dialog`

### Task 11: Ficha, "Sobre este produto" e "Uso e cuidados"

**Files:**
- Create: `src/lib/product/specs.ts`, `src/components/product/ProductSpecs.tsx`, `src/components/product/ProductStory.tsx`, `tests/int/product-specs.int.spec.tsx`

**Interfaces:**
- Produces:
  - `specRows(data: ProductPageData, sku: string | null): { label: string; value: string }[]` — ordem Material, Peso, Dimensões, Origem, SKU; linha sem valor some; "700 g"; "8 × 8 × 14 cm" (A × L × C, decimais com vírgula, `Intl.NumberFormat('pt-BR')`); Material = `materials.join(', ')`.
  - `ProductSpecs(props: { rows: { label: string; value: string }[] })` — `h2` "Ficha do produto" + `dl`; sem linhas, não renderiza.
  - `ProductStory(props: { description: SerializedEditorState | null; usageCare: SerializedEditorState | null })` — seções "Sobre este produto" e "Uso e cuidados" (`max-w-leitura`, `RichText` com `enableGutter={false}`), a segunda com a linha fixa "Dúvida sobre a prática? Converse com quem te orienta."; vazias não aparecem.

- [ ] **Step 1: testes que falham:** valores e ordem acima; decimal "8,5 × 8 × 14 cm"; produto sem nada → nenhuma ficha; `usageCare` nulo → sem "Uso e cuidados"; seções com `aria-labelledby`.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar; ligar na página (Tasks 7 e 9). **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `feat(product): product specs and story sections from the panel fields`

### Task 12: Limpeza do exemplo

**Files:**
- Delete: `src/components/product/Gallery.tsx`, `ProductDescription.tsx`, `StockIndicator.tsx`, `VariantSelector.tsx`
- Modify: `next.config.ts` (comentários do `CartModal` e da etapa 8 corrigidos; `localPattern` `/api/media/file/**` fica até a etapa 13, comentário diz isso)

- [ ] **Step 1:** `pnpm exec knip` lista os 4 arquivos como sem uso (prova de que a página nova não os usa).
- [ ] **Step 2:** apagar; corrigir os comentários.
- [ ] **Step 3:** `pnpm exec knip`, tsc, lint (≤ 59), `pnpm check:launch` (total de sobras < 203) → anotar números no relatório.
- [ ] **Step 4: Commit** `chore(product): remove the example product components`

### Task 13: Seed e fixtures com os campos novos

**Files:**
- Modify: `src/endpoints/seed/product-vela.ts` (`safetyNotice`, `origin`), `product-guia.ts` (`usageCare`, `origin`), `tests/helpers/catalogFixtures.ts` (produto 13: `safetyNotice`, `origin`, `usageCare`; produto 01 sem nada disso), `tests/int/catalog-seed.int.spec.ts`

- [ ] **Step 1: teste que falha:** `catalog-seed` espera `safetyNotice` na vela e `usageCare` no guia.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** preencher com texto descritivo, sem promessa espiritual nem número inventado (ex.: aviso "Produto inflamável. Nunca deixe a vela acesa sem supervisão; mantenha longe de crianças, animais e materiais combustíveis. Use suporte adequado." do protótipo). **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `test(seed): product fixtures with origin, safety notice and usage care`

### Task 14: e2e da página de produto

**Files:**
- Create: `tests/e2e/product.e2e.spec.ts` (padrão de `catalog.e2e.spec.ts`: `seedCatalogFixtures`, `refreshDevCache`, `smallTouchTargets`, axe com `WCAG_TAGS`, `login` de `tests/helpers/login.ts`)

- [ ] **Step 1: testes** (fixtures: 13 = Pequena R$ 32,90 inv 5 / Grande R$ 39,90 esgotada; 14 = esgotado; 01 = simples):
  - 13 abre em "Pequena" e "R$ 32,90"; "Grande" mostra "esgotada", não muda nada ao clicar; Tab chega ao grupo e as setas funcionam; trocar muda o endereço; voltar do navegador volta a escolha.
  - Link `?variacao=pequena` compartilhado abre na Pequena; `?variacao=xyz` abre no padrão.
  - Sem JavaScript (`browser.newContext({ javaScriptEnabled: false })`): escolher pelo formulário e "Escolher" carrega `?variacao=`.
  - 14: selo "Esgotado" e botão "Esgotado" com `aria-disabled`; 01: sem seletor; adicionar ao carrinho mostra o toast.
  - Zoom: abre, Esc fecha, foco volta; miniaturas mudam a principal.
  - `/produto/nao-existe` → 404 da loja; 15 (rascunho) → 404; com `login` + `/next/preview?path=/produto/e2e-catalogo-15&previewSecret=<process.env.PREVIEW_SECRET>` → abre.
  - axe sem violações em 1440 e 320; `smallTouchTargets(page, 'body')` = `[]` em 320; `scrollWidth ≤ 320`.
- [ ] **Step 2:** `pnpm test:e2e tests/e2e/product.e2e.spec.ts` → corrigir até PASS 2× seguidas; cada teste provado quebrando o código.
- [ ] **Step 3: Commit** `test(e2e): product page flows, no-JS variant choice, a11y at 1440/320`

### Task 15: Meta de velocidade

**Files:**
- Create: `tests/perf/product.perf.spec.ts` (padrão de `category.perf.spec.ts` + `tests/helpers/slowPhone.ts`)
- Modify: `tests/perf/not-found.prod.spec.ts` (+ `/produto/e2e-catalogo-01` 200, `/produto/nao-existe` 404, `/produto/e2e-catalogo-15` 404, sem recarregar em laço)

- [ ] **Step 1:** LCP ≤ 2500 ms (elemento LCP = foto principal), CLS ≤ 0,1 (rolar até o rodapé e voltar), INP ≤ 200 ms ao trocar de variação no produto 13.
- [ ] **Step 2:** só ao fim da rodada (perf é lento): `pnpm test:perf tests/perf/product.perf.spec.ts tests/perf/not-found.prod.spec.ts` → PASS.
- [ ] **Step 3: Commit** `test(perf): product page budgets and production 404 without reload loop`

### Task 16: Acabamento e acessibilidade

- [ ] **Step 1:** rodar as skills `baseline-ui` e `fixing-accessibility` nos arquivos de `src/components/product/` e na rota; aplicar só correções pequenas dentro das regras do `docs/design.md` (nome nunca cortado, tokens da marca).
- [ ] **Step 2:** testes da página (int + e2e) → PASS; screenshots 1440 e 320 (produto 13 e 14) em `~/Downloads/etapa8-*.png` (sandbox desligado no passo da cópia; conferir com `ls` fora do sandbox).
- [ ] **Step 3: Commit** `style(product): baseline-ui and accessibility pass`

**Fim da rodada 8B:** tsc, lint (≤ 59), knip, int e e2e da página → relatório curto → Codex revisa.

## Rodada 8C — busca e documentos

### Task 17: "Você quis dizer" com acento

**Files:**
- Create: `src/lib/search/spelling.ts`, `tests/int/search-spelling.int.spec.ts`
- Modify: `src/app/(app)/shop/page.tsx:41-50` (`loadSearch`)

**Interfaces:**
- Consumes: `normalizePhrase` (`src/lib/catalog/settings.ts`), `getCatalog()` (títulos de produtos e listas).
- Produces: `restoreSpelling(suggestion: string, sources: string[]): string` — para cada palavra normalizada, a grafia original (em minúsculas) achada em `sources`; grafias que só diferem em maiúscula/minúscula são a mesma; duas grafias reais diferentes ou nenhuma → a normalizada.

- [ ] **Step 1: testes que falham:** `restoreSpelling('micanga', ['Guia de miçangas', 'Miçanga'])` → `'miçanga'`; `'vela branca'` com `['Vela branca']` → `'vela branca'`; empate `['Ogum', 'Ogúm']` para `'ogum'` → `'ogum'`; palavra sem fonte → a própria.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar; `loadSearch` aplica `restoreSpelling` ao resultado de `suggestTerm` com os títulos de `getCatalog()` (itens + `lists`); o link da sugestão continua levando à mesma busca. **Step 4:** `pnpm test:int tests/int/search-spelling.int.spec.ts tests/int/search-*.int.spec.ts` → PASS; e2e `search` → PASS.
- [ ] **Step 5: Commit** `fix(search): "Você quis dizer" keeps the catalog spelling (miçanga)`

### Task 18: Documentos

**Files:**
- Modify: `docs/design.md` (nova seção "Página de produto": ordem, galeria, zoom, variação, ficha, aviso, "Uso e cuidados", endereço `/produto/<slug>` e `?variacao`), `docs/stack.md` (linha "31 Testes": página de produto no `test:perf`), `CLAUDE.md` (`pnpm test:perf` inclui a página de produto), `docs/roadmap.md` (etapa 16: colunas `origin`, `safety_notice`, tabela do `usage_care`, tabelas que saem `products_blocks_*`/`_products_v_blocks_*` e a ligação `relatedProducts`; etapa 18: JSON-LD completo e `sitemap` com `/produto/<slug>`)

- [ ] **Step 1:** escrever; `pnpm exec prettier --check` nos arquivos.
- [ ] **Step 2: Commit** `docs(stage-8): design, stack, CLAUDE.md and roadmap notes for the product page`

**Fim da etapa:** Codex limpo → "Pronto" inteiro (lint, tsc, `test:int`, `test:net`, `test:e2e`, `test:perf`, `contrast`, `knip`, `build`), revisor independente, `/code-review` (busca e carrinho), roadmap etapa 8 ✅ e merge só com OK do dono.
