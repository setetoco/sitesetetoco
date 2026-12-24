# Modelo de dados

> Objetivo: mostrar as coleções e globais do Payload, o que cada uma guarda e como se ligam. · Ler antes de: mudar campo, coleção ou global, ou escrever consulta. · Fonte de verdade de: o mapa do modelo; o detalhe de cada campo é o código e o `src/payload-types.ts` gerado.
> Conferido contra o código em: 2026-12-23, commit 03f5385.

Mudou coleção ou global: rodar `pnpm generate:types` e atualizar esta página no mesmo commit.

## De onde vem cada coleção

| Origem | Coleções | Onde está a configuração |
| --- | --- | --- |
| Da loja | `users`, `pages`, `categories`, `orixas`, `purposes`, `materials`, `media`, `paymentEvents`, `stockMovements` | `src/collections/` e a lista em `src/payload.config.ts` |
| Plugin de e-commerce, com mudanças da loja | `products`, `variants`, `variantTypes`, `variantOptions`, `carts`, `orders`, `transactions`, `addresses` | O plugin cria; as mudanças estão em `ecommercePlugin` em `src/plugins/index.ts` e em `src/collections/Products/index.ts` |
| Plugin de busca | `search` (o índice) | `productSearchPlugin` em `src/plugins/search.ts` |
| Plugin de formulários | `forms`, `form-submissions` | `formBuilderPlugin` em `src/plugins/index.ts` |
| Do Payload | `payload-jobs`, `payload-kv`, `payload-locked-documents`, `payload-preferences`, `payload-migrations` | Internas. `payload-jobs` é a fila do pagamento (`src/payments/jobs/`). As travas de edição (`payload-locked-documents`) e as preferências do painel (`payload-preferences`) são só do admin (`src/access/adminOnlyDocumentLocks.ts`, `src/access/adminOnlyPreferences.ts`) |

Globais: `header`, `footer`, `catalog` e `shipping`, em `src/globals/`; e `payload-jobs-stats` (a agenda da fila), do Payload.

## Como se ligam

```mermaid
erDiagram
  products ||--o{ variants : "tem"
  products }o--o{ categories : "categorias"
  products }o--o{ orixas : "orixás"
  products }o--o{ purposes : "finalidades"
  products }o--o{ materials : "materiais"
  products }o--o{ media : "galeria"
  products }o--o{ variantTypes : "tipos de variação"
  variantTypes ||--o{ variantOptions : "opções"
  variants }o--o{ variantOptions : "opções"
  users ||--o{ carts : "dono (conta)"
  carts ||--o{ transactions : "tentativas"
  transactions }o--o| orders : "vira pedido"
  transactions ||--o{ paymentEvents : "histórico"
  products ||--o{ stockMovements : "ajustes do estoque"
  variants ||--o{ stockMovements : "ajustes do estoque"
  users ||--o{ orders : "dono (conta)"
  products ||--o| search : "linha do índice"
```

Carrinho, tentativa e pedido guardam itens (produto, variação e quantidade). Na tentativa e no pedido, cada item guarda também o nome, a variação ("Cor: Branca", `variantLabelOf` em `src/lib/product/variantLabel.ts`) e o preço unitário do momento da compra.

## Catálogo

| Coleção | O que guarda | Pontos que importam |
| --- | --- | --- |
| `products` | Produto: nome, descrição, galeria, preço, estoque, peso e medidas, SKU, origem, cuidados de uso e segurança, listas, SEO | Tem rascunho e lixeira (`_status`, `deletedAt`). O estoque vale o da tabela principal: salvar não o muda (`keepRealStock`); muda só pela venda e pelo "Ajustar estoque" (`src/lib/stock/stockWrite.ts`), que levam o número também à última versão. Preço em centavos (`priceInBRL`). Para publicar: SKU, peso e medidas (`src/fields/shippingData.ts`; produto com variações não precisa dos seus) e ao menos uma foto. SKU único só dentro da coleção: produtos e variações têm índices separados (aceito: produto com variações não é vendido direto) |
| `variants` | Variação: opções, preço, estoque, SKU, peso e medidas | Rascunho e lixeira. Estoque como o do produto. SKU, peso e medidas exigidos ao publicar. Exatamente uma opção para cada tipo de variação do produto, e nenhuma de outro tipo (`withVariantOptionsValidation` em `src/fields/variantOptions.ts`) |
| `variantTypes`, `variantOptions` | Tipo (ex.: cor) e opção (ex.: branca) | O valor da opção vira o `?variacao=` da página de produto: único por tipo (`withUniqueOptionValue`) |
| `categories` | Categoria: nome, slug, descrição, ícone | Leitura pública. Nome e slug únicos |
| `orixas`, `purposes`, `materials` | Listas do catálogo | Montadas por `catalogList` em `src/collections/catalogList.ts`; nome e slug únicos; `orixas` tem ainda `sense` e `throne`. A coluna `slug` aceita nulo de propósito: o `required` do Payload tornaria o slug obrigatório nos tipos de toda chamada da API local, e o hook do `slugPt` já o gera do nome; o `validate` o exige ao salvar |
| `media` | Foto da loja, guardada no Cloudinary | Tipos e tamanho mínimo no [guia de fotos](../guia-fotos.md); nome de arquivo sem colisão; foto em uso num produto não pode ser apagada (`src/collections/Media.ts`). Ver [Cloudinary](../06-integracoes/cloudinary.md) |
| `search` | Índice da busca: uma linha por produto publicado, com `searchText` | Só o plugin escreve; rascunho e apagado saem. Ver [busca](fluxos/busca.md) |

## Compra

| Coleção | O que guarda | Pontos que importam |
| --- | --- | --- |
| `carts` | Carrinho: itens, dono (conta) ou segredo (convidado), subtotal, `purchasedAt` | Pago, vira comprado; a sobra vai para um carrinho novo da conta (D-0049). Ver [carrinho](fluxos/carrinho.md) |
| `transactions` | Tentativa de pagamento: valor, itens com retrato, entrega, frete, contato com CPF, grupo `mercadopago` (`paymentId` único, `reference`, `paymentMethodId`, `statusDetail`, `installments`, `paidAmount`, `approvedAt`) | Status: `pending`, `processing`, `succeeded`, `failed`, `cancelled`, `expired`, `refunded`. `paymentIssue` (`ATTEMPT_ISSUES` em `src/lib/orderIssue.ts`): `aprovado sem pedido` ou `valor diferente`; `análise longa` = cartão em análise há mais de 48 h que o MP não deixou cancelar (D-0043) ou Pix há mais de 24 h. `history`: a junção com `paymentEvents`. Campos internos: `checkoutFingerprint`, `checkoutClick` |
| `orders` | Pedido: código que a cliente vê (`code`, sorteado ao nascer, único: `src/lib/orderCode.ts`), itens com retrato, entrega, frete, contato, valor, as marcas `stockIssue` (sem estoque ou pagamento em dobro) e `paymentIssue` (estornado, estorno parcial ou contestado no MP, D-0038) e a desistência (`withdrawalRequestedAt`, `withdrawalReason`) | Status: `processing`, `completed`, `cancelled`, `refunded`. Só o servidor cria (ver [pedido e pagamento](fluxos/pedido-e-pagamento.md)) |
| `paymentEvents` | Histórico do pagamento: um evento por mudança da tentativa (origem, status, status e detalhe do MP, id do pagamento, nome dos campos gravados) | Só de acréscimo, nada pessoal; guardado por 5 anos (D-0046). Ver [pedido e pagamento](fluxos/pedido-e-pagamento.md), "Histórico" |
| `stockMovements` | Histórico do estoque: um registro por "Ajustar estoque" (produto ou variação, quanto, antes, depois, motivo, quem; a data é o `createdAt`) | Só de acréscimo. A venda não entra: está no pedido. A conta com histórico não pode ser apagada |
| `addresses` | Endereços salvos da conta | Do plugin. Nenhuma tela da loja usa hoje (P-1301), e o checkout grava a entrega na tentativa; só a API e o painel. Cada campo de texto tem no máximo 200 caracteres (vale para todos, também o servidor e o painel); a cliente grava no máximo 20 por conta pela API (o servidor e o admin sem esse teto) (`withAddressLimits` em `src/collections/Addresses.ts`, P-1731) |
| `users` | Conta: nome, e-mail, papéis (`admin`, `customer`); `emailUnconfirmed` (a conta do cadastro da loja antes do código; vazio vale como confirmada); e 3 grupos ocultos: `emailCode` (resumo do código, validade, tentativas e contagem dos e-mails da conta), `emailChange` (e-mail novo pedido, resumo do código mandado a ele e contagem) e `passwordReset` (contagem dos e-mails do "esqueci a senha"). Pedidos, carrinho aberto e endereços aparecem por `join` | O primeiro usuário vira admin (`ensureFirstUserIsAdmin`); um só admin, a conta do dono (D-0035, ver [controle de acesso](controle-de-acesso.md)) |

Os campos de entrega, frete e contato são os mesmos na tentativa e no pedido: `deliveryFields`, `shippingChargeFields` e `contactFields` em `src/fields/checkoutData.ts`. O `billingAddress` da tentativa e o `shippingAddress` do pedido (do plugin) ficam escondidos e vazios (`hidePluginField`).

## Conteúdo

| Coleção ou global | O que guarda |
| --- | --- |
| `pages` | Páginas montadas por blocos, com versões e rascunho (versões só para o admin, como em `products` e `variants`). A home é a página de slug `home` (`src/app/(app)/page.tsx` usa a rota `src/app/(app)/[slug]/page.tsx`), com os blocos da loja em `src/blocks/home/`; o seed cria a home e a página de contato |
| `forms`, `form-submissions` | Formulário de contato |
| `header` | Avisos do topo, mega menus, links institucionais, extras e sugestões da busca |
| `footer` | Selos, sobre, formas de pagamento, colunas, texto de SEO e dados da empresa e políticas (`legal`: razão social, CNPJ, endereço, e-mail, telefone, links das políticas e a frase final) |
| `catalog` | Faixas de preço dos filtros e sinônimos da busca |
| `shipping` | CEP de origem, dias para postar e serviços (PAC, SEDEX); só o admin lê |

Links do painel (`link()` em `src/fields/link.ts`) e do texto rico (`LinkFeature` em `src/payload.config.ts`) passam pelo `validateLinkUrl`: só `https://`, `http://`, `mailto:`, `tel:`, caminho da loja (`/…`) ou âncora (`#…`) que fiquem na loja (`//` e `/\` saem dela). O endereço vira `href` na loja, e `javascript:` rodaria código no navegador do cliente. Rascunho não passa pela validação (regra do Payload) e o campo `url` de um link de página fica escondido e sem validar; por isso o `linkHref` (`src/components/Link/index.tsx`) só usa o `url` em link de endereço.

O seed (`src/endpoints/seed/index.ts`: a rota `/next/seed` do dev e o `test:net` no banco de teste) apaga na ordem de `SEED_CLEARS`: o índice da busca entra na lista (os produtos saem direto do banco, sem o hook do plugin) e as fotos saem por último (foto em uso num produto não pode ser apagada).

## Banco

| Item | Onde |
| --- | --- |
| Adaptador Postgres e a extensão `pg_trgm` | `db` em `src/payload.config.ts` |
| Índice de trigramas do texto da busca | `searchTextIndex` em `src/plugins/search.ts` |
| Tabela `rate_limits` (contadores dos limites por IP, conta e e-mail, e marcas de "uma vez só", como `paymentAlert`; fora das coleções) | `rateLimitTable` em `src/lib/rateLimit/table.ts`, ligada no `beforeSchemaInit` do `db` |
| Migrações | Ainda não há: o esquema é empurrado no desenvolvimento. Etapa 16 ([pendências](../02-planejamento/pendencias.md)) |
