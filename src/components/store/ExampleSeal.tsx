import { cn } from '@/utilities/cn'

/**
 * Selo "EXEMPLO" no canto do bloco. Só no desenvolvimento.
 * O pai precisa ser `relative`. Camada `z-sobre-link` (a mesma do selo do
 * cartão): fica por cima dos links esticados dos cartões; dentro do mesmo
 * bloco, renderizar o selo como último filho para ganhar o empate de camada.
 * `className` reposiciona ou compacta o selo (ex.: acima de um grupo de botões
 * de ícone, para não cobrir o alvo de 44 px).
 */
export function ExampleSeal({ show, className }: { show: boolean; className?: string }) {
  if (!show) return null
  return (
    <span
      data-slot="example-seal"
      className={cn(
        'absolute top-2 right-2 z-sobre-link rounded-pill bg-superficie-inversa px-2.5 py-0.5 text-xs font-semiforte text-texto-inverso',
        className,
      )}
    >
      EXEMPLO
    </span>
  )
}
