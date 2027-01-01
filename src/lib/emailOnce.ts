import { createHash } from 'node:crypto'

/**
 * O cabeçalho da chave anti-repetição do Resend: por 24 horas, o pedido com a mesma chave devolve
 * o envio já feito e não entrega de novo (documentação do Resend, "Idempotency Keys"; até 256
 * caracteres). O adaptador (`src/lib/email.ts`) o passa no pedido, nunca dentro do e-mail.
 */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key'

/**
 * A chave do e-mail que a fila tenta de novo: o envio sem resposta no prazo pode ter saído. `scope`
 * diz qual envio é (a tarefa da fila e a conta), com números da loja, nunca um endereço. O resumo
 * do conteúdo entra junto porque a mesma chave com outro corpo é recusada (409): se o texto mudou
 * entre as tentativas, o e-mail sai de novo.
 */
export function sendOnceHeaders(
  scope: string,
  message: { to?: unknown; subject?: unknown; text?: unknown },
): Record<string, string> {
  const content = JSON.stringify([message.to, message.subject, message.text])
  const digest = createHash('sha256').update(content).digest('hex')
  return { [IDEMPOTENCY_HEADER]: `${scope}/${digest}` }
}
