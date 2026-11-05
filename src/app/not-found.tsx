import Link from 'next/link'

/**
 * Fronteira de 404 acima das duas root layouts. Sem este arquivo, o Next põe o
 * 404 padrão dele (em inglês) nessa fronteira, embutido no RSC de toda página.
 * Na prática ela não renderiza: a loja tem o `(app)/not-found.tsx`, o painel o
 * dele, e endereço sem rota cai no `global-not-found.tsx`. Sem fontes, CSS nem
 * componentes da loja de propósito: o que entra aqui entra no bundle de TODAS as
 * rotas, inclusive o painel (o CSS da loja chegou a ser pré-carregado no /admin por aqui).
 */
export default function RootNotFound() {
  return (
    <html lang="pt-BR">
      <body>
        <main id="conteudo">
          <h1>Página não encontrada</h1>
          <p>
            Este endereço não existe ou mudou de lugar. Pela página inicial você chega às categorias
            e aos produtos da loja.
          </p>
          <Link href="/">Voltar para a página inicial</Link>
        </main>
      </body>
    </html>
  )
}
