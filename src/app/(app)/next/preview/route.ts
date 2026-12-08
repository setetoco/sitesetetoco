import type { PayloadRequest } from 'payload'
import { getPayload } from 'payload'
import { getSafeRedirect } from 'payload/shared'

import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import { NextRequest } from 'next/server'

import { checkRole } from '@/access/utilities'
import configPromise from '@payload-config'
import { safeErrorFields } from '@/lib/safeErrorFields'

export type PreviewSearchParams = {
  path: string
  previewSecret: string
}

const FORBIDDEN = 'Você não tem permissão para pré-visualizar esta página.'

/**
 * Liga o modo rascunho e leva ao caminho pedido: só com o segredo do painel e
 * para administrador logado (cliente mora na mesma coleção `users`: não entra).
 */
export async function GET(req: NextRequest): Promise<Response> {
  const payload = await getPayload({ config: configPromise })

  const { searchParams } = new URL(req.url)

  const path = searchParams.get('path')
  const previewSecret = searchParams.get('previewSecret')

  // Segredo vazio no servidor nunca vale: `?previewSecret=` vazio passaria na comparação.
  const expectedSecret = process.env.PREVIEW_SECRET
  if (!expectedSecret || previewSecret !== expectedSecret) {
    return new Response(FORBIDDEN, { status: 403 })
  }

  if (!path) {
    return new Response('Falta o caminho da página na URL.', { status: 404 })
  }

  const safePath = getSafeRedirect({ fallbackTo: '', redirectTo: path })

  if (!safePath) {
    return new Response('A pré-visualização só aceita caminhos deste site.', { status: 500 })
  }

  const draft = await draftMode()

  let auth

  try {
    auth = await payload.auth({
      req: req as unknown as PayloadRequest,
      headers: req.headers,
    })
  } catch (error) {
    payload.logger.error({
      msg: 'Pré-visualização: falha ao conferir o login',
      ...safeErrorFields(error),
    })
    draft.disable()
    return new Response(FORBIDDEN, { status: 403 })
  }

  // `payload.auth` devolve sempre `{ permissions, user }`: o que vale é o `user` dentro.
  const { user } = auth
  if (!user || !checkRole(['admin'], user)) {
    draft.disable()
    return new Response(FORBIDDEN, { status: 403 })
  }

  draft.enable()

  redirect(safePath)
}
