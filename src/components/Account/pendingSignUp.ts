import { useMemo, useSyncExternalStore } from 'react'
import { z } from 'zod'

import { emailSchema } from '@/lib/emailRule'
import { fullNameSchema } from '@/lib/nameRule'

/**
 * O cadastro que espera o código (D-0047), guardado nesta aba (`sessionStorage`, some ao fechar a
 * aba): a página recarregada volta ao passo do código, e não ao formulário vazio. Só o nome e o
 * e-mail: a senha nunca é gravada no navegador, e a tela a pede de novo na volta. Sai quando a
 * conta entra (`useFinishSignIn`), em "Corrigir o e-mail" e no "Sair" (`useSignOut`).
 */
export const PENDING_SIGN_UP_KEY = 'conta_cadastro'

// As regras do formulário e da rota (`signUpSchema`): o guardado é lido como dado de fora. O que
// não passa nelas não volta ao passo do código, que não tem os campos para corrigir.
const pendingSchema = z.object({ name: fullNameSchema, email: emailSchema })
export type PendingSignUp = z.infer<typeof pendingSchema>

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

function readRaw(): string | null {
  try {
    return sessionStorage.getItem(PENDING_SIGN_UP_KEY)
  } catch {
    // Bloqueado: a aba não guarda nada, e o passo vive só na memória da página.
    return null
  }
}

export function storePendingSignUp({ name, email }: PendingSignUp): void {
  try {
    sessionStorage.setItem(PENDING_SIGN_UP_KEY, JSON.stringify({ name, email }))
  } catch {
    // Bloqueado ou cheio: o passo do código segue, só não volta depois de recarregar.
  }
  changed()
}

export function forgetPendingSignUp(): void {
  try {
    sessionStorage.removeItem(PENDING_SIGN_UP_KEY)
  } catch {
    // Bloqueado: não há o que apagar.
  }
  changed()
}

function parse(raw: string | null): PendingSignUp | null {
  if (raw === null) return null
  try {
    const parsed = pendingSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * O cadastro por confirmar desta aba, ou `null`. No servidor e na hidratação é sempre `null` (o
 * servidor não vê a aba): o passo do código entra logo depois, sem diferença entre os dois.
 */
export function usePendingSignUp(): PendingSignUp | null {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null)
  return useMemo(() => parse(raw), [raw])
}
