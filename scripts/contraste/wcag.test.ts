import { describe, expect, test } from 'vitest';
import { hexParaRgb, luminanciaRelativa, razaoContraste } from './wcag.ts';

describe('fórmula WCAG (luminância relativa + razão de contraste)', () => {
  test('converte hex com e sem #, rejeitando formato inválido', () => {
    // Act + Assert
    expect(hexParaRgb('#4A3527')).toEqual([74, 53, 39]);
    expect(hexParaRgb('4a3527')).toEqual([74, 53, 39]);
    expect(() => hexParaRgb('#fff')).toThrow('hex inválido');
    expect(() => hexParaRgb('não-cor')).toThrow('hex inválido');
  });

  test('luminância relativa nos extremos normativos: branco = 1, preto = 0', () => {
    // Act + Assert
    expect(luminanciaRelativa('#FFFFFF')).toBeCloseTo(1, 10);
    expect(luminanciaRelativa('#000000')).toBeCloseTo(0, 10);
  });

  test('razão preto × branco = 21:1 (caso canônico da norma)', () => {
    // Act
    const razao = razaoContraste('#000000', '#FFFFFF');

    // Assert
    expect(razao).toBeCloseTo(21, 5);
  });

  test('razão é simétrica (ordem dos argumentos não importa)', () => {
    // Act + Assert
    expect(razaoContraste('#4A3527', '#FAF7F1')).toBeCloseTo(
      razaoContraste('#FAF7F1', '#4A3527'),
      10,
    );
  });

  test('valor de referência conhecido: #767676 sobre branco ≈ 4.54:1 (AA mínimo clássico)', () => {
    // Act
    const razao = razaoContraste('#767676', '#FFFFFF');

    // Assert
    expect(razao.toFixed(2)).toBe('4.54');
  });
});
