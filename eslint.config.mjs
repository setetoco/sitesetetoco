import { defineConfig } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'
import path from 'node:path'

import { GUARDED } from './tests/helpers/guardedFiles.mjs'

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

// Código base: a mesma lista dos guardas de token (tests/helpers/guardedFiles.mjs), uma fonte só.
// Ficam de fora as telas da conta e de Meus pedidos (já refeitas), o Turnstile, os componentes do
// painel e as sobras do template: P-1304. O CSS da lista não passa pelo ESLint.
const BASE_FILES = GUARDED.filter((entry) => path.extname(entry) !== '.css').map((entry) =>
  path.extname(entry) ? entry : `${entry}/**`,
)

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
      // worktrees do Claude Code: cópias antigas do repo, cada uma com o próprio lint
      '.claude/worktrees/',
      '.next/',
      '.next-e2e/',
      'src/payload-types.ts',
      'playwright-report/',
      'test-results/',
    ],
  },
])

export default eslintConfig
