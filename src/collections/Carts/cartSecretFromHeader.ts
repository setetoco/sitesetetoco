import type { CollectionBeforeOperationHook } from 'payload'

/**
 * O segredo do carrinho de convidado pelo cabeçalho `X-Cart-Secret` (decisão do dono,
 * 07/12/2026): o provider do plugin, com o patch da loja
 * (`patches/@payloadcms__plugin-ecommerce@3.92.1.patch`), não o põe mais na URL, onde ficaria
 * no log da hospedagem. Copiado para o contexto que a regra de acesso do plugin já lê antes da
 * URL (`hasCartSecretAccess`: `req.context.cartSecret ?? req.query.secret`); roda antes da
 * conferência de acesso. Só preenche o contexto vazio: as operações de carrinho do plugin
 * (adicionar, remover, limpar) criam um contexto próprio com o segredo do corpo, que vale.
 * Nos endpoints de pagamento dele (`initiatePayment`, `confirmOrder`), que põem o segredo do
 * corpo na query, o cabeçalho, se vier, é que vale; um diferente só faz o carrinho não ser
 * achado.
 */
export const cartSecretFromHeader: CollectionBeforeOperationHook = ({ args, req }) => {
  const secret = req.headers?.get('x-cart-secret')
  if (secret && !req.context.cartSecret) req.context.cartSecret = secret
  return args
}
