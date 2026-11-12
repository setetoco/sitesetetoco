/**
 * Começo da rodada do e2e, com o `webServer` já de pé (o Playwright sobe o servidor
 * antes do `globalSetup`): compila a rota da API do Payload (`/api/[...slug]`) uma
 * vez, fora dos testes. O dev compila a rota na 1ª chamada (medido: 1,5–1,9 s, uma
 * vez mais de 5 s) e, sem isto, quem pagava era o 1º teste a usar a API pelo
 * navegador (`GET /api/users/me` do provider, depois `POST /api/carts`), dentro do
 * prazo de 5 s do `expect`. Um GET sem login só lê (responde `user: null`): nada é
 * gravado no banco de teste.
 */
export default async function globalSetup(): Promise<void> {
  const response = await fetch('http://localhost:3000/api/users/me')
  await response.arrayBuffer()
}
