# Cache

> Objetivo: dizer o que a loja guarda em cache, por quanto tempo e quem limpa. · Ler antes de: criar leitura cacheada, mudar hook de coleção ou global, ou mexer em cabeçalho `Cache-Control`. · Fonte de verdade de: o mapa do cache; a regra de verdade é o código citado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Regra

Toda limpeza de tag passa por `revalidateStoreTag` (`src/lib/cacheTags.ts`). Nunca chamar `revalidateTag` direto: um `'max'` logo depois de um `{ expire: 0 }` na mesma tag cancela a expiração.

| Tag | Expira | O que guarda |
| --- | --- | --- |
| `catalog` | Na hora (`{ expire: 0 }`) | Catálogo, página de produto, ajustes do catálogo: preço, estoque e o que está publicado |
| `home-showcase` | Na hora | Vitrine da home: preço e estoque |
| `categories` | `'max'` (a 1ª visita ainda recebe o guardado) | Lista de categorias, slugs e descrições |
| `global_header`, `global_footer` | `'max'` | Cabeçalho e rodapé |

## Leituras cacheadas

Todas com `unstable_cache`.

| Leitura | Tag | Tempo máximo | Onde |
| --- | --- | --- | --- |
| Catálogo | `catalog` | 1 h | `cachedCatalog` em `src/lib/catalog/load.ts` |
| Página de produto | `catalog` | 1 h | `cachedProductPage` em `src/lib/product/load.ts`, só para slug publicado: conferido na lista `cachedPublishedSlugs` (mesma tag) e, fora dela, numa leitura sem cache |
| Ajustes do catálogo (faixas de preço, sinônimos) | `catalog` | Sem tempo | `readCatalog` em `src/lib/catalog/getCatalogSettings.ts` |
| Vitrine da home | `home-showcase` | 1 h | `cachedShowcase` em `src/lib/showcase.ts` |
| Categorias | `categories` | Sem tempo | `getCategories` em `src/lib/catalog/getCategories.ts`; `getCategorySlugs` em `src/lib/catalog/getCategorySlug.ts`; `getCategoryDescription` em `src/lib/catalog/getCategoryDescription.ts` |
| Cabeçalho e rodapé | `global_<slug>` | Sem tempo | `getCachedGlobal` em `src/lib/globals.ts` |

Sem cache, de propósito: o global "Frete" (lido a cada cotação, `getShippingSettings`), o carrinho, o checkout e os pedidos.

## Quem limpa

| Mudança | Limpa | Onde |
| --- | --- | --- |
| Produto | `home-showcase`, `catalog` e o caminho `/` | `revalidateShowcaseOnChange` e `revalidateShowcaseOnDelete` (`src/collections/Products/revalidateShowcase.ts`), ligados em `src/collections/Products/index.ts` |
| Variação | `home-showcase`, `catalog` e `/` | `variantsCollectionOverride` em `src/plugins/index.ts` |
| Estoque: venda e "Ajustar estoque" | `home-showcase`, `catalog` e `/`, depois do commit. Fora de um pedido do Next (a fila pelo `autoRun`, script), ou se a atualização falha por outro motivo, fica pendente e sai na próxima chamada da fila pela rota (P-1193) | `revalidateStock` e `revalidatePendingStock` em `src/lib/stock/stockWrite.ts` |
| Tipo ou opção de variação | `home-showcase`, `catalog` e `/` (na lixeira, tira a variação da venda e muda o preço e o "Esgotado" do cartão) | `withStoreRevalidation` em `src/plugins/index.ts` |
| Categoria | `catalog`, `categories`, `home-showcase` (o card da vitrine mostra a categoria) | `src/collections/Categories.ts` |
| Orixá, finalidade, material | `catalog`; Orixá também `home-showcase` (o card mostra o nome dele) e `/` | `src/collections/catalogList.ts`, `src/collections/Orixas.ts` |
| Foto (troca ou exclusão) | `catalog`, `home-showcase` | `src/collections/Media.ts` |
| Página (inclusive a home) | O caminho da página; `global_header` e `global_footer` quando publica, despublica, troca de slug ou apaga a publicada (o menu guarda o slug) | `revalidatePage` e `revalidateDelete` em `src/collections/Pages/hooks/revalidatePage.ts` |
| Cabeçalho, rodapé, catálogo | `global_header`, `global_footer`, `catalog` | `src/globals/Header.ts`, `src/globals/Footer.ts`, `src/globals/Catalog.ts` |
| Seed | `global_header`, `global_footer`, `categories`, `home-showcase` e `/`, no fim; os produtos publicados que ele cria limpam `catalog` pelos próprios hooks | `src/app/(app)/next/seed/route.ts` |

Categoria, listas, exclusão de foto e os globais usam o mesmo hook, `revalidateTags(...tags)` em `src/lib/cacheTags.ts`. Escrita com `context.disableRevalidate` (seed e scripts) não limpa nada.

## Páginas

| Página | Como é servida |
| --- | --- |
| Home (`/`) | Estática, limpa por `revalidatePage` e pelos hooks acima |
| `/shop`, `/categoria/[slug]` e `/produto/[slug]` | A cada pedido, porque leem os parâmetros do endereço; os dados vêm do cache |
| `/carrinho` | Estática; depende das tags `categories`, `global_header` e `global_footer` |
| Outras páginas de conteúdo (`/[slug]`) | Sempre por requisição (`dynamic = 'force-dynamic'`), para uma página inexistente não ficar em cache com 404 |
| Conta e pedidos (`/account`, `/orders` e abaixo), entrar e criar conta | Sempre por requisição (leem o login) |
| `/forgot-password`, `/reset-password` e `/logout` | Sempre por requisição (`force-dynamic`), para levarem o nonce da CSP ([segurança](seguranca.md)) |
| Checkout (`/checkout` e abaixo) | Sempre por requisição (`force-dynamic` no `layout.tsx`) e `Cache-Control: no-store`, pelo `headers` de `next.config.ts` (prova: `tests/perf/checkout-cache.prod.spec.ts`) |

## Cabeçalhos das rotas próprias

| Rota | `Cache-Control` |
| --- | --- |
| `GET /busca/sugestoes` | `public, max-age=30` (erro e limite por IP, 429: `no-store`) |
| `GET /carrinho/estoque` | `public, max-age=10` (erro e limite por IP, 429: `no-store`) |
| `POST /carrinho/frete` e as rotas de `/checkout` e de `/conta` | `no-store` |
| Toda a `/api` do Payload, também nos erros (`neverStored` em `src/lib/http/apiGuard.ts`, D-0096) | `no-store`; só a foto de `/api/media/file/` que veio fica como está |

## Armadilhas

- Despublicar um produto, uma variação ou uma página (ou mandar o produto ou a variação à lixeira) que tem um rascunho salvo por cima do publicado pode não limpar o cache: o hook compara com a última versão, que é o rascunho (P-1422; lido no código, ainda não provado rodando).
- O e2e sobe o seu `pnpm dev` na pasta `.next-e2e` (`E2E_DIST_DIR` em `distDir.ts`, P-2005): o cache do teste não se mistura com o do `pnpm dev`, que fica em `.next/dev`. Loja de dev velha depois de mudar dados fora do painel: ver [desenvolvimento local](../08-operacao/desenvolvimento-local.md).
- Um build não pode reaproveitar o `.next/cache` feito com outro banco (prévia × produção, dev × teste): cabeçalho, rodapé, categorias e os ajustes do catálogo ficam no cache de dados sem prazo e só saem pelos hooks do banco que os gravou. Trocou de banco: apagar `.next/cache/fetch-cache` antes do `pnpm build`. O `test:perf` já faz isso, e o e2e apaga o `fetch-cache` da pasta dele antes de subir.
