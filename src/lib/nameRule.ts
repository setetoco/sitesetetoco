import { z } from 'zod'

/** Texto para a cliente: o nome que falta, incompleto ou com uma parte sem letra. */
const FULL_NAME = 'Digite seu nome e sobrenome.'
const FULL_NAME_MAX = 80
/** Texto para a cliente: o nome acima do máximo. */
const FULL_NAME_TOO_LONG = `Use no máximo ${FULL_NAME_MAX} caracteres.`
/** Texto para a cliente: o nome com emoji, solto ou colado (D-0114); também o do destinatário. */
export const NAME_EMOJI = 'Digite o nome sem emoji.'

/**
 * Um emoji: figura, tom de pele, letra de bandeira ou tecla ("1️⃣"). A junção (U+200D) e o
 * seletor de variação sozinhos não contam: outras escritas usam a junção dentro da palavra.
 */
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u20E3/u

/** Se o texto tem emoji (`EMOJI`). */
export const hasEmoji = (value: string): boolean => EMOJI.test(value)

/**
 * O nome de quem compra, um só para a conta (cadastro e "Minha conta") e para a Entrega: nome e
 * sobrenome, e cada parte com ao menos uma letra de qualquer alfabeto (". .", "1 2" e só
 * símbolos não são nome), e sem emoji, solto ou colado. Ele vai ao pedido, à etiqueta e à nota
 * fiscal. Sai sem os espaços das pontas. Só Zod, sem nada de servidor: roda também no navegador.
 */
export const fullNameSchema = z
  .string(FULL_NAME)
  .trim()
  .max(FULL_NAME_MAX, FULL_NAME_TOO_LONG)
  // Antes da regra das partes, para a frase dizer o que tirar.
  .refine((value) => !hasEmoji(value), NAME_EMOJI)
  .refine((value) => {
    const parts = value.split(/\s+/)
    return value.length >= 3 && parts.length >= 2 && parts.every((part) => /\p{L}/u.test(part))
  }, FULL_NAME)

/** A frase do campo para o nome que não passa na regra; `true` se passa (react-hook-form). */
export const fullNameProblem = (value: string): string | true => {
  const parsed = fullNameSchema.safeParse(value)
  return parsed.success || (parsed.error.issues[0]?.message ?? FULL_NAME)
}
