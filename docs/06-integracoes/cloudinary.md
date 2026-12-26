# Cloudinary

> Objetivo: dizer como as fotos sobem, ficam guardadas e chegam ao cliente. · Ler antes de: mexer em `src/collections/Media.ts`, no plugin de armazenamento, em `StoreImage` ou nas chaves do Cloudinary. · Fonte de verdade de: a integração; as regras de foto para o dono estão no [guia de fotos](../guia-fotos.md).
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Caminho de uma foto

```mermaid
flowchart LR
  dono[Dono no painel] -->|envia| media[Coleção media]
  media -->|confere tamanho e nome| plugin[Plugin de armazenamento]
  plugin -->|guarda na pasta do ambiente| cld[(Cloudinary)]
  loja[Página da loja] -->|publicId| img[StoreImage / CldImage]
  img -->|URL do CDN com recorte e largura| cld
```

| Etapa | Onde |
| --- | --- |
| Envio e regras (tipos e tamanho mínimo no [guia de fotos](../guia-fotos.md); nome sem colisão; não apagar foto em uso num produto) | `src/collections/Media.ts` |
| Teto do envio: 10 MB, só para o admin | `MAX_UPLOAD_BYTES` em `src/lib/http/apiGuard.ts` |
| Armazenamento | `payloadCloudinaryPlugin` (`@jhb.software/payload-cloudinary-plugin`) em `src/plugins/index.ts` |
| Pasta por ambiente: `dev`, `test` ou `prod` | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` |
| Arquivo servido direto do CDN, sem passar pelo Payload | `disablePayloadAccessControl: true` no plugin |
| Id público = nome do arquivo sem extensão: `vela.jpg` e `vela.png` seriam o mesmo arquivo, por isso nome repetido com outra extensão é recusado | `baseName` em `src/collections/Media.ts` |
| Imagem de compartilhamento do produto: a do SEO do painel, se houver; senão, a 1ª foto, numa URL do Cloudinary montada à parte, fora do `StoreImage` (1200 × 630, JPG, a foto inteira) | `ogImage` em `src/lib/product/seo.ts` |
| Trocar ou apagar uma foto limpa o cache do catálogo e da vitrine da home (tags `catalog` e `home-showcase`) | `src/collections/Media.ts` |
| Apagar foto só pelo `payload.delete`, cujo hook apaga o arquivo no Cloudinary; `payload.db.deleteMany` pula o hook e deixa o arquivo órfão | Plugin; usado assim no seed e nos testes |
| Foto na loja | `StoreImage` em `src/components/store/StoreImage.tsx`, com `CldImage` do `next-cloudinary` |
| Otimizador do Next (`/_next/image`): lista fechada do que ele busca; as fotos da loja não passam por ele, vão do CDN pelo `CldImage` (P-1718) | `imagesConfig.ts` |
| Proporção, `sizes`, cortar ou caber, por uso | `IMAGE_USAGES` em `src/lib/imageUsages.ts` |

## Recorte

Produto nunca é cortado (completa com a cor da borda); categoria, blog, editorial e hero preenchem a caixa. As transformações: [Fotos 5](../04-frontend/imagens.md#fotos).

O ponto focal do Payload fica desligado (`focalPoint: false`): o recorte é do Cloudinary.

## Erros e tempo

- **Erro do Cloudinary: mostrar e registrar só a mensagem.** O objeto do erro da API de administração leva a chave e o segredo dentro. Vale no código, nos testes e nos scripts.
- A 1ª visita a uma foto nova já levou quase 7 s: o Cloudinary gera cada tamanho na hora do 1º pedido, e depois serve do CDN. O `test:perf` visita antes de medir; no lançamento, visitar as fotos novas (P-2209).
- O envio de foto ao Cloudinary de teste às vezes estoura o tempo: o `test:net`, o `test:e2e` e o `test:perf` enviam fotos reais (tabela Testes).

## Variáveis

| Variável | Onde vive | Para quê |
| --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Servidor; copiado no build para `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (`next.config.ts`) | Nome da nuvem; é público (está em toda URL). Trocar exige novo build |
| `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Só servidor | Envio e exclusão |
| `CLOUDINARY_FOLDER` | Servidor | `dev`, `test` ou `prod`; outro valor para a subida. Na loja no ar, só `prod` |

As quatro são exigidas na subida.

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/media-rules.int.spec.ts` | Regras de envio e exclusão, as variáveis do Cloudinary e a limpeza do cache ao mudar ou apagar uma foto |
| `tests/int/store-image.int.spec.tsx` | `StoreImage` |
| `tests/int/media-image.int.spec.tsx` | `components/Media` do template (só os heros o usam) |
| `tests/net/media-cloudinary.net.spec.ts`, `tests/net/store-image-cloudinary.net.spec.tsx` | Envio e URL reais na pasta de teste |
| `tests/int/images-config.int.spec.ts` | O que o otimizador do Next aceita |
| `tests/int/image-sizes.int.spec.ts` | O teto de densidade da foto no celular (`capPhoneDensity`) |
| `pnpm test:e2e` | `admin`, `frontend` e `shop-images` enviam fotos reais à pasta de teste |
| `pnpm test:perf` | A página de produto envia uma foto real à pasta de teste por rodada |

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| `components/Media` do template, usado só pelos heros; por ele, fora de produção, o otimizador aceita `/api/media/file/**` | P-1309 em [pendências](../02-planejamento/pendencias.md) |
| Mapeamento mídia → foto repetido em vários lugares | P-1311 |
