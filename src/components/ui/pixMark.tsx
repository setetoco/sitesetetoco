/*
 * Símbolo do Pix (docs/04-frontend/design-system.md, Ícones 7). Marca do Banco Central: não alterar
 * desenho nem cor (manual do BCB).
 * Fonte: https://cdn.jsdelivr.net/npm/simple-icons@16.38.1/icons/pix.svg
 * (Simple Icons 16.38.1, licença CC0; traçado da página do Pix do BCB), copiado
 * em 01/12/2026: só o `d` e o `viewBox`.
 */
const PIX_D =
  'M5.283 18.36a3.505 3.505 0 0 0 2.493-1.032l3.6-3.6a.684.684 0 0 1 .946 0l3.613 3.613a3.504 3.504 0 0 0 2.493 1.032h.71l-4.56 4.56a3.647 3.647 0 0 1-5.156 0L4.85 18.36ZM18.428 5.627a3.505 3.505 0 0 0-2.493 1.032l-3.613 3.614a.67.67 0 0 1-.946 0l-3.6-3.6A3.505 3.505 0 0 0 5.283 5.64h-.434l4.573-4.572a3.646 3.646 0 0 1 5.156 0l4.559 4.559ZM1.068 9.422 3.79 6.699h1.492a2.483 2.483 0 0 1 1.744.722l3.6 3.6a1.73 1.73 0 0 0 2.443 0l3.614-3.613a2.482 2.482 0 0 1 1.744-.723h1.767l2.737 2.737a3.646 3.646 0 0 1 0 5.156l-2.736 2.736h-1.768a2.482 2.482 0 0 1-1.744-.722l-3.613-3.613a1.77 1.77 0 0 0-2.444 0l-3.6 3.6a2.483 2.483 0 0 1-1.744.722H3.791l-2.723-2.723a3.646 3.646 0 0 1 0-5.156'

/**
 * 24 px fixos (o mínimo do manual) na cor oficial, sem `className`: quem usa não muda o
 * tamanho nem a cor (a posição fica com o elemento pai). Sem `label`, decorativo e oculto
 * do leitor; com `label`, imagem com esse nome (o contrato do `Icon`).
 */
export function PixMark({ label }: { label?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="size-6 shrink-0 text-marca-pix"
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true, focusable: false })}
    >
      <path d={PIX_D} />
    </svg>
  )
}
