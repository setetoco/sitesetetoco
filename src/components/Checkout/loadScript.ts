/** A tag de cada endereço que está na página (carregando ou carregada), e a resposta dela. */
const loading = new Map<string, { script: HTMLScriptElement; answer: Promise<unknown> }>()

/**
 * O prazo de quem espera por um script: sem `load` nem `error` até aqui, o pedido acaba.
 * É também o prazo de quem pede (a tentativa do `useTurnstile`, o Brick do `CardPanel`):
 * um número só, aqui.
 */
export const SCRIPT_TIMEOUT_MS = 30_000

/**
 * A tag de `url`, posta na página, e a resposta dela: a API no `load`; no `error`, ou no
 * `load` sem a API, a tag sai da página e do registro e a resposta rejeita.
 */
function download<T>(url: string, read: () => T | undefined): Promise<T> {
  const script = Object.assign(document.createElement('script'), { src: url, async: true })
  const answer = new Promise<T>((resolve, reject) => {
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
  loading.set(url, { script, answer })
  document.head.append(script)
  return answer
}

/**
 * Um script oficial de terceiro (Turnstile, SDK e script de segurança do Mercado Pago), sem
 * pacote: a API que `read` acha na página, já carregada, ou a do script de `url`, que nunca
 * é baixado duas vezes enquanto a tag dele está na página (um script que rodasse duas vezes
 * repetiria o que faz ao carregar). Quem pede com a tag ainda carregando espera a mesma
 * tag. Script que falha, ou que carrega sem a API, sai da página e do registro: o próximo
 * pedido baixa de novo.
 *
 * O prazo (30 s sem `load` nem `error`) é só de quem pediu: a promessa dele rejeita, e a
 * tag fica, porque tirá-la não cancela o download (o script atrasado rodaria do mesmo
 * jeito, e outro download rodaria de novo). Se ela carregar depois, o próximo pedido acha
 * a API pronta.
 */
export function loadScript<T>(url: string, read: () => T | undefined): Promise<T> {
  const ready = read()
  if (ready) return Promise.resolve(ready)
  const known = loading.get(url)
  // Tag que alguém tirou da página não vale mais.
  const answer = known?.script.isConnected ? (known.answer as Promise<T>) : download(url, read)
  return new Promise<T>((resolve, reject) => {
    const deadline = setTimeout(
      () => reject(new Error(`script não carregou no prazo: ${url}`)),
      SCRIPT_TIMEOUT_MS,
    )
    answer.finally(() => clearTimeout(deadline)).then(resolve, reject)
  })
}
