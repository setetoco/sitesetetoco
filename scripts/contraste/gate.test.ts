import { describe, expect, test } from 'vitest';
import { avaliarPares } from './executar.ts';
import { PARES_DE_USO } from './pares.ts';
import { lerTokensCorDoRepo } from './tokens.ts';

/**
 * O gate do repo, como teste (mesma avaliação do `pnpm contraste`): os 22
 * pares de 19.10 + 3 do Lote 0 da #21 + 4 do papel "destaque" (ADR-0017) +
 * 6 do chrome do cabeçalho (Onda 2) sobre os tokens REAIS de tokens.css —
 * 0 falhas, e os mínimos batem com o re-gate registrado nos pareceres do
 * Lote 0.4 (Ondas 1–2).
 */
describe('gate de contraste 55/55 sobre os tokens materializados', () => {
  const resultados = avaliarPares(lerTokensCorDoRepo());

  test('são exatamente 55 pares (43 texto + 12 ui) — o CTA dourado único (acao-destaque-forte, decisão do dono 2026-11-03) tirou os 2 pares do CTA claro', () => {
    // Assert
    expect(PARES_DE_USO.length).toBe(55);
    expect(PARES_DE_USO.filter((p) => p.tipo === 'texto').length).toBe(43);
    expect(PARES_DE_USO.filter((p) => p.tipo === 'ui').length).toBe(12);
  });

  test('55/55 aprovados — nenhum par abaixo do limiar (1.4.3/1.4.11)', () => {
    // Act
    const reprovados = resultados.filter((r) => !r.aprovado);

    // Assert
    expect(reprovados).toEqual([]);
    expect(resultados.length).toBe(55);
  });

  test('menores razões reproduzem o re-gate ADR-0017 (paleta marrom/dourado)', () => {
    // Act
    const menorTexto = Math.min(...resultados.filter((r) => r.limiar === 4.5).map((r) => r.razao));
    const menorUi = Math.min(...resultados.filter((r) => r.limiar === 3.0).map((r) => r.razao));

    // Assert — ambos os mínimos caem no MESMO par de hex (gold-600 #8a6318 ×
    // cream-100 #f0eadf): destaque-texto×elevada (texto, 4.52 ≥ 4.5) e
    // foco×elevada (ui, folga ampla sobre 3.0). Margem de texto apertada:
    // qualquer drift em `superficie-elevada`/gold-600 re-roda a calibração.
    // Os 2 pares da 24-138 não deslocam os mínimos (5.42 e 4.53) — e é esse
    // MESMO 4.52 que autoriza `destaque-texto` como preenchimento da barra
    // sobre o trilho, folgado sobre os 3:1 de 1.4.11. Os 5 pares da 24-148
    // também não deslocam: o mais apertado deles é texto-desabilitado ×
    // superficie-apoio, em 4.80.
    // 24-208 (BAIXO-3 do parecer a11y): o mínimo de UI DESCE para 4,46 —
    // `foco` × `superficie-apoio` (anel dos "Trocar" da revisão), par que o
    // gate não enxergava. Continua folgado sobre os 3:1 de 1.4.11; o mínimo
    // de TEXTO segue 4,52 no mesmo par gold-600 × cream-100.
    expect(menorTexto.toFixed(2)).toBe('4.52');
    expect(menorUi.toFixed(2)).toBe('4.46');
    expect(menorUi).toBeGreaterThanOrEqual(3);
    expect(menorTexto).toBeGreaterThanOrEqual(4.5);
  });
});
