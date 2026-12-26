/** O endereço da Confirmação de uma tentativa. */
export const confirmationPath = (reference: string) =>
  `/checkout/confirmacao/${encodeURIComponent(reference)}`

/**
 * A Confirmação de uma tentativa (cobrada, paga ou em análise): pelo roteador e, se ele falhar,
 * numa carga nova (a tela nunca fica parada no Pagamento com a compra feita; P-1190).
 */
export function openConfirmation(router: { replace: (href: string) => void }, reference: string) {
  const confirmation = confirmationPath(reference)
  try {
    router.replace(confirmation)
  } catch {
    location.replace(confirmation)
  }
}

/**
 * A conta saiu com a tela esperando o pagamento (o estado respondeu 401): a Confirmação numa carga
 * nova, que tira a conta da memória. O servidor pede o login e volta para a mesma compra (D-0093).
 */
export const reopenConfirmation = (reference: string) =>
  location.replace(confirmationPath(reference))
