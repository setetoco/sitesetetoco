# Cloudinary

> Objetivo: dizer como as fotos sobem, ficam guardadas e chegam ao cliente. · Ler antes de: mexer em `src/collections/Media.ts`, no plugin de armazenamento, em `StoreImage` ou nas chaves do Cloudinary. · Fonte de verdade de: a integração; as regras de foto para o dono estão no [guia de fotos](../guia-fotos.md).
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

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
| Envio e regras (JPEG, PNG ou WebP; mínimo 1200 × 900 px; nome sem colisão; não apagar foto em uso) | `src/collections/Media.ts` |
| Armazenamento | `payloadCloudinaryPlugin` (`@jhb.software/payload-cloudinary-plugin`) em `src/plugins/index.ts` |
| Pasta por ambiente: `dev`, `test` ou `prod` | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` |
| Arquivo servido direto do CDN, sem passar pelo Payload | `disablePayloadAccessControl: true` no plugin |
| Id público = nome do arquivo sem extensão: `vela.jpg` e `vela.png` seriam o mesmo arquivo, por isso nome repetido com outra extensão é recusado | `baseName` em `src/collections/Media.ts` |
| Apagar foto só pelo `payload.delete`, cujo hook apaga o arquivo no Cloudinary; `payload.db.deleteMany` pula o hook e deixa o arquivo órfão | Plugin; usado assim no seed e nos testes |
| Foto na loja | `StoreImage` em `src/components/store/StoreImage.tsx`, com `CldImage` do `next-cloudinary` |
| Proporção, `sizes`, cortar ou caber, por uso | `IMAGE_USAGES` em `src/lib/imageUsages.ts` |

## Recorte

| Uso | Transformação |
| --- | --- |
| Produto (card, catálogo, página, miniaturas, zoom, carrinho) | Nunca corta: completa até a proporção com a cor da borda (`b_auto,c_pad`) |
| Categoria, blog, editorial, slide do hero | Preenche e corta no ponto de interesse (`c_fill`, `g_auto`) |

O ponto focal do Payload fica desligado (`focalPoint: false`): o recorte é do Cloudinary.

## Variáveis

| Variável | Onde vive | Para quê |
| --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Servidor; copiado no build para `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (`next.config.ts`) | Nome da nuvem; é público (está em toda URL). Trocar exige novo build |
| `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Só servidor | Envio e exclusão |
| `CLOUDINARY_FOLDER` | Servidor | `dev`, `test` ou `prod`; outro valor para a subida |

As quatro são exigidas na subida.

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/media-rules.int.spec.ts` | Regras de envio e exclusão |
| `tests/int/store-image.int.spec.tsx` | `StoreImage` |
| `tests/int/media-image.int.spec.tsx` | `components/Media` do template |
| `tests/net/media-cloudinary.net.spec.ts`, `tests/net/store-image-cloudinary.net.spec.tsx` | Envio e URL reais na pasta de teste |
| `pnpm test:perf` | A página de produto envia uma foto real à pasta de teste por rodada |

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| `components/Media` do template ainda usa `CldImage` e, fora de produção, o `localPattern` `/api/media/file/**` | P-1309 em [pendências](../02-planejamento/pendencias.md) |
| Mapeamento mídia → foto repetido em vários lugares | P-1311 |
