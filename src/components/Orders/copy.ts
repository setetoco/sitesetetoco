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
  /** Item de pedido antigo sem o nome gravado. */
  unnamedItem: 'Item do pedido',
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
  /** A tela do pedido (passo 8). */
  detail: {
    back: 'Meus pedidos',
    placedOn: (date: string) => `Feito em ${date}`,
    itemsTitle: 'Itens',
    quantity: (n: number) => `Quantidade: ${n}`,
    summaryTitle: 'Resumo',
    subtotal: 'Subtotal',
    shipping: 'Entrega',
    pixDiscount: 'Desconto Pix',
    discount: 'Desconto',
    interest: 'Juros do parcelamento',
    total: 'Total pago',
    paymentMethod: 'Forma de pagamento',
    pix: 'Pix',
    card: 'Cartão de crédito',
    cardInstallments: (n: number) => `Cartão de crédito em ${n}x`,
    deliveryTitle: 'Entrega',
    recipient: (name: string) => `Para ${name}`,
    cep: (cep: string) => `CEP ${cep}`,
    reference: (text: string) => `Referência: ${text}`,
    range: (text: string) => `${text} após a confirmação`,
    arrival: 'chega até',
  },
  /** A desistência pela loja (passo 9, P-1185). */
  withdraw: {
    title: 'Desistir da compra',
    intro:
      'Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Devolvemos todo o valor pago, com o frete.',
    open: 'Desistir da compra',
    confirmTitle: 'Quer mesmo desistir deste pedido?',
    confirmText:
      'A desistência vale para o pedido inteiro. Depois de confirmar, a loja responde por e-mail para combinar a devolução. Dentro dos 7 dias do recebimento, devolvemos todo o valor pago, com o frete.',
    reasonLegend: 'Motivo (opcional)',
    noReason: 'Prefiro não dizer',
    confirm: 'Confirmar desistência',
    back: 'Voltar',
    received: (when: string) => `Desistência recebida em ${when}.`,
    receivedEmail: 'Vamos enviar a confirmação para o seu e-mail.',
    contact: 'Para desistir ou tirar dúvidas sobre este pedido, fale com a loja:',
    contactFooter:
      'Para desistir ou tirar dúvidas sobre este pedido, fale com a loja pelos contatos no fim da página.',
  },
} as const
