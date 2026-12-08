'use client'

import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const emailSchema = z.email()

/** O que houve + como resolver, sem culpar (docs/04-frontend/texto.md, Texto para o cliente 4). */
const INVALID_EMAIL = 'Digite um e-mail válido, como nome@exemplo.com.'

const isEmail = (value: string) => emailSchema.safeParse(value.trim()).success

/**
 * Formulário da newsletter de exemplo (`.news-form` de home.html): a pílula
 * clara com o campo e o botão lado a lado (também no celular, como o
 * protótipo; só na tela de 320 px eles empilham, para o campo caber), sobre
 * a faixa escura. Valida o e-mail e mostra o sucesso, sem enviar nem guardar
 * nada (nenhum pedido à rede).
 *
 * Difere do protótipo só pelo WCAG (docs/04-frontend/formularios.md, Formulários): rótulo
 * visível acima da pílula (lá era só `aria-label`); o erro abaixo do campo,
 * com ícone, ligado por `aria-describedby` e no par tintado de erro (o
 * vermelho de texto não lê sobre a faixa escura), com o valor digitado e o
 * placeholder mantidos (lá o campo era apagado e o erro ia no placeholder);
 * botão marrom (dourado é 1 por tela: o do hero). Usa `ui/label` + `ui/input`
 * direto, não o `Field`: o rótulo e o erro dele são os pares de superfície
 * clara. Valida no envio; depois de um erro, de novo ao sair do campo. O anel
 * de foco do campo e do botão cai sobre a pílula branca: `foco-claro`.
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
  const inputId = `${id}-email`
  const errorId = `${id}-email-error`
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
    <div className="relative">
      {done ? null : (
        <>
          <form noValidate onSubmit={onSubmit} className="@container flex flex-col gap-1.5">
            <Label htmlFor={inputId} className="font-semiforte text-texto-inverso">
              Seu e-mail
            </Label>
            {/* .news-form form: pílula branca, vão de 8 px, 6 px de respiro; erro = contorno vermelho.
                Formulário com menos de 18rem (tela de 320 px): lado a lado, o campo ficaria com
                ~40 px; empilha (campo em cima, botão embaixo, caixa de cartão) até caber. */}
            <div className="foco-claro flex flex-col gap-2 rounded-cartao bg-superficie-cartao p-1.5 has-[[aria-invalid=true]]:ring-2 has-[[aria-invalid=true]]:ring-feedback-erro-texto @2xs:flex-row @2xs:rounded-pill">
              <Input
                ref={inputRef}
                id={inputId}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                placeholder="Seu melhor e-mail"
                required
                value={email}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => setEmail(event.target.value)}
                onBlur={() => {
                  if (error) setError(isEmail(email) ? undefined : INVALID_EMAIL)
                }}
                className="min-w-0 flex-1 rounded-pill border-0 bg-transparent px-3.5 text-texto-primario shadow-none placeholder:text-texto-secundario aria-invalid:border-0"
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="shrink-0 rounded-pill px-6 text-sm"
              >
                {buttonLabel}
              </Button>
            </div>
            {error ? (
              <p
                id={errorId}
                className="flex items-start gap-1.5 self-start rounded-controle bg-feedback-erro-fundo px-3 py-1.5 text-sm text-feedback-erro-texto"
              >
                <Icon name="alert" className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </p>
            ) : null}
          </form>
          {note ? <p className="mt-2.5 pl-1.5 text-xs text-texto-inverso">{note}</p> : null}
        </>
      )}
      {/* região de aviso desde o 1º render (Formulários 6); a mensagem entra no sucesso (.ok) */}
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
