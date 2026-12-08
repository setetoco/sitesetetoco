import { createHash, timingSafeEqual } from 'node:crypto'

import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { getPayload } from 'payload'
import { getSafeRedirect } from 'payload/shared'

import { checkRole } from '@/access/utilities'
import { safeErrorFields } from '@/lib/safeErrorFields'

export type PreviewSearchParams = {
  path: string
  previewSecret: string
}

const FORBIDDEN = 'Você não tem permissão para pré-visualizar esta página.'

const digest = (text: string) => createHash('sha256').update(text).digest()

/**
 * O segredo da URL bate com o do servidor, comparado em tempo constante (pelos resumos, que
 * têm sempre o mesmo tamanho): o tempo da resposta não diz quantos caracteres acertaram.
 * Segredo vazio no servidor nunca vale: `?previewSecret=` vazio passaria na comparação.
 */
function isPreviewSecret(given: string | null): boolean {
  const expected = process.env.PREVIEW_SECRET
  if (!expected || given === null) return false
  return timingSafeEqual(digest(given), digest(expected))
}

/**
 * Liga o modo rascunho e leva ao caminho pedido: só com o segredo do painel e
 * para administrador logado (cliente mora na mesma coleção `users`: não entra).
 * Pedido sem caminho ou com caminho fora do site: 400.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const { searchParams } = req.nextUrl
  const path = searchParams.get('path')

  if (!isPreviewSecret(searchParams.get('previewSecret'))) {
    return new Response(FORBIDDEN, { status: 403 })
  }

  if (!path) {
    return new Response('Falta o caminho da página na URL.', { status: 400 })
  }

  const safePath = getSafeRedirect({ fallbackTo: '', redirectTo: path })
  if (!safePath) {
    return new Response('A pré-visualização só aceita caminhos deste site.', { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })
  const draft = await draftMode()

  let isAdmin: boolean
  try {
    // `payload.auth` devolve sempre `{ permissions, user }`: o que vale é o `user` dentro.
    const { user } = await payload.auth({ headers: req.headers })
    isAdmin = checkRole(['admin'], user)
  } catch (error) {
    payload.logger.error({
      msg: 'Pré-visualização: falha ao conferir o login',
      ...safeErrorFields(error),
    })
    draft.disable()
    return new Response(FORBIDDEN, { status: 403 })
  }

  if (!isAdmin) {
    draft.disable()
    return new Response(FORBIDDEN, { status: 403 })
  }

  draft.enable()
  redirect(safePath)
}
