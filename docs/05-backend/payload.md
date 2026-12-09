# Payload: como está montado

> Objetivo: mostrar a configuração do Payload, os plugins e o que a loja mudou neles. · Ler antes de: mexer em `src/payload.config.ts`, em `src/plugins/`, ou atualizar o Payload. · Fonte de verdade de: o mapa da configuração; o detalhe é o código citado.
> Conferido contra o código em: 2026-12-07, commit 73e07d0.

Versão: Payload 3.94.2 com Next.js 16.4.6 (`package.json`). Todos os pacotes `@payloadcms/*` andam juntos na mesma versão.

## A configuração

`src/payload.config.ts`:

| Item | Valor |
| --- | --- |
| Coleções da loja | `users`, `pages`, `categories`, `orixas`, `purposes`, `materials`, `media` |
| Globais | `header`, `footer`, `catalog`, `shipping` |
| Banco | Postgres (`@payloadcms/db-postgres`), extensão `pg_trgm`, índice da busca em `afterSchemaInit` |
| Editor | Lexical, com tabela e links internos só para páginas |
| Idioma do painel | Só português (`pt`), com a tradução do e-commerce (`ecommercePt`) |
| Datas no painel | `dd/MM/yyyy HH:mm`, fuso de São Paulo (`TIME_ZONE` em `src/lib/locale.ts`) |
| E-mail | Desligado (adaptador comentado): etapa 12 |
| `sharp` | Não é passado ao Payload (linha comentada do template): as fotos ficam no Cloudinary, sem redimensionar aqui. O pacote serve ao `pnpm brand` e a testes ([dependências](../09-engenharia/dependencias.md)) |
| Tipos gerados | `src/payload-types.ts` (`pnpm generate:types`) |

## Plugins, em ordem

A ordem importa: os três últimos precisam do que o e-commerce cria. Lista em `plugins` de `src/plugins/index.ts`.

| # | Plugin | Para quê | Mudanças da loja |
| --- | --- | --- | --- |
| 1 | Cloudinary (`@jhb.software/payload-cloudinary-plugin`) | Fotos da coleção `media` no Cloudinary | Pasta por ambiente; arquivo servido direto do CDN. Ver [Cloudinary](../06-integracoes/cloudinary.md) |
| 2 | SEO | Título e URL do Google em produtos e páginas | `generateTitle` (nome + marca), `generateURL` |
| 3 | Formulários | Formulário de contato | Sem campo de pagamento; textos em pt-BR; só o admin lê os envios |
| 4 | E-commerce | Produtos, variações, carrinho, pagamento, pedidos | Muitas: tabela abaixo |
| 5 | `guardInitiate` (da loja) | Limite `payment` por IP e teto de 16 KB no corpo do `initiate`, nessa ordem | `src/payments/mercadopago/initiateGuard.ts` |
| 6 | Busca (`productSearchPlugin`) | Índice dos produtos publicados | `src/plugins/search.ts`; ver [busca](../03-arquitetura/fluxos/busca.md) |
| 7 | `adminDatesPlugin` (da loja) | Datas de criação e mudança no padrão brasileiro em toda coleção | `src/plugins/adminDates.ts`, `src/components/admin/AdminDates.tsx` |

## O que a loja mudou no e-commerce

Tudo em `ecommercePlugin` (`src/plugins/index.ts`), salvo indicação.

| Coleção | Mudança |
| --- | --- |
| `products` | Coleção própria (`src/collections/Products/index.ts`): campos da loja, listas, peso e medidas, revalidação da vitrine. A validação de preço e estoque do plugin é desligada (`validation: () => {}`): a de verdade é `cartCharge` |
| `variants` | Preço, SKU, peso e medidas validados ao publicar; opções coerentes com os tipos do produto; revalidação da vitrine |
| `variantTypes`, `variantOptions` | Revalidação do catálogo; valor da opção único por tipo |
| `carts` | Campos `checkoutInFlight` e `checkoutVersion`; endpoints envelopados (`lockCartEdits`, `refuseMergeWithPayment`); hooks `cartSecretFromHeader`, `limitWrites('cart')` (limite por IP), `guardCartStock`, `cartSubtotal` (troca o `beforeChange` do plugin: lê o preço com o `req`), `refuseDeleteWithTransactions`; `customer` e `purchasedAt` só pelo servidor (`src/fields/cartServerFields.ts`). Ver [carrinho](../03-arquitetura/fluxos/carrinho.md) |
| `transactions` | Retrato dos itens, entrega, frete, contato, `checkoutFingerprint`, `checkoutClick`, `cartVersion`; `billingAddress` escondido |
| `orders` | `stockIssue` com alerta, retrato dos itens, entrega, frete, contato, `accessToken`; `shippingAddress` escondido |
| Pagamento | Só o adaptador do Mercado Pago (`mercadoPagoAdapter`); ver [Mercado Pago](../06-integracoes/mercado-pago.md) |
| Moeda | Só BRL (`currenciesConfig` em `src/lib/locale.ts`) |

O plugin não valida preço (aceita vazio, 0 ou decimal) nem a coerência das opções da variação (aceita duas do mesmo tipo). A loja valida nos campos: `withPriceValidation` (`src/fields/price.ts`) em produtos e variações, `withVariantOptionsValidation` (`src/fields/variantOptions.ts`) nas variações. Publicado exige preço ativo, inteiro e maior que zero (rascunho pode ficar sem). Produto com variações também precisa: é o preço base do "a partir de" quando nenhuma variação está à venda; com alguma à venda, vale a menor (`lowestPriceCents`).

### Patch no plugin

`patches/@payloadcms__plugin-ecommerce@3.94.2.patch` muda o provider do navegador do plugin (segredo do convidado no cabeçalho e `refreshCart` corrigido). O que ele faz, as provas e o que refazer ao trocar de versão: [dependências](../09-engenharia/dependencias.md), "Patch".

## Ao atualizar o Payload

1. Ler as notas de versão de todos os `@payloadcms/*` e do `payload`.
2. Refazer o patch do e-commerce para a versão nova (P-9002).
3. Conferir as pendências P-9001 a P-9003 em [pendências](../02-planejamento/pendencias.md).
4. `pnpm generate:types` e `pnpm generate:importmap`; depois o nível 2 do [Pronto](../07-qualidade/pronto.md).

As conferências na subida (`guardInitiate`, `lockCartEdits`, `refuseMergeWithPayment`) param o app se o plugin mudar um endpoint que a loja envelopa.
