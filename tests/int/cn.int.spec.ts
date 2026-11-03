import { readFileSync } from 'node:fs'

import { validators } from 'tailwind-merge'
import { describe, expect, test } from 'vitest'

import { cn } from '@/utilities/cn'
import { TOKEN_SCALES } from '@/utilities/tokenScales'

const words = (s: string) => s.split(' ').sort()

/** O tailwind-merge precisa conhecer cada grupo de token (tokens.css). */
describe('cn: cada grupo de token', () => {
  test('altura de linha convive com o tamanho do texto, em qualquer ordem', () => {
    expect(words(cn('leading-compacta text-base'))).toEqual(['leading-compacta', 'text-base'])
    expect(words(cn('text-base leading-compacta'))).toEqual(['leading-compacta', 'text-base'])
    expect(cn('leading-texto leading-titulo')).toBe('leading-titulo')
  })

  test('tamanho de texto: o último vence e não apaga a cor', () => {
    expect(cn('text-mini text-sm')).toBe('text-sm')
    expect(words(cn('text-mini text-texto-primario'))).toEqual(['text-mini', 'text-texto-primario'])
  })

  test('cor: o último vence e não apaga o tamanho', () => {
    expect(cn('bg-superficie-base bg-acao-primaria')).toBe('bg-acao-primaria')
    expect(cn('text-texto-primario text-feedback-erro-texto')).toBe('text-feedback-erro-texto')
    expect(words(cn('text-feedback-erro-texto text-sm'))).toEqual([
      'text-feedback-erro-texto',
      'text-sm',
    ])
  })

  test('família e peso são grupos diferentes', () => {
    expect(words(cn('font-display font-semiforte'))).toEqual(['font-display', 'font-semiforte'])
    expect(cn('font-texto font-display')).toBe('font-display')
    expect(cn('font-medio font-semiforte')).toBe('font-semiforte')
  })

  test('raio: o último vence', () => {
    expect(cn('rounded-miudo rounded-controle')).toBe('rounded-controle')
    expect(cn('rounded-lg rounded-cartao')).toBe('rounded-cartao')
  })

  test('sombra: tamanho e cor da sombra são grupos diferentes', () => {
    expect(cn('shadow-elevado shadow-sobreposto')).toBe('shadow-sobreposto')
    expect(words(cn('shadow-destaque shadow-acao-primaria'))).toEqual([
      'shadow-acao-primaria',
      'shadow-destaque',
    ])
  })

  test('espaçamento: o último vence', () => {
    expect(cn('h-altura-cabecalho h-12')).toBe('h-12')
    expect(cn('w-full w-coluna-resumo')).toBe('w-coluna-resumo')
  })

  test('largura máxima, letter-spacing, easing e grade', () => {
    expect(cn('max-w-estreito max-w-loja')).toBe('max-w-loja')
    expect(cn('tracking-wide tracking-marcador')).toBe('tracking-marcador')
    expect(cn('ease-in ease-padrao')).toBe('ease-padrao')
    expect(cn('grid-cols-2 grid-cols-tarefa-resumo')).toBe('grid-cols-tarefa-resumo')
  })
})

/** Variáveis declaradas no nível de cima de cada bloco @theme (ignora @keyframes aninhado). */
function themeVariables(rawCss: string): string[] {
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const vars: string[] = []
  for (const start of css.matchAll(/@theme[^{]*\{/g)) {
    let depth = 1
    let declaration = ''
    for (let i = start.index + start[0].length; i < css.length && depth > 0; i++) {
      const ch = css[i]!
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === ';' || ch === '\n') {
        const name = /^\s*--([a-z0-9-]+)\s*:/.exec(declaration)?.[1]
        if (depth === 1 && name) vars.push(name)
        declaration = ''
        continue
      }
      if (depth === 1 && ch !== '{' && ch !== '}') declaration += ch
      else if (ch === '}' && depth === 1) declaration = ''
    }
  }
  return vars
}

/** Todos os namespaces de tema do Tailwind 4: um prefixo mais longo vence (text-shadow ≠ text). */
const TAILWIND_NAMESPACES = [
  ...Object.keys(TOKEN_SCALES),
  'text-shadow',
  'inset-shadow',
  'drop-shadow',
  'blur',
  'perspective',
  'aspect',
  'animate',
].sort((a, b) => b.length - a.length)
const namespaceOf = (v: string) => TAILWIND_NAMESPACES.find((ns) => v.startsWith(`${ns}-`))

describe('leitura dos blocos @theme', () => {
  test('acha as variáveis mesmo com @keyframes dentro do @theme', () => {
    const css = `@theme {
  --animate-girar: girar 1s linear infinite;
  @keyframes girar {
    to { transform: rotate(1turn); }
  }
  --color-nova: #123456;
}`
    expect(themeVariables(css)).toEqual(['animate-girar', 'color-nova'])
  })

  test('--text-shadow-* é do namespace text-shadow, não de text', () => {
    expect(namespaceOf('text-shadow-suave')).toBe('text-shadow')
    expect(namespaceOf('text-mini')).toBe('text')
  })
})

describe('TOKEN_SCALES acompanha os blocos @theme', () => {
  const vars = [
    ...themeVariables(readFileSync('src/app/(app)/tokens.css', 'utf8')),
    ...themeVariables(readFileSync('src/app/(app)/globals.css', 'utf8')),
  ].filter((v) => v !== 'spacing' && !v.includes('--')) // base da progressão e sub-propriedades

  test('todo namespace dos tokens está cadastrado', () => {
    const registered = (v: string) => {
      const ns = namespaceOf(v)
      return ns !== undefined && ns in TOKEN_SCALES
    }
    expect(vars.filter((v) => !registered(v))).toEqual([])
  })

  test('cada nome próprio está na lista e vice-versa', () => {
    for (const [ns, names] of Object.entries(TOKEN_SCALES)) {
      const inCss = vars
        .filter((v) => namespaceOf(v) === ns)
        .map((v) => v.slice(ns.length + 1))
        .filter((n) => n !== 'base' && !validators.isTshirtSize(n)) // escala padrão: o tailwind-merge já conhece
      expect([...new Set(inCss)].sort(), ns).toEqual([...names].sort())
    }
  })
})
