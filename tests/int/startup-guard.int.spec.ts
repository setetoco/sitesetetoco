// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { describe, expect, test, vi } from 'vitest'

import {
  assertReadyToServe,
  isStoreLive,
  LOCAL_PRODUCTION_TEST,
  startupProblems,
  stopUnlessReady,
} from '@/lib/startup/readyToServe'

/**
 * P-1138, P-1713: a loja no ar não atende sem tudo o que precisa para vender de verdade. A
 * conferência roda 1 vez, no `register` do `src/instrumentation.ts`, antes do 1º pedido; se ela
 * acha falta, o processo encerra com erro (o Next sozinho seguiria atendendo com 500). A mensagem diz só os nomes das variáveis, nunca o valor.
 */
const secret = (seed: string) => seed.repeat(64).slice(0, 64)

/** Uma loja no ar pronta: só valores fictícios, no formato dos de verdade. */
const live = (): Record<string, string | undefined> => ({
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://loja:senha@banco.exemplo.com/loja',
  PAYLOAD_SECRET: secret('a'),
  PREVIEW_SECRET: secret('b'),
  CRON_SECRET: secret('c'),
  NEXT_PUBLIC_SERVER_URL: 'https://www.setetoco.com.br',
  MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-1234-token-falso',
  MERCADOPAGO_WEBHOOK_SECRET: secret('d'),
  NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY: 'APP_USR-chave-publica-falsa',
  CLOUDINARY_CLOUD_NAME: 'nuvem',
  CLOUDINARY_API_KEY: '123',
  CLOUDINARY_API_SECRET: 'segredo-falso',
  CLOUDINARY_FOLDER: 'prod',
  MELHOR_ENVIO_TOKEN: 'token-falso',
  MELHOR_ENVIO_ENV: 'production',
  MELHOR_ENVIO_CONTACT_EMAIL: 'loja@setetoco.com.br',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAAfalsa',
  TURNSTILE_SECRET_KEY: '0x4AAAAAAAsegredofalso',
  RESEND_API_KEY: 're_falsa',
  EMAIL_FROM: 'loja@setetoco.com.br',
  TRUSTED_IP_HEADER: 'cf-connecting-ip',
})

const problemsWith = (change: Record<string, string | undefined>) =>
  startupProblems({ ...live(), ...change })

describe('quando a loja está no ar', () => {
  test('em produção, fora do build', () => {
    expect(isStoreLive(live())).toBe(true)
    expect(isStoreLive({ ...live(), NEXT_PHASE: 'phase-production-build' })).toBe(false)
    expect(isStoreLive({ ...live(), NODE_ENV: 'development' })).toBe(false)
    expect(isStoreLive({ ...live(), NODE_ENV: 'test' })).toBe(false)
  })

  test('o teste local de produção (perf) só fica de fora com os 2 sinais juntos', () => {
    const local = { NEXT_PUBLIC_SERVER_URL: 'http://localhost:3000' }
    expect(isStoreLive({ ...live(), ...local, [LOCAL_PRODUCTION_TEST]: '1' })).toBe(false)
    // Um sinal só não basta: esquecer algo na hospedagem nunca desliga a trava.
    expect(isStoreLive({ ...live(), [LOCAL_PRODUCTION_TEST]: '1' })).toBe(true)
    expect(isStoreLive({ ...live(), ...local })).toBe(true)
    for (const url of [
      'http://localhost.exemplo.com',
      'https://localhost:3000',
      'http://localhost:3000@exemplo.com',
    ]) {
      expect(
        isStoreLive({ ...live(), NEXT_PUBLIC_SERVER_URL: url, [LOCAL_PRODUCTION_TEST]: '1' }),
      ).toBe(true)
    }
  })

  test('a configuração do perf liga o teste local, e nenhuma outra', () => {
    expect(readFileSync('playwright.perf.config.ts', 'utf8')).toContain(
      `${LOCAL_PRODUCTION_TEST}: '1'`,
    )
    // Fora do perf, o nome só aparece no próprio módulo da trava, nos testes e nos docs.
    const files = execFileSync('git', ['grep', '--untracked', '-l', '-I', LOCAL_PRODUCTION_TEST], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n')
      .filter((file) => !file.startsWith('docs/') && !file.startsWith('tests/'))
    expect(files.sort()).toEqual(['playwright.perf.config.ts', 'src/lib/startup/readyToServe.ts'])
  })
})

describe('o que a loja no ar exige', () => {
  test('pronta: nada a corrigir', () => {
    expect(startupProblems(live())).toEqual([])
    expect(() => assertReadyToServe(live())).not.toThrow()
  })

  test('fora do ar (dev, testes, build, perf local), nada é conferido aqui', () => {
    expect(startupProblems({ NODE_ENV: 'development' })).toEqual([])
    expect(
      startupProblems({ NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build' }),
    ).toEqual([])
  })

  test.each([
    'DATABASE_URL',
    'PAYLOAD_SECRET',
    'PREVIEW_SECRET',
    'CRON_SECRET',
    'NEXT_PUBLIC_SERVER_URL',
    'MERCADOPAGO_ACCESS_TOKEN',
    'MERCADOPAGO_WEBHOOK_SECRET',
    'NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'CLOUDINARY_FOLDER',
    'MELHOR_ENVIO_TOKEN',
    'MELHOR_ENVIO_ENV',
    'MELHOR_ENVIO_CONTACT_EMAIL',
    'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'TRUSTED_IP_HEADER',
  ])('sem %s (ausente, vazia ou com espaço), recusa com o nome', (name) => {
    for (const value of [undefined, '', '   ', ` ${live()[name]}`]) {
      const problems = problemsWith({ [name]: value })
      expect(problems.some((problem) => problem.startsWith(`${name}:`))).toBe(true)
    }
  })

  test.each([
    ['NEXT_PUBLIC_SERVER_URL', 'http://www.setetoco.com.br'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://localhost:3000'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://127.0.0.1'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://localhost.'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://loja.localhost.'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://intranet'],
    ['NEXT_PUBLIC_SERVER_URL', 'www.setetoco.com.br'],
    ['MERCADOPAGO_ACCESS_TOKEN', 'TEST-1234-token-de-teste'],
    ['NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY', 'TEST-chave-de-teste'],
    ['MELHOR_ENVIO_ENV', 'sandbox'],
    ['NEXT_PUBLIC_TURNSTILE_SITE_KEY', '1x00000000000000000000AA'],
    ['TURNSTILE_SECRET_KEY', '2x0000000000000000000000000000000AA'],
    ['CLOUDINARY_FOLDER', 'test'],
    ['CLOUDINARY_FOLDER', 'dev'],
    ['PAYLOAD_SECRET', 'curto-demais'],
    ['PREVIEW_SECRET', 'curto-demais'],
    ['CRON_SECRET', 'curto-demais'],
    ['CRON_SECRET', ' curto-demais '],
    ['CRON_SECRET', `${secret('c')} `],
    ['TRUSTED_IP_HEADER', 'x-forwarded-for'],
    ['TRUSTED_IP_HEADER', 'X-Forwarded-For'],
    ['TRUSTED_IP_HEADER', 'forwarded'],
    ['TRUSTED_IP_HEADER', 'cf connecting ip'],
    ['EMAIL_FROM', 'onboarding@resend.dev'],
    ['EMAIL_FROM', 'Loja <loja@setetoco.com.br>'],
    ['PAYMENT_QUEUE_AUTORUN_OFF', '1'],
  ])('%s errada: recusa com o nome, nunca o valor', (name, value) => {
    const problems = problemsWith({ [name]: value })
    expect(problems.some((problem) => problem.startsWith(`${name}:`))).toBe(true)
    // O nome do cabeçalho não é segredo, e a mensagem cita os proibidos.
    if (name !== 'TRUSTED_IP_HEADER') expect(problems.join('\n')).not.toContain(value)
  })

  // P-1156: sem ele, a rota da fila recusa o agendador da hospedagem, e a fila (cancelar os
  // outros Pix, conferir os pagamentos, limpar os limites) nunca roda.
  test('sem CRON_SECRET: recusa (o agendador não rodaria a fila pela rota)', () => {
    for (const value of [undefined, '', '   ']) {
      expect(problemsWith({ CRON_SECRET: value })).toEqual([
        'CRON_SECRET: precisa estar definida (sem espaços nas pontas).',
      ])
    }
  })

  test('segredos repetidos entre si: recusa (um vazamento não abre os outros)', () => {
    const same = secret('x')
    for (const [a, b] of [
      ['PAYLOAD_SECRET', 'PREVIEW_SECRET'],
      ['PAYLOAD_SECRET', 'CRON_SECRET'],
      ['PREVIEW_SECRET', 'MERCADOPAGO_WEBHOOK_SECRET'],
      ['CRON_SECRET', 'MERCADOPAGO_WEBHOOK_SECRET'],
    ]) {
      const problems = problemsWith({ [a]: same, [b]: same })
      expect(problems.some((problem) => problem.startsWith(`${b}:`))).toBe(true)
    }
  })

  test('chave pública do Mercado Pago de teste com token de produção: recusa', () => {
    const problems = problemsWith({ NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY: 'TEST-chave-de-teste' })
    expect(problems.length).toBeGreaterThan(0)
  })

  test('várias faltas: uma linha por variável, e a falha lista todas de uma vez', () => {
    const env = { ...live(), PREVIEW_SECRET: undefined, MELHOR_ENVIO_ENV: 'sandbox' }
    expect(startupProblems(env)).toHaveLength(2)
    expect(() => assertReadyToServe(env)).toThrow(/PREVIEW_SECRET[\s\S]*MELHOR_ENVIO_ENV/)
  })

  test('build feito com outro NEXT_PUBLIC_* (o do navegador) não sobe', () => {
    const built = {
      NEXT_PUBLIC_SERVER_URL: live().NEXT_PUBLIC_SERVER_URL,
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: live().NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    }
    expect(startupProblems(live(), built)).toEqual([])
    // Build com a chave de teste: o navegador a leva, e o servidor recusaria todo token.
    expect(
      startupProblems(live(), {
        ...built,
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      }),
    ).toEqual([expect.stringMatching(/^NEXT_PUBLIC_TURNSTILE_SITE_KEY: .*refaça o build/)])
    expect(
      startupProblems(live(), { ...built, NEXT_PUBLIC_SERVER_URL: 'https://outra.com.br' }),
    ).toEqual([expect.stringMatching(/^NEXT_PUBLIC_SERVER_URL: .*refaça o build/)])
    expect(() =>
      assertReadyToServe(live(), { ...built, NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'x' }),
    ).toThrow(/NEXT_PUBLIC_TURNSTILE_SITE_KEY/)
    // A referência literal, que o Next troca pelo valor do build.
    const source = readFileSync('src/lib/startup/readyToServe.ts', 'utf8')
    expect(source).toContain('NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL,')
    expect(source).toContain(
      'NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,',
    )
  })

  test('a mensagem nunca traz valor de segredo', () => {
    const env = { ...live(), PAYLOAD_SECRET: 'segredo-curto-vazado', CRON_SECRET: 'outro-curto' }
    let message = ''
    try {
      assertReadyToServe(env)
    } catch (error) {
      message = String(error)
    }
    expect(message).toContain('PAYLOAD_SECRET')
    expect(message).not.toContain('segredo-curto-vazado')
    expect(message).not.toContain('outro-curto')
  })
})

describe('a subida recusada encerra o processo', () => {
  test('com algo faltando: só os nomes no log e saída com erro; pronta: segue', () => {
    const exit = vi.fn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      stopUnlessReady({ ...live(), PREVIEW_SECRET: 'curto-vazado' }, undefined, exit)
      expect(exit).toHaveBeenCalledExactlyOnceWith(1)
      expect(log).toHaveBeenCalledOnce()
      expect(String(log.mock.calls[0]![0])).toContain('PREVIEW_SECRET')
      expect(String(log.mock.calls[0]![0])).not.toContain('curto-vazado')

      exit.mockClear()
      stopUnlessReady(live(), undefined, exit)
      expect(exit).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  test('erro inesperado na conferência: também encerra, e o log leva só o nome do erro', () => {
    const exit = vi.fn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const env = new Proxy(live(), {
        get(target, key) {
          if (key === 'PREVIEW_SECRET') throw new TypeError('valor-vazado-no-erro')
          return Reflect.get(target, key)
        },
      })
      stopUnlessReady(env, undefined, exit)
      expect(exit).toHaveBeenCalledExactlyOnceWith(1)
      expect(log).toHaveBeenCalledOnce()
      expect(JSON.stringify(log.mock.calls)).toContain('TypeError')
      expect(JSON.stringify(log.mock.calls)).not.toContain('valor-vazado')
    } finally {
      log.mockRestore()
    }
  })
})

describe('src/instrumentation.ts', () => {
  test('confere no servidor Node, antes de atender, e não importa o Payload', () => {
    const source = readFileSync('src/instrumentation.ts', 'utf8')
    expect(source).toMatch(/export async function register\(\)/)
    expect(source).toContain("process.env.NEXT_RUNTIME !== 'nodejs'")
    expect(source).toContain('stopUnlessReady(process.env, builtPublicValues())')
    // Subir o Payload aqui criaria outra cópia dos módulos da loja (outra camada do build).
    expect(source).not.toMatch(/getPayload|['"]payload['"]|payload\.config/)
  })
})
