/**
 * O prazo de um pagamento (G10a-2, decisão do dono de 07/12/2026): quanto a tela espera a
 * resposta do `initiate` (`api.ts`). O servidor tem o corte dele (`ATTEMPT_CUTOFF_MS`), e o
 * "Conferir" conta a partir deste prazo (`attemptCheck.ts`). Passa do caminho mais
 * longo do servidor com uma tentativa anterior a conferir, o Pix na tela trocado pelo cartão
 * (anti-robô 5 s + frete 8 s + conta do MP 8 s, só no 1º pagamento de cada servidor + leitura
 * do Pix 21 s + cancelamento 10 s + nova leitura 21 s + criação 25 s = 98 s; o teste soma os
 * tetos do código). Fica de fora o carrinho com mais de
 * uma tentativa anterior a conferir (raro). Só número: roda também no navegador.
 */
export const PAYMENT_DEADLINE_MS = 100_000

/**
 * Por quanto tempo, no mínimo, o "Conferir" da tela repete sem achar nada antes de concluir
 * (decisão do dono, 07/12/2026); e ele nunca conclui antes de `PAYMENT_DEADLINE_MS` + este
 * tempo, contado do envio do clique (`attemptCheck.ts`).
 */
export const CHECK_WINDOW_MS = 10_000

/**
 * Até quando, contado da chegada do pedido, o servidor ainda cria a tentativa (D-0049: a
 * tentativa pendente é a marca de "em andamento"). O "Conferir" só diz "não encontramos"
 * depois de `PAYMENT_DEADLINE_MS` + `CHECK_WINDOW_MS` do envio (`attemptCheck.ts`): a
 * tentativa criada até este corte aparece a ele, com até 20 s de atraso na chegada do pedido;
 * o pedido que chega tarde à criação não cobra.
 */
export const ATTEMPT_CUTOFF_MS = PAYMENT_DEADLINE_MS - CHECK_WINDOW_MS

/**
 * O teto da pergunta do Pix aberto (`POST /checkout/pix-aberto`): passou, a rota responde "não sei"
 * (503), e a tela oferece "Tentar de novo". Sem ele, a leitura, o cancelamento e a nova leitura no
 * Mercado Pago somam mais de 50 s (21 + 10 + 21), e a tela, que desiste antes, seguiria como se
 * não houvesse Pix. A tela espera um pouco mais que este teto.
 */
export const OPEN_PIX_CEILING_MS = 15_000

/**
 * Quanto a tela espera a pergunta do Pix aberto: o teto da rota, mais a margem da rede e do que a
 * rota faz antes dele (login, limites e o carrinho). Sem resposta, "não se sabe", nunca "nenhum".
 */
export const OPEN_PIX_WAIT_MS = OPEN_PIX_CEILING_MS + 5_000

/**
 * Quanto a tela espera uma consulta do checkout (o estado da compra, o pagamento anterior, a
 * tentativa do clique) antes de tratá-la como sem resposta, "não se sabe" (a espera segue). Passa
 * do caminho mais longo dessas rotas: o pagamento anterior lido, cancelado e lido de novo no
 * Mercado Pago (21 + 10 + 21 s).
 */
export const CHECKOUT_READ_WAIT_MS = 60_000

/**
 * O código na tela venceu, e a última consulta da folga ficou sem resposta (erro, limite, sem
 * conexão): a tela segue conferindo, e confere de novo a cada este tempo, até uma resposta (B15).
 * "Não sei" nunca vira "venceu": o Pix pago no último segundo ainda chega à Confirmação.
 */
export const UNANSWERED_RECHECK_MS = 30_000
