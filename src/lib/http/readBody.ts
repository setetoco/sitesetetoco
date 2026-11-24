/**
 * Teto do corpo dos pedidos em JSON da loja (frete, Pix aberto, iniciar pagamento):
 * o maior pedido válido de cada um cabe com folga.
 */
export const MAX_JSON_BODY_BYTES = 16_384

/**
 * O corpo do pedido em texto, ou `null` acima de `maxBytes`. Recusa pelo
 * `Content-Length` e, como ele pode faltar ou mentir, conta os bytes lidos e
 * para no teto.
 */
export async function readBody(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > maxBytes) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    bytes += chunk.value.byteLength
    if (bytes > maxBytes) {
      // Sem esperar: na cópia de um pedido (`clone`), o cancelamento só termina quando a
      // outra ponta também é cancelada, e a resposta não depende dele.
      void reader.cancel().catch(() => undefined)
      return null
    }
    text += decoder.decode(chunk.value, { stream: true })
  }
  return text + decoder.decode()
}
