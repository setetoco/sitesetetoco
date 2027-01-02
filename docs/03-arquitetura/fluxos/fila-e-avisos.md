# Fluxo: fila do pagamento e avisos ao dono

> Objetivo: mostrar o trabalho que continua depois da resposta: outros Pix, conferência periódica, tarefas presas e avisos por e-mail. · Ler antes de: mexer em `src/payments/jobs/`, no cancelamento de Pix pela fila ou num alerta de dinheiro. · Fonte de verdade de: a fila do pagamento, a conferência periódica e a lista de avisos ao dono.
> Conferido contra o código em: 2027-01-02, commit 75e893d.

A fila (`pagamentos`, nos Jobs do Payload, `src/payments/jobs/index.ts`) não cria caminho novo de cobrança nem de pedido: ela lê o Mercado Pago (MP) e aplica o que ele diz pelo mesmo `settlePayment` de [pedido e pagamento](pedido-e-pagamento.md), "Quem liquida".

```mermaid
flowchart LR
  aprovado[Pagamento liquidado] -->|na mesma transação| fila[(Fila do pagamento)]
  desistencia[Desistência da cliente] -->|na mesma transação| fila
  relogio[A cada minuto: autoRun ou agendador] --> fila
  webhook[Aviso opcional do Mercado Pago] -->|antes do 200| fila
  resposta[Depois da resposta: kickPaymentQueue] -->|só as tarefas curtas| fila
  fila --> outros[outrosPix: cancela os outros Pix]
  fila --> aviso[avisoAoDono: e-mail ao dono]
  fila --> confirma[confirmarDesistencia: e-mail à cliente]
  fila --> fraude[alertaDeFraude: marca o pedido]
  fila --> contesta[avisoDeContestacao: lê os casos]
  fila --> confere[conferirPagamentos: relê o Mercado Pago]
  fila --> limpa[limparLimites: apaga contadores vencidos]
  outros -->|desistiu| aviso
  confere -->|marca de dinheiro| aviso
  fraude --> aviso
  contesta --> aviso
  webhook -->|reclamação| aviso
```

## As tarefas

Os arquivos ficam em `src/payments/jobs/`.

| Tarefa | Faz | Quando | Se falhar |
| --- | --- | --- | --- |
| `outrosPix` (`otherPixTask.ts`) | Cancela no MP os outros Pix do carrinho pago ([abaixo](#outros-pix-do-carrinho-pago)) | Ao liquidar um aprovado; ao descartar um Pix que não foi cancelado na hora (ainda sendo gerado, o cancelamento ou a leitura antes dele que falhou, ou o teto de tempo da rota passado no meio) | Tenta mais 5 vezes, com espera crescente a partir de 30 s (cobre uns 15 min). Na última, o aviso `pix-aberto` ou `pix-antigo-aberto` |
| `avisoAoDono` (`ownerAlert.ts`) | O e-mail de alerta às contas de admin ([abaixo](#aviso-ao-dono-por-e-mail)) | Junto do que causou o aviso | Tenta mais 5 vezes, a partir de 1 min (uma meia hora). Na última, alerta no log e a linha no [painel](#o-e-mail-que-não-saiu-aparece-no-painel) |
| `confirmarDesistencia` (`customerWithdrawal.ts`) | O e-mail que confirma à cliente a desistência da compra | Junto da desistência | Tenta mais 5 vezes, a partir de 1 min. Na última, o aviso `desistencia-sem-email` e a linha no [painel](#o-e-mail-que-não-saiu-aparece-no-painel) |
| `avisoDeContestacao` (`chargebackNotice.ts`) | Relê a order do aviso "Contestações", aplica como o webhook e lê os casos dela na API de contestações: prazo, provas e resultado ([contestação até o fim](pedido-e-pagamento.md#contestação-até-o-fim)) | Pelo aviso "Contestações"; e quando a loja grava uma contestação num pedido pago por outro caminho (o aviso de order, o estado da compra, a conferência periódica). Uma por vez por order, quase sempre: quem garante é a contagem dos casos | Tenta mais 5 vezes, a partir de 1 min. Na última, erro no log e o aviso `contestacao-sem-prazo` |
| `alertaDeFraude` (`fraudAlert.ts`) | Liga o aviso "Alertas de fraude" à tentativa e ao pedido, marca os dois e avisa o dono ([alerta de fraude](pedido-e-pagamento.md#alerta-de-fraude)) | Pelo aviso "Alertas de fraude", uma vez por alerta e pagamento | Tenta mais 5 vezes, a partir de 1 min. Na última, o aviso `alerta-de-fraude-sem-pedido` |
| `conferirPagamentos` (`paymentCheck.ts`) | A [conferência periódica](#conferência-periódica) | A cada 10 min | Não tenta de novo: a rodada seguinte vem em 10 min |
| `limparLimites` (`limitsCleanup.ts`) | Apaga as linhas vencidas da tabela dos limites | A cada hora | Não tenta de novo: a rodada seguinte vem em 1 h |

Uma tarefa por chave de cada vez (`enableConcurrencyControl`): `outrosPix`, por carrinho; `avisoDeContestacao`, por order (quase sempre: quem garante é a contagem dos casos); as duas periódicas, uma no total.

## Quem roda a fila

- **`autoRun`:** a cada minuto, no servidor que fica de pé, mas só depois do 1º pedido à `/api` ou ao painel naquele processo. Por isso não basta sozinho na loja no ar. Nunca nos testes, nem no servidor do e2e e do perf (`PAYMENT_QUEUE_AUTORUN_OFF`, em [ambiente](../../08-operacao/ambiente.md)).
- **A rota `/api/payload-jobs/run?queue=pagamentos`:** o agendador da hospedagem a chama com o `CRON_SECRET` (P-1156). Quem mais pode: [controle de acesso](../controle-de-acesso.md).
- **`kickPaymentQueue`:** o webhook, o estado da compra, o pagamento anterior (`/checkout/anterior`), o `initiate` e a desistência (`/conta/desistencia`) respondem e adiantam a fila depois da resposta, sempre que puseram trabalho nela (`queuedPaymentWork`). A exceção: no webhook e no estado da compra, a liquidação que falha não a adianta ([pedido que a loja não consegue criar](#pedido-que-a-loja-não-consegue-criar)). Os avisos de no máximo 1 por hora e os de 1 por dia não a adiantam: esperam o agendador. É o `after` do Next, e é só pressa: roda só as tarefas curtas (`outrosPix`, `avisoAoDono`, `confirmarDesistencia`, `avisoDeContestacao` e `alertaDeFraude`), nunca a conferência periódica.

## Tarefa presa

Tarefa em `processing` há mais de 15 min (o processo caiu no meio) é solta para rodar de novo, a cada vez que a fila confere a agenda (P-1158; `releaseStuckJobs` em `src/payments/jobs/stuckJobs.ts`):

- Cada soltura conta como uma tentativa falha, no registro (`log`) da própria tarefa, de onde o Payload conta as tentativas: solturas e falhas comuns somam (P-1161).
- Na última tentativa, a soltura fecha a tarefa com erro e roda o aviso final dela (`onFail`), como a falha comum. A conferência periódica e a limpeza dos limites, sem novas tentativas, fecham na 1ª.
- Duas solturas ao mesmo tempo contam uma vez (a troca de `processing` é atômica).

A agenda (`payload-jobs-stats`, global do Payload) é só do admin (`adminOnlyJobStats`), e as tarefas (`payload-jobs`) ninguém lê nem grava pela API (`closedJobs`).

## Outros Pix do carrinho pago

Pago um pagamento do carrinho, a tarefa `outrosPix` cuida dos outros Pix dele com QR mostrado e ainda `pending` (`cancelOtherPix` em `src/payments/mercadopago/otherPix.ts`, P-1127). O Pix de outro carrinho da conta é outra compra e fica.

| O que a leitura no MP diz | O que acontece |
| --- | --- |
| Da mesma referência e ainda pendente | Cancelado no MP |
| Já mudou | Aplicado como o webhook: pago vira o pedido em dobro; em análise fica aberto, com o alerta no log |
| De outra referência, ou sem ela | Não mexe: só o erro no log, sem nova tentativa |
| Criado sem código, que o MP ainda gera (`pixAwaitingCode`, P-1106) | Não se cancela (a API só cancela a order `created` ou `action_required`) e não é alerta. Sem falha na rodada, a mesma tarefa volta à fila marcada para 30 s depois (`waitUntil`, `GENERATING_RETRY_MS`), sem gastar novas tentativas, até o código chegar (aí é cancelado) ou a validade passar, com a folga (`generatingPixExpired`: aí só o aviso "Pix sem código passou da validade" no log, e a conferência periódica o fecha) |

- **Falha** (busca, cancelamento ou gravação; Pix que segue aberto no MP): vai ao log e a tarefa tenta de novo; nunca desfaz o pedido. Nas tentativas do meio, no nível aviso; o alerta (nível erro) só na última, quando também sai o aviso `pix-aberto` ao dono (P-1157; `logFailure` em `src/payments/jobs/tries.ts`, a tentativa contada pelo registro do job, como o Payload conta).
- **Pix novo de um carrinho comprado durante a criação** (`cancelPurchasedPix`): se veio sem código, vai direto para esta tarefa; com código, é cancelado na hora e só vem para a fila se não fechar.
- **Pix antigo de um checkout mudado:** a rota `/checkout/pix-aberto` o cancela na hora. Se não cancelou (o código ainda sendo gerado, o cancelamento que falhou, a leitura do MP antes dele, o banco ao aplicar a resposta ou o teto de 15 s da rota passado no meio), ela põe na fila a tarefa com `only`, que relê e cancela só aquele Pix, uma vez por Pix (`queueDiscardedPix`); o mesmo no pagamento novo que não cancelou o Pix válido de antes (503 `pix_cancelamento`). A leitura que falha com o mesmo checkout não põe nada na fila: as recargas do Pagamento não repetem a tarefa nem o aviso. A cliente que volta ao checkout desse Pix apaga a marca de descartado (`keepPix`), e a tarefa, que leva a senha da marca, não o cancela; mudar de novo põe outra tarefa, e a de antes para.

## Conferência periódica

A tarefa `conferirPagamentos` roda a cada 10 min (D-0037, P-1121; `runPaymentCheck` em `src/payments/jobs/paymentCheck.ts`). Relê no MP, a mais velha primeiro, e aplica o que ele diz, como o webhook. Estas tentativas:

| Grupo | Quais |
| --- | --- |
| Abertas com id | `pending`, criadas há mais de 10 min |
| Abertas sem id | `pending`, mais velhas que a validade do Pix e a folga |
| Encerradas | `failed`, `cancelled`, `expired` sem marca (ou só com `análise longa` ou `cartão parado`, P-1160), mudadas nos últimos 7 dias, com id ou "não encontradas" |
| Estornadas | `refunded` sem pedido e sem marca (ou só com `análise longa` ou `cartão parado`), criadas nos últimos 120 dias, com id: a contestação leva semanas. Também a encerrada com marca de dinheiro que a cliente contestou, com ou sem o id, em qualquer situação da disputa |
| Com dinheiro sem pedido | Encerrada com marca de dinheiro que ainda está com a loja (aprovada, com estorno parcial ou sem o detalhe gravado), criada nos últimos 120 dias, com ou sem o id (P-2081) |
| Pagas | `succeeded` dos últimos 120 dias |

Antes dos grupos, a rodada põe de novo na fila `avisoDeContestacao` de cada pedido pago com a contestação em aberto, uma vez por dia (`chargebackReread`, na tabela dos limites) e até 400 dias do pedido, no máximo 50 na fila por rodada; as já relidas no dia não contam (`queueOpenChargebacks` em `chargebackNotice.ts`; D-0118). A falha dela vai ao log e não para a conferência. O caso que a loja não consegue ler, ou que terminou sem resultado que ela entenda, segue em aberto: o erro volta ao log a cada dia, e o e-mail dele, a cada 30 dias, como lembrete. O Mercado Pago avisa a cada mudança e repete o aviso sem resposta; isto garante o resultado mesmo se um aviso se perder.

| Grupo | Caso | O que acontece |
| --- | --- | --- |
| Abertas com id | Aprovado (aviso perdido) | Vira pedido |
| Abertas com id | Recusado | A tentativa fecha |
| Abertas com id | Pix vencido que o MP ainda mantém pendente | Fecha como `expired` |
| Abertas com id | Pix ainda pagável de um carrinho já comprado (a fila desistiu, ou o código chegou depois) | Cancelado no MP |
| Abertas com id | Pix criado sem código (P-1106) | Espera; passada a validade com a folga (`generatingPixExpired`), fecha como `expired` com o alerta no log, sem e-mail (D-0063), também quando a leitura vem sem a referência (a order sendo processada; só uma referência diferente impede) |
| Abertas com id | Cartão pendente no MP (o desafio do 3DS ou a order `created`) criado há mais de 1 h | Cancelado no MP; lido como recusado, conta como recusa tardia (o banco recusou antes). Aprovado no meio, vira pedido. Se o MP não deixa (ou não responde), marcado `cartão parado` e avisado ao dono uma vez (`cartao-parado`); a tentativa segue aberta e barrando, e cada rodada pede o cancelamento de novo. Se ele for para a análise e passar das 48 h, a `análise longa` toma o lugar da marca |
| Abertas com id | Cartão criado há mais de 1 h numa situação que a loja não conhece, ou lido sem a referência dele (ou com outra) | Marcado `cartão parado` e avisado ao dono uma vez (`cartao-sem-conferencia`); segue aberto e barrando |
| Abertas com id | Cartão em análise há mais de 48 h | Cancelado no MP; se o MP não deixa, marcado `análise longa` e avisado ao dono uma vez (`cartao-em-analise`). Marcado, ele não barra mais a compra: a cliente paga de novo, e a aprovação tardia vira o pedido "pagamento em dobro" com o aviso (D-0107, que muda a D-0043) |
| Abertas com id | Pix em análise (não o que está sendo gerado) criado há mais de 24 h | Marcado `análise longa` e avisado ao dono uma vez (`pix-em-analise`, D-0063), sem pedir o cancelamento nem fechar a tentativa: ele pode virar pago |
| Abertas com id | Numa situação que a loja não conhece (fora de `KNOWN_STATUSES`, `src/lib/checkout/notCharging.ts`) | Segue aberta, contando como cobrando; a cada rodada, o log (nível erro) só com os ids e a situação (P-2082) |
| Abertas sem id | Achada pela referência | Aplica o que achar |
| Abertas sem id | Nada no MP | Fecha como não encontrada (P-1402) |
| Encerradas | Aprovada depois, com valor ou moeda que não batem | A marca `valor diferente` e o aviso, sem pedido, qualquer que seja o status |
| Encerradas | Aprovada depois, com o valor certo | A `cancelled` ou `expired` ganha a marca `aprovado sem pedido` e o aviso ao dono; a `failed` e a não encontrada que aparece aprovada viram pedido (o `approve` toma a `failed` sem pedido) |
| Estornadas | Aprovada depois | A marca `aprovado sem pedido` e o aviso ao dono, sem pedido |
| Estornadas | Contestação com detalhe novo | O aviso `estorno-sem-pedido`, uma vez por detalhe (a leitura sem o detalhe: [abaixo](#a-contestação-ou-o-estorno-lido-sem-o-detalhe)) |
| Com dinheiro sem pedido | Reembolsada inteira no MP (o aviso dele se perdeu) | O detalhe é gravado, e a conta da cliente volta a comprar. Com o id gravado, o dono recebe o `estorno-sem-pedido`, como no aviso do MP |
| Com dinheiro sem pedido | Agora confere (o valor que a loja não sabia ler, depois do conserto) | Vira pedido, com baixa de estoque, como em qualquer leitura de um pagamento aprovado |
| Com dinheiro sem pedido | Contestada no Mercado Pago | O detalhe é gravado e o dono é avisado (`estorno-sem-pedido`); daí em diante, ela é lida com as estornadas |
| Pagas | Estorno ou contestação | Marcam o pedido e avisam o dono (D-0038) |
| Pagas | Com a marca `valor diferente` de outro pagamento da mesma compra | A marca sai quando todos os outros voltaram inteiros |

- O meio (cartão ou Pix) é o da leitura ou, sem ele, o gravado na tentativa: a order do Pix sendo gerado pode vir sem o meio.
- A API de Orders só cancela a order `created` ou `action_required` (documentação, 11/12/2026): o pedido de cancelar o cartão em análise costuma ser recusado, e aí só fica o aviso ao dono.
- Por rodada, no máximo 25 abertas (com e sem id), 10 encerradas, 5 estornadas, 5 com dinheiro sem pedido e 15 pagas (`PER_RUN`), nessa ordem, e 2 min de leituras. Uma tentativa é lida no máximo uma vez por rodada, mesmo que a leitura a mude de grupo. Com mais, cada rodada lê uma página, em rodízio. A rodada que para pelo tempo vai ao log (nível aviso), com o grupo em que parou e quantas leu (P-2083).
- A falha de uma tentativa vai ao log, só com o id, e não para as outras.

## Aviso ao dono por e-mail

O alerta que pede ação do dono (de dinheiro, e o do frete que parou) vai também por e-mail a todas as contas de admin, pela tarefa `avisoAoDono` (D-0045). O e-mail diz o que houve e o que fazer, com os links do painel (o pedido pelo código e o número, a tentativa, o carrinho, o produto, a variação) e o id do pagamento no MP; nunca dado do cliente.

- **Um envio por conta de admin:** o endereço recusado não derruba o aviso das outras. O envio que falha vai ao log com o número da conta. A falha que pode passar (sem rede, cota, Resend fora) faz a tarefa tentar de novo: quem já recebeu não recebe outro, pela chave anti-repetição, e o aviso que segue sem chegar a uma conta fica no painel. Exceção: se o e-mail mudou entre as tentativas (o endereço, o remetente, ou o código do pedido que não deu para ler numa delas), ele sai de novo. Endereço recusado (400, 422) só faz a tarefa falhar se nenhum envio deu certo.
- **Sem repetir:** a nova tentativa leva a mesma chave ao Resend, que por 24 h não entrega de novo o que já aceitou ([Resend](../../06-integracoes/resend.md)). Vale também para a confirmação da desistência.
- **Sem admin, ou com o Resend fora,** a fila tenta de novo; na última falha, o alerta "o aviso ao dono por e-mail falhou de vez" vai ao log, e o aviso aparece no [painel](#o-e-mail-que-não-saiu-aparece-no-painel).

| Aviso (`OWNER_ALERTS`) | Quando |
| --- | --- |
| `sem-estoque`, `pagamento-em-dobro` | Pedido criado com a marca (na mesma transação do pedido) |
| `desistencia` | A cliente desistiu da compra pela loja (na mesma transação da desistência) |
| `desistencia-sem-email` | A fila desistiu de mandar à cliente a confirmação da desistência (a 1ª e 5 novas tentativas falharam): o dono confirma por fora |
| `emails-perto-do-limite` | A loja mandou 80 e-mails no dia do Resend (o plano grátis manda 100); 1 vez por dia do Resend (`src/lib/emailHealth.ts`, [Resend](../../06-integracoes/resend.md)) |
| `mp-conta` | A loja no ar não conferiu a conta do Mercado Pago (conta de teste, resposta estranha ou o MP sem responder): o pagamento fica indisponível; no máximo 1 por hora para todos os servidores (`src/payments/mercadopago/account.ts`) |
| `recusas-loja` | A loja inteira passou de 15 cartões recusados numa hora (possível teste de cartões roubados); no máximo 1 por hora (`src/lib/rateLimit/cardRefusals.ts`) |
| `sem-ip` | A loja no ar recusou pedidos sem o IP do cliente (configuração da hospedagem, P-1136); no máximo 1 por hora para todos os servidores (`src/lib/rateLimit/index.ts`) |
| `limites-na-memoria` | O banco dos limites não respondeu, e a contagem passou para a memória de cada servidor: os limites contra robôs valem por servidor, não para a loja inteira (P-2079); no máximo 1 por hora para todos os servidores, tentado no máximo 1 vez por minuto em cada servidor (`memoryInUse` em `src/lib/rateLimit/index.ts`) |
| `frete-token`, `frete-sem-origem`, `frete-limite` | O frete da loja inteira parou por uma causa que não passa sozinha: o Melhor Envio recusou o token (401 ou 403), o CEP de origem está vazio no painel, ou a conta passou do limite de cotações (429). Só com a loja no ar; no máximo 1 por dia cada um, para todos os servidores (`alarmShipping` em `src/lib/shipping/alarm.ts`). A queda passageira do Melhor Envio não avisa (P-1902) |
| `produto-sem-medidas`, `variacao-sem-medidas` | Alguém tentou calcular o frete de um item publicado sem peso ou medidas: quem o tem no carrinho não consegue comprar. O e-mail diz o número e leva ao produto (e à variação) no painel. Só com a loja no ar; no máximo 1 por dia por produto ou variação (`alarmShipping`) |
| `senhas-erradas` | Mais de 30 senhas erradas num mesmo e-mail numa hora, de vários IPs (com conta ou não); só avisa, nenhuma conta trava; no máximo 1 por hora (`src/lib/rateLimit/wrongPasswords.ts`, D-0057) |
| `estornado`, `estorno-parcial` | Marca nova no pedido pago, ou detalhe novo do estorno (na mesma transação da marca) |
| `contestado` | Marca nova de contestação no pedido pago (na mesma transação da marca). O andamento vem dos casos, nos 5 abaixo |
| `contestacao-prazo`, `contestacao-prazo-nota` | Caso novo de contestação aberto num pedido pago: o número do caso, o prazo das provas (o do Mercado Pago, ou 7 dias corridos da abertura, dito no e-mail; sem nenhum dos dois, o e-mail manda conferir no painel) e o que juntar; a nota fiscal entra acima de R$ 450,00. Uma vez por caso (`avisoDeContestacao`) |
| `contestacao-ganha`, `contestacao-perdida` | O caso decidido: o status dele na order (`reimbursed` ou `settled`) e o `coverage_applied` dizem o mesmo (P-2434); uma vez por resultado novo |
| `contestacao-sem-resultado` | O caso saiu de `in_process` na order sem resultado que a loja entenda (a API não diz o mesmo, ou um status que ela não conhece): o número da contestação, para conferir no painel do Mercado Pago (D-0117), no lugar do e-mail de prazo do caso novo; uma vez por caso a cada 30 dias |
| `contestacao-sem-prazo` | A leitura da contestação falhou de vez (o caso, ou a order sem o caso): o número da order, para conferir o prazo das provas no painel do Mercado Pago; uma vez por order a cada 30 dias |
| `contestacao-outro-pagamento` | A contestação de outro pagamento da mesma compra, que não é o do pedido, com o valor dele; com a compra paga ou não; uma vez por pagamento |
| `alerta-de-fraude`, `alerta-de-fraude-sem-pedido`, `alerta-de-fraude-de-novo`, `alerta-de-fraude-depois-de-liberar` | O aviso "Alertas de fraude": com a compra achada (o pedido ganha a marca "não envie"), só com os números para procurar no painel do Mercado Pago, ou outro alerta para um pagamento que já tinha um, antes ou depois de o dono liberar o pedido; uma vez por alerta |
| `reclamacao` | O aviso "Reclamações": o número da reclamação e o prazo de 3 dias úteis para responder no painel do Mercado Pago; uma vez por reclamação |
| `estorno-sem-pedido` | Contestação ou estorno parcial de um pagamento pendente, ou qualquer estorno ou contestação de uma tentativa fechada sem pedido; uma vez por detalhe novo. O estorno total de um pagamento pendente só fecha a tentativa, sem aviso. Também sem aviso: o reembolso inteiro de uma tentativa com dinheiro sem pedido, quando quem o lê é o "Pagar" ou `/checkout/anterior`, ou quando a compra tem mais de um pagamento e a tentativa não tem o id gravado; aí só se grava o detalhe, e ela é liberada. A contestação de outro pagamento da mesma compra tem o aviso dela, `contestacao-outro-pagamento` ([estorno e contestação](pedido-e-pagamento.md#estorno-e-contestação)) |
| `aprovado-sem-pedido`, `valor-diferente` | Marca gravada na tentativa; ou aprovado sem tentativa livre na loja ([abaixo](#aprovado-sem-tentativa-na-loja)) |
| `valor-ilegivel` | A marca `valor diferente` gravada de um aprovado cujo valor a loja não conseguiu ler (um formato novo do MP): pode ser uma venda certa, e o e-mail manda conferir antes de reembolsar |
| `pedido-nao-criado` | A criação do pedido de um pagamento aprovado falhou, foi desfeita, e a aprovação tem mais de 30 minutos ([abaixo](#pedido-que-a-loja-não-consegue-criar)); uma vez por pagamento |
| `total-pago-diferente` | Pedido criado (ou já criado, se a tentativa voltou a pendente) de um pagamento cujo total pago no MP (`total_paid_amount`) é diferente do valor da tentativa: juros pagos pela cliente (a loja oferece parcelas sem juros) ou arredondamento; o e-mail traz o valor da compra e o total pago, e diz que a marca do pedido (dobro, sem estoque) vale mais (na mesma transação do pedido; um aviso por liquidação) |
| `cartao-em-analise` | Cartão em análise há mais de 48 h que o MP não deixou cancelar (conferência periódica); a cliente já pode pagar de novo (D-0107) |
| `cartao-parado` | Cartão pendente no MP há mais de 1 h que a loja não conseguiu cancelar (conferência periódica) |
| `cartao-sem-conferencia` | Cartão há mais de 1 h numa situação que a loja não conhece, ou lido sem a referência dele (conferência periódica) |
| `pix-em-analise` | Pix em análise no MP criado há mais de 24 h (conferência periódica; a tentativa segue aberta) |
| `pix-aberto` | A fila desistiu de cancelar os outros Pix do carrinho pago (a 1ª e 5 novas tentativas falharam, P-1157) |
| `pix-antigo-aberto` | A fila desistiu de cancelar o Pix antigo de um checkout mudado (a tarefa com `only`); o carrinho não foi pago |

### O e-mail que não saiu aparece no painel

A tarefa `avisoAoDono` ou `confirmarDesistencia` que falhou de vez fica no banco com o erro, e o topo do Painel de Controle a mostra, sem depender de e-mail (D-0113; `failedAlerts` em `src/payments/jobs/failedAlerts.ts`): o assunto, a data, os links e o id do pagamento, com o botão "Já resolvi".

- A confirmação da desistência e o aviso ao dono de que ela não chegou são uma linha só por pedido.
- A tarefa que o dono cancelou não aparece.
- "Já resolvi" (`POST /api/avisos-por-email/:id/resolvido`, só do admin) grava a marca `alertResolved` na tabela dos limites, por 10 anos. Só esconde a linha: a tarefa e o erro ficam no banco. Trocar o `PAYLOAD_SECRET` desfaz as marcas, e os avisos já resolvidos voltam à lista.
- Sem conseguir ler o banco, o painel abre com a frase "Não foi possível ler os avisos por e-mail que não saíram. Recarregue a página." no lugar da lista, e o log diz.

### A contestação ou o estorno lido sem o detalhe

O Mercado Pago pode mandar o detalhe (`status_detail`) numa leitura e não na seguinte (`applyIssue` em `src/payments/mercadopago/settle.ts`):

- Se a última leitura no histórico da tentativa tem o mesmo status, a leitura sem o detalhe não grava nem avisa: o detalhe gravado fica.
- Senão, avisa uma vez. A contestação é gravada como em andamento (`in_process`, o 1º estado dela), e o detalhe `in_process` que vier depois não avisa de novo; outro detalhe (a resolução) avisa.

### O aviso entra junto do que o causou

O aviso entra na mesma transação do que o causou (o pedido, a marca, o detalhe novo): se ele não entra na fila, nada é gravado, o erro sobe e o MP reenvia (`queueOwnerAlert`). No pedido pago, a leitura velha do estorno parcial, depois do total, não muda nada nem avisa.

Ficam fora da transação, e a falha ao enfileirar só vai ao log, com os ids:

- os da fila que desistiu: `pix-aberto`, `pix-antigo-aberto`, `desistencia-sem-email` e `alerta-de-fraude-sem-pedido` (se a falha acontece ao encerrar uma tarefa presa e o banco falha logo depois, o dono pode receber 2);
- os 5 que saem no máximo 1 vez por hora: `mp-conta`, `recusas-loja`, `sem-ip`, `limites-na-memoria` e `senhas-erradas`;
- os que saem 1 vez por dia: `emails-perto-do-limite` e os 5 do frete (`frete-token`, `frete-sem-origem`, `frete-limite`, `produto-sem-medidas` e `variacao-sem-medidas`), que nunca mudam a resposta da cotação;
- o do estorno de uma tentativa achada agora pela referência.

O `pedido-nao-criado` e o `contestacao-sem-prazo` entram depois de o que os causou ser desfeito: numa transação própria, com a contagem de cada um.

### Aprovado sem tentativa na loja

Um aviso por pagamento, só com o id dele, e só com a loja no ar. Fora dela, só o alerta no log: a conta de teste do MP é dividida com os testes (P-1159). A contagem `paymentAlert`, de 30 dias, fica na tabela dos limites, gravada na transação do aviso por `firstInWindow` (`src/lib/rateLimit/index.ts`): avisos do MP repetidos ou ao mesmo tempo não repetem o e-mail; o aviso que não entra na fila desfaz a contagem, e o reenvio do MP avisa.

### Pedido que a loja não consegue criar

Quando a criação do pedido falha, a liquidação é desfeita inteira e o erro sobe: o Mercado Pago reenvia o aviso e a conferência periódica relê a tentativa. O que o `approve` faz a mais, depois de desfazer (`reportOrderFailure` em `src/payments/mercadopago/settle.ts`):

- **O log da causa**, a cada falha: "Pagamento aprovado: falha ao criar o pedido", com a tentativa, o id do pagamento, o nome e o código do erro, a etapa em que parou (`tomada`, `carrinho`, `estoque`, `pedido`, `fechamento`, `aviso` ou `commit`) e os nomes do que o erro recusou (`failedFields` em `src/lib/safeErrorFields.ts`: o caminho dos campos do erro de validação e a coluna, a restrição e a tabela do Postgres). Nunca valor nem mensagem.
- **O e-mail ao dono**, quando a aprovação lida no Mercado Pago tem mais de 30 minutos (D-0102, `ORDER_ALERT_AFTER_MS`; sem a hora dela, conta a criação da tentativa): a 1ª falha depois do prazo avisa. Uma vez por pagamento, pela contagem `paymentAlert` (chave `pedido-nao-criado:` e o id do pagamento). A tentativa não ganha marca: nada muda no que barra a cliente (D-0100), e a loja segue tentando.

O aviso entra numa transação própria: a tentativa é lida de novo, a contagem é gravada e o aviso entra na fila, tudo junto. Não avisa se a tentativa já virou pedido, se foi encerrada (ela tem o aviso do "aprovado sem pedido") ou se já existe um pedido que aponta para ela. Se a fila recusa, a contagem volta, a falha vai ao log e a falha seguinte avisa; o erro que sobe é sempre o da liquidação. No webhook (que responde 500) e no estado da compra (que segue "aguardando"), a falha sai antes do `kickPaymentQueue`: o e-mail sai na rodada seguinte da fila. O "Pagar" e o `/checkout/anterior` a adiantam.

Ficam de fora: a liquidação dentro da transação de quem chama (só o log; quem chamou desfaz), a tentativa já encerrada (o ramo do "aprovado sem pedido") e as falhas antes da liquidação (achar a tentativa, a marca do valor diferente, abrir a transação do banco). Com o banco fora do ar, ou sem conexão livre, não há e-mail, porque a fila mora nele: fica o log (P-2442).

O que o aviso não garante:

- A releitura não vê a liquidação de outro que ainda não gravou: o e-mail pode sair logo antes de o pedido nascer. O texto manda olhar o painel primeiro.
- A contagem fica mesmo se o e-mail nunca sair (o Resend fora por mais tempo que as novas tentativas da fila): sobram o alerta no log e a linha no [painel](#o-e-mail-que-não-saiu-aparece-no-painel), e esse pagamento não avisa de novo por 30 dias (P-2442).
- A falha que dura mais de 30 dias avisa de novo.
- A loja não tenta para sempre: a tentativa recusada (`failed`) cujo pagamento foi aprovado depois só é relida pela conferência periódica por 7 dias depois da última gravação dela (`RECHECK_CLOSED_MS` em `src/payments/jobs/paymentCheck.ts`). Passado isso, só um aviso novo do Mercado Pago a faz ler de novo. A tentativa aberta (`pending`) segue lida sem prazo.
- Se o commit valeu e só a resposta dele se perdeu, o pedido existe e o log diz "falha ao criar o pedido" (P-2456): por isso o e-mail manda olhar o painel primeiro.

### Os que ficam só no log

Os alertas fora da tabela não vão por e-mail. Exemplos: Pix de carrinho já comprado que não entrou na fila, desafio do 3DS sem endereço, pagamento que aparece depois de a tentativa fechar, Pix sem código que venceu. Listar todos e decidir um por um quais vão ao Sentry ou ao e-mail: P-2442.
