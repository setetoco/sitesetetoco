'use client'

import React, { useId, useState, useSyncExternalStore } from 'react'

import { chipVariants } from '@/components/store/Chip'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { formatBRL } from '@/lib/locale'
import { isBuyable, VARIANT_PARAM, variantValue } from '@/lib/product/selection'
import type { PageVariant, VariantChoice, VariantGroup } from '@/lib/product/types'
import { cn } from '@/utilities/cn'

type Props = {
  groups: VariantGroup[]
  variants: PageVariant[]
  selected: PageVariant
  /** Endereço da página do produto: destino do formulário sem JavaScript. */
  action: string
  onSelect: (variant: PageVariant) => void
}

type Option = {
  choice: VariantChoice
  /** Variação formada por esta opção com as escolhas atuais dos outros grupos. */
  variant: PageVariant | null
  checked: boolean
  /** Variação formada inexistente ou sem venda: aparece "esgotada" e não se escolhe. */
  soldOut: boolean
}

const subscribeNothing = () => () => {}
/** `false` no servidor e na hidratação (o HTML sem JavaScript); `true` depois de montar. */
const useHydrated = () =>
  useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )

/** Setas do grupo de rádio (WAI-ARIA): → e ↓ avançam, ← e ↑ voltam, com volta no fim. */
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

function optionsOf(
  group: VariantGroup,
  groups: VariantGroup[],
  variants: PageVariant[],
  selected: PageVariant,
): Option[] {
  const groupIds = new Set(group.options.map((option) => option.id))
  const others = selected.optionIds.filter((id) => !groupIds.has(id))
  return group.options.map((choice) => {
    const wanted = [...others, choice.id]
    const variant =
      wanted.length === groups.length
        ? (variants.find(
            (item) =>
              item.optionIds.length === wanted.length &&
              wanted.every((id) => item.optionIds.includes(id)),
          ) ?? null)
        : null
    return {
      choice,
      variant,
      checked: selected.optionIds.includes(choice.id),
      soldOut: variant === null || !isBuyable(variant),
    }
  })
}

const announcementOf = ({ choice, variant, soldOut }: Option) =>
  !soldOut && variant?.cents != null
    ? `${choice.label}: ${formatBRL(variant.cents)}, disponível`
    : `${choice.label}: esgotada`

/** Pista em texto da esgotada (nunca só a cor), como o `<small>` de `.var-chip` em produto.html. */
const SoldOutTag = () => (
  <span className="text-xs font-semiforte tracking-marcador uppercase">
    <span aria-hidden="true">· </span>esgotada
  </span>
)

/** Visual de `.var-chip`: o do `Chip` e, na esgotada, o de indisponível (Componentes 5). */
const optionClass = ({ checked, soldOut }: Option) =>
  cn(
    chipVariants({ selected: checked }),
    soldOut &&
      !checked &&
      'border-dashed bg-superficie-elevada text-texto-desabilitado hover:bg-superficie-elevada',
  )

/**
 * Seletor de variação: um grupo de rádio por tipo (Cor, Tamanho), com o rótulo
 * "Cor — Branca selecionada" do protótipo.
 * - Com JavaScript: `role="radio"` + `aria-checked`, um ponto de Tab por grupo
 *   (a opção escolhida) e as setas passando por todas as opções; chegar numa
 *   comprável a escolhe, numa esgotada só leva o foco. A troca vai por
 *   `onSelect` e a região `aria-live` (presente desde o 1º render) anuncia.
 * - Sem JavaScript (e antes de hidratar): formulário GET com rádios nativos
 *   `variacao`, um por opção comprável, cujo valor já é a variação inteira
 *   formada com as escolhas dos outros grupos (o rádio marcado por último vale
 *   sozinho, então um só nome serve a todos os grupos), e o botão "Escolher".
 */
export function VariantPicker({ groups, variants, selected, action, onSelect }: Props) {
  const hydrated = useHydrated()
  const id = useId()
  const [announcement, setAnnouncement] = useState('')

  const choose = (option: Option) => {
    if (option.checked && !option.soldOut) return
    setAnnouncement(announcementOf(option))
    if (!option.soldOut && option.variant) onSelect(option.variant)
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
    if (next && !next.soldOut && !next.checked) choose(next)
  }

  return (
    <form
      method="get"
      action={action}
      onSubmit={(event) => event.preventDefault()}
      className="flex flex-col gap-5"
    >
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
                  {' '}
                  <span className="font-regular text-texto-secundario">
                    — {current.choice.label} selecionada
                  </span>
                </>
              ) : null}
            </p>
            <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
              {options.map((option) => {
                const content = (
                  <>
                    {option.checked ? <Icon name="check" /> : null}
                    {option.choice.label}
                    {option.soldOut ? <SoldOutTag /> : null}
                  </>
                )
                if (hydrated) {
                  return (
                    <button
                      key={option.choice.id}
                      type="button"
                      role="radio"
                      aria-checked={option.checked}
                      aria-disabled={option.soldOut || undefined}
                      tabIndex={option.checked ? 0 : -1}
                      onClick={() => choose(option)}
                      onKeyDown={(event) => onKeyDown(event, options)}
                      className={cn(optionClass(option), option.soldOut && 'cursor-not-allowed')}
                    >
                      {content}
                    </button>
                  )
                }
                if (option.soldOut || !option.variant) {
                  return (
                    <span key={option.choice.id} className={optionClass(option)}>
                      {content}
                    </span>
                  )
                }
                return (
                  <label
                    key={option.choice.id}
                    className={cn(
                      optionClass(option),
                      'cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foco',
                    )}
                  >
                    <input
                      type="radio"
                      name={VARIANT_PARAM}
                      value={variantValue(groups, option.variant)}
                      defaultChecked={option.checked}
                      className="sr-only"
                    />
                    {content}
                  </label>
                )
              })}
            </div>
          </div>
        )
      })}
      <noscript>
        <Button type="submit" variant="secondary" size="md">
          Escolher
        </Button>
      </noscript>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </form>
  )
}
