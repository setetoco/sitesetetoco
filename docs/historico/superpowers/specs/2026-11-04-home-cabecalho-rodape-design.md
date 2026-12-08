# Etapa 6 — Home, cabeçalho e rodapé (design)

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

Data: 04/11/2026. Roadmap: etapa 6 (escopo 20).

## Intenção

O dono quer ver a loja "de verdade" o quanto antes: a home **idêntica** ao protótipo `docs/prototypes/home.html` (todos os blocos, itens e títulos, na mesma ordem), e depois configurar e ajustar pelo painel. O protótipo é a referência visual; o conteúdo fictício dele (preços, avaliações, depoimentos, números, cupons, CNPJ, WhatsApp) é só **exemplo visual** para dar noção de como fica com a loja funcionando. Não vai para o ar.

Resultado esperado: abrir `localhost:3000` e ver a home do protótipo, com cabeçalho e rodapé do protótipo em todas as páginas da loja; trocar textos, slides, links e produtos pelo painel, sem código.

## Metas

1. Home, cabeçalho e rodapé idênticos ao protótipo em layout, ordem, títulos, itens e visual (com tokens de `tokens.css`).
2. Todo conteúdo editável pelo painel (globais e blocos); o seed de desenvolvimento preenche com o conteúdo do protótipo.
3. Conteúdo de exemplo nunca aparece em produção.
4. O que já tem dado real funciona de verdade: categorias, produtos, carrinho, login.
5. Itens do roadmap da etapa 6: logo da marca no cabeçalho e rodapé, `error.tsx` e `not-found.tsx` com `EmptyState`, bloco Banner com tokens (sai a exceção `bg-*/30`), axe na página inteira.

## Não-metas

- Funcionalidade real de: blog, newsletter (envio de e-mail/cupom), ofertas/promoções, favoritos, avaliações, busca completa (etapa 7), filtros e submenus com dados por Orixá/material/cor (etapa 7), carrinho completo (etapa 9), frete (etapa 10).
- Fotos reais (etapa 22). Políticas e páginas institucionais (etapa 21).

## Anti-metas (falha mesmo se "funcionar")

- Um exemplo fictício visível no site de produção (depoimento, nota, "Restam 4", CNPJ falso, cupom, "+12 mil pedidos").
- Fugir do protótipo sem motivo de acessibilidade.
- Mudança de layout ao carregar ou ao rolar (CLS).
- Algo que gira sozinho sem botão de pausa.

## Restrições (do projeto)

- Tokens só de `tokens.css`; guardas de cor, escala, z-index e breakpoints valem (as novas pastas entram em `tests/helpers/guarded.ts`).
- WCAG 2.2 AA vale mais que o protótipo (`docs/design.md`, Identidade 2): onde o protótipo falha (auditoria em `docs/design-audit.md`, seção home.html e "Problemas comuns"), corrigir mantendo o visual.
- Texto em pt-BR; preço pelo `Price`; foto pelo `StoreImage`; ícone pelo `Icon`; botão pelo `ui/button` (dourado no máximo 1 por tela).
- "Pronto (toda etapa)" do `CLAUDE.md`: testes antes do código, axe sem violações, toque ≥ 44 px, sem rolagem lateral em 320 px, screenshots 1440/320 em `~/Downloads`, revisor independente.

## Decisões do dono

1. Home idêntica ao protótipo, com todos os blocos; ajustar depois.
2. Conteúdo fictício = exemplo visual, só em desenvolvimento.
3. Hero: texto fixo à esquerda (o do protótipo) + carrossel à direita com os **12 Orixás** do protótipo (nome + "Trono"). O dono sabe que a lista dos 12 Tronos é de uma escola só.
4. Slides começam com o desenho provisório do protótipo (heptagrama + nome + Trono); fotos reais entram depois pelo painel.
5. Carrossel troca sozinho a cada 6 s, com botão de pausar. Pacote `embla-carousel-autoplay` aprovado (registrar em `docs/stack.md`; respeitar `minimumReleaseAge`).
6. Bloco "Mais vendidos": enquanto não houver vendas, mostra produtos sorteados; troca sozinho para os mais vendidos de verdade quando houver dados (ver Comportamentos 3).
7. "Compre por finalidade" com os 4 cartões e nomes do protótipo, inclusive "Proteção". ⚠️ Conflita com "Bloqueia publicação" do `docs/design.md` (promessa de resultado espiritual): revisar antes do lançamento (etapa 24).
8. Sem redes sociais por enquanto.
9. Tudo que for texto, link, slide ou produto deve ser fácil de trocar depois (painel).

## Conteúdo: real × exemplo

Regra única: **cada bloco ou item tem um campo "Conteúdo de exemplo" (checkbox) no painel.** O seed marca como exemplo tudo que é fictício. Marcado como exemplo:
- em desenvolvimento: aparece igual ao protótipo, com um selo pequeno "EXEMPLO" no canto do bloco;
- em produção (`NODE_ENV === 'production'`): não é renderizado.

Assim, mesmo que o banco de desenvolvimento vá para produção por engano, nenhum exemplo aparece. O `pnpm check:launch` passa a acusar também os textos fictícios do protótipo que estiverem no código (seed) — eles saem antes do lançamento (item 24).

| Parte do protótipo | Real (todos os ambientes) | Exemplo (só dev, com selo) |
|---|---|---|
| Barra de avisos (3 frases girando, botão fechar) | estrutura, giro, pausa, fechar; frases editáveis no painel | as 3 frases do protótipo (frete grátis R$ 199, cupom BEMVINDO, 6x) |
| Cabeçalho: logo, busca, Entrar, Carrinho | logo da marca (`Logo.tsx`), Entrar/conta, carrinho com contagem real | — |
| Cabeçalho: WhatsApp, Favoritos | WhatsApp aparece sozinho quando `brand.whatsapp` tiver número | Favoritos; WhatsApp com número de exemplo |
| Busca (paleta de comando, atalho `/`) | abre, digita, Enter leva a `/shop?q=…` | sugestões ("firma iemanjá", chips) |
| Menu de categorias + Institucional | 8 categorias da coleção `categories`, links para a página da categoria | submenus (colunas "Por linha", "Por material"…, cartão de destaque) e links do Institucional |
| Mini-carrinho | itens reais do carrinho do plugin, subtotal, "Finalizar compra" | barra "falta R$ X para frete grátis", "Ver carrinho completo" |
| Gaveta do celular | igual ao protótipo, com categorias reais | Favoritos, WhatsApp de exemplo |
| Categorias populares (ícones) | 8 categorias reais, "Ver todas" | — |
| Hero: texto + carrossel dos 12 Orixás | texto, botões e slides editáveis no painel | — (o texto do protótipo entra como conteúdo inicial do seed, não como exemplo) |
| Destaques abaixo do hero (3 cartões: Kit completo, Pedra da semana, Essencial) | cada cartão pode apontar para um produto real (preço vem do produto) | os 3 cartões do protótipo com preços fixos |
| Mais vendidos (abas + 8 cards) | produtos reais (sorteio → mais vendidos), abas por categoria | notas/estrelas, preço antigo, "-23%", "Restam 4", selo "Mais vendido" |
| Compre por finalidade (4 cartões) | cartões editáveis (título, texto, link, foto) | — (conteúdo do protótipo como inicial; "Proteção" ver decisão 7) |
| A história por trás (editorial) | editável | texto e preço do protótipo |
| Ofertas da semana | — | bloco inteiro |
| Quem compra, recomenda (números + depoimentos) | — | bloco inteiro |
| Saberes do axé (blog) | — | bloco inteiro |
| Newsletter "Assine e ganhe" | — | bloco inteiro; o envio não guarda nada, só mostra a mensagem de sucesso |
| Rodapé: faixa de confiança | — | as 4 frases (frete grátis, troca 30 dias, 100% seguro, WhatsApp) |
| Rodapé: marca + texto, formas de pagamento | logo, texto editável; formas reais em texto (Pix, Visa, Master, Elo) | "Boleto" |
| Rodapé: colunas Categorias / Institucional / Ajuda | Categorias reais; "Acompanhar pedido" real | links de Institucional e Ajuda que ainda não têm página |
| Rodapé: texto de SEO | editável | texto do protótipo |
| Rodapé: linha legal | ano, nome da marca, "Feito com axé no Brasil" | CNPJ |

## Comportamentos

1. **Carrossel do hero:** `ui/carousel.tsx` (Embla) + `embla-carousel-autoplay`, 6 s. Botão "Pausar"/"Reproduzir" visível, com rótulo em pt-BR. Para no hover e no foco. Com `prefers-reduced-motion`, nasce parado e o botão mostra "Reproduzir". Sem `aria-live` anunciando cada troca (falha da auditoria).
2. **Barra de avisos:** gira as frases (5 s, como o protótipo) com botão de pausa; fecha com "Fechar aviso". Altura reservada (sem pular).
3. **Mais vendidos automático:** conta itens de pedidos **pagos** dos últimos 30 dias. Com ≥ 8 produtos diferentes vendidos no período, mostra os mais vendidos com o título "Mais vendidos". Abaixo disso, sorteia entre produtos publicados com estoque, troca o sorteio 1 vez por dia, e o título vira "Destaques" (chamar sorteio de "Mais vendidos" seria número inventado). Mínimo e janela em uma constante (decisão minha: 8 e 30 dias). Em dev, se marcado como exemplo, mostra os cards do protótipo.
4. **Cabeçalho preso no topo:** condensa ao rolar como o protótipo, mas sem animar altura que empurre a página (sem CLS); foco nunca escondido atrás dele (`scroll-padding`).
5. **Submenus e gavetas:** teclado completo, Esc fecha, foco volta ao gatilho; gaveta fechada `inert`.
6. **Busca no celular:** com botão de fechar (falha da auditoria).

## Qualidade medida (decisão do dono)

1. **Velocidade:** na home, no celular (perfil de rede lenta do Playwright/Lighthouse), LCP ≤ 2,5 s, CLS ≤ 0,1 e INP ≤ 200 ms. Medido em teste automatizado, não no olho. Hero: 1º slide carregado com prioridade, os outros sob demanda; JavaScript só nas partes interativas (carrossel, barra, menus, busca, carrinho).
2. **Nunca quebrada:** bloco sem dados (sem produto, sem categoria, sem slide) não é renderizado. Nada de seção vazia, título sem conteúdo ou erro na tela.
3. **Atualização rápida:** salvar no painel atualiza a home em segundos, mantendo a página em cache (revalidação ao salvar; home, cabeçalho e rodapé).
4. **SEO da home:** um único `h1` (o título do hero), títulos em ordem (`h2` por bloco), título e descrição da home editáveis no painel (plugin de SEO já instalado). Dados estruturados ficam na etapa 18.
5. **Erro isolado:** falha em um bloco (dado inválido, consulta que quebra) esconde só aquele bloco e é registrada no log do servidor; o resto da página funciona.

## Correções de acessibilidade sobre o protótipo (sem pedir de novo)

Da auditoria: foco com o token `foco` (não `gold-400`), contraste do preço dourado em cartão claro, pausa no hero e na barra, nomes acessíveis de Entrar/Carrinho no celular, link "Ir para o conteúdo" com `<main id tabIndex={-1}>`, alvos ≥ 44 px, sem rolagem lateral em 320 px, newsletter não apaga o campo nem põe erro no placeholder.

## Decisões minhas (o dono pode revisar)

- Selo "EXEMPLO" visível em dev nos blocos de exemplo.
- Botão "Ver mais vendidos" do hero leva ao bloco Mais vendidos da própria home.
- Ícones das categorias: no painel, cada categoria escolhe um ícone de uma lista do catálogo `Icon` (ícones novos no estilo do protótipo via `createLucideIcon`); sem ícone → heptagrama.
- No celular, a fileira de categorias rola para o lado dentro dela; o hero empilha (texto em cima, carrossel embaixo).
- Formas de pagamento em texto (o símbolo do Pix só com arquivo oficial, etapa 11).
- A home é uma página do painel (coleção `pages`, slug `home`) feita de blocos: o dono reordena, liga e desliga os blocos arrastando no painel.
- Slides do hero: cada slide aponta para um registro da coleção `orixas` (o seed já tem os 12) e tem a própria foto opcional. O rótulo do Trono vem de um campo novo `throne` do Orixá, com o texto exato do protótipo ("Trono do Conhecimento", "Trono da Lei e do Tempo"…), porque juntar "Trono da" + sentido erraria o português. Renomear o Orixá no painel atualiza o hero.
- Cabeçalho preso: fica preso só a linha principal e, no computador, o menu de categorias; a barra de avisos e a busca do celular rolam com a página. "Condensar" muda só sombra e slogan, nunca a altura (o protótipo encolhia a altura, o que faz a página pular).
- Títulos das colunas dos submenus não são títulos de seção (no protótipo eram `h3` antes do `h1`): viram rótulo da lista, para a ordem de títulos ficar certa para leitor de tela e Google.
- Botão do hero acompanha o modo do bloco de produtos: "Ver mais vendidos" quando os dados são reais, "Ver destaques" no sorteio (sem afirmação inventada).
- "Adicionar ao carrinho" nos cards é real (`ProductCard` + carrinho do plugin, com toast de erro). Produto com variações: o botão vira link para a página do produto ("Ver opções").
- Mini-carrinho: "Ver carrinho completo" é exemplo (a página do carrinho é da etapa 9); "Finalizar compra" leva a `/checkout`.
- Cartões de "Compre por finalidade": cartões livres (título, texto, link, foto). Até os filtros da etapa 7, o link padrão é `/shop`.
- Submenus do cabeçalho: exemplo nesta etapa. Já existem as coleções `orixas`, `materials` e `purposes` ligadas aos produtos; na etapa 7 (filtros) os submenus "Por Orixá" e "Por material" podem virar reais com elas.

## Para quem constrói decidir

- Como dividir as seções em tipos de bloco do Payload, desde que tudo seja editável no painel e os blocos antigos do exemplo que a home usa saiam ou sejam refeitos.
- Nomes de campos, componentes e arquivos; ordem dos passos do plano.
- Desenho dos ícones novos, dentro da regra de `docs/design.md` (Ícones 4).
