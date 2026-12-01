/** O script de cada endereço que está carregando (ou já carregou), e a promessa dele. */
const loading = new Map<string, { script: HTMLScriptElement; promise: Promise<unknown> }>()

/**
 * O prazo de um script: sem `load` nem `error` até aqui, ele travou (o mesmo prazo de quem
 * espera por ele: `useTurnstile` e o `CardPanel`).
 */
const SCRIPT_TIMEOUT_MS = 30_000

/**
 * Um script oficial de terceiro (Turnstile, SDK do Mercado Pago), sem pacote: a API que
 * `read` acha na página, já carregada, ou a do script de `url`, baixado uma vez só (quem
 * pede de novo enquanto ele carrega recebe a mesma promessa). Script que falha, que
 * carrega sem a API ou que trava (30 s sem `load` nem `error`) sai da página e do
 * registro e a promessa rejeita: o próximo pedido baixa de novo.
 */
export function loadScript<T>(url: string, read: () => T | undefined): Promise<T> {
  const ready = read()
  if (ready) return Promise.resolve(ready)
  const known = loading.get(url)
  // Script que saiu da página (falhou, travou, ou alguém o tirou) não vale mais.
  if (known?.script.isConnected) return known.promise as Promise<T>
  const script = Object.assign(document.createElement('script'), { src: url, async: true })
  const promise = new Promise<T>((resolve, reject) => {
    const fail = () => {
      clearTimeout(deadline)
      script.remove()
      if (loading.get(url)?.script === script) loading.delete(url)
      reject(new Error(`script não carregou: ${url}`))
    }
    const deadline = setTimeout(fail, SCRIPT_TIMEOUT_MS)
    script.addEventListener('load', () => {
      clearTimeout(deadline)
      const api = read()
      if (api) resolve(api)
      else fail()
    })
    script.addEventListener('error', fail)
  })
  loading.set(url, { script, promise })
  document.head.append(script)
  return promise
}
