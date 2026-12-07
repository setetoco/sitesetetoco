# Project: online store (Umbanda/Candomblé religious products)

Brazilian e-commerce store. Only Brazil, prices in BRL, physical inventory.

## Before building anything

- Scope: read `docs/escopo.md`. Build only items from "1ª venda". Never build items from "Depois da 1ª venda".
- Stack: read `docs/stack.md`. Do not add or replace tools without asking.
- Claude Code tools (plugins, skills, MCPs): read `docs/claude-tools.md`. Do not install, enable, disable or replace them without asking. For each planned task and each subagent prompt, choose the tools from its "Quando usar cada ferramenta" table and show the owner what goes in and what stays out, with a one-line reason for each (in a prompt, that is its Ferramentas section). Showing the tools is not asking for approval, but the subagent prompt itself needs the owner's OK before it is dispatched; a prompt edited after the OK is shown again.
- Roadmap: read `docs/roadmap.md`. Work only on the current stage (first one not marked ✅).
- Design: read `docs/design.md` before any visual, UI or customer-facing text work.

## Project rules

- All customer-facing text in Brazilian Portuguese. Money in BRL (R$ 1.234,56).
- Payments: Mercado Pago only, through the ecommerce plugin's PaymentAdapter (`src/payments/mercadopago/`). Orders are created only on the server, from the payment read back from Mercado Pago (`settlePayment`): by the webhook, by reconciliation in `/checkout/estado` and in a new `initiate` for the same cart, or in `/checkout/pix-aberto` when the stale Pix it cancels was already paid; the browser never confirms a payment. Amounts are always recalculated on the server from the database.
- Secrets live in `.env`. Never print, log or commit their values.

## Where things live

- `src/app/(app)/` — the store: home, `shop`, `categoria`, `produto`, `busca`, `carrinho`, `checkout` and the customer account; `tokens.css` holds the design tokens
- `src/app/(payload)/` — the Payload admin and API
- `src/collections/`, `src/globals/`, `src/fields/`, `src/access/` — the Payload data model and its access rules
- `src/payments/mercadopago/` — the Mercado Pago adapter, webhook and amount. Payment rules also live in `src/lib/payment.ts`, `src/lib/checkout/`, `src/app/(app)/checkout/*/route.ts` and `src/plugins/index.ts`: a change there is a payment change too
- `src/components/` — UI; shared pieces in `store/` and `ui/`
- `src/lib/` — business rules (cart, checkout, shipping, search, catalog)
- `tests/` — `int`, `net`, `e2e` and `perf`; `scripts/` — `brand`, `contrast`, `launch` and one-off `backfill-*.ts` data scripts

## Commands

- `pnpm dev` — run locally (admin at http://localhost:3000/admin)
- `pnpm build` — production build
- `pnpm lint` / `pnpm lint:fix` — ESLint
- `pnpm exec tsc --noEmit` — type check
- `pnpm exec knip` — unused files, exports and dependencies
- `pnpm test:int` — unit/integration tests (Vitest), no third-party network
- `pnpm test:net` — tests that use the internet (Mercado Pago sandbox, Cloudinary, media, Melhor Envio sandbox, ViaCEP)
- `pnpm test:e2e` — end-to-end tests (Playwright); starts a fake shipping server (Melhor Envio and ViaCEP) on port 3999, so ports 3000 and 3999 must be free
- `pnpm test:perf` — speed budgets and response checks on a production build (`next build` + `next start`, test database); port 3000 must be free, and it needs the internet (the product page uploads one real photo to the Cloudinary test folder per run)
  - budgets for the home, category and product pages: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms on a slow phone
  - checks: no example content; the store 404 (also missing and draft product); the product for sale with 200 + admin assets; the checkout pages with `Cache-Control: no-store`
- `pnpm contrast` — contrast gate (WCAG pairs from `tokens.css` + focus ring); run after changing any color token
- `pnpm brand` — regenerate logo and favicon from `src/lib/brand.ts` and the tokens
- `pnpm check:launch` — fails while any leftover from the Payload example exists (Stripe, Payload brand, US data, English text); run before launch, never part of `test:int`
- `pnpm generate:types` — run after changing collections or globals
- `pnpm generate:importmap` — run after adding custom admin components
- Tests use the test database from `.env.test` (local Postgres `sitesetetoco_test`), never the dev database (`sitesetetoco_dev`). Neon is for production only (see `docs/stack.md`).

## Gotchas

- The Mercado Pago plugin's hook blocks reading the environment files (the Read tool and shell readers such as `cat`, `grep` and `sed`). The rule stands even with the plugin off: never read their values. To diagnose a credential, run a script that prints only its prefix and length. In prompts and logs, write "arquivo de ambiente local" instead of the file name.
- Before `test:e2e` or `test:perf`, ports 3000 and 3999 must be free (`ss -ltnp`). A server you or your test left running: stop it by PID. Anything else (e.g. the owner's `pnpm dev`): stop and ask the owner.
- `pnpm dev` and the e2e tests share `.next/dev/cache`: a dev store that looks empty after an e2e run is showing the test cache. First request `/busca/sugestoes?q=ogun` and `/shop` with `curl -H 'cache-control: no-cache'`; if that fails, delete `.next/dev/cache/fetch-cache` and restart, but only a server you started or with the owner's OK.
- Do not run tsc, lint or knip while an e2e run is in progress: the load makes tests flaky.
- Type errors shown by the editor (LSP) can be stale while subagents work: confirm with `pnpm exec tsc --noEmit`.

## Pronto (toda etapa)

1. Passam: `pnpm lint` (0 erros), tsc, `test:int`, `test:net`, `test:e2e` e `test:perf` sem nenhum teste instável, `pnpm contrast`, `pnpm exec knip` e `pnpm build`.
2. Teste antes do código; todo teste novo é provado quebrando o código de propósito (e a quebra é desfeita).
3. Telas tocadas: axe sem violações, toque ≥ 44 px e sem rolagem lateral em 320 px.
4. Texto para o cliente segue as "Project rules" e o `docs/design.md`; nada inventado (avaliações, números, escassez).
5. Dependência nova: publicada há 7+ dias e registrada no `docs/stack.md`.
6. `docs/roadmap.md`, `docs/stack.md` e `docs/design.md` batem com o código; `docs/claude-tools.md` bate com as ferramentas instaladas.
7. Revisor independente (subagente sem o contexto da sessão) revisa só o que a etapa criou ou mudou e o que isso afeta; achado grave ou de segurança vai ao dono antes de corrigir; Critical e Important são corrigidos na hora; os Minor vão para o lote do fim da etapa, triado e corrigido antes do merge.
8. Pagamento ou segurança: `/code-review` antes do commit (em pagamento, junto com o `/mp-review`).
9. Mudança visual: screenshots em 1440 e 320 px salvos em `~/Downloads`.
10. Foco na 1ª venda (ver "Before building anything"): se o trabalho crescer além do pedido, parar e avisar.

## Payload skill

This project uses the Payload CMS skill at `.claude/skills/payload/`.
Start with `.claude/skills/payload/SKILL.md` for a quick reference, then see `.claude/skills/payload/reference/` for detailed docs.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
