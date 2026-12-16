import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Form } from '@payloadcms/plugin-form-builder/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { FormBlock } from '@/blocks/Form/Component'
import { BLOCKED, ROBOT } from '@/lib/turnstileMessages'

/**
 * Formulário do painel (contato): textos aprovados pelo dono (09/12/2026),
 * erro ligado ao campo e falha de envio sem código nem mensagem do servidor.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/RichText', () => ({ RichText: () => <p>Recebido.</p> }))
/** O anti-robô falso (o hook de verdade é provado no checkout): o token, ou o motivo. */
const turnstile = vi.hoisted(() => ({
  getToken:
    vi.fn<
      () => Promise<{ token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }>
    >(),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({ getToken: turnstile.getToken, container: { current: null } }),
}))

const form = {
  id: '7',
  title: 'Contato',
  submitButtonLabel: 'Enviar',
  confirmationType: 'message',
  confirmationMessage: {},
  emails: [],
  fields: [
    { blockType: 'text', name: 'nome', label: 'Nome', required: true },
    { blockType: 'email', name: 'email', label: 'E-mail', required: true },
    { blockType: 'textarea', name: 'mensagem', label: 'Mensagem', required: true },
  ],
} as unknown as Form

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  turnstile.getToken.mockReset()
  turnstile.getToken.mockResolvedValue({ token: 'token-humano' })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  // a caixa de marcar (Radix) mede o próprio tamanho; o jsdom não tem ResizeObserver
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderForm = () => render(<FormBlock enableIntro={false} form={form} />)
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () =>
  act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' })))

describe('formulário de contato', () => {
  test('vazio: "Preencha este campo." em cada obrigatório, ligado ao campo', async () => {
    renderForm()
    await submit()
    expect(screen.getAllByText('Preencha este campo.')).toHaveLength(3)
    const name = screen.getByLabelText('Nome')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    const described = document.getElementById(
      name.getAttribute('aria-describedby')!.split(' ').at(-1)!,
    )
    expect(described?.textContent).toBe('Preencha este campo.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test.each([
    [
      'caixa de escolha',
      {
        blockType: 'select',
        name: 'email',
        label: 'Assunto',
        options: [{ label: 'Dúvida', value: 'duvida' }],
      },
    ],
    ['checkbox', { blockType: 'checkbox', name: 'email', label: 'Aceito' }],
  ])(
    '%s obrigatório vazio: erro ligado ao controle, id sem colidir com a página',
    async (_, field) => {
      render(
        <>
          <input id="email" aria-label="outro campo da página" />
          <FormBlock
            enableIntro={false}
            form={{ ...form, fields: [{ ...field, required: true }] } as unknown as Form}
          />
        </>,
      )
      await submit()
      const control = screen.getByLabelText(field.label)
      expect(control.id).toBe('formulario-email')
      expect(control.getAttribute('aria-invalid')).toBe('true')
      const described = document.getElementById(control.getAttribute('aria-describedby') ?? '')
      expect(described?.textContent).toBe('Preencha este campo.')
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  test('escolha obrigatória vazia: enviar leva o foco a ela', async () => {
    render(
      <FormBlock
        enableIntro={false}
        form={
          {
            ...form,
            fields: [
              {
                blockType: 'select',
                name: 'assunto',
                label: 'Assunto',
                required: true,
                options: [{ label: 'Dúvida', value: 'duvida' }],
              },
            ],
          } as unknown as Form
        }
      />,
    )
    await submit()
    expect(document.activeElement).toBe(screen.getByLabelText('Assunto'))
  })

  test('checkbox obrigatório: marcar depois do erro tira o erro na hora', async () => {
    render(
      <FormBlock
        enableIntro={false}
        form={
          {
            ...form,
            fields: [{ blockType: 'checkbox', name: 'aceite', label: 'Aceito', required: true }],
          } as unknown as Form
        }
      />,
    )
    await submit()
    const box = screen.getByLabelText('Aceito')
    expect(box.getAttribute('aria-invalid')).toBe('true')

    await act(async () => fireEvent.click(box))

    expect(box.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText('Preencha este campo.')).toBeNull()
  })

  test.each(['ana', 'ana@exemplo..com', 'ana@exemplo.c'])(
    'e-mail sem formato (%s): "Informe um e-mail válido." (a regra do checkout)',
    async (email) => {
      renderForm()
      fill('Nome', 'Ana')
      fill('E-mail', email)
      fill('Mensagem', 'Oi')
      await submit()
      expect(screen.getByText('Informe um e-mail válido.')).toBeTruthy()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  test.each([
    [
      'resposta de erro do servidor',
      () =>
        fetchMock.mockResolvedValue(
          Response.json({ errors: [{ message: 'Internal' }] }, { status: 500 }),
        ),
    ],
    ['sem rede', () => fetchMock.mockRejectedValue(new TypeError('sem rede'))],
  ])('%s: aviso em português, sem código nem texto do servidor', async (_, setup) => {
    setup()
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Não foi possível enviar agora. Tente de novo em alguns minutos.',
      ),
    )
    expect(document.body.textContent).not.toMatch(/500|Internal|Something/)
  })

  test('limite por IP (429): a frase do limite, a mesma do resto da loja', async () => {
    fetchMock.mockResolvedValue(Response.json({ errors: [] }, { status: 429 }))
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.',
      ),
    )
  })

  test('enviado: mostra a confirmação do painel', async () => {
    fetchMock.mockResolvedValue(Response.json({ id: 1 }, { status: 201 }))
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() => expect(screen.getByText('Recebido.')).toBeTruthy())
    // o formulário sai da tela: o foco vai para a confirmação, que o leitor de tela lê
    const focused = document.activeElement
    expect(focused).not.toBe(document.body)
    expect(focused?.contains(screen.getByText('Recebido.'))).toBe(true)
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toMatchObject({
      form: '7',
      submissionData: [
        { field: 'nome', value: 'Ana' },
        { field: 'email', value: 'ana@example.com' },
        { field: 'mensagem', value: 'Oi' },
      ],
      turnstileToken: 'token-humano',
    })
  })

  // Anti-robô (decisão 7 da parte 6): sem token, nada vai ao servidor.
  test.each([
    ['não carregou', 'blocked', BLOCKED],
    ['não passou', 'failed', ROBOT],
  ] as const)('a verificação %s: o texto dela, e nada enviado', async (_name, reason, message) => {
    turnstile.getToken.mockResolvedValue({ token: null, reason })
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(message))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy()
  })

  test('a tela saiu antes do token: nada enviado e nada dito', async () => {
    turnstile.getToken.mockResolvedValue({ token: null, reason: 'left' })
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() => expect(turnstile.getToken).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')?.textContent ?? '').toBe('')
  })

  test('o servidor recusou o token (403): o texto do anti-robô', async () => {
    fetchMock.mockResolvedValue(Response.json({ errors: [{ message: ROBOT }] }, { status: 403 }))
    renderForm()
    fill('Nome', 'Ana')
    fill('E-mail', 'ana@example.com')
    fill('Mensagem', 'Oi')
    await submit()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(ROBOT))
  })
})
