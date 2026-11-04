import Link from 'next/link'
import React from 'react'

export const BeforeLogin: React.FC = () => {
  return (
    <div>
      <p>
        <b>Painel da loja.</b>
        {' Entrada só para quem administra a loja. Cliente entra pela '}
        <Link href="/login">página de login da loja</Link>
        {' para ver conta, pedidos e endereços.'}
      </p>
    </div>
  )
}
