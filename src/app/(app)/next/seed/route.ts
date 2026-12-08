import { createLocalReq, getPayload } from 'payload'
import { seed } from '@/endpoints/seed'
import config from '@payload-config'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'

import { checkRole } from '@/access/utilities'
import { revalidateStoreTag } from '@/lib/cacheTags'
import { safeErrorFields } from '@/lib/safeErrorFields'

export const maxDuration = 300 // This function can run for a maximum of 300 seconds

export async function POST(): Promise<Response> {
  // O seed apaga tudo e recria o conteúdo de exemplo: nunca em produção.
  if (process.env.NODE_ENV === 'production') {
    return new Response('Indisponível em produção.', { status: 403 })
  }
  const payload = await getPayload({ config })
  const requestHeaders = await headers()

  // Authenticate by passing request headers
  const { user } = await payload.auth({ headers: requestHeaders })

  if (!user || !checkRole(['admin'], user)) {
    return new Response('Action forbidden.', { status: 403 })
  }

  try {
    // Create a Payload request object to pass to the Local API for transactions
    // At this point you should pass in a user, locale, and any other context you need for the Local API
    const payloadReq = await createLocalReq({ user }, payload)

    await seed({ payload, req: payloadReq })

    // O seed grava com `disableRevalidate` (fora do Next, revalidar lança erro):
    // aqui, numa rota do Next, limpa o que ele mexeu (tags de `getCachedGlobal`,
    // `getCategories` e `getShowcase`) e a home; senão o site segue com o cache antigo.
    revalidateStoreTag('global_header')
    revalidateStoreTag('global_footer')
    revalidateStoreTag('categories')
    revalidateStoreTag('home-showcase')
    revalidatePath('/')

    return Response.json({ success: true })
  } catch (e) {
    payload.logger.error({
      msg: 'Seed: falha ao recriar o conteúdo de exemplo',
      ...safeErrorFields(e),
    })
    return new Response('Error seeding data.', { status: 500 })
  }
}
