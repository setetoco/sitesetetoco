import React from 'react'

export const BeforeLogin: React.FC = () => {
  return (
    <div>
      <p>
        <b>Painel da loja.</b>
        {' Entrada só para quem administra a loja. Cliente entra pela '}
        <a href={`${process.env.PAYLOAD_PUBLIC_SERVER_URL}/login`}>página de login da loja</a>
        {' para ver conta, pedidos e endereços.'}
      </p>
    </div>
  )
}
