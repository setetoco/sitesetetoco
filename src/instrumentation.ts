/**
 * Roda 1 vez quando o servidor do Next sobe, antes de atender o 1º pedido (convenção do Next).
 *
 * Na loja no ar, confere que nada falta nem é de teste (src/lib/startup/readyToServe.ts): se
 * falta, escreve a lista dos nomes no log e encerra o processo com erro (`stopUnlessReady`: o
 * Next sozinho só registraria o erro e seguiria atendendo com 500). Só uma vez, no runtime Node
 * (o do servidor; o `register` também roda no Edge, se algo usar esse runtime). Confere também
 * que o build foi feito com os mesmos `NEXT_PUBLIC_*` que o navegador usa (`builtPublicValues`).
 *
 * A fila do pagamento não liga aqui: subir o banco e a configuração da loja neste arquivo criaria
 * uma 2ª cópia dos módulos dela (outra camada do build). Ela liga no 1º pedido à `/api` e, na
 * hospedagem, pelo agendador (etapa 23).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { builtPublicValues, stopUnlessReady } = await import('@/lib/startup/readyToServe')
  stopUnlessReady(process.env, builtPublicValues())
}
