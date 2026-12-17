'use client'

import { Toaster as Sonner, toast as sonnerToast } from 'sonner'

import { FIXED_BAR_SPACE } from '@/components/ui/fixedBar'
import { cn } from '@/utilities/cn'

/**
 * Único toast da loja: cores dos tokens, textos em PT-BR. Fica acima da barra
 * presa embaixo, quando há uma (`ui/fixedBar.ts`); sem ela, a 32 px da borda
 * (16 px até 600 px de largura). Os 32 px eram o padrão do sonner 1.7; o 2 passou
 * a 24 px, e a loja manteve a distância de antes.
 */
export function Toaster() {
  return (
    <Sonner
      position="bottom-left"
      theme="light"
      containerAriaLabel="Notificações"
      offset={{ bottom: `calc(32px + ${FIXED_BAR_SPACE})`, left: '32px' }}
      mobileOffset={{ bottom: `calc(16px + ${FIXED_BAR_SPACE})` }}
      toastOptions={{ unstyled: true, classNames: { toast: 'w-full' } }}
    />
  )
}

type Tone = 'success' | 'error'

const TONE_CLASS: Record<Tone, string> = {
  success: 'border-feedback-sucesso-texto bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
  error: 'border-feedback-erro-texto bg-feedback-erro-fundo text-feedback-erro-texto',
}

/** Um botão no aviso (ex.: "Desfazer"): fecha o aviso e faz a ação, uma vez só. */
type ToastAction = { label: string; onClick: () => void }

const TOAST_BUTTON_CLASS =
  'ml-auto min-h-11 shrink-0 cursor-pointer px-2 font-semiforte underline underline-offset-4'

function ToastMessage({
  id,
  message,
  tone,
  action,
  onFocusWithin,
}: {
  id: number | string
  message: string
  tone: Tone
  action?: ToastAction
  /** O foco entrou (`true`) ou saiu (`false`) do aviso. */
  onFocusWithin?: (focused: boolean) => void
}) {
  return (
    <div
      className={cn(
        'flex w-full items-center gap-3 rounded-controle border px-4 py-2 text-sm shadow-sobreposto',
        TONE_CLASS[tone],
      )}
      onFocus={onFocusWithin && (() => onFocusWithin(true))}
      onBlur={
        onFocusWithin &&
        ((event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onFocusWithin(false)
        })
      }
    >
      <p className="py-2 font-medio" role={tone === 'error' ? 'alert' : undefined}>
        {message}
      </p>
      {action ? (
        <button type="button" className={TOAST_BUTTON_CLASS} onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
      {tone === 'error' && (
        <button
          type="button"
          className={TOAST_BUTTON_CLASS}
          onClick={() => {
            // Sai do aviso no clique, como o "Desfazer" (`leaveToast`).
            leaveToast()
            sonnerToast.dismiss(id)
          }}
        >
          Fechar
        </button>
      )}
    </div>
  )
}

/**
 * Aviso de sucesso que some sozinho (`duration`, ms; sem ela, o padrão do
 * sonner). O tempo para enquanto o mouse (o sonner já faz) ou o foco (o sonner
 * 2 não faz; WCAG 2.2.1) está no aviso: com o foco dentro, o aviso é refeito
 * sem prazo; quando o foco sai, volta ao prazo.
 *
 * Fechado (ação feita, prazo vencido ou arrastado para fora), o aviso fica
 * travado (`closed`): ainda passa ~200 ms na tela (animação de saída do sonner),
 * mas o botão não age de novo e o aviso não é refeito (o sonner traria de volta
 * um aviso já retirado se o mesmo id fosse criado outra vez).
 *
 * `onExpire`: o aviso fechou sem a ação (prazo vencido ou arrastado para fora);
 * a ação não pode mais acontecer. Uma vez só, nunca depois da ação.
 */
function success(
  message: string,
  {
    action,
    duration,
    onExpire,
  }: { action?: ToastAction; duration?: number; onExpire?: () => void } = {},
) {
  let closed = false
  const close = () => {
    closed = true
  }
  const expire = () => {
    if (closed) return
    close()
    onExpire?.()
  }
  const show = (id?: number | string, focused = false): number | string =>
    sonnerToast.custom(
      (toastId) => (
        <ToastMessage
          id={toastId}
          message={message}
          tone="success"
          action={
            action && {
              label: action.label,
              onClick: () => {
                if (closed) return
                close()
                sonnerToast.dismiss(toastId)
                action.onClick()
              },
            }
          }
          onFocusWithin={(nowFocused) => {
            if (!closed) show(toastId, nowFocused)
          }}
        />
      ),
      {
        // `id` só ao refazer: `id: undefined` apagaria o id que o sonner gera.
        ...(id === undefined ? {} : { id }),
        duration: focused ? Infinity : duration,
        onAutoClose: expire,
        onDismiss: expire,
      },
    )
  return show()
}

/**
 * Tira o foco de dentro de um aviso e devolve onde ele ficou (`null` se o foco
 * não estava num aviso: nada muda). Todo botão do aviso chama logo no clique:
 * o "Fechar" do erro e o "Desfazer", que, com o resultado pronto, leva o foco a ele.
 *
 * O sonner (1.7 e 2) guarda quem tinha o foco antes do aviso e devolve o foco a ele
 * quando o foco sai do aviso (no `blur`) ou quando a lista de avisos desmonta.
 * Com o foco deixado no botão, as duas devoluções passam por cima de quem leva
 * o foco ao resultado: o `focus()` no resultado provoca esse `blur` e o
 * navegador abandona o `focus()` pedido; e, se o aviso sai da tela antes, o
 * foco volta a quem o tinha (na hora, ou mais tarde, quando o último aviso
 * sair). Saindo no clique, o sonner devolve o foco na hora e esquece.
 */
export function leaveToast(): Element | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement && active.closest('[data-sonner-toast]'))) return null
  active.blur()
  return document.activeElement
}

/**
 * Use este `toast` (não o do pacote `sonner`). Sucesso some sozinho e pode ter
 * um botão de ação (ex.: "Desfazer"). Erro é anunciado como alerta, não some
 * sozinho e fecha pelo botão "Fechar".
 */
export const toast = {
  success,
  error: (message: string) =>
    sonnerToast.custom((id) => <ToastMessage id={id} message={message} tone="error" />, {
      duration: Infinity,
    }),
  dismiss: sonnerToast.dismiss,
}
