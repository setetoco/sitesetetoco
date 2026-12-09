# Controle de acesso

> Objetivo: dizer quem lê e escreve cada dado. · Ler antes de: mudar regra de acesso, criar coleção, rota ou endpoint, ou ler dado com `overrideAccess`. · Fonte de verdade de: o mapa de acesso; a regra de verdade é o código citado.
> Conferido contra o código em: 2026-12-08, commit b040731.

## Quem é quem

| Papel | Como o servidor sabe | Onde |
| --- | --- | --- |
| Público | Sem login | — |
| Cliente com conta | Login do Payload; papel `customer` | `users` em `src/collections/Users/index.ts` |
| Convidado com carrinho | O segredo do carrinho, no cabeçalho `X-Cart-Secret` | `cartSecretFromHeader` em `src/collections/Carts/cartSecretFromHeader.ts` |
| Convidado com pedido | E-mail e `accessToken` do pedido no link | `src/app/(app)/(account)/orders/[id]/page.tsx` |
| Dono | Login do Payload; papel `admin` | `checkRole` em `src/access/utilities.ts` |
| Mercado Pago | Assinatura HMAC do webhook | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |

O primeiro usuário criado vira admin (`ensureFirstUserIsAdmin`, que conta os usuários na transação do cadastro, para a conta enxergar o próprio lote). Isso não impede a corrida: em banco vazio, dois cadastros ao mesmo tempo não veem um ao outro e os dois viram admin. Por isso a produção ganha o admin antes de o cadastro abrir ([P-2407](../02-planejamento/lancamento.md)). Só o admin lê e muda o campo de papéis.

As regras ficam em `src/access/`: `isAdmin` é a única conferência de "é o dono" e serve de regra de coleção, de global e de campo; `publicAccess` é a leitura aberta; `adminOrSelf`, `adminOrPublishedStatus`, `isDocumentOwner` e `customerOnlyFieldAccess` filtram por documento ou papel. Testes em `tests/int/access.int.spec.ts`.

## Coleções

"Dono" quer dizer o cliente logado que é o `customer` do documento (`isDocumentOwner`).

| Coleção | Ler | Criar | Mudar | Apagar | Regra |
| --- | --- | --- | --- | --- | --- |
| `products`, `variants` | Admin; o resto só publicado | Admin | Admin | Admin | Plugin, com `adminOrPublishedStatus` |
| `variantTypes`, `variantOptions` | Todos | Admin | Admin | Admin | Plugin |
| `categories`, `orixas`, `purposes`, `materials`, `media` | Todos | Admin | Admin | Admin | `src/collections/` |
| `search` | Todos (`priority` e `searchText` só o admin) | Ninguém pela API | Ninguém pela API | Ninguém pela API | `productSearchPlugin`; só o plugin grava |
| `pages` | Admin; o resto só publicado | Admin | Admin | Admin | `src/collections/Pages/index.ts` |
| `forms` | Admin | Admin | Admin | Admin | `formBuilderPlugin` em `src/plugins/index.ts` |
| `form-submissions` | Admin | Todos (padrão do plugin) | Admin | Admin | `formBuilderPlugin` |
| `users` | Admin ou o próprio | Todos (criar conta) | Admin ou o próprio | Admin | `src/collections/Users/index.ts` |
| `carts` | Admin, dono ou convidado com o segredo | Admin, cliente ou convidado | Admin, dono ou convidado com o segredo | Idem; nunca com tentativa (`refuseDeleteWithTransactions`) | Plugin, com os ajustes de [carrinho](fluxos/carrinho.md) |
| `transactions` | Admin | Admin (a loja cria pelo servidor) | Admin | Admin | Plugin |
| `orders` | Admin ou dono | Admin (a loja cria pelo servidor) | Admin | Admin | Plugin |
| `addresses` | Admin ou dono | Cliente logado | Admin ou dono | Admin ou dono | Plugin |

## Campos com acesso próprio

| Campo | Regra | Onde |
| --- | --- | --- |
| `contact.cpf` (tentativa e pedido) | Só o admin lê e muda | `contactFields` em `src/fields/checkoutData.ts` |
| `checkoutInFlight` e `checkoutClick` | Só o servidor, pelo banco direto (`payload.db`); fora da API e do painel | `serverOnly` em `src/fields/checkoutInFlight.ts` |
| `roles` do usuário | Só o admin | `src/collections/Users/index.ts` |
| `priority` e `searchText` do índice | Só o admin lê | `src/plugins/search.ts` |

## Globais

| Global | Ler | Mudar |
| --- | --- | --- |
| `header`, `footer`, `catalog` | Todos | Admin |
| `shipping` | Admin (o servidor lê com a Local API) | Admin |

## Leitura que passa por cima do acesso

O servidor lê com `overrideAccess` (padrão da Local API) quando a regra já foi conferida antes. Cada caso abaixo confere quem pede antes de ler. O cabeçalho, o rodapé e os outros globais da loja não estão aqui: `getCachedGlobal` (`src/lib/globals.ts`) lê como o público (`overrideAccess: false`).

| Onde | O que confere antes |
| --- | --- |
| Rotas `/checkout/pix-aberto` e `/checkout/tentativa` | O carrinho é do cliente logado, ou o segredo do convidado bate; senão 404 |
| Rota `/checkout/estado` e a Confirmação | A referência da tentativa (UUID que não se adivinha); a resposta não traz CPF, e-mail nem endereço completo |
| `src/app/(app)/(account)/orders/[id]/page.tsx` | Sem login: o e-mail e o `accessToken` precisam bater com o pedido |
| `settlePayment` e o webhook | O pagamento lido na API do Mercado Pago, nunca o corpo do aviso |
| Rotas `/carrinho/estoque` e `/carrinho/frete` | Leem como o público (`asThePublicReads` em `src/lib/cart/publicRead.ts`): só publicado e fora da lixeira |
| "Encontrar pedido" (`sendOrderAccessEmail` em `src/lib/orders/sendOrderAccessEmail.ts`) | Limite por IP; lê só `customerEmail` e `accessToken` do pedido e manda o link só ao e-mail gravado, quando bate com o digitado; a resposta é a mesma em todo caso (não diz se o pedido existe) |
| Cotação do frete (`getShippingSettings` em `src/lib/shipping/getShippingSettings.ts`) | O global "Frete" é só do admin; a cotação lê no servidor só o CEP de origem, os dias para postar e os serviços (`select`), e nada disso volta na resposta |
| Bloco Formulário (contato) | O formulário é lido só pelo admin (os e-mails de aviso moram nele); a página lê no servidor só os campos da tela (`publicForm` em `src/blocks/Form/publicForm.ts`) |

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| O link de acesso ao pedido leva o token na URL | P-1314 em [pendências](../02-planejamento/pendencias.md) |
| Limite por IP pronto no código; falta o `TRUSTED_IP_HEADER` da hospedagem (sem ele, a produção nem sobe) e conferir os números com tráfego real ([segurança](seguranca.md)) | P-1701 |
| Senha forte e 2 etapas no admin (a trava por conta saiu: o limite por IP + e-mail faz o papel dela) | P-1705 |
