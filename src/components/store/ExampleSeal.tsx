/** Selo "EXEMPLO" no canto do bloco (pai precisa ser `relative`). Só no desenvolvimento. */
export function ExampleSeal({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <span
      data-slot="example-seal"
      className="absolute right-2 top-2 rounded-pill bg-superficie-inversa px-2.5 py-0.5 text-xs font-semiforte text-texto-inverso"
    >
      EXEMPLO
    </span>
  )
}
