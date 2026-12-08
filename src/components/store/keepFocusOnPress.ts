/**
 * Para o `onMouseDownCapture` de uma caixa cujos campos são conferidos ao sair deles
 * (o formulário da Entrega e o resumo do carrinho, `mode: 'onBlur'`; o formulário de
 * cartão do Mercado Pago):
 * apertar um botão, link ou rótulo com o ponteiro não tira o foco do campo em que o
 * cliente está. Sem isto, o apertar tira o foco, o erro do blur entra (ou sai), a tela
 * muda de altura e o controle sai de baixo do ponteiro antes de soltar: o clique se
 * perde (medido no Chrome: na Entrega, o "Continuar", o "Trocar CEP" e o "Voltar ao
 * carrinho" desciam 26 px; no Cartão, o "Pagar"; no carrinho, "Finalizar compra" e
 * "Continuar comprando"). O clique segue normal; o campo é
 * conferido quando o foco sair dele (ou no envio), e o teclado não muda. Quem depende
 * de o foco ir ao controle clicado cuida disso por conta própria (a caixa "Sem
 * número" da Entrega). Provado com mouse no Chrome; celular de verdade e Safari: P-2025
 * em `docs/02-planejamento/pendencias.md`.
 *
 * Serve ao evento do React e ao do navegador, e não usa nada de fora dela: o teste do
 * Brick real (`tests/net/card-brick.net.spec.ts`) a leva inteira para a página.
 */
export function keepFocusOnPress(event: { target: EventTarget | null; preventDefault(): void }) {
  // Onde o apertar tem trabalho próprio: põe o cursor no texto ou abre a lista.
  const textEntry = 'input:not([type="checkbox"], [type="radio"]), select, textarea'
  // O que se aperta para agir: botão, link, rótulo, caixa e rádio.
  const pressable = 'button, a, label, input, [role="button"]'
  const target = event.target
  if (!(target instanceof Element) || target.closest(textEntry)) return
  if (target.closest(pressable)) event.preventDefault()
}
