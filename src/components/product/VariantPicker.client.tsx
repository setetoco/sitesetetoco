'use client'

import React, { useId, useState } from 'react'

import { chipVariants } from '@/components/store/Chip'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { formatBRL } from '@/lib/locale'
import {
  isBuyable,
  selectableChoices,
  VARIANT_PARAM,
  variantForChoice,
  variantValue,
} from '@/lib/product/selection'
import type { PageVariant, VariantChoice, VariantGroup } from '@/lib/product/types'
import { cn } from '@/utilities/cn'

type Props = {
  groups: VariantGroup[]
  variants: PageVariant[]
  selected: PageVariant
  /** Endereço da página do produto: destino do formulário sem JavaScript. */
  action: string
  /** `replace`: a troca veio das setas (não empilha uma entrada do histórico por tecla). */
  onSelect: (variant: PageVariant, options?: { replace?: boolean }) => void
}

type Option = {
  choice: VariantChoice
  /** Para onde o clique vai (`variantForChoice`): pode trocar também os outros grupos. */
  variant: PageVariant | null
  checked: boolean
  /** Nenhuma variação usa a opção: "indisponível". */
  missing: boolean
  /** Há variação com a opção, mas nenhuma à venda: "sem estoque". */
  soldOut: boolean
}

/** Combinação cadastrada, para a lista nativa (sem JavaScript). */
type Combination = { label: string; variant: PageVariant }

/** Setas do grupo de rádio (WAI-ARIA): → e ↓ avançam, ← e ↑ voltam, com volta no fim. */
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

function optionsOf(
  group: VariantGroup,
  groups: VariantGroup[],
  variants: PageVariant[],
  selected: PageVariant,
): Option[] {
  return group.options.map((choice) => {
    const variant = variantForChoice({ groups, variants }, selected, choice.id)
    return {
      choice,
      variant,
      checked: selected.optionIds.includes(choice.id),
      missing: variant === null,
      soldOut: variant !== null && !isBuyable(variant),
    }
  })
}

/** Posição da combinação: a de cada opção no seu grupo, na ordem dos grupos (o 1º pesa mais). */
const byOptionOrder = (a: number[], b: number[]) =>
  a.map((position, group) => position - (b[group] ?? 0)).find((diff) => diff !== 0) ?? 0

/**
 * Uma linha por combinação cadastrada ("Verde · Grande"): as variações que a
 * página pode mostrar (`selectableChoices`), na ordem das opções de cada grupo.
 * Combinação repetida no cadastro: vale a primeira.
 */
function combinationsOf(groups: VariantGroup[], variants: PageVariant[]): Combination[] {
  const seen = new Set<string>()
  return variants
    .flatMap((variant) => {
      const choices = selectableChoices(groups, variant)
      if (!choices) return []
      const order = choices.map((choice, group) => groups[group]?.options.indexOf(choice) ?? 0)
      const key = order.join()
      if (seen.has(key)) return []
      seen.add(key)
      return [{ label: choices.map((choice) => choice.label).join(' · '), variant, order }]
    })
    .sort((a, b) => byOptionOrder(a.order, b.order))
    .map(({ label, variant }) => ({ label, variant }))
}

const unavailable = (option: Option) => option.missing || option.soldOut

/** Motivo em texto (docs/04-frontend/componentes.md, Componentes 5): nunca inventado. */
const reasonOf = (option: Option) =>
  option.missing ? 'indisponível' : option.soldOut ? 'sem estoque' : null

/** "; Tamanho mudou para Grande" por outro grupo que a escolha também troca, na ordem dos grupos. */
const otherChangesOf = (
  clicked: VariantChoice,
  target: PageVariant,
  groups: VariantGroup[],
  selected: PageVariant,
) =>
  groups
    .flatMap((group) =>
      group.options
        .filter(
          (choice) =>
            choice.id !== clicked.id &&
            target.optionIds.includes(choice.id) &&
            !selected.optionIds.includes(choice.id),
        )
        .map((choice) => `; ${group.label} mudou para ${choice.label}`),
    )
    .join('')

const announcementOf = (option: Option, groups: VariantGroup[], selected: PageVariant) => {
  const { choice, variant } = option
  const reason = reasonOf(option)
  if (reason || variant?.cents == null) return `${choice.label}: ${reason ?? 'indisponível'}`
  const otherChanges = otherChangesOf(choice, variant, groups, selected)
  return `${choice.label}: ${formatBRL(variant.cents)}, disponível${otherChanges}`
}

/** Pista em texto da indisponível (nunca só a cor), como o `<small>` de `.var-chip` em produto.html. */
const ReasonTag = ({ reason }: { reason: string }) => (
  <span className="text-xs font-semiforte tracking-marcador uppercase">
    <span aria-hidden="true">· </span>
    {reason}
  </span>
)

const UNAVAILABLE_CLASS =
  'border-dashed bg-superficie-elevada text-texto-desabilitado hover:bg-superficie-elevada'

/** Visual de `.var-chip`: o do `Chip` e, na indisponível, o de indisponível (Componentes 5). */
const optionClass = (option: Option) =>
  cn(
    chipVariants({ selected: option.checked }),
    unavailable(option) && !option.checked && UNAVAILABLE_CLASS,
  )

/**
 * Sem JavaScript, quem pinta a marcada e a desabilitada é o estado nativo do
 * rádio (`:checked`, `:disabled`), nunca o estado do servidor: o clique já troca
 * o visual antes de enviar. As classes são as mesmas em todas as opções. O grupo
 * é nomeado (`group/opcao`): um `.group` acima não acende todos os checks.
 */
const NATIVE_OPTION_CLASS = cn(
  chipVariants({ selected: false }),
  'group/opcao cursor-pointer',
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foco',
  'has-[:checked]:border-acao-primaria has-[:checked]:bg-acao-primaria has-[:checked]:text-texto-sobre-acao has-[:checked]:hover:border-acao-primaria-hover has-[:checked]:hover:bg-acao-primaria-hover',
  'has-[:disabled]:cursor-not-allowed has-[:disabled]:border-dashed has-[:disabled]:bg-superficie-elevada has-[:disabled]:text-texto-desabilitado has-[:disabled]:hover:bg-superficie-elevada',
)

/**
 * Formulário GET de dentro do `<noscript>`: UMA lista de rádios nativos
 * `variacao`, uma por combinação cadastrada ("Verde · Grande"; com um tipo só,
 * uma por opção), valor = `variantValue`, a sem estoque desabilitada, e o botão
 * "Escolher". Um nome só, então nunca há dois marcados. O React manda o conteúdo
 * do `<noscript>` no HTML do servidor e não o monta no cliente.
 */
function NoScriptForm({ groups, variants, selected, action }: Omit<Props, 'onSelect'>) {
  return (
    <form method="get" action={action} className="flex flex-col gap-5">
      <fieldset>
        <legend className="mb-2.5 text-sm font-semiforte text-texto-primario">
          {groups.map((group) => group.label).join(' e ')}
        </legend>
        <div className="flex flex-wrap gap-2">
          {combinationsOf(groups, variants).map(({ label, variant }) => {
            const soldOut = !isBuyable(variant)
            return (
              <label key={variant.id} className={NATIVE_OPTION_CLASS}>
                <input
                  type="radio"
                  name={VARIANT_PARAM}
                  value={variantValue(groups, variant)}
                  defaultChecked={variant.id === selected.id}
                  disabled={soldOut}
                  className="sr-only"
                />
                <Icon name="check" className="hidden group-has-[:checked]/opcao:inline-block" />
                {label}
                {soldOut ? <ReasonTag reason="sem estoque" /> : null}
              </label>
            )
          })}
        </div>
      </fieldset>
      <Button type="submit" variant="secondary" size="md">
        Escolher
      </Button>
    </form>
  )
}

/**
 * Seletor de variação: um grupo de rádio por tipo (Cor, Tamanho), com o rótulo
 * "Cor: Branca". O servidor e o cliente mandam o MESMO HTML (nada troca na
 * hidratação: sem salto nem perda de foco).
 * - `role="radio"` + `aria-checked`, um ponto de Tab por grupo (a opção
 *   escolhida) e as setas passando por todas as opções; chegar numa comprável a
 *   escolhe, numa indisponível só leva o foco. A troca vai por `onSelect` e a
 *   região `aria-live` (presente desde o 1º render) anuncia.
 * - A opção leva à variação de `variantForChoice`: se a combinação com a escolha
 *   atual não existe (ou está sem estoque), troca também o outro grupo e o
 *   anúncio diz qual ("; Tamanho mudou para Grande").
 * - Sem JavaScript: os grupos ARIA somem (`noscript:hidden`, `@media (scripting: none)`)
 *   e o `<noscript>` traz o `NoScriptForm`; a região `aria-live` fica fora dos dois.
 */
export function VariantPicker({ groups, variants, selected, action, onSelect }: Props) {
  const id = useId()
  const [announcement, setAnnouncement] = useState('')

  const choose = (option: Option, replace = false) => {
    // O clique leva aonde já se está: nada a trocar nem a dizer. A marcada de uma variação
    // sem estoque (aberta por link) pode levar a outra, à venda; sem nenhuma, só diz o motivo.
    if (option.variant?.id === selected.id && !unavailable(option)) return
    setAnnouncement(announcementOf(option, groups, selected))
    // Pelo clique, só a variação; pelas setas, `replace` (não empilha uma entrada por tecla).
    if (!unavailable(option) && option.variant) {
      if (replace) onSelect(option.variant, { replace })
      else onSelect(option.variant)
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, options: Option[]) => {
    const step = STEP[event.key]
    if (!step) return
    event.preventDefault()
    const radios = [
      ...(event.currentTarget
        .closest('[role="radiogroup"]')
        ?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []),
    ]
    const index = (radios.indexOf(event.currentTarget) + step + radios.length) % radios.length
    radios[index]?.focus()
    const next = options[index]
    if (next && !unavailable(next) && !next.checked) choose(next, true)
  }

  return (
    <div>
      {/* sem JavaScript os grupos ARIA são inertes: somem (`noscript:`) e fica só o formulário do <noscript> */}
      <div className="flex flex-col gap-5 noscript:hidden">
        {groups.map((group) => {
          const options = optionsOf(group, groups, variants, selected)
          const current = options.find((option) => option.checked)
          const labelId = `${id}-${group.typeId}`
          return (
            <div key={group.typeId}>
              <p id={labelId} className="mb-2.5 text-sm font-semiforte text-texto-primario">
                {group.label}
                {current ? (
                  <>
                    :{' '}
                    <span className="font-regular text-texto-secundario">
                      {current.choice.label}
                    </span>
                  </>
                ) : null}
              </p>
              <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
                {options.map((option) => {
                  const reason = reasonOf(option)
                  return (
                    <button
                      key={option.choice.id}
                      type="button"
                      role="radio"
                      aria-checked={option.checked}
                      aria-disabled={unavailable(option) || undefined}
                      tabIndex={option.checked ? 0 : -1}
                      onClick={() => choose(option)}
                      onKeyDown={(event) => onKeyDown(event, options)}
                      className={cn(
                        optionClass(option),
                        unavailable(option) && 'cursor-not-allowed',
                      )}
                    >
                      {option.checked ? <Icon name="check" /> : null}
                      {option.choice.label}
                      {reason ? <ReasonTag reason={reason} /> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <noscript>
        <NoScriptForm groups={groups} variants={variants} selected={selected} action={action} />
      </noscript>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
