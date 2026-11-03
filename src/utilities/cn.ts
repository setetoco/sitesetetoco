import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

import { TOKEN_SCALES } from './tokenScales'

const { 'grid-template-columns': gridColumns, 'z-index': layers, ...themeScales } = TOKEN_SCALES

const twMerge = extendTailwindMerge({
  extend: {
    theme: Object.fromEntries(
      Object.entries(themeScales).map(([scale, names]) => [scale, [...names]]),
    ),
    // `grid-cols-*` e `z-*` não são escala de tema no tailwind-merge: entram como grupo de classe.
    classGroups: { 'grid-cols': [{ 'grid-cols': [...gridColumns] }], z: [{ z: [...layers] }] },
  },
  override: {
    // Tailwind 4: `text-base` só define a altura de linha se não houver `leading-*`,
    // então os dois convivem. O padrão do tailwind-merge apagaria o `leading-*`.
    conflictingClassGroups: { 'font-size': [] },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
