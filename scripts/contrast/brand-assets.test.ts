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

  test('themeColor do viewport = token superficie-base', () => {
    // Arrange
    const layout = readFileSync('src/app/(app)/layout.tsx', 'utf8');

    // Act
    const themeColor = /themeColor:\s*'(#[0-9a-fA-F]{6})'/.exec(layout)?.[1];

    // Assert
    expect(themeColor).toBeDefined();
    expect(themeColor?.toLowerCase()).toBe(tokens.get('superficie-base'));
  });
});
