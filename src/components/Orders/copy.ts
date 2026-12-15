/**
 * Textos de Meus pedidos e do resumo da Minha conta (parte 5 do checkout, passo 7).
 * Provisórios: entram no lote de textos do passo 12 para o dono aprovar.
 */
export const ORDERS_COPY = {
  title: 'Meus pedidos',
  /** O nome do pedido para a cliente: o código curto (decisão 7). */
  orderName: (ref: string) => `Pedido ${ref}`,
  items: (count: number) => (count === 1 ? '1 item' : `${count} itens`),
  view: 'Ver pedido',
  empty: {
    title: 'Você ainda não fez nenhum pedido',
    text: 'Quando você comprar, seus pedidos aparecem aqui.',
    action: 'Ver produtos',
  },
  pageOf: (page: number, total: number) => `Página ${page} de ${total}`,
  recent: {
    title: 'Últimos pedidos',
    all: 'Ver todos os pedidos',
  },
} as const
