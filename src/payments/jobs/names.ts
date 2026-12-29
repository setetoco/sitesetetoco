/**
 * A fila do pagamento (Jobs do Payload): o trabalho que precisa acontecer depois do pedido,
 * mesmo se o servidor cair no meio (P-1127). Nomes num arquivo só, sem dependência: quem
 * enfileira (settle.ts) não importa a tarefa, que importa o cliente do MP.
 */
export const PAYMENT_QUEUE = 'pagamentos'

/** Cancelar os outros Pix abertos do carrinho comprado (`otherPixTask`). */
export const OTHER_PIX_TASK = 'outrosPix'

/** O e-mail de alerta ao dono, de dinheiro ou do frete parado (`ownerAlertTask`). */
export const OWNER_ALERT_TASK = 'avisoAoDono'

/** A conferência periódica dos pagamentos (`paymentCheckTask`, a cada 10 min). */
export const PAYMENT_CHECK_TASK = 'conferirPagamentos'

/** A limpeza dos contadores vencidos dos limites (`limitsCleanupTask`, a cada hora). */
export const LIMITS_CLEANUP_TASK = 'limparLimites'

/** O e-mail que confirma à cliente a desistência da compra (`customerWithdrawalTask`, P-1185). */
export const CUSTOMER_WITHDRAWAL_TASK = 'confirmarDesistencia'
