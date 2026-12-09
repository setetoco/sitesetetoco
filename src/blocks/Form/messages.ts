import type { FieldErrors, FieldValues } from 'react-hook-form'

/** Textos do formulário do painel (contato), aprovados pelo dono em 09/12/2026. */
export const REQUIRED = 'Preencha este campo.'
export const INVALID_EMAIL = 'Informe um e-mail válido.'
export const SEND_FAILED = 'Não foi possível enviar agora. Tente de novo em alguns minutos.'

/** A mensagem do campo, se houver (o react-hook-form guarda o texto da regra que falhou). */
export const errorOf = (errors: FieldErrors<FieldValues>, name: string): string | undefined => {
  const message = errors[name]?.message
  return typeof message === 'string' ? message : undefined
}

/** Id do controle na página: prefixado para não colidir com outro `email` da tela. */
export const fieldId = (name: string) => `formulario-${name}`
