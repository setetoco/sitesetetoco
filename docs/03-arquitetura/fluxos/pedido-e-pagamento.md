# Fluxo: pedido e pagamento

> Objetivo: mostrar como uma compra vira cobrança no Mercado Pago e depois pedido. · Ler antes de: mexer em qualquer arquivo de pagamento (lista abaixo), no checkout ou no carrinho. · Fonte de verdade de: o desenho do fluxo; a regra de verdade é o código citado.
> Conferido contra o código em: 2027-01-02, commit 75e893d.

## Regras que nunca mudam

1. O valor é sempre recalculado no servidor, a partir do banco: produtos em `cartCharge` (`src/payments/mercadopago/amount.ts`), frete em `shippingForCharge` (`src/lib/checkout/shippingCharge.ts`), total em `chargeFor`.
2. O pedido só nasce no servidor, de um pagamento lido na API do Mercado Pago (`settlePayment` em `src/payments/mercadopago/settle.ts`). O corpo do webhook nunca vale como prova.
3. O navegador nunca confirma pagamento: o `confirmOrder` do adaptador lança `PaymentError` 409 (`mercadoPagoAdapter` em `src/payments/mercadopago/adapter.ts`), e o endpoint do plugin responde 500 "Error confirming order.". Nenhum pedido nasce por ali.
4. Na dúvida, não cobra: o servidor responde 409 ou 503 (ou 502 `confirmando`, no cartão já enviado ao Mercado Pago) e a tela espera, em vez de cobrar de novo.
5. Nenhum dado do cliente (CPF, e-mail, telefone, endereço, a referência da tentativa) vai para log. O teste `tests/int/checkout-secrets.int.spec.ts` trava isso em `src/payments/mercadopago/`, `src/lib/checkout/` e `src/app/(app)/checkout/`; a fila (`src/payments/jobs/`) e o teto de recusas ficam fora dessa trava, a que procura o dado pelo nome; neles vale só a do erro cru, a parte do mesmo teste que cobra `safeErrorFields` e `failedFields` (P-2097). Falha do banco na edição dos itens do carrinho, que lê o segredo dele, sobe como erro limpo (`cleanError` em `src/lib/safeErrorFields.ts`), como em toda rota da `/api` (`cleanRestErrors` em `src/lib/http/cleanRestErrors.ts`); a da junção do login responde 503 e vai ao log só com o nome e o código (`safeErrorFields`); e a do webhook ao liquidar vai ao log só com o id, o nome e o código (`tests/int/payment-clean-logs.int.spec.ts`, P-1120). Ao navegador, a recusa do cartão vai só como categoria (`recusa`), nunca o `status_detail` cru (P-1132).

6. O que decide cobrança nunca é mudado à mão (D-0100): a situação da tentativa, o pedido ligado a ela e o carrinho comprado só mudam pela loja, com o que ela lê no Mercado Pago. Vale no painel e na API ([o que o dono muda](#o-que-o-dono-muda-à-mão)).

## Arquivos do pagamento

Mexer em qualquer um destes é mudança de pagamento, com as revisões do [Pronto](../../07-qualidade/pronto.md), "Revisões". A regra `.claude/rules/pagamento.md` entra sozinha ao abrir um deles.

| Arquivo | Papel |
| --- | --- |
| `src/payments/mercadopago/adapter.ts`, `src/payments/mercadopago/adapterClient.ts` | Liga o Mercado Pago ao plugin de e-commerce, no servidor e no navegador (que só inicia o pagamento) |
| `src/payments/mercadopago/initiatePayment.ts` | `POST /api/payments/mercadopago/initiate`: a ordem dos passos, a cobrança e a resposta |
| `src/payments/mercadopago/initiate/` | Partes do `initiate`: entrada (`input.ts`), conta e criação da tentativa (`attempt.ts`), tentativas anteriores e cancelamento de Pix (`previousAttempts.ts`), corpo da order no Mercado Pago (`orderBody.ts`), o Pix criado num carrinho comprado durante a criação (`purchasedPix.ts`), as peças da resposta (`response.ts`). A regra de "o MP recusou e nada foi cobrado" (`mercadoPagoRejected`) fica no `client.ts`, junto do contrato do `createPayment` |
| `src/payments/mercadopago/settle.ts` | Liquida: aprovado vira pedido; recusado ou vencido fecha a tentativa |
| `src/payments/mercadopago/otherPix.ts` | Depois de qualquer liquidação que cria pedido, cancela no Mercado Pago os outros Pix abertos do carrinho; também o Pix ainda sem código de um checkout que mudou ([fila e avisos](fila-e-avisos.md#outros-pix-do-carrinho-pago)) |
| `src/payments/jobs/` | Fila do pagamento: outros Pix, avisos ao dono, confirmação da desistência, alerta de fraude (`fraudAlert.ts`), contestação (`chargebackNotice.ts`), conferência periódica e limpeza dos limites; a soltura das tarefas presas (`stuckJobs.ts`); a contagem das tentativas e o nível do log de cada uma (`tries.ts`). Fluxo: [fila e avisos](fila-e-avisos.md) |
| `src/payments/mercadopago/byReference.ts` | Tentativa sem id do pagamento: busca no Mercado Pago pela referência (estado da compra e conferência periódica) |
| `src/payments/mercadopago/history.ts`, `src/collections/PaymentEvents.ts` | Histórico do pagamento: um evento por mudança da tentativa, e a coleção `paymentEvents` |
| `src/payments/mercadopago/webhook.ts` | `POST /api/payments/mercadopago/webhooks` |
| `src/payments/mercadopago/notice.ts`, `src/payments/mercadopago/orderNotice.ts` | O que o aviso pede: o tipo e os números (o `ORD…` do endereço, que é o assinado, vale antes do do corpo) e a leitura da order avisada, aplicada à tentativa, pelo webhook e pela fila |
| `src/payments/mercadopago/disputes.ts` | As leituras fora da API de Orders: o pagamento do alerta de fraude e o caso da contestação, com o resultado do caso (`outcomeOf`) |
| `src/payments/mercadopago/client.ts`, `src/payments/mercadopago/orderMapping.ts` | Cliente da API de Orders e a tradução de/para ela |
| `src/payments/mercadopago/account.ts`, `src/payments/mercadopago/unavailable.ts` | Na loja no ar, confere a conta dona do token antes de cobrar; o 503 do pagamento indisponível |
| `src/payments/mercadopago/amount.ts` | Valor dos produtos e do total |
| `src/payments/mercadopago/initiateGuard.ts` | Login, um limite antes do corpo (sem login, o contador de fora do `paymentPix`; com login, o geral `api`) e teto de 16 KB no corpo do `initiate` |
| `src/lib/rateLimit/cardRefusals.ts` | Teto de recusas do cartão |
| `src/lib/checkout/` | Contrato da tela, frete cobrado, estado da compra, impressão do checkout, prazos, a validade do pagamento pendente (`pendingValidity.ts`, P-1113: o frete de antes diante do mais novo, no `shippingForCharge` e no Pix aberto; a escolha da Entrega do clique, nas respostas do "Pagar") |
| `src/lib/payment.ts` | Desconto do Pix, parcelas, validade do Pix |
| `src/app/(app)/checkout/` | As páginas do checkout (Entrega, Pagamento, Confirmação) e as rotas `estado`, `pix-aberto`, `tentativa` e `anterior` |
| `src/plugins/index.ts` | Campos e hooks das coleções `carts`, `transactions` e `orders` |
| `src/lib/order/ownerEdits.ts`, `src/lib/order/checkDeliveryEdit.ts`, `src/lib/order/releaseFraudAlert.ts` | O que o dono muda à mão no pedido (D-0100), a conferência do endereço corrigido e a liberação do alerta de fraude |
| `src/collections/Carts/` | Trava, segredo e guardas do carrinho |
| `src/fields/cartServerFields.ts`, `src/fields/checkoutData.ts` | Quem grava a dona e a data da compra do carrinho; contato, entrega e frete do pedido e da tentativa |
| `src/lib/productPrice.ts`, `src/lib/orderIssue.ts` | Preço que pode ser vendido; as marcas de problema do pedido e da tentativa |
| `src/lib/cart/rules.ts`, `src/lib/cart/itemUnits.ts` | O preço unitário que é cobrado (`forSaleUnitCents`); as unidades de cada item, que comparam o carrinho com a cobrança (`unitsByItem`) |
| `src/lib/stock/stockWrite.ts` | A baixa de estoque da venda |
| `src/lib/order/keepServerMarks.ts`, `src/lib/order/withdrawal.ts` | As marcas de problema, que salvar o pedido não apaga; a desistência, que usa a fila do pagamento |
| `src/fields/itemSnapshot.ts`, `src/fields/checkoutClick.ts` | O nome e o preço gravados na compra; o código do clique da tentativa |
| `src/components/Checkout/` | As telas da Entrega, do Pagamento e da Confirmação |
| `patches/@payloadcms__plugin-ecommerce@3.97.0.patch` | O segredo do convidado no cabeçalho e o `refreshCart` dele ([dependências](../../09-engenharia/dependencias.md), "Patch") |

## Caminho do cliente

```mermaid
flowchart LR
  carrinho[/carrinho/] --> entrega[/checkout/entrega/]
  entrega --> pagamento[/checkout/pagamento/]
  pagamento -->|cartão aprovado ou em análise, ou Pix pago| confirmacao["/checkout/confirmacao/[ref]"]
  pagamento -->|Pix gerado| qr[QR na tela, esperando]
  qr -->|pago| confirmacao
```

A tela acompanha a tentativa pela referência (`GET /checkout/estado?ref=`) até ela fechar.

## Iniciar o pagamento

`initiatePayment` em `src/payments/mercadopago/initiatePayment.ts`, em ordem. Antes dele, o guarda (`initiateGuard.ts`): login, um limite e o teto do corpo. Os limites da cliente contam só depois do login (P-2078): o pedido sem conta gasta só o contador de fora do `paymentPix`; o com login, antes de ler o corpo, o limite geral `api`.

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
  S->>DB: limite por IP do meio (paymentPix ou paymentCard), senão 429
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

Quem paga é a cliente logada, com o carrinho da conta dela (compra só com conta, D-0036): a tentativa grava a conta (`customer`), e o `payer.email` é o da conta, lido do login (o pedido não grava e-mail: ele aponta para a conta); a impressão digital do checkout não leva o e-mail (o carrinho já é da conta: a conta que troca de e-mail reabre o mesmo Pix, P-1171); a tela não manda e-mail no corpo, e um `customerEmail` que venha nele não conta. As rotas `/checkout/pix-aberto` e `/checkout/tentativa` também são só da conta dona do carrinho e não recebem o segredo do convidado (P-1152). A tela o manda só ao `initiate`: quem não entrou é recusado pela guarda, antes de o corpo ser lido ("Entre ou cadastre-se…"); para quem entrou, com ele o plugin acha o carrinho de convidado, e a recusa do adaptador chega com o texto certo ("Este carrinho não é o da sua conta…"), não com o erro genérico do plugin.

### O que o `initiate` devolve

Sucesso: `{ message, reference, status }` e, conforme o caso, o QR do Pix (`pix`), o prazo (`days`), `pixGerando`, `recusa`, `cartaoPausado` ou `desafio`. Nunca o id da tentativa nem o do pagamento no Mercado Pago: ao navegador vai só a referência (o id da tentativa contaria quantas vendas a loja tentou); os ids ficam no banco e no log.

Erro esperado volta com HTTP 200 e o corpo `{ error: true, status, message, code }`, mensagem em pt-BR: o endpoint do plugin devolve como veio o que o adaptador retorna. A coluna "Status" abaixo é o `status` do corpo. HTTP de erro de verdade só no guarda do `initiate` (`initiateGuard.ts`: sem login, 401 `login`, ou 429 com `Retry-After` se o contador de fora passou; com login, 429 com `Retry-After` se o limite geral `api` passou; sem o IP do cliente na loja no ar, 503; e teto de 16 KB, 413), nas conferências do próprio plugin antes do adaptador (400, 404) e em erro não esperado do adaptador (500). As telas do Pix e do Cartão chamam o endpoint por `fetch` próprio (`initiateCheckoutPayment` em `src/components/Checkout/api.ts`), que sempre lê o corpo. O `initiatePayment` do provider React do plugin não serve: com `error: true` ele lança `Error("true")` e perde a mensagem.

| Situação | Status | `code` |
| --- | --- | --- |
| Sem login, passou do contador de fora do `paymentPix`; com login, do limite geral `api`; antes de ler o corpo | 429 | — |
| Loja no ar sem o IP do cliente (configuração da hospedagem, P-1136), antes de ler o corpo: "Estamos com uma instabilidade. Tente de novo em alguns minutos.", com `Retry-After` e o aviso `sem-ip` ao dono | 503 | — |
| Passou do limite do pagamento por conta (`paymentAccount`, 10 a cada 10 min), com `Retry-After` e sem cache (P-1195; no HTTP 200 do plugin) | 429 | — |
| Passou do limite por IP do meio, depois de validar o corpo (`paymentPix`, 60 a cada 10 min; `paymentCard`, 20, e o aprovado também gasta; D-0098), com `Retry-After` e sem cache, no HTTP 200 do plugin; sem o IP do cliente na loja no ar, 503 | 429 | — |
| Corpo acima de 16 KB | 413 | — |
| Sem login, ou conta com o e-mail por confirmar (compra só com conta confirmada, D-0036, D-0047): pela rede, o guarda recusa antes do plugin (que responderia 403 fora do formato, e a tela não pediria o login); pela Local API, o `buyerOf` | 401 | `login` |
| Conta sem o papel de cliente, ou carrinho de outra conta ou de convidado (antes do anti-robô e de novo com a linha travada). Pela rede, o carrinho de outra conta nem chega aqui: o plugin não o acha e responde HTTP 404, sem `code` (`tests/int/checkout-account-email.int.spec.ts`) | 403 | `conta` |
| Corpo inválido, carrinho vazio, quantidade inválida, variação não escolhida ou parcelas indisponíveis | 400 | — |
| Carrinho não encontrado | 404 | — |
| Cartão pausado pelo [teto de recusas](#teto-de-recusas-do-cartão), antes do anti-robô (ou, se a pausa nasceu no meio, na entrada nos pagamentos em curso), e sempre antes do Mercado Pago | 429 | `cartao_pausado` |
| Cartão que passaria do teto só por pagamentos ainda em curso (`cardInFlight`) | 409 | `em_andamento` (sem referência) |
| Anti-robô recusou | 403 | `turnstile` |
| Outra tentativa do carrinho em andamento (a tentativa pendente é a marca, D-0049) | 409 | `em_andamento` |
| Total dos produtos mudou | 409 | `total_mudou` |
| Item fora de venda ou sem estoque | 409 | — |
| Variação sem a opção de um tipo do produto, apagada ou na lixeira do painel (`hasEveryOption` em `src/lib/product/variantLabel.ts`, a mesma regra da página e do carrinho; o Pix já gerado segue valendo, se nada mais mudou): "A opção escolhida de "Guia" não está mais disponível. Volte ao carrinho e remova o item para continuar." (texto do dono, 24/12/2026), com o nome do produto; os ids do produto e da variação vão ao log | 409 | — |
| Frete: item não cotável, serviço sumiu, serviço que o Melhor Envio não confirmou, preço, prazo ou data de entrega mudou, cidade ou UF que não é a do CEP, Melhor Envio fora | 409, 409, 409, 409, 400, 503 | `itens`, `frete_indisponivel`, `frete_nao_confirmado`, `frete_mudou`, `endereco_cep`, `frete_fora` |
| Carrinho já comprado | 409 | — (`details.reference`: a referência da tentativa da mesma conta que o comprou, para a tela abrir a Confirmação dela; sem achar, sai sem ela) |
| Carrinho comprado durante a criação do Pix pela própria tentativa (o aviso do MP liquidou antes de a criação voltar) | 200 | `status: 'approved'` (a tela vai à Confirmação; nada é cancelado) |
| Pix criado, e a releitura do carrinho logo depois (comprado no meio?) falhou: "Não foi possível iniciar o pagamento. Tente de novo.", sem o código (talvez comprado: seriam 2 pagamentos do mesmo carrinho); o Pix fica sem quem o veja, e o próximo "Gerar" o cancela antes de criar outro. A falha vai ao log só com o id | 502 | — |
| Pix criado sem código (a order `processing`/`in_process`, P-1106) | 200 | `status: 'in_process'`, `pixGerando: true`, a referência e o prazo, sem `pix`; a tela espera o código pelo estado da compra (`gerando` → `aguardando` com o QR) |
| Cartão anterior ainda em cobrança, ou tentativa anterior ainda aberta (Pix ou cartão) em análise no Mercado Pago (`in_review`, também o Pix depois do cancelamento: pode ser aprovado) ou numa situação que a loja não conhece | 409 | `confirmando` |
| Pix anterior desta compra criado sem código, que o Mercado Pago ainda gera (`pixAwaitingCode`, P-1106): ninguém o paga até o código chegar, e a API não cancela a order nesse estado. Com outra tentativa em análise junto, vale o `confirmando` | 409 | `pix_gerando` |
| Tentativa anterior sem resposta do Mercado Pago, ou que o banco falhou ao listar, conferir ou fechar, ou ao criar a nova depois dela (o id dela vai ao log), ou aprovada lá sem pedido aqui (também a marcada, até o reembolso inteiro ou a contestação do pagamento único), ou já encerrada aqui e ainda em análise lá, ou lida sem a referência dela (ou com outra) e ainda capaz de cobrar (nada diz que fechou; P-1106), ou mais de 30 encerradas no carrinho (D-0090) | 503 | `conferindo_anterior` (P-1112: a tela, sem botão de pagar, pergunta à rota `/checkout/anterior`, abaixo) |
| Sem o token de acesso do Mercado Pago, ou, na loja no ar, a conta do Mercado Pago não conferida (`account.ts`) | 503 | `pagamento_indisponivel` (nada foi ao MP: "tente de novo") |
| Passou de `ATTEMPT_CUTOFF_MS` antes de criar a tentativa | 503 | — |
| Pix anterior não pôde ser cancelado: "Não foi possível gerar um novo código agora. Tente de novo em instantes." quando o novo também é Pix (texto do dono, 30/12/2026); no cartão, "Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes." | 503 | `pix_cancelamento` |
| Cartão anterior com o desafio do 3DS aberto não pôde ser cancelado | 503 | `desafio_cancelamento` |
| Cartão enviado sem resposta definitiva | 502 | `confirmando` (a tela espera, nunca "tente de novo") |
| Cartão criado no Mercado Pago e a resposta não gravada no banco (a tentativa segue `pending`, sem o id; o estado da compra a acha pela referência) | 502 | `confirmando`: aprovado ou em análise, "Seu pagamento foi recebido pelo Mercado Pago…"; recusado ou cancelado na resposta (nada cobrado), "Seu pagamento está sendo confirmado. Não pague de novo.", nunca "recebido". Com o desafio do 3DS, a resposta de sempre, com o `desafio` (a cliente o conclui); sem a URL dele, "sendo confirmado" |
| Pix sem resposta, ou criado no Mercado Pago e não gravado aqui; Pix ou cartão recusado pelo Mercado Pago na criação (nada cobrado); ou outro erro antes do Mercado Pago | 502 | — (pode tentar de novo) |

As mensagens ficam no código, em pt-BR. O erro esperado volta como dado (`{ error: true, message }`), porque o endpoint do plugin trocaria qualquer exceção por uma mensagem genérica em inglês.

### Teto de recusas do cartão

Contra robô testando cartão roubado (D-0057, decisão 4). Os números ficam em `LIMITS` (`src/lib/rateLimit/index.ts`), menos a duração da pausa, que é `CARD_PAUSE_SECONDS` (`src/lib/checkout/cardMessages.ts`, a mesma que a tela mostra); a lógica, em `src/lib/rateLimit/cardRefusals.ts`.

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
- As contas que dividem o IP da operadora no celular não se barram pelos cartões em curso umas das outras. Em troca, perto do teto do IP, cartões de contas diferentes ao mesmo tempo podem passar dele por alguns, e o limite de cartões por IP (`paymentCard`) segura esse excesso; o teto da conta segue estrito.

**A recusa tardia.** Chega depois (aviso, estado ou conferência), sem o IP do pedido: conta só na conta da tentativa e na loja, uma vez. Quem conta é quem fecha a tentativa em `settlePayment`, achada pelo id do pagamento, com um detalhe gravado e diferente do desta recusa (`lateCardRefusal`). O código não confere se o gravado é um detalhe pendente: basta que a resposta da criação tenha gravado um, e a recusa que veio nela o pagamento já contou (a tentativa que ela fechou não está mais pendente). A lida por um aviso antes de a resposta ser gravada não tem detalhe gravado. No cancelamento que a própria loja pede (o desafio aberto que a cliente trocou de forma, ou o cartão aberto há mais de 1 hora), o cancelado não conta, como sempre; lido como recusado, é o banco que recusou antes do cancelamento, e conta (decisão do dono, 31/12/2026: cancelar no Mercado Pago devolve cancelado, nunca recusado).

**Sem IP:** só a conta (a chave única `sem-ip` pausaria todos). **Falha ao contar ou ao ler o contador:** segue sem pausar, com o registro sem a chave.

### Desafio do 3DS

O cartão que o banco quer confirmar (D-0039; corpo e status em [Mercado Pago](../../06-integracoes/mercado-pago.md)):

1. A criação volta `pending`, sem cobrar, com `desafio: { url }` (a página do banco, só https do Mercado Pago), e a tentativa guarda o `pending_challenge`.
2. A tela mostra a página num iframe e confere o estado da compra (`aguardando` enquanto o desafio está aberto) até a order fechar ou os 40 min passarem (a tela espera 41, com 1 de folga).
3. Sem a URL: o alerta no log e `desafio: {}`. A cliente não vê o desafio, e a order venceria sozinha em até 40 min: a tela não espera por ele e devolve o formulário (P-1190).
4. Um pagamento novo do mesmo carrinho (outro cartão ou o Pix) cancela antes o desafio aberto (`settlePreviousAttempts`):

| O desafio aberto | O pagamento novo |
| --- | --- |
| Cancelado ou fechado sem cobrar | Segue |
| Concluído no meio (pago) | 409 de carrinho comprado |
| Concluído no meio e ainda em análise | 409 `confirmando` |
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
  pending --> cancelled: cancelado (Pix trocado, desafio abandonado ou análise longa)
  pending --> expired: Pix vencido
  pending --> refunded: estornado ou contestado antes do pedido (P-1505)
  failed --> pending: pagamento achado depois do "não encontrado" e ainda pode cobrar
```

A tentativa pendente cujo pagamento o MP lê estornado ou contestado fecha como `refunded`, sem pedido (`applyIssue`, P-1505); o reembolso pelo painel da loja é a etapa 15. Tentativa fechada como "não encontrada" cujo pagamento aparece depois volta a `pending`, ou ao status fechado do MP (recusado, cancelado ou vencido; estornada ou contestada, segue `failed`; `recoverByReference`), com alerta no log. A troca de `pending` é sempre atômica (`updatePending`): quem chega depois não regrava.

### Marca de dinheiro na tentativa

O Mercado Pago aprovou e a loja não criou pedido: a tentativa ganha a marca `paymentIssue` (`ATTEMPT_ISSUES` em `src/lib/orderIssue.ts`, P-1129, D-0045). O pedido não nasce sozinho: o dono confere e reembolsa o valor inteiro no Mercado Pago (pela loja, só na etapa 15). Até lá, [o carrinho não aceita cobrança nova](#dinheiro-sem-pedido-barra-a-cobrança-nova).

| Marca | Quando nasce | O que a cliente vê na tela da compra |
| --- | --- | --- |
| `aprovado sem pedido` | A tentativa estava cancelada, vencida ou fechada como estornada; ou, em qualquer status, sem pedido, foi aprovada já com estorno parcial | `conferindo` ("Estamos conferindo seu pagamento"), nunca "vencido", "cancelado" nem "recusado" |
| `valor diferente` | O valor ou a moeda não batem | O mesmo |
| `análise longa` | Cartão ou Pix em análise há tempo demais ([conferência periódica](fila-e-avisos.md#conferência-periódica)) | Nada muda: a encerrada só com ela mostra o fim que teve, como qualquer encerrada |
| `cartão parado` | Cartão aberto há mais de 1 h que a conferência periódica não conseguiu cancelar nem conferir | O mesmo da `análise longa` |

- As duas primeiras são marcas de dinheiro e tomam o lugar da `análise longa` e do `cartão parado`, que não são (P-1160); nunca o contrário.
- A marca é gravada numa troca só, com o evento do histórico. O alerta no log e o aviso ao dono saem só quando ela é gravada: o mesmo aviso do MP de novo não repete. A já marcada, reembolsada ou contestada, que volta a aprovada avisa de novo.
- A de dinheiro grava junto o detalhe da aprovação (`mercadopago.statusDetail`).
- Ela aparece no topo da tentativa no painel (`PaymentIssueAlert`; pela ordem dos campos, hoje depois da entrega, do frete e do contato: P-1423), até o reembolso inteiro ou a tentativa virar pedido (a `análise longa` e o `cartão parado`, só enquanto a tentativa está pendente); depois fica só como registro. Reembolsada inteira, a tela da compra diz "Pagamento devolvido" (`devolvido`).
- Com mais de um pagamento na mesma compra, o alerta fica até todos estarem resolvidos. Se um deles vira o pedido, a marca `valor diferente` do outro continua à vista, também o contestado, até ele voltar inteiro (`clearExtraMoney`, no aviso do MP e na conferência periódica).

### O que a aprovação grava

A aprovação grava na tentativa as parcelas, o total pago e a hora da aprovação (`mercadopago.installments`, `mercadopago.paidAmount` e `mercadopago.approvedAt`). Total pago diferente do valor da tentativa (juros que a loja não pagou, arredondamento) não impede o pedido: vai ao log como erro, só com ids e valores, e por e-mail ao dono (`total-pago-diferente`; ver [aviso ao dono](fila-e-avisos.md#aviso-ao-dono-por-e-mail)). A API de Orders não tem `date_approved`: vale a última mudança da order lida como aprovada (`last_updated_date`); sem ela, a hora fica vazia, nunca a da liquidação. O id do pagamento é único no banco (P-1123).

### Histórico (P-1130, D-0046)

Cada mudança da tentativa grava um evento em `paymentEvents`, só de acréscimo, na mesma transação do banco que a mudança: se o evento falha, a mudança é desfeita. A exceção é a tomada `processing` da aprovação, gravada direto: o evento dela sai no fechamento como `succeeded`, na mesma transação. Ele leva a origem, o status da tentativa, o status e o detalhe do MP, o id do pagamento e o nome dos campos gravados. Nunca o valor de um campo, nada pessoal, nem a referência da tentativa.

| Quem muda | Como o evento sai |
| --- | --- |
| Gravação direta no banco (liquidação, fechamento, resposta do MP, busca pela referência) | `writeAttempt` em `src/payments/mercadopago/history.ts`, usado por `updatePending`, `closeNotFound`, `recoverByReference`, `approve`, `applyIssue`, `markAttempt`, `confirmReleased`, `clearExtraMoney`, `applyFraudAlert` (a marca `fraudAlertAt`), `followCases` (os casos da contestação) e `recordPixCode` (o código do Pix criado sem ele chegou: o detalhe novo, uma vez, e o log "Código Pix chegou" com os segundos desde a criação, P-1106) |
| Criação pelo `initiate` | Hook `recordTransactionChange` da coleção `transactions`; salvar sem mudar nada não grava |

A origem vem de `req.context` e cada entrada a marca (`PAYMENT_SOURCES` em `history.ts`): `pagamento` (`initiate`), `webhook`, `estado` (`/checkout/estado` e `/checkout/anterior`), `pix-aberto`, `fila` (os outros Pix, o alerta de fraude e a contestação) e `conferencia` (a conferência periódica). Sem marca, vale `sistema` (seed, script). O `painel` só existe em evento antigo: pelo painel, a tentativa não muda mais (D-0100). Só o admin lê; ninguém cria, muda nem apaga pela API. Tentativa com histórico não pode ser apagada (`refuseDeleteWithHistory`). No painel, o histórico aparece dentro da tentativa ("Histórico do pagamento", mais novo primeiro): a junção `history` da coleção `transactions` (`src/plugins/index.ts`), só do admin pela regra do campo e pela leitura de `paymentEvents`, que o Payload confere também na junção. Ela é só leitura e não conta como campo mudado no evento.

## Quem liquida

`settlePayment` só é chamado destes lugares. Todos aplicam a resposta da API do Mercado Pago (leitura, busca ou cancelamento), nunca o corpo de um aviso.

| Quem | Quando | Onde |
| --- | --- | --- |
| Webhook | O Mercado Pago avisa uma order | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts`, por `applyOrderNotice` em `src/payments/mercadopago/orderNotice.ts` |
| Contestação | A tarefa `avisoDeContestacao` lê a order contestada antes dos casos | `runChargebackNotice` em `src/payments/jobs/chargebackNotice.ts`, pelo mesmo `applyOrderNotice` |
| Estado da compra | A tela consulta uma tentativa `pending` sem notícia há mais de 10 s (no máximo 1 leitura a cada 10 s por referência, contada na memória de cada servidor, P-2304). O Pix com o id gravado cuja leitura falhou (Mercado Pago fora, a loja não aplicou o que leu, ou o id leva a um pagamento de outra referência) responde 503 até a próxima, e também enquanto a leitura de outra consulta está no ar (ela segura a vez até acabar, até 120 s): "não sei" nunca vira `aguardando`, que no fim da folga seria "venceu" para quem pagou no último minuto. O cartão enviado e a tentativa sem id seguem o banco. O meio que a leitura não traz é o gravado na tentativa | `checkoutStatusReader` em `src/lib/checkout/status.ts` |
| Novo pagamento do mesmo carrinho | Antes de cobrar de novo | `settlePreviousAttempts` em `src/payments/mercadopago/initiate/previousAttempts.ts` |
| Pagamento anterior | A tela pergunta depois do 503 `conferindo_anterior`; só o aprovado lido (no máximo 1 leitura a cada 10 s por carrinho) | `checkPreviousAttempts` em `src/payments/mercadopago/initiate/previousAttempts.ts`, pela rota `/checkout/anterior` |
| Cancelamento de Pix | A resposta do cancelamento é aplicada; o Pix pago no mesmo instante vira pedido | `cancelPix`, chamado pelo `initiate` (também em `cancelPurchasedPix`), por `/checkout/pix-aberto`, pela fila e pela conferência periódica |
| Cancelamento do desafio do 3DS | Um pagamento novo do mesmo carrinho cancela antes o desafio aberto; concluído no meio, vira pedido | `cancelOpenCard` em `src/payments/mercadopago/initiate/previousAttempts.ts` |
| Outros Pix do carrinho pago | A fila lê o outro Pix e ele já mudou (pago, vencido, em análise) | `cancelOtherPix` em `src/payments/mercadopago/otherPix.ts` |
| Busca pela referência | A criação não teve resposta e não há id gravado | `recoverByReference` dentro de `settlePayment`; e a busca de `settleByReference` (`src/payments/mercadopago/byReference.ts`, do estado da compra e da conferência) e de `settlePreviousAttempts` e `checkPreviousAttempts` (`settleFound`) |
| Conferência periódica | A cada 10 min, pela [fila](fila-e-avisos.md#conferência-periódica) | `runPaymentCheck` em `src/payments/jobs/paymentCheck.ts` |

## O pagamento anterior (`/checkout/anterior`)

Depois do 503 `conferindo_anterior`, a tela pergunta à rota `POST /checkout/anterior` (`src/app/(app)/checkout/anterior/route.ts`, P-1112, D-0015) se pode pagar. Ela nunca cobra nem cancela Pix; grava só o que o Mercado Pago confirma. Olha as mesmas tentativas que o pagamento confere antes de cobrar (`previousAttemptsOf`: as abertas, as encerradas há pouco e as com dinheiro sem pedido) e as lê no Mercado Pago com a mesma leitura do `settlePreviousAttempts` (`checkPreviousAttempts`, em `src/payments/mercadopago/initiate/previousAttempts.ts`; sem resposta, a busca pela referência). O aprovado vira pedido só pelo `settlePayment` (nenhum caminho novo de criar pedido; o evento do histórico com a origem `estado`); da tentativa com dinheiro sem pedido, grava a devolução (o detalhe; a pendente fecha), a contestação e a que voltou a aprovada, as duas com aviso ao dono; o resto da leitura não grava nada (o próximo "Pagar" a aplica). Responde:

| Resposta | Quando |
| --- | --- |
| `{ estado: 'comprado', reference }` | O carrinho já foi comprado (ou um aprovado virou pedido agora, ou o aviso do MP o comprou durante a leitura, também antes da leitura das tentativas): a referência da tentativa que o comprou (`purchaseReference`, `src/lib/checkout/purchase.ts`), e a tela vai à Confirmação dela. Sem achar essa referência, responde `livre` |
| `{ estado: 'conferindo' }` | Ainda há tentativa desta compra que pode cobrar (sem resposta há menos de 2 min, sendo liquidada, em análise, mais de 30 encerradas, cartão pendente sem o desafio do 3DS aberto, achada pela busca ainda cobrando), ou um aprovado sem pedido aqui (também a tentativa marcada que o Mercado Pago não confirma reembolsada inteira nem contestada), e na dúvida (leitura ou busca que falhou, aprovado que não foi aplicado, aprovado achado pela busca que não pôde ser lido ou aplicado, leitura sem a referência da tentativa que ainda pode cobrar, Pix pendente achado só pela busca cuja leitura falhou, aponta outra referência ou já não está pendente, tentativa sem referência): são os casos em que o "Pagar" devolve o mesmo 503, e `livre` mandaria a cliente a uma volta sem fim; a tela segue perguntando |
| `{ estado: 'livre' }` | O resto. O Pix pendente (também o achado só pela busca, lido e confirmado pendente desta tentativa pela mesma leitura do "Pagar", `readFoundPix`) e o desafio aberto, o "Pagar" cancela antes de cobrar. O Pix ainda sendo gerado também dá `livre`, e o "Pagar" responde 409 `pix_gerando` |

No Mercado Pago, no máximo 1 leitura a cada 10 s por carrinho, para todos os servidores e abas (`previousRead` em `LIMITS`, a tabela dos limites; `firstInSeconds` em `src/lib/rateLimit/index.ts`). Na vez de outra leitura, responde `conferindo` sem ler nem as tentativas no banco (a janela vem antes da lista); na sua vez, sem tentativa a conferir, `livre`. A leitura de uma encerrada que não cobra (recusada, cancelada, estornada ou contestada no MP) é reaproveitada por 5 min, na memória de cada servidor (`CLOSED_READ_REUSE_MS`, P-1733): a aprovação tardia dela aparece aqui com até esse atraso; a que falhou, a aprovada, a em análise e a desconhecida são lidas de novo a cada vez, e o "Pagar" lê todas de novo antes de cobrar. As falhas vão ao log só com ids. Sem login, 401, e a tela pede para entrar. Acesso, limite por IP e erros: [rotas e API](../../05-backend/rotas-e-api.md). A tela: [Pagamento](../../04-frontend/telas/checkout-pagamento.md#pagamento-anterior-não-confirmado).

### Dinheiro sem pedido barra a cobrança nova

Enquanto o carrinho tem uma tentativa com marca de dinheiro (`isUnsettledMoney` em `src/lib/checkout/purchase.ts`), nada novo é cobrado nele. A trava é do carrinho (`moneyOnHold` lê pelo carrinho), não da conta; como a loja reabre sempre o carrinho aberto da conta, na prática ela fica sem comprar enquanto a marca vale.

| Onde | O que acontece |
| --- | --- |
| "Pagar" ou "Gerar código Pix" | Lê no Mercado Pago cada tentativa marcada, todas juntas com as outras leituras. Só o reembolso inteiro ou a contestação do pagamento único, com a referência dela, libera (`releasedOf`); aprovada, estornada em parte, contestação numa situação que a loja não conhece, busca vazia ou leitura que falhou → 503 `conferindo_anterior`, sem cancelar os outros Pix |
| Criação da tentativa | Com o carrinho travado, a marca que chegou depois da conferência também barra, e a liberada que o MP voltou a aprovar nesse meio (`createAttempt`) |
| `/checkout/anterior` | `conferindo`; reembolsada ou contestada, `livre` |
| `/checkout/pix-aberto` e `/checkout/estado` | O QR de outro Pix do carrinho não aparece (`moneyOnHold`, só pelo banco); ele não é cancelado |

- **Como acaba:** sozinho, quando o Mercado Pago confirma o reembolso inteiro. Se ele recusar o reembolso, ainda não há como liberar a cliente (P-1510). Também acaba quando a cliente contesta o pagamento no cartão: o dinheiro está em disputa, e ela volta a poder comprar.
- **Mais de um pagamento na mesma referência** (só na de `valor diferente` sem o id gravado, que a busca acha): só o reembolso do valor inteiro de cada um libera, com a situação e o detalhe `refunded`. Contestação, estorno parcial e resposta incompleta barram. O recusado e o cancelado, que nunca cobraram, não contam nem liberam sozinhos (`allGaveBack`, D-0089). A contestação libera só o pagamento único.
- **Outro pagamento na mesma referência**, com o valor certo, não muda a tentativa que já tem dinheiro sem pedido, senão a loja deixaria de ler e de avisar do primeiro. Só entra o aprovado inteiro que ainda vira o pedido, com a tentativa `pending` ou `failed` (`recoverByReference`).
- **Se a loja ganha a disputa** e o Mercado Pago volta a aprovar, o detalhe da aprovação é gravado de novo: a cobrança nova volta a ser barrada e o dono recebe outra vez o aviso de dinheiro sem pedido, uma vez (`markAttempt`: a última leitura no histórico era a devolução ou a disputa). Quem percebe: o aviso do Mercado Pago, o "Pagar" ou a conferência periódica (120 dias). A disputa ganha que segue `charged_back` só avisa o andamento: a documentação do Mercado Pago se contradiz sobre qual detalhe é a vitória.
- **Antes da marca:** o "Pagar" lê também as tentativas vencidas ou canceladas nas últimas 24 h (`RECENTLY_CLOSED_MS`) e as fechadas como estornadas, em qualquer idade, em lotes de 10. Mais de 30 no mesmo carrinho (`MAX_CLOSED_READS`): nenhuma delas é lida e nada novo é cobrado, 503 `conferindo_anterior` até as vencidas e canceladas passarem das 24 h (a estornada conta em qualquer idade). As abertas com o id do pagamento e as com dinheiro sem pedido seguem lidas, e a paga vira pedido; a aberta sem o id, o "Pagar" não busca: fica para a rota `/checkout/anterior` e a conferência periódica (D-0090). Aprovada lá: ganha a marca, avisa o dono e barra. Em análise lá (pode virar paga), numa situação que a loja não conhece ou leitura que falhou: não cobra (503). O resto não muda nada.
- **O reembolso lido aqui** grava só o detalhe na tentativa, sem aviso: foi o dono que o fez. A contestação lida aqui avisa (`estorno-sem-pedido`). Se outra leitura mudou o detalhe no meio, ou a gravação falhou, não libera (503).

Busca vazia depois de 2 min (`PREVIOUS_ATTEMPT_GRACE_MS`) fecha a tentativa como `failed` com o motivo `nao_encontrado_no_mp` (`closeNotFound`), nunca como recusa, e gera alerta no log.

## A liquidação de um aprovado

`approve` em `src/payments/mercadopago/settle.ts`, numa transação de banco:

1. O valor pago bate com a tentativa (`amountMatches`); senão, nenhum pedido nasce: a tentativa ganha a marca `valor diferente`, o dono é avisado e vai erro ao log.
2. Toma a tentativa: `pending` ou `failed` sem pedido vira `processing`. O segundo aviso não passa.
3. Trava o carrinho (`lockCart`) e o compra inteiro (`settleCart`, D-0049). O que ele tem além da foto da tentativa (o que entrou depois) vai para um carrinho novo da mesma conta, com o subtotal pela mesma conta do carrinho (`linesSubtotal` em `src/collections/Carts/cartSubtotal.ts`: só o preço do que está publicado).
4. Baixa o estoque item a item, sem nunca ficar negativo, na ordem (coleção, id) para não travar o Postgres (`takeStock`, pela `incStock` de `src/lib/stock/stockWrite.ts`, que leva o número também à última versão do item e não mexe na data de mudança do produto: o painel segue avisando da mudança sem publicar). Depois do commit, a vitrine, a home e o catálogo são revalidados (`revalidateStock`, P-1406; fora de um pedido do Next, fica para a próxima chamada da fila pela rota, `revalidatePendingStock`, P-1193: [cache](../cache.md)).
5. Cria o pedido com os itens (nome, variação e preço da compra), a entrega, o frete e o contato da tentativa, e um código sorteado que a cliente vê (`code`, único; na colisão rara a liquidação é desfeita e o reenvio do MP sorteia outro), fecha a tentativa como `succeeded` e enfileira a tarefa `outrosPix` (carrinho e tentativa paga), tudo na mesma transação: com o pedido, a tarefa existe; sem ele, não. O pagamento em dobro não enfileira: a compra que vale já enfileirou a do carrinho. A data da aprovação e as parcelas que o Mercado Pago manda só são gravadas se estiverem no formato (data legível, número inteiro); fora dele, ficam vazias, com um aviso no log, e o pedido nasce.
6. A fila do pagamento roda a tarefa e cancela no Mercado Pago os outros Pix abertos do carrinho. O webhook, o estado da compra, o pagamento anterior e o `initiate` não esperam por ela: respondem e a adiantam depois da resposta. Falha nela nunca desfaz o pedido. Os casos: [outros Pix do carrinho pago](fila-e-avisos.md#outros-pix-do-carrinho-pago).

| Caso | O que acontece | Marca no pedido |
| --- | --- | --- |
| Faltou estoque, ou a variação da compra foi apagada de vez antes da aprovação (o retrato do item tem o nome dela, `variantTitle`) | Desfaz as baixas daquele pedido; o estoque do produto não paga pela variação | `STOCK_ISSUE` (`sem estoque — reembolsar`) |
| O produto da compra, sem variação, foi apagado de vez antes da aprovação | O mesmo: nada é baixado | `STOCK_ISSUE` |
| Carrinho já comprado (outro pagamento dele virou pedido antes) | Não mexe em carrinho nem em estoque | `DOUBLE_PAYMENT` (`pagamento em dobro — reembolsar`) |
| O produto foi para a lixeira ou foi despublicado com o pagamento aberto | A compra paga vale: baixa o estoque e o pedido nasce normal | Nenhuma |
| O carrinho da tentativa sumiu (apagado direto do banco), ou a tentativa não tem carrinho | Pedido normal, com a baixa. Sem carrinho, não há conferência de pagamento em dobro nem dos outros Pix, e vai um aviso ao log | Nenhuma |
| Já existe um pedido que aponta para a tentativa (uma gravação antiga a devolveu a aberta) | Não cria outro: só fecha a tentativa como paga | A que o pedido já tem |
| A tentativa não tem itens (sem caminho conhecido até aí) | O pedido nasce sem itens, com um erro no log | Nenhuma |

As marcas ficam em `src/lib/orderIssue.ts` e aparecem no topo do pedido no painel (`src/components/admin/StockIssueAlert.tsx`). Os dois casos vão ao log no nível erro, com texto fixo (P-1139), e ao dono por e-mail ([aviso ao dono](fila-e-avisos.md#aviso-ao-dono-por-e-mail)). O log do "sem estoque" diz a causa (`sem-estoque`, `item-apagado` ou `variacao-apagada`), a linha do pedido que faltou (a posição, a partir de 1), quantas unidades essa linha pedia (o mesmo item em outra linha conta à parte) e, quando o item ainda existe, a coleção e o id dele (na variação apagada, o id do produto); nada foi baixado, nem dos outros itens. Os alertas da liquidação só saem depois de ela estar gravada: desfeita, nenhum manda reembolsar. O reembolso é manual até a etapa 15.

Se qualquer passo de 2 a 5 falha, a liquidação é desfeita inteira (nada de baixa, carrinho comprado ou pedido) e o erro sobe: o Mercado Pago reenvia e a conferência periódica tenta de novo. A falha vai ao log com a etapa e a causa, sem dado da cliente, e, se a aprovação já tem mais de 30 minutos, o dono recebe o aviso `pedido-nao-criado`, uma vez por pagamento: [pedido que a loja não consegue criar](fila-e-avisos.md#pedido-que-a-loja-não-consegue-criar).

## Estorno e contestação

O Mercado Pago estorna (tudo ou parte) ou contesta um pagamento depois do pedido; o aviso chega pelo mesmo webhook e é lido na API, como sempre (D-0038). O aviso próprio "Contestações" também (D-0115): ele só traz a pista da order, que a fila relê na API (`avisoDeContestacao`). `applyIssue` em `src/payments/mercadopago/settle.ts`:

| Lido no MP | Tentativa | O que acontece |
| --- | --- | --- |
| `refunded`, aprovado com `partially_refunded`, `charged_back` | Paga, com pedido | Marca no pedido (`paymentIssue`: `estornado`, `estorno parcial`, `contestado`, de `PAYMENT_ISSUES`), o detalhe na tentativa com o evento do histórico, e o alerta no log (nível erro). A tentativa segue `succeeded`; o estoque não volta sozinho. A mesma leitura de novo não grava nada; o estorno parcial lido depois do total também não |
| `refunded` ou `charged_back` | Pendente | Fecha como `refunded`, sem pedido (P-1505). O estorno, sem alerta nem aviso; a contestação, com o alerta no log e o aviso ao dono (`estorno-sem-pedido`) |
| Aprovado com estorno parcial | Pendente | Nunca vira pedido cheio: fica pendente, com a marca `aprovado sem pedido`, o detalhe gravado, o alerta e o aviso `estorno-sem-pedido` |
| Qualquer um | Fechada sem pedido | O status não muda. A aprovada com estorno parcial ganha a marca `aprovado sem pedido`. O detalhe novo é gravado na tentativa, com o evento do histórico, e o dono é avisado (`estorno-sem-pedido`), uma vez por detalhe novo. |
| Aprovado de novo (a contestação que se resolveu) | Fechada como `refunded`, sem pedido | Não vira pedido: a marca `aprovado sem pedido`, o alerta e o aviso ao dono, uma vez. |
| Aprovado de novo (a contestação que a loja ganhou) | Paga, com pedido | A marca `contestado` segue no pedido, como registro; o fim vem dos casos ([abaixo](#contestação-até-o-fim)) |

**A tentativa com marca de dinheiro e sem o id do pagamento gravado** (compra com mais de um pagamento): o reembolso inteiro e a contestação lidos nela não passam por `applyIssue` (o estorno parcial do pagamento de valor diferente passa). Quem decide é `concludeHeld` (`src/payments/mercadopago/initiate/previousAttempts.ts`), com todos os pagamentos dela lidos juntos. Todos devolvidos inteiros: grava o detalhe e libera, sem avisar o dono (foi ele que reembolsou). A contestação de outro pagamento da mesma compra, paga ou não: o aviso `contestacao-outro-pagamento`, com o valor dele, uma vez por pagamento, e a fila adiantada também pelo estado da compra (P-2096). E a já marcada, devolvida ou contestada, que volta aprovada com estorno parcial avisa, pelo `applyIssue`, com o aviso do dinheiro (`aprovado-sem-pedido` ou `valor-diferente`), não com o `estorno-sem-pedido`.

**A marca que vence** (C4 da lista dos avisos, D-0115): `estornado`, depois `contestado`, depois `estorno parcial`. A leitura de uma marca mais fraca que chega depois não troca a mais forte. Depois de `estornado`, não grava nem avisa nada. Depois de `contestado`, o estorno parcial é dinheiro novo saindo: a loja grava o detalhe dele (`partially_refunded`) e o dono recebe o e-mail do estorno parcial, com a marca `contestado`. A leitura mais velha que a que gravou o detalhe (a `last_updated_date` da order, guardada em `mercadopago.issueReadAt` na mesma troca condicional) não grava nada. A troca de uma marca por outra deixa um evento no histórico da tentativa (`order.paymentIssue`).

**Reembolso inteiro** é só a order `refunded` sem nenhuma marca de parcial. Todo o resto é "aprovado com estorno parcial" (`refundedInPart` em `src/payments/mercadopago/orderMapping.ts`): o dinheiro que sobrou segue com a loja, o alerta fica no painel e nenhum outro Pix nem cartão sai para o mesmo carrinho. As formas em que o Mercado Pago o diz: [Mercado Pago](../../06-integracoes/mercado-pago.md#reembolso-parcial-e-inteiro).

A marca aparece no topo do pedido no painel (`src/components/admin/PaymentIssueAlert.tsx`), e o dono recebe o [aviso por e-mail](fila-e-avisos.md#aviso-ao-dono-por-e-mail) uma vez por leitura nova. Meus pedidos e a tela do pedido mostram a situação ("Pagamento devolvido", "Parte do pagamento devolvida", "Pagamento contestado"), e a Confirmação do checkout diz a mesma, pela mesma regra (`orderSituation`): o pedido devolvido inteiro é "Pagamento devolvido"; o devolvido em parte e o contestado seguem "pago", sem a data de chegada ([Confirmação](../../04-frontend/telas/checkout-confirmacao.md)).

### Contestação até o fim

A order contestada traz os casos (`transactions.chargebacks[].case_id`). A tarefa `avisoDeContestacao` lê cada um em `GET /v1/chargebacks/{id}`, por `fetch` direto, com prazo, Zod e o `X-Caller-Id` da conta (`src/payments/mercadopago/disputes.ts`; o SDK 3.7.0 não o manda). Ela entra na fila pelo aviso "Contestações" e sempre que a loja grava uma contestação num pedido pago por outro caminho. Por caso, a tentativa guarda (`chargebackCases`): o número, o prazo das provas, a situação da documentação e o resultado; o pedido guarda o resultado de todos (`chargebackOutcome`: um perdido basta; aberto enquanto algum estiver; senão, ganho). A gravação vale só sobre a contagem lida (`chargebackCasesRevision`): duas leituras ao mesmo tempo não perdem caso nem mandam o prazo em dobro, e a que perdeu tenta de novo. Um caso decidido não volta a aberto.

- **Resultado** (P-2434; pesquisa sem o suporte, D-0116, em [Mercado Pago](../../06-integracoes/mercado-pago.md#respostas-sem-o-suporte)): o fim vem do status do caso na order (`transactions.chargebacks[].status`), não da revisão da documentação, porque a bandeira e o banco decidem depois, em até 6 meses. `reimbursed` com `coverage_applied` verdadeiro é a favor da loja; `settled` com `coverage_applied` falso, contra. Em processo, sem status, numa situação que a loja não conhece ou com os dois sem bater, aberta; fora de `in_process` sem resultado, erro no log até o caso ser decidido, e um e-mail ao dono. O mesmo caso com dois status na order conta como não lido. A contestação em aberto é relida uma vez por dia pela conferência periódica (D-0118), além dos avisos.
- **Prazo**: o da API; sem ele, 7 dias corridos da abertura (o menor publicado), e o e-mail diz que foi contado; sem o prazo nem a abertura, nenhuma data, e o e-mail manda conferir no painel.
- **E-mails** (uma vez por caso e por resultado): no caso novo, o prazo e o que juntar (`contestacao-prazo`; acima de R$ 450,00, `contestacao-prazo-nota`, com a nota fiscal); no fim, `contestacao-ganha` ou `contestacao-perdida`; o caso que sai de `in_process` sem resultado, `contestacao-sem-resultado` (D-0117), para conferir no painel do Mercado Pago. O `contestado` sai só com a marca nova.
- **Painel**: o alerta do topo segue o resultado. Ganha: fica como registro, sem o vermelho; perdida: o vermelho, com "não envie".
- **Caso não lido** (a API fora, um caso que a order lista e a API diz não conhecer, ou um item da lista sem número válido): o que foi lido fica guardado, erro no log, e a fila repete. O caso novo não lido deixa o pedido em aberto; o caso já guardado que falha numa leitura fica com o resultado que tinha, e a fila só repete se a API estava fora (o caso que ela deixou de achar fica como estava, com o erro no log). O pedido segue o resultado dos casos guardados também numa leitura sem caso novo. A order contestada sem caso, também repete. Na última tentativa, o dono recebe `contestacao-sem-prazo`, para conferir o prazo no painel, uma vez por order a cada 30 dias (a janela do `paymentAlert`). As provas vão pelo painel do Mercado Pago, uma vez por caso.
- **Estorno parcial depois da contestação**: a marca de contestado fica, e o estorno é guardado no histórico e avisado (`estorno-parcial`).

### Alerta de fraude

O aviso "Alertas de fraude" (D-0115, decisão 1a): nada automático muda cobrança, estoque ou situação da tentativa (D-0100). A tarefa `alertaDeFraude` lê o pagamento do alerta em `GET /v1/payments/{id}` e só confia na referência que a API devolve: a tentativa com ela (uma só) e o pedido dela ganham `fraudAlertAt`, e o dono recebe `alerta-de-fraude`. A tentativa ainda pendente guarda a marca, e o `approve` a copia para o pedido que nasce, da linha travada. Sem achar, o e-mail `alerta-de-fraude-sem-pedido`, com os números. Outro alerta para o mesmo pagamento não troca a marca nem a liberação, mas manda `alerta-de-fraude-de-novo` ("não envie") ou, se o dono já liberou o pedido, `alerta-de-fraude-depois-de-liberar` (conferir de novo antes de enviar). Cada e-mail sai uma vez por alerta, também quando a fila repete a tarefa. O pedido com o alerta mostra "Alerta de fraude: não envie" no topo e "Não envie" na lista, a cliente vê "Em análise pela loja" com o contato, e a desistência pela loja fica fechada.

O dono confere no Mercado Pago: fraude, reembolsa lá; compra boa, marca "Conferi a compra: liberar o pedido", e a loja grava a data e a conta uma vez, com a marca do alerta como registro. A ligação do número do alerta com o pagamento da order não se confirmou no Mercado Pago de teste (a order de teste fica em `processing` e não aparece em `/v1/payments`, 02/01/2027): sem ligação, vale o e-mail com os números. A documentação não diz qual número vem no alerta de uma compra pela API de Orders: a 1ª compra real confere (P-2434).

### Reclamação

O aviso "Reclamações": o e-mail `reclamacao` ao dono, com o número e o prazo de 3 dias úteis para responder no painel do Mercado Pago. A loja não lê a API de reclamações e não grava nada (decisão 4a).

## O que o dono muda à mão

Só o andamento do pedido (processando, concluído ou cancelado), o endereço de entrega (D-0100) e a liberação do alerta de fraude (D-0115). O resto é da loja, no painel e na API:

| O quê | Trava |
| --- | --- |
| Tentativa de pagamento | Ninguém cria, muda nem apaga (`access` de `transactions` em `src/plugins/index.ts`) |
| Carrinho | O admin não cria, não muda nem apaga o de ninguém; a conta dele segue comprando na loja, no próprio carrinho (`cartWriteAccess` em `src/collections/Carts/cartWriteAccess.ts`) |
| Pedido | Ninguém cria nem apaga; fora o andamento, o endereço e a liberação do alerta de fraude (`releaseFraudAlert`), o valor gravado fica (`withOwnerEdits` em `src/lib/order/ownerEdits.ts`) |

- **A loja segue gravando:** a liquidação, a fila, a conferência periódica e o apagar da conta usam a Local API, que não passa por essa regra.
- **"Cancelado" é só o andamento:** a cliente lê "Cancelado" (se o pedido não tem marca mais forte: [a ordem](#situação-do-pedido-para-a-cliente)), o carrinho segue comprado e nada novo é cobrado. O dinheiro só volta pelo reembolso no Mercado Pago (a tela o lembra ao lado do campo), e só então ela lê "Pagamento devolvido".
- **O andamento nunca fica vazio:** o painel não o limpa, e o servidor recusa.
- **O endereço corrigido** segue a regra do checkout (CEP, rua, número, bairro, cidade e estado; `checkDeliveryEdit` em `src/lib/order/checkDeliveryEdit.ts`) e não recalcula o frete.
- **Uma tentativa não paga com o "Pedido" preenchido** só existe em banco de dev, de antes da trava: aprovada, conta como dinheiro sem pedido.

| Problema | O que o dono faz |
| --- | --- |
| Dinheiro entrou sem pedido, ou com valor diferente | Reembolsa o valor inteiro no Mercado Pago; a loja percebe e libera a cliente |
| A loja não conseguiu criar o pedido de um pagamento aprovado (aviso `pedido-nao-criado`, D-0102) | Não reembolsa antes de conferir: a loja segue tentando. Vê se o pedido já apareceu no painel; se não, confere o pagamento no Mercado Pago e avisa quem mantém o código, com a falha que está no log |
| Só parte foi devolvida, sem pedido | Devolve o resto lá |
| Pago em dobro | Reembolsa lá; a loja marca o pedido, e ele põe "cancelado" |
| Pago sem estoque | Se não tem como enviar, o mesmo. Se vai enviar, tira do estoque as unidades de cada item, em "Ajustar estoque" (no item que faltou, soma antes as que achou). A marca não sai do pedido enviado, e a cliente segue vendo "Em análise pela loja", sem o botão de desistir (P-2454) |
| Contestação | Responde lá |
| Endereço errado | Corrige no pedido |
| O Mercado Pago recusou o reembolso | Ainda sem saída na loja (P-1510) |

## Situação do pedido para a cliente

A cliente nunca recebe as marcas (`stockIssue`, `paymentIssue`, `fraudAlertAt`, `chargebackOutcome`). A situação que as telas mostram sai de uma regra só, no servidor: `orderSituation` em `src/lib/order/situation.ts`. Os textos (`SITUATION_LABELS`, D-0056) estão em [pedidos](../../04-frontend/telas/pedidos.md). Da mais forte para a mais fraca:

| Situação | Botão de desistir |
| --- | --- |
| 1. Dinheiro devolvido inteiro: só pela marca `estornado`, nunca pelo andamento (D-0100) | Não |
| 2. Alerta de fraude do Mercado Pago ainda não liberado pelo dono: "Em análise pela loja" (D-0115) | Não; no lugar, o contato da loja |
| 3. Contestação e estorno parcial | Não; no lugar, o contato da loja |
| 4. Problema interno ("Em análise pela loja", D-0055) | Não; no lugar, o contato da loja (D-0113) |
| 5. Desistência já pedida | Não |
| 6. Cancelado | Não |
| 7. Pago ou concluído | Sim |
| 8. Andamento que a loja não conhece: "Em análise pela loja" | Não; no lugar, o contato da loja |

### Leitura dos pedidos da conta

Meus pedidos, Minha conta e a tela do pedido leem por uma porta só, no servidor: `listMyOrders` e `getMyOrder` em `src/lib/order/read.ts` (a desistência grava pela função dela, com o mesmo filtro pela conta, na próxima seção).

- Filtram sempre pela conta, leem só os campos que a tela usa e devolvem o dado pronto.
- O dado: a situação; o retrato da compra; a entrega sem CPF nem telefone; a forma, as parcelas e o total pago da tentativa do pedido.
- Os valores seguem a mesma regra da Confirmação (`orderAmountsOf` em `src/lib/order/amounts.ts`). O total pago, com os juros do parcelamento quando houve, vem de `paidTotalOf`, também no cartão de Meus pedidos e no resumo da Confirmação.
- O endereço do pedido é o código (`orderRefOf` em `src/lib/order/ref.ts`). O id do banco só abre pedido sem código (anterior ao código, só nos bancos de dev), e só nesse caso é o id que a cliente vê.
- Pedido de outra conta é o mesmo `null` (404) de um que não existe; erro do banco sobe, e a tela mostra erro (P-1142, P-1315).

A Confirmação mostra o mesmo código (`pedido` do estado da compra) e a variação gravada de cada item.

## Desistência da compra pela loja

A cliente desiste pela própria loja, na tela do pedido (P-1185; Decreto 7.962/2013, art. 5º, §§ 1º e 4º), do pedido inteiro, com o motivo opcional (D-0055). O botão aparece quando a situação deixa (`canWithdraw`: pago ou concluído, sem estorno, contestação, alerta de fraude não liberado, problema interno nem desistência); o prazo da lei (7 dias do recebimento) o dono confere, porque a loja não grava a data da entrega. Com estorno parcial, contestação ou em análise, a tela mostra o contato da loja no lugar do botão.

A rota `POST /conta/desistencia` ([rotas e API](../../05-backend/rotas-e-api.md)) chama `requestWithdrawal` (`src/lib/order/withdrawal.ts`), que numa transação:

1. grava `withdrawalRequestedAt` (a data e a hora do servidor) e `withdrawalReason` numa instrução só, com a mesma regra do botão escrita como condição do banco: dois cliques gravam uma desistência só, e um estorno gravado antes (mesmo no mesmo instante: o Postgres confere a linha de novo depois da trava) a barra. O teste compara as duas regras em toda combinação de andamento e marcas de problema; a desistência repetida tem teste próprio. Se outra gravação segura a linha do pedido, espera no máximo 3 s: depois, 503, e repetir é seguro;
2. põe na fila o aviso ao dono (`desistencia`) e a confirmação por e-mail à cliente (`confirmarDesistencia`), que levam só o número do pedido. Se a fila falha, nada é gravado.

- **Repetir** devolve a mesma confirmação, sem e-mail novo, também depois de um estorno.
- **O e-mail à cliente** vai ao endereço da conta, lido na hora do envio, com o código, a data e a hora (horário de Brasília) e o link do pedido; nem o assunto nem o texto levam o nome dos produtos (LGPD, art. 5º, II).
- **Um estorno que chega depois** não apaga a desistência (cada gravação muda só as suas colunas), e a situação passa a mostrar o estorno, com a confirmação da desistência ainda à vista.
- **Salvar o pedido no painel** também não a apaga: o `keepServerMarks` trava a linha e lê de novo as marcas do servidor antes de gravar.
- **A promessa de devolver o valor com o frete** vale dentro dos 7 dias do recebimento (o texto da tela e do e-mail diz assim).
- **O estoque** não volta sozinho, e o reembolso é no painel do Mercado Pago até a etapa 15 (D-0038).
- **O que o dono faz** (`WITHDRAWAL_ADVICE` em `src/lib/orderIssue.ts`, no alerta do pedido e no e-mail): o pedido que ainda não saiu não sai, e o valor inteiro é reembolsado sem esperar; o que já saiu, só depois de combinar a devolução (D-0113).

## Proteções contra cobrança em dobro

| Proteção | Onde |
| --- | --- |
| A tentativa pendente é a marca de "em andamento"; nenhuma tentativa nova depois de `ATTEMPT_CUTOFF_MS` da chegada do pedido | `createAttempt`, `src/lib/checkout/deadline.ts` |
| Carrinho travado ao criar a tentativa e ao liquidar | `lockCart` em `src/collections/Carts/lockCart.ts` |
| Dinheiro recebido sem pedido barra a cobrança nova até o reembolso inteiro, ou a contestação do pagamento único (D-0086, D-0089) | `settlePreviousAttempts`, `createAttempt`, `moneyOnHold` |
| Tentativas anteriores resolvidas antes de cobrar de novo; Pix aberto cancelado, também o que só a busca achou (a resposta da criação se perdeu: lido antes; leitura que falha ou não confirma → 503; se o cancelamento desse falha, vai ao log e o pagamento segue, porque ninguém viu o QR) | `settlePreviousAttempts`, `cancelPix` |
| Pago um pagamento do carrinho, os outros Pix abertos dele cancelados pela fila, que tenta de novo se falhar | `cancelOtherPix` em `src/payments/mercadopago/otherPix.ts`, tarefa `outrosPix` em `src/payments/jobs/otherPixTask.ts` ([fila](fila-e-avisos.md#outros-pix-do-carrinho-pago)) |
| Pix criado num carrinho comprado durante a criação: cancelado, 409 sem QR; se ficar aberto, a fila tenta de novo | `cancelPurchasedPix` em `src/payments/mercadopago/initiate/purchasedPix.ts` |
| Chave de idempotência = referência da tentativa | `createPayment` em `src/payments/mercadopago/client.ts` |
| Carrinho comprado de uma vez só, com a tentativa paga (D-0049) | `settleCart` em `src/payments/mercadopago/settle.ts` |
| Edição do carrinho travada durante a liquidação; carrinho comprado não aceita edição nem outra escrita pela API (`PATCH`), e os itens só mudam pelas rotas travadas | `lockCartEdits` em `src/collections/Carts/lockCartEdits.ts`, `guardCartUpdate.ts` |
| O que decide cobrança não se muda à mão, no painel nem na API (D-0100) | [O que o dono muda](#o-que-o-dono-muda-à-mão) |
| Carrinho com tentativa não se apaga; o de convidado com tentativa que ainda pode cobrar, ou paga, não se junta à conta no login ([carrinho](carrinho.md#login-com-carrinho-de-convidado)) | `refuseDeleteWithTransactions`, `mergeGuestCart` |
| Pix reaberto só com a mesma impressão do checkout e o frete que a tela mostra (`shippingHolds`); mudou, o Pix antigo é cancelado na hora (pela fila, se o código ainda está sendo gerado) | `checkoutFingerprint` em `src/lib/checkout/fingerprint.ts`, rota `/checkout/pix-aberto` |
| "Conferir" da tela depois de um "Pagar" sem resposta | Rota `/checkout/tentativa` |

**O frete do Pix reaberto.** Enquanto a tela mostra o mesmo frete, o Pix reaberto vale o frete gravado quando foi gerado, sem recotar: a loja absorve a diferença (D-0042). Se a cliente recota e o frete da tela muda (serviço, valor ou prazo máximo maior), o Pix é cancelado, e a cliente gera outro (`shippingHolds`). A data do "chega até" não entra nesta regra: ela anda sozinha à meia-noite, e o Pix gerado às 23h50 cairia sem ninguém ter mudado nada. A data é conferida só na cobrança (`shippingForCharge`, no documento do frete; D-0103). Um caso fica como está: o Pix gerado antes da meia-noite, com a cliente tentando o cartão depois dela. O cartão recebe o `frete_mudou` pela data, e, até o "Confirmar", a tela esconde o código do Pix (como em todo frete não confirmado); o Pix não é cancelado e segue pagável no banco, e o próximo pagamento confere as tentativas anteriores antes de cobrar.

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
| Conferência periódica: até quando relê a fechada; a estornada; a paga | 7 dias, contados da última mudança; 120 dias, da criação (também a fechada com marca de dinheiro, em disputa ou à espera do reembolso); 120 dias | `RECHECK_CLOSED_MS`, `RECHECK_REFUNDED_MS`, `RECHECK_PAID_MS` |
| Cartão pendente (o desafio do 3DS ou a order `created`), numa situação desconhecida ou sem a referência, até a loja tentar cancelá-lo ou avisar o dono ("cartão parado") | 1 h | `CARD_OPEN_MAX_MS` |
| Cartão em análise até a loja tentar cancelá-lo; se ele segue em análise, a marca "análise longa" e o aviso ao dono, e a cliente pode pagar de novo (D-0107) | 48 h | `LONG_REVIEW_MS` |
| Pix em análise até virar "análise longa" e o aviso ao dono | 24 h | `PIX_LONG_REVIEW_MS` |
| Tarefa da fila presa até ser solta | 15 min | `STUCK_AFTER_MS` em `src/payments/jobs/stuckJobs.ts` |
| Janela da assinatura do webhook | 5 min | `TOLERANCE_SECONDS` em `src/payments/mercadopago/webhook.ts` |

## O que falta

- Reembolso pela loja: etapa 15 em [pendências](../../02-planejamento/pendencias.md).
- E-mail do pedido à cliente: etapa 12.
- Conta real do Mercado Pago (3DS, parcelas, webhook): [lançamento](../../02-planejamento/lancamento.md).
- Liberar a cliente quando o Mercado Pago recusa o reembolso (P-1510) ou quando a loja não consegue conferir o pagamento anterior (P-1914), e o alerta que segue o fim da disputa, com o aviso de "Contestações" (P-2080).
