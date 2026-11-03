import { describe, expect, test } from 'vitest';
import { avaliarPares } from './executar.ts';
import { PARES_DE_USO } from './pares.ts';
import { lerTokensCorDoRepo } from './tokens.ts';

/**
 * O gate do repo, como teste (mesma avaliação do `pnpm contraste`): os 22
 * pares de 19.10 + 3 do Lote 0 da #21 + 4 do papel "destaque" (ADR-0017) +
 * 6 do chrome do cabeçalho (Onda 2) sobre os tokens REAIS de globals.css —
 * 0 falhas, e os mínimos batem com o re-gate registrado nos pareceres do
 * Lote 0.4 (Ondas 1–2).
 */
describe('gate de contraste 57/57 sobre os tokens materializados', () => {
  const resultados = avaliarPares(lerTokensCorDoRepo());

  test('são exatamente 57 pares (45 texto + 12 ui) — 22 de 19.10 + 3 do Lote 0 #21 + 4 do ADR-0017 + 6 da Onda 2 + 2 do H3 #22 (os 2 textos do pill em hover) + 6 do papel `superficie-cartao` (24-133) + 2 da barra do frete grátis (24-138) + 5 da paridade do resumo/frete (24-148) + 2 do checkout em cartão (24-155) + 1 do "Grátis" sobre cartão selecionado/hover (B3/24-160) + 1 do texto secundário sobre apoio na revisão + 1 do anel de foco sobre apoio (24-208) + 2 da miniatura e do selo de quantidade do Resumo (24-212)', () => {
    // Assert
    expect(PARES_DE_USO.length).toBe(57);
    expect(PARES_DE_USO.filter((p) => p.tipo === 'texto').length).toBe(45);
    expect(PARES_DE_USO.filter((p) => p.tipo === 'ui').length).toBe(12);
  });

  test('57/57 aprovados — nenhum par abaixo do limiar (1.4.3/1.4.11)', () => {
    // Act
    const reprovados = resultados.filter((r) => !r.aprovado);

    // Assert
    expect(reprovados).toEqual([]);
    expect(resultados.length).toBe(57);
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
