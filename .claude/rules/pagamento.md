---
paths:
  - 'src/payments/**'
  - 'src/lib/payment.ts'
  - 'src/lib/checkout/**'
  - 'src/app/(app)/checkout/**'
  - 'src/collections/Carts/**'
  - 'src/collections/PaymentEvents.ts'
  - 'src/lib/rateLimit/cardRefusals.ts'
  - 'src/lib/orderIssue.ts'
  - 'src/lib/order/ownerEdits.ts'
  - 'src/lib/order/checkDeliveryEdit.ts'
  - 'src/lib/order/keepServerMarks.ts'
  - 'src/lib/order/withdrawal.ts'
  - 'src/lib/stock/stockWrite.ts'
  - 'src/lib/cart/rules.ts'
  - 'src/lib/cart/itemUnits.ts'
  - 'src/lib/productPrice.ts'
  - 'src/fields/cartServerFields.ts'
  - 'src/fields/checkoutData.ts'
  - 'src/fields/itemSnapshot.ts'
  - 'src/fields/checkoutClick.ts'
  - 'src/components/Checkout/**'
  - 'src/plugins/index.ts'
  - 'patches/@payloadcms__plugin-ecommerce*'
---

# Pagamento

Este arquivo é de pagamento. Antes de mudar, ler o fluxo: `docs/03-arquitetura/fluxos/pedido-e-pagamento.md` (as 6 regras que nunca mudam e a lista dos arquivos de pagamento), a fila e os avisos ao dono: `docs/03-arquitetura/fluxos/fila-e-avisos.md`, e a integração: `docs/06-integracoes/mercado-pago.md`.

- O valor vem do banco, recalculado no servidor. Nunca confiar em valor vindo do navegador.
- Pedido só nasce de um pagamento lido na API do Mercado Pago (`settlePayment`). O corpo do webhook nunca é prova.
- O que decide cobrança nunca é mudado à mão (D-0100): a situação da tentativa, o pedido ligado a ela e o carrinho comprado só mudam pela loja, com o que ela lê no Mercado Pago. Campo ou botão novo no painel não abre isso.
- Na dúvida, não cobra: responder 409 ou 503 (502 `confirmando`, no cartão já enviado ao Mercado Pago) e a tela espera.
- Criação no Mercado Pago sem resposta pode ter dado certo: a tentativa fica aberta e é procurada pela referência; repetir, só com a mesma chave e o mesmo corpo. Cancelar é o contrário: chave nova a cada chamada, sem repetição automática, e quem chama lê a order de novo.
- Cartão sem resposta: a tela nunca diz "tente de novo". No Pix pode, porque o servidor confere a tentativa anterior antes.
- Situação do Mercado Pago que a loja não conhece conta como ainda cobrando (`src/lib/checkout/notCharging.ts`).
- Nenhum dado do cliente (CPF, e-mail, telefone, endereço, referência da tentativa) vai para log.
- Mudar uma tentativa (`transactions`): só por `writeAttempt`/`updatePending` ou pela API do Payload, que gravam o evento do histórico na mesma transação. Nunca `db.updateOne` direto nela (a exceção é a tomada `processing` do `approve`, que fecha como `succeeded`, com o evento, na mesma transação).
- A API de Orders do Mercado Pago muda: conferir a documentação atual antes de escrever.
- Antes do commit: `/code-review`, `/security-review`, `/mp-review` (onde o plugin estiver) e os 2 revisores do Pronto (`docs/07-qualidade/pronto.md`).
- Testes no nível 2: em `tests/int/`, os `mercadopago-*`, `payment*`, `admin-payment-*` e `checkout-*`, mais `product-price`, `order-situation`, `cart-server-fields` e `carts-delete`, e os outros que importam `@/payments` (`git grep -l '@/payments' tests/int`; entre eles `order-withdrawal`, `order-snapshot`, `cart-consumption` e `stock-revalidate-queue`).
- `pnpm test:net` e `pnpm test:sandbox`: no PC e, a cada push, na CI ("Testes com internet"), que não trava a `main`: olhar o resultado à mão.
