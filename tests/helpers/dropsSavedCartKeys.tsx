import { useEffect, type ReactNode } from 'react'

/**
 * No dev, o StrictMode roda os efeitos do plugin de novo ao montar a página, e o que grava
 * as chaves `cart` e `cart_secret` as apaga (o id do carrinho ainda não chegou); elas voltam
 * com o carrinho. Este efeito, posto acima do provider falso, as apaga logo depois de ele
 * pedir o carrinho salvo. O `useCartState` sozinho (só a chave `cart`) tem o seu, em
 * `cart-state.int.spec.tsx`.
 */
export function DropsSavedCartKeysOnMount({ children }: { children: ReactNode }) {
  useEffect(() => {
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
  }, [])
  return children
}
