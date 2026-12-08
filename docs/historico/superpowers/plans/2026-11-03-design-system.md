# Design System (Etapa 4) Implementation Plan

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

> **Executado:** etapa 4 fechada (commits `4875599` a `967aa09`) e revista na auditoria final. Registro histórico: `[x]` = feito; `[ ]` = não feito, com o motivo ao lado. Onde a execução divergiu do plano, a linha diz o que ficou. Regras atuais: `docs/design.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Tokens, fontes, marca, componentes base e página `/design-system` da loja, com gate de contraste e testes de acessibilidade, sem reconstruir páginas (etapas 6–13).

**Architecture:** Tokens num arquivo próprio `src/app/(app)/tokens.css` (só `@theme`), importado por `globals.css`; o gate de contraste lê esse arquivo. As variáveis do shadcn (`--primary`, `--background`…) viram ponte para os tokens, sem cor solta. Componentes novos em `src/components/store/` sobre primitivos shadcn/Radix; `src/components/ui/*` do template mantém a API, mas o visual passou aos tokens (sem opacidade em indisponível, sombras de token, botão padrão com 44 px).

**Tech Stack:** Next.js 16.4 · Tailwind 4.1 (`@theme`) · shadcn/ui · next/font/local · Vitest 4 · Playwright 1.63 + `@axe-core/playwright` (dependência nova, pedida pelo dono).

**Spec:** pedido do dono (etapa 4) + `docs/design.md` + `docs/design/referencia/tokens-antigo.css` (removido no commit `dfd4e84`; só no histórico do git).

## Global Constraints

- Texto para o cliente em PT-BR; dinheiro `R$ 1.234,56`.
- Cor, raio, sombra e tipografia só por token; token pelo papel. Onde o CSS não chega, o valor sai do token por gerador (`pnpm brand`: favicon, logo e `themeColor.generated.ts`).
- Tema único (sem modo escuro) — depende da decisão D1.
- Fontes self-host (texto e título; hoje Inter e Lora); preço com `tabular-nums`.
- Contraste: texto ≥ 4,5:1; borda/ícone/foco ≥ 3:1. Mudou token → `pnpm contrast`.
- 320 px sem rolagem lateral. Alvo de toque ≥ 44×44 px (o plano dizia 24; ficou 44, como o `design.md` e o e2e). Foco visível (token `foco`).
- Nada de dado fictício (avaliações, números, WhatsApp do protótipo).
- `/design-system` só em desenvolvimento (`notFound()` em produção).
- Não reconstruir header, footer nem páginas.
- Decisões em aberto (D1–D6) não são tomadas pelo executor: seguir o que o dono escolher.

## Review Focus

1. Classes do template que dependem do namespace padrão do Tailwind (`text-white`, `bg-black`, `neutral-*`, `rounded-lg`, `shadow-xs`) somem se o reset de namespace entrar → páginas atuais perdem cor. Teste: e2e existente `frontend.e2e.spec.ts` continua passando (Task 2).
2. `/design-system` acessível em produção. Teste: unit da guarda `isDesignSystemEnabled()` (Task 7).
3. Preço com centavos: `formatBRL(0)`, `formatBRL(123456)`, negativo não esperado. Teste na Task 6.
4. Seletor de quantidade nos limites (mín. 1, máx. = estoque) por teclado e botão. Teste na Task 6.
5. Hex/oklch/rgb solto em arquivo novo. Teste-guarda na Task 2.

---

### Task 1: Auditoria dos protótipos

**Files:**
- Create: `docs/design-audit.md`
- Temp: `<scratchpad>/audit-<pagina>.md` (1 por subagente)

- [x] **Step 1:** Disparar 6 subagentes em paralelo (1 por HTML de `docs/prototypes/`). Cada um lê o arquivo inteiro + `docs/design.md` + `tokens-antigo.css` e devolve: erros de HTML/JS · acessibilidade (WCAG 2.2 AA) · performance · textos com risco (seção "Bloqueia publicação") · tabela "valor do protótipo × token antigo" (cor, raio, sombra, fonte, tamanho) · requisitos de comportamento. Ignorar o que o dono já sabe: avaliações/números inventados, "6x" × "3x" sem juros, cupons diferentes, "troca em 30 dias". Em `produto.html`, `.anot` = requisito de comportamento.
- [x] **Step 2:** Juntar em `docs/design-audit.md` (curto): 1 seção por página (máx. ~10 itens) + "Diferenças entre páginas" + "Conflitos de valores com tokens-antigo" (cada um com recomendação, sem decidir).
- [x] **Step 3:** Mostrar ao dono os conflitos de valores (vira D6) antes da Task 2.

### Task 2: Tokens no app + ponte shadcn

**Files:**
- Create: `src/app/(app)/tokens.css` (bloco `@theme` + `@theme inline` de fontes + `:root` de duração + guarda reduced-motion + `@layer base` + `@utility` de `tokens-antigo.css`, sem `@import 'tailwindcss'`)
- Modify: `src/app/(app)/globals.css` (import de `tokens.css`; `:root` shadcn → `var(--color-…)`; remove bloco `[data-theme='dark']` se D1 = remover)
- Create: `tests/int/no-hardcoded-color.int.spec.ts`

**Interfaces:**
- Produces: utilitários `bg-superficie-base`, `text-texto-primario`, `bg-acao-destaque-forte`, `font-texto`, `font-display`, `rounded-controle` etc. Ponte: `--primary: var(--color-acao-primaria)`, `--primary-foreground: var(--color-texto-sobre-acao)`, `--background: var(--color-superficie-base)`, `--foreground: var(--color-texto-primario)`, `--card: var(--color-superficie-cartao)`, `--muted-foreground: var(--color-texto-secundario)`, `--border: var(--color-borda-padrao)`, `--input: var(--color-borda-enfase)`, `--ring: var(--color-foco)`, `--destructive: var(--color-feedback-erro-texto)`, `--accent: var(--color-superficie-elevada)`.

- [x] **Step 1: teste-guarda que falha** — `no-hardcoded-color.int.spec.ts`: lê `globals.css` e todo arquivo em `src/components/store/**`, `src/components/brand/**`, `src/app/(app)/design-system/**`; espera zero ocorrências de `/#[0-9a-f]{3,8}\b|oklch\(|rgba?\(|hsla?\(/i` e de classes de cor padrão (`/\b(bg|text|border|ring|fill|stroke)-(white|black|neutral|gray|slate|zinc|red|green|blue)\b/`).
- [x] **Step 2:** rodar `pnpm test:int -- no-hardcoded-color` → FAIL (globals.css tem oklch).
- [x] **Step 3:** criar `tokens.css`, aplicar ponte e reset de namespace conforme D2.
- [x] **Step 4:** `pnpm test:int` PASS · `pnpm dev` e conferir `/` e `/shop` sem página quebrada · `pnpm test:e2e -- frontend` PASS.

### Task 3: Gate de contraste no CSS real

**Files:**
- Modify: `scripts/contrast/tokens.ts` (`TOKENS_PATH = 'src/app/(app)/tokens.css'`; comentários que citam `globals.css`)
- Modify: `scripts/contrast/brand-assets.test.ts` (ler `src/app/(app)/layout.tsx`; `themeColor` vem de `export const viewport`)
- Modify: `package.json` (`"contrast": "node scripts/contrast/run.ts"`)
- Modify: `vitest.config.mts` (`include: ['tests/int/**/*.int.spec.ts', 'scripts/contrast/**/*.test.ts']`)

- [x] **Step 1:** ajustar `include` e rodar `pnpm test:int` → `brand-assets` FAIL (layout sem `themeColor`), gate/tokens/wcag PASS.
- [x] **Step 2:** `pnpm contrast` → todos os pares aprovados, exit 0.
- [ ] **Step 3:** teste de regressão do caminho (`TOKENS_PATH aponta para o CSS do app`). Não feito como teste próprio: se o caminho quebrar, `pnpm contrast` e `readRepoColorTokens` falham com "não encontrado".
- [x] (brand-assets fica verde na Task 4.)

### Task 4: Fontes, logo e favicon

**Files:**
- Create: `src/app/(app)/fonts.ts` — `fonteTexto = localFont({ src: '../../fonts/InterVariable-4.1.woff2', variable: '--fonte-texto', display: 'swap' })`, `fonteTitulo = localFont({ src: '../../fonts/Lora-wght-3.021.woff2', variable: '--fonte-titulo', display: 'swap' })` (nomes neutros desde a auditoria final) (conferir API em `node_modules/next/dist/docs/` e context7)
- Modify: `src/app/(app)/layout.tsx` — trocar Geist por `fonteTexto.variable fonteTitulo.variable`; `export const viewport = { themeColor: THEME_COLOR }` (de `themeColor.generated.ts`, gerado do token `superficie-base`); `metadata.icons = { icon: '/icon.svg' }`; remover `<link>` para `/favicon.svg` e `/favicon.ico` (inexistente/template); remover `InitTheme` se D1 = remover
- Create: `src/components/brand/LogoMark.tsx` — `LogoMark({ className, title? }: { className?: string; title?: string })`: SVG viewBox 32, `stroke="currentColor"`, `stroke-width 1.5`, path do heptagrama; `aria-hidden` sem `title`
- Create: `src/components/brand/Logo.tsx` — `Logo({ className, tone }: { className?: string; tone?: 'default' | 'inverse' })`: `LogoMark` + nome em `font-display` + tagline, textos de `brand`
- [ ] Trocar o logo do Payload no cabeçalho e no rodapé pelo `src/components/brand/Logo.tsx`. Não feito: eles ainda usam `src/components/icons/logo.tsx`; a troca está na etapa 6 do `docs/roadmap.md`.
- Test: `tests/int/brand-logo.int.spec.tsx` (render: texto do nome e tagline presentes; svg `aria-hidden="true"`; path igual ao de `public/icon.svg`)
- Remove: dependência `geist` (D5)

- [x] **Step 1:** teste do logo FAIL → implementar → PASS.
- [x] **Step 2:** `pnpm test:int` → `brand-assets` PASS.
- [x] **Step 3:** `pnpm dev`: DevTools mostra `--fonte-texto`/`--fonte-titulo` no `<html>` e zero request a CDN de fonte.

### Task 5: Configuração única da marca

**Files:**
- Create: `src/lib/brand.ts`
- Test: `tests/int/brand.int.spec.ts`

**Interfaces:**
- Produces: `export const brand = { name: 'Loja 7 Toco', shortName: '7 Toco', tagline: 'artigos de umbanda', positioning: 'Confiança e clareza para a sua prática de Umbanda.', whatsapp: null as string | null } as const` · `whatsappUrl(): string | null` (null quando sem número; formato `https://wa.me/55…`).

- [x] **Step 1:** testes: `whatsappUrl()` = null com `whatsapp: null`; com `'11999990000'` → `'https://wa.me/5511999990000'` (testar a função pura `buildWhatsappUrl(phone)`).
- [x] **Step 2:** implementar; trocar textos de marca soltos que esta etapa cria (Logo, metadata `title`) para `brand`.
- [x] **Step 3:** `grep -rn "7 Toco" src` → só `src/lib/brand.ts`.

### Task 6: Componentes base (`src/components/store/`)

Pasta nova; usar primitivos shadcn (`Slot`, `cva`, `Label`) e `pnpm dlx shadcn@latest add badge` (corrigir `components.json` antes: `tailwind.config` vazio para v4, `css` correto, `utils: "@/utilities/cn"`). frontend-design só para composição/espaçamento.

**Files / Interfaces:**
- Botão: ficou um só, `src/components/ui/button.tsx` (não `store/Button.tsx`) — `Button({ variant: 'primary' | 'highlight' | 'secondary' | 'link', size: 'md' | 'lg', asChild?, pending?, ...button })`. Após D3 sobrou só `highlight` = `acao-destaque-forte`. Altura mín. 44 px (`min-h-11`). Sem `disabled` durante envio: prop `pending` → `aria-disabled="true"` + indicador inline.
- `Badge.tsx` — `Badge({ tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' })` com pares `feedback-*`; sempre texto.
- `src/lib/locale.ts` + `formatBRL(cents: number): string` (Intl pt-BR BRL); `Price.tsx` — `Price({ cents, as? })` com `tabular-nums`.
- `ProductCard.tsx` — `ProductCard({ name, href, image?: { src, alt, width, height }, cents, badge? })`; imagem 1:1; falha/ausente → `superficie-elevada` + ícone neutro + nome. Sem avaliação. Ficou: foto por `StoreImage` (`src` ou `publicId` + `fallbackLabel`), sem `badge` livre (selo só da disponibilidade).
- `Field.tsx` — `Field({ id, label, error?, hint?, ...input })`: rótulo visível acima, erro com ícone + texto, `aria-invalid`, `aria-describedby`.
- `QuantitySelector.tsx` — `QuantitySelector({ value, min = 1, max, onChange, label })`: `−` `[n]` `+`, botões com rótulo PT-BR ("Diminuir quantidade"/"Aumentar quantidade"), limites travam com `aria-disabled`.
- `Chip.tsx` — `Chip({ selected?, onClick | href })`: `aria-pressed`; selecionado por espessura + texto, não só cor.
- `SectionTitle.tsx` — `SectionTitle({ as = 'h2', eyebrow?, children })` em `font-display`.
- `SecurityNotice.tsx` — `SecurityNotice({ title = 'Aviso de segurança', children })`: `role="note"`, par `feedback-aviso-*`, ícone `aria-hidden`. Texto padrão conforme D4.

- [x] **Step 1: testes que falham** (`tests/int/store-components.int.spec.tsx`):
  - `formatBRL(123456)` → `'R$ 1.234,56'` (normalizar NBSP); `formatBRL(0)` → `'R$ 0,00'`.
  - `Field` com `error="Informe um CEP válido (8 números)."` → input `aria-invalid="true"` e `aria-describedby` aponta para o id do erro.
  - `QuantitySelector` `value=1 min=1` → "Diminuir quantidade" com `aria-disabled="true"`; clique em "Aumentar" → `onChange(2)`; `value=max` → "Aumentar" `aria-disabled`.
  - `Chip selected` → `aria-pressed="true"`.
  - `Button pending` → `aria-disabled="true"` e sem atributo `disabled`.
  - `ProductCard` sem imagem → mostra nome e não renderiza `<img>`.
- [x] **Step 2:** rodar → FAIL. **Step 3:** implementar. **Step 4:** PASS + `no-hardcoded-color` PASS.

### Task 7: Página `/design-system` (só dev)

**Files:**
- Create: `src/app/(app)/design-system/page.tsx` (+ `isDesignSystemEnabled()` em `src/app/(app)/design-system/enabled.ts`: `process.env.NODE_ENV !== 'production'`)
- Test: `tests/int/design-system-enabled.int.spec.ts`

- [x] **Step 1:** teste da guarda (production → false; development → true) FAIL → implementar → PASS.
- [x] **Step 2:** página com: amostras de cor por papel (nome do token + texto de exemplo), escala tipográfica, raios, sombras, logo (claro e inverso) e todos os componentes da Task 6 com estados (erro, selecionado, pending, sem imagem). Bloco "Escolha do CTA" (usado na decisão D3; depois dela a página mostra só o `highlight`). `robots: noindex`. Link "Ir para o conteúdo" + `<main id="conteudo" tabIndex={-1}>`.

### Task 8: Testes e2e de acessibilidade e reflow

**Files:**
- Create: `tests/e2e/design-system.e2e.spec.ts`
- Modify: `package.json` (devDep `@axe-core/playwright`)

- [x] **Step 1:** testes: `axe sem violações` — `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze()` → `violations` = `[]`; `reflow 320px` — viewport 320×800, `document.documentElement.scrollWidth <= 320`.
- [x] **Step 2:** `pnpm test:e2e -- design-system` → PASS (corrigir componentes, nunca afrouxar regra).
- [x] **Step 3:** screenshots full-page em 1440 e 320 (`<scratchpad>/ds-desktop.png`, `ds-320.png`) e conferir visualmente.

### Task 9: Verificação final e entrega

- [x] `pnpm lint` · `pnpm exec tsc --noEmit` · `pnpm test:int` · `pnpm test:e2e` · `pnpm contrast` — todos verdes, com saída real.
- [x] Atualizar `docs/design.md` (caminho do gate → `pnpm contrast`, tokens em `src/app/(app)/tokens.css`) e marcar ✅ na etapa 4 do `docs/roadmap.md`.
- [x] Commits `4875599`…`967aa09` + push (não foi único: a auditoria final veio depois).
