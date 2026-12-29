import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { CEP_ERRORS } from '@/components/Shipping/messages'
import { sameCity } from '@/lib/checkout/address'
import { deliverySchema } from '@/lib/checkout/contract'
import type { ShippingQuoteView } from '@/components/Shipping/useShippingQuoteFor'

import type { useCheckoutState } from '../CheckoutState'
import {
  ADDRESS_FIELDS,
  CEP_SHAPE,
  isUf,
  isWideStateError,
  type FilledBy,
  type FilledName,
  type Form,
  type Name,
  type Validation,
} from './deliveryFields'

/** Os 4 campos que o CEP preenche. */
const FILLED_NAMES: FilledName[] = ['street', 'district', 'city', 'state']

/** A cidade do CEP passa no contrato do endereço (nem vazia, nem longa demais). */
const fitsCity = (cidade: string) => deliverySchema.shape.city.safeParse(cidade).success

/**
 * O CEP do formulário da Entrega: o erro do CEP, rua, bairro, cidade e UF pela cotação, a
 * Cidade e a UF travadas quando o CEP as dá, o endereço à vista ou escondido, "Trocar CEP" e o
 * foco quando o CEP sai da tela. A ordem dos efeitos do formulário depende do lugar desta
 * chamada nele: não mover.
 */
export function useCepAddress({
  cep,
  view,
  canQuote,
  uid,
  noNumberId,
  checkout,
  rejectedCepRef,
  refusedRef,
  unplacedRef,
  filledRef,
  getValues,
  setValue,
  getFieldState,
  setError,
  clearErrors,
}: {
  cep: string | null
  view: ShippingQuoteView
  canQuote: boolean
  uid: string
  noNumberId: string
  checkout: ReturnType<typeof useCheckoutState>
  rejectedCepRef: Validation['rejected']
  refusedRef: Validation['refused']
  unplacedRef: Validation['unplaced']
  filledRef: RefObject<FilledBy>
  getValues: Form['getValues']
  setValue: Form['setValue']
  getFieldState: Form['getFieldState']
  setError: Form['setError']
  clearErrors: Form['clearErrors']
}) {
  const { hydrated } = checkout
  // O CEP válido que chega ao campo tira o erro de formato ou de campo vazio do envio anterior
  // (o formulário só confere de novo no blur, e a cotação deste CEP já está na tela). O da
  // rota tem dono: a resposta da cotação.
  useEffect(() => {
    if (cep === null) return
    const type = getFieldState('postalCode').error?.type
    if (type && type !== 'server') clearErrors('postalCode')
  }, [cep, getFieldState, clearErrors])

  /** A rota respondeu por este CEP com endereço (ou sem) para preencher à mão. */
  const answered =
    view.status === 'ready' || (view.status === 'error' && view.erro === 'indisponivel')
  const serverError = view.status === 'error' ? CEP_ERRORS[view.erro] : undefined
  /** O endereço da resposta na tela (`null` sem resposta ou sem ViaCEP). */
  const local = view.status === 'ready' ? view.body.local : null
  /** A linha do lugar: "bairro, cidade — UF" (sem bairro, "cidade — UF"); `null` sem endereço. */
  const place = local
    ? `${local.bairro ? `${local.bairro}, ` : ''}${local.cidade} — ${local.uf}`
    : null

  /**
   * A Cidade e a UF travadas (só leitura): são as do CEP `cep`, que as trouxe. A trava é do
   * CEP, não da resposta na tela: a recotação que falha e o CEP incompleto não a abrem; outro
   * CEP válido, sim, até a resposta dele. Valor que não passa no contrato (UF fora das 27,
   * cidade vazia ou longa demais) nunca trava: ninguém o corrigiria.
   */
  const [lock, setLock] = useState<{ cep: string; city: boolean; state: boolean } | null>(null)
  const lockNow =
    view.status === 'idle' || view.cep === lock?.cep
      ? lock
      : local
        ? { cep: view.cep, city: fitsCity(local.cidade), state: isUf(local.uf) }
        : null
  /**
   * O aviso de conferir o endereço, até o próximo envio: o último envio era válido e só mostrou
   * o endereço escondido, ou o CEP trocou a cidade ou a UF que ela tinha.
   */
  const [confirming, setConfirming] = useState(false)
  if (lockNow !== lock) {
    setLock(lockNow)
    // A trava chega e troca o que ela tinha (o guardado, ou o digitado com o ViaCEP fora): só
    // outra cidade ou outra UF avisam; outra grafia da mesma cidade e o campo vazio, não.
    if (lockNow && local) {
      const city = lockNow.city ? getValues('city') : ''
      const state = lockNow.state ? getValues('state') : ''
      if ((city !== '' && !sameCity(local.cidade, city)) || (state !== '' && state !== local.uf)) {
        setConfirming(true)
      }
    }
  }
  const locked = { city: lock?.city ?? false, state: lock?.state ?? false }

  /**
   * O CEP respondeu sem o endereço: o aviso de preencher à mão. Decidido uma vez, quando a
   * resposta chega (se a rua, o bairro, a cidade e a UF já estavam na tela, do estado ou do
   * rascunho, não há o que avisar), e fica enquanto ela preenche. Sai com o CEP incompleto, com
   * outro CEP e quando a resposta traz o endereço.
   */
  const [unfound, setUnfound] = useState<{ cep: string; notice: boolean } | null>(null)
  const unfoundNow =
    view.status === 'idle' || local
      ? null
      : view.cep === unfound?.cep
        ? unfound
        : answered
          ? { cep: view.cep, notice: FILLED_NAMES.some((name) => getValues(name) === '') }
          : null
  if (unfoundNow !== unfound) setUnfound(unfoundNow)
  const noAddress = unfound?.notice ?? false

  // O erro da rota é da resposta na tela: cada resposta com ele marca o campo, a seguinte sem
  // ele o tira. Por `setError`, que não move o foco (o padrão do carrinho).
  useEffect(() => {
    rejectedCepRef.current =
      view.status === 'error' && serverError ? { cep: view.cep, message: serverError } : null
    if (serverError) setError('postalCode', { type: 'server', message: serverError })
    else if (getFieldState('postalCode').error?.type === 'server') clearErrors('postalCode')
  }, [view, serverError, setError, clearErrors, getFieldState, rejectedCepRef])

  // A UF pela faixa do CEP: só depois da resposta dele, sem a cidade e com a UF aberta. Junto
  // com o desenho (efeito de layout): o blur que chega logo depois dos campos à vista já a lê.
  useLayoutEffect(() => {
    unplacedRef.current = answered && !local && !locked.state ? view.cep : null
  }, [view, answered, local, locked.state, unplacedRef])

  /**
   * Rua, bairro, cidade e UF são do CEP (`filledRef`):
   * - outro CEP válido: os 4 saem já, no `loading`, sem esperar a resposta (ela pode não vir,
   *   e o envio gravaria o endereço antigo com o CEP novo), e passam a ser do CEP novo; a
   *   resposta dele os preenche (vazio onde ela não traz);
   * - o mesmo CEP (recotação, "Tentar de novo", o CEP salvo ao abrir): a resposta só mexe no
   *   campo vazio ou no que a consulta escreveu e o cliente não mudou. O que veio do estado ou
   *   o cliente digitou para este CEP (também durante a consulta dele) nunca é trocado. A
   *   exceção são a Cidade e a UF que o CEP dá: são sempre as dele (travadas).
   * A recusa do Pagamento guardada (`refusedRef`) sai com outro CEP e com a trava, e o erro da
   * UF pela faixa sai com outro CEP, sem virarem erro de campo vazio.
   * Antes da pintura e antes do efeito do foco: os campos aparecem já preenchidos e o foco
   * acha o 1º vazio de verdade.
   */
  useLayoutEffect(() => {
    // CEP incompleto: nada muda.
    if (view.status === 'idle') return
    const sameCep = filledRef.current.cep === view.cep
    const refused = refusedRef.current
    if (refused && (!sameCep || local)) {
      refusedRef.current = null
      clearErrors(refused.field)
    }
    // O erro da UF pela faixa era do CEP anterior: sai com ele, também sem virar "Selecione.".
    if (!sameCep && isWideStateError(getFieldState('state').error?.type)) clearErrors('state')
    // O mesmo CEP sem endereço novo (consultando, ViaCEP ou frete fora): nada muda.
    if (!local && sameCep) return
    const next: Record<FilledName, string> = {
      street: local?.rua ?? '',
      district: local?.bairro ?? '',
      city: local?.cidade ?? '',
      state: local && isUf(local.uf) ? local.uf : '',
    }
    const forced = {
      street: false,
      district: false,
      city: !!local && fitsCity(next.city),
      state: next.state !== '',
    }
    for (const name of Object.keys(next) as FilledName[]) {
      const current = getValues(name)
      if (forced[name]) {
        filledRef.current.values[name] = next[name]
        if (getFieldState(name).error) clearErrors(name)
        if (current !== next[name]) setValue(name, next[name])
        continue
      }
      if (sameCep && current !== '' && current !== filledRef.current.values[name]) continue
      filledRef.current.values[name] = next[name]
      if (current !== next[name]) {
        setValue(name, next[name], { shouldValidate: !!getFieldState(name).error })
      }
    }
    filledRef.current.cep = view.cep
  }, [view, local, getValues, setValue, getFieldState, clearErrors, filledRef, refusedRef])

  /** Os campos do endereço à vista: pela resposta, pelo endereço salvo ou pelo envio. */
  const [revealed, setRevealed] = useState(false)
  /** "Trocar CEP" com este CEP no campo: a resposta dele só revela de novo depois de o CEP mudar. */
  const [changing, setChanging] = useState<{ cep: string | null } | null>(null)
  /** O endereço salvo ("Alterar", F5) é lido uma vez, depois do `hydrated`. */
  const [savedRead, setSavedRead] = useState(false)
  if (hydrated && !savedRead) {
    setSavedRead(true)
    if (checkout.delivery) setRevealed(true)
  }
  if (changing && changing.cep !== cep) setChanging(null)
  if (!revealed && !changing && answered) setRevealed(true)
  /**
   * O cliente está corrigindo o CEP: desde a recusa da rota até a próxima resposta que não
   * o recuse (`answered`). O erro sumir ou o CEP ficar incompleto no meio da correção não o
   * encerra.
   */
  const [fixingCep, setFixingCep] = useState(false)
  if (serverError && !fixingCep) setFixingCep(true)
  if (answered && fixingCep) setFixingCep(false)
  /**
   * Sem linha vendável a rota não é chamada (a guarda da 13D já leva ao carrinho): o endereço
   * e o CEP à vista, por defesa. Uma vez à vista assim, ficam (a cotação passar a ser possível
   * não os esconde: o foco pode estar neles) até a resposta do CEP, que troca a tela como sempre.
   */
  const [unquoted, setUnquoted] = useState(false)
  if (!canQuote && !unquoted) setUnquoted(true)
  if (unquoted && canQuote && answered) setUnquoted(false)
  const addressShown = unquoted || revealed
  /** O CEP grande: até haver endereço, sem cotação possível, ou com o CEP em correção. */
  const heroShown = !revealed || unquoted || fixingCep
  const isShown = (name: Name) =>
    name === 'postalCode' ? heroShown : ADDRESS_FIELDS.includes(name) ? addressShown : true

  /** O pedido de foco para quando a tela trocar: o CEP ("Trocar CEP") ou o endereço (envio). */
  const focusNextRef = useRef<'cep' | 'address' | null>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const placeRef = useRef<HTMLDivElement>(null)
  // Antes da pintura (o navegador ainda não tirou o foco do campo escondido): o foco nunca cai no `body`.
  useLayoutEffect(() => {
    const wanted = focusNextRef.current
    if (heroShown) {
      // A linha do lugar saiu da tela com o foco em "Trocar CEP" (a recotação do mesmo CEP
      // foi recusada): o foco vai ao CEP, que voltou com o erro. Fora dela, fica onde está.
      const fromPlace = placeRef.current?.contains(document.activeElement) ?? false
      if (wanted !== 'cep' && !fromPlace) return
      focusNextRef.current = null
      // Direto no input: o `setFocus` do react-hook-form espera um `setTimeout`, e até lá o
      // foco cairia no `body` (o botão em foco acabou de sair da tela).
      const input = document.getElementById(`${uid}postalCode`) as HTMLInputElement | null
      input?.focus()
      // "Trocar CEP": o texto selecionado, para digitar por cima.
      if (wanted === 'cep') input?.select()
      return
    }
    // O CEP grande saiu da tela com o foco nele: vai ao 1º campo vazio do endereço (o Número
    // depois da consulta, a Rua à mão); fora dele, o foco fica onde está (WCAG 3.2.2).
    if (wanted !== 'address' && !heroRef.current?.contains(document.activeElement)) return
    focusNextRef.current = null
    const empty = (['street', 'number', 'district', 'city', 'state'] as const).find(
      (name) => !getValues(name),
    )
    const target = empty ?? 'number'
    // Com "Sem número" o campo fica desligado: o foco vai à caixa.
    const id = target === 'number' && getValues('noNumber') ? noNumberId : `${uid}${target}`
    document.getElementById(id)?.focus()
  }, [heroShown, getValues, uid, noNumberId])

  const changeCep = () => {
    focusNextRef.current = 'cep'
    setChanging({ cep })
    setRevealed(false)
    setConfirming(false)
  }
  /**
   * Depois de "Trocar CEP", o mesmo CEP de novo no campo (colado por cima, ou o preenchimento
   * do navegador): o valor não muda, então o `cep` também não, e só o evento `input` avisa. O
   * endereço volta, e o foco vai a ele (o CEP grande sai da tela). Só o CEP inteiro, num dos
   * jeitos de escrevê-lo (`CEP_SHAPE`): a tecla que a máscara recusa (uma letra depois do
   * CEP) também dispara o `input` e não conta. Sair do campo sem mexer nele não o traz: aí
   * quem mostra o endereço é o envio.
   */
  const confirmSameCep = (event: FormEvent<HTMLElement>) => {
    if (!changing?.cep || !(event.target instanceof HTMLInputElement)) return
    const typed = event.target.value.trim()
    if (CEP_SHAPE.test(typed) && typed.replace(/\D/g, '') === changing.cep) setChanging(null)
  }

  return {
    serverError,
    place,
    locked,
    setRevealed,
    confirming,
    setConfirming,
    noAddress,
    setFixingCep,
    addressShown,
    heroShown,
    isShown,
    focusNextRef,
    heroRef,
    placeRef,
    changeCep,
    confirmSameCep,
  }
}
