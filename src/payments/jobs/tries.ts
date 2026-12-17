import { isolateObjectProperty, type PayloadRequest, type TaskConfig } from 'payload'

/**
 * As tentativas de uma tarefa da fila do pagamento (P-1157, P-1161). O Payload 3.97 conta as
 * tentativas de uma tarefa pelo registro do job (`log`), não pelo `totalTried`: cada entrada da
 * tarefa é uma tentativa que terminou (`getJobTaskStatus`). A falha é a última quando as
 * anteriores já somam o número de novas tentativas da tarefa (`handleTaskError`).
 */

/**
 * O id da tarefa dentro do job: a fila roda cada tarefa avulsa como um fluxo de 1 passo, com o
 * id `'1'` (`runJobs` do Payload).
 */
export const SINGLE_TASK_ID = '1'

type LoggedJob = { log?: { taskSlug: string; taskID: string; state: string }[] | null }

/** As entradas do registro desta tarefa: as tentativas que já terminaram. */
export function triesOf<T extends { taskSlug: string; taskID: string }>(
  job: { log?: T[] | null },
  slug: string | null | undefined,
): T[] {
  return (job.log ?? []).filter(
    (entry) => entry.taskSlug === slug && entry.taskID === SINGLE_TASK_ID,
  )
}

/** As novas tentativas da tarefa depois da 1ª (sem `retries`, nenhuma; como no Payload). */
export function retriesOf(task: Pick<TaskConfig, 'retries'> | undefined): number {
  const retries = task?.retries
  if (typeof retries === 'number') return retries
  return retries?.attempts ?? 0
}

/** A tentativa que começa agora não é a última: se falhar, a fila a repete. */
export function willRetry(job: LoggedJob, slug: string, retries: number): boolean {
  return triesOf(job, slug).length < retries
}

const RETRIED_KEY = 'paymentJobRetried'

/**
 * O `req` de uma tentativa da tarefa, com contexto próprio (a rodada divide o `req` entre as
 * tarefas). `retried`: a fila repete a tarefa se ela falhar; as falhas dela vão ao log como
 * aviso (`logFailure`), e o alerta (nível erro) fica para a última.
 */
export function tryRequest(req: PayloadRequest, { retried }: { retried: boolean }): PayloadRequest {
  const own = isolateObjectProperty(req, 'context')
  own.context = { ...req.context, [RETRIED_KEY]: retried }
  return own
}

/**
 * Registra uma falha que faz a fila repetir a tarefa: aviso numa tentativa do meio, erro (o
 * alerta) na última e fora da fila (o pagamento, o webhook, a conferência). Quem chama monta os
 * campos (o erro só por `safeErrorFields`); a função de log nunca sai daqui (trava dos logs).
 */
export function logFailure(req: PayloadRequest, fields: { msg: string; [key: string]: unknown }) {
  if (req.context?.[RETRIED_KEY] === true) req.payload.logger.warn(fields)
  else req.payload.logger.error(fields)
}
