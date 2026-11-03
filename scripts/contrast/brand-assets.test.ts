import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readRepoColorTokens } from './tokens.ts';

/**
 * O themeColor fixa hex fora do CSS. Amarrado ao token, uma mudança de paleta
 * quebra este teste em vez de deixá-lo para trás. Favicon e logo: ver
 * tests/int/brand-assets.int.spec.ts (gerados por `pnpm brand`).
 */
describe('themeColor amarrado aos tokens de tokens.css', () => {
  const tokens = readRepoColorTokens();

  test('themeColor do viewport vem do token superficie-base, sem hex no layout', async () => {
    // Arrange: o layout usa o valor gerado por `pnpm brand` a partir de tokens.css
    const layout = readFileSync('src/app/(app)/layout.tsx', 'utf8');
    const { THEME_COLOR } = await import('../../src/app/(app)/themeColor.generated.ts');

    // Assert
    expect(layout).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(layout).toMatch(/themeColor: THEME_COLOR\b/);
    expect(THEME_COLOR).toBe(tokens.get('superficie-base'));
  });
});
