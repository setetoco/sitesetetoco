import React from 'react'

/** Heptagrama {7/3} "Sete Linhas", raio 13 no viewBox 32 (scripts/brand/generate.ts). */
export const LOGO_PATH =
  'M16 3 21.64 27.71 5.84 7.89 28.67 18.89 3.33 18.89 26.16 7.89 10.36 27.71Z'

type Props = {
  className?: string
  /** Sem título, o símbolo é decorativo e fica oculto do leitor de tela. */
  title?: string
}

export function LogoMark({ className, title }: Props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      className={className}
      {...(title
        ? { role: 'img', 'aria-label': title }
        : { 'aria-hidden': true, focusable: false })}
    >
      {title ? <title>{title}</title> : null}
      <path d={LOGO_PATH} />
    </svg>
  )
}
