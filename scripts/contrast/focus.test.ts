import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { DEFAULT_PATTERNS, readRepoWeakFocus, weakFocusClasses, weakFocusLines } from './focus.ts'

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
    expect(weakFocusClasses(`className="flex ${className} px-2"`)).toEqual([className])
  })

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
    expect(weakFocusClasses(`className="${classNames}"`)).toEqual([])
  })
})

describe('weakFocusLines', () => {
  test('a exceção vale só para a linha exata, não para o arquivo', () => {
    const fonte = [
      "className={cn('flex-1 focus:outline-none', checkout && CHECKOUT_BACKGROUND)}",
      '<button className="focus:outline-none">Comprar</button>',
    ].join('\n')
    expect(weakFocusLines('src/components/StoreChrome.tsx', fonte)).toEqual([
      'src/components/StoreChrome.tsx:2: focus:outline-none',
    ])
  })
})

describe('outline apagado fora de classe', () => {
  test.each([
    "style={{ outline: 'none' }}",
    'outline: none;',
    'outline: 0;',
    'outline-style: none;',
    'outline-width: 0;',
    'style={{ outlineWidth: 0 }}',
    'outline-color: transparent;',
  ])('reprova %s', (line) => {
    expect(weakFocusLines('x.css', line)).toHaveLength(1)
  })

  test.each([
    'outline: 2px solid var(--color-foco);',
    'outline-offset: 2px;',
    'outline-color: var(--color-foco-inverso);',
  ])('aceita %s', (line) => {
    expect(weakFocusLines('x.css', line)).toEqual([])
  })

  test('lê também os .css e .scss do app', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'foco-'))
    writeFileSync(path.join(dir, 'a.css'), 'button:focus { outline: none; }\n')
    writeFileSync(path.join(dir, 'b.scss'), '.x { outline-width: 0; }\n')
    expect(readRepoWeakFocus([path.join(dir, '*.css'), path.join(dir, '*.scss')])).toHaveLength(2)
    expect(DEFAULT_PATTERNS).toEqual(['src/**/*.tsx', 'src/**/*.css', 'src/**/*.scss'])
  })
})

describe('o repo', () => {
  test('nenhum componente enfraquece o anel de foco', () => {
    expect(readRepoWeakFocus()).toEqual([])
  })
})
