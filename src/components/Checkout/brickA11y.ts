/**
 * O remendo de acessibilidade do Card Payment Brick (decisão do dono, 01/12/2026; Tarefa
 * 16A). O Brick desenha os campos na nossa página (só número, validade e CVV ficam em
 * iframes) com 4 falhas que o axe acusa e a `customization` não resolve: iframes sem
 * título, as caixas `role="textbox"` desses iframes sem nome, o seletor CPF/CNPJ sem nome
 * e ícones `svg role="img"` sem nome; e rótulos com `for` para ids que não existem (o
 * nome dos campos vira o exemplo do placeholder). As mensagens de erro dele também não são
 * anunciadas nem ligadas ao campo (o axe não acusa; Tarefa 16B2b). Esta função só põe
 * atributos que faltam (e tira a ligação a uma mensagem que saiu), por elemento e atributo
 * (as classes do Brick mudam sem aviso; doc "Alterar variáveis CSS"), e pode rodar quantas
 * vezes for: o que já está certo não muda. Nunca lê nem guarda o que o cliente digita.
 *
 * Autocontida (nenhuma referência fora dela): o teste do Brick real
 * (`tests/net/card-brick.net.spec.ts`) a roda dentro do navegador.
 */
export function patchBrickA11y(root: HTMLElement): void {
  /** O título de cada campo seguro, pelo `name` do iframe (os rótulos do Brick em pt-BR). */
  const FRAMES: Record<string, string> = {
    cardNumber: 'Número do cartão',
    expirationDate: 'Data de vencimento',
    securityCode: 'Código de segurança',
  }
  const set = (element: Element, name: string, value: string) => {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value)
  }
  const named = (element: Element) =>
    Boolean(
      element.getAttribute('aria-label')?.trim() ||
      element.getAttribute('aria-labelledby')?.trim() ||
      element.getAttribute('title')?.trim(),
    )

  // Rótulos soltos: o `for` vira o id do campo de mesmo `name` na mesma linha; sem ele, a
  // caixa do campo seguro da linha leva o nome pelo rótulo (o texto à vista).
  for (const label of root.querySelectorAll('label[for]')) {
    const target = label.getAttribute('for') ?? ''
    if (!target || label.ownerDocument.getElementById(target)) continue
    const row = label.parentElement
    if (!row) continue
    const field = Array.from(row.querySelectorAll('input, select, textarea')).find(
      (element) => element.getAttribute('name') === target && !element.id,
    )
    if (field) {
      field.id = target
      continue
    }
    const box = row.querySelector('[role="textbox"]')
    if (!box) continue
    if (!label.id) label.id = `${target}-rotulo`
    set(box, 'aria-labelledby', label.id)
  }

  // Os iframes dos campos seguros; a caixa `role="textbox"` em volta, se o rótulo não a
  // nomeou acima, leva o título.
  for (const frame of root.querySelectorAll('iframe[name]')) {
    const title = FRAMES[frame.getAttribute('name') ?? '']
    if (!title) continue
    set(frame, 'title', title)
    const box = frame.closest('[role="textbox"]')
    if (box && root.contains(box) && !named(box)) set(box, 'aria-label', title)
  }

  // O seletor do tipo de documento (o das opções CPF/CNPJ), sem nome.
  for (const select of root.querySelectorAll('select')) {
    const isDocument = Array.from(select.options).some((option) => option.value === 'CPF')
    if (isDocument && !named(select) && select.labels.length === 0) {
      set(select, 'aria-label', 'Tipo de documento')
    }
  }

  // Ícone sem nome (o cadeado do "Pagar", o alerta do erro): decorativo, ao lado de texto.
  for (const icon of root.querySelectorAll('svg[role="img"]')) {
    if (icon.getAttribute('aria-hidden') === 'true' || named(icon)) continue
    if (icon.querySelector('title')?.textContent?.trim()) continue
    set(icon, 'aria-hidden', 'true')
  }

  // As mensagens de erro do Brick (Tarefa 16B2b): o `<p>` logo depois do ícone do alerta,
  // no fim da linha do campo (ou do resumo ao lado do "Pagar"). O Brick as desenha novas,
  // sem anúncio nem ligação. A mensagem de um campo descreve os campos da sua linha
  // (`aria-describedby`): a caixa do campo seguro, o campo de texto ou as opções das
  // parcelas, nunca o seletor CPF/CNPJ nem o "Pagar"; é lida quando o cliente chega no
  // campo, e a ligação sai quando a mensagem sai. Só a que não tem campo na linha (o
  // resumo) é anunciada, com `role="alert"` (o observador abaixo roda antes de o navegador
  // desenhar o nó): um anúncio por tentativa, não um por campo (decisão do dono,
  // 01/12/2026). O Brick guarda o nó do resumo enquanto houver erro, então nada o repete
  // (o "Pagar" de novo com os mesmos erros é anunciado pelo `watchBrickA11y`).
  // O campo de texto comum (nome, documento) com mensagem na linha também diz que está
  // inválido (`aria-invalid`, decisão do dono, 03/12/2026), e deixa de dizer quando ela sai;
  // o que o próprio Brick puser não é mexido. Os campos seguros ficam como estão.
  const PREFIX = 'brick-erro-'
  const INVALID = 'data-brick-invalido'
  const FIELDS = '[role="textbox"], input:not([type="hidden"])'
  const describes = new Map<Element, string[]>()
  for (const message of root.querySelectorAll('svg + p')) {
    if (!message.textContent?.trim()) continue
    const fields = message.parentElement?.parentElement?.querySelectorAll(FIELDS) ?? []
    if (fields.length === 0) {
      set(message, 'role', 'alert')
      continue
    }
    if (!message.id) {
      let n = 1
      while (message.ownerDocument.getElementById(`${PREFIX}${n}`)) n++
      message.id = `${PREFIX}${n}`
    }
    for (const field of fields) {
      describes.set(field, [...(describes.get(field) ?? []), message.id])
    }
  }
  for (const field of root.querySelectorAll(`${FIELDS}, [aria-describedby]`)) {
    const own = (field.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id && !id.startsWith(PREFIX))
    // Sem repetir: o Brick pode já ter ligado a mensagem dele ao campo.
    const ids = [...new Set([...own, ...(describes.get(field) ?? [])])].join(' ')
    if (ids) set(field, 'aria-describedby', ids)
    else field.removeAttribute('aria-describedby')
    // Só o campo de texto: num rádio (as parcelas) o `aria-invalid` não vale (ARIA 1.2).
    if (field.tagName !== 'INPUT' || field.getAttribute('type') === 'radio') continue
    if (describes.has(field)) {
      if (field.hasAttribute('aria-invalid') && !field.hasAttribute(INVALID)) continue
      set(field, 'aria-invalid', 'true')
      set(field, INVALID, '')
    } else if (field.hasAttribute(INVALID)) {
      field.removeAttribute('aria-invalid')
      field.removeAttribute(INVALID)
    }
  }
}

/**
 * Remenda o Brick agora e de novo a cada redesenho dele (um `MutationObserver` só no
 * lugar do Brick, para nós novos). Devolve como parar (ao desmontar o Brick).
 *
 * Também repete o resumo de erros quando o cliente aperta "Pagar" de novo e o Brick não
 * muda nada (os mesmos campos seguem vazios): o `role="alert"` do resumo já está na tela e
 * o leitor de tela não o diz outra vez. O texto vai a uma região viva própria, fora do
 * Brick e da vista (criada vazia aqui, tirada ao parar), esvaziada antes de cada anúncio
 * para o mesmo texto ser dito de novo, e de vez quando o resumo sai do Brick. Se o Brick
 * redesenhar o resumo (nó novo ou texto novo), o alerta dele fala por si e nada é
 * repetido; sem nenhuma mensagem de campo à vista (tudo corrigido), também não.
 */
export function watchBrickA11y(root: HTMLElement): () => void {
  /** O tempo para o Brick validar e redesenhar depois do "Pagar". */
  const SETTLE_MS = 300
  /** A região vazia por um instante: o mesmo texto volta como um anúncio novo. */
  const REPEAT_MS = 100
  patchBrickA11y(root)
  const region = root.ownerDocument.createElement('p')
  /**
   * O resumo de erros: o alerta da linha do "Pagar". O Brick tem outro alerta sem campo na
   * linha, o do cartão não aceito ("Ocorreu um erro…"), que vem antes na página.
   */
  const summary = () => {
    const button = root.querySelector('button[type="submit"]')
    if (!button) return null
    return (
      Array.from(root.querySelectorAll('[role="alert"]')).find((alert) =>
        alert.parentElement?.parentElement?.contains(button),
      ) ?? null
    )
  }
  const observer = new MutationObserver(() => {
    patchBrickA11y(root)
    // O resumo saiu do Brick (o cliente corrigiu os campos): o texto repetido sai também.
    if (!summary()) region.textContent = ''
  })
  observer.observe(root, { childList: true, subtree: true })

  region.setAttribute('data-slot', 'brick-notice')
  region.setAttribute('aria-live', 'assertive')
  region.className = 'sr-only'
  root.ownerDocument.body.append(region)
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (run: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      run()
    }, ms)
    timers.add(timer)
  }
  // O Brick real não dispara `submit` (ele trata o clique do "Pagar", que chega num nó de
  // dentro do botão; visto em 03/12/2026): vale o clique no botão de envio, que também é o
  // que o navegador faz com o Enter num campo.
  const onPay = (event: Event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.closest('button[type="submit"]')) return
    const before = summary()
    const text = before?.textContent?.trim()
    // Sem resumo antes: o que o Brick desenhar agora já nasce alerta.
    if (!before || !text) return
    later(() => {
      const after = summary()
      if (after !== before || after.textContent?.trim() !== text) return
      // Sem mensagem de campo à vista (as que não são alerta), o cliente já corrigiu tudo:
      // este "Pagar" é um envio, não o mesmo erro de novo.
      const fieldErrors = Array.from(root.querySelectorAll('svg + p')).some(
        (message) => message.getAttribute('role') !== 'alert' && message.textContent?.trim(),
      )
      if (!fieldErrors) return
      region.textContent = ''
      later(() => {
        region.textContent = text
      }, REPEAT_MS)
    }, SETTLE_MS)
  }
  root.addEventListener('click', onPay, true)

  return () => {
    observer.disconnect()
    root.removeEventListener('click', onPay, true)
    for (const timer of timers) clearTimeout(timer)
    region.remove()
  }
}
