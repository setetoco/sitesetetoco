import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { WithdrawSection } from '@/components/Orders/WithdrawSection'
import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'

import { axeViolations } from '../helpers/axe'

/**
 * O botão "Desistir da compra" na tela do pedido (P-1185, passo 9): pergunta antes ("Quer
 * mesmo…?"), o motivo é opcional, a confirmação vem do servidor (a data e a hora gravadas) e o foco
 * acompanha cada troca. A regra e a gravação estão em `order-withdrawal.int.spec.ts`.
 */
const OPEN = { orderRef: 'K7P-2Q9M', canWithdraw: true, received: null, contact: null }

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

beforeEach(() => {
  refresh.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const openConfirm = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Desistir da compra' }))
const confirm = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
  })

describe('desistir da compra', () => {
  test('pergunta antes, com o foco na pergunta; "Voltar" devolve o foco ao botão sem enviar', async () => {
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    const question = screen.getByRole('heading', { name: 'Quer mesmo desistir deste pedido?' })
    await waitFor(() => expect(document.activeElement).toBe(question))
    expect(screen.getByRole('form', { name: 'Quer mesmo desistir deste pedido?' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Motivo (opcional)' })).toBeTruthy()
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual([
      '',
      'mudei-de-ideia',
      'comprei-errado',
      'achei-outro',
      'outro',
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Desistir da compra' }),
      ),
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // O clique que chega com a tela recém-ligada, antes dos efeitos da montagem (aparelho lento).
  test('clique logo que a tela fica viva: o foco vai à pergunta do mesmo jeito', async () => {
    const EarlyClick = () => {
      useLayoutEffect(() => {
        openConfirm()
      }, [])
      return null
    }
    render(
      <>
        <WithdrawSection {...OPEN} />
        <EarlyClick />
      </>,
    )
    const question = await screen.findByRole('heading', {
      name: 'Quer mesmo desistir deste pedido?',
    })
    expect(document.activeElement).toBe(question)
  })

  test('confirmar: manda o código e o motivo; a confirmação com a hora do servidor, o foco nela, e a página lida de novo', async () => {
    fetchMock.mockReturnValue(
      json(200, { ok: true, pedido: 'K7P-2Q9M', em: '2026-12-15T14:32:00.000Z', nova: true }),
    )
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    fireEvent.click(screen.getByRole('radio', { name: 'Comprei o item errado' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/conta/desistencia')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      pedido: 'K7P-2Q9M',
      motivo: 'comprei-errado',
    })
    const status = await screen.findByRole('status')
    expect(status.textContent).toBe(
      'Desistência recebida em 15 de dezembro de 2026 às 11:32.Vamos enviar a confirmação para o seu e-mail.',
    )
    expect(status.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-15T14:32:00.000Z')
    // O título deixa de chamar para a ação que já foi feita, sem esperar a nova leitura.
    expect(screen.getByRole('region', { name: 'Desistência da compra' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Desistir da compra' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(status))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('sem motivo ("Prefiro não dizer", o padrão, e dá para voltar a ele): o corpo vai só com o pedido', async () => {
    fetchMock.mockReturnValue(json(200, { ok: true, em: '2026-12-15T14:32:00.000Z' }))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    const none = screen.getByRole('radio', { name: 'Prefiro não dizer' }) as HTMLInputElement
    expect(none.checked).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Mudei de ideia' }))
    expect(none.checked).toBe(false)
    fireEvent.click(none)
    expect(none.checked).toBe(true)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
    })
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toEqual({ pedido: 'K7P-2Q9M' })
  })

  // A situação mudou por trás (estorno, contestação, cancelamento): a página lida de novo troca o
  // formulário pelo contato, ou tira a seção inteira. A frase fica, com o foco nela.
  test.each([
    ['o contato entra', <p key="contato">contato da loja</p>],
    ['a seção ficaria vazia', null],
  ])(
    'recusa 409 (%s): a frase fica no lugar do formulário, com o foco, também depois da nova leitura',
    async (_, contact) => {
      fetchMock.mockReturnValue(json(409, { error: WITHDRAWAL_MESSAGES.refused }))
      const { container, rerender } = render(<WithdrawSection {...OPEN} />)
      openConfirm()
      await confirm()
      const notice = screen.getByRole('status')
      expect(notice.textContent).toBe(WITHDRAWAL_MESSAGES.refused)
      expect(document.activeElement).toBe(notice)
      expect(screen.queryByRole('form')).toBeNull()
      expect(screen.queryByRole('button')).toBeNull()
      expect(refresh).toHaveBeenCalledTimes(1)

      rerender(<WithdrawSection {...OPEN} canWithdraw={false} contact={contact} />)
      expect(screen.getByRole('status')).toBe(notice)
      expect(document.activeElement).toBe(notice)
      expect(screen.queryByText('contato da loja') !== null).toBe(contact !== null)
      expect(screen.getByRole('region', { name: 'Desistir da compra' })).toBeTruthy()
      expect(await axeViolations(container)).toEqual([])
    },
  )

  test('sessão vencida (401): a página é lida de novo, e é ela que leva ao login e volta', async () => {
    fetchMock.mockReturnValue(json(401, {}))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    await confirm()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Desistência recebida/)).toBeNull()
  })

  test('o "Enviando…" chega ao leitor de tela, e sai com a resposta', async () => {
    let finish: (value: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    const live = screen.getByRole('status')
    expect(live.textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
    expect(live.textContent).toBe('Enviando…')
    await act(async () => finish(new Response('{}', { status: 503 })))
    expect(live.textContent).toBe('Não foi possível concluir agora. Tente de novo em instantes.')
  })

  test('o botão que confirma é descrito pelo que vai acontecer (quem anda com Tab pula o parágrafo)', () => {
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    const described = screen
      .getByRole('button', { name: 'Confirmar desistência' })
      .getAttribute('aria-describedby')
    expect(document.getElementById(described!)?.textContent).toMatch(
      /^A desistência vale para o pedido inteiro\./,
    )
  })

  test('nada a mostrar (devolvido, cancelado): a seção não aparece', () => {
    const { container } = render(<WithdrawSection {...OPEN} canWithdraw={false} />)
    expect(container.innerHTML).toBe('')
  })

  test.each([
    [429, {}, TOO_MANY_REQUESTS],
    [503, {}, 'Não foi possível concluir agora. Tente de novo em instantes.'],
    // 200 sem a hora do servidor: nunca uma confirmação inventada.
    [200, { ok: true }, 'Não foi possível concluir agora. Tente de novo em instantes.'],
  ])('recusa %i: a mensagem no formulário, sem confirmação', async (code, body, message) => {
    fetchMock.mockReturnValue(json(code, body))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
    })
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.queryByText(/Desistência recebida/)).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Confirmar desistência' })).toBeTruthy()
  })

  test('sem internet: a mensagem da conexão', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar desistência' }))
    })
    expect(await screen.findByText('Sem conexão. Confira a internet e tente de novo.')).toBeTruthy()
  })

  test('dois cliques seguidos: um envio só', async () => {
    let finish: (value: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<WithdrawSection {...OPEN} />)
    openConfirm()
    const confirm = screen.getByRole('button', { name: 'Confirmar desistência' })
    fireEvent.click(confirm)
    fireEvent.click(screen.getByRole('button', { name: /Enviando/ }))
    await act(async () => {
      finish(new Response(JSON.stringify({ em: '2026-12-15T14:32:00.000Z' }), { status: 200 }))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('já pedida: só a confirmação', () => {
    render(<WithdrawSection {...OPEN} canWithdraw={false} received="2026-12-15T02:05:00.000Z" />)
    expect(screen.getByRole('status').textContent).toContain(
      'Desistência recebida em 14 de dezembro de 2026 às 23:05.',
    )
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('acessibilidade (axe): o botão, a pergunta e a confirmação', async () => {
    const { container, rerender } = render(<WithdrawSection {...OPEN} />)
    expect(await axeViolations(container)).toEqual([])
    openConfirm()
    expect(await axeViolations(container)).toEqual([])
    rerender(<WithdrawSection {...OPEN} canWithdraw={false} received="2026-12-15T14:32:00.000Z" />)
    expect(await axeViolations(container)).toEqual([])
  })
})
