# Catálogo, filtros e busca (Etapa 7) Implementation Plan

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Página de categoria e `/shop` iguais a `docs/prototypes/categoria.html`, com filtros por faceta, ordenação, paginação e endereço que guarda tudo (rodada 7A), e busca tolerante a acento, erro de digitação e sinônimo, pelo cadastro inteiro (rodada 7B).

**Architecture:** O catálogo publicado inteiro (dezenas a poucas centenas de produtos) é lido uma vez do banco por `loadCatalog` e cacheado com a tag `catalog`; filtro, contagem por faceta, ordenação e paginação são funções puras sobre essa lista (fáceis de testar, sem SQL próprio na 7A). O endereço é a fonte da verdade: `parseCatalogParams` ↔ `catalogHref`. A página é de servidor; os filtros são um componente de cliente com os controles da stack (`ui/checkbox` e `ui/select` do shadcn/Radix; rádio nativo no preço, como as abas da vitrine da home) que atualiza o endereço sem recarregar. Chips e paginação são links (funcionam sem JS). Entrada de fora (parâmetros do endereço, `q` do endpoint) é validada com Zod (stack). Na 7B, o `@payloadcms/plugin-search` mantém o texto de busca por produto e uma consulta SQL com `unaccent` + `pg_trgm` devolve ids e nota, que entram na mesma função pura como relevância.

**Tech Stack:** Next.js 16.4 · Payload 3.92.1 (+ e-commerce, + `@payloadcms/plugin-search@3.92.1`, publicado em 27/10/2026) · Postgres no Neon (`unaccent`, `pg_trgm`) · Tailwind 4 (tokens) · Vitest + Testing Library · Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-09-catalogo-filtros-busca-design.md` (ler inteiro antes de cada tarefa) + `docs/prototypes/categoria.html` (visual, textos, ordem) + `docs/design.md`.

## Global Constraints

- **Partes pequenas (pedido do dono):** uma tarefa por vez, cada uma com teste, verificação e commit antes da próxima. Se uma tarefa crescer além do escrito, parar e avisar.
- Teste antes do código; cada teste novo é provado quebrando o código de propósito (e a quebra é desfeita) — passo explícito em toda tarefa.
- Teste focado: `pnpm exec vitest run --config ./vitest.config.mts <arquivo>` (o `pnpm test:int -- <nome>` não filtra). e2e focado: `pnpm test:e2e <arquivo>`.
- Durante as rodadas, só testes rápidos da parte mexida + `pnpm exec tsc --noEmit` + `pnpm lint`. e2e completo, perf, build, "Pronto" inteiro e `/code-review` só depois do Codex limpo (fluxo do dono).
- Fidelidade ao protótipo; divergências só por WCAG/`docs/design.md` e pelas decisões do spec.
- Exemplo nunca em produção: `isExampleOnlyVisible(env)` / `isVisible(isExample, env)` de `src/lib/example.ts`; `isProduction` calculado no componente de servidor e passado como prop; selo `ExampleSeal`; aviso `EXAMPLE_ITEM_TOAST` ("Este é um item de exemplo.").
- Preço em centavos inteiros; `formatBRL` de `src/lib/locale.ts`; Pix e parcelas só de `src/lib/payment.ts`; preço na tela só pelo `Price`.
- Tokens só de `src/app/(app)/tokens.css`. Pasta nova ou refeita da loja entra **na mesma tarefa** em `tests/helpers/guarded.ts` **e** em `BASE_FILES` de `eslint.config.mjs`.
- Componentes da loja existentes: `ProductCard`, `ProductGridSkeleton`, `EmptyState` (`action` obrigatório), `Badge`, `Price`, `StoreImage`, `Icon`, `ui/sheet`, `ui/button` (marrom na grade; dourado ≤ 1 por tela), `toast`.
- Texto do cliente em pt-BR, sem número inventado. Labels do painel em pt-BR (`tests/int/admin-pt-br.int.spec.ts` confere).
- Revalidação: `revalidateTag(tag, 'max')`, só quando `!req.context.disableRevalidate`; rascunho não revalida (padrão de `src/collections/Products/revalidateShowcase.ts`).
- Coleção/global mudou → `pnpm generate:types`; componente novo do painel → `pnpm generate:importmap`; coluna/índice novo → anotar na etapa 16 do `docs/roadmap.md` (Task 26).
- Testes nunca escrevem as frases proibidas pelo `check:launch` (ele varre `tests/`).
- Código, nomes e commits em inglês; commits pequenos com a linha `Co-Authored-By` da sessão. Sem push.
- ⚠️ **Parar e pedir ok ao dono antes de:** (a) rodar o seed completo no banco de dev (`src/endpoints/seed/index.ts` **apaga tudo**: pedidos, transações, produtos e fotos no Cloudinary); (b) qualquer mudança que faça o ajuste automático do Payload pedir confirmação no terminal (perda de dados); (c) instalar pacote (Task 19).

## Review Focus

1. Endereço montado à mão ou antigo (`?linha=ogum,oxum`, `?pagina=abc`, `?preco=999-mais`, `?ordem=melhor-nota` em produção, slug de Orixá apagado) → a página abre, ignora o que não entende e nunca dá 500. Teste: Task 7 (parser) e Task 12 (página com parâmetros quebrados).
2. Produto com variações onde só uma variação tem estoque, ou a variação mais barata está em rascunho → disponível, "a partir de" com o menor preço **publicado**, conta 1 vez na faceta. Teste: Task 4 e Task 6.
3. Dono renomeia ou apaga um Orixá/material no painel → filtro e busca atualizam sem reiniciar; link antigo com o slug velho só perde aquele filtro. Teste: Task 6 (revalidação) e Task 21 (índice).
4. Duas pessoas no mesmo endereço paginado com empates de preço/data → mesma ordem sempre, nenhum produto repetido ou sumido entre páginas. Teste: Task 8.
5. Busca com aspas, `%`, `_`, barra invertida, emoji ou 500 caracteres → sem erro de SQL, sem casar tudo, resposta limitada. Teste: Task 21 e Task 23.

---

## Rodada 7A — catálogo, filtros, ordenação

### Task 1: Slug nas listas do catálogo (Orixás, Finalidades, Materiais)

**Files:**
- Modify: `src/collections/catalogList.ts` (+ `slugPt()` de `src/fields/slug.ts`)
- Create: `scripts/backfill-catalog-slugs.ts` (dá slug às linhas existentes; idempotente; `context: { disableRevalidate: true }`)
- Test: `tests/int/catalog-lists.int.spec.ts`

**Interfaces:**
- Produces: `orixas.slug`, `purposes.slug`, `materials.slug` (string, único, gerado do nome como nas categorias).

- [ ] **Step 1: teste que falha.** Criar Orixá "Oxóssi de teste {ts}" → `slug === slugifyPt(title)`; criar Material "Pedra natural {ts}" → slug `pedra-natural-{ts}`; dois com o mesmo slug → erro de validação no `slug`. Limpar com `deleteDocsCreatedSince`.
- [ ] **Step 2:** rodar o arquivo → FAIL.
- [ ] **Step 3:** `catalogList` ganha `slugPt()` em `fields`; `pnpm generate:types`. Se o ajuste automático pedir confirmação no terminal → **parar** (constraint ⚠️b).
- [ ] **Step 4:** PASS; rodar `node --import=tsx/esm scripts/backfill-catalog-slugs.ts` no banco de dev (só preenche slug vazio; não apaga nada) e conferir no painel. **Step 5:** quebrar (tirar o `slugPt`) → falha; desfazer. `tsc` + `lint`. Commit `feat(catalog): slug on orixas, purposes and materials`.

### Task 2: Descrição da categoria

**Files:**
- Modify: `src/collections/Categories.ts`
- Test: `tests/int/categories.int.spec.tsx` (acrescentar)

**Interfaces:**
- Produces: `categories.description?: string | null` (textarea, rótulo "Descrição", `maxLength: 160`, `admin.description` "Aparece embaixo do título da categoria e no Google. Até 160 caracteres.").

- [ ] **Step 1:** teste: categoria com descrição de 160 caracteres salva; com 161 → erro no campo `description`; sem descrição salva.
- [ ] **Step 2:** FAIL. **Step 3:** campo + `pnpm generate:types`. **Step 4:** PASS. **Step 5:** quebrar o `maxLength` → falha; desfazer. Commit `feat(categories): short description field`.

### Task 3: Global Catálogo (faixas de preço e sinônimos)

**Files:**
- Create: `src/lib/catalog/settings.ts` (puro), `src/globals/Catalog.ts`
- Modify: `src/lib/locale.ts` (+ `formatBRLWhole`), `src/payload.config.ts` (`globals`)
- Test: `tests/int/catalog-settings.int.spec.ts` (puro + Local API)

**Interfaces:**
- Produces:
  - `formatBRLWhole(reais: number): string` → `"R$ 50"`, `"R$ 1.000"` (Intl pt-BR BRL, sem casas).
  - `type PriceRange = { id: string; label: string; minCents: number; maxCents: number | null }`
  - `DEFAULT_PRICE_LIMITS = [50, 100, 200]`
  - `priceRanges(limits: number[]): PriceRange[]` — `[50,100,200]` → ids `ate-50`, `50-100`, `100-200`, `200-mais`; labels `Até R$ 50`, `R$ 50 a R$ 100`, `R$ 100 a R$ 200`, `Acima de R$ 200`; `minCents` excluído, `maxCents` incluído (`null` na última) — decisão do dono de 09/11/2026, que substituiu "mínimo incluído, máximo excluído".
  - `validatePriceLimits(limits: unknown): true | string` (1 a 5 limites, inteiros > 0, estritamente crescentes; mensagens em pt-BR).
  - `normalizeTerm(term: string): string` (minúsculas, sem acento, espaços colapsados, `trim`).
  - `validateSynonymGroups(groups: { terms: { term: string }[] }[]): true | string` (≥ 2 termos por grupo, sem vazio, sem repetição pelo `normalizeTerm` dentro e entre grupos).
  - Global `catalog` (rótulo "Catálogo", grupo "Catálogo"; `access.update` = `adminOnly`, `read` público): `priceLimits: { value: number }[]` (rótulo "Limites das faixas de preço (R$)", `validate` → `validatePriceLimits`), `synonyms: { terms: { term: string }[] }[]` (rótulo "Sinônimos da busca"), `afterChange` → `revalidateTag('catalog', 'max')` (padrão de `src/globals/hooks/revalidateGlobal.ts`).
  - `getCatalogSettings(): Promise<{ ranges: PriceRange[]; synonyms: string[][] }>` (cache tag `catalog`; global vazio ou ilegível → `priceRanges(DEFAULT_PRICE_LIMITS)` e `[]`, com `console.error` no ilegível).

- [ ] **Step 1: testes que falham.** `priceRanges([50,100,200])` igual ao acima (comparar com ` ` normalizado para espaço); `validatePriceLimits([100,50])`, `([50,50])`, `([0])`, `([1.5])`, `([])`, `([1,2,3,4,5,6])` → string; `([50])` → `true`. `validateSynonymGroups` com `["Iemanjá","iemanja"]` → string; `["Ogum"]` sozinho → string; termo repetido em dois grupos → string. Local API: salvar `priceLimits` fora de ordem → erro; válido → `getCatalogSettings` devolve as faixas (com `next/cache` simulado).
- [ ] **Step 2:** FAIL. **Step 3:** implementar; `pnpm generate:types`. **Step 4:** PASS + `admin-pt-br` verde. **Step 5:** quebrar a regra "estritamente crescente" → falha; desfazer. Commit `feat(catalog): catalog global with price ranges and synonyms`.

### Task 4: "A partir de" = menor preço publicado (loja inteira)

**Files:**
- Modify: `src/lib/productPrice.ts`, `src/lib/showcase.ts` (usar a nova função), `src/components/store/ProductCard.tsx` (prop `priceFrom`), chamadores da home que mostram preço de produto com variação (`src/blocks/home/*` que usam `fromPriceCents`)
- Test: `tests/int/product-price.int.spec.ts`, `tests/int/showcase.int.spec.ts`, `tests/int/store-components.int.spec.tsx`

**Interfaces:**
- Produces:
  - `lowestPriceCents(product, variants: Pick<Variant, '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL'>[]): number | null` — sem variações (`enableVariants !== true`): `fromPriceCents(product)`; com variações: menor `fromPriceCents(v)` entre as variações vendáveis; nenhuma vendável → `fromPriceCents(product)`.
  - `ProductCard` prop `priceFrom?: boolean` → texto "a partir de" antes do preço (no mesmo parágrafo, lido junto: "a partir de R$ 24,90").
  - `ShowcaseProduct.cents` passa a ser o `lowestPriceCents`; `ShowcaseProduct.hasVariants` liga `priceFrom` no card da home.

- [ ] **Step 1:** o teste antigo "com variações, continua o preço base" é **substituído** por: variações 990 (publicada) e 790 (rascunho) com base 18990 → 990; nenhuma variação vendável → 18990. Vitrine: produto com variação mostra o menor preço. Card com `priceFrom` → texto "a partir de R$ 9,90".
- [ ] **Step 2:** FAIL. **Step 3:** implementar; atualizar o comentário de `fromPriceCents` e `docs/design.md` (Componentes 10: "produto com variação: 'a partir de' o menor preço").
- [ ] **Step 4:** PASS (`product-price`, `showcase`, `store-components`, `product-showcase`). **Step 5:** quebrar (ignorar `_status` da variação) → falha; desfazer. Commit `feat(price): lowest published variant price as the from price, store-wide`.

### Task 5: Nome inteiro no card (WCAG 1.4.12)

**Files:**
- Modify: `src/components/store/ProductCard.tsx` (sai `line-clamp-2`; fica `min-h-[2lh]`), `docs/design.md` (Componentes 10: "nome inteiro; reserva 2 linhas e pode crescer")
- Test: `tests/int/store-components.int.spec.tsx`

- [ ] **Step 1:** teste: o nome do card não tem classe `line-clamp-*` e o `h3` mantém `min-h-[2lh]`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** voltar o `line-clamp-2` → falha; desfazer. Commit `fix(card): never cut the product name (WCAG 1.4.12)`.

### Task 6: Leitura do catálogo (`loadCatalog`) e revalidação

**Files:**
- Create: `src/lib/catalog/types.ts`, `src/lib/catalog/load.ts`
- Modify: `src/collections/Products/revalidateShowcase.ts` (também `revalidateTag('catalog', 'max')`), `src/collections/Categories.ts`, `src/collections/catalogList.ts` (hooks com a tag `catalog`), `src/collections/Orixas.ts` (somar o hook de `catalog` aos da home)
- Test: `tests/int/catalog-load.int.spec.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `type FacetKey = 'linha' | 'finalidade' | 'material' | 'categoria'`
  - `type Taxonomy = { slug: string; title: string }`
  - `type CatalogItem = { id: number; slug: string; title: string; cents: number; hasVariants: boolean; inStock: boolean; createdAt: string; categoryTitle?: string; image?: StoreImageData; terms: Record<FacetKey, string[]> }` (`terms` = slugs)
  - `type CatalogData = { items: CatalogItem[]; lists: Record<FacetKey, Taxonomy[]> }` (listas na ordem do cadastro: `createdAt`, depois `id`)
- Produces (`load.ts`): `loadCatalog(payload: Payload): Promise<CatalogData>` (puro de Next; só publicados, sem apagados, com preço vendável via `lowestPriceCents`; disponível = sem variação `inventory > 0`, com variação alguma variação vendável com `inventory > 0`) · `getCatalog(): Promise<CatalogData>` (`unstable_cache`, tag `catalog`).

- [ ] **Step 1:** testes no banco de teste: rascunho e apagado não entram; produto sem preço não entra; variação só uma com estoque → `inStock` true; todas sem estoque → false; `terms.linha` traz os slugs dos Orixás; listas na ordem de criação. Revalidação (com `next/cache` simulado): salvar produto publicado, categoria, Orixá, finalidade e material chama `revalidateTag('catalog','max')`; rascunho não.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (mesmo estilo de `loadShowcase` em `src/lib/showcase.ts`: 3 consultas em paralelo, `pagination: false`, `select` mínimo). **Step 4:** PASS. **Step 5:** quebrar (tirar o filtro de `_status`) → falha; desfazer. Commit `feat(catalog): load the published catalog once, cached by tag`.

### Task 7: Endereço ↔ consulta (`parseCatalogParams` / `catalogHref`)

**Files:**
- Create: `src/lib/catalog/params.ts`
- Test: `tests/int/catalog-params.int.spec.ts` (puro)

**Interfaces:**
- Produces:
  - `type SortKey = 'relevancia' | 'menor-preco' | 'maior-preco'`
  - `type CatalogQuery = { linha: string[]; finalidade: string[]; material: string[]; categoria: string[]; preco: string | null; emEstoque: boolean; ordem: SortKey; pagina: number; q: string | null }`
  - `parseCatalogParams(params: Record<string, string | string[] | undefined>, ctx: { lists: CatalogData['lists']; ranges: PriceRange[]; allowCategory: boolean }): CatalogQuery` — forma dos parâmetros validada com um esquema Zod (stack; valor fora do esquema cai no padrão, nunca lança); parâmetro repetido (`?linha=ogum&linha=oxum`); slug desconhecido, `preco` desconhecido, `ordem` desconhecida (inclusive `mais-avaliados`/`melhor-nota`) e `disp` diferente de `em-estoque` → ignorados; `pagina` inteiro ≥ 1, senão 1; `categoria` só com `allowCategory`; `q` com `trim`, vazio → `null`.
  - `catalogHref(path: string, query: CatalogQuery, change?: Partial<CatalogQuery>): string` — ordem fixa dos parâmetros (`q`, `categoria`, `linha`, `finalidade`, `material`, `preco`, `disp`, `ordem`, `pagina`); omite padrão (`ordem=relevancia`, `pagina=1`, vazios); mudar qualquer coisa que não seja `pagina` volta para a página 1.
  - `isFiltered(query: CatalogQuery): boolean` (algum filtro, ordem ≠ padrão ou `q`).

- [ ] **Step 1:** testes: os casos acima, incluindo `?linha=ogum,oxum` (vírgula = slug desconhecido, ignorado), `?pagina=0`, `?pagina=abc`, ida e volta `catalogHref(parse(x)) === x` para um endereço canônico.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (não voltar à página 1 ao mudar filtro) → falha; desfazer. Commit `feat(catalog): URL is the source of truth for filters, sort and page`.

### Task 8: Filtro, facetas, ordenação e paginação (puro)

**Files:**
- Create: `src/lib/catalog/query.ts`
- Test: `tests/int/catalog-query.int.spec.ts` (puro)

**Interfaces:**
- Produces:
  - `PAGE_SIZE = 12`
  - `type FacetOption = { slug: string; title: string; count: number; checked: boolean; disabled: boolean }`
  - `type FacetGroup = { key: FacetKey; legend: 'Categoria' | 'Linha' | 'Finalidade' | 'Material'; options: FacetOption[] }`
  - `type CatalogResult = { items: CatalogItem[]; total: number; page: number; pageCount: number; outOfRange: boolean; groups: FacetGroup[]; prices: (PriceRange & { count: number; checked: boolean; disabled: boolean })[]; inStock: { count: number; checked: boolean; disabled: boolean } }`
  - `runCatalogQuery(data: CatalogData, query: CatalogQuery, opts: { ranges: PriceRange[]; base?: { categoria: string }; relevance?: Map<number, number> }): CatalogResult`
- Regras (do spec): base = categoria da página (se houver) e, com `relevance`, só ids presentes nela; OU dentro do grupo, E entre grupos; contagem de cada grupo com os **outros** grupos aplicados; grupo some se nenhuma opção tem produto na base; opção com 0 na base não aparece; opção com 0 pelos outros filtros → `disabled` (a menos que `checked`); preço: `minCents < cents ≤ maxCents` (decisão do dono, 09/11/2026); ordenação: esgotados depois, depois a chave (`relevancia` = nota da busca desc se houver, senão `createdAt` desc; `menor-preco`/`maior-preco` por `cents`), desempate `id` asc; `outOfRange` quando `page > pageCount` e `total > 0`. Ordem dos grupos: Categoria, Linha, Finalidade, Material.

- [ ] **Step 1:** testes com um catálogo fixo de ~20 itens: OU/E; contagem da Linha ignora a própria Linha; opção zero `disabled`; marcada nunca `disabled`; grupo sem nenhuma opção some; R$ 50,00 em `ate-50`, R$ 50,01 em `50-100` (regra de 09/11/2026); esgotado no fim em todas as ordens; empates de preço e data → percorrer todas as páginas dá cada id exatamente 1 vez; `pagina` 3 de 2 → `outOfRange`; produto com variação conta 1 vez.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (tirar o desempate por `id`) → falha; desfazer. Commit `feat(catalog): facet counts, sort and stable pagination`.

### Task 9: Coluna de filtros

**Files:**
- Create: `src/components/catalog/CatalogFilters.client.tsx`, `src/components/catalog/FilterGroup.tsx`
- Modify: `tests/helpers/guarded.ts` e `eslint.config.mjs` (+ `src/components/catalog`)
- Test: `tests/int/catalog-filters.int.spec.tsx`

**Interfaces:**
- Consumes: `CatalogResult`, `CatalogQuery`, `catalogHref`; `Checkbox` de `src/components/ui/checkbox.tsx` (Radix, já com área de toque de 48 px e estilo de desabilitado); rádio nativo para o preço (padrão de `src/blocks/home/ProductShowcase/Tabs.client.tsx`).
- Produces: `<CatalogFilters result query path onChange={(next: CatalogQuery) => void} />` — um `fieldset`/`legend` por grupo (`Checkbox` por opção), Preço (rádios, mais "Qualquer preço"), Disponibilidade (`Checkbox` "Em estoque") e link "Limpar filtros" (`catalogHref(path, vazio)`, mantendo `q`). Marcar chama `onChange` com a consulta nova (a Task 11 decide quando navegar).
- Rótulo acessível de cada opção: "Ogum, 8 produtos" (contagem visível "(8)" com `aria-hidden`, texto `sr-only` ", 8 produtos"; singular "1 produto"). Opção `disabled`: estilo de indisponível do `docs/design.md` (Componentes 5: borda tracejada, `texto-desabilitado`, sem opacidade).

- [ ] **Step 1:** testes: grupos e ordem; caixa marcada para slug do `query`; nome acessível "Ogum, 8 produtos" e "Oxum, 1 produto"; opção `disabled` sem classe `opacity-*`; marcar "Ogum" chama `onChange` com `linha: ['ogum']`; "Limpar filtros" mantém o `q`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar com o visual do `.plp-filters` do protótipo (tokens). **Step 4:** PASS. **Step 5:** quebrar o nome acessível → falha; desfazer. Commit `feat(catalog): filter sidebar`.

### Task 10: Barra de resultados (chips, contagem, ordenação) e grade com paginação

**Files:**
- Create: `src/components/catalog/ResultsBar.tsx`, `src/components/catalog/CatalogGrid.tsx`, `src/components/catalog/Pagination.tsx`, `src/components/catalog/CatalogCard.tsx` (cliente: `ProductCard` + `useCart().addItem`, igual ao `RealCard` de `src/blocks/home/ProductShowcase/Tabs.client.tsx` — extrair e reusar nos dois)
- Test: `tests/int/catalog-results.int.spec.tsx`

**Interfaces:**
- Produces:
  - `<ResultsBar result query path />`: chips "Remover filtro {nome}" (links `catalogHref` sem aquele valor), "Limpar tudo", contagem `role="status"` "8 produtos"/"1 produto", "Ordenar por" (`Select` de `src/components/ui/select.tsx`, com rótulo visível: Relevância, Menor preço, Maior preço; mudar chama `router.push(catalogHref(...))`).
  - `<CatalogGrid items />`: `ul` de `CatalogCard`, 2 colunas no celular, 3 em `md`, 4 em `lg`; os 4 primeiros com `priority` no `StoreImage`; `priceFrom` quando `hasVariants`; `availability` soldOut/hasOptions/available.
  - `<Pagination page pageCount hrefFor={(n) => string} />`: `nav aria-label="Paginação"`, links numerados, `aria-current="page"`, "Página anterior"/"Próxima página" (nomes acessíveis), desabilitado vira texto (sem link).
  - Vazio: `EmptyState` "Nenhum produto com esses filtros" + ação "Limpar todos os filtros".

- [ ] **Step 1:** testes: chip remove só aquele valor; contagem no singular/plural; `select` com as 3 opções reais e a escolhida; grade com 12 cards e `priceFrom` no de variação; paginação com `aria-current` e sem link na página atual; vazio com a ação.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (visual `.plp-results`, `.pager`). **Step 4:** PASS + `product-showcase` verde (card extraído). **Step 5:** quebrar o plural → falha; desfazer. Commit `feat(catalog): results bar, grid and pagination`.

### Task 11: Melhoria com JavaScript (aplicar na hora, gaveta no celular, anúncio)

**Files:**
- Create: `src/components/catalog/FiltersEnhancer.client.tsx`, `src/components/catalog/FiltersDrawer.client.tsx` (sobre `ui/sheet`)
- Test: `tests/int/catalog-enhancer.int.spec.tsx`

**Interfaces:**
- Consumes: `CatalogFilters` (`onChange`) da Task 9; `runCatalogQuery` (puro, roda também no cliente).
- Produces: no computador (`lg`), `onChange` monta o endereço com `catalogHref` e faz `router.push` em `startTransition` (scroll mantido; foco fica no controle). Celular: botão "Filtrar" (com "(2)" se houver filtros ativos) abre a gaveta "Filtrar" (a mesma coluna de filtros dentro do `ui/sheet`); mudanças só valem ao tocar "Ver N produtos", com N calculado no cliente por `runCatalogQuery` sobre uma lista enxuta da base (`{ id, cents, inStock, createdAt, terms }`, sem foto nem nome, passada como prop pela página); "Fechar filtros" e Esc fecham sem aplicar; depois de aplicar, foco no título dos resultados. Trocar de página: rola até o topo dos resultados e foca o título.

- [ ] **Step 1:** testes (router simulado): mudar a caixa "Ogum" no computador chama `push('/categoria/velas?linha=ogum')`; no celular não chama até "Ver N produtos"; marcar "Ogum" na gaveta muda o botão para "Ver 8 produtos" (dados fixos); Esc fecha sem chamar; botão "Filtrar (2)".
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (aplicar no celular sem confirmar) → falha; desfazer. Commit `feat(catalog): instant filters on desktop, drawer on mobile`.

### Task 12: Página `/categoria/[slug]`

**Files:**
- Create: `src/app/(app)/categoria/[slug]/page.tsx`, `src/app/(app)/categoria/[slug]/loading.tsx` (`ProductGridSkeleton count={12} label="Carregando produtos…"`), `src/components/catalog/CatalogPage.tsx` (montagem comum à `/shop`), `src/components/catalog/Breadcrumb.tsx`
- Test: `tests/int/catalog-page.int.spec.tsx`

**Interfaces:**
- Consumes: `getCatalog`, `getCatalogSettings`, `parseCatalogParams`, `runCatalogQuery`, componentes das Tasks 9–11.
- Produces: `<CatalogPage title description? path data settings query base? breadcrumb />`. Página: slug sem categoria → `notFound()`; `outOfRange` → `notFound()`; caminho "Você está aqui" (Início › Velas) + JSON-LD `BreadcrumbList`; `h1` nome, descrição se houver; categoria sem produto publicado → `EmptyState` com link "Ver todos os produtos" (`/shop`). `generateMetadata`: título "Velas | Loja 7 Toco" (nome da loja de `src/lib/brand.ts`), descrição = `description` ou "Velas na Loja 7 Toco, com envio para todo o Brasil."; `alternates.canonical` = `/categoria/velas` (página ≥ 2: com `?pagina=N`); `isFiltered` → `robots: { index: false, follow: true }`. Erro ao ler o catálogo → `EmptyState` "Não foi possível carregar os produtos" + "Tentar de novo" (link para o mesmo endereço).

- [ ] **Step 1:** testes (render do componente de servidor com dados fixos): `h1`, caminho, JSON-LD com 2 itens; `?linha=ogum` → só Ogum e `robots` noindex; parâmetros quebrados (`?pagina=abc&preco=x&linha=a,b`) → renderiza sem erro; página 3 de 2 → `notFound`; slug inexistente → `notFound`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar o `canonical` → falha; desfazer. Commit `feat(catalog): category page`.

### Task 13: `/shop` nova (todos os produtos) e saída do exemplo

**Files:**
- Modify: `src/app/(app)/shop/page.tsx` (usa `CatalogPage` com `allowCategory`; `h1` "Todos os produtos"; com `q`: "N resultados para '…'" e busca simples por `title`/`description` `like`, em pt-BR, até a 7B; `?category=<id>` → `permanentRedirect('/categoria/<slug>' + outros parâmetros)`, id inexistente → `/shop`)
- Delete: `src/app/(app)/shop/layout.tsx`, `src/app/(app)/shop/loading.tsx` (troca por um novo com `ProductGridSkeleton`), `src/components/ProductGridItem`, `src/components/Grid` (`tile`, `Label`), `src/components/layout/search/*`, `src/components/Search`, `src/components/LoadingSpinner` (se nada mais usar), `sorting` de `src/lib/constants.ts`
- Test: `tests/int/catalog-page.int.spec.tsx` (acrescentar), `tests/int/shop-redirect.int.spec.ts`

- [ ] **Step 1:** testes: `/shop` mostra o grupo Categoria com **11+ categorias** na ordem do cadastro (item do roadmap); `?category=<id>&ordem=menor-preco` → redireciona para `/categoria/<slug>?ordem=menor-preco`; id inexistente → `/shop`; `?q=vela` → "N resultados para 'vela'".
- [ ] **Step 2:** FAIL. **Step 3:** implementar; apagar o exemplo; `pnpm exec knip` sem nada novo. **Step 4:** PASS + `pnpm check:launch` com menos textos em inglês (anotar o número). **Step 5:** quebrar o redirecionamento → falha; desfazer. Commit `feat(shop): all-products page on the new catalog, drop the template shop`.

### Task 14: Links da loja apontam para `/categoria/<slug>`

**Files:**
- Modify: `src/utilities/getCategories.ts` (`href: /categoria/${slug}`), `src/components/Header/CategoryNav.tsx` e `MobileMenu.tsx` (categoria aberta: `aria-current="page"` + visual de ativo, por `usePathname`), `src/endpoints/seed/home.ts` (submenus: coluna "Por Orixá"/"Por linha" → `?linha=<slug>`, "Por material" → `?material=<slug>`, "Por finalidade"/"Proteção" → `?finalidade=<slug>` quando o rótulo é item cadastrado; senão a categoria)
- Test: `tests/int/category-nav.int.spec.tsx`, `tests/int/home-seed.int.spec.ts`, testes que esperam `/shop?category=` (atualizar)

- [ ] **Step 1:** testes: `getCategories` dá `/categoria/velas`; no endereço `/categoria/velas` o item Velas tem `aria-current="page"`; seed: link "Ogum" da coluna "Por Orixá" de Guias = `/categoria/guias?linha=ogum`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS + suíte `test:int` inteira verde. **Step 5:** quebrar o `aria-current` → falha; desfazer. Commit `feat(nav): category links to /categoria and filtered submenus`.

### Task 15: Itens de exemplo do protótipo (só em desenvolvimento)

**Files:**
- Modify: `src/components/catalog/ResultsBar.tsx` (opções "Mais avaliados" e "Melhor nota" com selo, só em dev), `src/components/catalog/CatalogFilters.tsx` ("Últimas unidades" e "Sob encomenda" com selo, só em dev), `src/components/catalog/CatalogCard.tsx` (coração "Adicionar {nome} aos favoritos", só em dev), `src/app/(app)/design-system/_sections/*` (card de exemplo com estrelas, "de/por" e "restam 3", com selo)
- Test: `tests/int/catalog-examples.int.spec.tsx`

**Interfaces:**
- Consumes: `isExampleOnlyVisible(env)`, `ExampleSeal`, `EXAMPLE_ITEM_TOAST`.
- Regra: em dev, escolher um item de exemplo mostra o `toast(EXAMPLE_ITEM_TOAST)` e **não** muda endereço nem resultado (o `select` volta à opção anterior; a caixa não fica marcada); em produção, nada disso é renderizado.

- [ ] **Step 1:** testes: `env='production'` → nenhum dos itens no HTML; `env='development'` → itens com selo; escolher "Melhor nota" chama o toast e não chama `router.push`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (mostrar em produção) → falha; desfazer. Commit `feat(catalog): prototype-only items as inert examples in development`.

### Task 16: Seed com produtos provisórios suficientes

**Files:**
- Create: `src/endpoints/seed/catalogProducts.ts` (lista de dados provisórios: ~16 guias, uma por Orixá cadastrado, e ~6 velas, ligados a Orixás, finalidades e materiais do seed, reusando as fotos provisórias já subidas; alt marcado como provisório; 1 esgotado; 1 com variações)
- Modify: `src/endpoints/seed/index.ts` (cria esses produtos depois dos atuais)
- Test: `tests/int/home-seed.int.spec.ts` ou novo `tests/int/catalog-seed.int.spec.ts` (só os dados puros: quantidade > 12 em Guias, todos com Orixá, nomes sem número inventado)

- [ ] **Step 1:** teste puro dos dados. **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** ⚠️ **pedir ok ao dono** antes de rodar o seed completo no banco de dev (apaga tudo). Com o ok, rodar pelo botão do painel e conferir `/categoria/guias` com 2 páginas. Quebrar o teste (11 guias) → falha; desfazer. Commit `feat(seed): provisional catalog products for filters and pagination`.

### Task 17: e2e do catálogo

**Files:**
- Create: `tests/e2e/catalog.e2e.spec.ts`, `tests/helpers/catalogFixtures.ts` (cria no banco de teste uma categoria com 14 produtos publicados + 1 rascunho, Orixás e preços conhecidos, com `fakeMedia`; apaga no fim)

- [ ] **Step 1: escrever** (1440 e 320 px): filtrar Linha pelo teclado → endereço com `?linha=`, contagem anunciada na região `role="status"`; ordenar "Menor preço" → primeiro card é o mais barato; página 2 pelo link; "voltar" do navegador volta ao filtro anterior; rascunho nunca aparece; gaveta no celular: abrir, marcar, "Ver produtos", Esc fecha sem aplicar; axe sem violações; toque ≥ 44 px (`tests/helpers/touch.ts`); sem rolagem lateral em 320 px; link antigo `/shop?category=<id>` cai na categoria.
- [ ] **Step 2:** `pnpm test:e2e tests/e2e/catalog.e2e.spec.ts` → PASS (as telas já existem; se algo falhar, é bug da tarefa dona — corrigir lá). **Step 3:** quebrar o `aria-live` → o teste falha; desfazer. Commit `test(e2e): catalog filters, sort, pages and drawer`.

### Task 18: Meta de velocidade da página de categoria

**Files:**
- Create: `tests/perf/category.perf.spec.ts` (mesmas metas e celular de `tests/perf/home.perf.spec.ts`: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms com um clique de filtro)
- Modify: `tests/helpers/seedHomeCli.ts` ou o `webServer` de `playwright.perf.config.ts` (garantir uma categoria com produtos no banco de teste, usando `catalogFixtures`)

- [ ] **Step 1:** escrever. **Step 2:** **não rodar agora** (perf é do "Pronto", depois do Codex); só `tsc`. Commit `test(perf): category page budgets`.

> **Acabamento da 7A (antes do Codex):** passar `/baseline-ui` e `/fixing-accessibility` nos arquivos de `src/components/catalog/` e `src/app/(app)/categoria/`. Corrigir só o que não conflita com `docs/design.md` e `docs/stack.md` (ver `docs/claude-tools.md`); commit `fix(catalog): UI and accessibility polish`. Na 7B, o mesmo para a `SearchPalette`.

> **Fim da 7A → parar.** Avisar o dono: "7A pronta para o Codex" (branch `etapa-7-catalogo`). Corrigir o que o Codex achar (grave/comum) antes da 7B.

---

## Rodada 7B — busca

### Task 19: Plugin de busca + extensões do Postgres

**Files:**
- Modify: `package.json` (⚠️ pedir ok antes: `pnpm add @payloadcms/plugin-search@3.92.1`), `src/plugins/index.ts` (plugin com `collections: ['products']`, `beforeSync` monta `searchText`), `src/payload.config.ts` (`postgresAdapter({ extensions: ['unaccent', 'pg_trgm'] })`), `docs/stack.md` (pacote + extensões)
- Test: `tests/int/search-index.int.spec.ts`

**Interfaces:**
- Produces: coleção `search` (rótulo "Índice de busca", grupo "Catálogo", só leitura no painel, `access.read` público só para campos `title`/`doc`, create/update/delete só pelo plugin) com campo `searchText` = nome, SKU, títulos de categorias, Orixás, finalidades e materiais, separados por espaço; `buildSearchText(product: Product): string` (puro, exportado para teste); renomear Orixá/finalidade/material/categoria reindexa os produtos ligados (hook `afterChange` dessas coleções); rascunho e apagado saem do índice.

- [ ] **Step 1:** testes: `buildSearchText` com Orixá Ogum e material Miçanga contém "Ogum" e "Miçanga"; produto publicado aparece em `search`; despublicar remove; renomear o Orixá muda o `searchText`; extensões existem (`select extname from pg_extension` contém `unaccent` e `pg_trgm`).
- [ ] **Step 2:** FAIL. **Step 3:** implementar; `generate:types`. **Step 4:** PASS. **Step 5:** quebrar (sem Orixá no texto) → falha; desfazer. Commit `feat(search): search index with the whole product record`.

### Task 20: Termos da busca (puro)

**Files:**
- Create: `src/lib/search/terms.ts`
- Test: `tests/int/search-terms.int.spec.ts`

**Interfaces:**
- Produces: `MAX_QUERY_CHARS = 64` · `MAX_QUERY_WORDS = 6` · `STOPWORDS` (de, da, do, das, dos, para, pra, com, e, o, a, os, as, em, no, na) · `searchTerms(q: string): string[]` (corta em 64 caracteres, `normalizeTerm`, separa por espaço/pontuação, tira palavras vazias e letras soltas, mantém números, até 6 palavras, sem repetidas) · `expandSynonyms(terms: string[], groups: string[][]): string[][]` (cada termo vira a lista dele + sinônimos normalizados; termo de várias palavras do grupo, ex.: "fio de contas", entra inteiro).

- [ ] **Step 1:** testes: `searchTerms('Vela de 7 dias para OGUN')` → `['vela','7','dias','ogun']`; 500 caracteres → ≤ 6 termos; `'%_\\'` → `[]`; `expandSynonyms(['iemanja'], [['Iemanjá','Yemanjá','Janaína']])` → `[['iemanja','yemanja','janaina']]`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (manter "de") → falha; desfazer. Commit `feat(search): query terms, stopwords and synonyms`.

### Task 21: Consulta tolerante (`unaccent` + `pg_trgm`)

**Files:**
- Create: `src/lib/search/query.ts`
- Modify: `src/payload.config.ts` ou `src/plugins/index.ts` (índice GIN de trigramas sobre `unaccent(lower(search_text))` criado de forma idempotente na subida — o executor confere na doc do `@payloadcms/db-postgres` (`afterSchemaInit`/`beforeSchemaInit`) o jeito suportado; `unaccent` não é `IMMUTABLE`: usar a função wrapper imutável `f_unaccent` criada junto, padrão conhecido do Postgres)
- Test: `tests/int/search-query.int.spec.ts` (banco de teste)

**Interfaces:**
- Produces: `searchProductIds(payload: Payload, terms: string[][]): Promise<Map<number, number>>` (id do produto → nota 0–1; cada grupo de termos precisa casar por `ILIKE '%termo%'` **ou** `word_similarity(termo, texto) ≥ 0.4`; nota = média do melhor por grupo; SQL só com parâmetros (`sql` do drizzle com placeholders), `%`/`_`/`\` escapados no `ILIKE`; no máximo 200 ids).

- [ ] **Step 1:** testes com produtos de teste: "ogun" acha a guia de Ogum; "iemanja" acha "Iemanjá"; "miçanga" acha produto cujo material é Miçanga mas o nome não tem; "vela ogum" exige as duas palavras; "7" acha "7 dias" e não acha produto sem "7"; `'%'` não casa tudo; aspas e emoji não dão erro; índice existe (`pg_indexes`).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (sem escapar `%`) → falha; desfazer. Commit `feat(search): typo- and accent-tolerant product search`.

### Task 22: Resultados da busca na `/shop`

**Files:**
- Modify: `src/app/(app)/shop/page.tsx` (com `q`: `searchTerms` → `expandSynonyms` (sinônimos de `getCatalogSettings`) → `searchProductIds` → `runCatalogQuery(..., { relevance })`; sai a busca simples da Task 13)
- Test: `tests/int/catalog-page.int.spec.tsx` (acrescentar)

- [ ] **Step 1:** testes: `?q=ogun` → "1 resultado para 'ogun'" com a guia; filtros e ordenação continuam valendo sobre o resultado; sem resultado → `EmptyState` "Nada encontrado para 'xyz'" com links das categorias (ordem do cadastro) e, se `word_similarity` achar um termo do índice ≥ 0,3, "Você quis dizer 'vela'?" (link `?q=vela`); `q` só com palavras vazias → mostra todos os produtos.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar (ignorar a relevância na ordem) → falha; desfazer. Commit `feat(search): search results page with filters`.

### Task 23: Endpoint de sugestões

**Files:**
- Create: `src/app/(app)/api/search/suggestions/route.ts` (GET `?q=`) — confirmar que `/api/*` não colide com as rotas do Payload (`src/app/(payload)/api`); se colidir, usar `src/app/(app)/busca/sugestoes/route.ts`
- Test: `tests/int/search-suggestions.int.spec.ts`

**Interfaces:**
- Produces: resposta `{ total: number; items: { slug: string; title: string; cents: number; priceFrom: boolean; image?: StoreImageData }[] }` com no máximo 5 itens, só publicados; `q` validado com Zod (string, cortada em 64 caracteres); `q` com menos de 2 letras úteis → `{ total: 0, items: [] }`; `Cache-Control: public, max-age=30`; só GET.

- [ ] **Step 1:** testes: limite de 5; rascunho fora; `q` de 500 caracteres responde 200 com ≤ 5; POST → 405.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar o limite → falha; desfazer. Commit `feat(search): suggestions endpoint`.

### Task 24: Paleta do cabeçalho com resultados ao vivo

**Files:**
- Modify: `src/components/Header/SearchPalette.tsx`
- Test: `tests/int/header.int.spec.tsx` (ou o teste da paleta que existir)

**Interfaces:**
- Consumes: endpoint da Task 23.
- Produces: a partir de 2 letras, espera 200 ms sem digitar e busca; lista `role="listbox"` com até 5 `role="option"` (foto `cartThumb`, nome, `Price`), setas mudam a opção ativa (`aria-activedescendant`), Enter abre o produto ativo (ou `/shop?q=` sem ativo); última linha "Ver todos os N resultados"; erro de rede → some a lista e Enter continua levando a `/shop?q=`; resposta antiga não sobrescreve a nova (cancelar o pedido anterior); sugestões do painel continuam com campo vazio.

- [ ] **Step 1:** testes (fetch simulado): digitar "og" → 1 pedido depois de 200 ms; seta para baixo + Enter → `router.push('/products/<slug>')`; "Ver todos os 3 resultados"; resposta lenta antiga ignorada.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** quebrar o cancelamento → falha; desfazer. Commit `feat(search): live results in the header palette`.

### Task 25: e2e da busca

**Files:**
- Create: `tests/e2e/search.e2e.spec.ts` (usa `catalogFixtures`)

- [ ] **Step 1: escrever:** pelo atalho `/`, digitar "ogun", ver a guia na paleta, setas + Enter abrem o produto; Enter sem opção vai a `/shop?q=ogun` com o resultado; sem resultado mostra as categorias; axe na página de resultados e com a paleta aberta (1440 e 320 px).
- [ ] **Step 2:** `pnpm test:e2e tests/e2e/search.e2e.spec.ts` → PASS. **Step 3:** quebrar o `role="option"` → falha; desfazer. Commit `test(e2e): search palette and results`.

### Task 26: Documentos e lista de sinônimos para o dono

**Files:**
- Modify: `docs/roadmap.md` (etapa 7 ✅ com resumo; etapa 16: slugs das listas, `categories.description`, global `catalog`, coleção `search`, índice de trigramas, `f_unaccent`, extensões; etapa 17: limite de pedidos por IP nas sugestões; etapa 18: `sitemap.xml` com categorias; número novo do `check:launch`), `docs/stack.md` (plugin de busca "instalado", extensões), `docs/design.md` (endereços da loja, regras dos filtros: controles, opção indisponível, gaveta), seed do global `catalog` com a lista inicial de sinônimos (`src/endpoints/seed/index.ts`)

- [ ] **Step 1:** escrever a lista inicial de sinônimos (Orixás com grafias: Iemanjá/Yemanjá/Janaína, Oxóssi/Oxossi/Odé, Ogum/Ogun, Xangô/Shango, Iansã/Oyá, Oxum/Oshun, Obaluaiê/Omulu/Omolu, Nanã/Nanã Buruquê; produtos: guia/fio de contas/colar) e **mostrar ao dono para revisar** antes do merge.
- [ ] **Step 2:** docs atualizados; `pnpm lint`, `tsc`, `test:int`. Commit `docs: stage 7 catalog and search`.

> **Fim da 7B → parar.** Avisar o dono: "7B pronta para o Codex". Com o Codex limpo: "Pronto" inteiro (lint, tsc, `test:int`, `test:net`, `test:e2e`, `test:perf`, `contrast`, `knip`, `build`), screenshots 1440/320 em `~/Downloads`, revisor independente, `/code-review` (busca = segurança) e merge na `main` — uma vez só.
