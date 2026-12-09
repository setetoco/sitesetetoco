'use client'

import { useEffect, useRef } from 'react'

import { toast } from '@/components/ui/sonner'

export const ITEM_ADDED = 'Item adicionado ao carrinho.'

const EVENT = 'loja:item-adicionado'

/**
 * Mostra que o item entrou no carrinho. O mini-carrinho do cabeçalho, quando
 * está na tela como botão, abre o painel e avisa o leitor de tela (perto do
 * carrinho, sem cobrir a página). Sem ele (em /carrinho é link), vale o toast.
 * O ouvinte marca o evento como tratado (`preventDefault`).
 */
export function showItemAdded() {
  const handled = !window.dispatchEvent(new Event(EVENT, { cancelable: true }))
  if (!handled) toast.success(ITEM_ADDED)
}

/** O mini-carrinho assume o aviso de "item adicionado" enquanto está montado. */
export function useItemAdded(onAdded: () => void) {
  const latest = useRef(onAdded)
  useEffect(() => {
    latest.current = onAdded
  })
  useEffect(() => {
    const listener = (event: Event) => {
      event.preventDefault()
      latest.current()
    }
    window.addEventListener(EVENT, listener)
    return () => window.removeEventListener(EVENT, listener)
  }, [])
}

const ADD_BUTTON_ATTR = 'data-adds-to-cart'

/**
 * Marca o botão que adiciona ao carrinho (o do card e o da página do produto),
 * só enquanto ele adiciona de fato (`adds`; esgotado ou todo o estoque já no
 * carrinho, não). Com o painel do mini-carrinho aberto, o clique nele não conta
 * como clique fora: o painel fica, em vez de fechar e reabrir quando a adição
 * volta do servidor (piscava).
 */
export const addButtonProps = (adds: boolean) => (adds ? { [ADD_BUTTON_ATTR]: '' } : {})

/** O botão de adicionar marcado que contém o alvo do evento (ou ele mesmo), se houver. */
export function addButtonOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(`[${ADD_BUTTON_ATTR}]`) : null
}
