/**
 * A marcação do Card Payment Brick real (SDK JS v2, 01/12/2026), copiada da tela do
 * Pagamento com a chave de teste e a `customization` da loja (sem título, só crédito):
 * os mesmos elementos, papéis, rótulos, `for`, `name` e ícones, sem as classes geradas
 * (mudam a cada versão), os estilos e o endereço dos campos seguros (os iframes ficam
 * vazios). `errors`: depois de "Pagar" com tudo vazio e sem o CPF no `initialization`
 * (a mensagem "Dado obrigatório" no fim da linha de cada campo, depois do ícone do alerta,
 * e o resumo ao lado do "Pagar"; conferido no Brick real em 01/12/2026). Usada pelo teste
 * do remendo (`brick-a11y.int.spec.ts`) e pelo SDK falso do e2e (`fakeMercadoPagoSdk.ts`).
 */
export function brickMarkup({ errors = false } = {}): string {
  const error = (text: string) =>
    errors
      ? `<div><svg role="img" data-testid="sm" viewBox="0 0 12 12" aria-hidden="true" width="13px" height="13px"></svg> <p>${text}</p></div>`
      : ''
  const secure = (label: string, forId: string, boxId: string, name: string, extra = '') => `
    <div>
      <label for="${forId}">${label}</label>
      <div>
        <div id="${boxId}" role="textbox">
          <iframe frameborder="0" allowtransparency="true" scrolling="no" height="100%" width="100%" name="${name}"></iframe>
        </div>
        ${extra}
      </div>
      <iframe aria-hidden="true" tabindex="-1"></iframe>
      ${error('Dado obrigatório')}
    </div>`
  return `
<form data-testid="">
  <div>
    ${secure('Número do cartão', 'card-number-secure-field', 'card-number-container', 'cardNumber')}
    <div>
      ${secure('Data de vencimento', 'expiration-date-secure-field', 'expiration-date-container', 'expirationDate')}
      ${secure(
        'Código de segurança',
        'security-code-secure-field',
        'security-code-container',
        'securityCode',
        `<div><svg data-testid="3" role="img" width="39" height="27" viewBox="0 0 39 27" aria-labelledby="cvv3Title_noFocus"><title id="cvv3Title_noFocus">3 dígitos no verso</title></svg></div>`,
      )}
      <iframe aria-hidden="true" tabindex="-1"></iframe>
    </div>
    <div>
      <label for="HOLDER_NAME">Nome do titular como aparece no cartão</label>
      <input inputmode="text" type="text" name="HOLDER_NAME" placeholder="Maria Santos Pereira" autocomplete="cc-name" />
      <iframe aria-hidden="true" tabindex="-1"></iframe>
      ${error('Dado obrigatório')}
    </div>
    <section>
      <label for="DOCUMENT">Documento do titular</label>
      <div>
        <div data-testid="dropdown">
          <select>
            <option value="CPF">CPF</option>
            <option value="CNPJ">CNPJ</option>
          </select>
          <svg width="12" height="8" viewBox="0 0 12 8"></svg>
        </div>
        <input inputmode="numeric" maxlength="14" type="text" name="DOCUMENT" placeholder="999.999.999-99" />
      </div>
      <iframe aria-hidden="true" tabindex="-1"></iframe>
      ${error('Dado obrigatório')}
    </section>
  </div>
  <div>
    <div data-testid="submit-wrapper">
      ${
        errors
          ? `<div><svg role="img" data-testid="sm" viewBox="0 0 12 12" aria-hidden="true" width="13px" height="13px"></svg> <p>Preencha todos os dados para continuar</p> <svg role="img" width="18" height="18" viewBox="0 0 24 24"></svg></div>`
          : ''
      }
      <div data-testid="submit-button">
        <button aria-label="" type="submit">
          <div><svg role="img" viewBox="0 0 12 18" width="16px" height="16px"></svg><span>Pagar</span></div>
        </button>
      </div>
      <iframe aria-hidden="true" tabindex="-1"></iframe>
    </div>
  </div>
</form>`
}
