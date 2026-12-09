# Layout

> Objetivo: grade, larguras, breakpoints e colunas. · Ler antes de: mexer em grade, coluna, breakpoint ou resumo preso. · Fonte de verdade de: o layout das páginas.
> Conferido contra o código em: 2026-12-07, commit 73e07d0. Texto movido sem mudança do antigo doc de design (fase 4); onde algo foi corrigido, a seção "Correções da migração" no fim diz o quê.

## Layout

1. Mobile-first. Breakpoints **só os padrões do Tailwind** (`tests/int/breakpoints.int.spec.ts` reprova `min-[900px]:`, `max-[…]:`, `@[…]:`, `@media` com largura solta, inclusive `(width >= …)`, e largura de tela em JS, `innerWidth`, nas pastas base). Os protótipos usavam valores soltos; a troca:

   | Protótipo (`max-width`) | Agora | Muda o quê |
   |---|---|---|
   | 640 px | abaixo de `sm` (640) | celular estreito: rótulos curtos ("Adicionar") |
   | 720 px | abaixo de `md` (768) | grade em 2 colunas, respiro lateral menor |
   | 900 px | abaixo de `lg` (1024) | filtros em gaveta; produto, carrinho e checkout em 1 coluna; cabeçalho compacto |
   | 960 px | abaixo de `lg` (1024) | carrinho em 1 coluna (unido ao 900: diferença de 60 px não justifica outro corte) |

   `xl` (1280): a loja chega a 1240 px e para de crescer.
2. Funciona em 320 px sem rolagem lateral.
3. Grade de cartões: 2 colunas no celular, 3–4 a partir de `md`/`lg` (vitrine da home: 4 a partir de `lg`; catálogo: 3 a partir de `md`, como o `.plp-grid`, e a partir de `lg` ao lado da coluna de filtros de 250 px).
   - Filtros: gaveta no celular, coluna lateral a partir de `lg`. A coluna **não fica presa** (o protótipo usa `position: sticky; top: 150px`): mais alta que a tela (muitos Orixás, zoom de 200 %/reflow do WCAG), esconderia as últimas opções, e uma rolagem própria cortaria o anel de foco e as áreas de toque.
   - Caminho "Você está aqui" (`Breadcrumb`) com os dados estruturados (`BreadcrumbList`) no topo da página.
   - Na troca de página (paginação, gaveta aplicada) e quando um filtro sai por um link que some da página (chip, "Limpar tudo", "Limpar todos os filtros": o Next não move o foco, que cairia no `body`) o foco vai à **seção dos resultados**, com o anel do token `foco` em `focus:` (foco por script não acende `:focus-visible` em todo navegador); `focusResults()` põe o `tabindex="-1"` na hora e tira no blur (fixo no HTML, o clique do mouse no vão da lista focaria a seção e acenderia o anel); o título dela ("Lista de produtos") só dá o nome à seção, porque o protótipo não tem título visível ali.
   - Os chips de filtro ativo têm chave estável (os que ficam não remontam) e `min-h-8` (nome em 2 linhas cresce a pílula). "Limpar filtros" (coluna e gaveta) é botão `secondary` em pílula com borda `borda-padrao` (Tokens 12): age sobre a escolha, não navega; os chips e o "Limpar tudo" da barra são links.
   - A gaveta tem a própria região `role="status"` ("N produtos", só para o leitor), porque a da barra fica inerte atrás do modal.
   - Desvios do `categoria.html`, com motivo: separador "/" do caminho sem `opacity: 0.5` (`texto-secundario` cheio: opacidade não vira estado, e o separador é decorativo); hover do link do caminho em `destaque-texto` (o `gold-600` do protótipo não tem 4,5:1 como texto); `main` com `pb-14` em vez dos 120 px (eram para o botão "Aplicar" fixo do celular, que aqui fica dentro da gaveta); cada linha do caminho tem 44 px (a área de toque de "Início" acaba onde a 2ª linha começa; numa linha só, nada muda, mas quando o nome quebra em 320 px as linhas ficam 24 px mais afastadas).
   - As rotas `/categoria/[slug]` e `/shop` **não têm `loading.tsx`**: ele abre um Suspense e a resposta sai 200 antes do `notFound()`/`permanentRedirect()` (404 e 308 virariam "soft"); entre filtros a tela antiga fica na transição.
4. Página de produto: galeria em cima no celular, imagem × info lado a lado a partir de `lg` (ver Página de produto).
5. Carrinho e checkout: 1 coluna no celular; a partir de `lg`, tarefa + resumo lado a lado (`grid-cols-tarefa-resumo`: tarefa fluida + `coluna-resumo`, 340 px; o protótipo do carrinho usa 360).
   - Resumo sempre alcançável: no celular do carrinho, a barra presa (Carrinho 11); a partir de `lg`, o resumo do carrinho fica preso ao rolar, 16 px abaixo da faixa presa do cabeçalho, e nunca passa da tela (altura máxima = tela − cabeçalho preso − 32 px); mais alto que isso (zoom, espaçamento de texto, tela baixa), rola por dentro.
   - A coluna de filtros (3) recusa a rolagem própria; o resumo pode, porque é curto (poucos controles; a rolagem só aparece em caso extremo) e o respiro de 20 px (`p-5`) com a margem de rolagem de 8 px em cada controle (`lg:**:scroll-my-2`) deixa inteiro o anel de foco (4 px para fora) do controle que entra rolando.
   - Margem no controle, não `scroll-padding` no resumo: vale para as duas rolagens, a do resumo e a da página (antes de o resumo prender, "Finalizar compra" parava rente à base da tela, com o anel cortado).
   - O resumo preso foi provado só no Chromium (e2e em 1280 × 420, `tests/e2e/cart.e2e.spec.ts`); outros navegadores sem prova.
   - O esqueleto do resumo fica preso igual, mas corta em vez de rolar (área de rolagem sem controle vira parada do Tab no Chrome).
