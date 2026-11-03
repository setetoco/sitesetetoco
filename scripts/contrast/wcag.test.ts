import { describe, expect, test } from 'vitest';
import { hexToRgb, relativeLuminance, contrastRatio } from './wcag.ts';

describe('fórmula WCAG (luminância relativa + razão de contraste)', () => {
  test('converte hex com e sem #, rejeitando formato inválido', () => {
    // Act + Assert
    expect(hexToRgb('#4A3527')).toEqual([74, 53, 39]);
    expect(hexToRgb('4a3527')).toEqual([74, 53, 39]);
    expect(() => hexToRgb('#fff')).toThrow('hex inválido');
    expect(() => hexToRgb('não-cor')).toThrow('hex inválido');
  });

  test('luminância relativa nos extremos normativos: branco = 1, preto = 0', () => {
    // Act + Assert
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 10);
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 10);
  });

  test('razão preto × branco = 21:1 (caso canônico da norma)', () => {
    // Act
    const ratio = contrastRatio('#000000', '#FFFFFF');

    // Assert
    expect(ratio).toBeCloseTo(21, 5);
  });

  test('razão é simétrica (ordem dos argumentos não importa)', () => {
    // Act + Assert
    expect(contrastRatio('#4A3527', '#FAF7F1')).toBeCloseTo(
      contrastRatio('#FAF7F1', '#4A3527'),
      10,
    );
  });

  test('valor de referência conhecido: #767676 sobre branco ≈ 4.54:1 (AA mínimo clássico)', () => {
    // Act
    const ratio = contrastRatio('#767676', '#FFFFFF');

    // Assert
    expect(ratio.toFixed(2)).toBe('4.54');
  });
});
