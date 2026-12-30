import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  checkTurnstileAtStartup,
  storeHostname,
  TURNSTILE_TEST_SECRET_KEY,
  TURNSTILE_TEST_SITE_KEY,
  turnstileEnv,
  turnstileSiteKey,
  verifyTurnstile,
} from '@/lib/turnstile'

/**
 * Turnstile no servidor (docs/historico/superpowers/specs/2026-11-16-checkout-design.md,
 * Servidor 2): chaves validadas na subida e conferência do token com a
 * Cloudflare (`siteverify`); qualquer falha conta como robô.
 */
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
/** Onde o passe tem de ter sido resolvido, e o que a Cloudflare responde quando foi (P-1721). */
const EXPECTED = { action: 'pagamento', hostname: 'loja.example' } as const
const FROM_STORE = { hostname: 'loja.example', action: 'pagamento' }
const SITE = 'NEXT_PUBLIC_TURNSTILE_SITE_KEY'
const SECRET = 'TURNSTILE_SECRET_KEY'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('variáveis do Turnstile', () => {
  test('em produção, cada variável ausente, vazia ou com espaço para a subida com o nome, nunca o valor', () => {
    const full = { NODE_ENV: 'production', [SITE]: 'site-real', [SECRET]: 'segredo-real' }
    for (const name of [SITE, SECRET]) {
      for (const value of [undefined, '', ' segredo-com-espaco ']) {
        const run = () => turnstileEnv({ ...full, [name]: value })
        expect(run).toThrow(name)
        if (value) expect(run).not.toThrow(value.trim())
      }
    }
  })

  test('em produção, as duas presentes → são as usadas', () => {
    expect(
      turnstileEnv({ NODE_ENV: 'production', [SITE]: 'site-real', [SECRET]: 'segredo-real' }),
    ).toEqual({ siteKey: 'site-real', secretKey: 'segredo-real' })
  })

  test('fora de produção, sem as variáveis → chaves de teste públicas da Cloudflare', () => {
    expect(TURNSTILE_TEST_SITE_KEY).toBe('1x00000000000000000000AA')
    expect(TURNSTILE_TEST_SECRET_KEY).toBe('1x0000000000000000000000000000000AA')
    for (const env of [
      { NODE_ENV: 'test' },
      { NODE_ENV: 'development', [SITE]: '', [SECRET]: '' },
    ]) {
      expect(turnstileEnv(env)).toEqual({
        siteKey: TURNSTILE_TEST_SITE_KEY,
        secretKey: TURNSTILE_TEST_SECRET_KEY,
      })
    }
  })

  test('fora de produção, com as variáveis → são as usadas', () => {
    expect(turnstileEnv({ NODE_ENV: 'development', [SITE]: 'site', [SECRET]: 'segredo' })).toEqual({
      siteKey: 'site',
      secretKey: 'segredo',
    })
  })
})

describe('chave pública para as páginas (sem o segredo junto)', () => {
  test('em produção, devolve só a chave pública e nem lê o segredo', () => {
    expect(turnstileSiteKey({ NODE_ENV: 'production', [SITE]: 'site-real' })).toBe('site-real')
    expect(
      turnstileSiteKey({ NODE_ENV: 'production', [SITE]: 'site-real', [SECRET]: 'segredo-real' }),
    ).toBe('site-real')
  })

  test('em produção, ausente, vazia ou com espaço para com o nome, nunca o valor', () => {
    for (const value of [undefined, '', ' site-com-espaco ']) {
      const run = () => turnstileSiteKey({ NODE_ENV: 'production', [SITE]: value })
      expect(run).toThrow(SITE)
      if (value) expect(run).not.toThrow(value.trim())
    }
  })

  test('fora de produção, ausente ou vazia → chave pública de teste; presente → é a usada', () => {
    expect(turnstileSiteKey({ NODE_ENV: 'development' })).toBe('1x00000000000000000000AA')
    expect(turnstileSiteKey({ NODE_ENV: 'test', [SITE]: '' })).toBe('1x00000000000000000000AA')
    expect(turnstileSiteKey({ NODE_ENV: 'development', [SITE]: 'site' })).toBe('site')
  })
})

describe('chave de teste da Cloudflare em produção', () => {
  const WARNING =
    'Turnstile: chaves de TESTE em produção — o anti-robô não protege a loja. Troque pelas chaves reais antes de vender.'
  const real = {
    NODE_ENV: 'production',
    [SITE]: '0x4AAAAAAAChaveDaLoja',
    [SECRET]: '0x4AAAAAAASegredoDaLoja',
  }
  /** Chaves de teste da doc da Cloudflare (Turnstile → Testing). */
  const testSiteKeys = [
    '1x00000000000000000000AA',
    '2x00000000000000000000AB',
    '1x00000000000000000000BB',
    '2x00000000000000000000BB',
    '3x00000000000000000000FF',
  ]
  const testSecretKeys = [
    '1x0000000000000000000000000000000AA',
    '2x0000000000000000000000000000000AA',
    '3x0000000000000000000000000000000AA',
  ]

  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  test.each([
    ...testSiteKeys.map((key) => [SITE, key]),
    ...testSecretKeys.map((key) => [SECRET, key]),
  ])('produção com %s = %s → um aviso na subida, sem o valor', (name, key) => {
    checkTurnstileAtStartup({ ...real, [name!]: key })
    expect(warn.mock.calls).toEqual([[WARNING]])
  })

  test('produção com as duas de teste → um aviso só', () => {
    checkTurnstileAtStartup({
      NODE_ENV: 'production',
      [SITE]: testSiteKeys[0],
      [SECRET]: testSecretKeys[0],
    })
    expect(warn.mock.calls).toEqual([[WARNING]])
  })

  test('produção com chaves reais → nada', () => {
    checkTurnstileAtStartup(real)
    expect(warn).not.toHaveBeenCalled()
  })

  test('fora de produção, chave de teste é o normal → nada', () => {
    checkTurnstileAtStartup({ NODE_ENV: 'development' })
    checkTurnstileAtStartup({
      NODE_ENV: 'test',
      [SITE]: testSiteKeys[0],
      [SECRET]: testSecretKeys[0],
    })
    expect(warn).not.toHaveBeenCalled()
  })

  test('produção sem a variável → continua parando a subida com o nome', () => {
    expect(() => checkTurnstileAtStartup({ ...real, [SECRET]: undefined })).toThrow(SECRET)
  })

  describe('subida do app', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.resetModules()
    })

    test('produção com chaves de teste: carregar os plugins do Payload avisa', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUSTED_IP_HEADER', 'cf-connecting-ip')
      vi.stubEnv(SITE, testSiteKeys[0]!)
      vi.stubEnv(SECRET, testSecretKeys[0]!)
      vi.resetModules()
      await import('@/plugins')
      expect(warn).toHaveBeenCalledWith(WARNING)
    })

    test('produção com chaves reais: carregar os plugins do Payload não avisa', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUSTED_IP_HEADER', 'cf-connecting-ip')
      vi.stubEnv(SITE, real[SITE])
      vi.stubEnv(SECRET, real[SECRET])
      vi.resetModules()
      await import('@/plugins')
      expect(warn).not.toHaveBeenCalledWith(WARNING)
    })
  })
})

type Sent = { url: string; init: RequestInit }

/** `fetch` falso da Cloudflare: guarda o pedido e responde o que o teste mandar. */
function cloudflare(respond: () => Promise<Response> | Response) {
  const sent: Sent[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return respond()
  }) as unknown as typeof globalThis.fetch
  return { sent, fetch }
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('conferência do token (siteverify)', () => {
  /** Tudo o que foi para o log de erro, numa linha só. */
  let logged: () => string
  /** Tudo o que foi para o log de aviso. */
  let warned: () => string
  beforeEach(() => {
    const lines = (spy: ReturnType<typeof vi.spyOn>) => () =>
      spy.mock.calls.map((call: unknown[]) => call.map(String).join(' ')).join('\n')
    logged = lines(vi.spyOn(console, 'error').mockImplementation(() => {}))
    warned = lines(vi.spyOn(console, 'warn').mockImplementation(() => {}))
  })

  test('POST de formulário com segredo, token e IP; success true → true', async () => {
    const cf = cloudflare(() => json({ success: true, ...FROM_STORE }))
    const ok = await verifyTurnstile('tok-1', '203.0.113.7', {
      fetch: cf.fetch,
      secretKey: 'seg',
      expected: EXPECTED,
    })
    expect(ok).toBe(true)
    expect(cf.sent).toHaveLength(1)
    const { url, init } = cf.sent[0]!
    expect(url).toBe(SITEVERIFY)
    expect(init.method).toBe('POST')
    const body = new URLSearchParams(init.body as URLSearchParams)
    expect(Object.fromEntries(body)).toEqual({
      secret: 'seg',
      response: 'tok-1',
      remoteip: '203.0.113.7',
    })
  })

  test('sem IP → não manda `remoteip`', async () => {
    const cf = cloudflare(() => json({ success: true, ...FROM_STORE }))
    await verifyTurnstile('tok-1', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    const body = new URLSearchParams(cf.sent[0]!.init.body as URLSearchParams)
    expect(body.has('remoteip')).toBe(false)
  })

  test.each([
    [
      'recusado pela Cloudflare',
      () => json({ success: false, 'error-codes': ['invalid-input-response'] }),
    ],
    ['success que não é true', () => json({ success: 'true' })],
    ['resposta sem JSON', () => new Response('<html>erro</html>', { status: 200 })],
    ['HTTP 500', () => json({ success: true, ...FROM_STORE }, 500)],
    [
      'siteverify fora do ar (rede)',
      () => {
        throw new TypeError('fetch failed')
      },
    ],
  ])('%s → false', async (_, respond) => {
    const cf = cloudflare(respond)
    expect(
      await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED }),
    ).toBe(false)
  })

  test('aceito → nada no log', async () => {
    const cf = cloudflare(() => json({ success: true, 'error-codes': [], ...FROM_STORE }))
    await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    expect(logged()).toBe('')
  })

  test('recusa vai para o log com os códigos da Cloudflare, sem token, segredo nem IP', async () => {
    const cf = cloudflare(() =>
      json({ success: false, 'error-codes': ['invalid-input-secret', 'internal-error'] }),
    )
    const ok = await verifyTurnstile('0.TokDoCliente_123', '203.0.113.7', {
      fetch: cf.fetch,
      secretKey: '0x4SegredoDaLoja',
      expected: EXPECTED,
    })
    expect(ok).toBe(false)
    expect(logged()).toBe('Turnstile: recusado (invalid-input-secret, internal-error)')
  })

  // Códigos do siteverify (documentação da Cloudflare, 03/12/2026). Só o token vencido ou
  // repetido é com certeza do visitante; `invalid-input-response` também aparece quando a
  // chave pública e o segredo não são do mesmo widget (problema da loja): fica como erro.
  test('recusa causada pelo visitante (timeout-or-duplicate) → aviso, não erro', async () => {
    const cf = cloudflare(() => json({ success: false, 'error-codes': ['timeout-or-duplicate'] }))
    expect(
      await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED }),
    ).toBe(false)
    expect(warned()).toBe('Turnstile: recusado (timeout-or-duplicate)')
    expect(logged()).toBe('')
  })

  test.each([
    ['missing-input-secret'],
    ['invalid-input-secret'],
    ['missing-input-response'],
    ['invalid-input-response'],
    ['bad-request'],
    ['internal-error'],
    ['codigo-novo-da-cloudflare'],
  ])('recusa por problema da loja ou desconhecida (%s) → erro', async (code) => {
    const cf = cloudflare(() => json({ success: false, 'error-codes': [code] }))
    await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    expect(logged()).toBe(`Turnstile: recusado (${code})`)
    expect(warned()).toBe('')
  })

  test('código do visitante junto com um fora do formato (descartado do log) → erro', async () => {
    const cf = cloudflare(() =>
      json({ success: false, 'error-codes': ['timeout-or-duplicate', 'Codigo_Novo', 42] }),
    )
    await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    expect(logged()).toBe('Turnstile: recusado (timeout-or-duplicate)')
    expect(warned()).toBe('')
  })

  test('código do visitante junto com um da loja → erro', async () => {
    const cf = cloudflare(() =>
      json({ success: false, 'error-codes': ['timeout-or-duplicate', 'invalid-input-secret'] }),
    )
    await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    expect(logged()).toBe('Turnstile: recusado (timeout-or-duplicate, invalid-input-secret)')
    expect(warned()).toBe('')
  })

  test.each([
    ['sem `error-codes`', { success: false }],
    ['`error-codes` que não é lista', { success: false, 'error-codes': 'invalid-input-secret' }],
    ['lista vazia', { success: false, 'error-codes': [] }],
  ])('recusa com %s → log sem código', async (_, body) => {
    const cf = cloudflare(() => json(body))
    await verifyTurnstile('tok', null, { fetch: cf.fetch, secretKey: 'seg', expected: EXPECTED })
    expect(logged()).toBe('Turnstile: recusado (sem código)')
  })

  test('só código no formato da Cloudflare vai para o log: o resto da resposta fica fora', async () => {
    const cf = cloudflare(() =>
      json({
        success: false,
        'error-codes': [
          'timeout-or-duplicate',
          '0.TokDoCliente_123',
          '0x4SegredoDaLoja',
          'linha\nfalsa no log',
          42,
          { cpf: '12345678909' },
          null,
        ],
        hostname: 'loja.example',
      }),
    )
    await verifyTurnstile('0.TokDoCliente_123', null, {
      fetch: cf.fetch,
      secretKey: '0x4SegredoDaLoja',
      expected: EXPECTED,
    })
    expect(logged()).toBe('Turnstile: recusado (timeout-or-duplicate)')
    expect(warned()).toBe('')
  })

  test.each([
    ['de outro site', { hostname: 'outro-site.example', action: 'pagamento' }, true, false],
    ['de outro formulário', { hostname: 'loja.example', action: 'contato' }, false, true],
    ['sem o lugar na resposta', {}, true, true],
  ])(
    'passe aceito pela Cloudflare, mas %s → false, com o log do que não bateu (P-1721)',
    async (_, place, outroSite, outroFormulario) => {
      const cf = cloudflare(() => json({ success: true, ...place }))
      expect(
        await verifyTurnstile('tok', null, {
          fetch: cf.fetch,
          secretKey: 'seg',
          expected: EXPECTED,
        }),
      ).toBe(false)
      expect(vi.mocked(console.error).mock.calls).toEqual([
        ['Turnstile: passe de outro lugar', { outroSite, outroFormulario }],
      ])
    },
  )

  test('o endereço da loja fora do formato → o passe não vale, sem lançar', async () => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'loja-sem-protocolo')
    try {
      expect(storeHostname()).toBe('')
      const cf = cloudflare(() => json({ success: true, ...FROM_STORE }))
      expect(
        await verifyTurnstile('tok', null, {
          fetch: cf.fetch,
          secretKey: 'seg',
          expected: { action: 'pagamento', hostname: storeHostname() },
        }),
      ).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  test('com o segredo de teste da Cloudflare (`example.com`, sem `action`), o lugar não é conferido', async () => {
    const cf = cloudflare(() => json({ success: true, hostname: 'example.com' }))
    expect(
      await verifyTurnstile('tok', null, {
        fetch: cf.fetch,
        secretKey: TURNSTILE_TEST_SECRET_KEY,
        expected: EXPECTED,
      }),
    ).toBe(true)
  })

  test('sem resposta em 5 s → aborta e dá false', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const fetch = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal = init.signal!
        signal.addEventListener('abort', () => reject(signal!.reason))
      })) as unknown as typeof globalThis.fetch
    const result = verifyTurnstile('tok', null, { fetch, secretKey: 'seg', expected: EXPECTED })
    await vi.advanceTimersByTimeAsync(4_999)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await result).toBe(false)
    expect(signal?.aborted).toBe(true)
  })
})

describe('IP do pedido (o mesmo do limite de pedidos, src/lib/rateLimit/clientIp.ts)', () => {
  test('o initiate manda ao siteverify o IP inteiro de clientAddress, não o bloco /64', () => {
    const source = readFileSync('src/payments/mercadopago/initiatePayment.ts', 'utf8')
    expect(source).toMatch(
      /verifyTurnstile\(parsed\.data\.turnstileToken, clientAddress\(req\.headers\)/,
    )
  })
})
