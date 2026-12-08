/**
 * O aviso do checkout sem JavaScript (spec "Telas" 18; docs/04-frontend/formularios.md Formulários 7), no
 * estilo do da `/carrinho`: logo abaixo do `h1` de cada tela. O que a tela só mostra com
 * JavaScript (o esqueleto, o formulário, os botões) fica num bloco `noscript:hidden`:
 * sem JavaScript sobra só o aviso, nunca um esqueleto eterno nem um botão morto.
 */
export function CheckoutNoScript() {
  return (
    <noscript>
      <p className="rounded-cartao bg-superficie-elevada px-6 py-10 text-center text-base text-texto-secundario">
        Ative o JavaScript para finalizar a compra.
      </p>
    </noscript>
  )
}
