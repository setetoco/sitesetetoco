import { defineConfig } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const SONNER_RULE = {
  paths: [
    {
      name: 'sonner',
      message: "Use o toast da loja: import { toast } from '@/components/ui/sonner'.",
    },
  ],
  patterns: [
    {
      group: ['sonner/*'],
      message: "Use o toast da loja: import { toast } from '@/components/ui/sonner'.",
    },
  ],
}

// Toda limpeza de cache passa pela regra única (src/lib/cacheTags.ts): um `'max'` em
// `catalog` ou `home-showcase` cancelaria a expiração na hora de outra limpeza.
const REVALIDATE_TAG_PATH = {
  name: 'next/cache',
  importNames: ['revalidateTag'],
  message: 'Use revalidateStoreTag (src/lib/cacheTags.ts).',
}

// Vale para todo arquivo; os blocos que redefinem a regra partem dela.
const BASE_RULE = {
  paths: [...SONNER_RULE.paths, REVALIDATE_TAG_PATH],
  patterns: SONNER_RULE.patterns,
}

const IMAGE_MESSAGE =
  "Foto só pelo componente da loja: import { StoreImage } from '@/components/store/StoreImage' (docs/04-frontend/imagens.md, Fotos)."

const LUCIDE_MESSAGE =
  "Use o ícone da loja: import { Icon } from '@/components/ui/icon' (cadastre o ícone novo lá)."

// Código base (o mesmo vigiado pelos guardas de token, tests/helpers/guarded.ts). As
// páginas do template ficam de fora até serem refeitas.
const BASE_FILES = [
  'src/app/(app)/layout.tsx',
  'src/app/(app)/siteMetadata.ts',
  'src/app/(app)/error.tsx',
  'src/app/(app)/not-found.tsx',
  'src/app/global-not-found.tsx',
  'src/app/not-found.tsx',
  'src/app/(app)/design-system/**',
  'src/app/(app)/carrinho/**',
  'src/app/(app)/categoria/**',
  'src/app/(app)/produto/**',
  'src/components/Cart/**',
  'src/components/Footer/**',
  'src/components/Header/**',
  'src/components/store/**',
  'src/components/catalog/**',
  'src/components/product/**',
  'src/components/brand/**',
  'src/components/ui/**',
  'src/blocks/Banner/**',
  'src/blocks/home/**',
  'src/providers/**',
  'src/lib/**',
  'src/utilities/**',
]

// Código base: a regra de todo arquivo, mais ícone e foto só pelos componentes da loja.
const BASE_FILES_RULE = {
  paths: [
    ...BASE_RULE.paths,
    { name: 'lucide-react', message: LUCIDE_MESSAGE },
    { name: 'next/image', message: IMAGE_MESSAGE },
    { name: 'next-cloudinary', message: IMAGE_MESSAGE },
  ],
  patterns: [...BASE_RULE.patterns, { group: ['lucide-react/*'], message: LUCIDE_MESSAGE }],
}

/** A mesma regra, sem a proibição do `revalidateTag`. */
const withoutRevalidateTag = (rule) => ({
  ...rule,
  paths: rule.paths.filter((path) => path !== REVALIDATE_TAG_PATH),
})

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-restricted-imports': ['error', BASE_RULE],
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: false,
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^(_|ignore)',
        },
      ],
    },
  },
  {
    // Ícone só pelo componente único (docs/04-frontend/design-system.md, Ícones).
    files: BASE_FILES,
    rules: { 'no-restricted-imports': ['error', BASE_FILES_RULE] },
  },
  {
    // O componente único de ícone e o de foto importam as bibliotecas que eles embrulham.
    // A vitrine da marca mostra os arquivos do logo e do favicon (não são fotos).
    files: [
      'src/components/ui/icon.tsx',
      'src/components/store/StoreImage.tsx',
      'src/app/(app)/design-system/_sections/BrandSection.tsx',
    ],
    rules: { 'no-restricted-imports': ['error', BASE_RULE] },
  },
  {
    // O toast único importa o `sonner` que ele embrulha.
    files: ['src/components/ui/sonner.tsx'],
    rules: { 'no-restricted-imports': ['error', { paths: [REVALIDATE_TAG_PATH] }] },
  },
  {
    // A regra única do cache é quem chama o `revalidateTag`.
    files: ['src/lib/cacheTags.ts'],
    rules: { 'no-restricted-imports': ['error', withoutRevalidateTag(BASE_FILES_RULE)] },
  },
  {
    // Os testes importam o `revalidateTag` simulado do `vitest.setup.ts` para conferir as chamadas.
    files: ['tests/**'],
    rules: { 'no-restricted-imports': ['error', withoutRevalidateTag(BASE_RULE)] },
  },
  {
    ignores: [
      '.next/',
      'src/payload-types.ts',
      'src/payload-generated-schema.ts',
      'playwright-report/',
      'test-results/',
    ],
  },
])

export default eslintConfig
