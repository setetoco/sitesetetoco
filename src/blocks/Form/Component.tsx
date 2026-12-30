'use client'
import type { Form as FormType } from '@payloadcms/plugin-form-builder/types'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { useRouter } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'

import { RichText } from '@/components/RichText'
import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import { useHumanToken } from '@/components/Turnstile/useHumanToken'
import { Button } from '@/components/ui/button'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { ROBOT } from '@/lib/turnstileMessages'

import { buildInitialFormState } from './buildInitialFormState'
import { fields } from './fields'
import { SEND_FAILED } from './messages'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/** O que o formulário guarda: o nome do campo e o valor digitado ou marcado. */
type Data = Record<string, unknown>

export type FormBlockType = {
  blockName?: string
  blockType?: 'formBlock'
  enableIntro: boolean
  form: FormType
  introContent?: SerializedEditorState
}

/**
 * Formulário do painel (o de contato). Valida no navegador com as frases da
 * loja (`messages.ts`); o envio vai para o `form-submissions` do Payload, que
 * limita por IP e confere o anti-robô (o token do Turnstile pedido a cada envio,
 * `useHumanToken`). Falha (resposta de erro ou sem rede): um aviso só, em
 * `role="alert"`, sem código nem texto do servidor (o limite e o anti-robô têm a
 * frase deles). Enviando: o botão fica em `pending` (um envio por vez).
 */
export function FormBlock({ enableIntro, form, introContent }: FormBlockType) {
  const { id: formID, confirmationMessage, confirmationType, redirect, submitButtonLabel } = form
  const formMethods = useForm<Data>({ defaultValues: buildInitialFormState(form.fields) })
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = formMethods
  const [hasSubmitted, setHasSubmitted] = useState(false)
  /** O aviso da falha do envio: o limite por IP (429) tem a frase dele. */
  const [failed, setFailed] = useState<string | null>(null)
  const router = useRouter()
  const confirmation = useRef<HTMLDivElement>(null)
  const { humanToken, container, interactive } = useHumanToken(TURNSTILE_ACTIONS.contact)

  // O formulário sai da tela: sem isto o foco cairia no `body` e o leitor de tela não lê nada.
  useEffect(() => {
    if (hasSubmitted) confirmation.current?.focus()
  }, [hasSubmitted])

  const onSubmit = async (data: Data) => {
    setFailed(null)
    // O anti-robô antes de mandar (decisão 7 da parte 6): sem token, o motivo e nada enviado.
    const human = await humanToken()
    if (human.token === null) {
      if (human.message) setFailed(human.message)
      return
    }
    try {
      const response = await fetch('/api/form-submissions', {
        body: JSON.stringify({
          form: formID,
          submissionData: Object.entries(data).map(([field, value]) => ({ field, value })),
          turnstileToken: human.token,
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
      if (!response.ok) {
        setFailed(
          response.status === 429
            ? TOO_MANY_REQUESTS
            : response.status === 403
              ? ROBOT
              : SEND_FAILED,
        )
        return
      }
      setHasSubmitted(true)
      if (confirmationType === 'redirect' && redirect?.url) router.push(redirect.url)
    } catch {
      setFailed(SEND_FAILED)
    }
  }

  return (
    <div className="container lg:max-w-3xl">
      {enableIntro && introContent && !hasSubmitted && (
        <RichText className="mb-8 lg:mb-12" data={introContent} enableGutter={false} />
      )}
      <div className="rounded-cartao border border-borda-padrao p-4 lg:p-6">
        <FormProvider {...formMethods}>
          {hasSubmitted && confirmationType === 'message' && (
            <div ref={confirmation} tabIndex={-1}>
              <RichText data={confirmationMessage} />
            </div>
          )}
          {/* presente desde o 1º desenho: o leitor de tela anuncia quando o aviso entra */}
          <p role="alert" className="text-sm text-feedback-erro-texto empty:hidden">
            {failed ?? ''}
          </p>
          {!hasSubmitted && (
            <form id={String(formID)} noValidate onSubmit={handleSubmit(onSubmit)}>
              <div className="mb-4 last:mb-0">
                {form.fields?.map((field, index) => {
                  const Field = fields[field.blockType as keyof typeof fields] as
                    React.ComponentType<Record<string, unknown>> | undefined
                  if (!Field) return null
                  return (
                    <div className="mb-6 last:mb-0" key={'name' in field ? field.name : index}>
                      <Field
                        form={form}
                        {...field}
                        {...formMethods}
                        control={control}
                        errors={errors}
                        register={register}
                      />
                    </div>
                  )
                })}
              </div>
              {/* O desafio do anti-robô, só se a Cloudflare pedir interação. */}
              <TurnstileSlot container={container} interactive={interactive} />
              <Button type="submit" variant="default" pending={isSubmitting}>
                {submitButtonLabel}
              </Button>
            </form>
          )}
        </FormProvider>
      </div>
    </div>
  )
}
