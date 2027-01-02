import type { CollectionBeforeChangeHook } from 'payload'

/**
 * A liberação do alerta de fraude pelo dono (decisão 2 da lista dos avisos do Mercado Pago, D-0115):
 * depois de conferir a compra no painel do Mercado Pago, ele marca "liberar" e salva. O servidor
 * grava a data e a conta, uma vez só; a marca do alerta (`fraudAlertAt`) fica como registro, e a
 * caixa nunca é gravada (campo virtual). Roda depois do `keepServerMarks`, que relê as marcas com a
 * linha travada: só libera o alerta que existe de verdade, e nunca desfaz uma liberação.
 */
export const releaseFraudAlert: CollectionBeforeChangeHook = ({ data, operation, req }) => {
  const asked = data.fraudRelease === true
  delete data.fraudRelease
  if (operation !== 'update' || !req.user || !asked) return data
  if (!data.fraudAlertAt || data.fraudReleasedAt) return data
  return { ...data, fraudReleasedAt: new Date().toISOString(), fraudReleasedBy: req.user.id }
}
