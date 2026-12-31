'use client'

import { useLinkStatus } from 'next/link'
import { createPortal } from 'react-dom'

import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'

/**
 * Dentro de um `<Link>`: enquanto a página de destino não chega, o ícone gira e o leitor de tela
 * ouve "Carregando…". No celular lento, sem isso o link parece não fazer nada. Fica no link, e não
 * num `loading.tsx` da rota: a tela de carregando começaria a resposta antes de a página saber se
 * o pedido é da conta, e o 404 do pedido de outra conta viraria 200.
 *
 * O ícone está sempre lá, apagado: o botão não muda de tamanho ao carregar. O aviso vai para fora
 * do link (no `body`), para o nome do link seguir o mesmo enquanto carrega.
 */
export function LinkPending() {
  const { pending } = useLinkStatus()
  return (
    <>
      <Icon name="loading" className={cn(pending ? 'motion-safe:animate-spin' : 'opacity-0')} />
      {pending ? createPortal(<LoadingAnnouncer />, document.body) : null}
    </>
  )
}
