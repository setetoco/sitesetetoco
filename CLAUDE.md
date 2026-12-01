# Project: online store (Umbanda/Candomblé religious products)

Brazilian e-commerce store. Only Brazil, prices in BRL, physical inventory.

## Before building anything

- Scope: read `docs/escopo.md`. Build only items from "1ª venda". Never build items from "Depois da 1ª venda".
- Stack: read `docs/stack.md`. Do not add or replace tools without asking.
- Claude Code tools (plugins, skills, MCPs): read `docs/claude-tools.md`. Do not install, enable, disable or replace them without asking.
- Roadmap: read `docs/roadmap.md`. Work only on the current stage (first one not marked ✅).
- Design: read `docs/design.md` before any visual, UI or customer-facing text work.

## Project rules

- All customer-facing text in Brazilian Portuguese. Money in BRL (R$ 1.234,56).
- Payments: Mercado Pago only, through the ecommerce plugin's PaymentAdapter (`src/payments/mercadopago/`). Orders are created only by the webhook; the browser never confirms a payment. Amounts are always recalculated on the server from the database.
- Secrets live in `.env`. Never print, log or commit their values.

## Commands

- `pnpm dev` — run locally (admin at http://localhost:3000/admin)
- `pnpm lint` / `pnpm lint:fix` — ESLint
- `pnpm exec tsc --noEmit` — type check
- `pnpm test:int` — unit/integration tests (Vitest), no third-party network
- `pnpm test:net` — tests that use the internet (Mercado Pago sandbox, Cloudinary, media, Melhor Envio sandbox, ViaCEP)
- `pnpm test:e2e` — end-to-end tests (Playwright); starts a fake shipping server (Melhor Envio and ViaCEP) on port 3999, so ports 3000 and 3999 must be free
- `pnpm test:perf` — home, category and product page speed budgets (LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms on a slow phone; the product page uploads one real photo to the Cloudinary test folder per run, so it needs the internet), no example content, and the store 404 (also missing and draft product), the product for sale with 200 + admin assets, the checkout pages with `Cache-Control: no-store`, on a production build (`next build` + `next start`, test database); port 3000 must be free
- `pnpm contrast` — contrast gate (WCAG pairs from `tokens.css` + focus ring); run after changing any color token
- `pnpm brand` — regenerate logo and favicon from `src/lib/brand.ts` and the tokens
- `pnpm check:launch` — fails while any leftover from the Payload example exists (Stripe, Payload brand, US data, English text); run before launch, never part of `test:int`
- `pnpm generate:types` — run after changing collections or globals
- `pnpm generate:importmap` — run after adding custom admin components
- Tests use the test database from `.env.test` (local Postgres `sitesetetoco_test`), never the dev database (`sitesetetoco_dev`). Neon is for production only (see `docs/stack.md`).

## Pronto (toda etapa)

1. Passam: `pnpm lint` (0 erros), tsc, `test:int`, `test:net`, `test:e2e` e `test:perf` sem nenhum teste instável, `pnpm contrast`, `pnpm exec knip` e `pnpm build`.
2. Teste antes do código; todo teste novo é provado quebrando o código de propósito (e a quebra é desfeita).
3. Telas tocadas: axe sem violações, toque ≥ 44 px e sem rolagem lateral em 320 px.
4. Texto para o cliente segue as "Project rules" e o `docs/design.md`; nada inventado (avaliações, números, escassez).
5. Dependência nova: publicada há 7+ dias e registrada no `docs/stack.md`.
6. `docs/roadmap.md`, `docs/stack.md` e `docs/design.md` batem com o código; `docs/claude-tools.md` bate com as ferramentas instaladas.
7. Revisor independente (subagente sem o contexto da sessão) revisa só o que a etapa criou ou mudou e o que isso afeta; o que ele achar é corrigido antes do commit.
8. Pagamento ou segurança: `/code-review` antes do commit.
9. Mudança visual: screenshots em 1440 e 320 px salvos em `~/Downloads`.
10. Foco na 1ª venda (ver "Before building anything"): se o trabalho crescer além do pedido, parar e avisar.

# Claude Code

This project uses the Payload CMS skill at `.claude/skills/payload/`.
Start with `.claude/skills/payload/SKILL.md` for a quick reference, then see `.claude/skills/payload/reference/` for detailed docs.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
