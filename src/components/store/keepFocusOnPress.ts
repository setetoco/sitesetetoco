import type { MouseEvent } from 'react'

/** Onde o apertar tem trabalho próprio: põe o cursor no texto ou abre a lista. */
const TEXT_ENTRY = 'input:not([type="checkbox"], [type="radio"]), select, textarea'
/** O que se aperta para agir: botão, link, rótulo, caixa e rádio. */
const PRESSABLE = 'button, a, label, input, [role="button"]'

/**
 * Para o `onMouseDownCapture` de um formulário que confere o campo ao sair dele
 * (`mode: 'onBlur'`): apertar um botão, link ou rótulo com o ponteiro não tira
 * o foco do campo em que o cliente está. Sem isto, o apertar tira o foco, o erro
 * do blur entra (ou sai), a tela muda de altura e o controle sai de baixo do
 * ponteiro antes de soltar: o clique se perde (medido no Chrome, na Entrega: o
 * "Continuar", o "Trocar CEP" e o "Voltar ao carrinho" desciam 26 px). O clique
 * segue normal; o campo é conferido quando o foco sair dele (ou no envio), e o
 * teclado não muda. Como no Safari, que não leva o foco ao botão clicado.
 */
export function keepFocusOnPress(event: MouseEvent) {
  const target = event.target as Element
  if (target.closest(TEXT_ENTRY)) return
  if (target.closest(PRESSABLE)) event.preventDefault()
}
