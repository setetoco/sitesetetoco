import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

import { TOKEN_SCALES } from './tokenScales'

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      font: [...TOKEN_SCALES.font],
      'font-weight': [...TOKEN_SCALES['font-weight']],
      text: [...TOKEN_SCALES.text],
      leading: [...TOKEN_SCALES.leading],
      radius: [...TOKEN_SCALES.radius],
      shadow: [...TOKEN_SCALES.shadow],
      spacing: [...TOKEN_SCALES.spacing],
      tracking: [...TOKEN_SCALES.tracking],
      ease: [...TOKEN_SCALES.ease],
      container: [...TOKEN_SCALES.container],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
