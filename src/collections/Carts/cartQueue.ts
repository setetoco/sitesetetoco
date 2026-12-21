/**
 * A fila, neste processo, das edições de item de cada carrinho (`lockCartEdits.ts`): uma por vez,
 * na ordem de chegada. Quem espera aqui não segura conexão do banco: só a 1ª da fila vai à trava
 * da linha (com prazo, `lockCartForClient`). Sem a fila, cada edição esperava a trava com uma
 * conexão presa, e muitas no mesmo carrinho paravam a loja inteira (P-1728).
 */

/** Quantas edições do mesmo carrinho podem esperar a vez; a seguinte é recusada na hora. */
export const CART_QUEUE_MAX = 20
/** Quanto uma edição espera a vez na fila antes de desistir. */
const CART_QUEUE_WAIT_MS = 8_000

type Queue = { tail: Promise<void>; size: number }
const queues = new Map<string, Queue>()

/** Quantos carrinhos têm fila agora (os testes conferem que ela some ao fim). */
export const queuedCarts = () => queues.size

/**
 * Espera a vez de editar o carrinho `key`. Devolve a função que libera a vez (chamar sempre,
 * num `finally`), ou `null` se a fila está cheia ou a espera passou de `waitMs`: a edição desiste
 * sem ter mexido em nada, e a fila segue para as outras.
 */
export async function takeCartTurn(
  key: string,
  waitMs = CART_QUEUE_WAIT_MS,
): Promise<(() => void) | null> {
  const queue = queues.get(key) ?? { tail: Promise.resolve(), size: 0 }
  if (queue.size >= CART_QUEUE_MAX) return null
  const before = queue.tail
  let release!: () => void
  const done = new Promise<void>((resolve) => (release = resolve))
  // A vez da próxima chega quando esta terminar (ou desistir) E as de antes terminarem.
  const tail = before.then(() => done)
  queue.tail = tail
  queue.size++
  queues.set(key, queue)
  void tail.then(() => {
    queue.size--
    if (queue.tail === tail) queues.delete(key)
  })

  let timer: NodeJS.Timeout | undefined
  const turn = await Promise.race([
    before.then(() => true),
    new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), waitMs))),
  ])
  clearTimeout(timer)
  if (!turn) {
    release()
    return null
  }
  return release
}
