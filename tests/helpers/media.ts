import type { Payload } from 'payload'

/**
 * Linha de mídia direto no banco, sem arquivo e sem Cloudinary: para testes do
 * `test:int` (sem rede) que precisam de um produto com foto. O `payload.db`
 * pula os hooks de upload; a limpeza (`deleteDocsCreatedSince`) apaga pelo
 * `payload.delete`, que tolera arquivo inexistente no Cloudinary.
 */
export async function fakeMedia(
  payload: Payload,
  alt = 'Foto de teste',
  filename = `teste-${Date.now()}-${Math.random().toString(36).slice(2)}.webp`,
): Promise<number> {
  const now = new Date().toISOString()
  const doc = await payload.db.create({
    collection: 'media',
    data: {
      alt,
      filename,
      mimeType: 'image/webp',
      filesize: 1,
      width: 1,
      height: 1,
      createdAt: now,
      updatedAt: now,
    },
  })
  return doc.id as number
}
