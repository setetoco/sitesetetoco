import { z } from 'zod'

/** Texto para a cliente: o nome que falta, incompleto ou com uma parte sem letra. */
export const FULL_NAME = 'Digite seu nome e sobrenome.'
export const FULL_NAME_MAX = 80
/** Texto para a cliente: o nome acima do máximo. */
export const FULL_NAME_TOO_LONG = `Use no máximo ${FULL_NAME_MAX} caracteres.`

/**
 * O nome de quem compra, um só para a conta (cadastro e "Minha conta") e para a Entrega: nome e
 * sobrenome, e cada parte com ao menos uma letra de qualquer alfabeto (". .", "1 2" e só
 * símbolos não são nome). Ele vai ao pedido, à etiqueta e à nota fiscal. Sai sem os espaços das
 * pontas. Só Zod, sem nada de servidor: roda também no navegador.
 */
export const fullNameSchema = z
  .string(FULL_NAME)
  .trim()
  .max(FULL_NAME_MAX, FULL_NAME_TOO_LONG)
  .refine((value) => {
    const parts = value.split(/\s+/)
    return value.length >= 3 && parts.length >= 2 && parts.every((part) => /\p{L}/u.test(part))
  }, FULL_NAME)

/** A frase do campo para o nome que não passa na regra; `true` se passa (react-hook-form). */
export const fullNameProblem = (value: string): string | true => {
  const parsed = fullNameSchema.safeParse(value)
  return parsed.success || (parsed.error.issues[0]?.message ?? FULL_NAME)
}
