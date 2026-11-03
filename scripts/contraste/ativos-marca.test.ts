import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { lerTokensCorDoRepo } from './tokens.ts';

/**
 * Ativos de marca × tokens da paleta (fixação do logo, 2026-07-15): o favicon
 * é standalone (não consome currentColor), então os hex fixados nele PRECISAM
 * seguir os tokens de tokens.css — fonte única lida via lerTokensCor (reuso
 * do parser do gate). Se a paleta recalibrar (#31), este teste QUEBRA nomeando
 * o drift em vez de deixar o favicon para trás silenciosamente.
 */
describe('favicon (public/icon.svg) amarrado aos tokens de tokens.css', () => {
  // Arrange — compartilhado: tokens da fonte única + SVG standalone
  const tokens = lerTokensCorDoRepo();
  const svg = readFileSync('public/icon.svg', 'utf8');

  test('stroke do modo claro = token acao-primaria', () => {
    // Act
    const strokeClaro = /<svg[^>]*\sstroke="(#[0-9a-fA-F]{6})"/.exec(svg)?.[1];

    // Assert
    expect(strokeClaro).toBeDefined();
    expect(strokeClaro?.toLowerCase()).toBe(tokens.get('acao-primaria'));
  });

  test('stroke do modo escuro (prefers-color-scheme no <style>) = token texto-inverso', () => {
    // Act
    const strokeEscuro = /stroke:\s*(#[0-9a-fA-F]{6})/.exec(svg)?.[1];

    // Assert
    expect(strokeEscuro).toBeDefined();
    expect(strokeEscuro?.toLowerCase()).toBe(tokens.get('texto-inverso'));
  });

  test('themeColor do viewport (layout raiz, RR-2) = token superficie-base', () => {
    // Arrange — o viewport fixa hex literal (metadado, fora do CSS) — mesmo
    // caso do favicon: amarrar ao token pega drift da paleta (#31)
    const layout = readFileSync('src/app/(app)/layout.tsx', 'utf8');

    // Act
    const themeColor = /themeColor:\s*'(#[0-9a-fA-F]{6})'/.exec(layout)?.[1];

    // Assert
    expect(themeColor).toBeDefined();
    expect(themeColor?.toLowerCase()).toBe(tokens.get('superficie-base'));
  });
});
