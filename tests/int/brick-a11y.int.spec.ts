import { afterEach, describe, expect, test } from 'vitest'

import { patchBrickA11y, watchBrickA11y } from '@/components/Checkout/brickA11y'

import { axeViolations } from '../helpers/axe'
import { brickMarkup } from '../helpers/brickMarkup'

/**
 * Etapa 11, tarefa 16A (decisão do dono, 01/12/2026): o remendo de acessibilidade do Card
 * Payment Brick, sobre a marcação do Brick real (tests/helpers/brickMarkup.ts). O Brick
 * real com o remendo é provado no `test:net` (tests/net/card-brick.net.spec.ts).
 */

/** O lugar do Brick na tela, com a marcação dele dentro. */
function mountBrick(options?: { errors?: boolean }) {
  const root = document.createElement('div')
  root.id = 'cartao-teste'
  root.innerHTML = brickMarkup(options)
  document.body.append(root)
  return root
}

/** Os ids das regras do axe que falham (sem repetir). */
const failing = async (root: Element) =>
  [...new Set((await axeViolations(root)).map((line) => line.split(':')[0]))].sort()

/** Todos os atributos de todos os nós, para comparar duas passagens. */
const snapshot = (root: Element) =>
  Array.from(root.querySelectorAll('*')).map((element) =>
    Array.from(element.attributes)
      .map((attribute) => `${attribute.name}=${attribute.value}`)
      .join(' '),
  )

afterEach(() => {
  document.body.innerHTML = ''
})

describe('patchBrickA11y — o Brick como ele vem', () => {
  test('sem o remendo, o axe acusa as 4 falhas do Brick real', async () => {
    expect(await failing(mountBrick())).toEqual([
      'aria-input-field-name',
      'frame-title',
      'select-name',
      'svg-img-alt',
    ])
  })

  test.each([false, true])(
    'com o remendo, axe sem violações (erros à vista: %s)',
    async (errors) => {
      const root = mountBrick({ errors })
      patchBrickA11y(root)
      expect(await axeViolations(root)).toEqual([])
    },
  )
})

describe('patchBrickA11y — o que ele põe', () => {
  test('título em pt-BR nos 3 iframes dos campos seguros; os iframes ocultos ficam como estão', () => {
    const root = mountBrick()
    patchBrickA11y(root)
    const titles = Array.from(root.querySelectorAll('iframe')).map((frame) => [
      frame.getAttribute('name'),
      frame.getAttribute('title'),
    ])
    expect(titles.filter(([name]) => name)).toEqual([
      ['cardNumber', 'Número do cartão'],
      ['expirationDate', 'Data de vencimento'],
      ['securityCode', 'Código de segurança'],
    ])
    expect(titles.filter(([name]) => !name).every(([, title]) => title === null)).toBe(true)
  })

  test('cada caixa role=textbox leva o nome do rótulo à vista', () => {
    const root = mountBrick()
    patchBrickA11y(root)
    const names = Array.from(root.querySelectorAll('[role="textbox"]')).map((box) => {
      const label = document.getElementById(box.getAttribute('aria-labelledby') ?? '')
      return [box.id, label?.tagName, label?.textContent]
    })
    expect(names).toEqual([
      ['card-number-container', 'LABEL', 'Número do cartão'],
      ['expiration-date-container', 'LABEL', 'Data de vencimento'],
      ['security-code-container', 'LABEL', 'Código de segurança'],
    ])
    // o id do Brick nas caixas não muda (o SDK pode procurá-las por ele)
    expect(root.querySelector('#card-number-container')).toBeTruthy()
  })

  test('o rótulo solto passa a nomear o campo (nome e documento), e não o placeholder', () => {
    const root = mountBrick()
    patchBrickA11y(root)
    const holder = root.querySelector<HTMLInputElement>('input[name="HOLDER_NAME"]')!
    const document_ = root.querySelector<HTMLInputElement>('input[name="DOCUMENT"]')!
    expect(Array.from(holder.labels!).map((label) => label.textContent)).toEqual([
      'Nome do titular como aparece no cartão',
    ])
    expect(Array.from(document_.labels!).map((label) => label.textContent)).toEqual([
      'Documento do titular',
    ])
  })

  test('o seletor CPF/CNPJ ganha "Tipo de documento"; outro seletor sem nome não', () => {
    const root = mountBrick()
    root
      .querySelector('form')!
      .insertAdjacentHTML('beforeend', '<select><option value="1">1x</option></select>')
    patchBrickA11y(root)
    const [documentType, other] = Array.from(root.querySelectorAll('select'))
    expect(documentType!.getAttribute('aria-label')).toBe('Tipo de documento')
    expect(other!.hasAttribute('aria-label')).toBe(false)
  })

  test('ícone sem nome vira decorativo; o do CVV e o que tem <title>, que têm nome, seguem com ele', () => {
    const root = mountBrick({ errors: true })
    root
      .querySelector('form')!
      .insertAdjacentHTML(
        'beforeend',
        '<svg id="com-titulo" role="img"><title>Cartão</title></svg>',
      )
    patchBrickA11y(root)
    expect(root.querySelector('#com-titulo')!.hasAttribute('aria-hidden')).toBe(false)
    const icons = Array.from(root.querySelectorAll('svg[role="img"]'))
    const cvv = root.querySelector('svg[data-testid="3"]')!
    expect(cvv.hasAttribute('aria-hidden')).toBe(false)
    expect(cvv.getAttribute('aria-labelledby')).toBe('cvv3Title_noFocus')
    for (const icon of icons.filter((icon) => icon !== cvv && icon.id !== 'com-titulo')) {
      expect(icon.getAttribute('aria-hidden')).toBe('true')
    }
  })

  test('idempotente: a 2ª passagem não muda nada', () => {
    const root = mountBrick({ errors: true })
    patchBrickA11y(root)
    const first = snapshot(root)
    patchBrickA11y(root)
    expect(snapshot(root)).toEqual(first)
  })

  test('só atributos: nenhum valor digitado é lido nem mudado', () => {
    const root = mountBrick()
    const holder = root.querySelector<HTMLInputElement>('input[name="HOLDER_NAME"]')!
    holder.value = 'MARIA DA SILVA'
    const before = root.innerHTML.length
    patchBrickA11y(root)
    expect(holder.value).toBe('MARIA DA SILVA')
    // nada entra nem sai da árvore
    expect(root.querySelectorAll('*').length).toBe(
      (() => {
        const copy = document.createElement('div')
        copy.innerHTML = brickMarkup()
        return copy.querySelectorAll('*').length
      })(),
    )
    expect(before).toBeGreaterThan(0)
  })
})

describe('watchBrickA11y — o Brick redesenha', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  test('nós novos do Brick são remendados; depois de parar, não', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const stop = watchBrickA11y(root)
    root.innerHTML = brickMarkup()
    await flush()
    expect(await axeViolations(root)).toEqual([])

    // o Brick troca o formulário (ex.: os erros depois de "Pagar")
    root.innerHTML = brickMarkup({ errors: true })
    await flush()
    expect(await axeViolations(root)).toEqual([])

    stop()
    root.innerHTML = brickMarkup()
    await flush()
    expect(root.querySelector('iframe[name="cardNumber"]')!.hasAttribute('title')).toBe(false)
  })
})
