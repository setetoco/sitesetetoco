# Fluxo: pedido e pagamento

> Objetivo: mostrar como uma compra vira cobrança no Mercado Pago e depois pedido. · Ler antes de: mexer em qualquer arquivo de pagamento (lista abaixo), no checkout ou no carrinho. · Fonte de verdade de: o desenho do fluxo; a regra de verdade é o código citado.
> Conferido contra o código em: 2026-12-23, commit 03f5385.

## Regras que nunca mudam

1. O valor é sempre recalculado no servidor, a partir do banco: produtos em `cartCharge` (`src/payments/mercadopago/amount.ts`), frete em `shippingForCharge` (`src/lib/checkout/shippingCharge.ts`), total em `chargeFor`.
2. O pedido só nasce no servidor, de um pagamento lido na API do Mercado Pago (`settlePayment` em `src/payments/mercadopago/settle.ts`). O corpo do webhook nunca vale como prova.
3. O navegador nunca confirma pagamento: o `confirmOrder` do adaptador lança `PaymentError` 409 (`mercadoPagoAdapter` em `src/payments/mercadopago/adapter.ts`), e o endpoint do plugin responde 500 "Error confirming order.". Nenhum pedido nasce por ali.
4. Na dúvida, não cobra: o servidor responde 409 ou 503 e a tela espera, em vez de cobrar de novo.
5. Nenhum dado do cliente (CPF, e-mail, telefone, endereço, a referência da tentativa) vai para log. O teste `tests/int/checkout-secrets.int.spec.ts` trava isso. Falha do banco nas rotas que leem o segredo do carrinho (edição dos itens, junção do login) sobe como erro limpo (`cleanError` em `src/lib/safeErrorFields.ts`), como em toda rota da `/api` (`cleanRestErrors` em `src/lib/http/cleanRestErrors.ts`), e a do webhook ao liquidar vai ao log só com o id, o nome e o código (`tests/int/payment-clean-logs.int.spec.ts`, P-1120). Ao navegador, a recusa do cartão vai só como categoria (`recusa`), nunca o `status_detail` cru (P-1132).

## Arquivos do pagamento

Mexer em qualquer um destes é mudança de pagamento, com as revisões do [Pronto](../../07-qualidade/pronto.md), "Revisões". A regra `.claude/rules/pagamento.md` entra sozinha ao abrir um deles.

| Arquivo | Papel |
| --- | --- |
| `src/payments/mercadopago/adapter.ts` | Liga o Mercado Pago ao plugin de e-commerce |
| `src/payments/mercadopago/initiatePayment.ts` | `POST /api/payments/mercadopago/initiate`: a ordem dos passos, a cobrança e a resposta |
| `src/payments/mercadopago/initiate/` | Partes do `initiate`: entrada (`input.ts`), conta e criação da tentativa (`attempt.ts`), tentativas anteriores e cancelamento de Pix (`previousAttempts.ts`), corpo da order no Mercado Pago (`orderBody.ts`), o Pix criado num carrinho comprado durante a criação (`purchasedPix.ts`), as peças da resposta (`response.ts`). A regra de "o MP recusou e nada foi cobrado" (`mercadoPagoRejected`) fica no `client.ts`, junto do contrato do `createPayment` |
| `src/payments/mercadopago/settle.ts` | Liquida: aprovado vira pedido; recusado ou vencido fecha a tentativa |
| `src/payments/mercadopago/otherPix.ts` | Pago um pagamento do carrinho (webhook ou estado da compra), cancela no Mercado Pago os outros Pix abertos dele |
| `src/payments/jobs/` | Fila do pagamento: outros Pix, avisos ao dono, confirmação da desistência, conferência periódica e limpeza dos limites; a soltura das tarefas presas (`stuckJobs.ts`); a contagem das tentativas e o nível do log de cada uma (`tries.ts`). Fluxo: [fila e avisos](fila-e-avisos.md) |
| `src/payments/mercadopago/byReference.ts` | Tentativa sem id do pagamento: busca no Mercado Pago pela referência (estado da compra e conferência periódica) |
| `src/payments/mercadopago/history.ts`, `src/collections/PaymentEvents.ts` | Histórico do pagamento: um evento por mudança da tentativa, e a coleção `paymentEvents` |
| `src/payments/mercadopago/webhook.ts` | `POST /api/payments/mercadopago/webhooks` |
| `src/payments/mercadopago/client.ts`, `src/payments/mercadopago/orderMapping.ts` | Cliente da API de Orders e a tradução de/para ela |
| `src/payments/mercadopago/account.ts`, `src/payments/mercadopago/unavailable.ts` | Na loja no ar, confere a conta dona do token antes de cobrar; o 503 do pagamento indisponível |
| `src/payments/mercadopago/amount.ts` | Valor dos produtos e do total |
| `src/payments/mercadopago/initiateGuard.ts` | Limite por IP, login e teto de 16 KB no corpo do `initiate` |
| `src/lib/rateLimit/cardRefusals.ts` | Teto de recusas do cartão |
| `src/lib/checkout/` | Contrato da tela, frete cobrado, estado da compra, impressão do checkout, prazos, a validade do pagamento pendente (`pendingValidity.ts`, P-1113: o frete de antes diante do mais novo, no `shippingForCharge` e no Pix aberto; a escolha da Entrega do clique, nas respostas do "Pagar") |
| `src/lib/payment.ts` | Desconto do Pix, parcelas, validade do Pix |
| `src/app/(app)/checkout/estado/route.ts`, `src/app/(app)/checkout/pix-aberto/route.ts`, `src/app/(app)/checkout/tentativa/route.ts`, `src/app/(app)/checkout/anterior/route.ts` | Rotas do checkout |
| `src/plugins/index.ts` | Campos e hooks das coleções `carts`, `transactions` e `orders` |
| `src/collections/Carts/` | Trava, segredo e guardas do carrinho |
| `src/fields/cartServerFields.ts`, `src/fields/checkoutData.ts` | Quem grava a dona e a data da compra do carrinho; contato, entrega e frete do pedido e da tentativa |
| `src/lib/productPrice.ts`, `src/lib/orderIssue.ts` | Preço que pode ser vendido; as marcas de problema do pedido e da tentativa |
| `src/components/Checkout/` | As telas da Entrega, do Pagamento e da Confirmação |
| `patches/@payloadcms__plugin-ecommerce@3.97.0.patch` | O segredo do convidado no cabeçalho e o `refreshCart` dele ([dependências](../../09-engenharia/dependencias.md), "Patch") |

## Caminho do cliente

```mermaid
flowchart LR
  carrinho[/carrinho/] --> entrega[/checkout/entrega/]
  entrega --> pagamento[/checkout/pagamento/]
  pagamento -->|cartão aprovado ou Pix pago| confirmacao["/checkout/confirmacao/[ref]"]
  pagamento -->|Pix gerado| qr[QR na tela, esperando]
  qr -->|pago| confirmacao
```

A tela acompanha a tentativa pela referência (`GET /checkout/estado?ref=`) até ela fechar.

## Iniciar o pagamento

`initiatePayment` em `src/payments/mercadopago/initiatePayment.ts`, em ordem. Antes dele, o guarda (`initiateGuard.ts`): limite por IP, login e teto do corpo.

```mermaid
sequenceDiagram
  autonumber
  participant T as Tela
  participant S as Servidor (initiate)
  participant DB as Banco
  participant MP as Mercado Pago
  T->>S: POST initiate (carrinho, entrega, contato, frete visto, total visto, clique, token anti-robô)
  S->>DB: a cliente logada e o carrinho da conta dela (buyerOf), senão 401 login ou 403 conta
  S->>DB: limite do pagamento por conta (paymentAccount), senão 429
  S->>S: valida o corpo (Zod)
  S->>DB: no cartão, a pausa por recusas (cardPaused), senão 429 cartao_pausado
  S->>S: confere o Turnstile
  S->>DB: produtos e preços do banco (cartCharge)
  S->>S: total diferente do visto? 409 total_mudou
  S->>S: recota o frete (shippingForCharge) e soma o total (chargeFor)
  S->>MP: na loja no ar, confere a conta do MP (assertMercadoPagoAccount), senão 503
  S->>DB: no cartão, conta este pagamento em curso (reserveCardAttempt), senão 409 ou 429
  S->>MP: resolve as tentativas anteriores do carrinho (settlePreviousAttempts)
  S->>DB: trava o carrinho, confere a dona de novo e cria a tentativa pending, até ATTEMPT_CUTOFF_MS da chegada (createAttempt)
  S->>MP: cria a order (chave de idempotência = referência)
  S->>DB: grava o id do pagamento, só se ainda pending (updatePending)
  S-->>T: referência, status e, no Pix, o QR
```

Quem paga é a cliente logada, com o carrinho da conta dela (compra só com conta, D-0036): a tentativa grava a conta (`customer`), e o e-mail do pedido e do `payer.email` é o da conta; a impressão digital do checkout não leva o e-mail (o carrinho já é da conta: a conta que troca de e-mail reabre o mesmo Pix, P-1171); o `customerEmail` do corpo não conta. As rotas `/checkout/pix-aberto` e `/checkout/tentativa` também são só da conta dona do carrinho e não recebem o segredo do convidado (P-1152). A tela o manda só ao `initiate`: com ele o plugin acha o carrinho de convidado, e a recusa do adaptador chega com o texto certo ("Entre ou cadastre-se…", "Este carrinho não é o da sua conta…"), não com o erro genérico do plugin.

### O que o `initiate` devolve

Erro esperado volta com HTTP 200 e o corpo `{ error: true, status, message, code }`, mensagem em pt-BR: o endpoint do plugin devolve como veio o que o adaptador retorna. A coluna "Status" abaixo é o `status` do corpo. HTTP de erro de verdade só no guarda do `initiate` (`initiateGuard.ts`: limite por IP, 429 com `Retry-After`; sem o IP do cliente na loja no ar, 503; sem login, 401 `login`; e teto de 16 KB, 413), nas conferências do próprio plugin antes do adaptador (400, 404) e em erro não esperado do adaptador (500). As telas do Pix e do Cartão chamam o endpoint por `fetch` próprio (`initiateCheckoutPayment` em `src/components/Checkout/api.ts`), que sempre lê o corpo. O `initiatePayment` do provider React do plugin não serve: com `error: true` ele lança `Error("true")` e perde a mensagem.

| Situação | Status | `code` |
| --- | --- | --- |
| Passou do limite por IP (`payment`), antes de ler o corpo | 429 | — |
| Loja no ar sem o IP do cliente (configuração da hospedagem, P-1136), antes de ler o corpo: "Estamos com uma instabilidade. Tente de novo em alguns minutos.", com `Retry-After` e o aviso `sem-ip` ao dono | 503 | — |
| Passou do limite do pagamento por conta (`paymentAccount`, 10 a cada 10 min), com `Retry-After` e sem cache, como o do IP (P-1195; no HTTP 200 do plugin) | 429 | — |
| Corpo acima de 16 KB | 413 | — |
| Sem login, ou conta com o e-mail por confirmar (compra só com conta confirmada, D-0036, D-0047): pela rede, o guarda recusa antes do plugin (que responderia 403 fora do formato, e a tela não pediria o login); pela Local API, o `buyerOf` | 401 | `login` |
| Conta sem o papel de cliente, ou carrinho de outra conta ou de convidado (antes do anti-robô e de novo com a linha travada) | 403 | `conta` |
| Corpo inválido, carrinho vazio, quantidade inválida, variação não escolhida ou parcelas indisponíveis | 400 | — |
| Carrinho não encontrado | 404 | — |
| Cartão pausado pelo [teto de recusas](#teto-de-recusas-do-cartão), antes do anti-robô (ou, se a pausa nasceu no meio, na entrada nos pagamentos em curso), e sempre antes do Mercado Pago | 429 | `cartao_pausado` |
| Cartão que passaria do teto só por pagamentos ainda em curso (`cardInFlight`) | 409 | `em_andamento` (sem referência) |
| Anti-robô recusou | 403 | `turnstile` |
| Outra tentativa do carrinho em andamento (a tentativa pendente é a marca, D-0049) | 409 | `em_andamento` |
| Total dos produtos mudou | 409 | `total_mudou` |
| Item fora de venda ou sem estoque | 409 | — |
| Variação sem a opção de um tipo do produto, apagada ou na lixeira do painel (`hasEveryOption` em `src/lib/product/variantLabel.ts`, a mesma regra da página e do carrinho; o Pix já gerado segue valendo, se nada mais mudou): "A opção escolhida de "Guia" não está mais disponível. Volte ao carrinho e remova o item para continuar." (texto do dono, 24/12/2026), com o nome do produto; os ids do produto e da variação vão ao log | 409 | — |
| Frete: item não cotável, serviço sumiu, preço ou prazo mudou, cidade não bate com o CEP, Melhor Envio fora | 409, 409, 409, 400, 503 | `itens`, `frete_indisponivel`, `frete_mudou`, `endereco_cep`, `frete_fora` |
| Carrinho já comprado | 409 | — |
| Carrinho comprado durante a criação do Pix pela própria tentativa (o aviso do MP liquidou antes de a criação voltar) | 200 | `status: 'approved'` (a tela vai à Confirmação; nada é cancelado) |
| Pix criado sem código (a order `processing`/`in_process`, P-1106) | 200 | `status: 'in_process'`, `pixGerando: true`, a referência e o prazo, sem `pix`; a tela espera o código pelo estado da compra (`gerando` → `aguardando` com o QR) |
| Cartão anterior ainda em cobrança, ou tentativa anterior (Pix ou cartão) em análise no Mercado Pago (`in_review`, também o Pix depois do cancelamento: pode ser aprovado) ou numa situação que a loja não conhece | 409 | `confirmando` |
| Pix anterior desta compra criado sem código, que o Mercado Pago ainda gera (`pixAwaitingCode`, P-1106): ninguém o paga até o código chegar, e a API não cancela a order nesse estado. Com outra tentativa em análise junto, vale o `confirmando` | 409 | `pix_gerando` |
| Tentativa anterior sem resposta do Mercado Pago, ou que o banco falhou ao listar, conferir ou fechar, ou ao criar a nova depois dela (o id dela vai ao log), ou aprovada lá sem pedido aqui (também a marcada, até o reembolso inteiro), ou lida sem a referência dela (ou com outra) e ainda capaz de cobrar (nada diz que fechou; P-1106), ou mais de 30 encerradas no carrinho (D-0090) | 503 | `conferindo_anterior` (P-1112: a tela, sem botão de pagar, pergunta à rota `/checkout/anterior`, abaixo) |
| Sem o token de acesso do Mercado Pago, ou, na loja no ar, a conta do Mercado Pago não conferida (`account.ts`) | 503 | `pagamento_indisponivel` (nada foi ao MP: "tente de novo") |
| Passou de `ATTEMPT_CUTOFF_MS` antes de criar a tentativa | 503 | — |
| Pix anterior não pôde ser cancelado | 503 | `pix_cancelamento` |
| Cartão anterior com o desafio do 3DS aberto não pôde ser cancelado | 503 | `desafio_cancelamento` |
| Cartão enviado sem resposta definitiva | 502 | `confirmando` (a tela espera, nunca "tente de novo") |
| Cartão criado no Mercado Pago e a resposta não gravada no banco (a tentativa segue `pending`, sem o id; o estado da compra a acha pela referência) | 502 | `confirmando`: aprovado ou em análise, "Seu pagamento foi recebido pelo Mercado Pago…"; recusado ou cancelado na resposta (nada cobrado), "Seu pagamento está sendo confirmado. Não pague de novo.", nunca "recebido". Com o desafio do 3DS, a resposta de sempre, com o `desafio` (a cliente o conclui) |
| Pix sem resposta ou recusado na criação, ou outro erro antes do Mercado Pago | 502 | — (pode tentar de novo) |

As mensagens ficam no código, em pt-BR. O erro esperado volta como dado (`{ error: true, message }`), porque o endpoint do plugin trocaria qualquer exceção por uma mensagem genérica em inglês.

### Teto de recusas do cartão

Contra robô testando cartão roubado (D-0057, decisão 4). Os números ficam em `LIMITS` (`src/lib/rateLimit/index.ts`) e a lógica em `src/lib/rateLimit/cardRefusals.ts`.

| Conta como recusa (só o que o Mercado Pago recusou no cartão) | Não conta |
| --- | --- |
| A order `rejected` | Aprovado; cancelado, na resposta ou depois |
| O 402 que o gateway não conseguiu ler | Outro 4xx; falta de resposta |
| A recusa tardia: o cartão que a resposta da criação deixou pendente (o desafio do 3DS, a análise ou a contingência, `in_process`) e o MP recusa depois | O fim por tempo: o desafio que vence (`3ds_challenge_expired`) e a order do cartão encerrada por tempo (`expired`) |
| | O Pix |

| Contador | Teto | O que acontece |
| --- | --- | --- |
| A conta | 3 recusas numa hora | A 3ª pausa o cartão da conta |
| O IP (muitas clientes dividem o IP da operadora no celular) | 10 recusas numa hora | A 10ª pausa o cartão do IP |
| A loja inteira | 15 recusas numa hora | Passada a 15ª, o aviso `recusas-loja` ao dono, sem pausar ninguém |
| Pagamentos em curso (`cardInFlight`, janela de 10 min) | O teto da conta e o do IP, somados às recusas | O cartão novo é barrado antes do MP, sem pausa |

**A pausa.** Só recusas pausam. A recusa que atinge o teto pausa a chave por 1 h a partir dela (a pausa é outra chave, `cardPause`) e responde `cartaoPausado: true` junto com o `recusa` (no 402, já o `cartao_pausado`). O Pix segue.

**Os pagamentos em curso.** Cada cartão entra no contador antes de ir ao Mercado Pago e sai dele no fim, só se a janela ainda vale e se há o que tirar (P-1184):

- Na conta, contam os da conta; no IP, os da conta naquele IP (P-1196), somados às recusas do IP inteiro.
- As recusas mais os em curso acima do teto barram o cartão novo antes do MP: 2 pagamentos ao mesmo tempo depois de 2 recusas não passam os dois. Sem pausa, a resposta é 409 `em_andamento`, nunca "cartão pausado".
- As contas que dividem o IP da operadora no celular não se barram pelos cartões em curso umas das outras. Em troca, perto do teto do IP, cartões de contas diferentes ao mesmo tempo podem passar dele por alguns, e o limite de pagamentos por IP (`payment`) segura esse excesso; o teto da conta segue estrito.

**A recusa tardia.** Chega depois (aviso, estado ou conferência), sem o IP do pedido: conta só na conta da tentativa e na loja, uma vez. Quem conta é quem fecha a tentativa em `settlePayment`, achada pelo id do pagamento e com o detalhe pendente da resposta da criação gravado (`lateCardRefusal`). A recusa que veio na resposta da criação o pagamento já contou, e a lida por um aviso antes de a resposta ser gravada não tem esse detalhe.

**Sem IP:** só a conta (a chave única `sem-ip` pausaria todos). **Falha ao contar ou ao ler o contador:** segue sem pausar, com o registro sem a chave.

### Desafio do 3DS

O cartão que o banco quer confirmar (D-0039; corpo e status em [Mercado Pago](../../06-integracoes/mercado-pago.md)):

1. A criação volta `pending`, sem cobrar, com `desafio: { url }` (a página do banco, só https do Mercado Pago), e a tentativa guarda o `pending_challenge`.
2. A tela mostra a página num iframe e confere o estado da compra (`aguardando` enquanto o desafio está aberto) até a order fechar ou os 40 min passarem.
3. Sem a URL: o alerta no log e `desafio: {}`. A cliente não vê o desafio, e a order venceria sozinha em até 40 min: a tela não espera por ele e devolve o formulário (P-1190).
4. Um pagamento novo do mesmo carrinho (outro cartão ou o Pix) cancela antes o desafio aberto (`settlePreviousAttempts`):

| O desafio aberto | O pagamento novo |
| --- | --- |
| Cancelado ou fechado sem cobrar | Segue |
| Concluído no meio (pago) | 409 de carrinho comprado |
| Aprovado sem pedido | 503 |
| Ainda aberto | 503 `desafio_cancelamento`, e nada é cobrado de novo |

## A tentativa (`transactions`)

```mermaid
stateDiagram-v2
  [*] --> pending: initiate cria
  pending --> processing: aprovado (settlePayment toma)
  failed --> processing: aprovado tarde
  processing --> succeeded: pedido criado
  pending --> failed: recusado, ou busca vazia depois da espera
  pending --> cancelled: cancelado (Pix trocado)
  pending --> expired: Pix vencido
  pending --> refunded: estornado ou contestado antes do pedido (P-1505)
  failed --> pending: pagamento achado depois do "não encontrado" e ainda pode cobrar
```

A tentativa pendente cujo pagamento o MP lê estornado ou contestado fecha como `refunded`, sem pedido (`applyIssue`, P-1505); o reembolso pelo painel da loja é a etapa 15. Tentativa fechada como "não encontrada" cujo pagamento aparece depois volta a `pending`, ou ao status fechado do MP (`recoverByReference`), com alerta no log. O campo "Pedido" preenchido no painel não muda isso. A troca de `pending` é sempre atômica (`updatePending`): quem chega depois não regrava.

### Marca de dinheiro na tentativa

O Mercado Pago aprovou e a loja não criou pedido: a tentativa ganha a marca `paymentIssue` (`ATTEMPT_ISSUES` em `src/lib/orderIssue.ts`, P-1129, D-0045). O pedido não nasce sozinho: o dono confere e reembolsa, ou preenche o [campo "Pedido"](#o-campo-pedido-da-tentativa) da tentativa no painel (manual até a etapa 15). Até lá, [o carrinho não aceita cobrança nova](#dinheiro-sem-pedido-barra-a-cobrança-nova).

| Marca | Quando nasce | O que a cliente vê na tela da compra |
| --- | --- | --- |
| `aprovado sem pedido` | A tentativa estava cancelada, vencida ou fechada como estornada; ou, em qualquer status, sem pedido, foi aprovada já com estorno parcial | `conferindo` ("Estamos conferindo seu pagamento"), nunca "vencido", "cancelado" nem "recusado" |
| `valor diferente` | O valor ou a moeda não batem | O mesmo |
| `análise longa` | Cartão ou Pix em análise há tempo demais ([conferência periódica](fila-e-avisos.md#conferência-periódica)) | Nada muda: a encerrada só com ela mostra o fim que teve, como qualquer encerrada |

- As duas primeiras são marcas de dinheiro e tomam o lugar da `análise longa`, que não é (P-1160); nunca o contrário.
- A marca é gravada numa troca só, com o evento do histórico. O alerta no log e o aviso ao dono saem só quando ela é gravada: o mesmo aviso do MP de novo não repete. A já marcada, reembolsada ou contestada, que volta a aprovada avisa de novo.
- A de dinheiro grava junto o detalhe da aprovação (`mercadopago.statusDetail`).
- Ela aparece no topo da tentativa no painel (`PaymentIssueAlert`), até o reembolso inteiro ou a tentativa ser ligada a um pedido; depois fica só como registro. Reembolsada inteira, a tela da compra diz "Pagamento devolvido" (`devolvido`).
- Com mais de um pagamento na mesma compra, o alerta fica até todos estarem resolvidos. Se um deles vira o pedido, a marca `valor diferente` do outro continua à vista, também o contestado, até ele voltar inteiro (`clearExtraMoney`, no aviso do MP e na conferência periódica).

### O que a aprovação grava

A aprovação grava na tentativa as parcelas, o total pago e a hora da aprovação (`mercadopago.installments`, `mercadopago.paidAmount` e `mercadopago.approvedAt`). Total pago diferente do valor da tentativa (juros que a loja não pagou, arredondamento) não impede o pedido: vai ao log como erro, só com ids e valores, e por e-mail ao dono (`total-pago-diferente`; ver [aviso ao dono](fila-e-avisos.md#aviso-ao-dono-por-e-mail)). A API de Orders não tem `date_approved`: vale a última mudança da order lida como aprovada (`last_updated_date`); sem ela, a hora fica vazia, nunca a da liquidação. O id do pagamento é único no banco (P-1123).

### Histórico (P-1130, D-0046)

Cada mudança da tentativa grava um evento em `paymentEvents`, só de acréscimo, na mesma transação do banco que a mudança: se o evento falha, a mudança é desfeita. Ele leva a origem, o status da tentativa, o status e o detalhe do MP, o id do pagamento e o nome dos campos gravados. Nunca o valor de um campo, nada pessoal, nem a referência da tentativa.

| Quem muda | Como o evento sai |
| --- | --- |
| Gravação direta no banco (liquidação, fechamento, resposta do MP, busca pela referência) | `writeAttempt` em `src/payments/mercadopago/history.ts`, usado por `updatePending`, `closeNotFound`, `recoverByReference`, `approve`, `applyIssue`, `markAttempt` e `recordPixCode` (o código do Pix criado sem ele chegou: o detalhe novo, uma vez, e o log "Código Pix chegou" com os segundos desde a criação, P-1106) |
| Criação pelo `initiate` e mudança no painel | Hook `recordTransactionChange` da coleção `transactions`; salvar sem mudar nada não grava |

A origem vem de `req.context` e cada entrada a marca (`PAYMENT_SOURCES` em `history.ts`): `pagamento` (`initiate`), `webhook`, `estado` (`/checkout/estado` e `/checkout/anterior`), `pix-aberto`, `fila` (os outros Pix) e `conferencia` (a conferência periódica). Sem marca, vale `painel` para o admin e `sistema` para o resto (seed, script). Só o admin lê; ninguém cria, muda nem apaga pela API. Tentativa com histórico não pode ser apagada (`refuseDeleteWithHistory`). No painel, o histórico aparece dentro da tentativa ("Histórico do pagamento", mais novo primeiro): a junção `history` da coleção `transactions` (`src/plugins/index.ts`), só do admin pela regra do campo e pela leitura de `paymentEvents`, que o Payload confere também na junção. Ela é só leitura e não conta como campo mudado no evento.

## Quem liquida

`settlePayment` só é chamado destes lugares. Todos aplicam a resposta da API do Mercado Pago (leitura, busca ou cancelamento), nunca o corpo de um aviso.

| Quem | Quando | Onde |
| --- | --- | --- |
| Webhook | O Mercado Pago avisa uma order | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |
| Estado da compra | A tela consulta uma tentativa `pending` sem notícia há mais de 10 s (no máximo 1 leitura a cada 10 s por referência) | `checkoutStatusReader` em `src/lib/checkout/status.ts` |
| Novo pagamento do mesmo carrinho | Antes de cobrar de novo | `settlePreviousAttempts` em `src/payments/mercadopago/initiate/previousAttempts.ts` |
| Pagamento anterior | A tela pergunta depois do 503 `conferindo_anterior`; só o aprovado lido (no máximo 1 leitura a cada 10 s por carrinho) | `checkPreviousAttempts` em `src/payments/mercadopago/initiate/previousAttempts.ts`, pela rota `/checkout/anterior` |
| Cancelamento de Pix | A resposta do cancelamento é aplicada; o Pix pago no mesmo instante vira pedido | `cancelPix`, chamado pelo `initiate` (também em `cancelPurchasedPix`), por `/checkout/pix-aberto`, pela fila e pela conferência periódica |
| Cancelamento do desafio do 3DS | Um pagamento novo do mesmo carrinho cancela antes o desafio aberto; concluído no meio, vira pedido | `cancelChallenge` em `src/payments/mercadopago/initiate/previousAttempts.ts` |
| Outros Pix do carrinho pago | A fila lê o outro Pix e ele já mudou (pago, vencido, em análise) | `cancelOtherPix` em `src/payments/mercadopago/otherPix.ts` |
| Busca pela referência | A criação não teve resposta e não há id gravado | `recoverByReference` dentro de `settlePayment`; e a busca de `settleByReference` (`src/payments/mercadopago/byReference.ts`, do estado da compra e da conferência) e de `settlePreviousAttempts` e `checkPreviousAttempts` (`settleFound`) |
| Conferência periódica | A cada 10 min, pela [fila](fila-e-avisos.md#conferência-periódica) | `runPaymentCheck` em `src/payments/jobs/paymentCheck.ts` |

## O pagamento anterior (`/checkout/anterior`)

Depois do 503 `conferindo_anterior`, a tela pergunta à rota `POST /checkout/anterior` (`src/app/(app)/checkout/anterior/route.ts`, P-1112, D-0015) se pode pagar. Ela nunca cobra nem cancela Pix; grava só o que o Mercado Pago confirma. Olha as mesmas tentativas que o pagamento confere antes de cobrar (`previousAttemptsOf`: as abertas, as encerradas há pouco e as com dinheiro sem pedido) e as lê no Mercado Pago com a mesma leitura do `settlePreviousAttempts` (`checkPreviousAttempts`, em `src/payments/mercadopago/initiate/previousAttempts.ts`; sem resposta, a busca pela referência). O aprovado vira pedido só pelo `settlePayment` (nenhum caminho novo de criar pedido; o evento do histórico com a origem `estado`); da tentativa com dinheiro sem pedido, grava a devolução (o detalhe; a pendente fecha), a contestação e a que voltou a aprovada, as duas com aviso ao dono; o resto da leitura não grava nada (o próximo "Pagar" a aplica). Responde:

| Resposta | Quando |
| --- | --- |
| `{ estado: 'comprado', reference }` | O carrinho já foi comprado (ou um aprovado virou pedido agora, ou o aviso do MP o comprou durante a leitura, também antes da leitura das tentativas): a referência da tentativa que o comprou (`purchaseReference`, `src/lib/checkout/purchase.ts`), e a tela vai à Confirmação dela |
| `{ estado: 'conferindo' }` | Ainda há tentativa desta compra que pode cobrar (sem resposta há menos de 2 min, sendo liquidada, em análise, mais de 30 encerradas, cartão pendente sem o desafio do 3DS aberto, achada pela busca ainda cobrando), ou um aprovado sem pedido aqui (também a tentativa marcada que o Mercado Pago não confirma reembolsada inteira nem contestada), e na dúvida (leitura ou busca que falhou, aprovado que não foi aplicado, aprovado achado pela busca que não pôde ser lido ou aplicado, leitura sem a referência da tentativa que ainda pode cobrar, Pix pendente achado só pela busca cuja leitura falhou, aponta outra referência ou já não está pendente, tentativa sem referência): são os casos em que o "Pagar" devolve o mesmo 503, e `livre` mandaria a cliente a uma volta sem fim; a tela segue perguntando |
| `{ estado: 'livre' }` | O resto. O Pix pendente (também o achado só pela busca, lido e confirmado pendente desta tentativa pela mesma leitura do "Pagar", `readFoundPix`) e o desafio aberto, o "Pagar" cancela antes de cobrar |

No Mercado Pago, no máximo 1 leitura a cada 10 s por carrinho, para todos os servidores e abas (`previousRead` em `LIMITS`, a tabela dos limites; `firstInSeconds` em `src/lib/rateLimit/index.ts`). Na vez de outra leitura, responde só pelo banco: sem tentativa a conferir, `livre`; com ela, `conferindo`. As falhas vão ao log só com ids. Sem login, 401, e a tela pede para entrar. Acesso, limite por IP e erros: [rotas e API](../../05-backend/rotas-e-api.md). A tela: [Pagamento](../../04-frontend/telas/checkout-pagamento.md#pagamento-anterior-não-confirmado).

### Dinheiro sem pedido barra a cobrança nova

Enquanto o carrinho tem uma tentativa com marca de dinheiro (`isUnsettledMoney` em `src/lib/checkout/purchase.ts`), nada novo é cobrado nele. Na prática a conta fica sem comprar: a loja reabre sempre o carrinho aberto dela.

| Onde | O que acontece |
| --- | --- |
| "Pagar" ou "Gerar código Pix" | Lê no Mercado Pago cada tentativa marcada, todas juntas com as outras leituras. Só o reembolso inteiro ou a contestação do pagamento único, com a referência dela, libera (`releasedOf`); aprovada, estornada em parte, contestação numa situação que a loja não conhece, busca vazia ou leitura que falhou → 503 `conferindo_anterior`, sem cancelar os outros Pix |
| Criação da tentativa | Com o carrinho travado, a marca que chegou depois da conferência também barra, e a liberada que o MP voltou a aprovar nesse meio (`createAttempt`) |
| `/checkout/anterior` | `conferindo`; reembolsada ou contestada, `livre` |
| `/checkout/pix-aberto` e `/checkout/estado` | O QR de outro Pix do carrinho não aparece (`moneyOnHold`, só pelo banco); ele não é cancelado |

- **Como acaba:** sozinho, quando o Mercado Pago confirma o reembolso inteiro, ou quando a loja liga o pagamento ao [pedido que o dono preencheu](#o-campo-pedido-da-tentativa): aí o carrinho fica comprado. Também quando a cliente contesta o pagamento no cartão: o dinheiro está em disputa, e ela volta a poder comprar.
- **Mais de um pagamento na mesma referência** (só na de `valor diferente` sem o id gravado, que a busca acha): só o reembolso do valor inteiro de cada um libera, com a situação e o detalhe `refunded`. Contestação, estorno parcial e resposta incompleta barram. O recusado e o cancelado, que nunca cobraram, não contam nem liberam sozinhos (`allGaveBack`, D-0089). A contestação libera só o pagamento único.
- **Outro pagamento na mesma referência**, com o valor certo, não muda a tentativa que já tem dinheiro sem pedido, senão a loja deixaria de ler e de avisar do primeiro. Só entra o aprovado inteiro que ainda vira o pedido, com a tentativa `pending` ou `failed` (`recoverByReference`).
- **Se a loja ganha a disputa** e o Mercado Pago volta a aprovar, o detalhe da aprovação é gravado de novo: a cobrança nova volta a ser barrada e o dono recebe outra vez o aviso de dinheiro sem pedido, uma vez (`markAttempt`: a última leitura no histórico era a devolução ou a disputa). Quem percebe: o aviso do Mercado Pago, o "Pagar" ou a conferência periódica (120 dias). A disputa ganha que segue `charged_back` só avisa o andamento: a documentação do Mercado Pago se contradiz sobre qual detalhe é a vitória.
- **Antes da marca:** o "Pagar" lê também as tentativas vencidas ou canceladas nas últimas 24 h (`RECENTLY_CLOSED_MS`) e as fechadas como estornadas, em qualquer idade, em lotes de 10. Mais de 30 no mesmo carrinho (`MAX_CLOSED_READS`): nenhuma delas é lida e nada novo é cobrado, 503 `conferindo_anterior` até as vencidas e canceladas passarem das 24 h (a estornada conta em qualquer idade). As abertas com o id do pagamento e as com dinheiro sem pedido seguem lidas, e a paga vira pedido; a aberta sem o id, o "Pagar" não busca: fica para a rota `/checkout/anterior` e a conferência periódica (D-0090). Aprovada lá: ganha a marca, avisa o dono e barra. Em análise lá (pode virar paga), numa situação que a loja não conhece ou leitura que falhou: não cobra (503). O resto não muda nada.
- **O reembolso lido aqui** grava só o detalhe na tentativa, sem aviso: foi o dono que o fez. A contestação lida aqui avisa (`estorno-sem-pedido`). Se outra leitura mudou o detalhe no meio, ou a gravação falhou, não libera (503).

### O campo "Pedido" da tentativa

O dono pode preenchê-lo à mão no painel, para dizer à loja que um pagamento sem pedido já tem um (D-0099). Não é obrigatório: a compra normal se preenche sozinha, e o reembolso inteiro no Mercado Pago libera a cliente.

**Preencher o campo nunca libera cobrança nova.** A loja lê o Mercado Pago antes de cobrar, em qualquer idade e situação da tentativa (`mustBeReleased` em `src/lib/checkout/purchase.ts`), no Pix e no cartão:

| Lido no Mercado Pago | O que acontece |
| --- | --- |
| Aprovado, e o pedido é o deste pagamento | A tentativa fica paga com ele e o carrinho, comprado, na mesma transação (`approveFilled` em `settle.ts`). A cliente vê o pedido; nenhum outro nasce, o estoque não baixa, e o dono recebe o aviso `aprovado-com-pedido` |
| Aprovado, e o pedido não é o deste pagamento | Nada é ligado, a cliente não vê o pedido ("Estamos conferindo seu pagamento"), a cobrança nova é barrada (503), a marca de dinheiro fica e o dono recebe o aviso `pedido-nao-confere`, um por pedido preenchido |
| Ainda pode ser aprovado, ou numa situação que a loja não conhece | Barra. Em análise há mais de 24 h no Pix ou 48 h no cartão, o dono é avisado, também com a tentativa já encerrada |
| Sem resposta, ou leitura que falhou | Barra |
| Recusado, cancelado, Pix vencido ou nada no Mercado Pago depois da espera | Libera, se a tentativa não tem marca de dinheiro |
| Reembolsado inteiro, ou contestado (pagamento único) | Libera; o pedido, se é o deste pagamento, ganha a marca |

- **"O pedido deste pagamento"** (`orderOfPayment`): da mesma cliente, do mesmo valor, que ainda vale (nem cancelado, nem devolvido, nem contestado, a menos que a marca seja deste mesmo pagamento, que voltou a ser aprovado) e que nenhum outro pagamento já pagou. O carrinho também não pode ter sido pago por outro. A conferência se repete com o pedido travado, na transação da ligação (`paidByAnother`). Sem isso, nem o estorno mexe nele.
- **O dono usou o outro lado**, o campo "Transações" do pedido: vale a mesma regra. Se o pedido não é o deste pagamento, ele fica de fora, e nasce o certo.
- **Ligado**, o pedido passa a apontar a tentativa: é por ela que "Meus pedidos" mostra a forma e o total pago.
- **O campo mudou bem na hora de ligar:** nada é ligado nem cobrado (503), e a leitura seguinte decide (`afterLostLink`).
- **Quem percebe:** o aviso do Mercado Pago, o "Pagar", a tela que confere o pagamento anterior e a conferência periódica (120 dias). Agir na hora em que o dono salva, e acertar o estoque: etapa 15 (P-1508).
- **A tela do painel aberta antes da aprovação e salva depois** (`keepAttemptMarks` em `src/payments/mercadopago/keepAttemptMarks.ts`): a marca e os dados do Mercado Pago ficam os do banco. Mudar a situação ou o pedido de uma tentativa já paga é recusado, com o motivo na tela; a marcada como paga à mão, sem o carrinho comprado, ainda pode voltar atrás. Se a gravação vier por outro caminho, o carrinho já comprado barra a cobrança, e a leitura seguinte devolve o pedido, sem aviso.
- **Preenchido entre a conferência e a criação da cobrança:** a criação, com o carrinho travado, barra.

Busca vazia depois de 2 min (`PREVIOUS_ATTEMPT_GRACE_MS`) fecha a tentativa como `failed` com o motivo `nao_encontrado_no_mp` (`closeNotFound`), nunca como recusa, e gera alerta no log.

## A liquidação de um aprovado

`approve` em `src/payments/mercadopago/settle.ts`, numa transação de banco:

1. O valor pago bate com a tentativa (`amountMatches`); senão, nenhum pedido nasce: a tentativa ganha a marca `valor diferente`, o dono é avisado e vai erro ao log.
2. Toma a tentativa: `pending` ou `failed` sem pedido vira `processing`. O segundo aviso não passa.
3. Trava o carrinho (`lockCart`) e o compra inteiro (`settleCart`, D-0049). O que ele tem além da foto da tentativa (o que entrou depois) vai para um carrinho novo da mesma conta.
4. Baixa o estoque item a item, sem nunca ficar negativo, na ordem (coleção, id) para não travar o Postgres (`takeStock`, pela `incStock` de `src/lib/stock/stockWrite.ts`, que leva o número também à última versão do item). Depois do commit, a vitrine, a home e o catálogo são revalidados (`revalidateStock`, P-1406; fora de um pedido do Next, fica para a próxima chamada da fila pela rota, `revalidatePendingStock`, P-1193: [cache](../cache.md)).
5. Cria o pedido com os itens (nome, variação e preço da compra), a entrega, o frete e o contato da tentativa, e um código sorteado que a cliente vê (`code`, único; na colisão rara a liquidação é desfeita e o reenvio do MP sorteia outro), fecha a tentativa como `succeeded` e enfileira a tarefa `outrosPix` (carrinho e tentativa paga), tudo na mesma transação: com o pedido, a tarefa existe; sem ele, não. O pagamento em dobro não enfileira: a compra que vale já enfileirou a do carrinho.
6. A fila do pagamento roda a tarefa e cancela no Mercado Pago os outros Pix abertos do carrinho. O webhook, o estado da compra e o pagamento anterior não esperam por ela: respondem e a adiantam depois da resposta. Falha nela nunca desfaz o pedido. Os casos: [outros Pix do carrinho pago](fila-e-avisos.md#outros-pix-do-carrinho-pago).

| Caso | O que acontece | Marca no pedido |
| --- | --- | --- |
| Faltou estoque, ou a variação da compra foi apagada de vez antes da aprovação (o retrato do item tem o nome dela, `variantTitle`) | Desfaz as baixas daquele pedido; o estoque do produto não paga pela variação | `STOCK_ISSUE` (`sem estoque — reembolsar`) |
| Carrinho já comprado (outro pagamento dele virou pedido antes) | Não mexe em carrinho nem em estoque | `DOUBLE_PAYMENT` (`pagamento em dobro — reembolsar`) |

As marcas ficam em `src/lib/orderIssue.ts` e aparecem no topo do pedido no painel (`src/components/admin/StockIssueAlert.tsx`). Os dois casos vão ao log no nível erro, com texto fixo (P-1139), e ao dono por e-mail ([aviso ao dono](fila-e-avisos.md#aviso-ao-dono-por-e-mail)). O reembolso é manual até a etapa 15.

## Estorno e contestação

O Mercado Pago estorna (tudo ou parte) ou contesta um pagamento depois do pedido; o aviso chega pelo mesmo webhook e é lido na API, como sempre (D-0038). `applyIssue` em `src/payments/mercadopago/settle.ts`:

| Lido no MP | Tentativa | O que acontece |
| --- | --- | --- |
| `refunded`, aprovado com `partially_refunded`, `charged_back` | Com pedido: paga, ou com o "Pedido" que o dono preencheu, se é o deste pagamento | Marca no pedido (`paymentIssue`: `estornado`, `estorno parcial`, `contestado`, de `PAYMENT_ISSUES`), o detalhe na tentativa com o evento do histórico, e o alerta no log (nível erro). A tentativa segue `succeeded` (a pendente com o "Pedido" preenchido fecha como `refunded`; a aprovada com parte do valor devolvida é antes ligada ao pedido); o estoque não volta sozinho. A mesma leitura de novo não grava nada; o estorno parcial lido depois do total também não |
| `refunded` ou `charged_back` | Pendente | Fecha como `refunded`, sem pedido (P-1505). O estorno, sem alerta nem aviso; a contestação, com o alerta no log e o aviso ao dono (`estorno-sem-pedido`) |
| Aprovado com estorno parcial | Pendente | Nunca vira pedido cheio: fica pendente, com a marca `aprovado sem pedido`, o detalhe gravado, o alerta e o aviso `estorno-sem-pedido` |
| Qualquer um | Fechada sem pedido | O status não muda. A aprovada com estorno parcial ganha a marca `aprovado sem pedido`. O detalhe novo é gravado na tentativa, com o evento do histórico, e o dono é avisado (`estorno-sem-pedido`), uma vez por detalhe novo. |
| Aprovado de novo (a contestação que se resolveu) | Fechada como `refunded`, sem pedido | Não vira pedido: a marca `aprovado sem pedido`, o alerta e o aviso ao dono, uma vez. Com o pedido preenchido pelo dono no painel: [o campo "Pedido"](#o-campo-pedido-da-tentativa) |

**Reembolso inteiro** é só a order `refunded` sem nenhuma marca de parcial. Todo o resto é "aprovado com estorno parcial" (`refundedInPart` em `src/payments/mercadopago/orderMapping.ts`): o dinheiro que sobrou segue com a loja, o alerta fica no painel e nenhum outro Pix nem cartão sai para o mesmo carrinho. As formas em que o Mercado Pago o diz: [Mercado Pago](../../06-integracoes/mercado-pago.md#reembolso-parcial-e-inteiro).

A marca aparece no topo do pedido no painel (`src/components/admin/PaymentIssueAlert.tsx`), e o dono recebe o [aviso por e-mail](fila-e-avisos.md#aviso-ao-dono-por-e-mail) uma vez por leitura nova; a Confirmação do checkout ainda mostra "pago"; Meus pedidos e a tela do pedido mostram a situação ("Pagamento devolvido", "Parte do pagamento devolvida", "Pagamento contestado").

## Situação do pedido para a cliente

A cliente nunca recebe as marcas (`stockIssue`, `paymentIssue`). A situação que as telas mostram sai de uma regra só, no servidor: `orderSituation` em `src/lib/order/situation.ts`. Os textos (`SITUATION_LABELS`, D-0056) estão em [pedidos](../../04-frontend/telas/pedidos.md). Da mais forte para a mais fraca:

| Situação | Botão de desistir |
| --- | --- |
| 1. Dinheiro devolvido inteiro | Não |
| 2. Contestação e estorno parcial | Não; no lugar, o contato da loja |
| 3. Problema interno ("Em análise pela loja", D-0055) | Não |
| 4. Desistência já pedida | Não |
| 5. Cancelado | Não |
| 6. Pago ou concluído | Sim |

### Leitura dos pedidos da conta

Meus pedidos, Minha conta e a tela do pedido leem por uma porta só, no servidor: `listMyOrders` e `getMyOrder` em `src/lib/order/read.ts` (a desistência grava pela função dela, com o mesmo filtro pela conta, na próxima seção).

- Filtram sempre pela conta, leem só os campos que a tela usa e devolvem o dado pronto.
- O dado: a situação; o retrato da compra; a entrega sem CPF nem telefone; a forma, as parcelas e o total pago da tentativa do pedido.
- Os valores seguem a mesma regra da Confirmação (`orderAmountsOf` em `src/lib/order/amounts.ts`, P-1117). O total pago, com os juros do parcelamento quando houve, vem de `paidTotalOf`, também no cartão de Meus pedidos e no resumo da Confirmação.
- O endereço do pedido é o código (`orderRefOf` em `src/lib/order/ref.ts`). O id do banco só abre pedido sem código (anterior ao código, só nos bancos de dev), e só nesse caso é o id que a cliente vê.
- Pedido de outra conta é o mesmo `null` (404) de um que não existe; erro do banco sobe, e a tela mostra erro (P-1303, P-1315).

A Confirmação mostra o mesmo código (`pedido` do estado da compra) e a variação gravada de cada item.

## Desistência da compra pela loja

A cliente desiste pela própria loja, na tela do pedido (P-1185; Decreto 7.962/2013, art. 5º, §§ 1º e 4º), do pedido inteiro, com o motivo opcional (D-0055). O botão aparece quando a situação deixa (`canWithdraw`: pago ou concluído, sem estorno, contestação, problema interno nem desistência); o prazo da lei (7 dias do recebimento) o dono confere, porque a loja não grava a data da entrega. Com estorno parcial ou contestação, a tela mostra o contato da loja no lugar do botão.

A rota `POST /conta/desistencia` ([rotas e API](../../05-backend/rotas-e-api.md)) chama `requestWithdrawal` (`src/lib/order/withdrawal.ts`), que numa transação:

1. grava `withdrawalRequestedAt` (a data e a hora do servidor) e `withdrawalReason` numa instrução só, com a mesma regra do botão escrita como condição do banco: dois cliques gravam uma desistência só, e um estorno gravado antes (mesmo no mesmo instante: o Postgres confere a linha de novo depois da trava) a barra. O teste compara as duas regras em toda combinação;
2. põe na fila o aviso ao dono (`desistencia`) e a confirmação por e-mail à cliente (`confirmarDesistencia`), que levam só o número do pedido. Se a fila falha, nada é gravado.

- **Repetir** devolve a mesma confirmação, sem e-mail novo, também depois de um estorno.
- **O e-mail à cliente** vai ao endereço da conta, lido na hora do envio, com o código, a data e a hora (horário de Brasília) e o link do pedido; nem o assunto nem o texto levam o nome dos produtos (LGPD, art. 5º, II).
- **Um estorno que chega depois** não apaga a desistência (cada gravação muda só as suas colunas), e a situação passa a mostrar o estorno, com a confirmação da desistência ainda à vista.
- **Salvar o pedido no painel** também não a apaga: o `keepServerMarks` trava a linha e lê de novo as marcas do servidor antes de gravar.
- **A promessa de devolver o valor com o frete** vale dentro dos 7 dias do recebimento (o texto da tela e do e-mail diz assim).
- **O estoque** não volta sozinho, e o reembolso é no painel do Mercado Pago até a etapa 15 (D-0038).

## Proteções contra cobrança em dobro

| Proteção | Onde |
| --- | --- |
| A tentativa pendente é a marca de "em andamento"; nenhuma tentativa nova depois de `ATTEMPT_CUTOFF_MS` da chegada do pedido | `createAttempt`, `src/lib/checkout/deadline.ts` |
| Carrinho travado ao criar a tentativa e ao liquidar | `lockCart` em `src/collections/Carts/lockCart.ts` |
| Dinheiro recebido sem pedido barra a cobrança nova até o reembolso inteiro; o "Pedido" preenchido à mão não libera | `settlePreviousAttempts`, `createAttempt`, `moneyOnHold`, `mustBeReleased` |
| Tentativas anteriores resolvidas antes de cobrar de novo; Pix aberto cancelado, também o que só a busca achou (a resposta da criação se perdeu: lido antes; leitura que falha ou não confirma → 503) | `settlePreviousAttempts`, `cancelPix` |
| Pago um pagamento do carrinho, os outros Pix abertos dele cancelados pela fila, que tenta de novo se falhar | `cancelOtherPix` em `src/payments/mercadopago/otherPix.ts`, tarefa `outrosPix` em `src/payments/jobs/otherPixTask.ts` ([fila](fila-e-avisos.md#outros-pix-do-carrinho-pago)) |
| Pix criado num carrinho comprado durante a criação: cancelado, 409 sem QR; se ficar aberto, a fila tenta de novo | `cancelPurchasedPix` em `src/payments/mercadopago/initiate/purchasedPix.ts` |
| Chave de idempotência = referência da tentativa | `createPayment` em `src/payments/mercadopago/client.ts` |
| Carrinho comprado de uma vez só, com a tentativa paga (D-0049) | `settleCart` em `src/payments/mercadopago/settle.ts` |
| Edição do carrinho travada durante a liquidação; carrinho comprado não aceita edição nem outra escrita pela API (`PATCH`), e os itens só mudam pelas rotas travadas | `lockCartEdits` em `src/collections/Carts/lockCartEdits.ts`, `guardCartUpdate.ts` |
| Carrinho com tentativa não se apaga nem se junta à conta no login | `refuseDeleteWithTransactions`, `mergeGuestCart` |
| Pix reaberto só com a mesma impressão do checkout e o frete que a tela mostra (`shippingHolds`); mudou, o Pix antigo é cancelado na hora (pela fila, se o código ainda está sendo gerado) | `checkoutFingerprint` em `src/lib/checkout/fingerprint.ts`, rota `/checkout/pix-aberto` |
| "Conferir" da tela depois de um "Pagar" sem resposta | Rota `/checkout/tentativa` |

**O frete do Pix reaberto.** Enquanto a tela mostra o mesmo frete, o Pix reaberto vale o frete gravado quando foi gerado, sem recotar: a loja absorve a diferença (D-0042). Se a cliente recota e o frete da tela muda (serviço, valor ou prazo máximo maior), o Pix é cancelado e nasce outro (`shippingHolds`).

## Prazos

Os que a cliente sente na tela (resposta do pagamento, "Conferir", Pix sendo gerado) estão em [Prazos da tela](../../04-frontend/telas/checkout-pagamento.md#prazos-da-tela).

| Prazo | Valor | Onde |
| --- | --- | --- |
| Tempo máximo da rota na hospedagem | 300 s na `/api` (o `initiate` e a fila); 120 s nas rotas do checkout e da conta. O `next start` ignora; a hospedagem lê do build (P-1140, P-2303) | `maxDuration` em `src/app/(payload)/api/[...slug]/route.ts` e nas rotas de `src/app/(app)/checkout/` e `src/app/(app)/conta/`; `tests/int/max-duration.int.spec.ts` |
| Último momento para criar a tentativa, contado da chegada do pedido (marcada pelo envelope, `markArrival` em `src/payments/mercadopago/initiateGuard.ts`, antes de ler o corpo) | 90 s | `ATTEMPT_CUTOFF_MS` |
| Criar order (3 chamadas de 7 s) | até 25 s | `CREATE_BUDGET_MS` em `src/payments/mercadopago/client.ts` |
| Ler ou buscar order | até 21 s | `READ_BUDGET_MS` |
| Cancelar order | até 10 s | `CANCEL_BUDGET_MS` |
| Conferir a conta do Mercado Pago (loja no ar, só no 1º pagamento de cada servidor); quanto vale a falha | até 8 s; 1 min | `ACCOUNT_BUDGET_MS` em `src/payments/mercadopago/client.ts`, `ACCOUNT_RETRY_MS` em `src/payments/mercadopago/account.ts` |
| Anti-robô | 5 s | `TIMEOUT_MS` em `src/lib/turnstile.ts` |
| Cotação do frete | 8 s (Melhor Envio), 4 s (ViaCEP) | `src/lib/shipping/melhorEnvio.ts`, `src/lib/shipping/viaCep.ts` |
| Espera por notícia de uma tentativa sem id | 2 min | `PREVIOUS_ATTEMPT_GRACE_MS` em `src/payments/mercadopago/settle.ts` |
| Folga depois da validade do Pix (o servidor e o Pagamento, que confere o código vencido por ela) | 2 min | `PIX_EXPIRY_MARGIN_MS` em `src/lib/payment.ts` |
| Validade do Pix | 60 min | `PAYMENT.pixExpirationMinutes` em `src/lib/payment.ts` |
| Desafio do 3DS (o Mercado Pago o vence); a tela o confere por mais 1 min | 40 min | `CHALLENGE_MINUTES` em `src/lib/checkout/challenge.ts`, `CHALLENGE_WAIT_MS` em `src/components/Checkout/CardPanel.tsx` |
| Conferência periódica: intervalo; idade mínima da tentativa com id; da sem id | 10 min; 10 min; 60 min + folga | `CHECK_EVERY_MS`, `CHECK_AFTER_MS`, `CHECK_UNANSWERED_AFTER_MS` em `src/payments/jobs/paymentCheck.ts` |
| Conferência periódica: até quando relê a fechada; a estornada; a paga | 7 dias; 120 dias; 120 dias | `RECHECK_CLOSED_MS`, `RECHECK_REFUNDED_MS`, `RECHECK_PAID_MS` |
| Cartão em análise até virar "análise longa" | 48 h | `LONG_REVIEW_MS` |
| Pix em análise até virar "análise longa" e o aviso ao dono | 24 h | `PIX_LONG_REVIEW_MS` |
| Tarefa da fila presa até ser solta | 15 min | `STUCK_AFTER_MS` em `src/payments/jobs/stuckJobs.ts` |
| Janela da assinatura do webhook | 5 min | `TOLERANCE_SECONDS` em `src/payments/mercadopago/webhook.ts` |

## O que falta

- Reembolso pela loja: etapa 15 em [pendências](../../02-planejamento/pendencias.md).
- E-mail do pedido à cliente: etapa 12.
- Conta real do Mercado Pago (3DS, parcelas, webhook): [lançamento](../../02-planejamento/lancamento.md).
