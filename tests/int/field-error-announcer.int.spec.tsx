import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { BrField } from '@/components/store/BrField'
import { Field } from '@/components/store/Field'
import { Icon } from '@/components/ui/icon'
import { useForm } from 'react-hook-form'

/**
 * O erro que entra quando a cliente sai do campo é dito ao leitor de tela, uma vez, numa região
 * que existe desde o 1º desenho (Formulários 6). O erro do envio não: quem fala é o resumo.
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const Harness = ({ error }: { error?: string }) => (
  <>
    <Field id="nome" label="Nome completo" error={error} />
    <button type="button">outro</button>
  </>
)

const region = () => document.querySelector('[data-slot="field-error-announcer"]')!
const name = () => screen.getByLabelText('Nome completo')

/** Sai do campo: o `blur` de verdade (o `focusout` sobe até a caixa do campo). */
function leave() {
  name().focus()
  screen.getByRole('button', { name: 'outro' }).focus()
}

describe('Field: o erro do blur é anunciado', () => {
  test('a região existe desde o 1º desenho, educada e vazia', () => {
    render(<Harness />)
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(region().textContent).toBe('')
    expect(region().className).toContain('sr-only')
  })

  test('sair do campo e o erro entrar: a região diz o rótulo e o erro', () => {
    const view = render(<Harness />)
    leave()
    view.rerender(<Harness error="Obrigatório." />)
    expect(region().textContent).toBe('Nome completo: Obrigatório.')
    // na tela, o erro segue ligado ao campo
    expect(name().getAttribute('aria-describedby')).toBe('nome-error')
    expect(document.getElementById('nome-error')!.textContent).toBe('Obrigatório.')
  })

  test('o erro que entra sem ela ter saído do campo (o envio): a região fica calada', () => {
    const view = render(<Harness />)
    view.rerender(<Harness error="Obrigatório." />)
    expect(region().textContent).toBe('')
  })

  test('o erro que chega bem depois da saída (uma resposta do servidor): calada', () => {
    const view = render(<Harness />)
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValue(1000)
    leave()
    now.mockReturnValue(1300)
    view.rerender(<Harness error="CEP não encontrado. Confira os números." />)
    expect(region().textContent).toBe('')
  })

  test('o erro sai: a região esvazia; outro erro numa nova saída é dito de novo', () => {
    const view = render(<Harness />)
    leave()
    view.rerender(<Harness error="Obrigatório." />)
    view.rerender(<Harness />)
    expect(region().textContent).toBe('')
    leave()
    view.rerender(<Harness error="Obrigatório." />)
    expect(region().textContent).toBe('Nome completo: Obrigatório.')
  })

  test('outro erro no mesmo campo, sem nova saída: a região esvazia (o texto antigo não fica)', () => {
    const view = render(<Harness />)
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValue(1000)
    leave()
    view.rerender(<Harness error="Obrigatório." />)
    now.mockReturnValue(5000)
    view.rerender(<Harness error="Use até 80 caracteres." />)
    expect(region().textContent).toBe('')
  })
})

function Masked() {
  const { control, setError: fail } = useForm({ defaultValues: { cep: '' } })
  return (
    <>
      <BrField
        control={control}
        name="cep"
        kind="cep"
        label={
          <>
            <Icon name="mapPin" />
            Calcular entrega
          </>
        }
      />
      <button
        type="button"
        onClick={() => fail('cep', { message: 'Informe um CEP válido (8 números).' })}
      >
        errar
      </button>
    </>
  )
}

describe('BrField: o rótulo com ícone', () => {
  test('a região diz o texto do rótulo e o erro', async () => {
    render(<Masked />)
    const input = screen.getByLabelText('Calcular entrega')
    const button = screen.getByRole('button', { name: 'errar' })
    input.focus()
    button.focus()
    await act(async () => fireEvent.click(button))
    expect(region().textContent).toBe('Calcular entrega: Informe um CEP válido (8 números).')
  })
})
