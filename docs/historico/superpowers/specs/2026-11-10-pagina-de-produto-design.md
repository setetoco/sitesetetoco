# Etapa 8 — Página de produto (design)

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

Data: 10/11/2026. Roadmap: etapa 8 (escopo 22). Branch `etapa-8-produto` (base `main` 14d78ae). Fluxo do dono: commits pequenos, só testes rápidos durante a etapa; ao terminar, o Codex revisa; só com o Codex limpo: "Pronto" inteiro, revisor independente, `/code-review` e merge (uma vez).

## Intenção

É a tela onde o cliente decide comprar. Exemplo: quem chega pela busca na "Vela de 7 Dias" vê na hora a foto inteira e nítida, o preço com o Pix e as parcelas, escolhe a cor (a esgotada aparece marcada e não some), lê do que ela é feita, o peso, as medidas e o aviso de segurança, e põe no carrinho. Pode mandar o link da "Vela Verde" pelo WhatsApp e quem abrir vê a verde.

Nível pedido pelo dono: "elite, sênior", com as técnicas atuais de 2026. Visual: **igual ao protótipo** `docs/prototypes/produto.html` e aos 11 requisitos da auditoria (`docs/design-audit.md`, "produto.html"). Onde o protótipo conflita com WCAG, com "nada inventado" ou com o texto para o cliente, vale `docs/design.md`, sem pedir licença de novo.

Regra do dono para esta e todas as etapas: **tudo fácil de mudar depois**. Texto e dado que muda por produto → campo do painel; visual → tokens de `tokens.css` e componentes compartilhados; regra repetida → uma função só. O que só muda por código é dito ao dono.

## Metas

1. Página igual ao protótipo: caminho (Início › Categoria › Produto), galeria (foto principal, miniaturas, zoom), linha da categoria, `h1`, selo de disponibilidade, preço (`Price`: normal, Pix, parcelas), seletor de variação, aviso de segurança, botão de compra com a linha de confiança, ficha do produto, "Sobre este produto", "Uso e cuidados". Produto sem variação: mesmo layout, sem seletor, nada muda de lugar.
2. Variação escolhida no endereço (link compartilhável; voltar do navegador funciona), sem tornar a página lenta.
3. Conteúdo editável no painel (campos novos abaixo); o que estiver vazio não aparece (nada de seção vazia).
4. Rápida (mesmas metas da home no `test:perf`, agora também para esta página), acessível (axe sem violações em 1440 e 320 px, teclado, leitor de tela, toque ≥ 44 px, sem rolagem lateral em 320 px).
5. Uma regra só para "a partir de"/estoque por produto (home, catálogo e produto nunca divergem).
6. Itens do roadmap da etapa 8 e a correção da sugestão da busca (decisão do dono).

## Não-metas

- Mudar a quantidade (etapa 9: carrinho), erro do "Adicionar" ao falhar (etapa 9, já anotado), frete e "calcule pelo CEP" (10), checkout (11).
- Peso e medidas **por variação** (o cadastro da variação não tem esses campos; o frete precisa deles e os torna obrigatórios na etapa 10: entram lá). Nesta etapa a ficha mostra o peso e as medidas do produto; o SKU é o da variação escolhida.
- "Sob encomenda" real: não existe regra de prazo; segue só como exemplo marcado em desenvolvimento (como no catálogo).
- Produtos relacionados, "quem viu também viu", avaliações, favoritos, compartilhar (escopo 10/36, depois da 1ª venda).
- Dados estruturados completos e `sitemap.xml` (etapa 18). Nesta etapa o JSON-LD existente só passa a usar a função única de preço e estoque (para não ficar errado); o resto é da 18.
- Trocar o método de cache da loja (ver "Decisões do dono", 1).

## Anti-metas (falha mesmo se "funcionar")

- Variação esgotada que some, ou que dá para pôr no carrinho.
- "A partir de" ou disponibilidade do produto diferente entre home, catálogo e página (o preço da **variação escolhida** pode ser maior que o "a partir de" do card; é o esperado).
- Variação escondida (hoje a página carrega no máximo 10 variações pelo join padrão do plugin; um produto com 12 cores perderia 2).
- Foto cortada, foto que pula ao carregar (CLS), foto principal que não é a primeira a carregar (LCP).
- Texto que prescreve prática religiosa ou promete resultado espiritual ("Como usar na tradição", "sustentação do pedido"); exemplo fictício no ar em produção.
- Página em inglês em qualquer parte (botão, `aria-label`, metadado, `alt`).
- Campo novo no painel que o dono não entende (rótulo e ajuda em pt-BR, simples).

## Restrições

- Stack fixa (`docs/stack.md`); nenhuma dependência nova prevista. Se surgir, perguntar antes (7+ dias de publicação, registrar no `stack.md`).
- Next 16.4: ler `node_modules/next/dist/docs/` antes de cada API (`unstable_cache`/`revalidateTag`, `notFound`, `permanentRedirect`, `searchParams`, `useSearchParams` sob `Suspense`, `generateMetadata`). A página é montada a cada pedido (ver "Sem JavaScript"), sem ISR nem `generateStaticParams`. Achado conhecido: ISR + `notFound()` recarregava em laço no Next 16.4 (`src/app/(app)/[slug]` virou `force-dynamic`) — provar em produção (`next build` + `next start`) que produto existente, inexistente e rascunho respondem certo (200, 404, 404) sem laço.
- Cache: mesmo método do resto da loja (`unstable_cache` com tag, revalidado pelos hooks do produto e da variação), modo rascunho (pré-visualização do painel) sem cache.
- Dinheiro em centavos inteiros; preço só por `src/lib/productPrice.ts` e Pix/parcelas só por `src/lib/payment.ts` (`Price`). Formatação só por `src/lib/locale.ts`.
- Foto só por `StoreImage` (`productMain` com `preload` na principal; o resto lazy); regras de foto do `docs/design.md` (Fotos, Estados e imagens).
- Visual só por tokens e componentes da loja (`src/components/store`, `src/components/ui`); avisos do ESLint: código novo com 0, arquivo tocado sai limpo, total só cai (base 59).
- Testes antes do código; cada teste novo é provado quebrando o código de propósito.

## Decisões do dono (10/11/2026)

1. **Cache Components** (`use cache`, recomendado pelo Next 16 no lugar de `unstable_cache`; o Payload 3.92 já aceita): **não** nesta etapa. Trocar a loja inteira de uma vez, numa tarefa própria; anotar no roadmap, etapa 20.
2. **"Seções" (`layout`) do produto sai**: blocos do exemplo (Chamada, Conteúdo, Mídia) que o protótipo não usa. Conferido no banco de dev (10/11): 0 blocos salvos em 24 produtos (também nas versões). Sai junto `RenderBlocks` da página de produto (continua nas páginas do CMS).
3. **Aviso de segurança = texto livre por produto** no painel (o dono escreve o aviso certo para cada um). Vazio → o bloco não aparece.
4. **"Você quis dizer" com acento**: a sugestão mostra a palavra como escrita no cadastro ("miçangas"), não a normalizada do índice ("micangas"). Clicar continua levando à busca certa.
5. `relatedProducts` sai do modelo e do seed (roadmap; cross-sell é depois da 1ª venda). No banco de dev há 1 ligação do seed de exemplo; ela some com o campo.
6. **Molduras velhas ficam até a etapa 13**: a página de produto deixa de usar `components/Media`, `Grid/tile` e `Grid/Label`, mas eles só saem na etapa 13 (conta do cliente, faxina final do exemplo), porque as páginas do CMS e a tela de pedidos ainda os usam. Anotado no roadmap.

## Endereço

- Novo: `/produto/<slug>` (pt-BR, como `/categoria/<slug>`). O antigo `/products/<slug>` → **308** para o novo, mantendo os parâmetros. Todo link da loja passa por **uma função só** (`productHref`), inclusive a paleta da busca, cards, home, gerador de URL do SEO e pré-visualização do painel.
- Variação no endereço: `?variacao=<valor>` legível, montado do `value` das opções passado por slug pt-BR (`Verde Musgo` → `?variacao=verde-musgo`; com dois tipos, os dois valores, formato decidido pelo builder, estável e curto). O painel passa a recusar duas opções do mesmo tipo com o mesmo slug (validação, sem coluna nova), e a ajuda do campo, em inglês no plugin, vira pt-BR. Valor desconhecido, de variação não publicada ou apagada → ignorado (página com a escolha padrão), nunca erro. O antigo `?variant=<id>` também é aceito e trocado pelo novo.
- Escolha padrão (sem parâmetro): a variação vendável **mais barata com estoque** (empate → ordem do cadastro), para a página abrir no preço do "a partir de" do card sempre que ele estiver disponível; nenhuma com estoque → a mais barata vendável (página mostra "Esgotado").
- Slug inexistente, produto rascunho (fora do modo rascunho), apagado ou **sem preço vendável** (`lowestPriceCents` nulo: o catálogo e a home já o escondem, `load.ts`) → 404 da loja. No modo rascunho (pré-visualização do painel) o produto aparece mesmo assim, com `noindex`.
- **Sem JavaScript** (`docs/design.md`, Formulários 7): a página inteira aparece e a escolha da variação funciona (as opções são um formulário `GET` com `?variacao` e um botão "Escolher" que só aparece sem JavaScript, lido também no servidor; com JavaScript a troca é na hora, sem recarregar). Por isso a página é montada a cada pedido com os dados do cache (como `/categoria`), não página estática. "Adicionar ao carrinho" sem JavaScript depende de como o carrinho do plugin guarda o carrinho de convidado: decidido na etapa 9 (já anotado no roadmap).

## Página (de cima para baixo, como o protótipo)

1. **Caminho**: Início (`/`) › <primeira categoria do produto> (`/categoria/<slug>`) › <nome> (o `Breadcrumb` do catálogo, `src/components/catalog/Breadcrumb.tsx`, como está: `aria-label="Você está aqui"`, último sem link e com `aria-current="page"`, já com o JSON-LD `BreadcrumbList`; um componente só na loja). Sem categoria: Início › <nome>.
2. **Galeria** (coluna esquerda a partir de `lg`; em cima no celular; presa ao rolar só a partir de `lg`, como o `.galeria`):
   - Foto principal 1:1 com `StoreImage` `productMain` + `preload`; foto inteira, nunca cortada (`b_auto,c_pad`).
   - Miniaturas: botões (papel de botão preservado, sem `role="listitem"` no botão — achado A da auditoria), `aria-label` "Foto 2 de 4", `aria-current` na atual, ≥ 44 px, roláveis no celular.
   - Foto por variação: a galeria tem `variantOption` por foto; ao escolher a variação, a principal vai para a primeira foto dela (se houver).
   - Zoom: botão "Ampliar foto" abre a foto grande em `ui/dialog` por cima da página (Esc fecha, foco volta ao botão, nome acessível); sem biblioteca nova.
   - Sem foto ou foto que falha: substituto do `StoreImage` (ícone neutro + nome).
3. **Compra** (coluna direita):
   - Linha da categoria (o `.c-linha`): só o nome da primeira categoria ("Velas"); o "· Linha ritual" do protótipo não corresponde a nenhum dado e não entra.
   - `h1` com o nome (nunca cortado) e selo (`Badge`: Disponível / Esgotado; "Sob encomenda" só exemplo em dev).
   - Preço da variação escolhida (`Price`): normal, linha do Pix e parcelas; unidade e peso abaixo ("unidade · 700 g", só se o peso existir). Esgotado: preço visível em `texto-secundario`.
   - Seletor de variação: um grupo por tipo (`radiogroup` + `role="radio"` + `aria-checked`, setas do teclado, um só ponto de Tab por grupo), rótulo "Cor — Branca selecionada" como o protótipo; opção esgotada continua visível e focável, marcada "esgotada" em texto (nunca só cor) e com `aria-disabled`; combinação que não existe não pode ser escolhida. Ao trocar: preço, selo, SKU e foto mudam e uma região `aria-live` educada (presente desde o 1º render, `docs/design.md` Formulários 6) anuncia "Vermelha: R$ 24,90, disponível".
   - Aviso de segurança (`SecurityNotice`), só com o campo preenchido.
   - Botão de compra (dourado, 1 por tela): "Adicionar ao carrinho"; esgotado → "Esgotado" com `aria-disabled` e foco preservado; o `src/components/Cart/AddToCart.tsx` (do exemplo; só o `useCart` é do plugin) é **refeito**: recebe a variação escolhida (não lê mais `?variant=<id>` nem o join de 10), textos em pt-BR, botão da loja. O erro ao falhar segue na etapa 9. Abaixo, a linha "Compra segura · Mercado Pago" (sem "envio pelos Correios": a transportadora sai na etapa 10).
4. **Ficha do produto** (montada sozinha do cadastro; linha vazia some): Material (lista `materials`), Peso, Dimensões (A × L × C cm), Origem (campo novo), SKU (da variação escolhida, senão do produto). Formatação pt-BR.
5. **Sobre este produto**: `description` (rich text atual), em `container-leitura`.
6. **Uso e cuidados** (campo novo, rich text simples), com a linha fixa "Dúvida sobre a prática? Converse com quem te orienta." (`docs/design.md`, Texto 8; fica no código). Vazio → a seção não aparece.

## Campos novos no painel (produto, aba "Detalhes do produto")

| Campo | Tipo | Rótulo / ajuda |
|---|---|---|
| `origin` | texto, opcional | "Origem" — "Onde o produto é feito. Ex.: Brasil" |
| `safetyNotice` | texto longo, opcional | "Aviso de segurança" — "Aparece em destaque na página. Obrigatório por lei (CDC art. 31) para produto com risco, como vela (fogo) ou objeto cortante." |
| `usageCare` | rich text simples (parágrafo, lista, negrito), opcional | "Uso e cuidados" — "Como usar e conservar. Não prescreva prática religiosa." |

Saem: `layout` ("Seções") e `relatedProducts` (também do seed: `src/endpoints/seed/index.ts`, `product-vela.ts`, `product-guia.ts`, `catalogProducts.ts`). Depois: `pnpm generate:types` e `pnpm generate:importmap` se entrar componente de painel. O banco de dev e o de teste mudam pelo ajuste automático do Payload (a etapa 16 troca por migrações: anotar nela as colunas novas e as tabelas que saem).

O seed (dev e e2e) passa a ter: produto com variações e uma variação esgotada, produto sem variação, `safetyNotice` na vela, `origin` e `usageCare` em pelo menos um produto — só texto descritivo, sem promessa nem número inventado.

## Dados e velocidade

- Leitura do produto por slug numa função própria (`src/lib/product/…`), com cache pela tag `catalog` (já revalidada ao salvar produto, variação, categoria e listas, inclusive troca de slug: uma tag por produto seria redundante), `draft: false` e `overrideAccess: false` explícitos fora do modo rascunho, profundidade mínima (sem `depth: 3`), **todas** as variações publicadas (não o join de 10).
- Os hooks que já existem revalidam a tag `catalog` ao salvar produto e variação (`revalidateShowcase.ts`), categoria (`Categories.ts`) e listas (`catalogList.ts`): a página do produto (slug novo e antigo), a ficha e o caminho se atualizam sem hook novo. Baixa de estoque do webhook continua sem revalidar (já anotado na etapa 14; o checkout confere no servidor).
- **Função única de "a partir de"/estoque** por produto (`variantsOf` + `variantInStock` + `idOf`, hoje repetidos em `src/lib/catalog/load.ts` e `src/lib/showcase.ts`), usada pela home, catálogo e produto.
- `test:perf`: nova meta para a página de produto (LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms no celular lento; INP medido ao trocar de variação).

## SEO e metadados (o mínimo desta etapa)

- `title` = `meta.title` ou "<nome> | Loja 7 Toco" (nome de `src/lib/brand.ts`); o `generateTitle` do plugin de SEO deixa de usar "Payload Ecommerce Template". `description` = `meta.description` ou o começo da descrição. Canonical sem `?variacao`. Imagem OG = `meta.image` ou primeira foto. Rascunho: `noindex`.
- `generateURL` do plugin de SEO e a pré-visualização do painel (`generatePreviewPath`, hoje sem prefixo para `products`: a pré-visualização do produto está quebrada) passam por `productHref`.

## Limpeza (do roadmap e achados)

- A página de produto deixa de usar `components/Media`, `Grid/tile` e `Grid/Label`. Saem `StockIndicator` e os `Gallery`/`VariantSelector`/`ProductDescription` do exemplo (refeitos). **`components/Media` e `Grid/tile` ficam** (decisão do dono 6): as páginas do CMS ainda os usam (`MediaBlock`, heróis `HighImpact`/`MediumImpact`, blocos `Carousel` e `ThreeItemGrid`, `ProductItem` dos pedidos, etapa 13); com eles ficam `src/cssVariables.js` e o `localPattern` `/api/media/file/**`. Já anotado na etapa 13 do roadmap (commit `1a8a33e`).
- Comentários velhos do `next.config.ts` (o do `CartModal`, que saiu na etapa 6) corrigidos.
- Testes e2e antigos que abrem `/products/...` atualizados para o endereço novo.
- `pnpm check:launch`: o total de sobras só cai.

## Busca: "Você quis dizer" com acento

`suggestTerm` (`src/lib/search/query.ts`) acha a palavra no índice normalizado; a tela mostra a grafia do cadastro (nome do produto, categoria, Orixá, finalidade ou material de onde a palavra veio; o SKU fica de fora: o catálogo não o traz). Grafias que só diferem em maiúscula/minúscula contam como uma ("Miçanga" e "miçanga" → "miçanga"); empate real entre grafias diferentes ou grafia não achada → a normalizada (nunca erro). Prova: "missanga" → "Você quis dizer miçangas?" (palavra que existe no catálogo; nenhuma fixture criada só para o exemplo; decisão de 11/11/2026).

## Provas

- Unidade/integração: endereço e variação (`?variacao`, valores inválidos, `?variant` antigo), escolha padrão, função única de preço/estoque (home, catálogo e produto dão o mesmo número), ficha (linhas vazias somem), campos novos (rótulos pt-BR), revalidação, 308 de `/products`, `generatePreviewPath`/`generateURL`, sugestão com acento.
- e2e: produto com e sem variação, esgotado, troca de variação pelo teclado, link compartilhado, voltar do navegador, escolha da variação sem JavaScript, `/products/<slug>` → 308, zoom (abre, Esc, foco), miniaturas, 404, pré-visualização do rascunho pelo painel; axe em 1440 e 320 px; toque ≥ 44 px; sem rolagem lateral em 320 px.
- `test:perf`: página de produto.
- Screenshots 1440 e 320 px em `~/Downloads`.

## Documentos que mudam junto (regra 6 do "Pronto")

- Já feito (commit `1a8a33e`): `docs/roadmap.md` etapas 8 (itens), 9 (carrinho sem JS), 10 (peso/medidas por variação), 13 (molduras velhas) e 20 (Cache Components).
- Ao fechar: `docs/roadmap.md` etapa 8 ✅, etapa 16 (colunas novas e tabelas que saem) e etapa 18 (JSON-LD completo).
- `docs/design.md`: seção "Página de produto" (ordem, galeria, zoom, variação, ficha, aviso, "Uso e cuidados", endereço `/produto/<slug>`).
- `docs/stack.md` (linha 31 Testes) e `CLAUDE.md` (`pnpm test:perf`): incluir a página de produto nas metas de velocidade.

## Deixado para o builder

- Formato exato do `?variacao` com dois tipos de variação; nomes de arquivos e funções; divisão servidor × navegador (o servidor monta a página com a variação do endereço, a partir dos dados do cache; com JavaScript a troca é na hora e atualiza o endereço sem recarregar, sem pular o layout).
- Como mostrar a foto de uma variação sem foto própria (fica a atual).

## Escolhas minhas (o dono pode mudar)

1. Endereço `/produto/<slug>` com 308 do antigo.
2. Ficha montada dos campos que já existem + "Origem" (em vez de um campo de texto livre).
3. Peso e medidas por variação na etapa 10.
4. "Compra segura · Mercado Pago" sem "envio pelos Correios".
5. Escolha padrão = variação mais barata com estoque (a página abre no "a partir de" do card).
6. Meta de velocidade nova para esta página no `test:perf`.
7. JSON-LD atual só corrigido pela função única; completo na 18.
8. Título do SEO "<nome> | Loja 7 Toco" desde já.
9. Produto publicado sem preço vendável → 404 (igual ao catálogo).
10. Linha da categoria só com o nome da categoria.
11. Valor da variação no endereço por slug, com o painel recusando slug repetido no mesmo tipo.
12. Escolha da variação funciona sem JavaScript (regra do `design.md`); a página é montada a cada pedido com dados do cache. Carrinho sem JavaScript: etapa 9.
