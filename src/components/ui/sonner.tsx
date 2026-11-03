'use client'

import { Toaster as Sonner, toast as sonnerToast } from 'sonner'

import { cn } from '@/utilities/cn'

/** Único toast da loja: cores dos tokens, textos em PT-BR. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-left"
      theme="light"
      containerAriaLabel="Notificações"
      toastOptions={{ unstyled: true, classNames: { toast: 'w-full' } }}
    />
  )
}

type Tone = 'success' | 'error'

const TONE_CLASS: Record<Tone, string> = {
  success: 'border-feedback-sucesso-texto bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
  error: 'border-feedback-erro-texto bg-feedback-erro-fundo text-feedback-erro-texto',
}

function ToastMessage({ id, message, tone }: { id: number | string; message: string; tone: Tone }) {
  return (
    <div
      className={cn(
        'flex w-full items-center gap-3 rounded-controle border px-4 py-2 text-sm shadow-sobreposto',
        TONE_CLASS[tone],
      )}
    >
      <p className="py-2 font-medio" role={tone === 'error' ? 'alert' : undefined}>
        {message}
      </p>
      {tone === 'error' && (
        <button
          type="button"
          className="ml-auto min-h-11 shrink-0 cursor-pointer px-2 font-semiforte underline underline-offset-4"
          onClick={() => sonnerToast.dismiss(id)}
        >
          Fechar
        </button>
      )}
    </div>
  )
}

/**
 * Use este `toast` (não o do pacote `sonner`). Erro é anunciado como alerta,
 * não some sozinho e fecha pelo botão "Fechar".
 */
export const toast = {
  success: (message: string) =>
    sonnerToast.custom((id) => <ToastMessage id={id} message={message} tone="success" />),
  error: (message: string) =>
    sonnerToast.custom((id) => <ToastMessage id={id} message={message} tone="error" />, {
      duration: Infinity,
    }),
  dismiss: sonnerToast.dismiss,
}
