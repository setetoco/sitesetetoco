# Fluxo: carrinho

> Objetivo: mostrar como o carrinho é guardado, mudado e protegido. · Ler antes de: mexer em `src/components/Cart/`, `src/lib/cart/`, `src/collections/Carts/` ou nos campos de carrinho em `src/plugins/index.ts`. · Fonte de verdade de: o desenho do fluxo; a regra de verdade é o código citado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Onde o carrinho vive

| Peça | Onde |
| --- | --- |
| Coleção `carts` (do plugin de e-commerce, com os ajustes da loja) | `cartsCollectionOverride` em `src/plugins/index.ts` |
| Provider do navegador (o do plugin) | `EcommerceProvider` em `src/providers/index.tsx` |
| Id e segredo do carrinho de convidado | `localStorage` do navegador (provider do plugin) |
| Leitura do carrinho pelo provider | `cartFetchQuery` em `src/lib/cart/lines.ts` |
| Regras de preço, estoque e quantidade | `src/lib/cart/rules.ts` |
| Telas e ações | `src/components/Cart/` |

O provider do plugin tem um patch da loja: `patches/@payloadcms__plugin-ecommerce@3.97.0.patch` manda o segredo do convidado no cabeçalho `X-Cart-Secret`, e não na URL, onde ficaria no log da hospedagem. No servidor, `cartSecretFromHeader` (`src/collections/Carts/cartSecretFromHeader.ts`) lê o cabeçalho. O mesmo patch corrige o `refreshCart()` do convidado ([dependências](../../09-engenharia/dependencias.md), "Patch").

A loja lê a conta duas vezes ao abrir a página: o `useAuth` (`src/providers/Auth`), que libera o "Adicionar" (`useCartState`), e o provider do plugin, que cria o carrinho com a conta que ele leu. Quando a leitura do plugin volta depois do clique, o carrinho chega ao servidor sem dono; para a cliente logada, `accountCartOnCreate` (`src/collections/Carts/accountCartOnCreate.ts`) o dá à conta dela, sem segredo de convidado (P-2050). Sem login, segue de convidado.

Só no desenvolvimento: com `reactStrictMode`, o Next roda de novo os efeitos do provider ao montar a página, e o efeito que grava a chave `cart` no `localStorage` a apaga até o id do carrinho chegar. Por isso, fora de produção, `useCartState` (`src/components/Cart/useCartState.ts`) espera pela chave vista no 1º desenho até a chave ou o carrinho voltarem. Na produção essa espera não existe.

## Mudar o carrinho

```mermaid
sequenceDiagram
  participant T as Tela (useCartActions)
  participant P as Provider do plugin
  participant API as /api/carts
  participant DB as Banco
  T->>P: adicionar, mudar quantidade, remover (uma ação por vez na página)
  P->>API: POST /api/carts/:id/add-item (ou update-item, remove-item, clear)
  API->>DB: trava a linha do carrinho (lockCartEdits)
  API->>API: guardCartStock: quantidade inteira ≥ 1, e item que sobe precisa estar à venda e ter estoque
  API->>DB: grava a lista inteira e o subtotal
  API-->>P: carrinho novo, ou 400 em pt-BR (o provider mantém o anterior)
  T->>T: falhou? relê o carrinho (o limite é o dele) e, se não der, usa GET /carrinho/estoque
```

| Regra | Onde |
| --- | --- |
| Uma ação por vez na página (duas juntas criariam dois carrinhos ou perderiam item) | Fila em `src/components/Cart/useCartActions.ts` |
| Quantidade inteira, de 1 para cima | `isValidQuantity` em `src/lib/cart/rules.ts` |
| Só confere o que subiu: a venda, por produto + variação (a variação de um produto não vale em outro, e a que perdeu a opção de um tipo do produto não entra: `hasEveryOption`, a mesma regra do pagamento); o estoque, pelo total do item de estoque (variação, senão produto) | `guardCartStock` em `src/collections/Carts/guardCartStock.ts`, `unitsByItem`, `totalsByStockKey` |
| Preço vendável: produto à venda; com variações, a variação escolhida, à venda e deste produto | `forSaleUnitCents` em `src/lib/cart/rules.ts` |
| Edição trava a linha do carrinho até o commit, para não desfazer um pagamento que tirou itens no meio | `lockCartEdits` em `src/collections/Carts/lockCartEdits.ts` |
| A espera pela trava tem prazo nas escritas do cliente; passou, 409 e nada muda (P-1728): [quem espera, e quanto](#espera-pela-trava) | `takeCartTurn` em `src/collections/Carts/cartQueue.ts`, `lockCartForClient` e `CART_LOCK_WAIT_MS` em `src/collections/Carts/lockCart.ts` |
| O id do carrinho na URL só como o banco o grava: [id fora do formato](#id-do-carrinho-na-url) não acha carrinho (P-1729) | `parseDbId` em `lockCartEdits` e `lockCartUpdate` |
| Apagar vários de uma vez pela API (`DELETE /api/carts?where=`, o botão da lista no painel) não existe (403): cada um esperaria a trava sem prazo. Apagar a conta segue apagando, pelo servidor, os carrinhos abertos dela que não têm tentativa | `disableBulkDelete` em `src/plugins/index.ts`; `refuseDeleteWithTransactions` |
| Linha nova sem produto (só a variação) recusada com "Este produto não está disponível." (P-1730); a que já está gravada (produto apagado de vez: o banco põe `null`) não prende as outras. O subtotal soma só preço de produto e variação publicados | `guardCartStock`, `cartSubtotal` em `src/collections/Carts/cartSubtotal.ts` |
| Na porta da `/api` (`/api/carts` e tudo abaixo): limite de escritas por IP próprio (`cart`) e corpo de no máximo 16 KB (`MAX_CART_BODY_BYTES`); a leitura de outro carrinho pela lista tem teto de `limit` (P-1134) | `src/lib/http/apiGuard.ts`, `src/lib/http/readCaps.ts` |
| Linhas juntadas (mesmo produto e variação) e, vindas de fora, no máximo 50, antes de consultar produto; uma consulta por coleção no estoque e outra no subtotal, a cada escrita (P-1134) | `normalizeCartItems` em `src/collections/Carts/normalizeCartItems.ts`, `guardCartStock` |
| Sem cópia pelo Payload (`POST /api/carts/:id/duplicate`) | `disableDuplicate` em `src/plugins/index.ts` |
| Itens só pelas 4 rotas acima (marca `cartItemsLocked` no `req.context`; o 1º item cria o carrinho por `POST /api/carts`, já com ele, sob as mesmas regras de venda, estoque e 50 linhas): o `PATCH /api/carts/:id` que muda `items` recebe 403; no painel, o carrinho é só para olhar (D-0100); várias de uma vez pela API, 403. O `PATCH` trava a linha antes de o Payload ler o carrinho, só para quem pode editá-lo. A Local API do servidor (junção do login, seed) não passa por isso | `lockCartUpdate` e `guardCartItems` em `src/collections/Carts/guardCartUpdate.ts` |

O `guardCartStock` não roda no seed, nos scripts nem no admin (a junção do login confere o estoque ela mesma, abaixo). Dois pedidos ao mesmo tempo podem passar os dois: o pagamento confere de novo (`cartCharge`).

### Espera pela trava

Sem prazo, uns poucos pedidos no mesmo carrinho segurariam todas as conexões do banco e a loja inteira pararia (P-1728).

| Quem | Quanto espera |
| --- | --- |
| Edição de item (as 4 rotas), depois de conferir quem pode editar | Fila no processo, sem conexão do banco: no máximo 20 por carrinho, contando a que está na vez, até 8 s cada |
| A 1ª dessa fila | A linha do carrinho, por até 2 s (`lock_timeout`): uma edição de outro processo, a liquidação ou a junção do login |
| `PATCH` e `DELETE /api/carts/:id` (a dona ou o convidado, direto pela API; nem a loja nem o painel os usam, D-0100) | 50 ms: já têm a conexão quando o hook roda |
| A liquidação e a tentativa de pagamento (o servidor) | Sem esse prazo |
| A junção do login | O prazo dela, [abaixo](#prazos-da-junção) |

- Fila cheia ou prazo passado: 409 "Carrinho: altere um de cada vez.", nada muda, e a tela mostra o aviso de falha e relê o carrinho.
- A fila vale por processo: com mais de um servidor (etapa 23), dois cliques em servidores diferentes se encontram só na trava (os 2 s).

### Id do carrinho na URL

- **Rotas de item:** "+12", "012", "1.5" ou "1e20" dão 404 antes da trava (o plugin sozinho acharia o carrinho 12 pelo "+12", sem a trava).
- **`PATCH`:** o Payload converte o id antes do hook ("+12" vira 12 e passa pela trava normal); "1.5" e "1e20" dão 404.
- **`DELETE` com "1e20":** 500 do próprio Payload, antes dos hooks (só erro, nada muda).

## Login com carrinho de convidado

Logo depois do login, o navegador manda o carrinho de convidado do aparelho (id e segredo) à rota da loja `POST /conta/carrinho` (menos na conta com o papel de admin, que não junta: o carrinho fica no aparelho, P-1737) (`useJoinGuestCart` em `src/components/Cart/useJoinGuestCart.ts`; a regra em `mergeGuestCart`, `src/lib/cart/mergeGuestCart.ts`) e só então o provider lê o carrinho da conta, sem o segredo. A rota `/:id/merge` do plugin não existe na loja (`withoutPluginMerge`). Tudo numa transação, com a conta travada (`for no key update`: duas entradas ao mesmo tempo vão uma depois da outra, e o pagamento, que grava linhas que apontam para a conta, não espera por ela) e os dois carrinhos travados (`lockCart`, na ordem do id) e relidos depois da trava. Se o carrinho da conta foi comprado enquanto a junção esperava, ela vai para o carrinho aberto de agora (a sobra da compra), nunca deixa a conta com dois:

| Situação | Resultado |
| --- | --- |
| Carrinho de convidado com tentativa que ainda pode cobrar (`pending`, `processing`, `failed`) ou paga (`succeeded`), ou já comprado | Não junta: 409; nada muda; a tela segue com o carrinho da conta |
| Id ou segredo que não casam, ou carrinho que já é de uma conta | 404, a mesma resposta para todos; nada muda |
| Conta sem carrinho aberto (o comprado não conta) | O de convidado passa para a conta, com as mesmas regras do estoque e da venda abaixo, e o segredo sai (P-1145) |
| Conta com carrinho aberto (o mais novo) | As linhas somam (mesmo produto e variação, `itemKey`). O que a conta já tinha nunca diminui (só sai a linha que não vale, sem produto ou com quantidade inválida); o que vem do convidado para no estoque, fica de fora se não está à venda (também a variação que perdeu a opção de um tipo) e não abre produto além de 50 (o que não entra não ocupa lugar). A resposta diz `adjusted` quando algo não entrou inteiro ou uma linha saiu. O de convidado é apagado, ou só esvaziado se tem tentativas encerradas (histórico) |

Depois da junção, o navegador esquece o carrinho do aparelho e recarrega a página: o provider monta de novo e lê só o carrinho da conta. O `onLogin` do plugin não é usado (ele faria as junções dele, que não recusam nada).

### Prazos da junção

A rota pode esperar as travas de um pagamento em andamento, e o login não fica preso.

| Prazo | Valor | O que acontece ao passar |
| --- | --- | --- |
| Uma junção, no navegador (`JOIN_TIMEOUT_MS`) | 10 s | O navegador pergunta de novo pela mesma junção antes de avisar: juntada no meio, o convidado já não existe (404) e a tela fica quieta |
| As travas somadas, no banco (`JOIN_LOCK_TIMEOUT_MS`; o `lock_timeout` é refeito antes de cada trava com o que sobra) | 7 s | Desfaz tudo e responde 503 |
| A junção inteira, no servidor (`JOIN_SERVER_TIMEOUT_MS`, também o `statement_timeout`) | 8 s | Desfaz tudo e responde 503: nunca grava depois de a tela desistir (P-1176) |
| A entrada inteira (`JOIN_TOTAL_TIMEOUT_MS`, P-1169) | 22 s: 2 prazos e 2 s de folga | Com vários convidados guardados, uma junção só começa com os 10 s dela sobrando; as outras ficam guardadas sem ir à rede |
| O carrinho guardado depois de falhar (`PENDING_JOIN_TTL_MS`) | 24 horas da 1ª falha | Não tenta mais |

A folga de 2 s existe porque no navegador o relógio anda alguns ms entre um prazo e outro: sem ela, a pergunta de novo nunca sairia.

### Quando tenta de novo

Falha da rota, sem rede ou fora do prazo: o navegador guarda cada carrinho de convidado que falhou, numa lista (`cart_join_pending`), com a conta e a data da 1ª falha.

- **Na próxima entrada da mesma conta**, em 24 horas. Os guardados de outra conta no mesmo aparelho ficam como estão.
- **Com a loja aberta já logada** (`CartJoinWatch`, P-1163): uma vez por carga, fora do checkout e das páginas com formulário, e o aviso sai na carga nova (a junção recusada avisa na hora, sem recarga; a que falha de novo fica sem aviso).
- **Sair da conta** apaga a lista inteira do aparelho (`useSignOut`): cada guardado leva o segredo de um carrinho de convidado.

### A página recarregou entre o login e a junção

A sessão nasce na resposta do login, e a junção vem depois. Se a página recarrega ou fecha nesse meio, a conta abre a loja já logada com o carrinho de convidado ainda por juntar: a conta sem carrinho aberto fica com o de convidado no aparelho, que o pagamento recusa ("Este carrinho não é o da sua conta"), e a que já tinha um perde de vista os itens escolhidos antes de entrar (o provider do plugin troca o carrinho do aparelho pelo dela).

- **Antes de cada pedido que entra na conta** (login, o login depois do código do cadastro, senha nova), a tela anota o carrinho de convidado do aparelho, id e segredo, com a hora (`noteGuestCart`; `localStorage`, `cart_join_started`). Sem carrinho de convidado, a anotação anterior sai.
- **A anotação sai** quando a junção desse carrinho conclui (juntado, recusado ou já sem existir), quando quem entrou é o admin, no "Sair", e não vale depois de 24 horas. A recusa do pedido de entrada não a apaga (a resposta de uma entrada anterior pode ter se perdido com a sessão já aberta): ela é escrita de novo no próximo pedido.
- **No checkout** (Entrega e Pagamento), a guarda retoma antes de abrir a etapa (`useGuestCartResume`): espera a sessão, junta e abre a mesma página de novo, inteira, com o aviso da junção. Só antes de a 1ª etapa da carga abrir: depois, juntar mudaria o que está sendo comprado (da Entrega ao Pagamento nada junta mais). A conta que entrou nesta carga, pelo bloco da Entrega, junta pela entrada, nunca pelas duas.
- **No resto da loja**, o vigia retoma na mesma tentativa das junções guardadas (`CartJoinWatch`: uma vez por carga, fora do checkout e das páginas com formulário); concluída, o aparelho esquece o carrinho e a página abre de novo (a de agora; se ela já está numa página com formulário, a seguinte, para não apagar o que digitou). A que falha avisa uma vez (a entrada não chegou a avisar), e a próxima carga tenta de novo. O admin não retoma nada: o carrinho do aparelho fica.
- **Com mais de um convidado na fila** (o anotado e os guardados da conta), basta o anotado concluir ou um deles entrar para a página abrir de novo: o carrinho da conta mudou no servidor. O que falhou segue guardado, sem aviso.
- **Não deu para juntar, no checkout:**
  - a conta não tem itens seus no aparelho (ele segue no carrinho de convidado, ou ficou sem carrinho, ou o da conta está vazio): a etapa não abre e nada manda ao carrinho vazio. "Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar." e "Tentar de novo" (`CartJoinError`);
  - o aparelho mostra o carrinho da conta, com itens: a etapa abre com ele e o aviso de falha da junção (uma vez por carga), e a próxima carga tenta de novo. A rota fora do ar não trava a compra do que já está na conta.
- Na mesma aba, a mesma junção nunca vai duas vezes ao mesmo tempo (`resumeGuestJoin`): a 2ª acharia o convidado já juntado (404) e apagaria o aviso da 1ª. Entre duas abas isso pode acontecer: nenhum item se perde, só o aviso.

## Depois do pagamento

- A liquidação compra o carrinho inteiro (`purchasedAt`); o que entrou depois da foto da tentativa vai para um carrinho novo da conta, que o carrinho da conta (o que o provider abre) mostra primeiro (D-0049, ver [pedido e pagamento](pedido-e-pagamento.md)). Carrinho comprado não aceita edição nem outra escrita pela API, mesmo sem `items`: 409 "Este carrinho já foi comprado." (`lockCartEdits` nas rotas de item, `guardCartUpdate.ts` no `PATCH`).
- Carrinho com tentativa nunca é apagado (`refuseDeleteWithTransactions`).
- O navegador que ainda guarda um carrinho comprado o esquece numa carga nova, com aviso, e o provider abre o carrinho aberto mais novo da conta ou nenhum (P-1149). Quando e em que tela: [carrinho já comprado](../../04-frontend/telas/carrinho.md#carrinho-já-comprado).

## Rotas próprias do carrinho

| Rota | Para quê | Onde |
| --- | --- | --- |
| `GET /carrinho/estoque?produtos=&variacoes=` | Estoque atual das linhas (até 50 ids) | `src/app/(app)/carrinho/estoque/route.ts` |
| `POST /carrinho/frete` | Cotação do frete do carrinho | `src/app/(app)/carrinho/frete/route.ts`, ver [frete](frete.md) |
| `POST /conta/carrinho` | Junta o carrinho de convidado ao da conta, logo depois do login: 200 `{ ok, cartID, adjusted }`, 400, 401 sem login, 404 (também a conta que não compra), 409, 429, 503 | `src/app/(app)/conta/carrinho/route.ts` |

Mais detalhes de cada rota em [rotas e API](../../05-backend/rotas-e-api.md).
