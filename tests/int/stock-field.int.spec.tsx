import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { StockField } from '@/components/admin/StockField'
import { NO_CLIENT_IP } from '@/lib/rateLimit/messages'
import config from '@/payload.config'

type Option = { label: string; value: string }
type SelectProps = {
  inputId: string
  options: Option[]
  value: Option
  onChange: (option: Option) => void
}

/**
 * O estoque no painel (passo 3 da parte 5): criando, o campo comum; depois, o número de verdade
 * (da rota, não da versão aberta) e o "Ajustar estoque", que manda quanto e o motivo.
 */
const ui = vi.hoisted(() => ({
  id: undefined as number | undefined,
  setValue: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@payloadcms/ui', () => ({
  useDocumentInfo: () => ({ id: ui.id, collectionSlug: 'products' }),
  useField: () => ({ setValue: ui.setValue }),
  useConfig: () => ({ config: { serverURL: '', routes: { api: '/api' } } }),
  NumberField: () => <input aria-label="campo comum" />,
  FieldLabel: ({ label, htmlFor }: { label: string; htmlFor?: string }) =>
    htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>,
  // A lista do painel, com a mesma API: o `inputId` liga o rótulo e o `onChange` recebe a opção.
  ReactSelect: ({ inputId, options, value, onChange }: SelectProps) => (
    <select
      id={inputId}
      data-painel="ReactSelect"
      value={value.value}
      onChange={(e) => onChange(options.find((o) => o.value === e.target.value)!)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
  // Como o do painel: `disabled` trava também o clique, e o `extraButtonProps` vence.
  Button: ({
    children,
    disabled,
    onClick,
    extraButtonProps,
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { extraButtonProps?: object }) => (
    <button
      aria-disabled={disabled}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      {...extraButtonProps}
    >
      {children}
    </button>
  ),
  toast: ui.toast,
}))

const props = { path: 'inventory' } as React.ComponentProps<typeof StockField>
let calls: { url: string; init?: RequestInit }[]

beforeEach(() => {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (init?.method === 'POST') {
        const { delta } = JSON.parse(String(init.body)) as { delta: number }
        return delta < -3
          ? Response.json({ error: 'O estoque não pode ficar negativo.' }, { status: 409 })
          : Response.json({ inventory: 3 + delta })
      }
      return Response.json({ inventory: 3 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('estoque no painel', () => {
  test('criando o produto: o campo comum (o estoque inicial), sem ler a rota', () => {
    ui.id = undefined
    render(<StockField {...props} />)
    expect(screen.getByLabelText('campo comum')).toBeTruthy()
    expect(calls).toEqual([])
  })

  test('produto salvo: mostra o estoque de verdade e o põe no formulário sem marcá-lo como mudado', async () => {
    ui.id = 7
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    expect(calls[0]!.url).toBe('/api/products/7/estoque')
    expect(ui.setValue).toHaveBeenCalledWith(3, true)
  })

  test('a leitura do estoque recusada (403, 404): mostra o erro, não fica lendo calada', async () => {
    ui.id = 7
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Sem permissão.' }, { status: 403 })),
    )
    render(<StockField {...props} />)
    await waitFor(() =>
      expect(ui.toast.error).toHaveBeenCalledWith(
        'Não foi possível ler o estoque. Recarregue a página.',
      ),
    )
    // Fica na tela depois de o aviso sumir: ninguém está mais lendo.
    expect(screen.getByText('Não foi possível ler o estoque. Recarregue a página.')).toBeTruthy()
    expect(screen.queryByText('Lendo o estoque…')).toBeNull()
  })

  test('o ajuste usa os campos do painel (número e lista), com o rótulo ligado', async () => {
    ui.id = 7
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    const delta = screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)')
    // O estilo do campo vem da classe do Payload: `.field-type.number input`.
    expect(delta.matches('.field-type.number input[type="number"]')).toBe(true)
    expect(screen.getByLabelText('Motivo').dataset.painel).toBe('ReactSelect')
  })

  test('ajustar: manda quanto e o motivo; mostra o número novo', async () => {
    ui.id = 7
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value: '-2' },
    })
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'perda' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque' }))
    await screen.findByText('1 unidade')
    const post = calls.find((c) => c.init?.method === 'POST')!
    expect(post.url).toBe('/api/products/7/estoque')
    expect(JSON.parse(String(post.init!.body))).toEqual({ delta: -2, reason: 'perda' })
    expect(ui.toast.success).toHaveBeenCalledWith('Estoque ajustado: agora 1.')
  })

  test('ajustar pelo teclado: o botão trava sem perder o foco, no envio e depois', async () => {
    ui.id = 7
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return init?.method === 'POST'
          ? new Promise<Response>((resolve) => (answer = resolve))
          : Response.json({ inventory: 3 })
      }),
    )
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value: '2' },
    })
    const button = screen.getByRole('button', { name: 'Ajustar estoque' }) as HTMLButtonElement
    button.focus()
    fireEvent.click(button)
    // Travado para quem usa e para o leitor de tela, mas não desligado: desligado, o foco iria ao `body`.
    const locked = () => [button.disabled, button.getAttribute('aria-disabled')]
    await waitFor(() => expect(button.textContent).toBe('Ajustando…'))
    expect(locked()).toEqual([false, 'true'])
    fireEvent.click(button)
    await act(async () => answer(Response.json({ inventory: 5 })))
    await screen.findByText('5 unidades')
    expect(button.textContent).toBe('Ajustar estoque')
    expect(locked()).toEqual([false, 'true'])
    expect(document.activeElement).toBe(button)
    // O clique no botão travado não repete o ajuste.
    fireEvent.click(button)
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(1)
  })

  test('o próximo ajuste, digitado antes de a resposta chegar, fica no campo', async () => {
    ui.id = 7
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Promise<Response>((resolve) => (answer = resolve))
          : Response.json({ inventory: 3 }),
      ),
    )
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    const delta = screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)') as HTMLInputElement
    fireEvent.change(delta, { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque' }))
    await screen.findByText('Ajustando…')
    fireEvent.change(delta, { target: { value: '-2' } })
    await act(async () => answer(Response.json({ inventory: 8 })))
    await screen.findByText('8 unidades')
    expect(delta.value).toBe('-2')
  })

  test('recusado pelo limite de pedidos (429, no formato do Payload): mostra o motivo que veio', async () => {
    ui.id = 7
    const fetchMock = vi.mocked(fetch)
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method !== 'POST') return answer(url, init)
      calls.push({ url: String(url), init })
      return Response.json(
        { errors: [{ message: 'Muitas tentativas. Aguarde.' }] },
        { status: 429 },
      )
    })
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque' }))
    await waitFor(() => expect(ui.toast.error).toHaveBeenCalledWith('Muitas tentativas. Aguarde.'))
    // Recusado antes de chegar à loja: nada mudou, nem relê.
    expect(calls.map((c) => c.init?.method ?? 'GET')).toEqual(['GET', 'POST'])
  })

  test.each([
    ['o motivo da loja: mostra o motivo', NO_CLIENT_IP, NO_CLIENT_IP],
    [
      'outro texto (hospedagem, proxy): o aviso de conferir fica',
      'Service Unavailable',
      'Não deu para confirmar o ajuste. Confira o estoque acima antes de repetir.',
    ],
  ])('503 por faltar o IP do cliente, %s, e lê o estoque de novo', async (_, message, shown) => {
    ui.id = 7
    const fetchMock = vi.mocked(fetch)
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method !== 'POST') return answer(url, init)
      calls.push({ url: String(url), init })
      return Response.json({ errors: [{ message }] }, { status: 503 })
    })
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque' }))
    await waitFor(() => expect(ui.toast.error).toHaveBeenCalledWith(shown))
    // Erro do servidor: não se sabe se mudou. Relê, como em toda dúvida, com o motivo à vista.
    await waitFor(() =>
      expect(calls.map((c) => c.init?.method ?? 'GET')).toEqual(['GET', 'POST', 'GET']),
    )
    expect(ui.toast.error).toHaveBeenCalledTimes(1)
  })

  test('recusado (ficaria negativo): mostra o erro da loja e o número não muda', async () => {
    ui.id = 7
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value: '-5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque' }))
    await waitFor(() =>
      expect(ui.toast.error).toHaveBeenCalledWith('O estoque não pode ficar negativo.'),
    )
    expect(screen.getByText('3 unidades')).toBeTruthy()
    // A loja respondeu que nada mudou: nem relê nem apaga o que o dono digitou.
    expect(calls.map((c) => c.init?.method ?? 'GET')).toEqual(['GET', 'POST'])
    expect((screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)') as HTMLInputElement).value).toBe(
      '-5',
    )
  })

  describe('sem a confirmação da loja, o ajuste pode ter sido gravado', () => {
    const UNCONFIRMED = 'Não deu para confirmar o ajuste. Confira o estoque acima antes de repetir.'
    const READ_FAILED = 'Não foi possível ler o estoque. Recarregue a página.'
    const lost = () => {
      throw new TypeError('Failed to fetch')
    }
    const delta = () => screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)') as HTMLInputElement
    const adjust = () => screen.getByRole('button', { name: 'Ajustar estoque' })

    /** Pede +5 com 3 no estoque: a loja grava, e a resposta é `answer`. `reread`: a leitura depois. */
    async function adjustWith(answer: () => Response, reread?: () => Response) {
      ui.id = 7
      let stock = 3
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          calls.push({ url, init })
          if (init?.method === 'POST') {
            stock += (JSON.parse(String(init.body)) as { delta: number }).delta
            return answer()
          }
          return calls.length > 1 && reread ? reread() : Response.json({ inventory: stock })
        }),
      )
      render(<StockField {...props} />)
      await screen.findByText('3 unidades')
      fireEvent.change(delta(), { target: { value: '5' } })
      fireEvent.click(adjust())
      await waitFor(() => expect(ui.toast.error).toHaveBeenCalledWith(UNCONFIRMED))
    }

    test.each<[string, () => Response]>([
      ['a rede cai', lost],
      ['erro do servidor', () => Response.json({ errors: [] }, { status: 500 })],
      ['página de erro da hospedagem', () => new Response('<html>', { status: 502 })],
      ['resposta sem o número', () => new Response('<html>', { status: 200 })],
    ])(
      '%s: mostra o estoque lido de novo, e repetir exige digitar outra vez',
      async (_, answer) => {
        await adjustWith(answer)
        await screen.findByText('8 unidades')
        expect(ui.setValue).toHaveBeenLastCalledWith(8, true)
        expect(delta().value).toBe('')
        expect(adjust().getAttribute('aria-disabled')).toBe('true')
        expect(ui.toast.error).toHaveBeenCalledTimes(1)
        expect(calls.map((c) => c.init?.method ?? 'GET')).toEqual(['GET', 'POST', 'GET'])
      },
    )

    test.each<[string, () => Response]>([
      ['sem rede', lost],
      ['recusada', () => Response.json({}, { status: 503 })],
      ['sem o número', () => Response.json({})],
    ])(
      'a leitura de novo também falha (%s): o número velho sai e não dá para ajustar',
      async (_, reread) => {
        await adjustWith(lost, reread)
        await waitFor(() => expect(ui.toast.error).toHaveBeenLastCalledWith(READ_FAILED))
        expect(screen.queryByText('3 unidades')).toBeNull()
        expect(screen.getByText(READ_FAILED)).toBeTruthy()
        fireEvent.change(delta(), { target: { value: '5' } })
        expect(adjust().getAttribute('aria-disabled')).toBe('true')
      },
    )

    test('a conexão trava sem dar erro: no prazo, o mesmo caminho, no ajuste e na releitura', async () => {
      ui.id = 7
      const stuck = (init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('prazo'))),
        )
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          calls.push({ url, init })
          return calls.length === 1 ? Response.json({ inventory: 3 }) : stuck(init)
        }),
      )
      render(<StockField {...props} />)
      await screen.findByText('3 unidades')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        fireEvent.change(delta(), { target: { value: '5' } })
        fireEvent.click(adjust())
        await act(() => vi.advanceTimersByTimeAsync(60_000))
      } finally {
        vi.useRealTimers()
      }
      expect(ui.toast.error.mock.calls).toEqual([[UNCONFIRMED], [READ_FAILED]])
      expect(screen.getByText(READ_FAILED)).toBeTruthy()
      expect(adjust().getAttribute('aria-disabled')).toBe('true')
    })
  })

  test.each(['', '0', '1.5'])('"%s" não é ajuste: o botão fica desligado', async (value) => {
    ui.id = 7
    render(<StockField {...props} />)
    await screen.findByText('3 unidades')
    fireEvent.change(screen.getByLabelText('Somar ou tirar (ex.: 5 ou -2)'), {
      target: { value },
    })
    expect(
      screen.getByRole('button', { name: 'Ajustar estoque' }).getAttribute('aria-disabled'),
    ).toBe('true')
  })
})

describe('o campo do estoque usa o componente, em produto e em variação', () => {
  test.each(['products', 'variants'])('%s', async (slug) => {
    const resolved = await config
    const fields = resolved.collections.find((c) => c.slug === slug)!.flattenedFields
    const inventory = fields.find((f) => f.name === 'inventory') as {
      admin?: { components?: { Field?: unknown }; disableBulkEdit?: boolean }
    }
    expect(inventory.admin?.components?.Field).toBe('@/components/admin/StockField#StockField')
    // Na edição em massa o número seria descartado ao salvar: o campo não aparece lá.
    expect(inventory.admin?.disableBulkEdit).toBe(true)
  })
})
