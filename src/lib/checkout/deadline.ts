/**
 * O prazo de um pagamento (G10a-2, decisão do dono de 07/12/2026), um só para a tela e o
 * servidor: quanto a tela espera a resposta do `initiate` (`api.ts`). Passa do caminho mais
 * longo do servidor com uma tentativa anterior a conferir, o Pix na tela trocado pelo cartão
 * (anti-robô 5 s + frete 8 s + leitura do Pix 21 s + cancelamento 10 s + nova leitura 21 s +
 * criação 25 s = 90 s; o teste soma os tetos do código). Fica de fora o carrinho com mais de
 * uma tentativa anterior a conferir (raro). Só número: roda também no navegador.
 */
export const PAYMENT_DEADLINE_MS = 100_000

/**
 * Por quanto tempo o "Conferir" da tela repete sem achar nada antes de concluir (decisão do
 * dono, 07/12/2026).
 */
export const CHECK_WINDOW_MS = 10_000

/**
 * Até quando, contado da chegada do pedido, o servidor ainda cria a tentativa (D-0049: a
 * tentativa pendente é a marca de "em andamento"). Passado o prazo da tela, ela desistiu e o
 * "Conferir" pode ter dito "não encontramos": o pedido que chega tarde à criação não cobra.
 * Fica `CHECK_WINDOW_MS` antes do prazo da tela, para a tentativa criada no último instante
 * ainda aparecer ao "Conferir" que começa quando a tela desiste.
 */
export const ATTEMPT_CUTOFF_MS = PAYMENT_DEADLINE_MS - CHECK_WINDOW_MS
