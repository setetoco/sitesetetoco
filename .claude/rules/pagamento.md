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
  - 'src/lib/productPrice.ts'
  - 'src/fields/cartServerFields.ts'
  - 'src/fields/checkoutData.ts'
  - 'src/components/Checkout/**'
  - 'src/plugins/index.ts'
  - 'patches/@payloadcms__plugin-ecommerce*'
---

# Pagamento

Este arquivo é de pagamento. Antes de mudar, ler o fluxo: `docs/03-arquitetura/fluxos/pedido-e-pagamento.md` (as 5 regras que nunca mudam e a lista dos arquivos de pagamento), a fila e os avisos ao dono: `docs/03-arquitetura/fluxos/fila-e-avisos.md`, e a integração: `docs/06-integracoes/mercado-pago.md`.

- O valor vem do banco, recalculado no servidor. Nunca confiar em valor vindo do navegador.
- Pedido só nasce de um pagamento lido na API do Mercado Pago (`settlePayment`). O corpo do webhook nunca é prova.
- Na dúvida, não cobra: responder 409 ou 503 e a tela espera.
- Nenhum dado do cliente (CPF, e-mail, telefone, endereço, referência da tentativa) vai para log.
- Mudar uma tentativa (`transactions`): só por `writeAttempt`/`updatePending` ou pela API do Payload, que gravam o evento do histórico na mesma transação. Nunca `db.updateOne` direto nela (a exceção é a tomada `processing` do `approve`, que fecha como `succeeded`, com o evento, na mesma transação).
- A API de Orders do Mercado Pago muda: conferir a documentação atual antes de escrever.
- Antes do commit: `/code-review`, `/security-review`, `/mp-review` (onde o plugin estiver) e os 2 revisores do Pronto (`docs/07-qualidade/pronto.md`).
- Testes no nível 2: em `tests/int/`, os `mercadopago-*`, `payment-*` e `checkout-*`, e os outros que importam `@/payments` (`git grep -l '@/payments' tests/int`; entre eles `order-withdrawal`, `order-snapshot`, `cart-consumption` e `stock-revalidate-queue`).
- `pnpm test:net` e `pnpm test:sandbox`: no PC e, a cada push, na CI ("Testes com internet"), que não trava a `main`: olhar o resultado à mão.
