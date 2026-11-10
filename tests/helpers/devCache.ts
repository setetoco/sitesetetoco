import { expect, type APIRequestContext } from '@playwright/test'

const base = 'http://localhost:3000'

/**
 * Regrava o cache de dados do dev com o que está no banco de teste.
 *
 * O catálogo é cacheado (`getCatalog`, tag `catalog`, src/lib/catalog/load.ts) e só
 * o hook do produto o limpa (`revalidateShowcase`): o que um spec grava pela API local
 * do Payload, fora do Next e com `disableRevalidate`, não aparece na `/shop` até o
 * cache cair. No dev o Next ignora o cache de dados numa requisição com
 * `cache-control: no-cache` e grava o resultado novo (next/dist/server/lib/incremental-cache).
 *
 * A rota das sugestões guarda a própria cópia do catálogo (medido: depois de apagar e
 * gravar de novo, a `/shop` com `no-cache` não refazia a rota, que seguia com os ids
 * antigos e respondia `total: 0`): regrava as duas.
 *
 * Devolve o HTML da `/shop` regravada (para conferir o que entrou ou saiu).
 */
export async function refreshDevCache(request: APIRequestContext): Promise<string> {
  const noCache = { headers: { 'cache-control': 'no-cache' } }
  const suggestions = await request.get(`${base}/busca/sugestoes?q=ogun`, noCache)
  expect(suggestions.status()).toBe(200)
  const response = await request.get(`${base}/shop`, noCache)
  expect(response.status()).toBe(200)
  return response.text()
}
