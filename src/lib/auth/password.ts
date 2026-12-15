import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

import type { Payload } from 'payload'

const pbkdf2Async = promisify(pbkdf2)

/**
 * O formato da senha guardada pelo Payload 3.94 (`generatePasswordSaltHash`, que ele não exporta):
 * PBKDF2-SHA256 com o sal em hex, chave de 32 bytes, e um prefixo por número de iterações; sem
 * prefixo, o formato antigo (25 mil iterações, 512 bytes). Se o Payload mudar o formato, o teste
 * da confirmação com a senha certa quebra (tests/int/account-signup.int.spec.ts).
 */
const PREFIXES: Record<string, number> = {
  'pbkdf2-sha256-100k-v1:': 100_000,
  'pbkdf2-sha256-v1:': 600_000,
}
const KEY_LENGTH = 32
const LEGACY = { iterations: 25_000, keyLength: 512 }

function parameters(hash: string) {
  for (const [prefix, iterations] of Object.entries(PREFIXES)) {
    if (hash.startsWith(prefix))
      return { hex: hash.slice(prefix.length), iterations, keyLength: KEY_LENGTH }
  }
  return { hex: hash, ...LEGACY }
}

/**
 * A senha no formato do Payload (o mesmo de `generatePasswordSaltHash`), para gravar numa troca
 * atômica com condição (`db.updateOne` com `where`), que a operação `update` do Payload não faz.
 * O login com essa senha prova o formato (tests/int/account-signup.int.spec.ts).
 */
export async function hashPassword(
  payload: Payload,
  password: string,
): Promise<{ hash: string; salt: string }> {
  const iterations = payload.config.auth.passwordHashIterations
  const prefix = Object.entries(PREFIXES).find(([, n]) => n === iterations)?.[0]
  if (!prefix) throw new Error(`Iterações de senha sem formato conhecido: ${iterations}`)
  const salt = randomBytes(32).toString('hex')
  const raw = await pbkdf2Async(password, salt, iterations, KEY_LENGTH, 'sha256')
  return { hash: `${prefix}${raw.toString('hex')}`, salt }
}

/** A senha digitada é a guardada na conta (o mesmo cálculo do login do Payload). */
export async function passwordMatches(
  stored: { hash?: unknown; salt?: unknown },
  password: string,
): Promise<boolean> {
  if (typeof stored.hash !== 'string' || typeof stored.salt !== 'string') return false
  const { hex, iterations, keyLength } = parameters(stored.hash)
  const typed = await pbkdf2Async(password, stored.salt, iterations, keyLength, 'sha256')
  const saved = Buffer.from(hex, 'hex')
  return typed.length === saved.length && timingSafeEqual(typed, saved)
}

/**
 * O mesmo trabalho de conferir uma senha guardada (PBKDF2 com os parâmetros do Payload): o caminho
 * sem conta leva o mesmo tempo do caminho com conta, e o tempo da resposta não conta se o e-mail
 * tem conta.
 */
export async function equalWork(payload: Payload, password: string): Promise<void> {
  await pbkdf2Async(
    password,
    randomBytes(32).toString('hex'),
    payload.config.auth.passwordHashIterations,
    KEY_LENGTH,
    'sha256',
  )
}
