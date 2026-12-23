import { isIP } from 'node:net'

import { isStoreFromAddress } from '@/lib/emailFrom'
import type { Env } from '@/lib/envKey'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { isTurnstileTestKey } from '@/lib/turnstile'

/**
 * Trava da subida da loja no ar (P-1138, P-1713; decisão 1 da parte 6 do checkout). Roda 1 vez,
 * no `register` de `src/instrumentation.ts`, antes de o servidor atender: com algo faltando, o
 * processo encerra com erro (`stopUnlessReady`), e a loja nunca vende com algo faltando ou de teste. Só o que é certo
 * para aqui (variável faltando ou errada); a conta do Mercado Pago é conferida na hora do
 * pagamento (decisão 2), porque uma instabilidade dele não pode derrubar a loja inteira.
 *
 * As conferências que já existem (Cloudinary, Melhor Envio, Turnstile, chave pública do Mercado
 * Pago, e-mail, `TRUSTED_IP_HEADER`) continuam onde estão e valem também fora do ar; esta soma o
 * que só a loja no ar exige. A mensagem traz só o nome da variável, nunca o valor.
 */

/**
 * O teste local de produção (`pnpm test:perf`, no PC e na CI: `next build` + `next start` com o
 * banco de teste, chaves de teste e a fila desligada). Só ele fica de fora da trava, e só com os
 * 2 sinais juntos: esta variável, que só `playwright.perf.config.ts` põe, e o endereço da loja
 * em `http://localhost`. Esquecer algo na hospedagem nunca desliga a trava.
 */
export const LOCAL_PRODUCTION_TEST = 'LOCAL_PRODUCTION_TEST'

const LOCAL_URL = /^http:\/\/localhost(?::\d{1,5})?\/?$/

/** Produção, fora do build e fora do teste local. */
export function isStoreLive(env: Env): boolean {
  if (env.NODE_ENV !== 'production' || env.NEXT_PHASE === 'phase-production-build') return false
  const localTest =
    env[LOCAL_PRODUCTION_TEST] === '1' && LOCAL_URL.test(env.NEXT_PUBLIC_SERVER_URL ?? '')
  return !localTest
}

/** Obrigatórias na loja no ar: vazia, ausente ou com espaço nas pontas é falta. */
const REQUIRED = [
  'DATABASE_URL',
  'PAYLOAD_SECRET',
  'PREVIEW_SECRET',
  // O agendador da hospedagem roda a fila do pagamento pela rota com ele (P-1156): sem ele, a
  // rota o recusa, e nada cancela os outros Pix, confere os pagamentos nem limpa os limites.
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
] as const

/**
 * Os segredos gerados pela loja: longos (`openssl rand -hex 32` dá 64) e todos diferentes, para
 * um vazamento não abrir os outros.
 */
const SECRETS = [
  'PAYLOAD_SECRET',
  'PREVIEW_SECRET',
  'CRON_SECRET',
  'MERCADOPAGO_WEBHOOK_SECRET',
] as const
const OWN_SECRETS = ['PAYLOAD_SECRET', 'PREVIEW_SECRET', 'CRON_SECRET'] as const
const MIN_SECRET_LENGTH = 32

/** Credencial de teste do Mercado Pago (as de produção começam com `APP_USR-`). */
const MP_TEST = /^TEST-/

/** Cabeçalhos que o próprio cliente escreve: com eles, cada pedido viraria um "IP" novo. */
const CLIENT_WRITTEN_HEADERS = ['x-forwarded-for', 'forwarded']
const HEADER_NAME = /^[a-z0-9-]+$/

const isMissing = (value: string | undefined): boolean =>
  typeof value !== 'string' || value.trim() === '' || value !== value.trim()

/**
 * As variáveis que o Next grava no build (`NEXT_PUBLIC_*`): mudar o ambiente depois não muda o que
 * já ficou gravado. Os formulários com anti-robô levam a chave pública do Turnstile assim
 * (src/components/Turnstile/useHumanToken.ts), e o endereço da loja fica gravado nas páginas
 * prontas do build (P-2305). A chave pública do Mercado Pago não entra: é lida a cada pedido.
 */
const BUILT_PUBLIC = ['NEXT_PUBLIC_SERVER_URL', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY'] as const
export type BuiltPublic = Partial<Record<(typeof BUILT_PUBLIC)[number], string>>

/**
 * O valor de cada uma no build: referência literal, que o Next troca pelo valor do build também no
 * servidor (node_modules/next/dist/docs/app/guides/environment-variables.md).
 */
export function builtPublicValues(): BuiltPublic {
  return {
    NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  }
}

/**
 * O que impede a loja no ar de atender, uma linha por variável. Fora do ar, nada. `built`: os
 * valores gravados no build (`builtPublicValues`); diferentes dos da subida, o navegador recebe
 * outros (ex.: build com a chave de teste do Turnstile, e o servidor recusa todo token). O Next só
 * grava as que existiam no build; sem elas, o build já para (Turnstile: `checkTurnstileAtStartup`)
 * ou passa calado (o endereço: o servidor lê o da subida, mas as páginas prontas do build saem com
 * o padrão do `getServerSideURL`, `http://localhost:3000` fora da Vercel; P-2305).
 */
export function startupProblems(env: Env, built?: BuiltPublic): string[] {
  if (!isStoreLive(env)) return []
  const problems = new Map<string, string>()
  const add = (name: string, why: string) => {
    if (!problems.has(name)) problems.set(name, `${name}: ${why}`)
  }
  const present = (name: string) => !isMissing(env[name]) && !problems.has(name)

  for (const name of REQUIRED) {
    if (isMissing(env[name])) add(name, 'precisa estar definida (sem espaços nas pontas).')
  }

  if (present('NEXT_PUBLIC_SERVER_URL') && !isPublicHttps(env.NEXT_PUBLIC_SERVER_URL!)) {
    add('NEXT_PUBLIC_SERVER_URL', 'precisa ser o endereço público da loja, com https://.')
  }

  for (const name of ['MERCADOPAGO_ACCESS_TOKEN', 'NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY']) {
    if (present(name) && MP_TEST.test(env[name]!)) {
      add(name, 'é credencial de TESTE do Mercado Pago; a loja no ar usa as de produção.')
    }
  }
  if (present('MELHOR_ENVIO_ENV') && env.MELHOR_ENVIO_ENV !== 'production') {
    add('MELHOR_ENVIO_ENV', 'precisa ser production.')
  }
  for (const name of ['NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']) {
    if (present(name) && isTurnstileTestKey(env[name]!)) {
      add(name, 'é chave de TESTE da Cloudflare; com ela o anti-robô não protege.')
    }
  }
  if (present('CLOUDINARY_FOLDER') && env.CLOUDINARY_FOLDER !== 'prod') {
    add('CLOUDINARY_FOLDER', 'precisa ser prod.')
  }
  if (present('EMAIL_FROM') && !isStoreFromAddress(env.EMAIL_FROM!)) {
    add(
      'EMAIL_FROM',
      'precisa ser só o endereço do remetente (sem nome), num domínio próprio verificado no Resend (nunca @resend.dev).',
    )
  }
  if (present('TRUSTED_IP_HEADER')) {
    const header = env.TRUSTED_IP_HEADER!.toLowerCase()
    if (!HEADER_NAME.test(header) || CLIENT_WRITTEN_HEADERS.includes(header)) {
      add(
        'TRUSTED_IP_HEADER',
        'precisa ser o cabeçalho que a hospedagem põe e o cliente não escreve (ex.: cf-connecting-ip), nunca x-forwarded-for nem forwarded.',
      )
    }
  }

  for (const name of OWN_SECRETS) {
    const value = env[name]
    if (value && present(name) && value.length < MIN_SECRET_LENGTH) {
      add(name, `precisa ter ${MIN_SECRET_LENGTH} caracteres ou mais (openssl rand -hex 32).`)
    }
  }
  const seen = new Map<string, string>()
  for (const name of SECRETS) {
    const value = env[name]
    if (!value || isMissing(value)) continue
    const first = seen.get(value)
    if (first) add(name, `precisa ser diferente de ${first}.`)
    else seen.set(value, name)
  }

  if (built) {
    for (const name of BUILT_PUBLIC) {
      if (present(name) && built[name] !== env[name]) {
        add(
          name,
          'o build foi feito com outro valor (o navegador recebe o do build): refaça o build.',
        )
      }
    }
  }

  if (env.PAYMENT_QUEUE_AUTORUN_OFF === '1') {
    add('PAYMENT_QUEUE_AUTORUN_OFF', 'é só dos testes; na loja no ar a fila do pagamento roda.')
  }

  return [...problems.values()]
}

/** O texto da subida recusada: a lista inteira, só com nomes. */
const notReady = (problems: string[]) =>
  `A loja não sobe: corrija na configuração do servidor (nunca no código).\n${problems.join('\n')}`

/** Para a subida com a lista inteira, de uma vez. */
export function assertReadyToServe(env: Env, built?: BuiltPublic): void {
  const problems = startupProblems(env, built)
  if (problems.length > 0) throw new Error(notReady(problems))
}

/**
 * O que o `register` chama: com algo faltando, escreve a lista no log (só nomes) e ENCERRA o
 * processo com erro. O Next 16 só registra o erro do `register` e segue atendendo, com 500 em toda
 * página (visto no `next start` do PC, parte 6): um monitor que só olha a porta acharia que subiu,
 * e a hospedagem não voltaria à versão anterior (P-2310). `exit` só muda nos testes.
 */
export function stopUnlessReady(
  env: Env,
  built?: BuiltPublic,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  let problems: string[]
  try {
    problems = startupProblems(env, built)
  } catch (error) {
    // Erro inesperado na conferência: também não sobe. A mensagem dele não vai ao log (pode
    // repetir um valor da configuração): só o nome e o código.
    console.error('A loja não sobe: falha ao conferir a configuração', safeErrorFields(error))
    exit(1)
    return
  }
  if (problems.length === 0) return
  console.error(notReady(problems))
  exit(1)
}

/** `https://` com um nome de domínio de verdade: nem `localhost`, nem IP, nem usuário na URL. */
function isPublicHttps(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  // Sem o ponto final (`localhost.` é o mesmo nome) e com pelo menos um ponto: nome de uma
  // palavra só (`https://intranet`) não é endereço público.
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIP(host) || !host.includes('.')) return false
  return host !== 'localhost' && !host.endsWith('.localhost')
}
