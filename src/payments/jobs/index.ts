import type { JobsConfig, Payload } from 'payload'

import { isAdmin } from '@/access/isAdmin'

import { mercadoPagoGateway } from '@/payments/mercadopago/client'

import { canRunJobs } from './access'
import { chargebackNoticeTask } from './chargebackNotice'
import { customerWithdrawalTask } from './customerWithdrawal'
import { fraudAlertTask } from './fraudAlert'
import { limitsCleanupTask } from './limitsCleanup'
import { PAYMENT_QUEUE } from './names'
import { otherPixTask } from './otherPixTask'
import { ownerAlertTask } from './ownerAlert'
import { paymentCheckTask } from './paymentCheck'

/**
 * A fila do pagamento (Jobs do Payload, D-0037): o trabalho que precisa acontecer depois do
 * pedido, gravado na mesma transação dele. Quem roda na loja no ar: o agendador da
 * hospedagem (a ligar, P-1156), que chama `/api/payload-jobs/run?queue=pagamentos` a cada minuto
 * com o `CRON_SECRET` (sem o `queue`, a rota roda só a fila `default`); e, só para as tarefas
 * curtas, o `kickPaymentQueue` (`kick.ts`), logo depois da resposta. O `autoRun`, também a cada
 * minuto, não basta nem num servidor que fica de pé: só liga depois do 1º pedido à `/api` ou ao
 * painel naquele processo. Nos testes, nunca sozinha: cada teste roda a fila na mão.
 * Só o admin enfileira, cancela ou roda pela API (o padrão do Payload deixa a cliente).
 */
export const paymentJobs: JobsConfig = {
  access: { run: canRunJobs, queue: isAdmin, cancel: isAdmin },
  tasks: [
    otherPixTask(mercadoPagoGateway),
    ownerAlertTask,
    paymentCheckTask(mercadoPagoGateway),
    customerWithdrawalTask,
    limitsCleanupTask,
    chargebackNoticeTask(mercadoPagoGateway),
    fraudAlertTask(),
  ],
  // A cada minuto: agenda a conferência periódica (`paymentCheckTask`, a cada 10 min) e roda a
  // fila. Sem a fila ligada (testes, e2e, perf), nem agenda: não deixa conferência no banco.
  autoRun: () => [
    {
      cron: '* * * * *',
      queue: PAYMENT_QUEUE,
      limit: 20,
      disableScheduling: !autoRunOn(process.env),
    },
  ],
  // Uma tarefa por chave de cada vez (a chave de cada tarefa: `otherPixTask`).
  enableConcurrencyControl: true,
  shouldAutoRun: (_payload: Payload) => autoRunOn(process.env),
}

/**
 * Nos testes (`NODE_ENV=test`), nunca. O servidor do e2e e do perf usa o banco de teste e sobe
 * com `PAYMENT_QUEUE_AUTORUN_OFF=1`: sem ele, rodaria as tarefas que os testes deixaram e a
 * conferência periódica, com o MP de verdade. Vale também com `NODE_ENV=production`, porque o
 * perf sobe com `next start`. Na hospedagem a variável nunca existe (checklist do lançamento).
 */
function autoRunOn(env: NodeJS.ProcessEnv): boolean {
  if (env.PAYMENT_QUEUE_AUTORUN_OFF === '1') return false
  return env.NODE_ENV !== 'test'
}
