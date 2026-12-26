import { SIGN_OUT_EARLY, signOutCookie } from '@/lib/auth/signOutCookie'

/**
 * O pedido de sair da conta (D-0052, D-0091). Fica aberto do clique até a resposta do servidor
 * (`useSignOut`): a /logout aberta com ele sai sozinha (sem ele, um link de fora, ela pergunta), e quem
 * aperta "Voltar" no meio é levado a ela, para a saída terminar (`useStoredPageGuard` e, nas telas da
 * conta, o servidor: `signedInOrLogin`).
 *
 * Num cookie, que vale para todas as abas, como o login. Não no `sessionStorage`: no Firefox, a página
 * que volta da memória ainda lê o de antes de ser guardada. Vale 2 minutos: a saída que nunca respondeu
 * não prende ninguém.
 */
const REQUEST_SECONDS = 120
export const LOGOUT_PATH = '/logout'

const isHttps = () => location.protocol === 'https:'
const setRequest = (value: string, seconds: number) => {
  const secure = isHttps() ? '; secure' : ''
  document.cookie = `${signOutCookie(isHttps())}=${value}; path=/; max-age=${seconds}; samesite=lax${secure}`
}
/**
 * De quem é o pedido: de quem tinha conta (`conta`) ou, com a conta ainda a caminho na tela, talvez de
 * uma visitante (`duvida`), que não pode perder o carrinho dela.
 */
export type SignOutRequest = 'conta' | 'duvida'
export function signOutRequest(): SignOutRequest | undefined {
  const name = `${signOutCookie(isHttps())}=`
  const value = document.cookie.split('; ').find((cookie) => cookie.startsWith(name))
  const request = value?.slice(name.length)
  return request === 'conta' || request === 'duvida' ? request : undefined
}
export const markSignOut = (request: SignOutRequest): void => setRequest(request, REQUEST_SECONDS)
export const forgetSignOut = (): void => setRequest('', 0)

/** Quanto a tela espera a resposta da saída antes de oferecer "Tentar de novo". */
export const SIGN_OUT_TIMEOUT_MS = 10_000

/**
 * `POST /conta/sair`. `keepalive`: o pedido segue mesmo que a página feche antes da resposta. `early`: o
 * adiantado pelo menu, cuja resposta não mexe no login do aparelho (`SIGN_OUT_EARLY`).
 */
export async function postSignOut({ early = false } = {}): Promise<Response> {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), SIGN_OUT_TIMEOUT_MS)
  try {
    return await fetch('/conta/sair', {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(early ? SIGN_OUT_EARLY : {}) },
      keepalive: true,
      method: 'POST',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(deadline)
  }
}

/** Abre a /logout numa carga nova. */
export function openLogout(): void {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a carga nova é de propósito
  window.location.assign(LOGOUT_PATH)
}

/**
 * Uma marca que muda a cada conta que entra ou sai neste aparelho. A página de uma visitante a compara
 * ao voltar da memória (`useStoredPageGuard`). No `localStorage`, que ela lê como está agora. Bloqueado:
 * sempre `null`, e a página reaparece como o navegador a guardou.
 *
 * Antes do `|`, a última saída (`lastSignOut`): só muda com o "Sair", nunca com a sessão que venceu.
 */
const CHANGES_KEY = 'conta_trocas'
export function accountChanges(): string | null {
  try {
    return localStorage.getItem(CHANGES_KEY)
  } catch {
    return null
  }
}
/** A marca mudou em outra aba (o navegador só avisa as outras). */
export const isAccountChange = ({ key }: StorageEvent): boolean => key === CHANGES_KEY
const newMark = () => `${Date.now()}-${Math.random()}`
/** A última vez que uma conta saiu neste aparelho; vazia, nenhuma. */
export const lastSignOut = (): string => accountChanges()?.split('|')[0] ?? ''
/** `left`: a conta saiu pelo "Sair". */
export function noteAccountChange({ left = false } = {}): void {
  try {
    localStorage.setItem(CHANGES_KEY, `${left ? newMark() : lastSignOut()}|${newMark()}`)
  } catch {
    // Bloqueado: ver acima.
  }
}

/** Fora da /logout, com o pedido aberto: esconde a página e vai terminar a saída. Diz se foi. */
export function resumeSignOut(): boolean {
  if (!signOutRequest() || location.pathname === LOGOUT_PATH) return false
  hidePage()
  location.replace(LOGOUT_PATH)
  return true
}

/**
 * Esconde a página inteira, sem mexer no que ela tem (a rolagem e o que foi digitado ficam). De uma vez:
 * com menos movimento no aparelho, o CSS da loja dá uma transição a tudo, e só a `visibility`, que passa
 * de um elemento ao outro, ainda mostraria 2 quadros no Firefox.
 */
export function hidePage(): void {
  const { style } = document.documentElement
  style.setProperty('transition', 'none', 'important')
  style.opacity = '0'
  style.visibility = 'hidden'
}
export const pageHidden = (): boolean => document.documentElement.style.visibility === 'hidden'
export function showPage(): void {
  const { style } = document.documentElement
  for (const property of ['visibility', 'opacity', 'transition']) style.removeProperty(property)
}
