'use client'

import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { z } from 'zod'

import { Field } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'

const emailSchema = z.email()

/** O que houve + como resolver, sem culpar (docs/design.md, Texto para o cliente 4). */
const INVALID_EMAIL = 'Digite um e-mail válido, como nome@exemplo.com.'

const isEmail = (value: string) => emailSchema.safeParse(value.trim()).success

/**
 * Formulário da newsletter de exemplo: valida o e-mail e mostra o sucesso, sem
 * enviar nem guardar nada (nenhum pedido à rede). Erro abaixo do campo, ligado
 * por `aria-describedby`; o valor digitado e o placeholder ficam (o protótipo
 * apagava o campo e punha o erro no placeholder). Valida no envio; depois de um
 * erro, de novo ao sair do campo (docs/design.md, Formulários 2 e 3).
 */
export function NewsletterForm({
  buttonLabel,
  note,
  successMessage,
}: {
  buttonLabel: string
  note?: string | null
  successMessage: string
}) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [done, setDone] = useState(false)

  // o formulário sai da tela: o foco vai para a mensagem (não cai no body)
  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isEmail(email)) {
      setError(INVALID_EMAIL)
      inputRef.current?.focus()
      return
    }
    setError(undefined)
    setDone(true)
  }

  return (
    <div>
      {done ? null : (
        <>
          {/* ilha clara na faixa escura: rótulo, campo e erro com as cores da loja */}
          <form
            noValidate
            onSubmit={onSubmit}
            className="foco-claro flex flex-col gap-3 rounded-cartao bg-superficie-cartao p-4"
          >
            <Field
              ref={inputRef}
              id={`${id}-email`}
              label="Seu e-mail"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              placeholder="Seu melhor e-mail"
              required
              value={email}
              error={error}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => {
                if (error) setError(isEmail(email) ? undefined : INVALID_EMAIL)
              }}
            />
            <Button type="submit" variant="primary" size="md" className="self-start">
              {buttonLabel}
            </Button>
          </form>
          {note ? <p className="mt-2.5 pl-1.5 text-xs text-texto-inverso">{note}</p> : null}
        </>
      )}
      {/* região de aviso desde o 1º render (Formulários 6); a mensagem entra no sucesso */}
      <div
        ref={doneRef}
        role="status"
        tabIndex={-1}
        className={
          done
            ? 'foco-claro flex items-center gap-2 rounded-cartao bg-superficie-base px-5 py-4 text-sm font-medio text-texto-primario'
            : undefined
        }
      >
        {done ? (
          <>
            <Icon name="check" className="shrink-0 text-feedback-sucesso-texto" />
            {successMessage}
          </>
        ) : null}
      </div>
    </div>
  )
}
