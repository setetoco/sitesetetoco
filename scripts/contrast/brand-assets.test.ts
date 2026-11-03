import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readRepoColorTokens } from './tokens.ts';

/**
 * O favicon e o themeColor fixam hex fora do CSS. Amarrados aos tokens, uma
 * mudança de paleta quebra este teste em vez de deixá-los para trás.
 */
describe('favicon (public/icon.svg) amarrado aos tokens de tokens.css', () => {
  // Arrange — compartilhado: tokens da fonte única + SVG standalone
  const tokens = readRepoColorTokens();
  const svg = readFileSync('public/icon.svg', 'utf8');

  test('traço do favicon = token acao-primaria', () => {
    // Act
    const stroke = /<svg[^>]*\sstroke="(#[0-9a-fA-F]{6})"/.exec(svg)?.[1];

    // Assert
    expect(stroke).toBeDefined();
    expect(stroke?.toLowerCase()).toBe(tokens.get('acao-primaria'));
  });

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
