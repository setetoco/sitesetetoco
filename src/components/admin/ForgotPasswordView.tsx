import React from 'react'

/**
 * O "esqueci a senha" do painel (`/admin/forgot`), no lugar do formulário do Payload: o pedido
 * do e-mail passa pelo anti-robô da loja (decisão 7 da parte 6), que o formulário do Payload não
 * manda. A conta do painel é a mesma da loja, e o link do e-mail já leva à tela da loja.
 * Entrada na tela da loja por `<a>` (a CSP rígida vale lá dentro, src/lib/csp.ts).
 */
export function ForgotPasswordView() {
  return (
    <div>
      <h1>Esqueci minha senha</h1>
      <p>
        Para criar uma nova senha, peça o link na tela da loja. Ele chega no e-mail da sua conta.
        Depois, entre no painel por /admin.
      </p>
      <p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/forgot-password">Pedir o link na loja</a>
      </p>
      <p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/admin/login">Voltar ao login do painel</a>
      </p>
    </div>
  )
}
