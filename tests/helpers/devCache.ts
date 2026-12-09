import { expect, type APIRequestContext } from '@playwright/test'
import { STORE_URL } from './storeUrl'

const base = STORE_URL

/**
 * Regrava o cache de dados do dev com o que está no banco de teste.
 *
 * O catálogo é cacheado (`getCatalog`, tag `catalog`, src/lib/catalog/load.ts) e só
 * os hooks do painel o limpam (o do produto, `revalidateShowcase`, na hora): o que um
 * spec grava pela API local do Payload, fora do Next e com `disableRevalidate`, não
 * aparece na `/shop` até o cache cair. No dev o Next ignora o cache de dados numa requisição com
 * `cache-control: no-cache` e grava o resultado novo (next/dist/server/lib/incremental-cache).
 *
 * A rota das sugestões guarda a própria cópia do catálogo (medido: depois de apagar e
 * gravar de novo, a `/shop` com `no-cache` não refazia a rota, que seguia com os ids
 * antigos e respondia `total: 0`): regrava as duas.
 *
 * Devolve o HTML da `/shop` regravada (para conferir o que entrou ou saiu).
 */
export async function refreshDevCache(request: APIRequestContext): Promise<string> {
  const suggestions = await request.get(`${base}/busca/sugestoes?q=ogun`, noCache)
  expect(suggestions.status()).toBe(200)
  const response = await request.get(`${base}/shop`, noCache)
  expect(response.status()).toBe(200)
  return response.text()
}

const noCache = { headers: { 'cache-control': 'no-cache' } }

/**
 * Regrava o cache da página de um produto (`getProductPage`, por slug, 1 h,
 * src/lib/product/load.ts) com o que está no banco e devolve o status: 200 com o
 * produto à venda, 404 depois de apagado (sem isso, a página de uma fixture
 * apagada seguiria no cache por 1 h para o spec seguinte).
 */
export async function refreshProductPage(
  request: APIRequestContext,
  slug: string,
): Promise<number> {
  return refreshPage(request, `/produto/${slug}`)
}

/**
 * Regrava o cache de dados que uma página da loja usa (ex.: as categorias do
 * carrinho vazio em `/carrinho`, o catálogo de uma `/categoria`) e devolve o
 * status. Também compila a rota no dev, antes das checagens com prazo curto.
 */
export async function refreshPage(request: APIRequestContext, path: string): Promise<number> {
  const response = await request.get(`${base}${path}`, noCache)
  return response.status()
}
