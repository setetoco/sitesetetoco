/**
 * Os textos da Entrega (`DeliveryForm`) que quebram em mais linhas conforme a largura. O
 * esqueleto da página (`DeliveryStep`) usa os mesmos, só para ocupar as mesmas linhas.
 */
export const DELIVERY_COPY = {
  identification: 'Usamos o e-mail para confirmar a compra e acompanhar o pedido.',
  // Só compra quem tem conta (D-0036): o e-mail é sempre o da conta, com esta dica.
  accountHint: 'É o e-mail da sua conta e não muda aqui.',
  phoneHint: 'Para a transportadora falar com você, se precisar.',
  cpfHint: 'Obrigatório para emissão da nota fiscal.',
  address: 'Informe onde o pedido deve chegar. Nada é cobrado nesta etapa.',
  cepHint: 'Digite o CEP e buscamos o endereço.',
  cepSearch: 'Não sei meu CEP',
  shipping: 'Todas as opções incluem código de rastreio.',
  shippingWait: 'Preencha o CEP acima para ver as opções e os prazos.',
  submit: 'Continuar para o pagamento',
} as const
