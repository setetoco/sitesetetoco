import { randomInt } from 'node:crypto'

/**
 * Letras e números sem os que se confundem ao ler ou ditar (0 e O, 1, I e L): 31 símbolos.
 * Sem 'use client' nem dependência do servidor além do `crypto`: a tela e o pedido leem o mesmo.
 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

/** "7K4-P2Q9": 3 + 4 símbolos, ~27 bits (31⁷ ≈ 27,5 bilhões de códigos). */
export const ORDER_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{4}$/

/**
 * Código do pedido que a cliente vê (decisão 7 da parte 5): curto, sorteado e não sequencial,
 * para não mostrar quantas vendas a loja fez. Único no banco: na colisão (rara), a criação do
 * pedido falha, a liquidação é desfeita e o Mercado Pago reenvia o aviso, que sorteia outro.
 */
export function newOrderCode(): string {
  const pick = () => ALPHABET[randomInt(ALPHABET.length)]
  const part = (n: number) => Array.from({ length: n }, pick).join('')
  return `${part(3)}-${part(4)}`
}
