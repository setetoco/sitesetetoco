import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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

/** Deixa o observador do remendo (`watchBrickA11y`) responder ao que o Brick desenhou. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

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
    const before = root.querySelectorAll('*').length
    patchBrickA11y(root)
    expect(holder.value).toBe('MARIA DA SILVA')
    // nada entra nem sai da árvore
    expect(root.querySelectorAll('*').length).toBe(before)
  })
})

describe('patchBrickA11y — as mensagens de erro do Brick (Tarefa 16B2b)', () => {
  /** O texto do que descreve o elemento (os ids do `aria-describedby`), ou null. */
  const description = (element: Element) => {
    const ids = element.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean)
    if (!ids?.length) return null
    return ids.map((id) => document.getElementById(id)?.textContent ?? `(sem #${id})`).join(' ')
  }
  /** A mensagem de erro da linha do campo. */
  const messageOf = (root: Element, field: Element) =>
    Array.from(root.querySelectorAll('svg + p')).find((p) =>
      p.parentElement?.parentElement?.contains(field),
    )!
  /** As mensagens do Brick: o `<p>` depois do ícone do alerta. */
  const messages = (root: Element) => Array.from(root.querySelectorAll('svg[data-testid="sm"] + p'))

  test('cada mensagem fica ligada ao seu campo (aria-describedby): os 3 campos seguros, o nome e o documento', () => {
    const root = mountBrick({ errors: true })
    patchBrickA11y(root)
    const fields = [
      ...Array.from(root.querySelectorAll('[role="textbox"]')).map((box) => box.id),
      'HOLDER_NAME',
      'DOCUMENT',
    ].map((id) => [id, description(document.getElementById(id)!)])
    expect(fields).toEqual([
      ['card-number-container', 'Dado obrigatório'],
      ['expiration-date-container', 'Dado obrigatório'],
      ['security-code-container', 'Dado obrigatório'],
      ['HOLDER_NAME', 'Dado obrigatório'],
      ['DOCUMENT', 'Dado obrigatório'],
    ])
    // cada campo aponta a mensagem da própria linha, não a de outro campo
    const describedBy = fields.map(([id]) =>
      document.getElementById(id!)!.getAttribute('aria-describedby'),
    )
    expect(new Set(describedBy).size).toBe(5)
    for (const [id] of fields) {
      const field = document.getElementById(id!)!
      const message = document.getElementById(field.getAttribute('aria-describedby')!)!
      expect(message.closest('div:has(> label), section')).toBe(
        field.closest('div:has(> label), section'),
      )
    }
    // o seletor CPF/CNPJ e o "Pagar" não são descritos pelas mensagens
    expect(root.querySelector('select')!.hasAttribute('aria-describedby')).toBe(false)
    expect(root.querySelector('button')!.hasAttribute('aria-describedby')).toBe(false)
  })

  test('só o resumo ao lado do "Pagar" é anunciado (role="alert"); as mensagens de campo ficam sem role', () => {
    const root = mountBrick({ errors: true })
    patchBrickA11y(root)
    const announced = messages(root).map((p) => [p.textContent, p.getAttribute('role')])
    expect(announced).toEqual([
      ...Array(5).fill(['Dado obrigatório', null]),
      ['Preencha todos os dados para continuar', 'alert'],
    ])
    // nenhum outro anúncio no Brick (nem região viva)
    expect(
      Array.from(root.querySelectorAll('[role="alert"], [role="status"], [aria-live]')).map(
        (element) => element.textContent,
      ),
    ).toEqual(['Preencha todos os dados para continuar'])
  })

  test('as parcelas (rádios, depois de digitar o cartão): "Escolha uma opção para avançar" descreve cada opção', () => {
    const root = mountBrick()
    root.querySelector('form > div')!.insertAdjacentHTML(
      'beforeend',
      `<div><h2>Selecione o número de parcelas</h2> <section> <div><div>
        <label><input data-testid="id-1" type="radio" name="installments" value="1" /> <div><span>1x R$ 84,90</span></div></label>
        <label><input data-testid="id-2" type="radio" name="installments" value="2" /> <div><span>2x R$ 46,54</span></div></label>
      </div> <div></div> </div> <div><svg role="img" data-testid="sm" viewBox="0 0 12 12" aria-hidden="true"></svg> <p>Escolha uma opção para avançar</p></div></section></div>`,
    )
    patchBrickA11y(root)
    const radios = Array.from(root.querySelectorAll('input[type="radio"]'))
    expect(radios.map(description)).toEqual([
      'Escolha uma opção para avançar',
      'Escolha uma opção para avançar',
    ])
    // ligada às opções, não anunciada sozinha
    expect(messages(root).map((p) => [p.textContent, p.getAttribute('role')])).toEqual([
      ['Escolha uma opção para avançar', null],
    ])
  })

  test('a mensagem que sai leva junto a ligação; a descrição própria do campo fica', () => {
    const root = mountBrick({ errors: true })
    const holder = root.querySelector('input[name="HOLDER_NAME"]')!
    holder.setAttribute('aria-describedby', 'dica-do-brick')
    holder.insertAdjacentHTML('afterend', '<span id="dica-do-brick">Como no cartão</span>')
    patchBrickA11y(root)
    expect(description(holder)).toBe('Como no cartão Dado obrigatório')

    // o cliente preenche: o Brick tira a mensagem da linha
    holder.parentElement!.querySelector('svg[data-testid="sm"]')!.parentElement!.remove()
    patchBrickA11y(root)
    expect(holder.getAttribute('aria-describedby')).toBe('dica-do-brick')

    // sem descrição própria, o atributo sai (nenhum id solto)
    const box = root.querySelector('#card-number-container')!
    box
      .parentElement!.parentElement!.querySelector('svg[data-testid="sm"]')!
      .parentElement!.remove()
    patchBrickA11y(root)
    expect(box.hasAttribute('aria-describedby')).toBe(false)
  })

  test('o texto da mensagem muda no lugar ("Dado inválido"): segue ligada e sem role; esvaziada, a ligação sai', () => {
    const root = mountBrick({ errors: true })
    patchBrickA11y(root)
    const document_ = root.querySelector('input[name="DOCUMENT"]')!
    const message = document.getElementById(document_.getAttribute('aria-describedby')!)!
    message.textContent = 'Dado inválido'
    patchBrickA11y(root)
    expect(description(document_)).toBe('Dado inválido')
    expect(message.hasAttribute('role')).toBe(false)

    message.textContent = ''
    patchBrickA11y(root)
    expect(document_.hasAttribute('aria-describedby')).toBe(false)
  })

  test('o id da mensagem de campo não repete um que já existe na página; o resumo, ligado a nada, fica sem id', () => {
    document.body.insertAdjacentHTML('beforeend', '<p id="brick-erro-1">outra coisa</p>')
    const root = mountBrick({ errors: true })
    patchBrickA11y(root)
    const ids = messages(root).map((p) => p.id)
    expect(ids.pop()).toBe('')
    expect(ids).toHaveLength(5)
    expect(ids.every(Boolean)).toBe(true)
    expect(new Set([...ids, 'brick-erro-1']).size).toBe(ids.length + 1)
  })

  test('a mensagem que o Brick já ligou ao campo (id e aria-describedby dele) não é ligada duas vezes', () => {
    const root = mountBrick({ errors: true })
    const holder = root.querySelector('input[name="HOLDER_NAME"]')!
    const message = messageOf(root, holder)
    message.id = 'erro-do-brick'
    holder.setAttribute('aria-describedby', 'erro-do-brick')
    patchBrickA11y(root)
    expect(holder.getAttribute('aria-describedby')).toBe('erro-do-brick')
    patchBrickA11y(root)
    expect(holder.getAttribute('aria-describedby')).toBe('erro-do-brick')
  })

  describe('campo inválido (aria-invalid no nome e no documento)', () => {
    const plain = (root: Element) => [
      root.querySelector('input[name="HOLDER_NAME"]')!,
      root.querySelector('input[name="DOCUMENT"]')!,
    ]

    test('com a mensagem de erro na linha, o campo diz que está inválido; os campos seguros e o seletor, não', () => {
      const root = mountBrick({ errors: true })
      patchBrickA11y(root)
      expect(plain(root).map((field) => field.getAttribute('aria-invalid'))).toEqual([
        'true',
        'true',
      ])
      for (const other of root.querySelectorAll('[role="textbox"], select, iframe, button')) {
        expect(other.hasAttribute('aria-invalid')).toBe(false)
      }
    })

    test('a mensagem sai: o campo deixa de dizer inválido', () => {
      const root = mountBrick({ errors: true })
      patchBrickA11y(root)
      const [holder, document_] = plain(root)
      messageOf(root, holder!).textContent = ''
      patchBrickA11y(root)
      expect(holder!.hasAttribute('aria-invalid')).toBe(false)
      expect(document_!.getAttribute('aria-invalid')).toBe('true')
    })

    test('os rádios das parcelas com mensagem na linha: descritos por ela, sem aria-invalid (não vale em rádio)', () => {
      const root = mountBrick()
      root.querySelector('form')!.insertAdjacentHTML(
        'afterbegin',
        `<section><div><input type="radio" name="installments" value="1" aria-label="1x" /><input type="radio" name="installments" value="2" aria-label="2x" /></div>
         <div><svg role="img" viewBox="0 0 12 12"></svg> <p>Selecione as parcelas</p></div></section>`,
      )
      patchBrickA11y(root)
      const radios = Array.from(root.querySelectorAll('input[name="installments"]'))
      expect(radios.map((radio) => description(radio))).toEqual([
        'Selecione as parcelas',
        'Selecione as parcelas',
      ])
      expect(radios.some((radio) => radio.hasAttribute('aria-invalid'))).toBe(false)
    })

    test('sem erro à vista, nenhum campo inválido; o aria-invalid que o próprio Brick pôs fica', () => {
      const root = mountBrick()
      const [holder] = plain(root)
      holder!.setAttribute('aria-invalid', 'true')
      patchBrickA11y(root)
      expect(holder!.getAttribute('aria-invalid')).toBe('true')
      expect(root.querySelectorAll('[aria-invalid]')).toHaveLength(1)
    })
  })

  test('sem erro à vista, nenhum campo é descrito nem há alerta', () => {
    const root = mountBrick()
    patchBrickA11y(root)
    expect(root.querySelectorAll('[aria-describedby]')).toHaveLength(0)
    expect(root.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })
})

describe('watchBrickA11y — o Brick redesenha', () => {
  test('o que o Brick desenha depois: a mensagem de campo já entra ligada (sem role) e o resumo, anunciado', async () => {
    const root = mountBrick()
    const stop = watchBrickA11y(root)
    const drawn = (text: string) =>
      `<div><svg role="img" data-testid="sm" viewBox="0 0 12 12" aria-hidden="true"></svg> <p>${text}</p></div>`
    const holder = root.querySelector('input[name="HOLDER_NAME"]')!
    holder.parentElement!.insertAdjacentHTML('beforeend', drawn('Dado obrigatório'))
    const submit = root.querySelector('[data-testid="submit-wrapper"]')!
    submit.insertAdjacentHTML('afterbegin', drawn('Preencha todos os dados para continuar'))
    await flush()
    const message = holder.parentElement!.querySelector('p')!
    expect(message.hasAttribute('role')).toBe(false)
    expect(holder.getAttribute('aria-describedby')).toBe(message.id)
    expect(submit.querySelector('p')!.getAttribute('role')).toBe('alert')
    expect(root.querySelectorAll('[role="alert"]')).toHaveLength(1)
    stop()
  })

  // O Brick não muda nada no 2º "Pagar" com os mesmos erros: o alerta do resumo, já na
  // tela, não é dito de novo, e quem usa leitor de tela fica sem resposta.
  describe('o "Pagar" de novo com os mesmos erros', () => {
    const SUMMARY = 'Preencha todos os dados para continuar'
    const region = () => document.querySelector('[data-slot="brick-notice"]')
    // Relógio falso: os 300 ms e os 100 ms do remendo não dependem da carga da máquina.
    const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    function mounted(options?: { errors?: boolean }) {
      const root = mountBrick(options)
      root.querySelector('form')!.addEventListener('submit', (event) => event.preventDefault())
      const stop = watchBrickA11y(root)
      // o clique chega num nó de dentro do botão, como no Brick real
      const pay = () =>
        root
          .querySelector('button[type="submit"] *')!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      return { root, stop, pay }
    }

    test('a região de anúncio existe desde o começo, vazia, fora da vista; some ao parar', () => {
      const { stop } = mounted()
      expect(region()!.textContent).toBe('')
      expect(region()!.getAttribute('aria-live')).toBe('assertive')
      expect(region()!.className).toBe('sr-only')
      stop()
      expect(region()).toBeNull()
    })

    test('o resumo já está na tela e nada muda: é anunciado de novo, a cada "Pagar"', async () => {
      const { stop, pay } = mounted({ errors: true })
      expect(region()!.textContent).toBe('')
      pay()
      await wait(450)
      expect(region()!.textContent).toBe(SUMMARY)
      // o mesmo texto de novo: a região esvazia antes, senão o leitor não o repete
      pay()
      await wait(320)
      expect(region()!.textContent).toBe('')
      await wait(130)
      expect(region()!.textContent).toBe(SUMMARY)
      stop()
    })

    test('o resumo sai do Brick (o cliente corrigiu os campos): o texto repetido sai junto', async () => {
      const { root, stop, pay } = mounted({ errors: true })
      pay()
      await wait(450)
      expect(region()!.textContent).toBe(SUMMARY)
      root.querySelector('[role="alert"]')!.parentElement!.remove()
      await wait(0)
      expect(region()!.textContent).toBe('')
      stop()
    })

    test('o resumo ainda na tela, mas nenhuma mensagem de campo (tudo corrigido): o "Pagar" é um envio, nada a repetir', async () => {
      const { root, stop, pay } = mounted({ errors: true })
      for (const message of root.querySelectorAll('svg + p:not([role="alert"])')) {
        message.parentElement!.remove()
      }
      await wait(0)
      pay()
      await wait(450)
      expect(root.querySelectorAll('[role="alert"]')).toHaveLength(1)
      expect(region()!.textContent).toBe('')
      stop()
    })

    // O erro do tipo de cartão ("Ocorreu um erro…") também é um alerta sem campo na linha, e
    // vem antes do resumo na página: o que se repete é o resumo, o da linha do "Pagar".
    test('com outro alerta do Brick na tela (o erro do cartão): o que se repete é o resumo do "Pagar"', async () => {
      const { root, stop, pay } = mounted({ errors: true })
      root
        .querySelector('form')!
        .insertAdjacentHTML(
          'afterbegin',
          '<div><div><svg role="img" viewBox="0 0 12 12"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div></div>',
        )
      await wait(0)
      expect(root.querySelectorAll('[role="alert"]')).toHaveLength(2)
      pay()
      await wait(450)
      expect(region()!.textContent).toBe(SUMMARY)
      stop()
    })

    test('só o erro do cartão e o resumo na tela, nenhuma mensagem de campo: nada a repetir', async () => {
      const { root, stop, pay } = mounted({ errors: true })
      for (const message of root.querySelectorAll('svg + p:not([role="alert"])')) {
        message.parentElement!.remove()
      }
      root
        .querySelector('form')!
        .insertAdjacentHTML(
          'afterbegin',
          '<div><div><svg role="img" viewBox="0 0 12 12"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div></div>',
        )
      await wait(0)
      pay()
      await wait(450)
      expect(region()!.textContent).toBe('')
      stop()
    })

    test('um clique fora do "Pagar" (um campo, o seletor) não repete nada', async () => {
      const { root, stop } = mounted({ errors: true })
      root.querySelector('select')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      root
        .querySelector('input[name="HOLDER_NAME"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await wait(450)
      expect(region()!.textContent).toBe('')
      stop()
    })

    test('o 1º "Pagar" (sem resumo antes): o resumo novo já é um alerta, nada a repetir', async () => {
      const { root, stop, pay } = mounted()
      pay()
      root
        .querySelector('[data-testid="submit-wrapper"]')!
        .insertAdjacentHTML(
          'afterbegin',
          `<div><svg role="img" data-testid="sm" viewBox="0 0 12 12"></svg> <p>${SUMMARY}</p></div>`,
        )
      await wait(450)
      expect(root.querySelectorAll('[role="alert"]')).toHaveLength(1)
      expect(region()!.textContent).toBe('')
      stop()
    })

    test('o Brick redesenha o resumo (nó novo): o alerta novo fala por si, nada a repetir', async () => {
      const { root, stop, pay } = mounted({ errors: true })
      pay()
      const old = root.querySelector('[role="alert"]')!
      const fresh = old.cloneNode(true) as Element
      fresh.removeAttribute('role')
      old.replaceWith(fresh)
      await wait(450)
      expect(region()!.textContent).toBe('')
      stop()
    })
  })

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
