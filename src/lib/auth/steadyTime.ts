/**
 * O tempo mínimo da recusa de `POST /conta/codigo`, contado do começo do pedido. Bem acima do
 * trabalho de qualquer recusa (um PBKDF2 e as idas ao banco): todas saem no mesmo tempo, e ele
 * não diz por que o código foi recusado.
 */
export const CODE_REFUSAL_MS = 1_000

/** Espera o que falta para `floorMs` desde `startedAt`; nada, se o trabalho já passou disso. */
export async function settleAt(startedAt: number, floorMs: number): Promise<void> {
  const left = startedAt + floorMs - Date.now()
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left))
}
