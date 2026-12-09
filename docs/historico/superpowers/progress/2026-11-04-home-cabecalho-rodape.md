# SDD ledger — plan: docs/superpowers/plans/2026-11-04-home-cabecalho-rodape.md

> Histórico, só leitura: diário de trabalho da etapa, em inglês curto. Copiado de `.superpowers/` (pasta local, fora do git) em 09/12/2026, sem mudar o texto. Os caminhos citados são os da época; os relatórios, briefs e diffs citados não foram guardados.


Branch: etapa-6-home (from main @ 60b04d5). Spec: docs/superpowers/specs/2026-11-04-home-cabecalho-rodape-design.md. Constraints for reviewers: constraints.md (this dir).

## Pre-flight scan

| Tasks | Shared file / interface | Produces → consumes | Found |
|---|---|---|---|
| 1 → 5–12 | `isVisible`, `envOf`, `isExampleField`, `ExampleSeal`, `safely`, `BlockBoundary` | 1 defines; all later use same names | ok |
| 1 → all | `vitest.setup.ts` mock of `next/cache` | 1 adds; 3,4,8,9,10 hooks tested with it | ok |
| 2 → 9 | `CarouselPlayPause`, `useCarouselAutoplay` | 2 defines; 9 hero uses | ok |
| 3 → 6,7,8,9 | `NavCategory`, `getCategories`, `CATEGORY_ICONS` | 3 defines; type renamed from component name | ok |
| 3 ↔ 12 | `src/endpoints/seed/index.ts` categories one by one | 3 changes seed order; 12 calls `seedHome` that also creates missing categories in order | ok |
| 4 → 5,6,7 | global `header` fields; `revalidateGlobal` | 4 adds fields (keeps navItems); 6 removes navItems | ok |
| 4 → 8 | `revalidateGlobal` | 8 reuses | ok |
| 5 → 6 | `AnnouncementBar` | 6 mounts in header | ok |
| 6 ↔ 7 | `src/components/Header/*`; guards | 6 rewrites header but old MobileMenu remains; 7 rewrites MobileMenu and adds Header to guards | ok |
| 6 ↔ 8 | `src/components/icons/logo.tsx` | still used by Footer after 6; 8 deletes | ok |
| 6 ↔ 9 | `src/lib/imageUsages.ts`, `tokens.css` | 6 adds `cartThumb`, `altura-menu-categorias`; 9 adds `heroSlide`, `altura-hero*` | ok (same files, different keys) |
| 9 ↔ 10 | `RenderBlocks` `{hasShowcase, showcaseMode}`; `heroPrimaryLabel`; HeroOrixas/Component.tsx | 9 fixed 'picked'; 10 wires real mode | ok |
| 9,10,11 ↔ `Pages/index.ts`, `RenderBlocks.tsx` | block registration | each task appends its blocks | ok (sequential) |
| 10 ↔ store `ProductCard` | `hasOptions` availability | 10 adds | ok |
| 11 → 15 | section ids `ofertas`, `prova-social`, `blog`, `newsletter` | 11 defines; 15 asserts absent | ok |
| 9 ↔ 12 | `orixas.throne` | 9 adds field + seed values; 12 `seedHome` fills throne | ok |
| 12 → 14,15 | `seedHome`, `tests/helpers/seedHomeCli.ts` | 12 defines; 14/15 webServer commands use | ok |
| 13 | guards (Banner, error, not-found) | adds own files | ok |
| 14 ↔ other e2e | `playwright.config.ts` webServer command | 14 changes; affects all e2e (seed before dev) | ok — seedHome is non-destructive |

| Task | Self-consistency | Found |
|---|---|---|
| 1 | tests ↔ files | ok |
| 2 | reduced motion keeps autoplay `playOnInit:false`; adjusts existing test | ok |
| 3 | seed change listed in Files | ok |
| 4 | keeps navItems (removed in 6/8) | ok |
| 5 | token `altura-avisos` in Files | ok |
| 6 | STOP before removing navItems (destructive) | ok |
| 7 | guards added here | ok |
| 8 | STOP before removing navItems; deletes logo.tsx | ok |
| 9 | `layout` not required; throne field | ok |
| 10 | ProductCard in Files | ok |
| 11 | ids defined | ok |
| 12 | STOP before full seed on dev DB; seedHome non-destructive | ok |
| 13 | `retry` prop | ok |
| 14 | webServer seeds first | ok |
| 15 | modifies CLAUDE.md (approved with plan) | ok |
| 16 | screenshots need sandbox off | ok |

Scan clean. Stop points (owner approval): Task 6 & 8 field removal + interactive push; Task 12 seed on dev DB.

## Progress
Task 1: dispatched (base 60b04d5, implementer sonnet)
Task 1: implemented (commit 92f55f6), concerns: NOT_CREATED_YET list in guarded.ts; ExampleSeal without z-index
Ruling: owner order — all subagents opus/effort high; fix rounds + final review on fable
Task 1: review 1 — Important: BlockBoundary swallows notFound/redirect, use next/error catchError. Minors pulled into fix (load-bearing): next/cache mock must keep unstable_cache (Tasks 7/8 import getGlobals); NOT_CREATED_YET self-check; test for \+12 mil; stale comment; ExampleSeal last-child note.
Task 1: carried ⚠️ — SSR server-component error isolation not proven; e2e in Task 12/14 must include a throwing server block with page still up. knip unused isExample/AppEnv expected until later tasks.
Ruling: minor findings that later tasks depend on (next/cache mock) enter the fix round instead of deferral — Tasks 7/8 would break — cost if wrong: one extra small fix.
Ruling: plan's `pnpm test:int -- <names>` filter is ignored by the script; implementers use `pnpm exec vitest run --config ./vitest.config.mts <file>` for focused runs — cost if wrong: none.
Task 1: fix round 1/5 (fable; commits c0f90ab..34ae2bf) — awaiting re-review
Task 1: fix round 1/5 (6 addressed, 0 open; commits c0f90ab..34ae2bf)
Task 1: minor (deferred): catchError skips fallback for bot user agents (Next graceful degrade) — undocumented
Task 1: carried ⚠️ (final review): SSR server-component error isolation relies on safely(); verify against brief "inclusive componente de servidor"
Task 1: complete (commits 60b04d5..34ae2bf, review clean)
Task 2: dispatched (base 34ae2bf, opus/high)
Task 2: implemented (a5e651f), concerns: play-guard for stopOnInteraction:false; single-slide guard; reduced-motion resize desync (button)
Task 2: review 1 — spec ✅, quality Approved; minors.
Ruling: minor 1 (no resync after reInit → label/pause desync on rotate/resize; keepStopped holds stale plugin) enters a fix round — resize is common on phones and touches WCAG 2.2.2 for the hero — cost if wrong: one small fix.
Task 2: minor (deferred): guard proven only with mouseleave (focusout/pointerUp untested)
Task 2: minor (deferred): 'autoplay'/'autoScroll' string literals could share a constant
Task 2: fix round 1/5 (fable; commit eea7516) — awaiting re-review
Task 2: fix round 1/5 (1 addressed, 0 open; commit eea7516)
Task 2: minor (deferred): pending keepStopped microtask could stop() right after "Reproduzir" if effect cleans up mid-microtask (near impossible)
Task 2: complete (commits 34ae2bf..eea7516, review clean)
Task 3: dispatched (base eea7516, opus/high)
Task 3: implemented (8b0ec84), concerns: Medal/Flame differ from prototype drawings; beads nudged 0.2; satisfies typing
Task 3: review 1 — spec ❌ (plan-mandated): Medal/Flame (and lightly Gem/Key) differ from prototype drawings.
Ruling: spec fidelity wins over plan's Lucide names — owner insisted "idêntico ao protótipo"; draw pendant, candle, gem, key from prototype paths (createLucideIcon) — cost if wrong: 4 small custom icons to swap back.
Ruling: sort ['createdAt','id'] tie-breaker included in the fix — trivial determinism — cost: none.
Task 3: minor (deferred): icon select labels derived from initial category names ("Taça (Firmas)") get stale if owner renames
Task 3: fix round 1/5 (fable; commit 05939d9) — awaiting re-review. Note: icon enum changed (medal/flame→pendant/candle); dev DB never had the column populated
Task 3: fix round 1/5 (3 addressed, 0 open; commit 05939d9)
Task 3: minor (deferred): pathBounds checks arc endpoints only, not the curve between
Task 3: complete (commits eea7516..05939d9, review clean)
Task 4: dispatched (base 05939d9, opus/high)
Task 4: implemented (6d4c57a), concerns: feature.link conditional (NOT NULL push issue); institutional max 2 cols; extras label 'Itens extras'
Task 4: review 1 — spec ✅, quality Approved.
Task 4: minor (deferred → carry to Task 7): render feature.link only when feature.text exists; duplicate megaMenus per category allowed — renderer uses the first visible one
Task 4: minor (deferred): header-global test overwrites test-DB header without restore (no other test depends today); no direct test of feature.link condition / institutional maxRows
Task 4: complete (commits 05939d9..6d4c57a, review clean)
Task 5: dispatched (base 6d4c57a, opus/high)
Task 5: implemented (db7a3c8), concerns: hit area overlaps header by 6px (carry to Task 6); duplicated usePrefersReducedMotion; 12px vs 12.5px; seal may cover 2-line text on mobile (dev)
Task 5: review 1 — Important: duplicated usePrefersReducedMotion; focus ring outside 38px bar.
Ruling: minor 1 (design.md says hover/focus pause, code doesn't) fixed by implementing hover/focus pause (matches carousel rule) — Pronto item 6 requires docs = code — cost: small.
Ruling: minor 2 (fade-out 380ms then in; close collapses height with transition) fixed for fidelity — owner wants identical — transitions must vanish under reduced motion — cost: small.
Task 5: minor (deferred): icon button built over variant=link size=clear with overrides (fragile)
Task 5: minor (deferred → Task 14 e2e): fixed height only string-checked
Task 5: minor (deferred): Node DEP0205 module.register warning in test output (pre-existing)
Task 5: carry → Task 6: bar's 44px ::after hit area extends 6px into header row; sticky row must not paint over it (or e2e measure in 320px with smallTouchTargets root covering the header); bar scrolls away (not sticky), so prototype's "condensed collapses bar" is moot.
Task 5: fix round 1/5 (fable; commit 8a865ca) — awaiting re-review. Ruling: Fable fix commits carry Co-Authored-By Fable 5.1 (accurate attribution) — not rewriting history — cost: none
Task 5: fix round 1/5 (4 addressed, 1 new Important open — overflow-hidden clips 44px ::after hit area; commit 8a865ca)
Ruling: round 2 also fixes focus loss on close (focus to body) and touch-triggered mouseenter pausing — both a11y defects in this component — cost: small.
Task 5: fix round 2/5 (fable; commit 1ace98a) — awaiting re-review
Task 5: fix round 2/5 (2 addressed, 1 open — focus target may be invisible (burger md:hidden); commit 1ace98a)
Task 5: carry → Task 14 e2e: at 1440px close bar via keyboard, focus must not be on body
Task 5: fix round 3/5 (fable; commit 202ade4) — awaiting re-review
Task 5: fix round 3/5 (1 addressed, 0 open; commit 202ade4)
Task 5: minor (deferred): focusNextAfter returns unused boolean; opacity-0 focusables not skipped (none today)
Task 5: complete (commits 6d4c57a..202ade4, review clean)
Task 6: STOP — waiting owner approval to remove header.navItems (DB column drop in dev + test)
Task 6: owner approved navItems removal (dev+test DB) 2026-11-04T14:24:54-03:00
Ruling: Task 6 minimally adapts old MobileMenu to NavCategory[] (category links in the existing sheet) since navItems type disappears; Task 7 rewrites it fully — keeps tsc/knip green between tasks — cost: throwaway edit
Task 6: dispatched (base 202ade4, opus/high)
Task 6: implemented (998deea). Concerns: dev DB will prompt to drop header_nav_items (owner must accept interactively); mobile Entrar shown (owner approved in brainstorming — prototype hides <900px); WhatsApp/Favoritos example without seal; z-avisos 101; priceInBRL in cart populate; Lucide header icons ≈ prototype; badge pulse missing; one flaky run in category-icons int test.
Ruling: mobile "Entrar" stays visible — owner approved this header layout in brainstorming (☰ | logo | 👤 | 🛒) — cost: one class change.
Task 6: review 1 — spec ❌ (example seal missing on WhatsApp/Favoritos); Important: MiniCart.tsx outside guards (plan gap).
Ruling: plan gap — src/components/Cart/MiniCart.tsx joins GUARDED + BASE_FILES in this task — cost: none.
Ruling: fidelity — header icons (search, cart, user, whatsapp, heart, arrow, kbd) drawn from the prototype, and the cart badge pulse added (reduced-motion safe), same as Task 3's ruling — cost: small.
Ruling: flaky category-icons int run must be investigated now (Pronto: no flaky tests) — cost: time.
Owner accepted dev DB push (header_nav_items dropped, new header tables/enums created) 2026-11-04T15:11:09-03:00
Task 6: fix round 1/5 (fable; commits c259dd8..387c566) — awaiting re-review. Note for Task 16: hookTimeout 60s addresses roadmap stage-20 flaky note (getPayload 10s timeout) — update roadmap text.
Task 6: fix round 1/5 (10 addressed, 0 open; commits c259dd8..387c566)
Task 6: minor (deferred → final fix wave): cart badge pulses on every page load with a saved cart (0→N on async load); should pulse only on add
Task 6: minor (deferred): variant gallery item with unpopulated image → no thumbnail instead of first image
Task 6: minor (deferred): breakpoint lg(1024) vs prototype 900px — by design.md Layout 1 (Tailwind breakpoints only)
Task 6: complete (commits 202ade4..387c566, review clean)
Task 7: dispatched (base 387c566, opus/high)
Task 7: implemented (5b7d114). Concerns: Next dev fetch-cache (.next/dev/cache/fetch-cache) keeps stale header/categories across test-DB changes → carry to Task 14/15 (clear cache in webServer command or seed before cache); fidelity diffs: 44px submenu links, no per-item stagger, drawer expands all categories with submenus, socials dev-only; scroll-padding 122 vs real 123px (1px divider).
Task 7: review 1 — spec ✅, quality Approved; minors.
Ruling: owner order "erros → Fable refina" — minors 1,2,3,5 + scroll-padding 1px gap go to a Fable refinement round; DEP0205 warning deferred (pre-existing, Node) — cost: one round.
Task 7: fix round 1/5 (fable; commit 9b7537d) — awaiting re-review; header now 76px (matches prototype .header-main); extra bug fixed (click-pinned panel closing on mouse leave); Suspense placeholder 44px for drawer (CLS → Task 15)
Task 7: fix round 1/5 (5 addressed, 0 open; commit 9b7537d)
Task 7: minor (deferred): drawer nav named "Categorias" even when only Ajuda content present (rare)
Task 7: complete (commits 387c566..9b7537d, review clean)
Task 8: STOP — waiting owner approval to remove footer.navItems (DB drop in dev + test)
Task 8: owner approved footer navItems removal (dev+test DB) 2026-11-04T16:25:13-03:00
Task 8: dispatched (base 9b7537d, opus/high)
Task 8: BLOCKED — test-DB push asks create/rename (drop footer_nav_items + new enums/tables in the same push); nothing applied.
Ruling: two-phase push — commit A drops navItems only (minimal footer adaptation), boot Payload on test DB; commit B adds the new fields (create-only, no rename ambiguity) — avoids interactive prompt in the non-interactive test runs; dev DB still needs the owner (create + y) — cost: one extra commit.
Task 8: BLOCKED phase A — test DB data-loss prompt (footer_nav_items 4 rows). Ruling: owner's approval to remove footer navItems covers these rows; empty them via Payload Local API (updateGlobal footer navItems: []) on the TEST DB with the old schema, then the drop is prompt-free — cost if wrong: 4 test-DB rows of template menu (disposable).
Task 8: implemented (0699741..b51ddc5). Test DB footer navItems emptied via Local API then dropped. Dev DB pending owner pnpm dev (create + y). Fidelity diffs: h2 titles, no nav landmarks, 44px links, seal inline, SEO text without 85% opacity (contrast).
Owner ran dev DB push for footer (create + y) 2026-11-04T16:54:52-03:00
Task 8: review 1 — spec ✅; Important: footer DB test assumes empty shared global (will flake after Task 12 seeds test DB).
Ruling: same shared-state risk in tests/int/header-global.int.spec.ts (Task 4 deferred minor) fixed in this round — Task 12 seeds header too — cost: small.
Task 8: carry → Task 12: seed must save "Acompanhar pedido" → /find-order with isExample:false; footer full render axe/320/44px in Task 14 with seeded footer.
Task 8: fix round 1/5 (fable; commit fcd1479) — awaiting re-review
Task 8: minor (deferred → final fix wave): MegaMenu.tsx renders empty <li> for reference links whose page has no slug — reuse linkHref filter
Task 8: carry → Task 12: seed footer legal.madeWith must equal the field default text (footer test asserts default)
Task 8: fix round 1/5 (3 addressed, 0 open; commit fcd1479)
Task 8: carry → Task 12: seed must use the field defaults for footer legal.madeWith ("Feito com axé no Brasil") and header institutional.label ("Institucional"), or the global tests' default asserts break
Task 8: complete (commits 9b7537d..fcd1479, review clean)
Task 9: dispatched (base fcd1479, opus/high)
Task 9: implemented (1981dfe). Concerns: gap-secao 48px vs prototype 8/20px; RenderBlocks gap affects template pages; hero fade only jsdom-tested; hero links required in admin; gold "Ver destaques" vs design.md gold=purchase; Orixás afterDelete added.
Ruling: hero CTA stays gold — owner demanded identical to prototype and it is the only gold on the first screen; flag to owner in final report — cost: one variant swap.
Task 9: review 1 — spec ❌: hero primary CTA can point to a panel page instead of #mais-vendidos; gap-secao 48px vs prototype 8/20px (plan-mandated). Important: several new tests lack break-proof (Pronto 2).
Ruling: spacing follows the prototype (fidelity is the spec's authority over the plan's gap-secao): ~8px categories→hero, 20px hero→feature cards, prototype values for the rest; applied only to home blocks so template pages keep their my-16 — cost: spacing tweak.
Ruling: hero CTA shape stays rectangular (radius-controle) — owner decision 03/11/2026 (design-audit conflict #4: "Forma: retangular em toda a loja") — cost: none.
Ruling: single "a partir de" price helper (src/lib) used by FeatureCards now and ProductShowcase in Task 10 — avoids two rules for one product — cost: small.
Task 9: fix round 1/5 (fable; commit ac0d315) — awaiting re-review. Helper: src/lib/productPrice.ts fromPriceCents(product) (base price, published, enabled). Blocks of Tasks 10–11 must carry their own prototype margins (no uniform gap in RenderBlocks). Dev DB: hero primary_link_* columns dropped on next pnpm dev (empty, likely no prompt).
Task 9: fix round 1/5 (7 addressed, 0 open; commit ac0d315)
Task 9: minor (deferred → final fix wave): feature card for unpublished/disabled-price product still links and shows manual priceFromCents — hide price/card instead (Pronto 4)
Task 9: complete (commits fcd1479..ac0d315, review clean)
Task 10: dispatched (base ac0d315, opus/high)
Task 10: implemented (3a2d63f). Concerns: products hook revalidates only if published (admin create page bug otherwise); stock/sales up to 1h stale (webhook stock bypasses hooks; variant edits don't revalidate); tabs as native radios (max 4), example cards w/o cart buttons, seal per card; RenderBlocks async; e2e cleanup disableRevalidate; star icon → snapshots regenerated; single-theme e2e flaked once (not reproduced in 30 runs) → watch in Task 14.
Task 10: review 1 — spec ✅ (hook deviation accepted), quality Approved; minors.
Ruling: accept products hook revalidating only for published products — proven admin-create bug otherwise — cost: none.
Ruling: refinement round (Fable) for minors 1–5 + variants revalidation; webhook-driven stock changes NOT revalidated now (payment code; checkout re-validates stock server-side; stage 14 handles stock×drafts) — cost if wrong: showcase up to 1h stale after a sale.
Task 10: minor (deferred): loadShowcase loads all products + 30-day orders unpaginated (fine at current size)
Task 10: minor (deferred → stage 14 note): webhook stock changes don't revalidate showcase
Task 10: fix round 1/5 (fable; commit 042f197) — awaiting re-review. Note: duplicate id mais-vendidos with 2 showcases (documented).
Task 10: fix round 1/5 (6 addressed, 0 open; commit 042f197)
Task 10: minor (deferred → final fix wave): example card button shows full "Adicionar ao carrinho" below sm (real card shows "Adicionar") → 2 lines at 320px
Task 10: minor (deferred): scheduled unpublish jobs outside Next request could throw on revalidateTag (no use today)
Task 10: complete (commits ac0d315..042f197, review clean)
Task 11: dispatched (base 042f197, opus/high)
Task 11: implemented (a60e15e). Concerns: purposeCards no isProduction (no examples); newsletter light card, brown button (hero has the gold), no watermark; placeholder art solid dark (no gradients), 24px icons; editorial links required; seed notes (no defaults, labels without →, quotes without marks); snapshots refreshed (were stale since Task 10).
Task 11: review 1 — spec ✅, quality Approved; visual divergences + minors.
Ruling: fidelity (owner: identical) — radial gradients rebuilt from color tokens, large illustration glyphs (52–110px) via a dedicated illustration rule (documented exception to Ícones sizes: decorative art, not UI icons), heptagram watermark, gold sold bar gradient from tokens, newsletter pill (input+button side by side) with visible label above and error below — none violate WCAG — cost: refinement round.
Task 11: fix round 1/5 (fable; commit 720c3ed) — awaiting re-review. pnpm build fails: dev DB lacks stage-6 block tables → owner pnpm dev needed. New tokens arte-provisoria-escura/quente; link() optional option; Illustration component.
Owner ran pnpm dev on dev DB for block tables (no prompts) 2026-11-04T20:18:19-03:00
Task 11: fix round 1/5 (9 addressed, 0 open; commit 720c3ed)
Task 11: minor (deferred → final fix wave): illustration stroke doc says 1.3 = prototype's for all; prototype uses 1.4/1.3/1.2 — say "unified"; newsletter error ring 2.7:1 on dark (text error present); long comment line in Newsletter/Component.tsx
Task 11: complete (commits 042f197..720c3ed, review clean)
Task 12: STOP — ask owner how to seed dev DB (seedHome non-destructive vs full seed)
Task 12: owner approved FULL seed on dev DB (wipes dev data; after Task 12 review is clean) 2026-11-04T20:24:00-03:00
Task 12: dispatched (base 720c3ed, opus/high)
Task 12: implemented (cc815c1). Concerns: seedHome never revalidates (clear .next/dev/cache/fetch-cache after dev seed); test DB now seeded → /design-system snapshots change (Task 14); hero grid fix outside file list; example cards show package icon instead of category art; EXEMPLO seal covers part of announcement bar at 320px; home title includes store name.
Task 12: review 1 — spec ✅, quality Approved; minors + unrun test:net on changed full-seed path.
Ruling: refinement round (Fable): seed route revalidates after seed(); typed exampleMegaMenus; h1 fallback when home has no hero; example card category art; EXEMPLO seal not covering the announcement bar at 320px; run test:net to prove the full seed path — cost: one round.
Ruling: dev full seed will be triggered by the owner via the admin "dados de exemplo" button (seedHomeCli is test-DB-only by design) — cost: one owner click.
Task 12: carry → Task 14: wire tests/helpers/seedHomeCli.ts into playwright webServer; regenerate /design-system snapshots (test DB now seeded).
Task 12: fix round 1/5 (fable; commit 5bafc57) — awaiting re-review. Found+fixed: full seed failed deleting categories (header_mega_menus FK) — seed clears megaMenus and deletes pages first; cleanup.ts strips header submenus of deleted categories. test:net 15/15.
Task 12: fix round 1/5 (7 addressed, 0 open; commit 5bafc57)
Task 12: minor (deferred → final fix wave): ExampleProductCard `category in CATEGORY_ICONS` → Object.hasOwn; cleanup.ts drops submenu whose category isn't an object
Task 12: minor (deferred → Task 16 visual check): announcement bar text ~140px at 320px in dev with seal+buttons may clamp
Task 12: complete (commits 720c3ed..5bafc57, review clean)
Dev full seed: waiting owner click on admin seed button
Dev full seed done by owner; owner: 'aparentemente está tudo correto e bom' 2026-11-04T21:18:17-03:00
Task 13: dispatched (base 5bafc57, opus/high)
Task 13: implemented (57b5aed). Concerns: EmptyState as=h1 added; fixed packageOpen icon; Banner style only by color (no icon) — check design.md Acessibilidade 7; removed 8 @source inline lines from globals.css.
Task 13: review 1 — Important: Banner state only by color (Acessibilidade 7). Ruling: minors 1–3 included in the fix (log error, secondary home link, icon fitting 404/error via EmptyState icon prop) — cost: small.
Task 13: fix round 1/5 (fable; commit f42ada1) — awaiting re-review
Task 13: fix round 1/5 (4 addressed, 0 open; commit f42ada1)
Task 13: minor (deferred → final review): Banner label is sr-only (icon is the visual cue) — decide if a visible label is needed (Acessibilidade 7)
Task 13: complete (commits 5bafc57..f42ada1, review clean)
Task 14: dispatched (base f42ada1, opus/high)
Task 14: implemented (86ca90e). e2e 95/95 twice, 0 flaky. App fix: newsletter stacks below 18rem container (@2xs) — 320px field 41px wide. Long-text test via Local API + cache-control:no-cache. touch.ts focuses focus-only links. Concerns: bar text clamps at 320 (Task 16).
Task 14: review 1 — spec ✅, quality Approved; minors on flakiness risk.
Ruling: snapshot drift (info icon) came from Task 13 which didn't run e2e; regenerated here — accepted — cost: none.
Ruling: refinement round (Fable) for minors 1–4 — "no flaky" is a Pronto gate — cost: one round.
Task 14: fix round 1/5 (fable; commit 5ea6f62) — awaiting re-review; e2e 97/97, 0 flaky; touch sweep repeat-each 10/10
Task 14: fix round 1/5 (4 addressed, 0 open; commit 5ea6f62)
Task 14: minor (deferred → final review): home.e2e.spec.ts only loads via pnpm test:e2e (needs --import=tsx/esm); bare `playwright test` finds no tests
Task 14: complete (commits f42ada1..5ea6f62, review clean)
Task 15: dispatched (base 5ea6f62, opus/high)
Task 15: NEEDS_CONTEXT — perf budgets pass (LCP 2280/2284 ms, CLS 0.0003, INP 72/64 ms) without app changes; findLeftovers flags (1) Payload brand in src/utilities/mergeOpenGraph.ts OG metadata, (2) Next default English 404 text embedded in every page (two root layouts, no global not-found) — real bug: nested unmatched URLs show English 404.
Ruling: option A — fix both in Task 15 without loosening the test; prefer a stable Next 16 mechanism for the global 404 (check docs; experimental only if it's the documented way and verified to remove the text); if the text stays embedded after a correct fix, STOP with evidence — cost: extra scope (in spirit of stage 6's not-found work).
Task 15: note (→ roadmap stage 20): LCP margin ~220 ms; Inter font 344 kB shares bandwidth with CSS — consider subsetting.
Task 15: implemented (7af2774). perf 3/3 ×3 (LCP 2292/2268/2324, CLS 0.0003, INP 64/72/64); int 1444; e2e 101 0 flaky; check:launch 220→216. OG metadata store-branded; global 404 via experimental.globalNotFound + src/app/not-found.tsx.
Task 15: pre-existing defect found: in production /nao-existe (single segment via [slug] notFound()) renders client-only, no header, browser refetches in a loop (~66 errors/4s).
Ruling: the 404 loop is a production bug in the area stage 6 reworked (not-found) → fix it in this task's fix round with systematic debugging — cost: extra scope.
Task 15: review 1 — spec ✅, quality Approved; ⚠️ admin CSS in prod unverified; /nao-existe prod loop pre-existing → fixing per ruling.
Task 15: fix round 1/5 (fable; commit 244e74f) — root cause: /[slug] ISR cached notFound() with 404 status on the RSC response; Next 16.4 router treats non-2xx RSC as hard navigation → reload loop. Fix: dynamic='force-dynamic' on [slug] (home stays static). Admin store CSS removed; admin still downloads Inter+Lora (426 kB) via global-not-found chunk — regression from 7af2774, still open. CMS pages other than home lost ISR.
Task 15: fix round 1/5 (3 addressed, 1 open — admin preloads store fonts; commit 244e74f). Ruling: round 2 = reviewer's option 1 (own CSS module importing globals.css + local fonts with preload:false in global-not-found), fallback option 2 (system font on the rare global 404); never touch (app)/fonts.ts preload — cost: tiny visual diff on /a/b/c if fallback.
Task 15: fix round 2/5 (fable; commit 8747bb9) — admin font manifest [Inter,Lora]→[]; touch flaky root cause (reduced-motion 0.01ms transitions on skip link) fixed in touch.ts, 20/20; perf LCP 2292/2324, INP 72/88; e2e 101 0 flaky — awaiting re-review
Task 15: fix round 2/5 (7 addressed, 0 open; commit 8747bb9)
Task 15: minor (deferred → final fix wave): admin-assets prod test checks only exact home asset names; also assert no /InterVariable|Lora_wght/ requests and no CSS from the global-404 chunk on /admin
Task 15: complete (commits 5ea6f62..8747bb9, review clean)
Task 16: dispatched (base 8747bb9, opus/high)
Task 16: implemented (5b00916) — all Pronto gates pass (lint 0 err, tsc, int 1452, net 15, e2e 101 0 flaky, perf 5/5 LCP 2296, contrast 54, knip, build). check:launch 216 (expected). Screens in ~/Downloads/etapa-6-screens (9 files).
Task 16: concerns → final fix wave: docs/claude-tools.md lacks pyright-lsp (installed, disabled) and cc-plugin-you-should-know@builtin (enabled) — document actual state only; Favoritos example button links to '#' (design.md Componentes 15 forbids).
Task 16: complete (commits 8747bb9..5b00916; docs-only, gates evidence in report)
Final review: dispatched (60b04d5..5b00916, fable/high)
Final review: Fable failed — rate limit (429 'Fable limit'). Ruling: run final review on opus/high (owner's rule: opus for everything, fable for fixes) — fix wave needs Fable → ask owner if limit persists.
Final review: done (opus) — With fixes. Important: (1) header example data shipped in RSC payload to HeaderClient (filtered client-side) + perf test passed on stale .next/cache/fetch-cache; (2) deleting a category referenced by header megaMenus → NOT NULL violation.
Owner chose option 2: final fix wave on opus/high (Fable limit reached) $(date -Is)
Final fix wave: dispatched (base 5b00916, opus/high)
Final fix wave: done (25928c6..51a26a0) — all gates pass (int 1465, e2e 101/0 flaky, perf LCP 2320/2296 INP 80/72, net 15, build). No dev DB push needed (beforeDelete hook, no schema change). Awaiting scoped re-review.
Final fix wave re-review: 14 addressed; NEW Important — categories beforeDelete hook races on bulk delete (deleteOperation runs docs.map async; each hook read-modify-writes header) → lost writes → NOT NULL failure. Residual → owner decision (no second fix wave per process).
Owner: fix bulk-delete race now (recommended option: nullable column + form validate) 2026-11-05T02:00:39-03:00
Residual fix: done (5b06482) — int 1469, e2e 101/0 flaky, build ok; column nullable + validate; hook removed. Concern: orphan submenu after category delete blocks next header save until owner fixes the row. Awaiting scoped re-review.
Residual fix: re-review clean (1 addressed, 0 open; commit 5b06482). Stage 6 execution complete. Next: owner dev DB push (NOT NULL→NULL) + branch decision.
