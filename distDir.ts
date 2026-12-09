/**
 * Pasta de build do Next (`distDir` do `next.config.ts`). O `pnpm test:e2e` sobe o seu `pnpm dev`
 * com `E2E_DIST_DIR=.next-e2e` (`playwright.config.ts`): o cache do teste (banco de teste) não se
 * mistura com o do `pnpm dev` do dono (banco de dev). P-2005.
 */
export const E2E_DIST_DIR = '.next-e2e'

export function distDirFor(value: string | undefined): string {
  if (!value) return '.next'
  if (value === E2E_DIST_DIR) return E2E_DIST_DIR
  throw new Error(`E2E_DIST_DIR só aceita "${E2E_DIST_DIR}" (veio "${value}")`)
}
