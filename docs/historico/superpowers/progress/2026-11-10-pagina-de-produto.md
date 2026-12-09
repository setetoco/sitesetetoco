# SDD ledger — plan: docs/superpowers/plans/2026-11-10-pagina-de-produto.md

> Histórico, só leitura: diário de trabalho da etapa, em inglês curto. Copiado de `.superpowers/` (pasta local, fora do git) em 09/12/2026, sem mudar o texto. Os caminhos citados são os da época; os relatórios, briefs e diffs citados não foram guardados.


Spec: docs/superpowers/specs/2026-11-10-pagina-de-produto-design.md. Branch etapa-8-produto (base main 14d78ae). Owner flow: stop after each round (8A: T1–6; 8B: T7–16; 8C: T17–18) for Codex review. Models (owner): implement/review = opus high; fix rounds and final review = fable. Never sonnet/haiku.

## Pre-flight scan

| Pair / task | Produces ↔ consumes | Finding |
|---|---|---|
| T1 ↔ T7 | T1 moves route to `produto/`; T7 rewrites it | ok |
| T1 self | guard "no `/products/` in src" vs moved page `RelatedProducts` link (`page.tsx:170`) | T1 must fix that link too (it is in src) |
| T1 ↔ T9 | `frontend.e2e.spec.ts:308` expects English "Add to Cart" | T9 updates that expectation when AddToCart changes |
| T2 ↔ T5 | T5 "consumes findPublishedVariants" but needs one product's variants with sku/options | conflict → Ruling 1 |
| T3 ↔ T13 | both edit seed/fixtures (T3 removes fields, T13 adds values) | sequential, ok |
| T3 ↔ T4 | T4 edits `PLUGIN_TEXT`; T3 only runs admin-pt-br | ok |
| T5 ↔ T6 | `PageVariant`, `VariantGroup.slug = slugifyPt(value)` | consistent |
| T6 ↔ T8/T9 | `isBuyable`, `variantValue`, `VARIANT_PARAM` | consistent |
| T7 ↔ T9 | `ProductView({ data, initialVariantId })` | consistent |
| T7 ↔ T9 ↔ T12 | T9 changes `AddToCart` props; old `ProductDescription` (deleted only in T12) still imports it → tsc breaks between T9 and T12 | conflict → Ruling 2 |
| T8 self | "setas pulam esgotadas" vs spec "esgotada continua visível e focável" | conflict → Ruling 3 |
| T9 ↔ T10/T11 | gallery/specs slots wired later | ok |
| T13 ↔ T14/T15 | fixture product 13 (Pequena/Grande esgotada), 14, 01, 15 | consistent |
| T17 | independent | ok |
| T18 | docs only | ok |

Ruling 1: T5 reads the product's published variants with its own query (`where product = id`, `_status = published`, `draft: false`, `overrideAccess: false`, with `sku` and `options`), reusing only `idOf`/`fromPriceCents` from T2/productPrice — the plan's "Consumes findPublishedVariants" is wrong for one product — cost if wrong: one extra helper later.
Ruling 2: T7 deletes the old `src/components/product/{Gallery,ProductDescription,StockIndicator,VariantSelector}.tsx` as soon as the new page stops importing them; T12 keeps the rest (next.config comments, knip, check:launch) — avoids a broken tsc between T9 and T12 — cost if wrong: T12 smaller.
Ruling 3: arrows land on sold-out options too (focusable, announced "esgotada", `aria-disabled`) but never check them; arrows on buyable options move and check (radio pattern). Spec ("visível e focável") wins over the plan's "pulam esgotadas" — cost if wrong: one keyboard tweak.

## Progress
Task 1: dispatched (opus/high, BASE a7575da, implementer a768f7315ce94e020)
Task 1: implementer DONE_WITH_CONCERNS (9d2dc5a; int 9/9 + 157/157; e2e search 11/11; lint 52). Concerns = observations (frontend/catalog/shop-images e2e edited not run → full e2e at close). Review dispatched (pr-review-toolkit:code-reviewer opus/high).
Task 1: review Approved (0 Critical/Important).
Task 1: minor (deferred): guard misses double-quoted "/products/ (tests/int/product-href.int.spec.ts:87)
Task 1: minor (deferred): generateURL test uses `as never` and lacks the no-slug case
Task 1: minor (deferred): store-components.int.spec.tsx still passes href="/products/..." as a prop value
Task 1: complete (commits a7575da..9d2dc5a, review clean)
Task 2: dispatched (opus/high, BASE 9d2dc5a, implementer a900f2560046520a2)
Task 2: implementer DONE_WITH_CONCERNS (abca085; int 355/355; lint 52; knip clean).
Ruling 4: keep the private `idOf` in `src/fields/variantOptions.ts` (accepts numeric strings from admin form payloads); the shared `idOf` stays number-only as the brief says — replacing it would let a variant with two options of one type pass validation (security of admin data) — cost if wrong: one duplicated 3-line helper with a comment explaining why. `amount.ts` idOf (payments) untouched, out of scope.
Task 2: review Approved (0 Critical/Important).
Task 2: minor (deferred): load.ts/showcase.ts rename destructured names to variantsOf/variantInStock (style)
Task 2: complete (commits 9d2dc5a..abca085, review clean)
Task 3: dispatched (opus/high, BASE abca085, implementer aa9338783a2f38d75; DB-safety stop rule in dispatch)
Task 3: implementer DONE (7194160; brief tests 40/40, int 317/317, e2e shop-images 2/2; lint 52). Owner note: next pnpm dev will prompt data-loss confirmation (example relatedProducts link in dev DB). Lists = bullet + numbered.
Task 3: review Approved (0 Critical/Important).
Task 3: minor (deferred): Products/index.ts origin field line 125 cols (prettier printWidth 100)
Task 3: minor (deferred): usageCare allows bullet + ordered lists (owner may want bullets only)
Task 3: note → Task 5: '' and whitespace-only origin/safetyNotice must become null (already in Task 5 brief: "Strings vazias viram null"; carry "whitespace too")
Task 3: complete (commits abca085..7194160, review clean)
Task 4: dispatched (opus/high, BASE 7194160, implementer a09a208982e0affa5)
Task 4: implementer DONE (53c102b; variant-options 3 new + admin guard; 132 tests in 8 files; lint 52). Concerns: concurrent duplicate (no DB index, by spec), trashed option ignored, symbol-only value → empty slug accepted.
Task 4: review Approved (0 Critical/Important).
Task 4: minor (deferred): duplicate test only varies case — use 'Verde-Músgo' (hyphen/accent) to prove slug, not lowercase
Task 4: minor (deferred): symbol-only value ("!!!") → empty slug accepted; candidate rule 'Use ao menos uma letra ou número.' (final review to triage)
Task 4: minor (deferred): concurrent duplicate without DB index (spec: no new column) — accepted
Task 4: minor (deferred): trashed options not counted; restore path untested
Task 4: complete (commits 7194160..53c102b, review clean)
Task 5: dispatched (opus/high, BASE 53c102b, implementer a9f13b479b7bbbac4; Ruling 1 + whitespace→null carried)
Task 5: implementer DONE_WITH_CONCERNS (57429f4; product-load 11/11; lint 52). Carry → T6: variant whose option is trashed (optionId not in groups) = not selectable. Carry → T7: draft with cents 0 hides price; isDraft = read in draft mode (noindex on preview of published too — fine). Media select needs filename+mimeType for url.
Task 5: review Approved (0 Critical/Important).
Task 5: minor (deferred): option panel-order test does not prove order (options created in expected order)
Task 5: minor (deferred): media → StoreImageData mapping now in 3 places (catalog/load, showcase, product/load) — candidate storeImageOf helper
Task 5: minor (deferred): unstable_cache args (key/tag/revalidate) unverified by tests (mock is pass-through)
Task 5: minor (deferred): first-category test does not separate "first of product" from "first created"
Task 5: complete (commits 53c102b..57429f4, review clean)
Task 6: dispatched (opus/high, BASE 57429f4, implementer a6dd5da5a83f7fca9; trashed-option rule carried)
Task 6: implementer DONE (46b33a9; selection 21/21; lint 52). Extra rule: variant must have exactly one option per group to be selectable. Carry → T7: defaultVariant null with price → page shows Esgotado.
Task 6: review Approved (0 Critical/Important).
Task 6: minor (deferred): isSelectable true for groups=[] and optionIds=[] (add groups.length > 0 guard + test)
Task 6: minor (deferred): no accented ?variacao test ('Vérde'); no direct "two options of same group" test
Task 6: note → T7: lowestPriceCents counts non-selectable variants — catalog may show a price while page opens "Esgotado"; T7 decides
Task 6: complete (commits 57429f4..46b33a9, review clean)
== Round 8A tasks complete (a7575da..46b33a9). Round gates running. ==
== Round 8A gates (46b33a9): tsc OK, lint 0 err/52 warn, knip 1 (VariantChoice unused until T8), test:int 93 files 2214/2214. READY FOR CODEX. ==
Codex 8A (46b33a9): 1 COMUM — variantOptions/variantTypes changes do not revalidate tag `catalog` (renamed option keeps old slug up to 1h); 1 RARO — empty-slug option value ("---") accepted (safety net: page opens default).
Ruling 5: fix both in one Fable batch — COMUM by owner rule; RARO is a one-line validation in the same file (same as deferred Task 4 minor), no cycle risk — cost if wrong: one extra rule in the panel.
Codex 8A fix: dispatched (fable/high, BASE 46b33a9, fixer a00da55867a1edbef)
Codex 8A fix: DONE (fceda06, e38ce0b; variant-options 10 tests; 23 int files pass; lint 52). Commit footer says Fable 5.1 (true author) — accepted.
Codex 8A fix: re-review ADDRESSED 3/3, no new breakage. Round 8A head e38ce0b → READY FOR CODEX re-check (range 46b33a9..e38ce0b).
Codex 8A re-check (e38ce0b): both resolved, no new findings — "não há GRAVE ou COMUM". == ROUND 8A CLOSED (a7575da..e38ce0b). Round 8B starts. ==
Ruling 6: product with variants but no selectable variant (defaultVariant null) while lowestPriceCents is not null → page shows "Esgotado" with the price in texto-secundario and no picker/buy; catalog card may still show a price (rare: trashed option / incomplete variant) — accepted, safety net: cannot be bought — cost if wrong: card/page mismatch in a rare admin state.
Ruling 7: T7 creates a minimal `src/components/product/ProductView.client.tsx` (props `{ data, initialVariantId }`, renders h1 + Price of the chosen variant) so the page compiles; T9 expands it — cost if wrong: none (same file, same props).
Task 7: dispatched (opus/high, BASE e38ce0b, implementer acdd8cc1be7289e92; Rulings 2, 6, 7 carried)
Task 7: implementer DONE (cfd9232; product-page 24/24; guards 813/813; lint 50). knip fails until T9 (AddToCart unused). Notes: JSON-LD Offer price=lowest vs availability (stage 18 AggregateOffer); prod build check of 308/404/OG at Pronto; existing dev meta titles keep 'Payload Ecommerce Template' (stage 24 checklist).
Task 7: review Approved (0 Critical/Important).
Task 7: minor (deferred): JSON-LD Offer lowest price vs availability → AggregateOffer in stage 18
Task 7: note → T9: ProductView receives full ProductPageData incl. Lexical description/usageCare (serialized to client) — T9 passes only what the client needs; rich text stays server-side (ProductStory)
Task 7: minor (deferred): ogImage only handles publicId photos (fine today)
Task 7: complete (commits e38ce0b..cfd9232, review clean)
Task 8: dispatched (opus/high, BASE cfd9232, implementer a86bf76b65d10e283; Ruling 3 carried)
Task 8: implementer DONE (d741183; picker 20/20; guards 506/506; lint 50). Concerns: 'selecionada' fixed feminine; nonexistent combination shown as 'esgotada'; pre-hydration tap lost; axe deferred to e2e.
Task 8: review Needs fixes — 3 Important: (1) no-JS visual follows server state, not native :checked; 2+ groups share one radio name; (2) non-existent combination labelled "esgotada"; (3) fixed feminine "selecionada"/"esgotada".
Ruling 8: group label neutral "Cor: Branca" (check icon shows the choice); sold-out option suffix "sem estoque"; non-existent combination "indisponível"; announcement "<Opção>: R$ X, disponível | sem estoque | indisponível". All gender-neutral, nothing invented — cost if wrong: copy tweak.
Ruling 9: no-JS selected style comes from the native `:checked` state; with 2+ groups the pre-hydration/no-JS form renders ONE native radio list of existing combinations ("Verde · Grande", sold-out disabled with "sem estoque") instead of one list per group — fully correct without JS — cost if wrong: a little more markup.
Ruling 10: fix rounds go to Fable (owner rule) as a fresh dispatch carrying brief + report + findings (instead of resuming the opus implementer).
Task 8: minor (deferred): Space-key test asserts nothing in jsdom; group with no matching option has no Tab stop; label lacks `relative` for sr-only input; repeated identical announcement not re-read; no SSR test for aria-live presence.
Task 8: fix round 1/5 dispatched (fable/high, FIX_BASE d741183, fixer a55ea625c3861c2f6)
Task 8: fix round 1 DONE (ec895db; picker 23/23; guards 529/529; lint 50).
Task 8: fix round 1/5 (3 addressed, 1 new Important — CLS on hydration with 2+ types: pre-hydration combination list swapped for groups; commits d741183..ec895db)
Ruling 11: remove the pre-hydration/hydrated mode switch. Server and client always render the same ARIA groups (no CLS, no focus loss); the native no-JS form (single combination list from Ruling 9) lives inside `<noscript>` only. Before hydration the ARIA chips are inert (acceptable). Supersedes the "pre-hydration" part of Ruling 9 — cost if wrong: taps before hydration do nothing.
Task 8: fix round 2/5 dispatched (resumed fable fixer a55ea625c3861c2f6, FIX_BASE ec895db)
Ruling 12: without JS hide the inert ARIA groups with Tailwind 4.3 `noscript:hidden` (@media (scripting: none)) so only the <noscript> native form shows — cost if wrong: browsers without the scripting media query show both blocks (still usable).
Task 8: fix round 2 DONE (6d045e3 + a92a75b; picker 25/25; guards 531/531; lint 50).
Task 8: fix round 2/5 (2 addressed, 0 open; commits ec895db..a92a75b)
Task 8: minor (deferred): JS on but chunk not loaded → inert chips, no fallback form (accepted by Ruling 11); browsers without scripting media query see both blocks without JS; readFileSync source test is fragile
Task 8: note → T9: VariantPicker must not sit inside another <form> (buy form) — nested form breaks no-JS; import it only from client ProductView (onSelect prop warning)
Task 8: complete (commits cfd9232..a92a75b, review clean after 2 fix rounds)
Task 9: dispatched (opus/high, BASE a92a75b, implementer a6f1a5e86db9a3750; Rulings 6/8 + T7/T8 notes carried)
Task 9: implementer DONE (1bf0b2a; product-view 18/18, product-page 25/25; e2e cart 6 ×2; lint 49; knip clean). Concerns: router.replace = server round-trip per variant change; SKU swap test deferred to T11; productName prop dropped (WCAG 2.5.3); addItem swallows errors (stage 9); formatMeasure added to locale.ts.
Task 9: review Needs fixes — 1 Important (plan-mandated): router.replace breaks "voltar volta a escolha" (spec Metas 2 / T14) and costs a server RSC round-trip per change.
Ruling 13: the URL is the single source of truth — derive the chosen variant from `useSearchParams()` (`variantFromParam` ?? initial), change it with `window.history.pushState(null, '', productHref(...))` (Next 16.4 docs: integrates with the router and syncs useSearchParams, no server request); back/forward then restore the choice — cost if wrong: pushState adds history entries per change (customer can step back through choices, intended).
Ruling 14 (confirmed real gap from Minor 3): a chosen variant with no price (cents null, reachable via ?variacao) must not show another variant's price — hide the price block, badge "Esgotado", buy disabled — nothing invented — cost if wrong: one condition.
Task 9: minor (deferred): frontend.e2e waitForLoadState('networkidle') fragile; mobile gap-6 from empty gallery column until T10; exclusion-list of server-only fields in page.tsx
Task 9: fix round 1/5 dispatched (fable/high, FIX_BASE 1bf0b2a, fixer a7234b65ddaac5db0)
Task 9: fix round 1 DONE (10e6b21, a58fff7; product-view 20/20; 893 int; e2e cart 6/6; lint 49; knip 0). Back/forward real browser proof → T14 e2e.
Task 9: fix round 1/5 (2 addressed, 0 open; commits 1bf0b2a..a58fff7)
Task 9: minor (deferred): repeated ?variacao read as first value in the browser vs null on the server (use getAll, >1 → null)
Task 9: minor (deferred): productHref drops other query params (utm_*) on variant change — relevant for stage 19 analytics
Task 9: note → T14: assert real browser back/forward restores the variant
Task 9: complete (commits a92a75b..a58fff7, review clean after 1 fix round)
Task 10: dispatched (opus/high, BASE a58fff7, implementer ac236c1801c927f24)
Task 10: implementer DONE (849ae60; 13 files / 962 tests; lint 49; knip clean; design-system visual refs regenerated for the new icon; design.md image-usage list updated).
Ruling 15: accept extra usage `productZoom` (720 px, loaded only on open) — productMain would not enlarge anything — cost if wrong: one usage entry.
Ruling 16: active thumbnail border `acao-primaria` instead of prototype `borda-enfase` (2.8:1 < 3:1, state by color only) — WCAG beats prototype (design.md) — cost if wrong: one class.
Task 10: review Needs fixes — 1 Important: grid blowout at 320 px with 4+ photos (implicit auto column + min-width:auto → page scrolls sideways; proven in Chromium replica).
Ruling 17: fix with `min-w-0` on the gallery wrapper and the buy section in ProductView (or `grid-cols-[minmax(0,1fr)]` on the article); jsdom cannot measure layout, so the real proof is an e2e in T14 at 320 px with a 4-photo fixture product (T13 adds photos) asserting scrollWidth ≤ 320 and proven by removing min-w-0 — cost if wrong: none.
Task 10: minor (deferred): `current` not clamped when photos shrink in the same product (live preview); "rolam na horizontal" int test checks a class only
Task 10: fix round 1/5 dispatched (fable/high, FIX_BASE 849ae60, fixer ad5234f1a2bc0ea85)
Task 10: fix round 1 DONE (9def59a; replica 342→320; 844 tests; lint 49).
Task 10: fix round 1/5 (1 addressed, 0 open; commits 849ae60..9def59a)
Task 10: note → T13/T14: fixture product with 4 photos; e2e 320 px scrollWidth ≤ 320 proven by removing min-w-0
Task 10: complete (commits a58fff7..9def59a, review clean after 1 fix round)
Task 11: dispatched (opus/high, BASE 9def59a, implementer a9283fd99325f07d2)
Task 11: implementer DONE (b07b2a3; 894 tests; lint 49; knip clean; contrast ok). New utility texto-painel in globals.css; line-height 1.5 (no 1.7 token); description editor allows h1 → second h1; 'Saberes do axé' eyebrow left out.
Task 11: review Needs fixes — 1 Important: description/usageCare h1/h2 render as page-level h1/h2 (WCAG 1.3.1, SEO).
Ruling 18: demote at render time in ProductStory only — heading converter maps h1/h2 → h3, keeps h3/h4 (fixes saved content too); the editor is left as is — cost if wrong: owner's H1 looks like an h3.
Ruling 19 (confirmed real gap from Minor 1, spec Meta 3 "nada de seção vazia"): treat whitespace-only / linebreak-only text and empty list items as empty, but keep non-text nodes (e.g. media/upload) as content — cost if wrong: one helper.
Task 11: minor (deferred): line-height 1.5 vs prototype 1.7 needs a new token (owner decision)
Task 11: fix round 1/5 dispatched (fable/high, FIX_BASE b07b2a3, fixer a752130297ba007dd)
Task 11: fix round 1 DONE (40c0d46, 58b8676; 6 new tests; 900 passed; lint 49). Note: horizontalrule-only doc counts as content.
Task 11: fix round 1/5 (2 addressed, 0 open; commits b07b2a3..58b8676)
Task 11: minor (deferred): horizontalrule-only description shows a section with only <hr> (add to TEXT_NODES); story heading converter lacks h5/h6 fallback; RichText `converters` shallow merge (document)
Task 11: complete (commits 9def59a..58b8676, review clean after 1 fix round)
Task 12: dispatched (opus/high, BASE 58b8676, implementer a461fead1178990d9; Ruling 2 context carried)
Task 12: implementer DONE (3293395; knip 0, tsc 0, lint 49, check:launch 193 < 203). Comments only.
Task 12: review Needs fixes — 1 Important: `src/collections/Media.ts:93` comment implies only example pages lack the in-use guard; the store's own home blocks (HeroOrixas, EditorialStory, PurposeCards) also reference media without guard and stay so after stage 13.
Ruling 20: fix the comment text now (two lines, true statement); the guard gap itself is out of stage-8 scope → T18 adds a roadmap note to stage 14 (Admin): "foto usada na home (blocos de pages) pode ser apagada sem aviso: estender a guarda de mídia em uso a pages" — cost if wrong: none.
Task 12: fix round 1/5 (1 addressed; f668f46 comment-only, 2 lines) — re-review done by controller directly (diff is two comment lines, verified accurate against the reviewer's evidence).
Task 12: complete (commits 58b8676..f668f46)
Task 13: dispatched (opus/high, BASE f668f46, implementer a0501a5d114704a92; 4-photo fixture for T10 note)
Task 13: implementer DONE (126931a; catalog-seed 17/17; 380 int; lint 49). Notes → T14: seeding does not update an existing product (stale fixture risk → delete before seed or upsert); pg 'already executing a query' warning on delete (pre-existing).
Task 13: review Approved (0 Critical/Important).
Task 13: minor (deferred): unknown photo option silently becomes general photo (throw like Orixá); 4 media created before product-exists check; header comment should say seed does not update existing fixtures
Task 13: complete (commits f668f46..126931a, review clean)
Task 14: dispatched (opus/high, BASE 126931a, implementer a210073e6407ad428; deferred proofs T8/T9/T10 + stale fixture + preview carried)
OWNER (10/11): pause after Task 14 — do NOT start Task 15 until owner says so.
Task 14: implementer DONE (380391e; 14 tests ×2 passed 1.3m/1.4m; 16 break proofs; lint 49; knip clean). No product bug. Fixed T13 fixture gap: file-less photos never rendered (no publicId) → showFixturePhotos gives temporary fake publicIds + route-served local image during this spec. axe without JS runs on a scripts-stripped DOM copy. Dev server logs 'destination stream errored'.
Task 14: review Needs fixes — 1 Critical (security, outside the diff): /next/preview `if (!user)` checks the AuthResult object (always truthy) → anyone with previewSecret enables draft mode without login; customers share the users collection so even `{ user }` would let customers in. 3 Important: product-page cache keeps the deleted fixture 13 (fake ids) for search.e2e; killed run leaves fake publicIds (ensureMedia reuses by filename); no-JS axe on a copy with a hand-written rule is partly tautological.
OWNER OK (10/11) to run the Task 14 fix round including the security fix, then pause before Task 15.
Ruling 21: preview route requires an authenticated ADMIN: `const { user } = await payload.auth(...)`; `!user || !checkRole(['admin'], user)` → disable draft + 403. Tests: int on the route (no user → 403 + draft not enabled; customer → 403; admin → draft enabled + redirect) and e2e (no login → 403 and the draft still 404). /code-review covers it at stage close (CLAUDE.md Pronto 8) — cost if wrong: none.
Task 14: fix round 1/5 dispatched (fable/high, FIX_BASE 380391e, fixer a544fdc4a9e9ce44c; security + 4 test fixes)
Task 14: fix round 1 DONE (9283255..8985ab1; e2e 16 ×2; int 33; lint 49; knip clean). CDP scripting emulation not applied in Chromium 153 → DOM copy kept, now checked against real page.
Task 14: fix round 1/5 (5 addressed, 0 open; commits 380391e..8985ab1)
Task 14: minor (deferred): preview route catch of payload.auth error returns 403 without draft.disable(); stale check only compares first usageCare paragraph
Task 14: OUT-OF-SCOPE (security, defense in depth): draft-mode cookie (__prerender_bypass) is build-wide; product page and CMS [slug] page read drafts with overrideAccess:true trusting only the cookie — leaked/old cookie or logged-out/demoted admin keeps seeing drafts until next build. Candidate fix: in the draft branch re-check payload.auth + checkRole(['admin']), else render public. → owner decision.
Task 14: OUT-OF-SCOPE (launch): ensureFirstUserIsAdmin makes the first public sign-up an admin (example code) — ensure prod DB has an admin before opening sign-up (stage 23/24 checklist). exit-preview route text in English.
Task 14: complete (commits 126931a..8985ab1, review clean after 1 fix round)
== PAUSED after Task 14 by owner request. Next: Task 15 (perf) when owner says. ==
OWNER (10/11): fix the build-wide draft cookie issue now.
Ruling 22: one server helper `isAdminPreview(): Promise<boolean>` (draftMode().isEnabled AND payload.auth({ headers }) user with checkRole(['admin'])); the product page and the CMS [slug] page read drafts only when it is true, otherwise render public (cached) data; the preview route catch also disables draft (deferred minor). Security → /code-review at stage close — cost if wrong: admins must be logged in to preview (intended).
Task 14b: dispatched (fable/high, BASE 8985ab1, implementer a7f212988e8a6fac5)
Task 14b: implementer DONE (fe644a7; +12 tests; e2e 17 ×2; test:int 2404/2404; lint 49). Process: lost-work via git checkout during break proofs (2nd time) → rule added to project-rules.md.
Task 14b: review Approved (0 Critical/Important) — no cookie-only draft path left, no cache poisoning, fails closed, auth cost only with the cookie.
Task 14b: minor (deferred): CMS [slug] queryPageBySlug not wrapped in React cache() (2× auth + find per draft request); exit-preview text in English (check:launch)
Task 14b: complete (commits 8985ab1..fe644a7, review clean)
== PAUSED (owner) before Task 15. ==
OWNER (10/11): start Task 15.
Ruling 23: Task 15 runs its own perf specs inside the task (plan Step 2 "only at round end" is about not re-running perf per task; T15 is the perf task) — break proofs batched to keep perf runs ≤ 4 (each = seed + next build) — cost if wrong: a few extra minutes.
Ruling 24: LCP must be measured on a real main photo transferred under the throttled network (spec: elemento LCP = foto principal); fixture photos have no Cloudinary file, so the implementer picks an honest source (precedent in home.perf / seed uploads to the test Cloudinary folder, or the T14 fake-publicId approach only if the routed response is still throttled) and asserts the LCP element is the main photo — cost if wrong: optimistic LCP number.
Task 15: dispatched (opus/high, BASE fe644a7, implementer a1e23f4a10500cdf0)
OWNER (10/11): visual stays faithful to the ready prototype HTML (docs/prototypes/produto.html) → carry into Task 16 brief: compare the page with produto.html at 1440/320; WCAG beats prototype (design.md Identidade 2).
Task 15: implementer DONE_WITH_CONCERNS (7c6b393; perf 7 passed 0 flaky; LCP 2348 ms main photo, CLS 0, INP 24 ms; 4 perf runs; lint 49; knip clean). Real photo uploaded to test Cloudinary per run (page.route is not throttled). Concerns: Cloudinary upload timeout ×2 in run 2 (flaky dependency); 2.2 KB photo → optimistic LCP; Next internal revalidate header; killed run leaves real photo on product 13; globalTeardown also runs in e2e (not run).
Ruling 25: before review, the perf photo must have realistic weight (a real product-like photo ≥ 1200×900, like the owner's future photos, docs/guia-fotos.md) — spec wants an honest LCP; if the page then misses 2500 ms that is a real finding for the owner, not a test to weaken — cost if wrong: one more perf run. Also run the e2e product spec once (globalTeardown is shared) — cost: ~2 min.
Task 15: fix (Ruling 25) DONE_WITH_CONCERNS (aa4af91; realistic photo 52,930 B webp w1080 → LCP 3552 ms > 2500 (main photo; request 1161 ms → done 3537 ms, sharing bandwidth with Inter 353 KB preload + Lora 85 KB + ~279 KB JS); CLS 0; INP 24; 404/200 pass; e2e product 17/17; lint 49; knip clean). First run invalid (CDN cached old photo by same id) → fresh id per run.
OWNER DECISION NEEDED: product page misses LCP budget with a realistic photo. Options: Inter latin subset (needs one-time pyftsubset = new tool), fetchpriority high on main photo, font preload change. No budget weakening.
Task 15: review Needs fixes — 1 Important: killed perf run leaves real publicId on product 13 photos; clearFakePhotoIds only clears FAKE prefix → next category.perf / e2e card shows a 762 KB real photo (flaky). Spec ✅ otherwise.
Task 15: minor (deferred): perf photo source is src/endpoints/seed/tshirt-white.png (example leftover) → move to tests/fixtures when provisional seed photos go (stage 22/24)
Task 15: minor (deferred): afterAll cache rewrite does not assert publicId gone from HTML
Task 15: ⚠️ checked by controller in fix round: Cloudinary test folder leftovers from runs 1–6 (old fixed id test/e2e-perf-produto-foto)
Task 15: fix round 1/5 dispatched (fable/high, FIX_BASE aa4af91; Ruling 10)
Task 15: fix round 1 DONE (cd7d570; catalog-seed 27/27 with break proof; e2e product 17; lint 49; knip clean). Cloudinary test folder: 0 perf leftovers, nothing deleted.
SECURITY (owner): a Cloudinary SDK 400 error printed the request object incl. api key:secret in the fixer's tool output (session transcript only, not in repo). Owner to rotate the Cloudinary secret; follow-up rule for scripts/tests: wrap SDK calls, print only error.message.
Task 15: fix round 1/5 (1 addressed, 0 open; commits aa4af91..cd7d570)
Task 15: minor (deferred): clearFakePhotoIds name now misleading (clears any id); deleteCatalogFixtures does not delete a photo still holding the real perf id (seed clears it first)
Task 15: complete (commits fe644a7..cd7d570, review clean) — BUT product LCP budget FAILS (3552 ms > 2500 with realistic photo) → waiting owner decision (T15b options). Task 16 waits.
OWNER (10/11): "faça o recomendado" → Task 15b: Inter subset + fetchpriority on main photo; pyftsubset (fonttools via uvx, pinned 7+ days) approved.
Ruling 26: subset Lora too (same cause: Cyrillic; same tool, same step; 82 KB also shares bandwidth) — cost if wrong: one extra file regenerated.
Ruling 27: fonts change every page → Task 15b runs the whole test:perf once plus design-system-visual/fonts e2e — cost: ~10 min.
Task 15b: dispatched (opus/high, BASE cd7d570, implementer a9c59b1eebbf230d4)
Task 15b: implementer DONE_WITH_CONCERNS (93bc16a, 3fec0f7; LCP 3552 → 3412 ms, still > 2500; fetchpriority ~≤200 ms (noise); Inter 352,240 → 208,468 B, Lora 84,272 → 46,852 B, −~120 ms; home 2304, category 2392 pass; test:int 2416; lint 49; knip/contrast clean; 2 visual refs regenerated (Lora "fi" ligature AA, 15 px); added ← → ↵ ≤ ≥ to subset; Cloudinary upload timeout once more).
STOP (owner rule: a step failed twice) — my estimate (Inter ~110 KB, LCP ~2.3 s) was wrong. Photo 1.16 → 3.40 s shares bandwidth with 17 JS files (~300 KB) + Inter. Next: owner decides (diagnose home × product first / cap photo at 2× DPR on phone / JS in stage 20).
OWNER (10/11): approved diagnosis first. Task 15c (diagnosis only, no commit): dispatched (opus/high, HEAD 3fec0f7, investigator a8056530b3f8a0b4b). Task 15b review waits for the final fix.
Task 15c: DONE (diagnosis, nothing committed, tree clean). Root cause: CDP Fast 3G shares bandwidth equally regardless of priority → photo (52.9 KB w1080) gets ~38 KB/s vs ~179 KB/s alone, competing with ~535 KB fonts+JS. Home/category LCP is text (FCP floor ~2.35 s). Subparts product: TTFB 584, load delay 865, load duration ~1950, render delay 17. E1 only HTML/CSS/photo → 2332–2344; E2 fonts or JS alone blocked → 3080–3096 / 2828–2844; E3 photo w_640 (17.35 KB) → 2400 ×3. Fix candidate: cap productMain at ~2× DPR on phones (zoom stays w1080). Risk: category with real card photos measured 2496/2840 → current category/home perf are optimistic (fixtures without photos). .next holds the E3 build → rebuild before start.
OWNER (10/11): approved Task 15d (main photo capped at 2× on phones; quality explained: original kept, desktop and zoom unchanged). Stage-20 perf risk recorded in t18-extra-notes.md.
Task 15d: dispatched (opus/high, BASE 3fec0f7, implementer a5d7b53e804504e8f)
Task 15d: implementer DONE (10e6767; phoneMaxDensity 2 in imageUsages productMain → w_640 17.4 KB; LCP 3412 → 2380 (product+404) / 2420 (full perf); full perf 12 passed 0 flaky; int 2430; e2e product 17; lint 49; knip clean; 4 break proofs). Notes: margin 80–120 ms; >2× screens: sizes declares smaller box (reason in code); old browsers fall back to full photo.
Task 15b+15d: review Needs fixes — 1 Important: docs/roadmap.md:64 still names deleted InterVariable-4.1.woff2 and suggests a subset already done (Pronto 6). Spec ✅ both.
Task 15b+15d: minor (deferred): imageSizes split(', ') breaks on sizes with commas (min(…,…)); phoneMaxDensity name narrower than its scope (< lg, tablets too)
Ruling 28: batch into the fix round two cheap Minors in the same area: PhotosSection.tsx:38 shows imageSizes(usage) (the real sizes) and design.md Fotos 7 mentions fetchPriority — cost if wrong: two lines.
Task 15b+15d: fix round 1/5 dispatched (fable/high, FIX_BASE 10e6767)
Task 15b+15d: fix round 1 DONE (0fb5a14; roadmap/design docs; PhotosSection uses imageSizes + int test with break proof; lint 49). Note: "Fotos 7" was "Estados e imagens 7".
Task 15b+15d: fix round 1/5 (3 addressed, 0 open; commits 10e6767..0fb5a14)
Task 15b: complete (commits cd7d570..3fec0f7, reviewed with 15d)
Task 15d: complete (commits 3fec0f7..0fb5a14, review clean) — product LCP 2380–2420 ms ≤ 2500 (margin ~100 ms); full test:perf 12 passed 0 flaky.
== Task 15 family DONE (fe644a7..0fb5a14). Next: Task 16. ==
OWNER (10/11): start Task 16, highest level, surgical.
Ruling 29: story text line height follows the prototype (1.7) through a new role-named token — owner's standing rule "visual = ready prototype HTML" settles the Task 11 open choice — cost if wrong: one token.
Ruling 30: Task 16 compares the page with produto.html at 1440/320 and classifies each difference fix/keep/report; large gaps are reported, not built (scope) — cost if wrong: a later small task.
Ruling 31: controller runs product perf once after the Task 16 review (LCP margin ~100 ms) — cost: one perf run.
Task 16: dispatched (opus/high, BASE 0fb5a14, implementer a8d84247df3e5a730)
Task 16: implementer DONE_WITH_CONCERNS (fe321fe token leading-leitura 1.7; d1bd54a badge/variant option/safety notice/"Compra segura" aligned to produto.html + design-system visual refs regenerated; no a11y failures found (axe 1440/320/zoom/no-JS); int 1124; contrast 54/54; lint 49; knip clean). FLAKY: new e2e "medidas do protótipo" failed once in expectHydrated (5 s) inside open(); 2 reruns 18/18. Owner item: "Sob encomenda" badge has no stock data (spec: example only in dev).
Task 16: controller visual check 13 @1440 vs prototype: faithful (order, badge, price, pills, safety notice, gold CTA, ficha card, usage box). White bands in main photo = routed local test image without Cloudinary c_pad (artifact). Screens copied to ~/Downloads (10 files, verified).
Task 16: review Needs fixes — Important: flaky expectHydrated (expect.poll default 5 s) in product.e2e:125-130; likely cold dev hydration > 5 s after design-system-visual beforeAll rewrites catalog/cache (clean reruns ran product.e2e alone). Spec ✅ otherwise (25-row differences table).
Ruling 32: fix round includes Minor 2 (product badge size as a shared `Badge` variant, prototype has .p-badge and .badge — owner rule "visual by shared components") and Minor 3 (comment/fixture: measure the description text, not only usage-care) — cost if wrong: small.
Task 16: fix round 1/5 dispatched (fable/high, FIX_BASE d1bd54a)
OWNER (10/11): "Sob encomenda" badge stays out (example only in /design-system).
SECURITY (10/11): owner rotated Cloudinary key; controller ping (Admin API) OK with .env.test and .env. Pending: owner deletes the old key, then re-ping.
OWNER (10/11): PAUSE. Task 16 fix round 1 stopped mid-diagnosis (fixer af1194273bdec097a stopped). Evidence so far: hydration ~230–250 ms on every open (also right after design-system-visual); one goto took 8.8 s (dev server render) → slowness is server-side render in dev, not hydration. Uncommitted WIP (diagnostic logging) left in the tree: playwright.config.ts, importMap.js, tests/e2e/product.e2e.spec.ts — saved as task-16-fix1-wip.patch. Resume: restart fix round 1 with this evidence (fresh fable fixer), discard or reuse the WIP. Owner still to delete the OLD Cloudinary key (tell them it is safe now: no test running).
SECURITY (10/11): re-ping after owner says old key deleted — .env.test and .env OK with the new key. Old-key deletion itself can only be confirmed by the owner in the console (controller never had the old value).
SECURITY (10/11): CLOSED — owner deleted the old Cloudinary key (only the new one remains); new key ping OK in .env.test and .env.
OWNER (10/11): resume Task 16. Fix round 1 re-dispatched fresh (fable/high, FIX_BASE d1bd54a) with the paused evidence.
Task 16: fix round 1 DONE (359c759 importMap regenerated (stale since 7194160; dev server rewrote it → likely recompile trigger); 63ab532 expectHydrated via toPass (test timeout); 06290a9 Badge size md/lg; 053f7fd fixture 13 description + leading measured on description). Combined ×3 60/0 flaky; full e2e 151/0 flaky; lint 49; knip; contrast 54/54. Flake not reproduced (hydration ≤ 463 ms in 42 opens).
Task 16: fix round 1/5 (3 addressed, 0 open; commits d1bd54a..053f7fd)
Task 16: minor (deferred): toPass without own timeout → hydration-never error shows as "Test timeout exceeded" (vaguer); usage-care leading no longer measured (same class texto-painel); Badge lg not shown in /design-system (section lists tones)
Task 16: complete (commits 0fb5a14..053f7fd, review clean)
== Round 8B tasks complete (cfd9232..053f7fd). Round gates: product perf (Ruling 31), test:int, lint, knip. ==
== Round 8B gates (053f7fd): product perf 7/7 (LCP 2400 ms), test:int 102 files 2435/2435, lint 0 err/49 warn, knip clean, tsc OK; full e2e 151/0 flaky (fixer, same HEAD). READY FOR CODEX (range e38ce0b..053f7fd). ==
== SESSION END (10/11, 2nd session): owner will run Codex later. Prompt saved: codex-8B-prompt.md. Tree clean at 053f7fd. ==
== CODEX 8B (11/11): GRAVE VariantPicker sparse combinations unreachable (confirmed by controller); RARO repeated ?variacao client/server divergence (confirmed). ==
OWNER (11/11): fix both now.
Ruling 33: option → target variant by one pure function in selection.ts (exact buyable → most shared buyable → cheapest → first); missing = option in no variant; soldOut = no buyable candidate; live region appends "; <Grupo> mudou para <Opção>" — cost if wrong: small UX change, panel-independent.
Ruling 34: client reads ?variacao with getAll, same shape as server (repeated → null → server choice) — cost if wrong: none.
Codex 8B fix: dispatched (fable/high, FIX_BASE 11236bf, brief codex-8b-fix-brief.md)
Codex 8B fix: fixer DONE_WITH_CONCERNS (e3a9df8 variantForChoice; a29f2d5 getAll; +15 tests; test:int 2450/2450; e2e product 18 ×2; lint 49; knip). Concerns: sold-out variant opened by link keeps its checked option without 'sem estoque' when another variant with it is buyable (badge says Esgotado); duplicate combos → cheapest; e2e has no sparse fixture (int only).
Codex 8B fix: review Needs fixes — Important: Ruling 33 tie-break (most shared count → cheapest) leaves buyable variants unreachable with 3 groups (V/X/Y/Z case; 67/19139 random catalogs). Minor: sold-out current variant's checked chip click does nothing.
Ruling 35 (amends 33, controller, inside owner's "fix both"): candidates ranked lexicographically by matching the current choice in each OTHER group in group order (group 0 first), then cheapest, then first. Proof: clicking the target's options in group order reaches it in ≤ n clicks (each click keeps earlier groups since the target itself is a candidate matching them). Minor fixed too: click returns early only when the target is the current variant — cost if wrong: small.
Codex 8B fix: fix round 2 sent to the same fixer (fable/high)
Codex 8B fix: fix round 2 DONE (3ef92d2 Ruling 35 lexicographic; b996f30 checked option of sold-out variant → buyable; property test 300×2 + 300×3 groups, fixed seed). Controller: full test:int 102 files 2458/2458. Re-review Approved (4-group simulation 1500 catalogs 0 unreachable; old rule fails 376 on 3 groups).
Codex 8B fix: complete (commits 11236bf..b996f30). Next: owner runs short Codex prompt on 11236bf..b996f30.
== CODEX 8B fix (11/11): no findings — 'não há GRAVE ou COMUM' (280 catalogs 2–5 groups). ROUND 8B CLOSED at b996f30. Next: 8C (T17, T18). ==
Ruling 36: T17 sources = catalog item titles (+SKU if already in items) + all list titles (spec wins over plan); only visible text changes — cost if wrong: small.
Task 17: dispatched (opus/high, BASE b996f30)
Task 17: implementer DONE_WITH_CONCERNS (1b16dfe restoreSpelling; suggestion {term, q} via CatalogPage; sources = titles + lists, no SKU (not in getCatalog); int search-* 87, catalog-page 74; lint 49; knip). FLAKY: existing e2e "Enter sem opção ativa vai a /shop?q=ogun" failed 2/6 full search runs (toHaveURL 5 s, still at /). Spec proof "missanga → miçanga" impossible with seed (micanga not in index; seed has miçangas) → e2e uses "missanga → miçangas". Literal combining accent in a test string (invisible).
Task 17 flake: diagnosed (opus/high) — cause: /shop first compiled on in-app Enter (dev on-demand compile > 3 s inside toHaveURL 5 s); not introduced by 1b16dfe; fix 57a7d94 beforeAll warms /shop?q=ogun (no assertion weakened; break proof with simulated 8 s compile); 5 full spec runs 12/12.
OWNER (11/11): "decida o mais correto, como os sites elite". Ruling 37: spec proof becomes "missanga" → "Você quis dizer miçangas?" (real seed word); no fixture created just to match an example (tests prove behavior on real data) — T18 updates the spec line — cost if wrong: one doc line.
Task 17: review Needs fixes (Important: case-only rule untested; Minor: literal U+0301, split vs index; Minor e2e plural → Ruling 37). Fix round 1/5 dispatched (fable/high, FIX_BASE 57a7d94).
Task 17: fix round 1 DONE (1d94cb5; case-only test, ́ escape on disk, split /[^\p{L}\p{M}\p{N}]+/u; int 161; lint 49; knip). Controller reviewed diff: OK. Task 17: complete (b996f30..1d94cb5).
Task 18: implementer DONE (a593a70; design.md 'Página de produto' 21 items, stack/CLAUDE.md test:perf, roadmap 14/16/18/20, spec Ruling 37; usage_care is jsonb column not table; SKU removed from spec sources). Review dispatched (opus/high).
Task 18: review Approved (2 minors fixed by controller in next commit). Task 18: complete. ROUND 8C DONE (b996f30..HEAD). Next: Codex 8C.
== CODEX 8C (11/11): no findings. ROUND 8C CLOSED at 2d39e1e. Next: full Pronto. ==
== PRONTO (11/11, HEAD 2d39e1e): lint 0/49, tsc, contrast 54/54, knip, test:int 103 files 2468/2468, test:net 16/16, test:e2e 152/152 (0 flaky), test:perf 12/12 (LCP home 2348, category 2452, product 2428), build OK. Next: final branch reviewer (fable/high) with deferred minors, then /code-review. ==
FINAL REVIEW (fable/high, 14d78ae..2d39e1e): Needs fixes — Important: roadmap out of date (check:launch count/phrases). Minors fix-now: productInStock single function (load.ts + showcase.ts, isBuyable vs isVariantInStock), isSelectable groups=[], horizontalrule-only description, Products origin line prettier, exit-preview English/unused, L33/L35 test hrefs, clearFakePhotoIds rename; roadmap notes for stages 9/13/14/19/20/22/24. Security notes → /code-review (slug cache unbounded, empty PREVIEW_SECRET, 500 vs 400, English log).
Ruling 38: final-review fixes in two rounds — A code (fable), B docs/roadmap (fable) — then /code-review with the reviewer's security notes — cost: two small rounds.
Final fix A: dispatched (fable/high, FIX_BASE 2d39e1e). exit-preview kept + pt-BR (only way to turn draft mode off; AdminBar passes no onPreviewExit).
Final fix A: DONE (c82b6bb..6db9c23, 7 commits; int 2477; e2e product 18; lint 49; knip). Controller read stock/selection diff: OK. Leftover: inventory > 0 by hand in produto/[slug]/page.tsx:89 and ProductView.client.tsx:58 → round B.
Final fix B: dispatched (fable/high, FIX_BASE 6db9c23).
Final fix B: DONE (e44ba5a hasStock; 358fc62 roadmap: check:launch 203→193, 15 notes stages 9/13/14/19/20/22/24; int 54, e2e product 18, lint 49). Next: /code-review (security focus: preview route, isAdminPreview, ?variacao, slug cache, search suggestion).
/code-review (high, main...HEAD): 10 findings. Ruling 39 triage: fix now = AddToCart stock guard (regression), AddToCart catch, Media revalidation (+comment), one isAvailable, combinationsOf from variants, cache(isAdminPreview); already in roadmap = JSON-LD price (18), plugin swallows add errors (9), ProductItem ?variant (13), trashed option uniqueness/race (14). Blocked text "Todo o estoque já está no carrinho" (controller, owner delegated elite choices) — cost if wrong: one string.
Final fix C: dispatched (fable/high, FIX_BASE 358fc62). After it: full Pronto again at final HEAD.
Final fix C: DONE (03ba210..1f1d859, 6 commits; int 2500; e2e product 18, admin 6; net media 3; lint 48). Controller: roadmap line 40/41 updated. Next: independent review of 358fc62..HEAD + full Pronto again.
PRONTO run 2 (31caba4): all green except e2e 1 failed — shop-images beforeAll media create → cloud-storage afterChange updateByID → Media update hook revalidateTag outside Next (round C regression; reviewer's 'no update after create' was wrong). Fixed by controller (context disableRevalidate + comment) → commit above; shop-images 2/2. Rerunning full e2e.
== STAGE 8 DONE (11/11): e2e rerun 152/152 at 84462a7; roadmap ✅ committed. Waiting owner OK for merge into main + push. ==
== MERGED + PUSHED (11/11): main = origin/main = db58d50 (fast-forward). ==
