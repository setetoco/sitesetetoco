/**
 * A falha diz que os e-mails da loja pararam? Não: as recusas daquele endereço ou daquela mensagem
 * (400, 422). Sim, todo o resto: a chave (401, 403, e a que não é uma chave válida, que responde
 * 400 e chega aqui com o código próprio de `failureCode`, em `email.ts`), a cota ou o ritmo (429), o
 * Resend fora (5xx), sem resposta no prazo ou sem rede (o código da falha não é um status) e a
 * resposta que a loja não espera (na dúvida, o dono fica sabendo; o envio seguinte que dá certo
 * tira a marca).
 */
export function marksEmailFailure(code: string | undefined): boolean {
  const status = /^http_(\d{3})$/.exec(code ?? '')?.[1]
  if (!status) return true
  const number = Number(status)
  return !(number === 400 || number === 422)
}
