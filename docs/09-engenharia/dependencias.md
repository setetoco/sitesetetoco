# Dependências

> Objetivo: cada pacote do `package.json`, para que serve, e as regras para instalar e atualizar. · Ler antes de: instalar, atualizar ou remover pacote. · Fonte de verdade de: pacotes, regra dos 7 dias, override e patch.
> Conferido contra o código em: 2026-12-17, commit f48b7ba.

Pacote novo entra nesta tabela no mesmo commit. A escolha de uma ferramenta nova segue a [stack](stack.md).

## Regra dos 7 dias

- `minimumReleaseAge: 10080` (minutos) em `pnpm-workspace.yaml`: o pnpm só instala versão publicada há 7 dias ou mais, inclusive as dependências das dependências. Versão maliciosa costuma ser retirada do registro antes disso. A regra existe no pnpm desde a 10.16.
- Atualizar uma lib = pegar a versão mais nova com 7+ dias; o próprio pnpm escolhe.
- Exceção só com `nome@versão` exato em `minimumReleaseAgeExclude`, com o motivo e a linha `# Validade: AAAA-MM-DD` no comentário logo acima da lista (o primeiro dia em que ela é proibida). Hoje vale a lista da [D-0062](../10-decisoes/README.md) (etapa de atualização, pedido do dono em 17/12/2026: a versão mais nova de cada pacote, mesmo com menos de 7 dias), com validade até 25/12/2026, quando todas já terão 7 dias; nesse dia a lista sai. A anterior, do Next 16.5.0 (pedido do dono em 09/12/2026), saiu quando a versão completou 7 dias (8c6c4d9).
- `tests/int/pnpm-release-age.int.spec.ts` falha se a regra sair, se a lista não tiver validade, se a validade passar ou se um item não for versão exata.
- Nunca `--ignore-workspace`: ele ignora o `pnpm-workspace.yaml` e com ele a regra. Instalar sempre com `pnpm install`.

## Configuração do pnpm

| Onde | O quê | Situação |
| --- | --- | --- |
| `pnpm-workspace.yaml` | `minimumReleaseAge` | Em vigor; exceções da D-0062 em `minimumReleaseAgeExclude` até 25/12/2026 |
| `pnpm-workspace.yaml` | `allowBuilds`: `esbuild`, `sharp`, `unrs-resolver`, `workerd` podem rodar script de instalação | Em vigor. Pacote fora da lista não roda script |
| `pnpm-workspace.yaml` | `overrides`: `dompurify` 3.5.1, `ws` 8.23.3 | Em vigor (abaixo) |
| `pnpm-workspace.yaml` | `patchedDependencies`: patch do plugin de e-commerce | Em vigor (abaixo) |
| `package.json` → `packageManager` | `pnpm@12.29.0` | Em vigor ([ADR 0002](../10-decisoes/adr/0002-fixar-versao-do-pnpm.md)) |

Toda configuração do pnpm fica no `pnpm-workspace.yaml`: desde o pnpm 11 ele não lê o campo `pnpm` do `package.json` e, do `.npmrc`, só registro e login. Não há `.npmrc`.

## Override

`dompurify` não é dependência direta: vem do editor de código do painel (`@payloadcms/ui` → `@monaco-editor/react` → `monaco-editor`). Fixado na versão mais nova, 3.5.1 desde 17/12/2026 (alertas GHSA de `SAFE_FOR_TEMPLATES`, corrigidos na 3.4.18 e na 3.5.0). `ws` vem do próprio `payload` (pede `^8.16.0`); fixado na versão mais nova, 8.23.3 desde 17/12/2026 (alerta de memória sem teto na resposta ao ping, corrigido na 8.23.0). Tirar cada override quando o Payload trouxer sozinho a versão corrigida. Conferido com `pnpm why` em 17/12/2026, no Payload 3.97.0: o `monaco-editor` ainda pede o `dompurify` 3.4.15 e o `payload` ainda aceita `ws` `^8.16.0`; os dois ficam.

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
| `@payloadcms/email-resend` | Envio do e-mail pelo Resend, só com `fetch` (sem dependência além do `payload`), na versão do Payload; entrou com OK do dono (11/12/2026), 3.94.2 publicada em 24/11/2026 ([Resend](../06-integracoes/resend.md)) |
| `@payloadcms/admin-bar`, `@payloadcms/live-preview-react` | Barra do admin e pré-visualização ao vivo (template) |
| `@jhb.software/payload-cloudinary-plugin`, `@payloadcms/plugin-cloud-storage` | Mídia no Cloudinary (o segundo é exigido pelo primeiro) |
| `next-cloudinary` | Foto da loja, pelo `StoreImage` (exceções em [guardas](../07-qualidade/guardas.md), "Imports proibidos") |
| `sharp` | `pnpm brand` (`scripts/brand/generate.ts`) e testes de foto (`tests/int/brand-assets.int.spec.ts`, `tests/int/media-rules.int.spec.ts`, `tests/net/store-image-cloudinary.net.spec.tsx`). O Payload não o recebe: as fotos não são redimensionadas no servidor |
| `@radix-ui/react-checkbox`, `-dialog`, `-label`, `-select`, `-slot`, `class-variance-authority`, `clsx`, `tailwind-merge` | Base dos componentes shadcn (`src/components/ui/`) e do `cn` |
| `lucide-react` | Ícones, pelo `Icon` (exceções em [guardas](../07-qualidade/guardas.md)) |
| `sonner` | Toast, só pelo `src/components/ui/sonner.tsx` |
| `embla-carousel-react`, `embla-carousel-autoplay` | Carrossel com autoplay e pausa |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Formulários e validação |
| `@brazilian-utils/brazilian-utils`, `react-number-format` | CPF, CEP, celular e máscara |
| `mercadopago` | SDK do Mercado Pago, só no servidor: criar, ler, cancelar e buscar orders; validar a assinatura do webhook. `tests/int/mercadopago-secrets.int.spec.ts` impede import por componente de navegador |
| `rate-limiter-flexible` | Limite de chamadas por IP, contadores na tabela `rate_limits` do Postgres (`src/lib/rateLimit/`) |
| `dotenv` | `dotenv/config` no `payload.config.ts`, no `vitest.setup.ts`, nos configs do Playwright, no seed dos testes (`tests/helpers/seedHomeCli.ts`) e em `scripts/backfill-search-index.ts` |

### De desenvolvimento (`devDependencies`)

| Pacote | Para quê |
| --- | --- |
| `typescript`, `@types/*` | Tipos |
| `tsx` | Carrega o TypeScript do e2e e do `test:perf` (`--import=tsx/esm`), roda o seed dos testes (`tests/helpers/seedHomeCli.ts`), o frete falso (`tests/helpers/fakeShipping.ts`) e `scripts/backfill-search-index.ts` |
| `eslint`, `eslint-config-next`, `prettier` | Lint e formatação (`pnpm format` e `pnpm format:check`) |
| `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react` | `test:int` e `test:net`. O `vite` vem como par do `vitest` 5 (instalado sozinho pelo pnpm, versão fixa no `pnpm-lock.yaml`) |
| `@playwright/test`, `@axe-core/playwright` | E2e, `test:sandbox`, acessibilidade e `test:perf` |
| `axe-core` | O axe do `test:int` (`tests/helpers/axe.ts`), fixado na mesma versão do `@axe-core/playwright` (4.14.1): o mesmo motor de regras nos dois níveis (P-1114, OK do dono na lista da auditoria do checkout, 17/12/2026) |
| `knip` | Código e dependência sem uso |
| `cloudinary` | Testes de mídia: conferem e apagam arquivos de teste no Cloudinary |
| `pg-connection-string` | Lê a `DATABASE_URL` como o `pg` na guarda do banco de teste (`tests/helpers/testEnv.ts`) |
| `fontkit`, `png-to-ico` | `pnpm brand`: texto do logo em contorno e favicon `.ico` |
| `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `@tailwindcss/typography`, `tw-animate-css` | Estilo, texto do CMS (`prose`) e animações dos componentes shadcn. As duas primeiras ficam fixas na mesma versão (4.3.5): o `@tailwindcss/postcss` compila com o seu próprio `tailwindcss`, e o CSS importado vem do `tailwindcss` da raiz |

## Requisitos

- Node.js `^22.23.5 || ^24.22.3 || >=26.13.1` (`engines` do `package.json`).
- pnpm 12.29.0, fixo no `packageManager` do `package.json`.

## Atualização

Hoje é manual. A proposta de robô de atualização (Dependabot ou Renovate) está no [ADR 0003](../10-decisoes/adr/0003-atualizacao-de-dependencias.md).
