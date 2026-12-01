/** O script de cada endereço que está carregando (ou já carregou), e a promessa dele. */
const loading = new Map<string, { script: HTMLScriptElement; promise: Promise<unknown> }>()

/**
 * Um script oficial de terceiro (Turnstile, SDK do Mercado Pago), sem pacote: a API que
 * `read` acha na página, já carregada, ou a do script de `url`, baixado uma vez só (quem
 * pede de novo enquanto ele carrega recebe a mesma promessa). Script que falha, ou que
 * carrega sem a API, sai da página e do registro: o próximo pedido baixa de novo.
 */
export function loadScript<T>(url: string, read: () => T | undefined): Promise<T> {
  const ready = read()
  if (ready) return Promise.resolve(ready)
  const known = loading.get(url)
  // Script que saiu da página (falhou, ou alguém o tirou) não vale mais.
  if (known?.script.isConnected) return known.promise as Promise<T>
  const script = Object.assign(document.createElement('script'), { src: url, async: true })
  const promise = new Promise<T>((resolve, reject) => {
    const fail = () => {
      script.remove()
      if (loading.get(url)?.script === script) loading.delete(url)
      reject(new Error(`script não carregou: ${url}`))
    }
    script.addEventListener('load', () => {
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
