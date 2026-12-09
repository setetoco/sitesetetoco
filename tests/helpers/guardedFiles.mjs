/**
 * Arquivos base vigiados pelos guardas de token (cor, escala, camadas e
 * breakpoints) e pela regra de imports do ESLint (ícone e foto só pelos
 * componentes da loja, `eslint.config.mjs`). As páginas do template ficam de fora até serem refeitas
 * (etapa 6 em diante); `forms/FormError` e `FormItem` entram porque a loja os
 * usa até a etapa 11.
 *
 * Arquivo `.mjs` para o `eslint.config.mjs` importar sem depender do Node tirar os
 * tipos do TypeScript (o ESLint do editor pode rodar num Node sem isso).
 */
/** @type {string[]} */
export const GUARDED = [
  'src/app/(app)/globals.css',
  'src/app/(app)/layout.tsx',
  'src/app/(app)/siteMetadata.ts',
  'src/app/(app)/error.tsx',
  'src/app/(app)/not-found.tsx',
  'src/app/global-not-found.tsx',
  'src/app/global-not-found.css',
  'src/app/not-found.tsx',
  'src/app/(app)/design-system',
  'src/app/(app)/carrinho',
  'src/app/(app)/checkout',
  'src/app/(app)/categoria',
  'src/app/(app)/produto',
  'src/app/(app)/busca',
  'src/app/(app)/shop',
  'src/app/(app)/page.tsx',
  'src/app/(app)/[slug]',
  'src/components/forms/FormError.tsx',
  'src/components/forms/FormItem.tsx',
  'src/components/Cart',
  'src/components/Checkout',
  'src/components/Shipping',
  'src/components/StoreChrome.tsx',
  'src/components/Footer',
  'src/components/Header',
  'src/components/store',
  'src/components/catalog',
  'src/components/product',
  'src/components/brand',
  'src/components/ui',
  'src/blocks/home',
  'src/blocks/Form',
  'src/blocks/RenderBlocks.tsx',
  'src/components/RichText',
  'src/components/Link',
  'src/providers',
  'src/lib',
  'src/utilities',
]
