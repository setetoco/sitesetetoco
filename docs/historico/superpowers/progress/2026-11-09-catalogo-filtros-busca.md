# SDD ledger — plan: docs/superpowers/plans/2026-11-09-catalogo-filtros-busca.md

> Histórico, só leitura: diário de trabalho da etapa, em inglês curto. Copiado de `.superpowers/` (pasta local, fora do git) em 09/12/2026, sem mudar o texto. Os caminhos citados são os da época; os relatórios, briefs e diffs citados não foram guardados.


Spec: docs/superpowers/specs/2026-11-09-catalogo-filtros-busca-design.md
Branch: etapa-7-catalogo (base main 1c32128; docs 1122053, skills 1efafea)
Models (owner): implement + review = opus/high; fix rounds = fable.
Owner flow: small parts; only fast tests per task; stop at end of 7A for Codex.

Ruling: work on branch etapa-7-catalogo in the main checkout, no worktree — the .env/.env.test, dev DB and test servers live here (same as stages 5–6) — cost if wrong: none (branch isolates commits).

## Pre-flight scan

| Tasks | Shared file / interface | Finding |
|---|---|---|
| T1 ↔ T6 | `catalogList.ts` (T1 slug field; T6 revalidate hooks) | compatible |
| T2 ↔ T6 | `Categories.ts` (T2 description; T6 catalog tag in existing hooks) | compatible |
| T3 → T7, T8, T12 | `PriceRange`, `getCatalogSettings` | consistent names/types |
| T3 → T20 | `normalizeTerm` | consistent |
| T4 → T6 | `lowestPriceCents` used by `loadCatalog` | consistent |
| T4 ↔ T5 ↔ T10 ↔ T15 | `ProductCard` (`priceFrom`, name clamp, CatalogCard, heart) | sequential edits, compatible |
| T6 → T7 → T8 | `CatalogData`, `FacetKey`, `CatalogQuery` (`emEstoque`) | consistent |
| T8 → T11 | `runCatalogQuery` on client with slim items | T11 needs the page to pass slim items; T12 interfaces silent → Ruling R1 |
| T9/T10 → T11 | GET form, `form=` attribute | consistent |
| T12 → T13 | `CatalogPage` with `allowCategory` | consistent |
| T13 → T8 | simple `q` search interim; ordering under `relevance` | T8 says score desc else createdAt; equal scores fall to id → Ruling R2 |
| T13 → T22 | interim search replaced | consistent |
| T14 → T12/T13 | category slug hrefs, redirect | consistent |
| T16 ↔ T26 | seed `index.ts` (products; catalog synonyms) | compatible |
| T17 → T18, T25 | `catalogFixtures` | consistent |
| T19 → T21 | `search` collection `searchText` column | consistent |
| T23 → T24 | endpoint path decided in T23 | carry actual path into T24 dispatch |

| Task | Self-consistency |
|---|---|
| T1 | test/code agree; backfill idempotent; stop if push asks confirmation |
| T2 | ok |
| T3 | ok (labels compared with NBSP normalized) |
| T4 | replaces an existing test on purpose (plan says so) — ok |
| T5 | ok |
| T6 | ok |
| T7 | ok |
| T8 | see R2 |
| T9–T10 | ok |
| T11 | see R1 |
| T12 | ok |
| T13 | ok |
| T14 | ok |
| T15 | ok |
| T16 | destructive seed → stop for owner OK (plan says so) |
| T17–T18 | T18 does not run perf (by plan) |
| T19 | package install → stop for owner OK (plan says so) |
| T20–T26 | ok |

Ruling R1: T12 passes to the enhancer/drawer a slim list of the page's base items (`{ id, cents, inStock, createdAt, terms }`) plus `ranges`, so T11's live "Ver N produtos" works — T11 brief requires it, T12 brief silent — cost if wrong: one extra prop wiring in T12.
Ruling R2: with `relevance`, sort = score desc, then createdAt desc, then id asc (sold-out still last) — keeps T13's interim equal-score search in "newest first" — cost if wrong: different order on /shop?q= until 7B.

## Progress
Task 1: dispatched (base 1efafea, opus/high)
Task 1: BLOCKED — push warned NOT NULL slug on 12 rows (test DB), nothing applied. Ruling: slug column nullable (required:false), slugPt validate still requires on save; backfill dev+test — cost if wrong: a row without slug until next save (filter ignores it). Resumed implementer.
Ruling R3 (owner reminder: use stack tech): filters use ui/checkbox + ui/select (Radix/shadcn), native radio for price (home tabs precedent); Zod validates URL params (T7) and endpoint q (T23); 'filters work without JS' dropped (chips/pagination links still work) — plan T9/T10/T11 + spec updated, docs commit after Task 1 — cost if wrong: no-JS users can't filter (rare).
Task 1: implementer DONE_WITH_CONCERNS (b988073; int 1587, tsc/lint/knip ok; backfill dev 12/3/3). Concern: changed src/fields/slug.ts (beforeValidate generates slug on create) — affects categories/products/pages. Docs/settings commit 56816fb (controller, neon plugin + R3 docs). Review dispatched (opus/high).
Task 1: review Approved (opus) — 0 Critical/Important. ⚠️ backfill verified by controller via Neon MCP SELECT: dev (branch "production" br-tiny-breeze) orixas 12/12, purposes 3/3, materials 3/3 with slug; test (br-red-morning) orixas 12/12, purposes/materials 0 rows.
Task 1: minor (deferred): slug.ts:51 ignores fieldToUse alias (unused today)
Task 1: minor (deferred): backfill stops on slug collision without naming the row
Task 1: minor (deferred): catalog-lists test counts.materials >= 1 is weak (value asserts compensate)
Task 1: minor (deferred): slug type is string|null — T6/T7 must skip/ignore null slugs when building terms/URLs (carry to T6 dispatch)
Task 1: minor (deferred): duplicate-slug test only proven at RED
Task 1: complete (commits 1efafea..b988073, review clean)
Note: Neon dev DB is the branch named "production" (default) — real production must be a separate branch/project at stage 23; tell owner.
Task 2: dispatched (base 56816fb, opus/high)
Rule (owner 09/11): lint warnings ratchet — baseline 79; new code 0 warnings; touched old files leave clean; total never rises. Carry into every brief from Task 3 on; Task 2 checked at review.
Task 2: implementer DONE (c8b92b1; int 1590, tsc/lint/knip ok, 79 warnings unchanged). Review dispatched (opus/high).
Task 2: review Approved (opus) — 0 Critical/Important.
Task 2: minor (deferred): 160-char test is ASCII only (UTF-16 length; NFD/emoji count 2)
Task 2: minor (deferred): blank/whitespace description saves — T12 must treat trim()==='' as absent (carry to T12 dispatch)
Task 2: complete (commits 56816fb..c8b92b1, review clean)
Task 3: dispatched (base c8b92b1, opus/high)
Task 3: implementer DONE_WITH_CONCERNS (83699eb; int 1628, tsc/knip ok, lint 79 warnings unchanged). Ruling: getCatalogSettings lives in src/lib/catalog/getCatalogSettings.ts (settings.ts stays pure) — brief said settings.ts pure but silent on the cached loader — cost if wrong: one import path. Review dispatched (opus/high).
Task 3: review Approved (opus) — 0 Critical/Important. tsc re-run by controller at 83699eb: exit 0 (LSP diagnostics stale).
Task 3: minor (deferred): invalid validatePriceLimits cases assert only typeof string, not the message
Task 3: minor (deferred): duplicate-synonym Local API test checks path, not the pt-BR message
Task 3: minor (deferred): stored synonyms not re-validated on read (1-term/empty groups reach search) — carry to T20/T22
Task 3: minor (deferred): "Até R$ 50" excludes R$ 50,00 (spec/prototype rule; label ambiguity at the boundary) — final review/owner UX triage
Task 3: minor (deferred): catalog global is a shared singleton in the test DB — only catalog-settings test should write it (carry to later briefs)
Task 3: complete (commits c8b92b1..83699eb, review clean)
Task 4: dispatched (base 83699eb, opus/high). Context given: price rule ignores stock (sold-out sellable variant still counts for 'a partir de').
Owner OK (09/11): minors batched into ONE fix round at end of 7A (before Codex); dependents carried into briefs; owner decision at end of 7A: 'Até R$ 50' label boundary. Watch: LSP flags catalog-settings.int.spec.ts:176 synonyms unknown[] — tsc was 0 at 83699eb; re-check tsc after Task 4.
Task 4: implementer DONE_WITH_CONCERNS (35fc2b0; int 1634, lint 79). Concern 1 pre-existing real bug: FeatureCards real product w/o variants shows no price (defaultPopulate lacks _status/priceInBRLEnabled). Ruling: fix now in Task 4 (owner rule: normal-use bug) via defaultPopulate + real-path test; add guard lowestPriceCents→null for draft/deleted product; park >10 variants in FeatureCards (rare) — cost if wrong: products defaultPopulate grows by 3 fields. Resumed implementer before review.
Task 4: parked — FeatureCards uses at most 10 variants (join default limit) for the from price — Ruling: rare (>10 variants), real and deferred; catalog uses loadCatalog (all variants).
Task 4: fix pre-review done (bd35a7f; int 1636; lint 78). Review dispatched (opus/high).
Task 4: review Approved (opus) — 0 Critical/Important.
Task 4: minor (deferred): Pix line "R$ X no Pix" lacks "a partir de" on variant cards (ambiguous copy)
Task 4: minor (deferred): "a partir de R$ 1.234,56" may wrap at 320 px / misalign rows vs skeleton — check in visual pass + perf CLS
Task 4: minor (deferred): docs/design.md:39 mentions catalog using the rule before it exists — Pronto item 6
Task 4: minor (deferred): FeatureCards comment line breaks
Task 4: complete (commits 83699eb..bd35a7f, review clean)
Task 5: dispatched (base bd35a7f, opus/high)
Task 5: implementer DONE (7c0647f; int 1636; lint 78). Note: ExampleProductCard (dev-only examples) still line-clamp-2 → minor batch. Review dispatched (opus/high).
Task 5: review Needs fixes (opus) — Important: long word still cut (article overflow-hidden, no break-words on h3).
Task 5: minor (deferred): ExampleProductCard.tsx:124 still line-clamp-2 (dev-only examples)
Ruling: fix rounds go to a fresh Fable implementer (owner rule overrides skill's "resume original for rounds 1-3") — cost if wrong: fixer re-reads context (small).
Task 5: fix round 1 dispatched (fable/high, FIX_BASE 7c0647f)
Task 5: fix round 1/5 (2 addressed, 0 open — long word break-words + stronger test; commits 7c0647f..18c6972, fable)
Task 5: minor (deferred): Tailwind 4 canonical class is wrap-break-word (break-words generates same CSS; matches PhotosSection)
Task 5: complete (commits bd35a7f..18c6972, review clean after 1 fix round)
Task 6: dispatched (base 18c6972, opus/high). Carried: skip null/empty slugs (T1 minor); don't write catalog global (T3 minor).
Task 6: implementer DONE_WITH_CONCERNS (091b2d9; int 1658; lint 78; knip ok). Ruling: keep getCatalog revalidate 3600 (webhook stock decrement bypasses hooks; same as home showcase; checkout re-checks stock server-side) — cost if wrong: sold-out product looks available up to 1 h; better fix (revalidate catalog from settle) touches payments → note for stage 9/14 with /code-review. Review dispatched (opus/high).
Task 6: review Approved (opus) — 0 Critical/Important.
Task 6: minor (deferred): load.ts:252-258 populate fetches taxonomy slugs never used (wasted joins)
Task 6: minor (deferred): load.ts:304 cast `as Product[]` hides the select-narrowed type (use Pick like CatalogVariant)
Task 6: minor (deferred): plan's Step 5 break (drop _status) is masked by lowestPriceCents guard — proven with both removed
Task 6: minor (deferred): revalidation test covers product only (variants covered indirectly)
Task 6: complete (commits 18c6972..091b2d9, review clean)
Task 7: dispatched (base 091b2d9, opus/high). Zod required (R3).
Task 7: implementer DONE (b63db1a; int 1699; lint 78). knip exit 1: exported type SortKey unused yet. Ruling: accept until T10 (ResultsBar sort uses SortKey); knip is a Pronto gate at the end of the round — cost if wrong: knip red between T7 and T10. Review dispatched (opus/high).
Task 7: review Approved (opus) — 0 Critical/Important; reviewer ran focused test 37/37.
Task 7: minor (deferred): catalogHref writes values in given order, no dedupe — T9/T11 must pass values in lists (register) order (carry to T9/T11 dispatch)
Task 7: minor (deferred): change-semantics tests ({linha:[]}, {preco:null}, {q:null}, filter+pagina) assert input only, not output
Task 7: minor (deferred): no test for literal '+' in q
Task 7: complete (commits 091b2d9..b63db1a, review clean)
Task 8: dispatched (base b63db1a, opus/high). Rulings given: R2 sort; q ignored by runCatalogQuery (search via relevance); Categoria group hidden when base.categoria — cost if wrong: category page lacks a forced single-option group (intended); per-option counts use all other filters incl. price/stock; out-of-range → empty items.
Task 8: implementer DONE (87ab612; int 1730; lint 78; knip: FacetOption/FacetGroup + SortKey unused until T9/T10). Concern: checked slug with 0 in base (?linha=exu) not in group → T10 chips must come from query+lists so it can be removed (carry). Review dispatched (opus/high).
Task 8: review Needs fixes (opus) — Important: empty price ranges always listed (spec:103). Reviewer ran focused 27/27 + eslint clean.
Ruling: fix round includes 2 minors (checked option with 0 in base stays visible + its group; page=1 when total 0) — they make T8's concern about un-removable filters disappear at the source — cost if wrong: small extra code in query.ts.
Task 8: minor (deferred): "variant counts once" test can't fail from query.ts (guarantee lives in loader)
Task 8: minor (deferred): Disponibilidade shown even if whole base sold out (rare)
Task 8: fix round 1 dispatched (fable/high, FIX_BASE 87ab612)
Task 8: fix round 1/5 (3 addressed, 0 open — empty price ranges hidden, checked 0-count option kept, page=1 when total 0; commits 87ab612..611f6b9, fable)
Task 8: complete (commits b63db1a..611f6b9, review clean after 1 fix round)
Task 9: dispatched (base 611f6b9, opus/high). Carried: values in register order for catalogHref (T7 minor); ui/checkbox + native radio (R3); guarded.ts+BASE_FILES for src/components/catalog.
Task 9: implementer DONE_WITH_CONCERNS (551d60a; int 1750; guards 688; lint 78; knip: FacetOption only). Carry: T12 must wrap filters in the .plp-filters card aside (border/radius/padding/sticky) from lg; T17 e2e must check custom radio focus + touch; 'Limpar filtros' keeps q and ordem (prototype). Review dispatched (opus/high).
Task 9: review Approved (opus) — 0 Critical/Important; reviewer ran focused 9/9.
Task 9: minor (deferred): no test proves change resets pagina (QUERY.pagina already 1)
Task 9: minor (deferred): "Limpar" border borda-enfase vs prototype --line (unjustified deviation)
Task 9: minor (deferred): no price ranges → Preço group hidden even if query.preco set (only "Limpar" removes it; rare)
Task 9: minor (deferred): 48px checkbox hit area overlaps 2px between 44px rows; T12 needs p-5 on the aside
Task 9: minor (deferred): native radio arrows fire onChange per key — T11 must decide (carry to T11)
Task 9: complete (commits 611f6b9..551d60a, review clean)
Task 10: dispatched (base 551d60a, opus/high). Carried: chips from result.groups/prices (checked always present); Limpar tudo keeps q; ui/select (R3); CatalogCard extracted from RealCard.
Task 10: implementer DONE_WITH_CONCERNS (fa3e460; int 1787; guards 853; lint 78; knip FacetOption only).
Ruling: grid 2 cols mobile, 3 from md, no 4th column at lg (prototype .plp-grid = 3; spec/design say "3–4"; 4 cols beside filters at 1024px ≈160px cards, add-to-cart doesn't fit); preload first 3 (= first row) — cost if wrong: one class + test change.
Carry: T12 — productCard image `sizes` assumes 4 cols (home); catalog grid is 3 → fix sizes for catalog. T13 — /shop?q= empty with no filters needs its own empty state ("Limpar todos os filtros" loops). T11 — slot for mobile "Filtrar" button in ResultsBar. Pagination takes hrefFor fn → render from a server component.
Review dispatched (opus/high).
Task 10: review Approved (opus) — 0 Critical/Important.
Task 10: minor (deferred): CatalogGrid passes whole CatalogItem (terms, createdAt) to client CatalogCard — inflates RSC payload
Task 10: minor (deferred): current page is a link (spec says <a aria-current>; brief said no link) — undeclared deviation; spec wins
Task 10: minor (deferred): no ellipsis for many pages; prev link if page > pageCount (T12 404s outOfRange)
Task 10: minor (deferred): preload test checks cards 1 and 3 only, and only "not lazy"
Carry T11/T12/T17: role=status must persist across navigations (not remount) so the count is announced — verify in T17 e2e.
Task 10: complete (commits 551d60a..fa3e460, review clean)
Ruling R4 (T11): desktop filter changes navigate after a short debounce (~250 ms, one router.push with the latest query), so arrow keys on the price radios and quick multi-clicks produce one history entry — cost if wrong: 250 ms delay on desktop filtering.
Task 11: dispatched (base fa3e460, opus/high). Carried: R1 slim items, R4 debounce, ResultsBar slot for Filtrar, status region persistence.
Task 11: implementer DONE_WITH_CONCERNS (41d466b; int 1817; lint 78; knip FacetOption). Carry T12: sticky sidebar (prototype) with header height token; wire FiltersEnhancer/ResultsBar filterButton/RESULTS_TITLE_ID (see task-11-report). New icon 'filter' → design.md Ícones must list it (check in review). Review dispatched (opus/high).
Task 11: review Needs fixes (opus) — Important: debounce timer not cancelled when URL changes elsewhere (stale push overrides sort/chip/back). Minors: same-filters navigation on page ≥2; draft flicker during 2nd pending change; drawer stays open on back/forward; focus test can't see pending.
Ruling: fix round includes the 4 minors (same code, race family) — cost if wrong: small extra code.
Task 11: fix round 1 dispatched (fable/high, FIX_BASE 41d466b)
Task 11: fix round 1/5 (5 addressed, 0 open — stale push cancelled, same-filters guard, no flicker, drawer closes on URL change, focus test pending; commits 41d466b..f5084f0, fable)
Task 11: minor (deferred): `pushed` cleared only when URL changes (aborted nav → harmless refresh)
Task 11: minor (deferred): reopening drawer before applied nav lands → arrival closes it
Carry T17: real router.push pending/focus behavior verified in e2e (unit test simulates Promise)
Task 11: complete (commits fa3e460..f5084f0, review clean after 1 fix round)
Ruling R5 (T12): filter column NOT sticky (prototype has top:150px) — a column taller than the viewport (many Orixás, zoom 200%/WCAG reflow) would hide its bottom options; overflow scroll would clip focus rings/touch areas — cost if wrong: a little more scrolling on desktop; documented as deviation in design.md.
Task 12: dispatched (base f5084f0, opus/high). Carried: T11 wiring, R1 slim, R5 no sticky (+design.md), description trim, image sizes 3-col, status region persistence, guarded/BASE_FILES for categoria route.
Task 12: implementer DONE_WITH_CONCERNS (582a82d; int 1873; lint 78; knip FacetOption). Concerns: results title sr-only (focus target invisible); 3 visual deviations only in report; q base restriction prop for T13. Review dispatched (opus/high).
Task 12: review Needs fixes (opus) — Important: focus target sr-only (no visible ring, design.md "foco sempre visível"); 3 deviations not in design.md. Minors: skeleton lacks description line (CLS), Início touch target, catalog read twice per request, raw slug in path.
Ruling: focus target = results <section tabIndex=-1> with focus ring on :focus (option i); fix round includes the 4 minors — cost if wrong: small extra code.
Task 12: fix round 1 dispatched (fable/high, FIX_BASE 582a82d)
Task 12: fix round 1/5 (6 addressed, 0 open — visible focus on results section, deviations in design.md, skeleton phrase line, Início 44px, React.cache per request, encoded path; commits 582a82d..449618a, fable). tsc verified 0 by controller.
Task 12: minor (deferred): focus: ring also shows on mouse click in empty section space (reviewer: keep)
Carry T17: Início touch area vs 2nd breadcrumb line at 320 px; real ring/44px measured by e2e+axe.
Task 12: complete (commits f5084f0..449618a, review clean after 1 fix round)
Task 13: dispatched (base 449618a, opus/high). check:launch baseline 216. Carried: interim q search via equal-score relevance (R2) isolated for 7B; own empty state for /shop?q= without filters; 308 redirect keeps params.
Task 13: implementer DONE_WITH_CONCERNS (4449cc1; int 1920; lint 76 (was 78); knip FacetOption; check:launch 216→204).
Ruling: keep Grid/tile + Grid/Label (still used by product page, Gallery, Carousel, ThreeItemGrid) → they leave in stage 8 (product page) — cost if wrong: two template files live one more stage.
Ruling: interim search = title only (richText description is jsonb; 42883) — 7B indexes title+taxonomies anyway.
Carry T17: verify real HTTP status with loading.tsx streaming — 308 for /shop?category=, 404 for unknown category/out-of-range page (test with a crawler UA too; Next blocks metadata for bots). If soft (200+meta), fix in the 7A batch (e.g. resolve before Suspense / redirect in proxy).
Carry T17: catalog cache (tag + 1h) — e2e fixtures must exist before the server starts (webServer seed) or revalidate the tag.
Review dispatched (opus/high).
Task 13: review Approved (opus) — 0 Critical/Important.
Task 13: minor (deferred): sameHref/NOINDEX/queryFor duplicated between shop and categoria pages → helper in params.ts
Task 13: minor (deferred): interim q has no length cap (many ILIKE ANDs) — cap ~100 chars in parseCatalogParams (7B caps 64)
Task 13: minor (deferred): /shop?category= shows the error state instead of redirecting when the catalog read fails (rare)
Task 13: minor (deferred): getCategorySlug without overrideAccess:false (harmless)
Task 13: complete (commits 449618a..4449cc1, review clean)
Task 14: dispatched (base 4449cc1, opus/high). Lint baseline now 76.
Task 14: implementer DONE (a12c393; int 1931; lint 76; knip clean). Owner lint rule violated: touched src/endpoints/seed/index.ts keeps 9 old warnings → must be cleaned in this task's fix round. Review dispatched (opus/high).
Task 14: review Needs fixes (opus) — Important: seed/index.ts touched with 9 warnings (owner rule). Minors: fragile Cristal DB assertion; JSDoc line width.
Task 14: minor (deferred): submenu find() by slug suffix could mis-match if a name is a suffix of another (future lists)
Task 14: fix round 1 dispatched (fable/high, FIX_BASE a12c393)
Task 14: fix round 1/5 (3 addressed, 0 open — seed/index.ts 9→0 warnings, project 76→67; fragile Cristal assertion removed; JSDoc wrapped; commits a12c393..a20b3b3, fable)
Task 14: complete (commits 4449cc1..a20b3b3, review clean after 1 fix round). Lint baseline now 67.
Task 15: dispatched (base a20b3b3, opus/high). check:launch baseline 204; lint 67.
Task 15: implementer DONE (9511db5; int 1942; lint 67; check:launch 204; knip FacetOption (accepted, batch)). Note: heart near Esgotado badge at 320px → visual pass. Review dispatched (opus/high).
Task 15: review Approved (opus) — 0 Critical/Important; prod gate fails closed (required prop at top, false defaults below).
Task 15: minor (deferred): heart is opacity-0 until hover on mouse devices but its EXEMPLO seal stays visible (orphan seal)
Task 15: minor (deferred): "real card never gets a rating" test passed before code (guard, not break-proven)
Task 15: minor (deferred): heart ~5px from "Esgotado" badge at 320px — check in screenshot
Task 15: complete (commits a20b3b3..9511db5, review clean)
Task 16: dispatched (base 9511db5, opus/high). Seed run on dev DB (Step 5) reserved for owner OK — destructive.
Task 16: implementer DONE (583e240; 22 products: 16 guias+6 velas, Guias=17 → 2 pages; int 1951; lint 67; check:launch 203). Step 5 (run seed on dev) pending owner OK. Note: reused photos' alt text mismatches products (provisional until stage 22). Review dispatched (opus/high).
Task 16: review Approved (opus) — 0 Critical/Important; validations of payload.create inputs checked against collection rules.
Task 16: minor (deferred → stage 22): reused photo alt text ("vela branca") mismatches product; alt contains "exemplo"
Task 16: minor (deferred): price-range test ignores variant prices (covered anyway)
Task 16: code complete (commits 9511db5..583e240); Step 5 (run full seed on dev DB) WAITING owner OK.
Task 16: Step 5 done with owner OK (09/11): full seed on dev DB via temp script (deleted). 1st run failed mid-way (revalidateTag outside Next, after clearing collections) → 2nd run with disableRevalidate patch inside the temp script only: success. Neon check (branch production=dev): 24 published products, 17 in Guias, orixás 12/12 slug, purposes 3, materials 3, 36 header links with ?linha=. .next/dev/cache/fetch-cache cleared.
Note: the full seed only works inside Next (admin button route) — its creates don't pass disableRevalidate; CLI needs the patch. Not changed (button is the supported path).
Task 16: complete (commits 9511db5..583e240, review clean, seed applied)
Task 17: dispatched (base 583e240, opus/high). Carried checks 1–5 (HTTP 308/404 incl. bot UA, debounce history, focus ring, radio, Início overlap); fixtures before server start (cache).
Task 17: implementer DONE_WITH_CONCERNS (142ede0; 19 e2e: 13 pass + 6 fixme, 2 runs stable 67s/68s; break proofs ok; lint 67). E2E found 3 PRODUCT bugs:
  B1 HTTP: /shop?category= → 200 + meta refresh (not 308); unknown /categoria and ?pagina=99 → 200 + noindex (not 404), normal and Googlebot UA; cause: loading.tsx streaming (route without loading → real 404).
  B2 Drawer SheetTitle "Filtrar" contrast 1.42:1 (text-foreground on dark band) — axe.
  B3 320px: "Início" 44px touch area covers start of wrapped 2nd breadcrumb line.
  Also: no-hardcoded-color caught hex in a spec comment → fixed; full test:int not re-run after.
Ruling: fix B1–B3 now (SEO/WCAG/normal use) in one Fable fix round on product code + un-fixme the 6 tests; B1 preferred fix = drop loading.tsx on /categoria and /shop (status codes real; client navigation keeps old UI via transitions) unless Next 16 docs give a supported way to keep a skeleton with real status — cost if wrong: no skeleton on first client nav into a category.
Task 17: product-bug fix round dispatched (fable/high, FIX_BASE 142ede0): B1 status codes, B2 drawer title contrast, B3 breadcrumb touch; un-fixme 6 e2e; 2 consecutive e2e runs.
Task 17: product fix done (e0d7051; e2e 19/19 ×2 (81s/77s); int 1945; lint 67; loading.tsx removed (Next 16.4 docs: only Proxy keeps skeleton+status)). Review of whole task dispatched (opus/high).
Task 17: review Approved (opus) — 0 Critical/Important (e2e + product fixes B1–B3).
Task 17: minor (deferred): CatalogGrid.tsx:14 comment mentions removed skeleton
Task 17: minor (deferred): Skeleton gridClassName prop now unused
Task 17: minor (deferred): spec design doc line 128 still says catalog uses Skeleton (design.md updated)
Task 17: minor (deferred): cardNames uses CSS 'li h3' instead of role
Task 17: minor (deferred): debounce e2e may be timing-sensitive on slow machines (2 clicks within 250 ms)
Task 17: minor (deferred): interrupted e2e leaves 14 fixture products → perf would see them; consider cleaning in perf seed (T18)
Task 17: minor (deferred): int test doesn't guard a parent-level loading.tsx (e2e covers)
Task 17: complete (commits 583e240..e0d7051, review clean)
Task 18: dispatched (base e0d7051, opus/high). Do not run perf (Pronto). Decide home side effect of fixtures in perf.
Task 18: implementer DONE (3549aa8; tsc/lint 67/knip ok; perf NOT run by design). INP = worst of tap "Filtrar" and check Ogum in the drawer (phone). Side effect: home perf now measured with 8 fixture products in "Destaques" (no photo) + 1 more category; retry after cleanup relies on 1h cache. Break-proof pending until perf runs in Pronto.
Owner decision pending (end of 7A): CLAUDE.md says "home speed budgets" for test:perf → now home + category (CLAUDE.md changes need owner OK).
Review dispatched (opus/high).
Task 18: review Approved (opus) — 0 Critical/Important; home side effect accepted (showcase below the fold on Moto G4, SSR, stricter not weaker).
Task 18: minor (deferred): move deleteCatalogFixtures to a globalTeardown in perf (and e2e) config so filtered/aborted runs and retries are safe
Task 18: minor (deferred): home perf may run without the showcase (safely swallowed error / midnight dayKey) — assert showcase region or document
Task 18: minor (deferred): stale comment playwright.perf.config.ts:131-132; home.perf.spec header doesn't mention the showcase/category
Task 18: complete (commits e0d7051..3549aa8, review clean)
== 7A tasks 1–18 complete. Next: finishing pass (baseline-ui + fixing-accessibility) + one minor batch, then stop for Codex. ==
7A finishing: audit done (1 high, 3 med, 4 low → finishing-audit-7a.md). Batch fix dispatched (fable/high, BASE 3549aa8): minor-batch-7a.md 'Corrigir' (20) + all audit findings with rulings; small themed commits; gates incl. knip clean and catalog e2e ×2.
7A batch: DONE (00095ec..35de788, 5 commits; tsc ok, lint 67, knip CLEAN, int 1966, contrast 54/54, catalog e2e 20/20 ×2). Re-review dispatched (opus/high).
7A batch: scoped review — 26/28 addressed; open: A1 PARTIAL (Important: focus-lost rule fires after the column's own nav in Safari/Firefox mac → page jumps), item 5a PARTIAL (populate now heavier). Minor: blur on window switch drops tabIndex.
7A batch: fix round 2 dispatched (fable/high, FIX_BASE 35de788)
7A batch round 2: DONE (61dd98d; int 1969; e2e 21/21 ×2; knip clean; lint 67). Re-review dispatched (opus/high).
7A batch round 2: re-review all addressed (opus). Minor (deferred): no test locks the minimal populate shape; hasFocus() window-switch rule only mocked; header comment FiltersEnhancer.client.tsx:32.
== 7A COMPLETE at 61dd98d (base main 1c32128). STOP for Codex review (owner flow). Owner decisions pending: (1) "Até R$ 50" label boundary; (2) CLAUDE.md test:perf line ("home speed budgets" → home + category). Pronto/full gates NOT run yet (after Codex). ==
Owner decisions (09/11): (1) price ranges include the upper limit (minCents < cents ≤ maxCents; labels unchanged) — dispatched (opus/high, base a64d515); (2) CLAUDE.md test:perf line updated (a64d515, controller, owner OK).
Price boundary: review Approved (opus; reviewer ran catalog-query 30/30). Commit 271f675. Plan text updated (9389664).
Minor (deferred): catalog-query test name cites 2 limits; local const named inRange shadows prod name.
== 7A READY FOR CODEX at 9389664 (base main 1c32128). ==
Codex review 1 (7A, 09/11): 3 findings — C1 GRAVE FeatureCards from-price ignores variants beyond the join's 10 (my T4 park was wrong: 12-color guias are plausible); C2 COMUM sort chosen during a pending filter wait is undone when the response is slow (T11 fix cancelled only on props arrival); C3 RARO ?pagina=99 on empty results → 200 empty state (my T8 fix round). All verified against code; fixing all 3 (C3 is one line).
Codex fix round dispatched (fable/high, base 9389664).
Codex fix round: DONE (539540d, f329cb9, 504d2dd; int 1979; e2e 21/21 ×2; knip clean; lint 67). Concerns: FeatureCards now depends on getCatalog (block hides on failure); mobile race 'Ver N' slow + sort change after (two pushes in flight) not covered. Review dispatched (opus/high).
Codex fix round: review — C1, C2 (desktop), C3 ADDRESSED; open Important (COMUM): mobile drawer apply in flight + sort change drops the applied filters, and drawer focusAfterNav steals focus from the select (pre-existing, same class as C2).
Codex fix round 2 dispatched (fable/high, FIX_BASE 504d2dd). Out of scope (rarer, pre-existing): chip Link in flight + sort change — optional in round 2.
Codex fix round 2: DONE (ea694eb; int 1982; e2e 21/21 ×2; knip clean; lint 67). Chip-in-flight + sort not covered (pre-existing, rare; needs client wrapper) → park. Re-review dispatched (opus/high).
Codex fix round 2: re-review ADDRESSED (opus; enhancer 34/34). Parked (rare): tablet rotation between drawer apply and column change; two sort changes with drawer in flight (code OK, no test); back/forward during drawer nav; chip Link in flight + sort.
== 7A + Codex fixes at ea694eb. Ready for Codex re-check. ==
Codex review 2 (re-check): C1/C2/C3 resolved; NEW same class: sort → open drawer → apply while response pending drops the order. Controller assessment: closer to RARO (needs seconds of pending), but 3rd variant of one bug class = patching loop → owner approved STRUCTURAL fix: one requested query in CatalogNavigation used by column/drawer/sort, cleared on landing; matrix test of all action orders.
Structural fix dispatched (fable/high, base ea694eb).
Structural fix: DONE (d658a28; int 1986; e2e 21/21 ×2; knip/tsc clean; lint 67). Co-author line says Fable 5.1 (accurate) — left as is. Review dispatched (opus/high).
Structural fix: review APPROVED (opus; traced all orders incl. 3 actions; Next discard + React transition entanglement; enhancer 38/38; tsc 0). Minors fixed now in round 4 (fable): SortSelect shows pending order; drawer survives its own base landing; comment; 3-action test row. Parked: Filtrar count stale during pending (visual); pushed/own duplication.
Round 4: DONE (2a80a22; int 1990; e2e 21/21 ×2; knip/tsc clean; lint 67). Scoped re-review dispatched (opus/high) in parallel with owner's Codex check (both read-only).
Round 4: re-review ALL ADDRESSED (opus; enhancer 42/42). Minor (uncertain, parked): reopening the drawer over its own in-flight apply, then Esc, may focus results instead of the "Filtrar" button.
== 7A at 2a80a22 — waiting for Codex check 3 (owner sent prompt). ==
Codex check 3 (09/11): previous finding resolved; no GRAVE/COMUM ('não'). 7A CLOSED for Codex at 2a80a22. Next: 7B (T19 needs owner OK to install @payloadcms/plugin-search@3.92.1). Pronto/perf/review-pr/code-review/merge once at end of 7B.
Session saved (09/11): handoff memory stage7-handoff.md written; resume 7B at Task 19 after owner OK for plugin-search.
== 7B start (09/11 new session). Owner OK: install @payloadcms/plugin-search@3.92.1 + enable unaccent/pg_trgm (dev+test). ==
Task 19: dispatched (base 2a80a22, opus/high).
Task 19: implementer DONE_WITH_CONCERNS (1f845a6; search-index 10/10; tsc/knip ok; lint 67). Concerns: existing products not indexed until re-saved (needs initial load before T21/T22); deleting a taxonomy leaves old name in index; only product SKU (not variants). Rulings by implementer: reindex on rename ignores disableRevalidate (index = data); plugin Reindex button and 'Doc URL' field removed. Review dispatched (opus/high).
Task 19: review Approved (opus), spec ✅. Important (cross-task, load-bearing for T21/T22): I1 deleting a taxonomy leaves old name in index (Review Focus 3 says 'renomeia ou apaga'); I2 existing products not in index (no reindex button). Ruling: fix both in Task 19 now — I2 via idempotent script scripts/backfill-search-index.ts (re-save published products, disableRevalidate), run on dev (non-destructive) — cost if wrong: one extra version row per product on dev.
Task 19: minor (deferred): beforeSync outside plugin try → findByID failure fails product save (incl. webhook stock decrement); every stock change rebuilds searchText
Task 19: minor (deferred): reindex on rename is N+1 (fine for small catalog)
Task 19: minor (deferred): extensions test can't fail once extensions exist (RED proved it once)
Fix round 1 dispatched (fable/high, FIX_BASE 1f845a6) incl. minor: trashed product cleanup in test.
Fix round 1: DONE (d46a13e, 9450b65; search-index 12/12; lint 67; knip clean). Dev backfill created 24, rerun 0. Orixas.ts now inherits all catalogList hooks (regression found). Re-review dispatched (opus/high).
Task 19: fix round 1/5 (3 addressed, 0 open; commits 1f845a6..9450b65)
Task 19: minor (deferred, MUST fix before Pronto — flaky rule): search-index.int.spec.ts:551-552 backfill idempotence asserts {0,0} over the whole test DB → can flake if another file creates/renames a published product in parallel; assert per-product rows instead
Task 19: minor (deferred): delete/rename reindex N+1 inside the delete transaction; variant SKUs not indexed
Task 19: complete (commits 2a80a22..9450b65, review clean)
Task 20: dispatched (base 9450b65, opus/high). Carry: Task 3 minor (stored synonyms not re-validated on read; 1-term/empty groups) + q cut at 64 chars.
Task 20: implementer DONE (e3da9f3; search-terms 16/16; 12 break-proofs; lint 67; knip clean). Concern: synonyms only per single word — 'fio de contas' typed doesn't find 'guia'. Review dispatched (opus/high).
Task 20: review Changes requested (opus). Important: multi-word/hyphen synonym group terms ('fio de contas', 'pomba-gira') never match typed input (normalizeTerm keeps punctuation; query splits) → spec 'grupo intercambiável' ❌.
Ruling: fix in T20 — match each group term's word sequence (split like the query: SEPARATOR+STOPWORDS) inside the query terms, replace the matched run by ONE slot with all group alternatives; alternatives emitted as normalized phrase with punctuation runs → single space, stopwords kept ('fio de contas', 'pomba gira'); T21 must normalize searchText the same way (punctuation → space) before matching — cost if wrong: phrase synonyms miss on T21 until aligned.
Task 20: minor (deferred): NFD not NFKD (fullwidth/ligatures); 64-char cut by UTF-16 unit may split an emoji (harmless)
Carry to T21: empty terms → no results (not match-all); escape %,_,\ in LIKE; '7' exact (pg_trgm useless for 1 char); searchText normalization identical to query.
Fix round 1 dispatched (fable/high, FIX_BASE e3da9f3).
Task 20 fix round 1: DONE (923badc; search-terms 26/26; lint 67; knip 0). normalizePhrase exported for T21. Term in two groups → first group only (admin validation forbids anyway). Re-review dispatched (opus/high).
Task 20: fix round 1/5 (1 addressed, 0 open; commits e3da9f3..923badc)
Task 20: minor (deferred, fix in end batch): group term made only of stopwords/single letter (e.g. 'de') still enters the slot → substring match on everything; filter phrases with wordsOf(t).length>0 + test (terms.ts:59)
Task 20: minor (deferred): validateSynonymGroups dedupes with normalizeTerm (keeps hyphen) → 'Pomba-gira' and 'Pomba Gira' can sit in two groups; first wins silently; align validation with wordsOf/normalizePhrase
Task 20: complete (commits 9450b65..923badc, review clean)
Task 21: dispatched (base 923badc, opus/high). Carry: T20 notes (empty terms → no results; escape LIKE; '7' exact; searchText normalized with normalizePhrase rule).
Ruling (T21): store searchText already normalized (normalizePhrase rule: lowercase, unaccent, punctuation → single space) in buildSearchText; GIN gin_trgm_ops index on the plain search_text column declared in the Drizzle schema (afterSchemaInit) so dev push never drops it; terms arrive normalized from JS → no f_unaccent wrapper needed — spec says 'Índice GIN de trigramas na coluna normalizada'; plan's f_unaccent was a means — cost if wrong: admin sees lowercase text in the read-only index; rerun backfill on dev (non-destructive).
Ruling (T21): numeric terms match only as whole number (word boundary), never by similarity — spec 'números precisam aparecer como estão' — cost if wrong: '7' misses '7dias' glued text.
Task 21: implementer DONE (3616c49; 4 search files 56 pass; 11 break-proofs; lint 67; knip clean). Dev backfill updated 24, rerun 0; push only created index. Concerns: OR word_similarity → seq scan (GIN unused); unaccent extension unused now; 200 cap untested; 2-letter terms substring-match; admin shows normalized text. Review dispatched (opus/high).
Task 21: review Changes requested (opus) — code OK; Important: no test proves the ILIKE branch ('vel' → vela score 1; 'iema'). Minor: 0.4 threshold loose on short words (pena≈pera); synonym alt starting with digit ('7 dias') goes text path; no 500-char test.
Task 21: minor (deferred): seq scan — GIN unused (filter on computed columns); move to WHERE with <% / ILIKE ANY if catalog grows; unaccent extension unused
Task 21: minor (deferred): 0.4 word_similarity loose for short words; '7 dias' synonym alternative matches '17 dias'
Fix round 1 dispatched (fable/high, FIX_BASE 3616c49): ILIKE tests + 500-char test.
Task 21 fix round 1: DONE (5c25b6b; search-query 14/14; break-proof % removal fails only new test). Re-review dispatched (opus/high).
Task 21: fix round 1/5 (2 addressed, 0 open; commits 3616c49..5c25b6b)
Task 21: complete (commits 923badc..5c25b6b, review clean)
Task 22: dispatched (base 5c25b6b, opus/high). Carry: q cut 64 (params.ts MAX_QUERY_LENGTH 100), title 'Busca: q', replace interim src/lib/catalog/search.ts.
Task 22: implementer DONE (4bbac72; 174 focused pass; 23 break-proofs; lint 67; knip clean; catalog e2e 21/21). Choices: 'Você quis dizer' link drops filters keeps ordem; stopword-only q → all products 'Todos os produtos'; interim search deleted. Concerns: suggestTerm scans all index words; suggestion not pre-checked to have results; no e2e for ?q= (T25). Review dispatched (opus/high).
Task 22: review Approved (opus). Spec ❌ outside diff: relevance order is sold-out last → score → createdAt → id (R2), spec 7B says 'mais parecido primeiro; depois disponíveis antes de esgotados; desempate por id'.
Ruling (supersedes R2 for relevance only): with relevance, order = score desc → in stock before sold-out → id asc; other sorts unchanged — spec 7B text is explicit and binding; R2 was about ties before 7B existed — cost if wrong: a sold-out exact match shows above an in-stock typo match (one compare + 7A test change).
Task 22: minor (deferred → owner at end): 'Você quis dizer' shows normalized word without accents ('micanga', 'iemanja')
Task 22: minor (deferred): suggestTerm full scan of index words on each zero-result search (bots too)
Fix round 1 dispatched (fable/high, FIX_BASE 4bbac72): relevance order + tighten quotes suggestion test.
Task 22 fix round 1: DONE (942ebbc; 124 focused pass; e2e catalog 21/21; lint 67; knip clean). Concern: one search-query run failed in beforeAll (drizzle-kit introspection pages_hero_links) when run in parallel with another spec → MUST investigate before Pronto (flaky rule). Re-review dispatched (opus/high).
Task 22: fix round 1/5 (2 addressed, 0 open; commits 4bbac72..942ebbc)
Task 22: complete (commits 5c25b6b..942ebbc, review clean)
Task 23: dispatched (base 942ebbc, opus/high).
Task 23: implementer DONE (1f3e59e; route GET /busca/sugestoes (Payload owns /api/search/:id); shared searchRelevance in src/lib/search/relevance.ts; 107 focused pass; e2e catalog 21/21; lint 67; knip ok). Concerns: q='7' → empty suggestions but /shop?q=7 searches; products have no example flag; busca/ not in guarded/BASE_FILES (no UI). Review dispatched (opus/high).
Task 23: review Approved (opus), 0 Critical/Important.
Task 23: minor (deferred, end batch): test imports Next internal auto-implement-methods path → replace with Object.keys(route)==['GET']
Task 23: minor (deferred): no endpoint-level test for %,_,\,emoji (covered at query level); 'no DB' test spies only searchProductIds
Task 23: minor (deferred): console.error(error) of driver errors — check no connection string leaks (stage 17)
Task 23: complete (commits 942ebbc..1f3e59e, review clean)
Task 24: dispatched (base 1f3e59e, opus/high). Route: GET /busca/sugestoes, type SearchSuggestions in src/lib/search/suggestions.ts; q='7' → empty in palette (2 useful letters rule).
Task 24: implementer DONE_WITH_CONCERNS (1d9abae; header 47/47; home e2e 21/21; lint 67; knip clean; 17 break-proofs). searchbox→combobox (tests + home.e2e:355); design.md header item 4 updated; arrows wrap; Esc closes palette. Concerns: no axe/screenshot with open list (→ T25 e2e + finishing pass); prototype 'Nada encontrado' omitted (endpoint total 0 ambiguous: no results vs too short); stale N for ~200ms+network. Review dispatched (opus/high).
Task 24: review Changes requested (opus). Important: stale answer reappears when term drops below 2 letters and grows again (og → o → ox shows og list + status). Minors: whitespace-only field hides panel suggestions; no aborted check after json(); 'network error' test uses 500 not rejected fetch.
Ruling: follow prototype 'Nada encontrado' — show it when the response for the CURRENT term (≥2 chars) arrives with total 0 — prototype fidelity is a global constraint and the owner's rule is copy the prototype; 'Nada encontrado para de' is still true — cost if wrong: one line of text to remove.
Task 24: pending for Pronto (not optional): e2e with real product, list open, axe, 320px with long name + 'a partir de' (move price below name on mobile if cramped), screenshots 1440/320 → T25 + finishing pass.
Fix round 1 dispatched (fable/high, FIX_BASE 1d9abae): Important + 3 minors + Nada encontrado.
Task 24 fix round 1: DONE (b6dd1fd; header 51/51; home e2e 21/21; lint 67; knip clean). Quotes single (like CatalogPage) vs prototype double. Re-review dispatched (opus/high).
Task 24: fix round 1/5 (5 addressed, 0 open; commits 1d9abae..b6dd1fd)
Task 24: minor (deferred): design.md says 'mesma frase da página de resultados' but CatalogPage title lacks period/tip — near-identical
Task 24: complete (commits 1f3e59e..b6dd1fd, review clean)
Task 25: dispatched (base b6dd1fd, opus/high). Must include: palette list open + 'Nada encontrado' axe; 320px long name + price; /shop?q= results/empty/suggestion.
Task 25: implementer DONE_WITH_CONCERNS (73cbdc7; search e2e 10/10 ×2; 7 break-proofs; lint 67; knip ok). Concerns: design-system.e2e 2 failures pre-existing (skeleton card, price alignment) — verified with stash → MUST fix before Pronto; ArrowUp with no active → penultimate (off-by-one, copied from prototype) → fix in finishing; 320px name column 88px → 7 lines (price 'a partir de' 123px) → finishing (price below name on mobile); 'ogun' matches by trigram not synonym; dev route cache /busca/sugestoes not refreshed by /shop no-cache after fixtures delete (dev/test only); native search 'x' shown beside close button. Review dispatched (opus/high).
Task 25: review Approved (opus), 0 Critical/Important.
Task 25: minor (deferred, end batch — flaky rule): search.e2e:93-98 '/' may be pressed before hydration (retries:1 would hide) → wrap press+toBeFocused in toPass
Task 25: minor (deferred): settled waits all animations (infinite would hang) → filter iterations!==Infinity; catalogFixtures:92 seed finds by slug without updating title
Finishing 7B list: ArrowUp no-active → last (bug, prototype math); 320px price below name on mobile; hide native search × (if prototype doesn't show it); design-system.e2e 2 pre-existing failures (separate task before Pronto).
Task 25: complete (commits b6dd1fd..73cbdc7, review clean)
Task 26: dispatched (base 73cbdc7, opus/high).
Task 26: implementer DONE_WITH_CONCERNS (895a247 seed synonyms, a34723d docs; test:int 2103/2104; check:launch 203; lint 67; knip ok). Failure: home-top-blocks.int.spec.tsx:598 expects 2 afterChange hooks on Orixás, now 3 since d46a13e (T19 fix) → stale test, fix in end batch. 'Oxossi' dropped (dup of Oxóssi after normalize). stack.md 'Drizzle direto' in 'Não usar' — search uses adapter drizzle sql → noted as exception; owner to confirm. Review dispatched (opus/high).
Task 26: review Approved (opus), 0 Critical/Important. Minors: design.md:35 preco list omits 100-200; catalog-seed test slice(0,-1) assumes product group last; price test compares to own source.
Task 26: complete (commits 73cbdc7..a34723d, review clean)
Owner asked (09/11): (1) synonym list review; (2) approve 'Drizzle direto' exception (adapter's payload.db.drizzle sql, no new package); (3) put synonyms in dev via panel (no seed wipe)? — pending answers, needed before merge.
Ruling: short synonym alternatives (≤3 chars: 'ode', 'oya') match as whole word only, not substring/similarity — 'oxossi' must not bring 'pode'/'bode'/'modelo' — cost if wrong: 'odé' typo variants miss (rare). Into end batch.
== 7B tasks 19–26 complete. Next: finishing audit (baseline-ui + fixing-accessibility) on SearchPalette + /shop?q= → one batch fix (audit + must-fix minors) → separate: design-system.e2e 2 pre-existing failures (systematic-debugging) → stop for Codex. ==
Finishing audit 7B dispatched (opus/high).
Finishing audit 7B: 0 alta, 4 média, 4 baixa (finishing-audit-7b.md). M4 '/' single-key shortcut fails WCAG 2.1.4 (A) — pre-existing (stage 6), design.md requires it → owner decision; NOT in batch.
Ruling: batch = audit M1–M3 + all baixas + minor-batch-7b.md 1–12, small themed commits — cost if wrong: small extra changes reviewed together.
7B batch dispatched (fable/high, BASE a34723d).
7B batch: DONE (a34723d..236993b, 5 commits; tsc 0; lint 67; knip clean; int 2109/2109; e2e search 10/10 ×2, catalog 21/21, home 21/21). Concern: item 7 applied to ALL ≤3-char terms → 'vel' no longer finds 'vela' (spec example!) — my ruling meant synonym alternatives only.
Ruling: whole-word for ≤3 chars applies only to alternatives ADDED by synonym expansion; the term the customer typed keeps substring/similarity (spec 'vel' acha 'vela') — cost if wrong: typed 'ode' still matches 'pode' (customer's own choice).
Batch fix round 1 sent to the same Fable implementer (resume).
7B batch fix round 1: DONE (55c4235; SearchSlot {typed, synonyms}; focused 137/137; search e2e 10/10; lint 67; knip clean). Re-review of whole batch dispatched (opus/high).
7B batch re-review: 19/19 addressed (M4 out by design), 0 Critical/Important. Minors: roadmap.md:33 still lists closed pendencies (ArrowUp, price below name, flaky tests); search.e2e:695-699 toque retry may click covered trigger. → round 2 (same Fable).
Out-of-scope (deferred): admin validation accepts stopword-only term ('de') silently dropped by search; 'Fio de Contas' vs 'Fio Contas' accepted as different; '-' gets 'não podem ficar vazios' message.
7B batch round 2: DONE (7009779; search e2e 10/10; lint 67). Scoped re-review dispatched (opus/high) in parallel with design-system.e2e debug (fable/high, BASE 7009779).
7B batch round 2: re-review ADDRESSED both, no breakage. 7B batch COMPLETE (a34723d..7009779).
design-system.e2e debug: DONE (e4c409e). First bad: 7c0647f (line-clamp removed → demo name 3 lines) and 9511db5 (ExampleProductCard grid caught by selector). Fix: shorter demo name; price test measures first card grid only. 31/31 ×2. Concerns: real 3+ line names grow row beyond skeleton (small CLS, intentional WCAG 1.4.12); ExampleProductCard price block 28 vs 44px → 16px misaligned in dev. Review dispatched (opus/high).
design-system fix review: Changes requested (opus) — Important: price-alignment test now vacuous (all names 2 lines; passes without mt-auto) → lengthen one h3 in-test, assert it's taller, prove by removing mt-auto. Minors: design.md item 13 add caveat (names >2 lines grow row ~20px); data-testid on ProductCardsDemo ul. Fix round 1 → same Fable (resume).
design-system fix round 1: DONE (b28dc52; test lengthens a name + precondition; break without mt-auto fails; 31/31 ×2). Scoped re-review dispatched.
design-system fix: re-review ADDRESSED all 3, clean.
== 7B READY FOR CODEX at b28dc52 (base main 1c32128). Pending owner: (1) synonym list; (2) Drizzle exception; (3) synonyms into dev via panel?; (4) '/' shortcut WCAG 2.1.4 (Ctrl/⌘+K recommended). After Codex clean: Pronto once, screenshots, independent reviewer, /code-review, merge. ==
Codex 7B (09/11): no GRAVE/COMUM/RARO ('não'); 233 int tests passed on their side. 7B CLOSED for Codex at b28dc52.
Owner decisions (09/11): (1) synonym list approved as is; (2) Drizzle exception approved; (3) yes — put synonyms into dev catalog global via Payload (no seed); (4) a — replace '/' shortcut with Ctrl/⌘+K (WCAG 2.1.4).
Shortcut change dispatched (fable/high, BASE b28dc52) + docs (stack.md approval, roadmap pendencies).
Shortcut: DONE (3ae16ea, 1a8d464; header 57/57; e2e search 10/10, home 21/21; lint 67; knip clean). Mac hint Ctrl K → ⌘ K after hydration. Review dispatched (opus/high).
Shortcut review: Changes requested (opus). Important: event.key.toLowerCase() before modifier check → TypeError on keydown without key (Chrome autofill) on every page. Minor: design.md:147 wording (only the input rule is from the prototype). Fix round 1 → same Fable.
Shortcut fix round 1: DONE (04d74a8; header 58/58; test dispatches KeyboardEvent with key undefined). Re-review dispatched.
Shortcut: re-review ADDRESSED, clean. Shortcut change COMPLETE (b28dc52..04d74a8).
Dev DB: catalog global set via Payload script (no seed): synonyms 0→9 groups; priceLimits were EMPTY → set to defaults 50/100/200. Nothing deleted.
== Pronto (full gates) starting at 04d74a8 ==
Pronto run 1 (04d74a8): lint 67/0 err, tsc, knip, contrast 54/54, int 2116/2116, perf 7/7, build OK. FAILED: net 2 (product-data.net.spec seed expects 2 products/2 materials, seed now 24), e2e 5 (design-system-visual 1440+320 snapshot height 10365→10928; frontend.e2e 'sort via shop page' parses Pix price too; shop-images ×2 product not on /shop — likely dev catalog cache). Debug dispatched (fable/high, systematic-debugging).
Pronto failures fixed (fable): 9b44fa1 (net seed model), b64c5e9 (design-system visual: fixture-order dependence + regenerated refs; copies in ~/Downloads), a6f4dac (frontend sort: skip Pix line), 1225328 (shop-images: shared tests/helpers/devCache.ts + selector). Full e2e 132/132 no retry; net 16/16; lint 59 warnings (was 67); knip clean.
Pronto gates GREEN at 1225328 (int unaffected: only tests changed since run 1). Final independent review dispatched (fable/high, read-only) + screenshots 1440/320 (opus) in parallel.
Screenshots: 13 in ~/Downloads/etapa7-*.png; no visual problems at 320. Found: e2e and pnpm dev share .next/dev/cache/fetch-cache → after e2e, pnpm dev may show TEST DB data up to 1h (agent moved cache aside to scratch backup). → owner note; fix candidate: separate distDir for e2e webServer.
Final independent review (fable): 'pronto para merge'; 0 Critical; Important #1 (stock cache 1h after webhook) already in roadmap 9/14; Minors 2–8; no ledger item must be fixed before merge.
Ruling: fix cheap minors now in one batch — #4 beforeSync try/catch, #5 GIN comment, #6 align palette isWorthSearching with /shop isSearch, #7 drop q on category redirect, #8 explicit overrideAccess/draft; + roadmap notes (#3 suggestTerm scan → stage 17; e2e/dev share .next fetch cache → test infra note). #2 (suggestion without accents) → owner decision — cost if wrong: small extra diff before /code-review.
Final minors batch dispatched (fable/high, BASE 1225328).
Final minors batch: DONE (1efeab4..db079e4, 6 commits; int 2121/2121; e2e search+catalog 31; lint 59; knip clean). Scoped re-review dispatched.
Final minors re-review: ADDRESSED all, approved. Minor (deferred): #4 guard covers JS errors only — a Postgres error inside the update tx still aborts the save; log msg on create says 'texto anterior fica'. /code-review high dispatched on branch vs main.
/code-review high (branch vs main): 10 findings. Triage (owner rule): FIX now — #1 palette 'de' shows Nada encontrado (also flickers while typing 'defumador') → use isSearch; #2 /shop?category=<10 digits> int4 overflow → error screen instead of 308 (Review Focus 1); #3 getCategorySlug unstable_cache entry per arbitrary id (bot cache growth) → resolve from loaded list; #5 'Você quis dizer' only when index empty → condition on catalog pool empty; #8 /categoria keeps q → noindex + q in every link → drop q; #9 counts '1234 produtos' not pt-BR formatted; #10 drop unused unaccent extension (prod permission risk; owner approved both, this only removes). NOTE in roadmap — #4 index live vs catalog SWR stale right after publish (one stale request, self-heals) → with stage 9/14 catalog revalidation; #6 reindex N+1 in admin tx → when catalog grows; #7 variantsOf/variantInStock/idOf duplicated in load.ts and showcase.ts → extract in stage 8 (product page).
code-review fix batch dispatched (fable/high, BASE db079e4).
code-review fixes: DONE (383fa2b..2e5dcba, 8 commits; int 2136/2136; e2e search+catalog+home 52; lint 59; knip ok). unaccent still exists in dev/test DBs (config only). Scoped re-review + final full gates (Pronto run 2) dispatched in parallel.
code-review fixes re-review: all 7 ADDRESSED, 3 notes in roadmap, no breakage.
== Pronto run 2 GREEN at 2e5dcba: lint 0 err/59 warn, tsc, knip, contrast 54/54, int 2136/2136, net 16/16, e2e 132/132 (no flaky), perf 7/7, build OK. Ready for owner OK to merge. ==
== STAGE 7 CLOSED (10/11): roadmap ✅ (14d78ae), main fast-forwarded 1c32128..14d78ae, code tree identical to Pronto-tested 2e5dcba (tsc+lint re-checked), pushed to origin/main with owner OK, branch etapa-7-catalogo deleted. Ledger kept (like stages 5–6). ==
