# Dependências

> Objetivo: cada pacote do `package.json`, para que serve, e as regras para instalar e atualizar. · Ler antes de: instalar, atualizar ou remover pacote. · Fonte de verdade de: pacotes, idade mínima das versões, override e patch.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

Pacote novo entra nesta tabela no mesmo commit. A escolha de uma ferramenta nova segue a [stack](stack.md).

## Idade mínima das versões

- A loja não tem regra própria: a de 7 dias saiu em 23/12/2026, por decisão do dono (D-0079). Vale a proteção de fábrica do pnpm: ele prefere versão publicada há 1 dia ou mais, inclusive nas dependências das dependências, mas aceita uma mais nova se nenhuma outra servir.
- Antes de atualizar ou instalar, ver no registro a data da versão. Versão maliciosa costuma ser retirada nos primeiros dias: se for de poucos dias, dizer isso ao pedir o OK do dono.
- `minimumReleaseAgeExclude` no `pnpm-workspace.yaml` depois de um `pnpm install`: foi o pnpm que escreveu, porque aceitou uma versão com menos de 1 dia. Não vai para commit sem OK do dono. Sem a lista, o `--frozen-lockfile` da CI recusa a versão até ela completar 1 dia (no computador que a instalou pode passar, por causa do cache): esperar, ou pedir o OK.
- Nunca `--ignore-workspace`: ele ignora o `pnpm-workspace.yaml` inteiro, com os `overrides`, o patch e a lista de quem pode rodar script. Instalar sempre com `pnpm install`.

## Configuração do pnpm

| Onde | O quê | Situação |
| --- | --- | --- |
| `pnpm-workspace.yaml` | `allowBuilds`: `esbuild`, `sharp`, `unrs-resolver`, `workerd` podem rodar script de instalação | Em vigor. Pacote fora da lista não roda script |
| `pnpm-workspace.yaml` | `overrides`: `dompurify` 3.5.1, `ws` 8.23.3 | Em vigor (abaixo) |
| `pnpm-workspace.yaml` | `patchedDependencies`: patch do plugin de e-commerce | Em vigor (abaixo) |
| `package.json` → `packageManager` | `pnpm@12.29.0` | Em vigor ([ADR 0002](../10-decisoes/adr/0002-fixar-versao-do-pnpm.md)) |

Toda configuração do pnpm fica no `pnpm-workspace.yaml`: desde o pnpm 11 ele não lê o campo `pnpm` do `package.json` e, do `.npmrc`, só registro e login. Não há `.npmrc`.

## Override

`dompurify` não é dependência direta: vem do editor de código do painel (`@payloadcms/ui` → `@monaco-editor/react` → `monaco-editor`). Fixado na 3.5.1 (alertas GHSA de `SAFE_FOR_TEMPLATES`, corrigidos na 3.4.18 e na 3.5.0). `ws` vem do próprio `payload` (pede `^8.16.0`); fixado na 8.23.3 (alerta de memória sem teto na resposta ao ping, corrigido na 8.23.0). Tirar cada override quando o Payload trouxer sozinho a versão corrigida. Conferido em 23/12/2026, no Payload 3.97.0: o `monaco-editor` ainda pede o `dompurify` 3.4.15 e o `payload` ainda aceita `ws` `^8.16.0`; os dois ficam.

Ficam alertas sem override quando a versão corrigida é de outra versão maior que o pacote pai não aceita: `happy-dom` (do `@lexical/headless` do editor, que pede `^20.9.0`; corrigido na 21) e `esbuild` 0.18 (do `drizzle-kit`). Esses e os de ferramenta de desenvolvimento, com o risco de cada um, estão na P-1710.

## Patch

`patches/@payloadcms__plugin-ecommerce@3.97.0.patch`, registrado em `patchedDependencies` no `pnpm-workspace.yaml`:

1. O `refreshCart()` do provider React passa a mandar o segredo do convidado (até o 3.97.0 ele relê o carrinho sem o segredo, o servidor recusa e a função lança).
2. O segredo do convidado vai no cabeçalho `X-Cart-Secret`, nunca na URL (D-0016). O servidor lê o cabeçalho pelo hook `cartSecretFromHeader`, sem patch.

O patch vale só para a versão exata. Ao trocar a versão do plugin, refazer as duas mudanças no patch novo; `tests/int/plugin-refresh-cart.int.spec.tsx` e `tests/int/cart-secret-header.int.spec.ts` reprovam se faltar. Tirar o item 1 quando o plugin corrigir o `refreshCart()` do convidado (o teste fica). Detalhes em [carrinho](../03-arquitetura/fluxos/carrinho.md).

## Pacotes

### Da loja (`dependencies`)

| Pacote | Para quê |
| --- | --- |
| `next`, `react`, `react-dom` | Framework |
| `payload`, `@payloadcms/next`, `@payloadcms/ui`, `@payloadcms/db-postgres`, `@payloadcms/richtext-lexical`, `@payloadcms/translations` | Payload, banco, editor de texto e painel em pt-BR |
| `graphql` | Exigido pelo Payload. A loja não usa GraphQL (P-1712) |
| `@payloadcms/plugin-ecommerce` | Carrinho, pedidos e variações (com o patch) |
| `@payloadcms/plugin-search` | Índice de busca dos produtos |
| `@payloadcms/plugin-seo` | Campos de SEO |
| `@payloadcms/plugin-form-builder` | Formulários do CMS (bloco Form do template) |
| `@payloadcms/email-resend` | Envio do e-mail pelo Resend, só com `fetch` (sem dependência além do `payload`), na versão do Payload ([Resend](../06-integracoes/resend.md)) |
| `@payloadcms/admin-bar`, `@payloadcms/live-preview-react` | Barra do admin e pré-visualização ao vivo (template) |
| `@jhb.software/payload-cloudinary-plugin`, `@payloadcms/plugin-cloud-storage` | Mídia no Cloudinary (o segundo é exigido pelo primeiro) |
| `next-cloudinary` | Foto da loja, pelo `StoreImage` (exceções em [guardas](../07-qualidade/guardas.md), "Imports proibidos") |
| `sharp` | `pnpm brand` (`scripts/brand/generate.ts`) e testes de foto (`tests/int/brand-assets.int.spec.ts`, `tests/int/media-rules.int.spec.ts`, `tests/net/store-image-cloudinary.net.spec.tsx`). O Payload não o recebe: as fotos não são redimensionadas no servidor |
| `@radix-ui/react-checkbox`, `-dialog`, `-label`, `-select`, `-slot`, `class-variance-authority`, `clsx`, `tailwind-merge` | Base dos componentes shadcn (`src/components/ui/`) e do `cn`. O `class-variance-authority` e o `-slot` também em `src/components/store/` (`Chip.tsx`; o primeiro, também em `Badge.tsx`), e o `clsx`, em `src/components/Message/index.tsx` |
| `lucide-react` | Ícones, pelo `Icon` (exceções em [guardas](../07-qualidade/guardas.md)) |
| `sonner` | Toast, só pelo `src/components/ui/sonner.tsx` |
| `embla-carousel-react`, `embla-carousel-autoplay` | Carrossel com autoplay e pausa |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Formulários e validação |
| `@brazilian-utils/brazilian-utils`, `react-number-format` | CPF, CEP, celular e máscara |
| `mercadopago` | SDK do Mercado Pago, só no servidor: criar, ler, cancelar e buscar orders; ler a conta (`getAccount`); validar a assinatura do webhook. `tests/int/mercadopago-secrets.int.spec.ts` impede import por componente de navegador |
| `rate-limiter-flexible` | Limite de chamadas por IP, contadores na tabela `rate_limits` do Postgres (`src/lib/rateLimit/`) |
| `dotenv` | `dotenv/config` no `payload.config.ts`, no `vitest.setup.ts`, nos configs do Playwright, no seed dos testes (`tests/helpers/seedHomeCli.ts`), em `scripts/backfill-search-index.ts` e em `scripts/mp-test-account.ts` |

### De desenvolvimento (`devDependencies`)

| Pacote | Para quê |
| --- | --- |
| `typescript`, `@types/*` | Tipos. O `typescript` também lê código: em `scripts/launch/english.ts` e em `tests/int/checkout-secrets.int.spec.ts` |
| `tsx` | Carrega o TypeScript do e2e, do `test:sandbox` e do `test:perf` (`--import=tsx/esm`), roda o seed dos testes (`tests/helpers/seedHomeCli.ts`), o frete falso (`tests/helpers/fakeShipping.ts`), `scripts/backfill-search-index.ts` e `pnpm mp:test-account` |
| `eslint`, `eslint-config-next`, `prettier` | Lint e formatação (`pnpm format` e `pnpm format:check`) |
| `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react` | `test:int` e `test:net`. O `vite` vem como par do `vitest` 5 (instalado sozinho pelo pnpm, versão fixa no `pnpm-lock.yaml`) |
| `@playwright/test`, `@axe-core/playwright` | E2e, `test:sandbox`, acessibilidade e `test:perf` |
| `axe-core` | O axe do `test:int` (`tests/helpers/axe.ts`), fixado na mesma versão do `@axe-core/playwright` (4.14.1): o mesmo motor de regras nos dois níveis (P-1114, D-0063) |
| `knip` | Código e dependência sem uso |
| `cloudinary` | Testes de mídia: conferem e apagam arquivos de teste no Cloudinary |
| `pg-connection-string` | Lê a `DATABASE_URL` como o `pg` na guarda do banco de teste (`tests/helpers/testEnv.ts`) |
| `fontkit`, `png-to-ico` | `pnpm brand`: texto do logo em contorno e favicon `.ico`. O `fontkit` também confere o recorte das fontes (`tests/int/fonts-subset.int.spec.ts`) |
| `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `@tailwindcss/typography`, `tw-animate-css` | Estilo, texto do CMS (`prose`) e animações dos componentes shadcn. As duas primeiras ficam fixas na mesma versão (4.3.5): o `@tailwindcss/postcss` compila com o seu próprio `tailwindcss`, e o CSS importado vem do `tailwindcss` da raiz |

## Requisitos

- Node.js `^22.23.5 || ^24.22.3 || >=26.13.1` (`engines` do `package.json`).
- pnpm 12.29.0, fixo no `packageManager` do `package.json`.

## Atualização

Hoje é manual. A proposta de robô de atualização (Dependabot ou Renovate) está no [ADR 0003](../10-decisoes/adr/0003-atualizacao-de-dependencias.md).
