import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { FindOrderForm } from '@/components/forms/FindOrderForm'

const send = vi.hoisted(() => vi.fn())
vi.mock('@/lib/orders/sendOrderAccessEmail', () => ({ sendOrderAccessEmail: send }))

afterEach(cleanup)
// Chaves: o `mockReset` devolve o mock, e o Vitest roda a função devolvida pelo `beforeEach`
// como limpeza.
beforeEach(() => {
  send.mockReset()
})

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar link' }))

describe('FindOrderForm ("Acompanhar pedido")', () => {
  test('mostra título, texto, campos e botão em português', () => {
    render(<FindOrderForm />)
    expect(screen.getByRole('heading', { level: 1, name: 'Acompanhar pedido' })).toBeTruthy()
    expect(
      screen.getByText(
        'Informe o e-mail usado na compra e o número do pedido. Vamos enviar para esse e-mail um link para ver o pedido.',
      ),
    ).toBeTruthy()
    const email = screen.getByLabelText('E-mail')
    expect(email.getAttribute('type')).toBe('email')
    expect(email.getAttribute('autocomplete')).toBe('email')
    expect(screen.getByLabelText('Número do pedido').getAttribute('inputmode')).toBe('numeric')
    expect(screen.getByRole('button', { name: 'Enviar link' })).toBeTruthy()
  })

  test('começa com o e-mail da conta', () => {
    render(<FindOrderForm initialEmail="ana@exemplo.com" />)
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).value).toBe('ana@exemplo.com')
  })

  test('envio vazio: erros ligados aos campos, resumo com foco e nada enviado', async () => {
    render(<FindOrderForm />)
    submit()
    const summary = await screen.findByRole('region', { name: 'Corrija os campos marcados:' })
    await waitFor(() => expect(document.activeElement).toBe(summary))
    for (const [label, message] of [
      ['E-mail', 'Informe o seu e-mail.'],
      ['Número do pedido', 'Informe o número do pedido.'],
    ]) {
      const field = screen.getByLabelText(label)
      expect(field.getAttribute('aria-invalid')).toBe('true')
      const describedBy = field.getAttribute('aria-describedby') ?? ''
      const texts = describedBy.split(' ').map((id) => document.getElementById(id)?.textContent)
      expect(texts).toContain(message)
    }
    expect(send).not.toHaveBeenCalled()
  })

  test('enviando: botão bloqueado por aria-disabled com "Enviando…"; depois, confirmação com foco no título', async () => {
    let resolve!: (value: { success: boolean }) => void
    send.mockReturnValue(new Promise((r) => (resolve = r)))
    render(<FindOrderForm />)
    fill('E-mail', 'ana@exemplo.com')
    fill('Número do pedido', '42')
    submit()
    const button = await screen.findByRole('button', { name: /Enviando…/ })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(send).toHaveBeenCalledWith({ email: 'ana@exemplo.com', orderID: '42' })

    await act(async () => resolve({ success: true }))
    const heading = screen.getByRole('heading', { level: 1, name: 'Confira o seu e-mail' })
    expect(document.activeElement).toBe(heading)
    expect(
      screen.getByText(
        'Se o e-mail e o número do pedido estiverem certos, você vai receber em instantes um link para ver o pedido.',
      ),
    ).toBeTruthy()
  })

  test('recusa do servidor (limite por IP): a frase dele aparece na região viva', async () => {
    send.mockResolvedValue({ success: false, error: 'Muitas tentativas seguidas.' })
    render(<FindOrderForm />)
    const live = screen.getByRole('status')
    expect(live.textContent).toBe('')
    fill('E-mail', 'ana@exemplo.com')
    fill('Número do pedido', '42')
    submit()
    await waitFor(() => expect(live.textContent).toBe('Muitas tentativas seguidas.'))
    expect(screen.getByRole('button', { name: 'Enviar link' })).toBeTruthy()
  })

  test('falha de rede: frase geral em português', async () => {
    send.mockRejectedValue(new Error('rede'))
    render(<FindOrderForm />)
    fill('E-mail', 'ana@exemplo.com')
    fill('Número do pedido', '42')
    submit()
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Não foi possível enviar agora. Tente de novo em alguns minutos.',
      ),
    )
  })
})
