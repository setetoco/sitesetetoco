import { zodResolver } from '@hookform/resolvers/zod'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { BrField, formatBrValue } from '@/components/store/BrField'
import { Icon } from '@/components/ui/icon'
import {
  BR_FIELDS,
  cepSchema,
  cpfSchema,
  mobilePhoneSchema,
  type BrFieldKind,
} from '@/lib/brFields'

afterEach(cleanup)

const message = (schema: z.ZodType, value: string) => {
  const result = schema.safeParse(value)
  return result.success ? null : result.error.issues[0]?.message
}

describe('esquemas BR (zod + @brazilian-utils)', () => {
  test('CPF confere os dígitos verificadores', () => {
    expect(message(cpfSchema, '52998224725')).toBeNull()
    expect(message(cpfSchema, '52998224724')).toBe('Informe um CPF válido (11 números).')
    expect(message(cpfSchema, '11111111111')).toBe('Informe um CPF válido (11 números).')
    expect(message(cpfSchema, '')).toBe('Informe o CPF.')
  })

  test('CEP com 8 números', () => {
    expect(message(cepSchema, '01310100')).toBeNull()
    expect(message(cepSchema, '0131010')).toBe('Informe um CEP válido (8 números).')
    expect(message(cepSchema, '')).toBe('Informe o CEP.')
  })

  test('celular com DDD existente e 9 na frente', () => {
    expect(message(mobilePhoneSchema, '11987654321')).toBeNull()
    expect(message(mobilePhoneSchema, '00987654321')).toBe(
      'Informe um celular com DDD (11 números).',
    )
    expect(message(mobilePhoneSchema, '1138764321')).toBe(
      'Informe um celular com DDD (11 números).',
    )
    expect(message(mobilePhoneSchema, '')).toBe('Informe o celular.')
  })
})

describe('BR_FIELDS: teclado e preenchimento automático', () => {
  test('CPF e CEP com teclado numérico; celular com teclado de telefone', () => {
    expect(BR_FIELDS.cpf).toMatchObject({ format: '###.###.###-##', inputMode: 'numeric' })
    expect(BR_FIELDS.cep).toMatchObject({
      format: '#####-###',
      inputMode: 'numeric',
      autoComplete: 'postal-code',
    })
    expect(BR_FIELDS.mobilePhone).toMatchObject({
      format: '(##) #####-####',
      type: 'tel',
      inputMode: 'tel',
      autoComplete: 'tel-national',
    })
  })
})

const schema = z.object({ cpf: cpfSchema, cep: cepSchema, celular: mobilePhoneSchema })
type Values = z.infer<typeof schema>

function Form({
  onValid = () => {},
  disabled,
}: {
  onValid?: (values: Values) => void
  disabled?: boolean
}) {
  const { control, handleSubmit } = useForm<Values>({
    disabled,
    resolver: zodResolver(schema),
    defaultValues: { cpf: '', cep: '', celular: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })
  return (
    <form noValidate onSubmit={handleSubmit(onValid)}>
      <BrField control={control} name="cpf" kind="cpf" label="CPF" />
      <BrField control={control} name="cep" kind="cep" label="CEP" />
      <BrField control={control} name="celular" kind="mobilePhone" label="Celular" />
      <button type="submit">Salvar</button>
    </form>
  )
}

describe('BrField (react-hook-form + máscara)', () => {
  test('mostra a máscara, mas o formulário recebe só os números', async () => {
    const onValid = vi.fn()
    render(<Form onValid={onValid} />)
    const cpf = screen.getByLabelText('CPF')
    fireEvent.change(cpf, { target: { value: '52998224725' } })
    expect((cpf as HTMLInputElement).value).toBe('529.982.247-25')
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '01310100' } })
    fireEvent.change(screen.getByLabelText('Celular'), { target: { value: '11987654321' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' })))
    expect(onValid.mock.calls[0]?.[0]).toEqual({
      cpf: '52998224725',
      cep: '01310100',
      celular: '11987654321',
    })
  })

  test('erro aparece no blur, ligado ao campo, sem validar a cada tecla', async () => {
    render(<Form />)
    const cep = screen.getByLabelText('CEP')
    fireEvent.change(cep, { target: { value: '0131' } })
    expect(screen.queryByText('Informe um CEP válido (8 números).')).toBeNull()
    fireEvent.blur(cep)
    const error = await screen.findByText('Informe um CEP válido (8 números).')
    await waitFor(() => expect(cep.getAttribute('aria-invalid')).toBe('true'))
    expect(cep.getAttribute('aria-describedby')?.split(' ')).toContain(error.closest('[id]')?.id)
  })

  test('formulário bloqueado (useForm disabled) bloqueia o campo e apaga o rótulo', () => {
    render(<Form disabled />)
    for (const label of ['CPF', 'CEP', 'Celular']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true)
      expect(screen.getByText(label, { selector: 'label' }).className).toContain(
        'text-texto-desabilitado',
      )
    }
  })

  test('atributos de teclado e autocomplete no input real', () => {
    render(<Form />)
    const phone = screen.getByLabelText('Celular')
    expect(phone.getAttribute('type')).toBe('tel')
    expect(phone.getAttribute('autocomplete')).toBe('tel-national')
    expect(screen.getByLabelText('CEP').getAttribute('inputmode')).toBe('numeric')
    expect(screen.getByLabelText('CPF').getAttribute('inputmode')).toBe('numeric')
  })
})

// /code-review CR6: o valor mostrado fora do campo (o CEP calculado do carrinho) usa a
// máscara do `BR_FIELDS`, a mesma do campo: uma fonte só.
describe('formatBrValue: o valor fora do campo, com a máscara do campo', () => {
  const SAMPLES: [BrFieldKind, string, string, string][] = [
    ['cpf', 'CPF', '52998224725', '529.982.247-25'],
    ['cep', 'CEP', '09010000', '09010-000'],
    ['mobilePhone', 'Celular', '11987654321', '(11) 98765-4321'],
  ]

  test.each(SAMPLES)('%s: só números → o texto com a máscara', (kind, _, digits, masked) => {
    expect(formatBrValue(kind, digits)).toBe(masked)
  })

  test('é o mesmo texto que o campo mostra para os mesmos números', () => {
    render(<Form />)
    for (const [kind, label, digits] of SAMPLES) {
      const input = screen.getByLabelText(label) as HTMLInputElement
      fireEvent.change(input, { target: { value: digits } })
      expect(formatBrValue(kind, digits)).toBe(input.value)
    }
  })
})

describe('BrField: desenho no rótulo, ícone no campo e botão ao lado', () => {
  function CepForm({
    label,
    icon,
    action,
  }: {
    label: ReactNode
    icon?: boolean
    action?: boolean
  }) {
    const { control } = useForm<{ cep: string }>({ defaultValues: { cep: '' } })
    return (
      <form noValidate>
        <BrField
          control={control}
          name="cep"
          kind="cep"
          label={label}
          icon={icon ? 'mapPin' : undefined}
          action={action ? <button type="submit">Calcular</button> : undefined}
        />
      </form>
    )
  }

  // O `BrField` só repassa o rótulo: quem deixa o pino fora do nome é o `Icon` (decorativo).
  test('o pino no rótulo (o "Calcular entrega" do carrinho) fica fora do nome do campo', () => {
    render(
      <CepForm
        label={
          <>
            <Icon name="mapPin" className="text-destaque-texto" />
            Calcular entrega
          </>
        }
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Calcular entrega' })
    const pin = document.querySelector(`label[for="${input.id}"] svg`)!
    expect(pin.getAttribute('aria-hidden')).toBe('true')
  })

  test('`icon`: o desenho dentro da caixa do campo, fora do nome, e o texto começa depois dele', () => {
    render(<CepForm label="Comece pelo CEP" icon />)
    const input = screen.getByRole('textbox', { name: 'Comece pelo CEP' })
    const box = input.parentElement!
    const pin = box.querySelector(':scope > svg')!
    expect(pin.getAttribute('aria-hidden')).toBe('true')
    expect(box.className.split(' ')).toContain('relative')
    expect(input.className.split(' ')).toContain('pl-10')
  })

  test('sem `icon`: nenhum desenho junto do campo e o texto no começo', () => {
    render(<CepForm label="Comece pelo CEP" />)
    const input = screen.getByRole('textbox', { name: 'Comece pelo CEP' })
    expect(input.parentElement!.querySelector(':scope > svg')).toBeNull()
    expect(input.className.split(' ')).not.toContain('pl-10')
  })

  test('`action`: o botão na mesma linha do campo; com o ícone, a caixa do campo ocupa o resto dela', () => {
    render(<CepForm label="Comece pelo CEP" icon action />)
    const input = screen.getByRole('textbox', { name: 'Comece pelo CEP' })
    const button = screen.getByRole('button', { name: 'Calcular' })
    const row = button.parentElement!
    expect(row.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'gap-2']))
    // a linha tem a caixa do campo (com o ícone) e o botão, nesta ordem
    expect([...row.children]).toEqual([input.parentElement, button])
    expect(input.parentElement!.className.split(' ')).toEqual(
      expect.arrayContaining(['min-w-0', 'flex-1']),
    )
  })
})
