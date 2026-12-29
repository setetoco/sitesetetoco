import { z } from 'zod'

/** O tamanho máximo de um endereço (RFC 5321). */
export const EMAIL_MAX = 254

/** Texto para a cliente: o e-mail mal escrito, em qualquer formulário da loja. */
export const EMAIL_INVALID = 'Digite um e-mail válido, como nome@exemplo.com.'

/**
 * A regra do e-mail da loja, uma só: o cadastro, a troca de e-mail, o código, a Entrega e a guarda
 * do checkout, o contato e o campo da conta (`validateEmail`, em `users`). Sai sem os espaços das
 * pontas. O vazio tem a frase de cada tela, conferida antes.
 */
export const emailSchema = z
  .string(EMAIL_INVALID)
  .trim()
  .max(EMAIL_MAX, EMAIL_INVALID)
  .pipe(z.email(EMAIL_INVALID))
