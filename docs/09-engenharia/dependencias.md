# Dependências

> Objetivo: cada pacote do `package.json`, para que serve, e as regras para instalar e atualizar. · Ler antes de: instalar, atualizar ou remover pacote. · Fonte de verdade de: pacotes, regra dos 7 dias, override e patch.
> Conferido contra o código em: 2026-12-08, commit 1cd3ee9.

Pacote novo entra nesta tabela no mesmo commit. A escolha de uma ferramenta nova segue a [stack](stack.md).

## Regra dos 7 dias

- `minimumReleaseAge: 10080` (minutos) em `pnpm-workspace.yaml`: o pnpm só instala versão publicada há 7 dias ou mais, inclusive as dependências das dependências. Versão maliciosa costuma ser retirada do registro antes disso. A regra existe no pnpm desde a 10.16.
- Atualizar uma lib = pegar a versão mais nova com 7+ dias; o próprio pnpm escolhe.
- Exceção só com `nome@versão` exato em `minimumReleaseAgeExclude`, com motivo e data de validade. Hoje: nenhuma.
- `tests/int/pnpm-release-age.int.spec.ts` falha se a regra sair ou se aparecer exceção sem atualizar o teste.
- `pnpm ii` e `pnpm reinstall` passam `--ignore-workspace`, que ignora o `pnpm-workspace.yaml` e com ele a regra (P-2027). Instalar sempre com `pnpm install`.

## Configuração do pnpm

| Onde | O quê | Situação |
| --- | --- | --- |
| `pnpm-workspace.yaml` | `minimumReleaseAge` | Em vigor |
| `pnpm-workspace.yaml` | `allowBuilds`: `esbuild`, `sharp`, `unrs-resolver`, `workerd` podem rodar script de instalação | Em vigor. Pacote fora da lista não roda script |
| `package.json` → `pnpm.onlyBuiltDependencies` | `sharp` | Duplica o `allowBuilds`, que a documentação do pnpm 10 diz substituir esta opção (P-2028) |
| `package.json` → `pnpm.overrides` | `dompurify` 3.4.17 | Em vigor (abaixo) |
| `package.json` → `pnpm.patchedDependencies` | Patch do plugin de e-commerce | Em vigor (abaixo) |
| `.npmrc` | `legacy-peer-deps=true` | Sem efeito: é opção do npm; o pnpm 10.28 não a conhece (P-2028) |
| `.npmrc` | `enable-pre-post-scripts=true` | Sem efeito: já é o padrão do pnpm 10, e o `package.json` não tem script `pre*`/`post*` (P-2028) |

## Override

`dompurify` não é dependência direta: vem do editor de código do painel (`@payloadcms/ui` → `@monaco-editor/react` → `monaco-editor` 0.57.0, que pede 3.4.15). Fixado em 3.4.17 na atualização de segurança de 03/11/2026. Tirar o override quando o Payload trouxer sozinho 3.4.17 ou mais nova. Conferido com `pnpm why dompurify` em 08/12/2026: ainda preciso.

## Patch

`patches/@payloadcms__plugin-ecommerce@3.92.1.patch`, registrado em `pnpm.patchedDependencies`:

1. O `refreshCart()` do provider React passa a mandar o segredo do convidado (no 3.92.1 ele relia o carrinho sem o segredo, o servidor recusava e a função lançava).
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
| `@payloadcms/admin-bar`, `@payloadcms/live-preview-react` | Barra do admin e pré-visualização ao vivo (template) |
| `@jhb.software/payload-cloudinary-plugin`, `@payloadcms/plugin-cloud-storage` | Mídia no Cloudinary (o segundo é exigido pelo primeiro) |
| `next-cloudinary` | Foto da loja, só dentro do `StoreImage` |
| `sharp` | `pnpm brand` (`scripts/brand/generate.ts`) e testes de foto (`tests/int/brand-assets.int.spec.ts`, `tests/int/media-rules.int.spec.ts`, `tests/net/store-image-cloudinary.net.spec.tsx`). O Payload não o recebe: as fotos não são redimensionadas no servidor |
| `@radix-ui/react-checkbox`, `-dialog`, `-label`, `-select`, `-slot`, `class-variance-authority`, `clsx`, `tailwind-merge` | Base dos componentes shadcn (`src/components/ui/`) e do `cn` |
| `lucide-react` | Ícones, só pelo `Icon` |
| `sonner` | Toast, só pelo `src/components/ui/sonner.tsx` |
| `embla-carousel-react`, `embla-carousel-autoplay` | Carrossel com autoplay e pausa |
| `embla-carousel-auto-scroll` | Só o bloco Carousel do template (`src/blocks/Carousel/`) |
| `prism-react-renderer` | Só o bloco Code do template (`src/blocks/Code/`) |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Formulários e validação |
| `@brazilian-utils/brazilian-utils`, `react-number-format` | CPF, CEP, celular e máscara |
| `mercadopago` | SDK do Mercado Pago, só no servidor: criar, ler, cancelar e buscar orders; validar a assinatura do webhook. `tests/int/mercadopago-secrets.int.spec.ts` impede import por componente de navegador |
| `cross-env`, `dotenv` | Variáveis dos scripts do `package.json`; `dotenv/config` no `vitest.setup.ts` e nos configs do Playwright |

### De desenvolvimento (`devDependencies`)

| Pacote | Para quê |
| --- | --- |
| `typescript`, `@types/*` | Tipos |
| `tsx` | Carrega o TypeScript do e2e e do `test:perf` (`--import=tsx/esm`), roda o seed dos testes (`tests/helpers/seedHomeCli.ts`), o frete falso (`tests/helpers/fakeShipping.ts`) e os scripts `backfill-*` |
| `eslint`, `eslint-config-next`, `prettier` | Lint e formatação (o Prettier só pelo editor e por `pnpm exec prettier`) |
| `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react` | `test:int` e `test:net` |
| `@playwright/test`, `@axe-core/playwright` | E2e, acessibilidade e `test:perf`; o axe-core deste pacote também serve ao `test:int` (`tests/helpers/axe.ts`) |
| `knip` | Código e dependência sem uso |
| `cloudinary` | Testes de mídia: conferem e apagam arquivos de teste no Cloudinary |
| `pg-connection-string` | Lê a `DATABASE_URL` como o `pg` na guarda do banco de teste (`tests/helpers/testEnv.ts`) |
| `fontkit`, `png-to-ico` | `pnpm brand`: texto do logo em contorno e favicon `.ico` |
| `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `@tailwindcss/typography`, `tw-animate-css` | Estilo, texto do CMS (`prose`) e animações dos componentes shadcn. As duas primeiras estão em versões diferentes (P-2030) |

## Requisitos

- Node.js `^22.23.4 || >=24.22.1` (`engines` do `package.json`).
- pnpm 10.16 ou mais nova (regra dos 7 dias). A versão não está fixada no `package.json` (P-2028).

## Atualização

Hoje é manual. A proposta de robô de atualização (Dependabot ou Renovate) está no [ADR 0003](../10-decisoes/adr/0003-atualizacao-de-dependencias.md).
