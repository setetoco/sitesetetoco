import Link from 'next/link'
import { Component, useRef, type RefObject } from 'react'

import { Price } from '@/components/store/Price'
import { QuantitySelector } from '@/components/store/QuantitySelector'
import { StoreImage } from '@/components/store/StoreImage'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { UNREADABLE_NAME, type CartLineData } from '@/lib/cart/lines'
import { cn } from '@/utilities/cn'

import type { useCartActions } from './useCartActions'

/**
 * Linha acima do estoque: o cliente sabe quanto há do item (o estoque inteiro,
 * não o que sobra para esta linha), o que fazer e por que ela não está no total
 * (texto do dono, 07/12/2026). Sem lugar (`max` 0), o estoque está em outra
 * linha do mesmo item: diminuir nunca a põe no total, só remover (decisão do dono,
 * 07/12/2026).
 */
const overStockReason = ({ max, itemStock }: CartLineData) =>
  max === 0
    ? 'Este item já está em outra linha do carrinho. Remova esta linha.'
    : `Só ${itemStock} ${itemStock === 1 ? 'disponível' : 'disponíveis'}. Diminua a quantidade para somar ao total.`

type Props = {
  line: CartLineData
  /** Lugar da linha na lista: volta no `onRemoved` (o "Desfazer" devolve o item ali). */
  index: number
  /** De quem monta a lista: o `useCartActions` fica no nível da lista, nunca na linha. */
  actions: ReturnType<typeof useCartActions>
  /** A linha saiu do carrinho (o `remove` deu certo). Falha já tem o toast do hook. */
  onRemoved: (line: CartLineData, index: number) => void
  /** Mini-carrinho: foto de 52 px, sem a categoria, quantidade e preço numa fileira embaixo. */
  compact?: boolean
}

/** Anel do token `foco` em `focus:`: foco por script não acende `:focus-visible` em todo navegador. */
const SCRIPT_FOCUS_RING = 'focus:outline-2 focus:outline-offset-2 focus:outline-foco'

/**
 * Solta o `tabindex` do nome sem link quando o foco vai para outro lugar da
 * página. Trocar de janela ou aba também dispara `blur`, mas com o documento
 * inteiro sem foco: aí o foco volta ao nome ao voltar, e soltar o `tabindex`
 * mandaria o leitor de tela ao `<body>`. O ouvinte fica no elemento: sem
 * `tabindex` o nome não recebe foco (nem `blur`), e registrar o mesmo de novo
 * não duplica.
 */
function releaseTabIndex(this: HTMLElement) {
  if (document.hasFocus()) this.removeAttribute('tabindex')
}

/**
 * Leva o foco ao nome de uma linha (o elemento com `data-cart-line-name`): é o
 * que a lista faz quando a linha ao lado sai. O link já recebe foco. O nome sem
 * link (linha que o navegador não lê) é só texto: o `tabindex` entra aqui e sai
 * no `blur` (`releaseTabIndex`); fixo no HTML, o clique do mouse no nome
 * acenderia o anel (`focus:`, escolhido para o foco por script). É o padrão do
 * `focusResults` do catálogo.
 */
export function focusCartLineName(name: HTMLElement) {
  // `tabIndex` −1 = não recebe foco como está (o link dá 0).
  if (name.tabIndex < 0) {
    name.tabIndex = -1
    name.addEventListener('blur', releaseTabIndex)
  }
  name.focus()
}

type FocusFallbackProps = {
  /** A linha tem o `− n +` (está à venda). */
  forSale: boolean
  stepper: RefObject<HTMLDivElement | null>
  removeButton: RefObject<HTMLButtonElement | null>
}

/**
 * A linha saiu de venda com o foco no `− n +`: ele some da tela e o foco cairia
 * no `<body>` (quem usa teclado ou leitor de tela perde o lugar). O foco vai para
 * o "Remover" da linha, o que resta para fazer nela.
 *
 * É uma classe porque só `getSnapshotBeforeUpdate` roda antes de o React tirar o
 * `− n +` da tela, quando ainda dá para saber onde o foco estava (não há Hook
 * equivalente). Eventos de foco não servem: ao sumir o elemento em foco, só
 * alguns navegadores disparam `blur`.
 */
class StepperFocusFallback extends Component<FocusFallbackProps> {
  getSnapshotBeforeUpdate(previous: FocusFallbackProps) {
    const { forSale, stepper } = this.props
    const leftSale = previous.forSale && !forSale
    return leftSale && Boolean(stepper.current?.contains(document.activeElement))
  }

  componentDidUpdate(_props: FocusFallbackProps, _state: unknown, focusWasInStepper: boolean) {
    if (focusWasInStepper) this.props.removeButton.current?.focus()
  }

  render() {
    return null
  }
}

/**
 * Uma linha do carrinho (`.cart-item` de carrinho.html), a mesma na página
 * `/carrinho` e no mini-carrinho. Pelo `status` da linha (`src/lib/cart/lines.ts`):
 * à venda (`ok`) e acima do estoque (`overStock`: "−" funciona acima de 1 e o
 * motivo vai em texto, `overStockReason`) têm preço e `− n +`; fora de venda
 * (`unavailable`) diz "Indisponível" e só tem "Remover"; a que o navegador não
 * lê (`unreadable`) vira "Produto indisponível" com só "Remover".
 *
 * Enquanto uma ação do carrinho está em andamento (`actions.pending`), os botões
 * ficam `aria-disabled` (o foco fica neles) e não fazem nada. O nome (link ou
 * texto) leva `data-cart-line-name`: é para onde a lista leva o foco quando a
 * linha ao lado sai, sempre por `focusCartLineName`.
 *
 * Sem `'use client'` de propósito: a linha só entra por um componente de cliente
 * (quem monta a lista usa `useCartActions`) e recebe funções (`actions`,
 * `onRemoved`), que não atravessam a fronteira do servidor.
 */
export function CartLine({ line, index, actions, onRemoved, compact = false }: Props) {
  const name = line.title ?? UNREADABLE_NAME
  const forSale = line.status === 'ok' || line.status === 'overStock'
  const stepperRef = useRef<HTMLDivElement>(null)
  const removeRef = useRef<HTMLButtonElement>(null)

  const remove = async () => {
    if (await actions.remove(line.id)) onRemoved(line, index)
  }

  // Nome inteiro também no mini-carrinho: o protótipo corta com reticências, mas nome de
  // produto nunca é cortado (WCAG 1.4.12, docs/04-frontend/componentes.md Componentes 10).
  const nameClass = cn(
    'font-medio leading-compacta text-texto-primario',
    compact ? 'text-sm' : 'text-base',
  )

  return (
    <li
      className={cn(
        'grid border-borda-padrao',
        // Mini-carrinho: `.minicart .item` de home.html (52 px, linha em cima).
        // Página: `.cart-item` de carrinho.html (68 px no celular, 84 px a partir de md; vãos de 16 px).
        compact
          ? 'grid-cols-[3.25rem_1fr] gap-3 border-t py-3'
          : 'grid-cols-[4.25rem_1fr] gap-4 border-b p-3.5 last:border-b-0 md:grid-cols-[5.25rem_1fr_auto] md:p-4.5',
      )}
    >
      {/* Decorativa para o leitor: o nome do produto já está no link ao lado. */}
      <div aria-hidden className="overflow-hidden rounded-controle">
        <StoreImage
          usage="cartThumb"
          image={line.photo ?? undefined}
          fallbackLabel={name}
          fallbackIcon={line.categoryIcon ?? undefined}
        />
      </div>

      <div className="min-w-0">
        {!compact && line.category ? (
          <p className="text-xs font-semiforte tracking-marcador text-destaque-texto uppercase">
            {line.category}
          </p>
        ) : null}
        {line.href ? (
          <Link
            href={line.href}
            data-cart-line-name
            // Alvo de 44 px pelo `::after` (14 px acima e abaixo do texto); o "Remover" fica a 14 px, fora dele.
            className={cn(
              nameClass,
              SCRIPT_FOCUS_RING,
              'relative my-0.5 inline-block after:absolute after:inset-x-0 after:-inset-y-3.5 hover:underline',
            )}
          >
            {name}
          </Link>
        ) : (
          <p data-cart-line-name className={cn(nameClass, SCRIPT_FOCUS_RING, 'my-0.5')}>
            {name}
          </p>
        )}
        {line.variantLabel ? (
          <p className="text-sm text-texto-secundario">{line.variantLabel}</p>
        ) : null}
        {line.status === 'unavailable' ? (
          // Componentes 5: indisponível com borda tracejada e o motivo em texto, nunca só cor.
          <p className="mt-1.5 w-fit rounded-miudo border border-dashed border-borda-enfase bg-superficie-elevada px-2 py-0.5 text-xs font-semiforte text-texto-desabilitado">
            Indisponível
          </p>
        ) : null}
        <Button
          ref={removeRef}
          variant="link"
          size="md"
          aria-label={`Remover ${name}`}
          aria-disabled={actions.pending || undefined}
          onClick={remove}
          // Só fica `aria-disabled` com o carrinho ocupado: a cor e o cursor de espera vêm
          // daqui (carregando ≠ indisponível, Componentes 4). `flex`: numa linha própria,
          // mesmo logo depois do nome (sem a linha da variação).
          className="mt-3 flex w-fit gap-1.25 text-sm font-regular text-texto-secundario no-underline hover:text-texto-primario hover:underline aria-disabled:cursor-progress"
        >
          <Icon name="trash" />
          Remover
        </Button>
      </div>

      {forSale ? (
        <div
          ref={stepperRef}
          className={cn(
            'col-span-2 flex items-start justify-between gap-3',
            // Página (`.side` de carrinho.html): no celular, fileira com o preço à esquerda e a
            // quantidade à direita; a partir de md, coluna à direita, preço em cima e
            // quantidade embaixo. Mini-carrinho: fileira invertida (quantidade à esquerda,
            // preço à direita).
            compact
              ? 'flex-row-reverse'
              : 'md:col-span-1 md:flex-col md:items-end md:justify-between md:gap-2.5',
          )}
        >
          {/* Na fileira, o preço fica no meio da altura do `− n +` (44 px), e não do texto do estoque embaixo dele. */}
          <div
            className={cn(
              'flex min-h-11 flex-col justify-center',
              compact ? 'text-right' : 'md:min-h-0 md:justify-start md:text-right',
            )}
          >
            {line.lineCents !== null ? (
              <Price
                as="p"
                cents={line.lineCents}
                className="text-base font-semiforte whitespace-nowrap"
              />
            ) : null}
            {line.quantity > 1 && line.unitCents !== null ? (
              <p className="text-xs whitespace-nowrap text-texto-secundario">
                {line.quantity} × <Price cents={line.unitCents} />
              </p>
            ) : null}
          </div>
          <QuantitySelector
            stepperOnly
            showLabel={false}
            // Página: o `− n +` encosta à direita mesmo com o texto do estoque, mais largo, embaixo.
            className={compact ? undefined : 'self-end'}
            label={`Quantidade de ${name}`}
            value={line.quantity}
            max={line.max}
            busy={actions.pending}
            status={line.status === 'overStock' ? overStockReason(line) : undefined}
            onChange={(next) => {
              void (next > line.quantity ? actions.increment(line.id) : actions.decrement(line.id))
            }}
          />
        </div>
      ) : null}
      <StepperFocusFallback forSale={forSale} stepper={stepperRef} removeButton={removeRef} />
    </li>
  )
}
