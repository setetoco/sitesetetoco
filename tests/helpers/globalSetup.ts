import { STORE_URL } from './storeUrl'

/**
 * Começo da rodada do e2e, com o `webServer` já de pé (o Playwright sobe o servidor
 * antes do `globalSetup`): compila as rotas que os testes usam uma vez, fora dos testes.
 * O dev compila cada rota na 1ª chamada, e quem pagava era o 1º teste a chegar a ela:
 * - a rota da API do Payload (`/api/[...slug]`; medido: 1,5–1,9 s, uma vez mais de 5 s),
 *   pelo navegador (`GET /api/users/me` do provider, depois `POST /api/carts`), dentro do
 *   prazo de 5 s do `expect`;
 * - as páginas da loja e do checkout, que um teste pode abrir pela 1ª vez num clique
 *   (ex.: "Voltar ao pagamento" da Confirmação leva ao `/checkout/pagamento`): com a
 *   compilação fria e a máquina ocupada, ela passou dos 30 s do teste uma vez
 *   (fechamento da etapa 11, 07/12/2026); "Meus pedidos" (`/orders` e o pedido) entrou depois de,
 *   com o cache frio, a `/orders` ficar 25,7 s compilando (atualização do Next, 17/12/2026), e as
 *   sugestões da busca (`/busca/sugestoes`) depois de 6,1 s compilando num teste do carrinho;
 * - as rotas da conta que um clique chama pela 1ª vez (só POST: o GET responde 405, mas compila):
 *   a desistência ("Confirmar desistência"; medido: 8,5 s fria, 0,1 s depois), a saída ("Sair da
 *   conta" da `/logout`: ficou mais de 5 s em "Saindo da sua conta…" na 1ª da rodada, /pronto da
 *   parte 7, 17/12/2026; 25–33 ms depois), o cadastro e o código do e-mail.
 * Só GETs sem login: o servidor só lê (a página de produto e a de categoria inexistentes
 * respondem 404, mas compilam a rota; a Confirmação com uma referência que não existe
 * mostra o estado pela tela). Nada é gravado no banco de teste.
 */
const ROUTES = [
  '/api/users/me',
  '/',
  '/shop',
  '/busca?q=vela',
  '/busca/sugestoes?q=vela',
  '/categoria/aquecimento-da-rota',
  '/produto/aquecimento-da-rota',
  '/carrinho',
  '/checkout/entrega',
  '/checkout/pagamento',
  `/checkout/confirmacao/${crypto.randomUUID()}`,
  '/orders',
  '/orders/aquecimento-da-rota',
  '/login',
  '/create-account',
  '/logout',
  '/conta/desistencia',
  '/conta/sair',
  '/conta/cadastro',
  '/conta/codigo',
]

export default async function globalSetup(): Promise<void> {
  for (const route of ROUTES) {
    const response = await fetch(`${STORE_URL}${route}`)
    await response.arrayBuffer()
  }
}
