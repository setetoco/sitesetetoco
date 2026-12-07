/**
 * O prazo de um pagamento (G10a-2, decisão do dono de 07/12/2026), um só para a tela e o
 * servidor: quanto a tela espera a resposta do `initiate` (`api.ts`) e quanto vale a marca
 * de "pagamento em andamento" do carrinho (`src/payments/mercadopago/inFlight.ts`). Passa do
 * caminho mais longo do servidor com uma tentativa anterior a conferir, o Pix na tela
 * trocado pelo cartão (anti-robô 5 s + frete 8 s + leitura do Pix 21 s + cancelamento 10 s +
 * nova leitura 21 s + criação 25 s = 90 s; o teste soma os tetos do código). Fica de fora o
 * carrinho com mais de uma tentativa anterior a conferir (raro). Só número: roda também no
 * navegador.
 */
export const PAYMENT_DEADLINE_MS = 100_000
