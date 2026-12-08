import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { useForm } from 'react-hook-form'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { BrField } from '@/components/store/BrField'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'

import { axeViolations } from '../helpers/axe'

afterEach(cleanup)

const ERRORS = [
  { fieldId: 'email', message: 'Informe o e-mail.' },
  { fieldId: 'cpf', message: 'Informe o CPF.' },
]

type Props = { errors: typeof ERRORS; focusKey?: number; onLeave?: () => void }

/** Um formulário de verdade: um `Field` simples e um `BrField` com máscara. */
function Form({ errors, focusKey, onLeave }: Props) {
  const { control } = useForm<{ cpf: string }>({ defaultValues: { cpf: '' } })
  return (
    <form noValidate>
      <ErrorSummary errors={errors} focusKey={focusKey} onLeave={onLeave} />
      <Field id="email" label="E-mail" error="Informe o e-mail." />
      <BrField control={control} name="cpf" kind="cpf" label="CPF" />
    </form>
  )
}

const summary = () => screen.getByRole('region', { name: 'Corrija os campos marcados:' })

/**
 * O clique do mouse: o `mousedown` põe o foco no link antes do `click` (o `fireEvent.click`
 * sozinho não foca). Devolve `false` quando alguém cancelou o clique (o `#` não é seguido).
 */
function clickLink(name: string) {
  const link = screen.getByRole('link', { name })
  link.focus()
  return fireEvent.click(link)
}

describe('ErrorSummary (docs/04-frontend/formularios.md, Formulários 4)', () => {
  test('sem erros não renderiza nada', () => {
    const { container } = render(<ErrorSummary errors={[]} />)
    expect(container.innerHTML).toBe('')
  })

  test('com 2 erros: título e um link por erro, na ordem dos campos', () => {
    render(<Form errors={ERRORS} />)
    const links = within(summary()).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Informe o e-mail.', '#email'],
      ['Informe o CPF.', '#cpf'],
    ])
  })

  test('o título é um `h2` com o texto do resumo (o leitor de tela o acha na lista de títulos)', () => {
    render(<Form errors={ERRORS} />)
    expect(
      within(summary()).getByRole('heading', { level: 2, name: 'Corrija os campos marcados:' }),
    ).toBeTruthy()
  })

  test('o título pode ser trocado por quem usa', () => {
    render(<ErrorSummary errors={ERRORS} title="Revise os dados:" />)
    screen.getByRole('region', { name: 'Revise os dados:' })
  })

  test('clicar no link (com o foco nele, como o mouse) foca o campo (no BrField, o input real da máscara)', () => {
    render(<Form errors={ERRORS} />)
    expect(clickLink('Informe o e-mail.')).toBe(false)
    expect(document.activeElement).toBe(screen.getByLabelText('E-mail'))
    expect(clickLink('Informe o CPF.')).toBe(false)
    const cpf = screen.getByLabelText('CPF')
    expect(cpf.tagName).toBe('INPUT')
    expect(document.activeElement).toBe(cpf)
  })

  test('link para um campo que não existe na tela: o link segue o `#` e o foco fica nele', () => {
    render(<Form errors={[{ fieldId: 'telefone', message: 'Informe o telefone.' }]} />)
    expect(clickLink('Informe o telefone.')).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Informe o telefone.' }))
  })

  test('campo que não aceita o foco (desligado): o link segue o `#`, como sem o campo', () => {
    render(<Form errors={ERRORS} />)
    const email = screen.getByLabelText('E-mail') as HTMLInputElement
    email.disabled = true
    expect(clickLink('Informe o e-mail.')).toBe(true)
    // o campo que aceita o foco: o clique é da loja (cancelado)
    expect(clickLink('Informe o CPF.')).toBe(false)
  })

  test('recebe o foco quando aparece', () => {
    const { rerender } = render(<Form errors={[]} />)
    expect(screen.queryByRole('region')).toBeNull()
    rerender(<Form errors={ERRORS} />)
    expect(document.activeElement).toBe(summary())
  })

  test('recebe o foco de novo a cada novo envio com erro (focusKey muda)', () => {
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} />)
    screen.getByLabelText('E-mail').focus()
    rerender(<Form errors={ERRORS} focusKey={2} />)
    expect(document.activeElement).toBe(summary())
  })

  test('não rouba o foco quando os erros mudam sem novo envio', () => {
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} />)
    screen.getByLabelText('CPF').focus()
    rerender(<Form errors={ERRORS.slice(1)} focusKey={1} />)
    expect(document.activeElement).toBe(screen.getByLabelText('CPF'))
  })

  test('some e volta com o mesmo focusKey (erro no blur, sem novo envio): o foco fica no campo', () => {
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} />)
    expect(document.activeElement).toBe(summary())
    screen.getByLabelText('E-mail').focus()
    rerender(<Form errors={[]} focusKey={1} />)
    expect(screen.queryByRole('region')).toBeNull()
    rerender(<Form errors={ERRORS.slice(1)} focusKey={1} />)
    expect(document.activeElement).toBe(screen.getByLabelText('E-mail'))
  })

  test('StrictMode (efeitos rodam 2 vezes): o resumo recebe o foco uma vez só por chave', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      const strict = (key: number) => (
        <StrictMode>
          <Form errors={ERRORS} focusKey={key} />
        </StrictMode>
      )
      const { rerender } = render(strict(1))
      const focusesOnSummary = () => focus.mock.contexts.filter((el) => el === summary()).length
      expect(document.activeElement).toBe(summary())
      expect(focusesOnSummary()).toBe(1)
      // mesma chave: o foco que o cliente pôs no campo fica
      screen.getByLabelText('E-mail').focus()
      rerender(strict(1))
      expect(document.activeElement).toBe(screen.getByLabelText('E-mail'))
      expect(focusesOnSummary()).toBe(1)
      // chave nova (novo envio com erro): de novo, uma vez
      rerender(strict(2))
      expect(document.activeElement).toBe(summary())
      expect(focusesOnSummary()).toBe(2)
    } finally {
      focus.mockRestore()
    }
  })

  test('monta já com erros: recebe o foco', () => {
    render(<Form errors={ERRORS} focusKey={1} />)
    expect(document.activeElement).toBe(summary())
  })

  test('some e volta com focusKey novo (novo envio com erro): recebe o foco', () => {
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} />)
    screen.getByLabelText('E-mail').focus()
    rerender(<Form errors={[]} focusKey={1} />)
    rerender(<Form errors={ERRORS} focusKey={2} />)
    expect(document.activeElement).toBe(summary())
  })

  test('focusKey muda sem erros e o erro chega na renderização seguinte: recebe o foco', () => {
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} />)
    screen.getByLabelText('E-mail').focus()
    rerender(<Form errors={[]} focusKey={1} />)
    rerender(<Form errors={[]} focusKey={2} />)
    rerender(<Form errors={ERRORS} focusKey={2} />)
    expect(document.activeElement).toBe(summary())
  })

  test('some com o foco nele (ou num link dele): chama o `onLeave`, uma vez', () => {
    const onLeave = vi.fn()
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} onLeave={onLeave} />)
    expect(document.activeElement).toBe(summary())
    rerender(<Form errors={[]} focusKey={1} onLeave={onLeave} />)
    expect(onLeave).toHaveBeenCalledTimes(1)
    rerender(<Form errors={[]} focusKey={1} onLeave={onLeave} />)
    expect(onLeave).toHaveBeenCalledTimes(1)

    rerender(<Form errors={ERRORS} focusKey={2} onLeave={onLeave} />)
    within(summary()).getAllByRole('link')[0]!.focus()
    rerender(<Form errors={[]} focusKey={2} onLeave={onLeave} />)
    expect(onLeave).toHaveBeenCalledTimes(2)
  })

  test('um link some com o foco nele e o resumo fica: o foco vai ao resumo; o `onLeave` não é chamado, nem depois', () => {
    const onLeave = vi.fn()
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} onLeave={onLeave} />)
    screen.getByRole('link', { name: 'Informe o e-mail.' }).focus()
    rerender(<Form errors={ERRORS.slice(1)} focusKey={1} onLeave={onLeave} />)
    expect(document.activeElement).toBe(summary())
    // o foco vai a um campo e o resumo some: nada é movido
    screen.getByLabelText('CPF').focus()
    rerender(<Form errors={[]} focusKey={1} onLeave={onLeave} />)
    expect(onLeave).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByLabelText('CPF'))
  })

  test('some com o foco fora dele: o `onLeave` não é chamado (o foco fica onde está)', () => {
    const onLeave = vi.fn()
    const { rerender } = render(<Form errors={ERRORS} focusKey={1} onLeave={onLeave} />)
    screen.getByLabelText('E-mail').focus()
    rerender(<Form errors={[]} focusKey={1} onLeave={onLeave} />)
    expect(onLeave).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByLabelText('E-mail'))
  })

  test('axe sem violações', async () => {
    const { container } = render(<Form errors={ERRORS} />)
    expect(await axeViolations(container)).toEqual([])
  })
})
