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
  nationalMobile,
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
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    )
    expect(message(mobilePhoneSchema, '1138764321')).toBe(
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    )
    expect(message(mobilePhoneSchema, '')).toBe('Informe o celular.')
  })

  // Todo celular do país tem o 9 depois do DDD; sem essa regra, um número cortado pela máscara
  // ("+55 71 9…" vira "55 71 9…") passava como celular de outra cidade.
  test.each([
    ['sem o 9 depois do DDD (8)', '11887654321'],
    ['sem o 9 depois do DDD (7)', '11787654321'],
    ['com o código do país na frente (13 números)', '5511987654321'],
    ['"+55 71 9…" cortado em 11 números', '55719876543'],
    ['com zero e código do país (15 números)', '005511987654321'],
  ])('celular %s: recusado', (_, value) => {
    expect(message(mobilePhoneSchema, value)).toBe(
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    )
  })

  test('celular do DDD 55 (RS), com o 9: aceito', () => {
    expect(message(mobilePhoneSchema, '55987654321')).toBeNull()
  })
})

describe('nationalMobile: o celular sem o código do país nem o zero da frente', () => {
  test.each([
    ['+55 colado', '5571987654321', '71987654321'],
    ['zero na frente do DDD', '071987654321', '71987654321'],
    ['já sem prefixo', '71987654321', '71987654321'],
    ['DDD 55 de verdade', '55987654321', '55987654321'],
    // Um número a mais digitado num celular do DDD 55 não pode virar outro número.
    ['DDD 55 com um número a mais', '559876543212', '559876543212'],
    ['55 na frente de um fixo', '557133334444', '557133334444'],
    ['55 na frente de um número sem o 9', '5571887654321', '5571887654321'],
    ['digitando: ainda curto', '5571', '5571'],
    ['vazio', '', ''],
  ])('%s', (_, digits, expected) => {
    expect(nationalMobile(digits)).toBe(expected)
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
describe('BrField: celular colado com o código do país', () => {
  test.each([
    ['+55 71 98765-4321', '(71) 98765-4321', '71987654321'],
    ['5585987654321', '(85) 98765-4321', '85987654321'],
    ['+55 (11) 98765-4321', '(11) 98765-4321', '11987654321'],
    ['0 71 98765-4321', '(71) 98765-4321', '71987654321'],
    ['(55) 98765-4321', '(55) 98765-4321', '55987654321'],
  ])('"%s" vira %s, e o formulário recebe %s', async (pasted, shown, value) => {
    const onValid = vi.fn()
    render(<Form onValid={onValid} />)
    fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '52998224725' } })
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '01310100' } })
    const phone = screen.getByLabelText('Celular') as HTMLInputElement
    // O texto inteiro de uma vez, como ao colar.
    fireEvent.change(phone, { target: { value: pasted } })
    expect(phone.value).toBe(shown)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' })))
    expect(onValid.mock.calls[0]?.[0]).toMatchObject({ celular: value })
  })

  test('o CPF e o CEP não ganham a limpeza do celular', () => {
    render(<Form />)
    const cpf = screen.getByLabelText('CPF') as HTMLInputElement
    fireEvent.change(cpf, { target: { value: '5571987654321' } })
    expect(cpf.value).toBe('557.198.765-43')
  })
})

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
