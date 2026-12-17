/**
 * A Confirmação de uma tentativa (cobrada, paga ou em análise): pelo roteador e, se ele falhar,
 * numa carga nova (a tela nunca fica parada no Pagamento com a compra feita; P-1190).
 */
export function openConfirmation(router: { replace: (href: string) => void }, reference: string) {
  const confirmation = `/checkout/confirmacao/${encodeURIComponent(reference)}`
  try {
    router.replace(confirmation)
  } catch {
    location.replace(confirmation)
  }
}
