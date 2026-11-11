import { draftMode } from 'next/headers'

/** Desliga o modo rascunho (a pré-visualização do painel): o único caminho para isso. */
export async function GET(): Promise<Response> {
  const draft = await draftMode()
  draft.disable()
  return new Response('Pré-visualização desligada.')
}
