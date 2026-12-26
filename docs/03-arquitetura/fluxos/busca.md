# Fluxo: busca

> Objetivo: mostrar como a busca da loja acha produtos. · Ler antes de: mexer em `src/lib/search/`, em `src/plugins/search.ts`, nos sinônimos do global "Catálogo" ou na paleta de busca do cabeçalho. · Fonte de verdade de: o desenho do fluxo; a regra de verdade é o código citado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Onde a busca aparece

| Lugar | Rota | Onde |
| --- | --- | --- |
| Página de resultados | `/shop?q=` | `src/app/(app)/shop/page.tsx` |
| Paleta do cabeçalho (até 5 produtos e o total de achados) | `GET /busca/sugestoes?q=` | `src/app/(app)/busca/sugestoes/route.ts`, `searchSuggestions` em `src/lib/search/suggestions.ts` |

As duas usam o mesmo caminho (`searchRelevance` em `src/lib/search/relevance.ts`), então o total e os primeiros resultados batem. `/busca` não tem página: só a rota das sugestões.

## O índice

A coleção `search` guarda uma linha por produto publicado e fora da lixeira (`productSearchPlugin` em `src/plugins/search.ts`). O plugin grava, muda e apaga a linha ao salvar o produto; ninguém escreve pela API ou pelo painel.

O campo `searchText` junta nome, SKU do produto (o da variação não entra) e os nomes das categorias, Orixás, finalidades e materiais, já normalizados (minúsculas, sem acento, pontuação vira espaço: `buildSearchText`). Renomear ou apagar uma lista reindexa os produtos dela (`reindexProductsOnRename`, `reindexProductsOnDelete`).

## Uma busca

```mermaid
flowchart LR
  q["Texto do cliente"] --> t["Termos (searchTerms): até 64 caracteres, até 6 palavras, sem 'de/da/para' e sem letra solta"]
  t --> s["Sinônimos do global Catálogo (expandSynonyms)"]
  s --> c["Consulta no índice (searchProductIds): ILIKE + word_similarity do pg_trgm ≥ 0,4"]
  c --> r["Id → nota (até 200 produtos)"]
  r --> cat["Catálogo cacheado na ordem 'relevância' (runCatalogQuery)"]
```

| Regra | Onde |
| --- | --- |
| Cada palavra precisa casar; dentro dela basta o digitado ou um sinônimo | `searchProductIds` em `src/lib/search/query.ts` |
| Casa por pedaço ("ve" acha "vela") ou por semelhança ("ogun" acha "ogum") | `searchProductIds` |
| Número e sinônimo curto (até 3 letras) só casam como palavra inteira ("7" acha "7 dias", não "17") | `searchProductIds` |
| Sem resultado: "Você quis dizer", com a grafia do cadastro | `suggestTerm` em `src/lib/search/query.ts`, `restoreSpelling` em `src/lib/search/spelling.ts` |
| Texto que não vira busca (só palavras vazias ou letras soltas) não vai ao banco | `isSearch` em `src/lib/search/terms.ts` |
| Limite por IP: sugestões (`search`, 429; na loja no ar, sem o IP do cliente, 503) e a página `/shop?q=` (`catalogSearch`; passou dele, a frase do limite e "Tentar de novo" no lugar dos resultados, sem ir ao índice). Na `/shop`, cada busca conta (cada filtro, ordem e página dela); só palavras vazias e o link antigo `?category=` não contam | `LIMITS` em `src/lib/rateLimit/index.ts`; `ShopPage` em `src/app/(app)/shop/page.tsx`; teste `tests/int/catalog-page.int.spec.tsx` |

## A ordem dos resultados

- **Relevância** (o padrão): sem busca, os esgotados no fim e, entre os outros, os mais novos primeiro; com busca, os mais parecidos e, no empate, os disponíveis antes dos esgotados.
- **Menor e maior preço:** pelo preço, com os esgotados sempre no fim.
- O desempate é pelo `id`. A regra está em `src/lib/catalog/query.ts`, e `tests/int/catalog-query.int.spec.ts` cobra.

## Banco

A extensão `pg_trgm` é ligada no adaptador (`src/payload.config.ts`). O acento sai no código (`normalizePhrase`), sem a extensão `unaccent`. Há um índice de trigramas (`SEARCH_TEXT_INDEX`), mas a consulta de hoje não o usa: lê a tabela inteira, o que basta para dezenas a poucas centenas de produtos.

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| "Você quis dizer" varre todas as palavras do índice a cada busca sem resultado (como a busca, que lê a tabela inteira; basta para poucas centenas de produtos) | P-1702 em [pendências](../../02-planejamento/pendencias.md) |
