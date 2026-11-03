import React from 'react'

export function Section({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-6 border-t border-borda-padrao pt-10"
    >
      <h2
        id={id}
        className="font-display text-2xl font-semiforte leading-titulo text-texto-primario"
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

export function Subsection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-semiforte text-texto-primario">{title}</h3>
      {children}
    </div>
  )
}
