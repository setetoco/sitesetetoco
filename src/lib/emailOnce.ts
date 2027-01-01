/**
 * O cabeçalho da chave anti-repetição do Resend: por 24 horas, o pedido com a mesma chave devolve
 * o envio já feito e não entrega de novo (documentação do Resend, "Idempotency Keys"; até 256
 * caracteres). O adaptador (`src/lib/email.ts`) o passa no pedido, nunca dentro do e-mail.
 */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key'

/**
 * A chave do e-mail que a fila tenta de novo: o envio sem resposta no prazo pode ter saído. `scope`
 * diz qual envio é (a tarefa da fila e a conta), com números da loja, nunca um endereço. O
 * adaptador junta a ele o resumo do e-mail: se algo mudou entre as tentativas, o e-mail sai de novo.
 */
export const sendOnceHeaders = (scope: string): Record<string, string> => ({
  [IDEMPOTENCY_HEADER]: scope,
})
