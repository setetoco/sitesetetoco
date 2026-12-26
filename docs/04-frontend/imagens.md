# Estados e imagens

> Objetivo: regras de estados (vazio, carregando, erro) e de fotos. · Ler antes de: mexer em foto, estado vazio, carregando ou erro. · Fonte de verdade de: os estados e as fotos.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Estados e imagens

1. Vazio: acolhe e mostra o próximo passo. Nunca beco sem saída.
2. Carregando conteúdo → skeleton com tamanho reservado. Ação do usuário → indicador inline. Nunca os dois no mesmo bloco. Exceção: a cotação do frete (no carrinho, Carrinho 13, e na Entrega do checkout) mostra o esqueleto depois da ação, para o resumo não pular.
3. Erro de pagamento: o que houve + o que fazer, dados preservados.
4. Imagem de produto 1:1, fundo claro neutro, foto real, sem moldura pesada. Como fotografar: `docs/guia-fotos.md`.
5. Alt vem do cadastro do produto; nunca vazio nem nome de arquivo. Alt diferente por ângulo da galeria. Se o cadastro vier vazio, o `StoreImage` usa o `fallbackLabel` (nome do produto): a foto nunca fica decorativa (exceção: a miniatura ao lado do nome do produto, no carrinho, no resumo, na busca e no pedido, fica oculta do leitor).
6. Imagem que falhou: fundo `superficie-elevada` + o desenho da 1ª categoria do produto (Fotos 6) + nome do produto. Nunca ícone de imagem quebrada.
7. Sempre com dimensões declaradas (no `StoreImage`, pela caixa com token de proporção + `fill`, não por `width`/`height`). Imagem principal da página de produto com `preload` e `fetchPriority="high"` (o `priority` do next/image está obsoleto no Next 16); miniaturas e zoom não têm nenhum dos dois; o resto, lazy abaixo da dobra.

## Fotos

1. Um componente só: `StoreImage` (`src/components/store/StoreImage.tsx`), next/image + Cloudinary (`CldImage` quando a foto tem `publicId`; `src` local só para arquivo do próprio site). Nada de `<img>` ou `next/image` solto em página da loja: o lint reprova `next/image` e `next-cloudinary` nas pastas base (exceções: a vitrine da marca, que mostra os arquivos do logo, o QR do Pix, que chega pronto em base64 na resposta do pagamento, `Checkout/PixResult.tsx`; e a imagem de compartilhamento do produto, que não é desenhada na página: `ogImage`, em `src/lib/product/seo.ts`; os detalhes estão em [Cloudinary](../06-integracoes/cloudinary.md), "Caminho de uma foto").
2. O uso define tudo (`src/lib/imageUsages.ts`). Proporções são tokens (`aspect-produto`, `aspect-categoria`, `aspect-blog`).
   - Produto (1:1):
     - `productCard`; `catalogCard`, o card na grade do catálogo (3 colunas ao lado dos filtros);
     - `productMain`, a foto principal da página de produto: no celular, vem no máximo em 2× a caixa mesmo em tela 3× (`phoneMaxDensity`: é o LCP, e 2× já é nítido no celular);
     - `productThumb`, a miniatura da galeria, 72 px;
     - `productZoom`, a foto do zoom, maior que a principal e baixada só ao abrir;
     - `cartThumb`, a miniatura do carrinho: 68 px na linha da página, 84 px a partir de `md`, e é esse o `sizes` dela; a do mini-carrinho (52 px), a da busca (44 px), a do resumo do checkout e a da tela do pedido cabem nele.
   - `category` (4:3, `.fin-media`) e `blog` (16:9, `.b-media`; ainda sem uso na loja, só na vitrine `/design-system`).
   - Sem proporção fixa: `heroSlide` (slide do hero, preenche a caixa de altura `altura-hero`/`altura-hero-movel`) e `editorial` (foto de "A história por trás", `.story-media`, preenche a coluna; no celular, a caixa de 220 px no topo).
3. Espaço reservado: a caixa tem a proporção antes de a foto chegar e a foto preenche por cima (`fill`). Nada pula (e2e mede a caixa com a rede lenta).
4. `sizes` pela largura real mostrada em cada faixa, contando 1176 px de conteúdo (1240 − 2 × 32) e o vão de 20 px das grades (os respiros laterais ainda não são um só: P-2026). Mudou a grade → atualizar o `sizes` do uso.
5. Recorte:
   - Produto: foto inteira, nunca cortada. No Cloudinary, foto não quadrada é completada até 1:1 com a cor da borda dela (`b_auto,c_pad,ar_1:1`, antes da largura do srcset): sem faixa, desde que o fundo seja liso (`docs/guia-fotos.md`). O next-cloudinary não monta essa combinação (não põe `ar_` no pad e separa o `b_`, que o Cloudinary recusa com 400), por isso vai em `rawTransformations`; `tests/net/store-image-cloudinary.net.spec.tsx` prova na rede (`pnpm test:net`) (quadrada, cantos com a cor da borda, produto inteiro). Foto local (só a vitrine): `object-contain` sobre `superficie-cartao`.
   - Categoria e blog: preenchem a caixa e o Cloudinary corta na proporção, no ponto de interesse (`c_fill`, `g_auto`).
   - Slide do hero e editorial: também preenchem (`c_fill`, `g_auto`, sem `ar_`: a caixa muda de proporção entre celular e computador, e o corte final é o `object-cover`), então só a área mostrada trafega.
   - Formato e qualidade automáticos (`f_auto`, `q_auto`), sem parâmetro de analytics.
6. Alt sempre do cadastro, nunca vazio (vazio → `fallbackLabel`). Falhou ou não tem foto: substituto com o desenho da 1ª categoria do produto (`fallbackIcon`; categoria sem ícone escolhido: o heptagrama; produto sem categoria: o ícone neutro do uso) e o rótulo (`fallbackLabel`, obrigatório: nome do produto), mesma caixa e mesmo nome acessível. A falha vale só para aquela foto: trocar de foto (galeria) tenta de novo.
7. O otimizador do Next (`/_next/image`) só busca o que está na lista fechada de `imagesConfig.ts` (raiz do repo, P-1718): só fora de produção, `/api/media/file/**` e a vitrine do design system (em produção, nenhum caminho local: a lista fica vazia, P-1724), e as fotos enviadas ao Cloudinary da loja; nunca a busca de imagem de fora do Cloudinary nem outra rota da loja. As fotos de produto vão pelo `CldImage`, direto no CDN do Cloudinary.
