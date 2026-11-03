/**
 * Fórmula oficial WCAG 2.2 — luminância relativa e razão de contraste.
 * Fonte normativa: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance e
 * #dfn-contrast-ratio (mesma fórmula do script `valida_contraste.py` da #19).
 * Limiares: 1.4.3 texto >= 4.5:1 · 1.4.11 não-texto/UI >= 3:1.
 */

export const LIMIAR_TEXTO = 4.5;
export const LIMIAR_UI = 3.0;

const PADRAO_HEX = /^#?([0-9a-f]{6})$/i;

export function hexParaRgb(hex: string): readonly [number, number, number] {
  const casado = PADRAO_HEX.exec(hex.trim());
  if (casado?.[1] === undefined) {
    throw new Error(`hex inválido: "${hex}" (esperado #RRGGBB)`);
  }
  const valor = casado[1];
  return [
    Number.parseInt(valor.slice(0, 2), 16),
    Number.parseInt(valor.slice(2, 4), 16),
    Number.parseInt(valor.slice(4, 6), 16),
  ];
}

function canalLinear(canal8bits: number): number {
  const c = canal8bits / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function luminanciaRelativa(hex: string): number {
  const [r, g, b] = hexParaRgb(hex);
  return 0.2126 * canalLinear(r) + 0.7152 * canalLinear(g) + 0.0722 * canalLinear(b);
}

export function razaoContraste(hexA: string, hexB: string): number {
  const la = luminanciaRelativa(hexA);
  const lb = luminanciaRelativa(hexB);
  const claro = Math.max(la, lb);
  const escuro = Math.min(la, lb);
  return (claro + 0.05) / (escuro + 0.05);
}
