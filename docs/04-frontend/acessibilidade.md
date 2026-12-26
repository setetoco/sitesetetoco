# Acessibilidade

> Objetivo: regras de WCAG 2.2 AA da loja. · Ler antes de: qualquer tela ou componente. · Fonte de verdade de: as regras de acessibilidade.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Acessibilidade (WCAG 2.2 AA)

1. Contraste: texto ≥ 4,5:1, borda/ícone/foco ≥ 3:1 (gate de contraste).
2. Foco sempre visível (anel do token `foco`, 2 px, opaco) e nunca escondido por header fixo ou modal. Componente não usa `outline-none` nem anel translúcido, e nenhum CSS próprio apaga o outline (o gate reprova, inclusive `outline: none` em `.css/.scss` e estilo inline).
   - Sobre superfície escura (`.superficie-escura`) o anel usa o token `foco-inverso`; painel claro dentro dela leva `foco-claro`, que devolve o anel normal.
   - Exceção: o `<main>` da moldura da loja (`StoreChrome.tsx`), que recebe o foco do "Ir para o conteúdo" e não mostra anel; a lista de exceções do gate fica em `scripts/contrast/focus.ts`.
   - Exceção: o `h1` `sr-only` das telas do checkout ("Entrega" e "Pagamento"; na Confirmação, o "Pedido" enquanto nenhum estado chegou) recebe o foco por script (Checkout 14) e não mostra anel, porque o título não aparece. Não é controle nem parada do Tab (`tabIndex={-1}`): o foco ali leva o leitor de tela ao título da tela nova, e o próximo Tab segue a partir dele.
3. Teclado faz tudo que o mouse faz. Alvo de toque ≥ 44 px em todo elemento clicável (chip, quantidade, botão de ícone, checkbox), medido por e2e em 320 px: a área clicável, a partir do centro, soma 44 px na largura e na altura (a medida é em cruz, e as telas de entrar, criar conta, senha e Minha conta, e o contato, ainda não a têm: P-1331). Visual menor (checkbox de 16 px) ganha área invisível (`::after`). Vale para o que abre em portal: opção de select (`min-h-11`, e2e com a lista aberta) e botão de fechar de modal e gaveta (`size-11`).
4. HTML semântico primeiro; ARIA só quando não basta. `lang="pt-BR"`.
5. Link "Ir para o conteúdo" em toda página com a moldura da loja, apontando para `<main id tabIndex={-1}>` (as páginas de erro soltas não têm cabeçalho a pular).
6. Botão só com ícone tem rótulo em PT-BR (ex.: "Fechar" no modal e na gaveta). Ícone decorativo fica oculto do leitor de tela.
7. Estado nunca só por cor: sempre com texto.
8. Modal/gaveta: foco entra, fundo inerte, Esc fecha, foco volta ao gatilho.
9. Animação some ou para com `prefers-reduced-motion` (regra global em `tokens.css`). Carrossel com movimento reduzido fica parado e só anda se o usuário pedir (o autoplay nasce parado; o auto-scroll sai). Conteúdo que se move tem pausa visível: `CarouselPlayPause` de `ui/carousel.tsx` (botão de ícone redondo de 44 px, com o fundo escuro do hero — o ícone segue visível sobre uma foto clara —, com nome "Pausar" / "Reproduzir": visível sem disputar com o hero); o mouse em cima e o foco só pausam enquanto duram, e a pausa pedida vale até o usuário pedir "Reproduzir". A barra de avisos (`Header/AnnouncementBar.tsx`) segue a mesma regra com o botão de ícone "Pausar avisos" / "Reproduzir avisos" (some com 1 aviso só) e não usa `aria-live` (o giro não interrompe o leitor de tela).
10. Toast: `aria-live` educado (sucesso) ou assertivo (erro). Erro crítico não some sozinho.
11. Tela nova passa por revisão de acessibilidade. Biblioteca acessível não tira a nossa responsabilidade (contraste, foco visível, rótulos, ordem do DOM).
