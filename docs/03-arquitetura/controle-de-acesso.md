# Controle de acesso

> Objetivo: dizer quem lê e escreve cada dado. · Ler antes de: mudar regra de acesso, criar coleção, rota ou endpoint, ou ler dado com `overrideAccess`. · Fonte de verdade de: o mapa de acesso; a regra de verdade é o código citado.
> Conferido contra o código em: 2027-01-02, commit 75e893d.

## Quem é quem

| Papel | Como o servidor sabe | Onde |
| --- | --- | --- |
| Público | Sem login | — |
| Cliente com conta | Login do Payload; papel `customer` | `users` em `src/collections/Users/index.ts` |
| Convidado com carrinho | O segredo do carrinho: a loja o manda no cabeçalho `X-Cart-Secret`, ou no corpo das rotas de item; o plugin ainda o aceita na busca da URL | `cartSecretFromHeader` em `src/collections/Carts/cartSecretFromHeader.ts` |
| Dono (o único admin, D-0035) | Login do Payload; papel `admin` | `isAdmin` em `src/access/isAdmin.ts` (usa `checkRole` de `src/access/utilities.ts`) |
| Mercado Pago | Assinatura HMAC do webhook | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |
| Agendador da hospedagem | O `CRON_SECRET`, no pedido que roda a fila | `src/payments/jobs/access.ts` |

As regras ficam em `src/access/`: `isAdmin` é a regra de "é o dono" e serve de regra de coleção, de global e de campo (hooks, rotas e a leitura de `paymentEvents` usam `checkRole(['admin'])` direto, a mesma conferência); `publicAccess` é a leitura aberta; `adminOrSelf`, `adminOrPublishedStatus`, `isDocumentOwner` e `customerOnlyFieldAccess` filtram por documento ou papel. Testes em `tests/int/access.int.spec.ts`. A tabela `rate_limits` fica fora do Payload: ninguém a lê pela API nem pelo painel ([dados pessoais](dados-pessoais.md)).

## Um só admin

A loja tem um só admin, a conta do dono; ninguém é promovido de cliente a admin (D-0035). É decisão, não trava de código: o campo `roles` aceita `admin` quando quem grava é o admin. Por isso a promoção fica proibida: uma conta de cliente pode ter senha de 8 a 14 caracteres, e a regra da senha só confere a senha que é definida, não a que já existe ([segurança](seguranca.md)).

A conta do dono é a primeira de cada banco e nasce pela tela de primeiro acesso do painel, com a senha do painel (15 caracteres; `ensureFirstUserIsAdmin` em `src/collections/Users/hooks/ensureFirstUserIsAdmin.ts`). O cadastro da loja (`/conta/cadastro`) nunca cria admin (`signUp` em `src/lib/auth/account.ts`). Na produção, criar a conta do dono com a loja ainda fechada, antes de qualquer outra, e conferir que o primeiro acesso não cria mais ninguém ([P-2407](../02-planejamento/pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja)).

## O que a cliente pode e não pode

| Pode | Não pode |
| --- | --- |
| Criar conta pela loja (`POST /conta/cadastro`), confirmada pelo código que vai ao e-mail, digitado com a senha (D-0047). Antes do código ela não entra nem paga | Criar conta pela API (`POST /api/users` só o admin); entrar no painel (`access.admin: isAdmin` em `users`) |
| Ler e mudar a própria conta: nome (o que ela troca passa pela regra das telas, nome e sobrenome até 80 caracteres, sem emoji (D-0114): `fullNameSchema` em `src/lib/nameRule.ts`, por `validateName`; o teto do banco e do painel é de 100) e senha, esta só com a senha atual (`adminOrSelf`, `requireCurrentPassword`); trocar o e-mail pela loja, com a senha atual e o código mandado ao endereço novo (`/conta/email`) | Ler ou mudar outra conta; mudar o próprio papel (`roles` só o admin); trocar o e-mail pela API do Payload (`keepEmail`); apagar o nome que a conta já tem; mudar o que só o servidor grava: "e-mail por confirmar", código, troca de e-mail em andamento, cotas e as datas de criação e de mudança (teste `account-change`) |
| Ler os próprios pedidos e carrinhos; criar, ler, mudar e apagar os próprios endereços | Ler as tentativas (`transactions`), o CPF (`contact.cpf`), as marcas internas do pedido (`stockIssue`, `paymentIssue`, `chargebackOutcome`, `withdrawalRequestedAt`, `withdrawalReason`, `fraudAlertAt`, `fraudReleasedAt`, `fraudReleasedBy`; a cliente vê a situação e a desistência já resolvidas, pela leitura segura), as versões e as travas de edição do painel |
| — | Apagar a própria conta ou destravar uma conta (`delete` e `unlock` só o admin) |

## Senha

| Caso | Como é |
| --- | --- |
| Troca da própria senha | `PATCH /api/users/<id>`; só o admin ou a dona da conta. A cliente manda também `currentPassword` (a senha atual; o admin não). Um estranho leva 403 do acesso, sem saber nada da regra. O Payload encerra as outras sessões da conta; a troca do e-mail confirmada também (`confirmEmailChange`, D-0052) |
| Troca em lote (`PATCH /api/users` sem id) | Vale a regra do painel (15) para quem for; a cliente só alcança a própria conta (`adminOrSelf`) |
| "Esqueci a senha" | Os passos estão [abaixo](#esqueci-a-senha) |

As regras da senha (tamanhos, lista, onde valem) e o login sem trava por conta estão em [segurança](seguranca.md#senha-mínima).

### Esqueci a senha

1. A cliente, ou o admin, pede o link na tela `/forgot-password`: limite por IP (`forgotPassword`) e anti-robô (sem ele, 403).
2. A resposta é igual para e-mail com ou sem conta, e o trabalho roda depois dela.
3. O e-mail sai em português, pelo Resend (sem domínio verificado, só chega ao e-mail da conta do Resend: [Resend](../06-integracoes/resend.md)). Quantos por endereço: a cota é própria, e o cadastro e o "reenviar" não a gastam ([cotas dos e-mails da conta](../05-backend/rotas-e-api.md#cotas-dos-e-mails-da-conta)).
4. O link vale 1 hora e leva à tela de nova senha da loja, `/reset-password#token=<token>`, também para o admin (`src/lib/auth/passwordReset.ts`). Cada pedido que chega ao envio troca o token, antes de o e-mail sair: só o link mais novo vale, e, se o e-mail não sai, o link anterior deixa de valer do mesmo jeito (P-1734). O pedido feito dentro da espera entre um e-mail e outro não gera token, e o link anterior segue valendo.
5. A senha nova pelo link confirma também o e-mail da conta por confirmar: o link chegou a ele (`refuseUnconfirmedEmail`).

## Coleções

"Dono" quer dizer o cliente logado que é o `customer` do documento (`isDocumentOwner`).

| Coleção | Ler | Criar | Mudar | Apagar | Regra |
| --- | --- | --- | --- | --- | --- |
| `products`, `variants` | Admin; o resto só publicado e fora da lixeira | Admin | Admin (salvar não muda o estoque: `keepRealStock`) | Admin | Plugin, com `adminOrPublishedOutsideTrash` (`src/access/`) |
| `variantTypes`, `variantOptions` | Todos, fora da lixeira; o admin também a lixeira | Admin | Admin | Admin | Plugin, com `adminOrOutsideTrash` (`src/access/`) |
| `categories`, `orixas`, `purposes`, `materials`, `media` | Todos | Admin | Admin | Admin | `src/collections/` |
| `search` | Todos (`priority` e `searchText` só o admin) | Ninguém pela API | Ninguém pela API | Ninguém pela API | `productSearchPlugin`; só o plugin grava |
| `pages` | Admin; o resto só publicado | Admin | Admin | Admin | `src/collections/Pages/index.ts` |
| `forms` | Admin | Admin | Admin | Admin | `formBuilderPlugin` em `src/plugins/index.ts` |
| `form-submissions` | Admin | Todos, com limite por IP e anti-robô (`src/lib/forms/contactGuard.ts`) | Admin | Admin | `formBuilderPlugin` |
| `users` | Admin ou o próprio | Admin (a cliente cria a conta pela loja, `POST /conta/cadastro`) | Admin ou o próprio | Admin, uma conta de cada vez (`disableBulkDelete`); apaga junto os endereços e os carrinhos abertos sem tentativa (`deleteAccountData`, P-2106). A conta que ajustou estoque não pode ser apagada ([modelo de dados](modelo-de-dados.md)) | `src/collections/Users/index.ts` |
| `carts` | Admin, dono ou convidado com o segredo | Cliente ou convidado; o admin, só o dele ou um sem dono (de convidado, na conta só de admin), para comprar na loja (D-0100) | Dono ou convidado com o segredo; o admin, só os itens do dele ou do de convidado do aparelho dele (com o segredo), pelas rotas de item; pela API, os itens só mudam pelas 4 rotas de item (403 fora delas), o comprado não muda (409), o que outra escrita está mexendo dá 409, e nada de vários de uma vez (403; `src/collections/Carts/guardCartUpdate.ts`) | Dono ou convidado com o segredo, um de cada vez (`disableBulkDelete`), nunca o admin; nunca com tentativa (`refuseDeleteWithTransactions`) | Plugin, com os ajustes de [carrinho](fluxos/carrinho.md) e `cartWriteAccess` em `src/collections/Carts/cartWriteAccess.ts` |
| `transactions` | Admin | Ninguém (a loja grava pelo servidor, D-0100) | Ninguém | Ninguém; nem o servidor, se tiver histórico | `access` em `src/plugins/index.ts`, as 4 regras escritas na loja; `refuseDeleteWithHistory` em `src/payments/mercadopago/history.ts` |
| `paymentEvents` | Admin | Ninguém (o servidor grava) | Ninguém | Ninguém | `src/collections/PaymentEvents.ts` |
| `stockMovements` | Admin | Ninguém (o servidor grava, no "Ajustar estoque") | Ninguém | Ninguém | `src/collections/StockMovements.ts` |
| `orders` | Admin ou dono | Ninguém (a loja cria pelo servidor, D-0100) | Admin, só o andamento (nunca vazio, nunca "devolvido"), o endereço de entrega, que segue a regra do checkout, e a caixa que libera o alerta de fraude (virtual: quem grava a data e a conta é o servidor, uma vez, D-0115) | Ninguém | `withOwnerEdits` em `src/lib/order/ownerEdits.ts`, as 4 regras escritas na loja (`isDocumentOwner` e `isAdmin`), não herdadas do plugin |
| `payload-locked-documents` (travas de edição do painel) | Admin | Admin | Admin | Admin | `src/access/adminOnlyDocumentLocks.ts`. Em `users` a trava fica desligada (`lockDocuments: false`): a conta aberta no painel não recusa o que a cliente salva em "Minha conta" (teste `account-change`) |
| `payload-preferences` (preferências do painel) | Admin, só as próprias | Admin | Admin, só as próprias | Admin, só as próprias | `src/access/adminOnlyPreferences.ts`, na coleção e em todas as rotas dela (as da chave, `/api/payload-preferences/:key`, não passam pela regra da coleção) |
| `payload-jobs-stats` (a agenda da fila, global) | Só o admin | — | Só o admin | — | O padrão do Payload 3.97 fecha para todos; a loja abre só ao admin, e a regra própria segura isso se o padrão mudar (`adminOnlyJobStats`) |
| `payload-jobs` (a fila) | Ninguém pela API | Ninguém pela API | Ninguém pela API | Ninguém pela API | Regra da loja (`closedJobs`), igual ao padrão do Payload; só o servidor grava. Rodar a fila pela rota (`/api/payload-jobs/run` e `handle-schedules`): o admin, ou o agendador com `Authorization: Bearer <CRON_SECRET>` (`canRunJobs` em `src/payments/jobs/access.ts`, comparação de tempo constante). O padrão do Payload deixaria qualquer conta logada, a cliente também. Enfileirar e cancelar pela API: só o admin |
| `addresses` | Admin ou dono | Qualquer conta logada, até 20 por conta (o admin sem teto) | Admin ou dono | Admin ou dono | Plugin, com `withAddressLimits` em `src/collections/Addresses.ts` |

As outras coleções internas do Payload seguem o padrão dele: `payload-kv` e `payload-migrations` (nada pela API).

## Campos com acesso próprio

| Campo | Regra | Onde |
| --- | --- | --- |
| `contact.cpf` (tentativa e pedido) | Só o admin lê; ninguém muda | `contactFields` em `src/fields/checkoutData.ts` |
| `history` da tentativa (junção com `paymentEvents`) | Só o admin lê (regra do campo e a leitura de `paymentEvents`, que o Payload confere na junção) | `src/plugins/index.ts` |
| `checkoutClick` | Só o servidor, pela Local API; fora da API e do painel | `src/fields/checkoutClick.ts` |
| `customer` do carrinho | Ao criar, grava a conta logada pondo a si mesma; a cliente logada que cria sem dono fica com o carrinho da conta, não de convidado (`accountCartOnCreate` em `src/collections/Carts/accountCartOnCreate.ts`, P-2050; vale também para o admin com o papel de cliente); ninguém troca o dono de um carrinho que existe (o de convidado passa para a conta só pela junção do login, `/conta/carrinho`); de outro, o valor é ignorado | `ownCustomer` em `src/fields/cartServerFields.ts` |
| `secret` do carrinho | Ninguém lê nem grava pela API, nem o admin; só volta uma vez, na criação do carrinho de convidado | Campo do plugin de e-commerce |
| `purchasedAt` do carrinho | Só o servidor (a liquidação, pelo banco direto, `payload.db`); comprado, ninguém o muda pela API (409) | `withCartServerFields` em `src/fields/cartServerFields.ts` |
| `stockIssue`, `paymentIssue`, `chargebackOutcome`, `withdrawalRequestedAt`, `withdrawalReason` e `fraudAlertAt` do pedido ("pago sem estoque", "em dobro", estorno, contestação e o resultado dela, desistência, alerta de fraude) | Só o admin lê; ninguém grava pela API nem pelo painel: salvar o pedido mantém a marca, também a gravada entre a leitura e a gravação (trava a linha e lê de novo, `keepServerMarks`, que protege do mesmo jeito a data da compra, `createdAt`; sem achar a linha, o salvar é recusado); só o servidor grava, pela Local API sem conta ou pelo `payload.db` | `SERVER_ONLY_FIELD` em `src/plugins/index.ts`, `src/lib/order/keepServerMarks.ts` |
| `fraudRelease` do pedido (a caixa "Conferi a compra: liberar o pedido", virtual), `fraudReleasedAt` e `fraudReleasedBy` | Só o admin lê e marca a caixa, uma vez, enquanto há alerta sem liberação. A data e a conta de quem liberou, ninguém grava pela API: só o hook `releaseFraudAlert`, no salvar do admin com a caixa marcada; `keepServerMarks` as protege como as marcas acima (D-0115) | `SERVER_ONLY_FIELD` em `src/plugins/index.ts`, `src/lib/order/releaseFraudAlert.ts` |
| `code` do pedido (o código que a cliente vê) | Quem lê o pedido lê o código; ninguém o escolhe nem troca pela API nem pelo painel: sorteado ao criar o pedido | `src/plugins/index.ts`, `src/lib/orderCode.ts` |
| `inventory` de produto e variação | Pela API e pelo painel (com conta), criar grava o número que vier (no painel, a tela "Criar" já grava o rascunho com 0, e o estoque inicial entra pelo ajuste); duplicar começa com 0; salvar, publicar ou restaurar versão grava o da tabela principal (sem achar a linha, o salvar é recusado). Muda só pela venda e pelo "Ajustar estoque" (`GET` e `POST /api/{products,variants}/:id/estoque`, só o admin; o `POST` recusa pedido de outro site). O número exato é público: chega ao navegador na página do produto e em `GET /carrinho/estoque` (a decisão numerada falta: P-2451) | `keepRealStock` e `stockEndpoints` em `src/collections/Products/` |
| `transactions` do pedido (as tentativas ligadas) | Só o admin lê | Plugin (`adminOnlyFieldAccess`) |
| `createdAt` e `updatedAt`, em toda coleção | Só o servidor grava: nenhum pedido de fora escolhe a data, nem o do admin (sem a regra, o Payload aceita a `createdAt` que vier no corpo) | `adminDatesPlugin` em `src/plugins/adminDates.ts`; testes `admin-only-internals`, `admin-dates` e `account-change` |
| `roles` do usuário | Só o admin lê e muda | `src/collections/Users/index.ts` |
| `emailUnconfirmed` do usuário | Só o admin lê; ninguém grava pela API nem pelo painel (só o servidor, no cadastro e na confirmação) | `src/collections/Users/index.ts` |
| `emailCode`, `emailChange` e `passwordReset` do usuário | Ninguém pela API nem pelo painel: grupos ocultos, só do servidor | `src/collections/Users/index.ts` |
| `priority` e `searchText` do índice | Só o admin lê | `src/plugins/search.ts` |

## Globais

| Global | Ler | Mudar |
| --- | --- | --- |
| `header`, `footer`, `catalog` | Todos | Admin |
| `shipping` | Admin (o servidor lê com a Local API) | Admin |

## Leitura que passa por cima do acesso

O servidor lê com `overrideAccess` (padrão da Local API) quando a regra já foi conferida antes. Cada caso abaixo confere quem pede antes de ler. O cabeçalho e o rodapé não estão aqui: `getCachedGlobal` (`src/lib/globals.ts`) lê como o público (`overrideAccess: false`). O `catalog` é lido com acesso total, e é público.

| Onde | O que confere antes |
| --- | --- |
| Rotas `/checkout/pix-aberto`, `/checkout/tentativa` e `/checkout/anterior` | Só o carrinho da conta logada: sem login, 401; carrinho de convidado (mesmo com o segredo) ou de outra conta, o mesmo 404 (P-1152). Uma regra só para as 3: o login e os limites pelo `signedInGate` (`src/lib/rateLimit/route.ts`) e a dona pelo `cartOfUser` (`src/lib/checkout/ownedCart.ts`). A `pix-aberto` e a `anterior` também recusam pedido de outro site (403) |
| Rota `/checkout/estado` e a Confirmação | Login, e a tentativa da conta (`customer`), pela referência (D-0093). Sem login: 401 na rota, e a página leva a "Entrar" e volta; tentativa de outra conta ou que não existe: o mesmo 404; de outro site, 403 antes da conta (o cookie Lax vai na navegação vinda de fora). A resposta não traz CPF, e-mail nem endereço completo |
| Rota `/api/avisos-por-email/:id/resolvido` (o "Já resolvi" do painel) | Só o admin; pedido de outro site: 403. Só vale para a tarefa de e-mail que falhou de vez; grava uma marca, nunca a tarefa (`failedAlertEndpoints` em `src/payments/jobs/failedAlerts.ts`) |
| Rota `/conta/desistencia` | Login com o papel de cliente (a conta só de admin: 404; a do dono, que nasce com os dois papéis, passa, só nos próprios pedidos: P-1737); pedido de outro site: 403. Grava só no pedido da conta, pelo código (o id só para pedido sem código), e só se a situação deixa (`requestWithdrawal` em `src/lib/order/withdrawal.ts`); pedido de outra conta ou que não existe: o mesmo 404 |
| Meus pedidos (`/orders` e `/orders/<código>`) | Login, de qualquer conta (sem login: entrar e voltar). Lê só pedidos com `customer` = a conta (`listMyOrders` e `getMyOrder` em `src/lib/order/read.ts`); pedido de outra conta ou que não existe: 404. Sem acesso por link com chave nem por e-mail (P-1178) |
| Rota `/conta/carrinho` (o carrinho de convidado entra no da conta) | Login com o papel de cliente (conta sem ele: 404; a do dono tem os dois papéis, P-1737) e o segredo do carrinho de convidado; id e segredo que não casam: o mesmo 404 (`mergeGuestCart` em `src/lib/cart/mergeGuestCart.ts`) |
| Início do pagamento (`POST /api/payments/mercadopago/initiate`) | Login, e-mail confirmado, papel de cliente e o carrinho da conta (`buyerOf`); senão 401 ou 403 ([o fluxo](fluxos/pedido-e-pagamento.md#o-que-o-initiate-devolve)) |
| Página e produto em rascunho, na pré-visualização | Só depois de `isAdminPreview` (`src/lib/preview/isAdminPreview.ts`) |
| Rotas `/conta/email` e `/conta/email/codigo` | Login, a senha atual e o código mandado ao e-mail novo (`src/lib/auth/emailChange.ts`) |
| `settlePayment` e o webhook | O pagamento lido na API do Mercado Pago, nunca o corpo do aviso |
| Rotas `/carrinho/estoque` e `/carrinho/frete` | Leem como o público (`asThePublicReads` em `src/lib/cart/publicRead.ts`): só publicado e fora da lixeira |
| Cotação do frete (`getShippingSettings` em `src/lib/shipping/getShippingSettings.ts`) | O global "Frete" é só do admin; a cotação lê no servidor só o CEP de origem, os dias para postar e os serviços (`select`). O CEP de origem nunca volta na resposta; os dias para postar e os serviços ligados, sim |
| Bloco Formulário (contato) | O formulário é lido só pelo admin (os e-mails de aviso moram nele); a página lê no servidor só os campos da tela (`publicForm` em `src/blocks/Form/publicForm.ts`) |

## Pontos abertos

O que falta no acesso (2 etapas no painel, 1º admin da produção, limites com tráfego real) está em [segurança](seguranca.md#o-que-falta), com as pendências.
