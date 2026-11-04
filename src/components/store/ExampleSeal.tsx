/**
 * Selo "EXEMPLO" no canto do bloco. Só no desenvolvimento.
 * O pai precisa ser `relative`. Camada `z-sobre-link` (a mesma do selo do
 * cartão): fica por cima dos links esticados dos cartões; dentro do mesmo
 * bloco, renderizar o selo como último filho para ganhar o empate de camada.
 */
export function ExampleSeal({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <span
      data-slot="example-seal"
      className="absolute right-2 top-2 z-sobre-link rounded-pill bg-superficie-inversa px-2.5 py-0.5 text-xs font-semiforte text-texto-inverso"
    >
      EXEMPLO
    </span>
  )
}
