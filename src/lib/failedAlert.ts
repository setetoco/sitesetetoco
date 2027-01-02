/**
 * Um aviso por e-mail que a fila não conseguiu mandar, como o topo do painel o mostra. Mora fora de
 * `src/payments/jobs/failedAlerts.ts`, que o monta: o componente do navegador não importa, nem como
 * tipo, um módulo que alcança segredo.
 */
export type FailedAlert = {
  /** A tarefa da fila. */
  id: number
  subject: string
  /** Quando o aviso entrou na fila: "01/01/2027 às 01:12". */
  when: string
  links: AlertLink[]
  /** Os números no Mercado Pago (pagamento, alerta, reclamação, caso, prazo), numa frase só. */
  payment: string | null
}

/** Um registro do painel que o aviso aponta. */
export type AlertLink = { label: string; url: string }
