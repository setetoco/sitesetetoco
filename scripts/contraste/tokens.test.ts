import { describe, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { CAMINHO_TOKENS, lerTokensCor, lerTokensCorDoRepo } from './tokens.ts';

describe('lerTokensCor — endurecimento do parser (revisão Lote C)', () => {
  test('lê declarações válidas e normaliza para minúsculas', () => {
    // Arrange
    const css = '--color-texto-primario: #241B12;\n--color-foco: #8a6318;';

    // Act
    const tokens = lerTokensCor(css);

    // Assert
    expect(tokens.get('texto-primario')).toBe('#241b12');
    expect(tokens.get('foco')).toBe('#8a6318');
  });

  test('slot translúcido da allowlist aceita rgb moderno com alpha (mesmo quebrado em linhas pelo formatter)', () => {
    // Arrange — ADR-0017: overlay e borda-sobre-inverso têm alpha por papel
    const css =
      '--color-overlay: rgb(42 29 20 / 0.6);\n--color-borda-sobre-inverso: rgb(\n    250 247 241 / 0.16\n  );';

    // Act
    const tokens = lerTokensCor(css);

    // Assert — quebras de linha do formatter normalizadas para 1 espaço
    expect(tokens.get('overlay')).toBe('rgb(42 29 20 / 0.6)');
    expect(tokens.get('borda-sobre-inverso')).toBe('rgb( 250 247 241 / 0.16 )');
  });

  test('slot da allowlist com valor fora do formato rgb com alpha → erro nomeado', () => {
    expect(() => lerTokensCor('--color-overlay: #2a1d14;')).toThrow(/--color-overlay/);
    expect(() => lerTokensCor('--color-overlay: rgba(42, 29, 20, 0.6);')).toThrow(
      /--color-overlay/,
    );
  });

  test('alpha em slot FORA da allowlist segue proibido (gate exige hex sólido)', () => {
    expect(() => lerTokensCor('--color-foco: rgb(42 29 20 / 0.6);')).toThrow(/--color-foco/);
  });

  test('ignora o reset de namespace do Tailwind sem tratá-lo como token', () => {
    // Arrange
    const css = '--color-*: initial;\n--color-foco: #8a6318;';

    // Act
    const tokens = lerTokensCor(css);

    // Assert
    expect(tokens.size).toBe(1);
    expect(tokens.has('foco')).toBe(true);
  });

  test('lança erro nomeando o slot quando o hex é malformado (nunca descarte silencioso)', () => {
    // Arrange — caso concreto do achado MEDIUM da revisão (dígito inválido "g")
    const css = '--color-borda-padrao: #e4dcg1;';

    // Act + Assert
    expect(() => lerTokensCor(css)).toThrow(/--color-borda-padrao.*#e4dcg1/);
  });

  test('lança erro em hex curto (#fff) e em valor não-hex', () => {
    expect(() => lerTokensCor('--color-foco: #fff;')).toThrow(/--color-foco/);
    expect(() => lerTokensCor('--color-foco: red;')).toThrow(/--color-foco/);
  });

  test('lança erro em token declarado em duplicidade', () => {
    // Arrange
    const css = '--color-foco: #8a6318;\n--color-foco: #4a3527;';

    // Act + Assert
    expect(() => lerTokensCor(css)).toThrow(/duplicidade/);
  });

  test('declaração comentada ao lado da ativa NÃO é duplicidade (comentário descontado)', () => {
    // Arrange — caso do achado TS-2: token comentado + mesmo token ativo
    const css = '/* --color-foco: #ffffff; */\n--color-foco: #8a6318;';

    // Act
    const tokens = lerTokensCor(css);

    // Assert
    expect(tokens.size).toBe(1);
    expect(tokens.get('foco')).toBe('#8a6318');
  });

  test('token que existe SÓ dentro de comentário não entra no mapa', () => {
    // Arrange
    const css = '/* --color-antigo: #123456; */\n--color-foco: #8a6318;';

    // Act
    const tokens = lerTokensCor(css);

    // Assert
    expect(tokens.has('antigo')).toBe(false);
    expect(tokens.size).toBe(1);
  });
});

describe('fonte dos tokens', () => {
  test('CTA dourado único: só acao-destaque-forte (#c08a2d); anel escuro tem slot próprio', () => {
    const tokens = lerTokensCorDoRepo();
    expect(tokens.get('acao-destaque-forte')).toBe('#c08a2d');
    expect(tokens.has('acao-destaque')).toBe(false);
    expect(tokens.has('acao-destaque-hover')).toBe(false);
    expect(tokens.get('foco-inverso')).toBe('#d9a644');
  });

  test('CAMINHO_TOKENS aponta para o CSS do app (não a referência antiga)', () => {
    expect(CAMINHO_TOKENS).toBe('src/app/(app)/tokens.css');
    expect(existsSync(CAMINHO_TOKENS)).toBe(true);
  });
});
