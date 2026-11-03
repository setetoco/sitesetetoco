import { describe, expect, test } from 'vitest';
import { readRepoWeakFocus, weakFocusClasses, weakFocusLines } from './focus.ts';

/**
 * O anel de foco da loja é o outline global (token `foco`, 2px, ≥ 3:1).
 * Componente não pode escondê-lo nem trocá-lo por anel translúcido ou de outra cor.
 */
describe('weakFocusClasses', () => {
  test.each([
    ['focus-visible:ring-ring/50', 'anel translúcido'],
    ['focus-visible:ring-foco/80', 'anel do token, mas translúcido'],
    ['outline-none', 'esconde o anel global'],
    ['focus:outline-hidden', 'esconde o anel global no foco'],
    ['focus-visible:ring-feedback-erro-texto', 'anel de outra cor'],
    ['focus-visible:outline-borda-padrao', 'outline de outra cor'],
    ['outline-0', 'outline de largura zero'],
    ['focus-visible:outline-0', 'outline de largura zero no foco'],
    ['focus-visible:outline-1', 'outline de 1px no foco'],
    ['focus-visible:outline', 'outline puro (1px) no foco'],
    ['focus-visible:outline-[1px]', 'outline arbitrário fino no foco'],
    ['outline-borda-padrao', 'cor de outline fora do token, sem variante'],
    ['outline-transparent', 'outline transparente'],
    ['group-focus-visible:outline-borda-padrao', 'variante de grupo'],
    ['focus-visible:outline-(--x)', 'cor por variável'],
    ['focus-visible:outline-[#fff]', 'cor arbitrária'],
  ])('reprova %s (%s)', (className) => {
    expect(weakFocusClasses(`className="flex ${className} px-2"`)).toEqual([className]);
  });

  test.each([
    'focus-visible:ring-2 focus-visible:ring-foco',
    'focus-visible:ring-[3px] focus-visible:ring-offset-2',
    'focus-visible:outline-offset-[-2px]',
    'focus:ring-ring',
    'aria-invalid:ring-destructive/20',
    'focus:bg-superficie-elevada',
    'ring-1 ring-borda-padrao',
    'focus-visible:outline-2 focus-visible:outline-foco',
    'outline-dashed outline-offset-4',
    'O outline global usa o token foco.',
  ])('aceita %s', (classNames) => {
    expect(weakFocusClasses(`className="${classNames}"`)).toEqual([]);
  });
});

describe('weakFocusLines', () => {
  test('a exceção vale só para a linha exata, não para o arquivo', () => {
    const fonte = [
      '<main id="conteudo" tabIndex={-1} className="focus:outline-none">',
      '<button className="focus:outline-none">Comprar</button>',
    ].join('\n');
    expect(weakFocusLines('src/app/(app)/layout.tsx', fonte)).toEqual([
      'src/app/(app)/layout.tsx:2: focus:outline-none',
    ]);
  });
});

describe('o repo', () => {
  test('nenhum componente enfraquece o anel de foco', () => {
    expect(readRepoWeakFocus()).toEqual([]);
  });
});
