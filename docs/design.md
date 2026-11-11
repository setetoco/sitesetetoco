# Regras de design

Regras de visual, marca, texto e acessibilidade da loja. Vêm do projeto antigo (ADRs 0006, 0016, 0017, 0019, doc 19, `interface.md`, checklist de ética).

## Arquivos de referência

- Protótipos: `docs/prototypes/` (home, categoria, produto, carrinho, checkout-entrega, checkout-pagamento)
- Tokens do app: `src/app/(app)/tokens.css` (fonte única; ponte shadcn em `globals.css`)
- Auditoria dos protótipos: `docs/design-audit.md`
- Logo e favicon: gerados por `pnpm brand` (`scripts/brand/generate.ts`) a partir de `src/lib/brand.ts` e dos tokens → `public/brand/` (logo claro, escuro e só o símbolo), `public/icon.svg`, `public/favicon.ico`, `public/apple-icon.png` e `src/components/brand/logoGeometry.generated.ts` (geometria que `Logo.tsx` desenha; `compact` = símbolo + nome sem slogan, para o celular: `<Logo tagline={false} />`). Não editar os gerados à mão
- Marca (nome, tagline, WhatsApp): `src/lib/brand.ts` · categorias: coleção `categories` do painel (lista inicial do seed em `src/lib/categories.ts`) · pagamento (Pix, parcelas): `src/lib/payment.ts`
- Componentes base: `src/components/ui/` (shadcn: botão, campo, rótulo, toast, ícone…) e `src/components/store/` (loja) · vitrine: `/design-system` (fora de produção; em produção responde 404), com estados, layout, camadas, ícones e fotos
- Guia de fotos para o dono: `docs/guia-fotos.md`
- Fontes: `src/fonts/` (Inter + Lora via `next/font/local`, ver `FONTES.md`)
- Gate de contraste: `pnpm contrast` (pares de uso + anel de foco; sai com erro se algo falhar; também roda no `test:int`)

## Identidade (decisão do dono)

1. Identidade visual é do dono. Skills de design ajudam em acessibilidade, layout, espaçamento e acabamento; **nunca trocam cores, marca ou estilo**.
2. Protótipo é referência, não fonte de verdade. Em conflito, **WCAG vale mais que o protótipo**. Dados fictícios do protótipo (preços, avaliações, números, WhatsApp) nunca vão para o ar: em desenvolvimento, só como exemplo marcado (9).
3. Paleta: marrom (`#2A1D14`…`#5F4633`), dourado (`#C08A2D`…`#E9C87C`), creme (`#FAF7F1`/`#F0EADF`). Mudou um token → rodar o gate de contraste.
4. Logo: heptagrama {7/3} em traço + nome em maiúsculas com tracking largo (Lora 600) + começo do nome (`wordmarkAccent`, hoje "7") em dourado, itálico e maior + slogan em maiúsculas pequenas (Inter 500). Texto em contorno (fontes OFL), então o logo não depende de fonte; nome acessível = `brand.name` ("Loja 7 Toco"). As fontes do script ficam em `scripts/brand/fonts/` e nunca vão para o site.
5. Favicon: quadrado arredondado `superficie-inversa-elevada` com o heptagrama `destaque-marca` e traço mais grosso. O quadrado separa o símbolo da aba clara e da escura; nada de media query de tema.
6. Fontes: Inter (texto) e Lora (títulos), hospedadas no próprio site (sem CDN de fontes). Preço e tabela sempre com números tabulares (`tnum`).
7. Mood: sóbrio, acolhedor, digno, confiável. Não é premium nem luxuoso.
8. Proibido no visual: caveiras, vermelho-e-preto agressivo, letra gótica, visual esotérico genérico, contador de urgência, escassez fabricada, pop-up agressivo, selo ou credencial inventados, símbolos só da linha de esquerda.
9. Nunca avaliação ou número fictício no ar. O fictício do protótipo (preços, notas, depoimentos, números, cupom, CNPJ, WhatsApp) é **exemplo visual**:
   - Cada item ou bloco de exemplo tem no painel o campo "Conteúdo de exemplo" (`isExample`, `src/fields/isExample.ts`). Em desenvolvimento aparece com o selo "EXEMPLO" (`ExampleSeal`, `src/components/store/ExampleSeal.tsx`); em produção não é renderizado (`isVisible` de `src/lib/example.ts`), nem se o banco de dev for para o ar.
   - Bloco ou item que só existe como exemplo (Ofertas da semana, Quem compra recomenda, Saberes do axé, Newsletter, Favoritos, as redes sociais da gaveta; no catálogo, as ordens "Mais avaliados" e "Melhor nota", os filtros "Últimas unidades" e "Sob encomenda" e o coração do card) nunca renderiza em produção, mesmo com a caixa desmarcada (`isExampleOnlyVisible`). No catálogo esses itens são inertes: escolher só mostra o aviso de exemplo, sem mudar endereço nem resultado.
   - Produção decidida no componente de servidor (`process.env.NODE_ENV === 'production'`), que passa `isProduction` como prop; nenhum componente lê `NODE_ENV` sozinho.
   - Os textos fictícios ficam num arquivo só, `src/endpoints/seed/homeExamples.ts`; o `pnpm check:launch` acusa `BEMVINDO`, o CNPJ e o WhatsApp de exemplo e o "+12 mil" até ele sair (etapa 24).
   - Sem dado real, o bloco some (nada de seção vazia). A vitrine da home sem vendas suficientes sorteia produtos 1 vez por dia com o título "Destaques"; "Mais vendidos" só com 8+ produtos vendidos em 30 dias (`BEST_SELLERS`, `src/lib/showcase.ts`).

## Tokens

1. Cor, raio, sombra e tipografia só por token. Nada de valor solto em componente. Guardas: `tests/int/no-hardcoded-color.int.spec.ts` (cor, inclusive nos e2e, que leem a cor do token por `tests/helpers/tokens.ts`) e `tests/int/no-loose-scale.int.spec.ts` (raio, sombra, tamanho, peso, família, altura de linha, inclusive o sufixo `text-sm/6`, e espaçamento de letra, em classe, CSS e estilo inline). Exceção só no guarda de escala, na própria linha, com `token-ok: <motivo>`; o guarda de cor tem lista fixa com motivo (`ALLOWED`).
2. Token tem nome pelo papel (`acao-primaria`), nunca pela cor (`marrom-500`).
3. Onde o CSS não chega, a cor sai do token por gerador: `themeColor` vem de `src/app/(app)/themeColor.generated.ts` (`pnpm brand`); a imagem OG segue a mesma regra quando for feita (etapa 18).
4. Tema único (sem dark mode no MVP). O modo escuro do sistema nunca muda a loja; `dark:` só vale dentro de um bloco escuro (`.superficie-escura`).
5. Quatro raios, só os dos protótipos: `miudo` (6 px, selo e amostra), `controle` (10 px, todo controle), `cartao` (16 px, cartão e painel) e `pill` (chip, busca). A ponte shadcn em `globals.css` ainda deriva `rounded-sm…xl` para as páginas do template; sai com os namespaces padrão (etapa 13).
6. Texto corrido 16 px. Uma escala de tamanho para a loja toda, checkout incluído: xs…3xl + `mini`. Título com `text-balance` e texto corrido com `text-pretty` (a última linha não fica com uma palavra só; nada é cortado): regra para tela nova, hoje no catálogo (`h1`, frase da categoria) e no nome do card.
7. Larguras: loja `container-loja` (1240 px); tarefa focada (checkout, conta) `container-estreito` (1080 px); texto corrido `container-leitura` (42rem = 672 px, a `.desc` de `produto.html`); resumo do pedido `coluna-resumo` (340 px). Espaço entre seções da página: `secao` (48 px, `gap-secao`/`mt-secao`); na home, cada bloco carrega a margem do protótipo (categorias 8 px, hero 20 px, cartões 40 px) em vez do vão uniforme. Breakpoints: ver Layout.
8. Cor de erro nunca como fundo de promoção ou desconto.
9. Decisões completas e auditoria dos protótipos: `docs/design-audit.md`.
10. Um token só existe se algum protótipo de `docs/prototypes/` usa o papel. O valor segue o protótipo, salvo ajuste com motivo escrito no `tokens.css`: WCAG (ex.: `borda-enfase`, `texto-desabilitado`) ou valores unidos (ex.: hero com `radius-cartao`). Novo namespace de token → cadastrar em `src/utilities/tokenScales.ts`.
11. Tokens enxutos (`tests/int/design-tokens.int.spec.ts` confere):
    - Cores quase iguais (ΔE < 3) viram uma só. Mesmo valor com papéis diferentes pode (ex.: `acao-primaria` e `superficie-inversa-elevada`).
    - Nome é papel genérico, nunca de uma página (funil, cabeçalho, miniatura…). Específico só com motivo escrito no `tokens.css` (hoje: alturas do cabeçalho, que reservam o espaço e alimentam o `scroll-padding`; `altura-menu-categorias` (46 px), o menu de categorias que fica preso com a linha principal a partir de `lg` e também entra no `scroll-padding`; `altura-avisos` (38 px), a barra de avisos de altura fixa; `coluna-resumo` e `aspect-blog`, medidas dos protótipos; `duracao-longa`, o fade do hero; `altura-hero` (400 px, a partir de `lg`) e `altura-hero-movel` (230 px), a caixa do carrossel do hero, que reserva o espaço antes da foto chegar).
    - Superfície escura em 3 camadas, como a clara: `superficie-inversa` (rodapé, avisos), `-elevada` (cabeçalho, gaveta), `-realce` (hover, miniatura sem foto).
12. `borda-enfase` (campo, chip, quadro): tom suave, mas ≥ 3:1 sobre base, cartão e elevada (gate). `borda-padrao` é só divisória e contorno de cartão (e o contorno do botão "Limpar filtros" do catálogo, como o `.f-clear` do protótipo: o texto identifica o controle, a borda não precisa dos 3:1). O dourado `acao-destaque-forte` como borda ou anel só alcança 3:1 sobre `superficie-cartao` (2,8:1 sobre base): a seleção dourada (`shadow-selecionado`) soma espessura ao anel e vive em cartão.
13. `texto-desabilitado` também valida 4,5:1. Por isso difere do secundário pela cor (cinza neutro × marrom) e, sempre, por pista fora da cor: fundo elevado, borda tracejada e o motivo em texto ("Esgotado").

## Camadas (z-index)

1. Só por token (`z-<nome>`), nunca número. `tests/int/z-index-tokens.int.spec.ts` reprova `z-50`, `z-[60]`, `z-index: 3` e `zIndex` nas pastas base (as de `tests/helpers/guarded.ts`).
2. Ordem única, de baixo para cima (valores dos protótipos):
   - locais, dentro do cartão: `link-esticado` (1) < `sobre-link` (2)
   - globais: `fixo` (100, cabeçalho e barra fixa do resumo) < `avisos` (101, barra de avisos: rola com a página, e o alvo de 44 px dos botões dela passa 6 px por cima da linha presa do cabeçalho) < `sobreposicao` (200, fundo escuro de gaveta e modal) < `gaveta` (210) < `modal` (220) < `menu` (230) < `toast` (300) < `pular-conteudo` (400)
3. `menu` fica acima de modal e gaveta (o protótipo tinha 120): menu só abre a partir da camada ativa (o resto está inerte), e a lista de um select dentro do modal precisa aparecer por cima dele.
4. Uma camada modal por vez: nunca abrir modal por cima de gaveta.
5. O sonner põe o toaster em 999999999; `tokens.css` devolve à camada `toast`, abaixo do link de pular.

## Ícones

1. Um componente só: `Icon` de `src/components/ui/icon.tsx` (`<Icon name="check" size="sm" />`). Só ele importa `lucide-react` (o lint reprova nas pastas base). Ícone novo: cadastrar no catálogo `ICONS`.
2. Três tamanhos: `sm` 16 px (dentro de texto e controle), `md` 20 px (aviso), `lg` 24 px (destaque, substituto de foto, estado vazio). Nada de `size-*` por fora.
3. Uma espessura: 1,5 px na tela em qualquer tamanho (o componente calcula o traço do desenho; o `absoluteStrokeWidth` do Lucide fica obsoleto na 1.x). Motivo: o protótipo usa 1.8 no desenho de 24 mostrado em 18 px (≈ 1,35 px), arredondado para meio pixel.
4. Ícone próprio na grade 24 do Lucide, com 2 px de respiro, pontas e junções redondas, via `createLucideIcon`. Hoje: `heptagram` ({7/3}, como o logo) e os da fileira de categorias com desenho do `docs/prototypes/home.html`: `goblet` (taça, Firmas), `pendant` (pingente, Pingentes), `gem` (gema, Pedrarias), `key` (chave, Chaveiros), `candle` (vela, Velas) e `beads` (contas, Guias). `gem` e `key` são próprios porque o Lucide 0.563 redesenhou os dois; `droplet` e `leaf` seguem do Lucide (iguais ao protótipo). Os do cabeçalho também são o desenho do protótipo: `search`, `arrowRight`, `message` (WhatsApp), `heart`, `user`, `cart`, `menu` e `close`; e os da faixa de confiança do rodapé: `truck` (frete), `refresh` (troca) e `shieldCheck` (pagamento seguro); e a `star` da nota (preenchida, `fill="currentColor"` como no protótipo), só nos cartões de exemplo da home (vitrine, ofertas e depoimentos); e a `compass` (bússola) do cartão "Para iniciantes" de "Compre por finalidade"; e o `filter` (três linhas que encolhem) do botão "Filtrar" da categoria, de `docs/prototypes/categoria.html`.
5. Decorativo por padrão (`aria-hidden`); com `label`, vira imagem com nome em PT-BR.
6. **Ilustração decorativa ≠ ícone.** Os tamanhos de ícone (2) valem para a interface. O desenho grande do protótipo no lugar de uma foto que ainda não existe (`.fin-media`, `.b-media`, `.story-media` de home.html) e a marca-d'água da newsletter (`.marca-dagua`) são ilustração: `Illustration` de `src/components/ui/illustration.tsx` (`<Illustration name="beads" size="panel" />`), o mesmo desenho do catálogo `ICONS`, em três tamanhos do protótipo (`card` 56 px, para os 52–64 px dos cartões; `panel` 110 px; `watermark` 220 px) e um traço por tamanho (no desenho de 24: 1.3, 1.1 e 0.6; o do `card` foi unificado, porque nos cartões de 52–64 px o protótipo varia de 1.2 a 1.5), sempre `aria-hidden` e sem rótulo possível. O fundo do desenho provisório é o gradiente radial do protótipo, pelos tokens (`bg-radial-[…] from-… to-…`; os dois tons que só existem nele são `arte-provisoria-escura` e `arte-provisoria-quente`, com o motivo no `tokens.css`). `lucide-react` segue importado só em `ui/icon`.
7. **Símbolo do Pix: não é ícone da loja.** É marca do Banco Central (titularidade exclusiva; marca de alto renome no INPI). Regras do [Manual de Uso da Marca Pix v1.6 (14/05/2025)](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/I_manual_uso_marca_pix.pdf):
   - Nunca redesenhar nem fazer versão em linha por conta própria: só os arquivos originais do BCB.
   - Em comércio eletrônico ("ambiente misto"), o símbolo sozinho só nas cores verde Pix `#77B6A8` ou preto; branco só sobre fundo escuro. Sem gradiente, contorno, sombra, efeito ou distorção.
   - Proibido escrever "Pix" ao lado do símbolo em outra fonte: com a palavra, usar a marca completa (símbolo + logotipo) do arquivo oficial.
   - Tamanho mínimo digital: símbolo 24 px; marca sem mensagem 145 px; com mensagem 240 px (sempre pelo comprimento).
   - Área de proteção: X/2 em volta do símbolo (X = 1/5 da largura do símbolo); X em volta da marca completa.
   - Fundo claro: versão monocromática positiva ou policromática; fundo escuro: monocromática negativa.
   - Situação (03/11/2026): o BCB não publica os arquivos num link público (o manual fica em "Normas Pix"). Decisão: o símbolo entra só no checkout (etapa 11), com arquivo oficial; o Brick do Mercado Pago já desenha o Pix com a arte dele. Até lá, o Pix aparece só em texto.

## Nomes

1. Tokens (variáveis e utilitários do CSS, como `--color-acao-primaria` e `transicao-suave`) em português.
2. Código em inglês: arquivos, componentes, props, funções, variáveis e tipos.
3. Texto para o cliente e mensagens (inclusive títulos de teste e saída de scripts) em português.

## Componentes

1. Um botão só: `src/components/ui/button.tsx`. Código novo passa `variant` e `size` (`md`, `lg`); as variantes `default`, `outline`, `ghost` e `nav` são do template e saem quando as páginas dele forem refeitas.
2. Hierarquia de botões (o olho acha a compra primeiro; cada nível pesa menos que o anterior):
   - Dourado (`highlight`, com o brilho `shadow-destaque`) = ação de compra: adicionar ao carrinho, finalizar, pagar. **No máximo 1 por tela**: dois dourados competem e nenhum vira o caminho. Na home, o dourado é o botão do hero; o botão da newsletter de exemplo é marrom (o protótipo usava dourado), na pílula clara do protótipo (campo e botão lado a lado; com o formulário abaixo de 18rem, na tela de 320 px, os dois empilham numa caixa de cartão, senão o campo ficaria com ~40 px), com o rótulo visível acima dela e o erro abaixo, no par tintado de erro (`ui/label` + `ui/input` direto: o `Field` é para superfície clara).
   - Marrom (`primary`) = ação importante que não é compra (calcular frete, salvar endereço, entrar).
   - Contorno (`secondary`) = secundária, alternativa ao lado da principal.
   - Link (`link`) = terciária, caminho de saída sem peso de ação.
3. Botão bloqueado usa `aria-disabled` (o botão segue focável); `disabled` vira `aria-disabled`. Bloqueado ou `pending`, o botão não dispara clique nem envia formulário.
4. Carregando (`pending`): mantém a cor da variante, gira o ícone e troca o texto por "Enviando…" sem mudar a largura (com `asChild`, só bloqueia: quem passa o filho cuida do texto). Não pode parecer desabilitado (carregando ≠ indisponível).
5. Indisponível: fundo `superficie-elevada`, texto `texto-desabilitado`, borda tracejada e o motivo no texto do botão. Mesma regra na caixa de seleção (borda tracejada, fundo elevado, rótulo em `texto-desabilitado` com o motivo), nunca opacidade. Botão `link` bloqueado: `texto-desabilitado` e sem sublinhado.
6. Chip selecionado: preenchido de `acao-primaria`, texto `texto-sobre-acao` e ícone de check (estado nunca só por cor), como `.var-chip` de `produto.html`. `Chip` com `aria-pressed` é filtro de **múltipla escolha** (liga e desliga). Escolha única (variação do produto) é grupo de rádio (`radiogroup` + `aria-checked`, como o protótipo): ver Página de produto. As abas por categoria da vitrine da home também são escolha única: rádios nativos num `fieldset` com o visual de pill do protótipo e o check na escolhida (o protótipo usava `aria-pressed`).
7. Um preço só: `src/components/store/Price.tsx`, em centavos (`cents` ou `minCents`/`maxCents`).
8. Um toast só: `toast` de `src/components/ui/sonner.tsx` (importar `sonner` direto é erro de lint).
9. Campo da loja (`Field`) sobre `ui/label` + `ui/input`. CPF, CEP e celular: `BrField` (ver Formulários).
10. Card de produto (`ProductCard`), como o `.p-card` de `categoria.html`:
    - Foto 1:1; selo no canto superior esquerdo da foto; categoria acima do nome; nome inteiro (nunca cortado, WCAG 1.4.12); reserva 2 linhas e pode crescer; preço preso na base, então os cards de uma linha se alinham.
    - O nome é um link esticado sobre o card inteiro. O botão fica por cima (z-index), nunca dentro do link.
    - Preço preso na base e, logo abaixo, a linha pequena "R$ X no Pix" (`Price` `pixShort`, sem o %: o % fica na página do produto); com variação, a linha do Pix também diz "a partir de" (senão pareceria preço fixo). Esgotado: preço segue visível em `texto-secundario`, como em `produto.html`.
    - Produto com variação: "a partir de" o menor preço (`priceFrom`), no mesmo parágrafo do preço (o leitor lê "a partir de R$ 9,90"). O preço é o `lowestPriceCents` de `src/lib/productPrice.ts`: o menor preço vendável entre as variações publicadas, com ou sem estoque; nenhuma vendável, o do produto. É o mesmo em toda a loja (vitrine, cartões de destaque, catálogo): um produto nunca mostra dois preços (decisão do dono, 09/11/2026).
    - Selo nunca quebra linha (`whitespace-nowrap`): "Sob encomenda" cabe em 320 px.
    - Botão **marrom**: numa grade haveria vários, e dourado é 1 por tela. Rótulo pela disponibilidade: "Adicionar ao carrinho" (no celular estreito aparece "Adicionar", e o nome acessível segue completo), "Encomendar" (sob encomenda) ou "Esgotado" (bloqueado). Produto com variação (`hasOptions`): a ação vira o link "Ver opções" para a página do produto (a variação se escolhe lá). Com mouse, aparece no hover ou no foco; no toque, sempre.
    - Sem estrelas nem nota até existirem avaliações reais. Sem favorito e sem "de/por" (fora do escopo da 1ª venda). No catálogo, em desenvolvimento, o coração do protótipo (`.p-fav`, canto superior direito da foto, alvo de 44 px, "Adicionar {nome} aos favoritos") aparece como exemplo com o selo e só avisa (`EXAMPLE_ITEM_TOAST`); nota, "de/por" e "restam 3" ficam só no card de exemplo do `/design-system`, nunca num card real.
11. Preço (`Price`), um componente com variações: normal, `pix` ("R$ … no Pix (5% de desconto)"), `pixShort` ("R$ … no Pix", no card) e `installments` ("ou 3x de R$ … sem juros"; some quando não há 2 parcelas). Desconto do Pix, número de parcelas e parcela mínima vêm **só** de `src/lib/payment.ts`, que o checkout também usa. Centavos inteiros: no Pix, meio centavo arredonda para cima; a parcela mostrada arredonda para baixo, para "sem juros" nunca somar mais que o preço. **PROVISÓRIO:** "5% no Pix" e "até 3x sem juros" são valores de trabalho; a decisão final (desconto, número de parcelas e se há juros) é antes do lançamento (escopo 9, etapa 24), com as taxas do painel do Mercado Pago (decisão do dono, 03/11/2026). O código Pix vale 1 h (`PAYMENT.pixExpirationMinutes`); o checkout da etapa 11 mostra esse prazo.
12. Selo de estado (`Badge` sucesso/aviso/erro) com o ponto de status de `produto.html`. "Sob encomenda" = par de aviso (âmbar). Dois tamanhos: `md` (padrão, o `.p-badge` do card: 2 × 10 px) e `lg` (o `.badge` da página de produto: 4 × 12 px); nunca por `className`.
13. Carregando: `ProductCardSkeleton`/`ProductGridSkeleton` com as mesmas caixas do card, linha do Pix inclusive (nada pula para nomes de até 2 linhas; um nome maior, que nunca é cortado — WCAG 1.4.12 —, cresce a linha da grade em cerca de uma linha de texto quando a página carrega) e brilho pelo utilitário `esqueleto` (para com movimento reduzido); a grade anuncia "Carregando…" uma vez: a região `role="status"` nasce vazia e o texto entra depois de montar (leitor anuncia mudança, não conteúdo que nasce junto), sem `aria-busy` nela. Vazio: `EmptyState`, sempre com o próximo passo (`action` obrigatório), ícone `lg` num quadro redondo.
14. Vitrine de estados (`/design-system`, seção Estados): cada componente mostra só os estados que já existem como prop (selecionado, carregando, indisponível, erro). Hover e foco ficam no e2e; nunca criar prop só para a vitrine.
15. Bloco só de exemplo sem destino (o blog, que não existe): o "Ver todos os artigos" do protótipo é texto parado com o visual dele (cor, peso e seta), sem link, foco, hover ou alvo de toque. Nunca link para "#".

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
3. Grade de cartões: 2 colunas no celular, 3–4 a partir de `md`/`lg` (vitrine da home: 4 a partir de `lg`; catálogo: 3 a partir de `md`, como o `.plp-grid`, e a partir de `lg` ao lado da coluna de filtros de 250 px). Filtros: gaveta no celular, coluna lateral a partir de `lg`. A coluna **não fica presa** (o protótipo usa `position: sticky; top: 150px`): mais alta que a tela (muitos Orixás, zoom de 200 %/reflow do WCAG), esconderia as últimas opções, e uma rolagem própria cortaria o anel de foco e as áreas de toque. Caminho "Você está aqui" (`Breadcrumb`) com os dados estruturados (`BreadcrumbList`) no topo da página. Na troca de página (paginação, gaveta aplicada) e quando um filtro sai por um link que some da página (chip, "Limpar tudo", "Limpar todos os filtros": o Next não move o foco, que cairia no `body`) o foco vai à **seção dos resultados**, com o anel do token `foco` em `focus:` (foco por script não acende `:focus-visible` em todo navegador); `focusResults()` põe o `tabindex="-1"` na hora e tira no blur (fixo no HTML, o clique do mouse no vão da lista focaria a seção e acenderia o anel); o título dela ("Lista de produtos") só dá o nome à seção, porque o protótipo não tem título visível ali. Os chips de filtro ativo têm chave estável (os que ficam não remontam) e `min-h-8` (nome em 2 linhas cresce a pílula). "Limpar filtros" (coluna e gaveta) é botão `secondary` em pílula com borda `borda-padrao` (Tokens 12): age sobre a escolha, não navega; os chips e o "Limpar tudo" da barra são links. A gaveta tem a própria região `role="status"` ("N produtos", só para o leitor), porque a da barra fica inerte atrás do modal. Desvios do `categoria.html`, com motivo: separador "/" do caminho sem `opacity: 0.5` (`texto-secundario` cheio: opacidade não vira estado, e o separador é decorativo); hover do link do caminho em `destaque-texto` (o `gold-600` do protótipo não tem 4,5:1 como texto); `main` com `pb-14` em vez dos 120 px (eram para o botão "Aplicar" fixo do celular, que aqui fica dentro da gaveta); cada linha do caminho tem 44 px (a área de toque de "Início" acaba onde a 2ª linha começa; numa linha só, nada muda, mas quando o nome quebra em 320 px as linhas ficam 24 px mais afastadas). As rotas `/categoria/[slug]` e `/shop` **não têm `loading.tsx`**: ele abre um Suspense e a resposta sai 200 antes do `notFound()`/`permanentRedirect()` (404 e 308 virariam "soft"); entre filtros a tela antiga fica na transição.
4. Página de produto: galeria em cima no celular, imagem × info lado a lado a partir de `lg` (ver Página de produto).
5. Carrinho e checkout: 1 coluna no celular; a partir de `lg`, tarefa + resumo lado a lado. Resumo sempre alcançável.

## Catálogo e busca

1. Endereços da loja (o endereço guarda filtro, ordem e página: dá para mandar pelo WhatsApp, e o "voltar" funciona):
   - `/categoria/<slug>`: uma categoria (slug inexistente → 404 da loja). `/shop`: todos os produtos; `/shop?q=…`: resultados da busca (a paleta do cabeçalho leva para lá). O antigo `/shop?category=<id>` redireciona (308) para `/categoria/<slug>`.
   - Parâmetros em português, por slug, todos opcionais: `linha` (Orixá), `finalidade`, `material` e `categoria` (só em `/shop`), repetidos para vários valores (`?linha=ogum&linha=oxum`, OU dentro do grupo, E entre grupos); `preco` (faixa do global "Catálogo": `ate-50`, `50-100`, `100-200`, `200-mais`), `disp=em-estoque`, `ordem` (`menor-preco`, `maior-preco`; `relevancia` é o padrão e não aparece), `pagina` (2, 3…) e `q` (até 64 caracteres; só em `/shop`: a página da categoria não busca e ignora o `q`). Valor desconhecido é ignorado; `pagina` além da última → 404. Mudar filtro ou ordem volta à página 1.
2. Controles (`.f-group` de `categoria.html`): cada grupo é `fieldset` + `legend`. Linha, Finalidade, Material, Categoria e Disponibilidade são caixas `ui/checkbox` (múltipla escolha); Preço é rádio nativo (escolha única, com "Qualquer preço"), como as abas da vitrine; "Ordenar por" é `ui/select` com rótulo visível. A contagem fica ao lado da opção e o leitor ouve "Ogum, 8 produtos". Grupo ou opção (faixa de preço inclusa) sem nenhum produto na página sem filtros some; a marcada fica, para poder desmarcar. Na coluna do computador, marcar aplica sozinho, 250 ms depois da última mudança (uma entrada no histórico).
3. Opção indisponível: a que daria zero com os outros filtros fica desabilitada (salvo se marcada), com o estilo de indisponível (Componentes 5: borda tracejada, fundo elevado, rótulo `texto-desabilitado`), nunca a opacidade do `.zero` do protótipo.
4. Gaveta do celular (abaixo de `lg`): o botão "Filtrar" diz quantos filtros estão ativos ("Filtrar, 2 filtros ativos") e abre a gaveta (`ui/sheet`) com um rascunho: as contagens e o "Ver N produtos" mudam na hora, mas só "Ver N produtos" aplica (o foco vai à seção dos resultados); "Limpar filtros" limpa o rascunho; Esc e "Fechar filtros" descartam e o foco volta ao botão.
5. Resultado vazio: com filtros, `EmptyState` "Nenhum produto com esses filtros" + "Limpar todos os filtros"; na busca, o `h1` diz "Nenhum resultado para '…'" (nunca "0 resultados"; com achados, "N resultados para '…'", N em pt-BR: toda contagem que o cliente vê — filtros, barra, gaveta, paleta, `h1` — passa por `formatCount` de `src/lib/locale.ts`, "1.234") e o `EmptyState` "Nada encontrado para '…'" traz links para as categorias e, se houver palavra parecida no índice, "Você quis dizer '…'?" com a grafia do cadastro ("miçangas", não a "micangas" do índice: `restoreSpelling`, `src/lib/search/spelling.ts`, pelos nomes de produtos e listas do catálogo; grafias que só mudam em maiúscula contam como uma; empate ou nenhuma → a do índice). Uma ação cheia só: a palavra sugerida quando há (e "Ver todos os produtos" vira contorno); sem sugestão, "Ver todos os produtos".

## Página de produto

Como `docs/prototypes/produto.html`. Código: `src/app/(app)/produto/[slug]/page.tsx`, `src/components/product/`, `src/lib/product/`.

1. Endereço `/produto/<slug>`; o antigo `/products/<slug>` → 308 (`redirects.ts`, com a query). Todo link passa por `productHref` (`src/lib/product/href.ts`). Slug inexistente, rascunho ou produto sem preço vendável → 404 da loja.
2. Variação no endereço: `?variacao=<slug da opção>`, um por grupo na ordem dos grupos, unidos por `_` (`?variacao=verde_grande`). Repetido, vazio, com mais de 200 caracteres ou desconhecido → ignorado (escolha padrão), nunca erro. O antigo `?variant=<id>` → 308 para o novo. Canonical sem `?variacao`.
3. Escolha padrão: a variação comprável mais barata (empate → ordem do cadastro); nenhuma comprável → a mais barata com preço ("Esgotado").
4. Trocar a variação empilha o endereço (`pushState`, sem ir ao servidor); voltar/avançar restaura a anterior.
5. Ordem: caminho (`Breadcrumb`: Início › 1ª categoria › nome) → galeria × compra (lado a lado a partir de `lg`, galeria presa ao rolar; uma coluna abaixo) → "Sobre este produto" → "Uso e cuidados".
6. Compra, de cima para baixo: nome da 1ª categoria acima do `h1`; selo `Badge` `lg` "Disponível"/"Esgotado"; `Price` (normal, Pix, parcelas) e "unidade · 700 g" só com peso; seletor de variação; aviso de segurança; botão dourado; "Compra segura · Mercado Pago"; ficha do produto.
7. "Sob encomenda" não aparece na página (sem regra de prazo): só como exemplo no `/design-system` (decisão do dono, 10/11/2026).
8. Esgotado: preço visível em `texto-secundario`, botão "Esgotado" com `aria-disabled` (segue focável). Variação sem preço (aberta por link): nenhum preço na tela, nem o de outra.
9. Galeria: foto principal 1:1 (`productMain`, `preload` + `fetchPriority="high"`, foto inteira); miniaturas de 72 px (`productThumb`) roláveis na horizontal, botões "Foto 2 de 4" com `aria-current` na atual e borda `acao-primaria` (o `borda-enfase` do protótipo não tem 3:1).
10. Foto por variação (campo `variantOption` da galeria): ao abrir, a 1ª foto da variação, senão a 1ª geral; ao trocar, a 1ª foto da nova variação; sem foto própria, fica a atual.
11. Zoom: botão de ícone "Ampliar foto" no canto da foto abre `ui/dialog` com o nome do produto e a foto `productZoom` (baixada só ao abrir); Esc fecha e o foco volta ao botão.
12. Seletor: um `radiogroup` por tipo, rótulo "Cor: Branca", `role="radio"` + `aria-checked`, um ponto de Tab por grupo (a marcada). Setas passam por todas as opções; chegar numa comprável a escolhe, numa indisponível só leva o foco.
13. Clique numa opção: vai à variação comprável com essa opção que guarda a escolha dos outros grupos, na ordem dos grupos (o 1º pesa mais); empate → a mais barata → a 1ª (`variantForChoice`, `src/lib/product/selection.ts`). Assim toda variação comprável é alcançável. A opção marcada de uma variação sem estoque (aberta por link) leva a uma comprável com ela, se houver.
14. Opção "indisponível" = nenhuma variação a usa; "sem estoque" = há variação com ela, mas nenhuma comprável. As duas: `aria-disabled`, borda tracejada, fundo elevado e o motivo em texto (Componentes 5).
15. Região `aria-live` educada, presente desde o 1º render: "<Opção>: <preço>, disponível"; se o clique trocou outro grupo, soma "; Tamanho mudou para Grande"; indisponível → "<Opção>: indisponível" ou "<Opção>: sem estoque".
16. Sem JavaScript: os grupos somem (`noscript:hidden`) e o `<noscript>` traz um formulário GET com uma lista de rádios nativos por combinação cadastrada ("Verde · Grande"; a sem estoque desabilitada, "sem estoque") e o botão "Escolher"; o servidor lê o `?variacao`.
17. Aviso de segurança: `SecurityNotice` com o texto livre do campo "Aviso de segurança" do produto; vazio → não aparece.
18. Ficha do produto (cartão): Material, Peso, Dimensões (A × L × C cm), Origem e SKU (da variação escolhida, senão do produto), nessa ordem (`specRows`, `src/lib/product/specs.ts`). Linha vazia some; sem linhas, sem cartão.
19. "Sobre este produto" (descrição) e "Uso e cuidados" (caixa `superficie-elevada`) em `container-leitura`, montados no servidor (os textos longos não vão ao navegador). "Uso e cuidados" termina com a linha fixa "Dúvida sobre a prática? Converse com quem te orienta." (Texto 8). Texto vazio, só espaços ou quebras → a seção não aparece. Títulos h1/h2 do painel saem como h3.
20. Rascunho só para administrador logado (`isAdminPreview`, `src/lib/preview/isAdminPreview.ts`: cookie do modo rascunho **e** login de admin), com `noindex`; sem isso, a página pública.
21. Dados do cache por slug (tag `catalog`, 1 h; `src/lib/product/load.ts`), página montada a cada pedido. Velocidade: LCP 2400 ms medido para meta de 2500 (`tests/perf/product.perf.spec.ts`): ~100 ms de folga; medir antes de pôr mais coisa na dobra.

## Cabeçalho e rodapé

1. Em toda página da loja (`src/app/(app)/layout.tsx`), como em `docs/prototypes/home.html`. Conteúdo nos globais `header` (avisos, submenus, Institucional, extras, sugestões da busca) e `footer` do painel, com cache revalidado ao salvar (tags `global_header`/`global_footer`). Categorias da coleção `categories` na ordem do cadastro, a mesma no menu, na gaveta, na fileira da home e no rodapé (`getCategories`, tag `categories`).
2. **Preso no topo:** só a linha principal (`altura-cabecalho` 76 px / `altura-cabecalho-movel` 60 px) e, a partir de `lg`, o menu de categorias (`altura-menu-categorias`), juntos no mesmo `<header>`. A barra de avisos e a busca do celular rolam com a página. Condensar (rolagem acima de 90 px) = sombra e o slogan do logo some por opacidade; nenhuma altura muda (o protótipo encolhia a altura, o que faz a página pular). O `scroll-padding-top` de `tokens.css` soma as alturas presas em cada faixa: foco e âncora nunca ficam sob o cabeçalho.
3. Menu: abaixo de `lg` (o protótipo cortava em 900 px; Layout 1), as categorias ficam na gaveta (`Header/MobileMenu.tsx`, sobre `ui/sheet`); a partir de `lg`, no menu (`Header/CategoryNav.tsx`). Categoria com submenu visível é botão com `aria-expanded` (mouse por cima, clique ou teclado), um painel por vez, Esc fecha e o foco volta ao botão; sem submenu, link. A categoria aberta (`/categoria/<slug>`, com ou sem filtros) leva `aria-current="page"` no link ou no próprio botão do submenu e fica com sublinhado e peso mais forte (não só cor), no menu e na gaveta. O título de coluna do submenu ("Por linha"…) rotula a lista (`aria-labelledby`), não é `h2–h6` (o protótipo usava `h3` antes do `h1`). "Institucional" some sem coluna visível.
4. Linha principal: logo (`Logo`; no celular sem slogan), busca, Entrar e Carrinho. No celular: ☰ | logo | Entrar | Carrinho, só ícones com nome acessível (Entrar fica visível, decisão do dono; o protótipo escondia abaixo de 900 px). WhatsApp só com o número real de `src/lib/brand.ts` (o de exemplo, só em dev). Busca: paleta (`Header/SearchPalette.tsx`, `ui/dialog`) pelo campo, pelo atalho Ctrl+K (⌘+K no Mac; a tecla única `/` saiu em 09/11/2026: WCAG 2.1.4 exige modificador; o campo mostra "Ctrl K" ou "⌘ K", decidido no cliente após montar, e o atalho é ignorado dentro de um campo (como o protótipo); com Alt/Shift ou outra camada aberta (desvio, para não roubar outros atalhos)) e pelo campo do celular; no celular ocupa a tela, com "Fechar busca". Campo vazio: as sugestões do painel. A partir de 2 letras, 200 ms sem digitar, resultados ao vivo de `/busca/sugestoes` (combobox com listbox do WAI-ARIA, até 5 produtos com foto `cartThumb`, nome e `Price`: abaixo de `sm` nome e preço em coluna (o nome com a largura toda, como o `.info` do protótipo), a partir de `sm` preço à direita; o pedido anterior é cancelado, a lista anterior fica até a nova chegar). Setas mudam a opção ativa e dão a volta (como o protótipo; ↑ sem opção ativa vai à última, padrão do WAI-ARIA, não a penúltima como no protótipo); Enter abre o produto ativo, ou leva a `/shop?q=…` sem ativo; Esc fecha a paleta. Última linha: "Ver todos os N resultados" ("Ver 1 resultado"; enquanto a lista ainda é do termo anterior, "Ver todos os resultados", sem número: o link já leva ao termo novo). O "×" nativo do `type="search"` fica escondido (`sem-limpar-nativo`): o único "×" é o "Fechar busca". Resposta com zero para o termo que está no campo: a mensagem do protótipo, "Nada encontrado para '…'. Tente outra palavra ou navegue pelas categorias." (`.palette .empty`: 28 px, centrada, `texto-secundario`; mesma frase da página de resultados) — nunca enquanto espera a resposta, nunca por erro. Abaixo de 2 letras a resposta anterior é descartada (voltar a 2 letras não ressuscita a lista velha). Uma região `status` lê "N produtos encontrados para '…'" (com o termo: a mesma contagem para outro termo ainda é anunciada) ou o "Nada encontrado" só quando a resposta chega. Desvios do `home.html`, com motivo: a opção ativa ganha o anel `foco` além do fundo (o foco real fica no campo, WCAG 2.4.7); sem a categoria nem o `<mark>` do nome (a resposta não traz categoria). Erro de rede: a lista some, sem mensagem, e o Enter continua indo à `/shop`.
5. Mini-carrinho (`Cart/MiniCart.tsx`): itens reais do plugin (foto `cartThumb`, nome, quantidade, `Price`), "Remover", subtotal e "Finalizar compra" → `/checkout`. Barra de frete grátis e "Ver carrinho completo" são exemplo. Mudar a quantidade: etapa 9.
6. Rodapé (`Footer/FooterContent.tsx`): faixa de confiança, marca com texto e formas de pagamento em texto (o símbolo do Pix só com o arquivo oficial, Ícones 7), coluna Categorias automática e as colunas do painel, texto de SEO e a linha legal "© {ano em São Paulo} Loja 7 Toco" + "Feito com axé no Brasil" (CNPJ só quando houver o real). Título de coluna é `h2` (o rodapé vem depois do `h1` de qualquer página); links com alvo de 44 px; coluna ou bloco sem item visível some; selo "EXEMPLO" no fluxo do texto, não no canto. Sem redes sociais por enquanto (decisão do dono).

## Acessibilidade (WCAG 2.2 AA)

1. Contraste: texto ≥ 4,5:1, borda/ícone/foco ≥ 3:1 (gate de contraste).
2. Foco sempre visível (anel do token `foco`, 2 px, opaco) e nunca escondido por header fixo ou modal. Componente não usa `outline-none` nem anel translúcido, e nenhum CSS próprio apaga o outline (o gate reprova, inclusive `outline: none` em `.css/.scss` e estilo inline).
3. Teclado faz tudo que o mouse faz. Alvo de toque ≥ 44 px em todo elemento clicável (chip, quantidade, botão de ícone, checkbox), medido por e2e em 320 px como um círculo de 44 px em volta do centro. Visual menor (checkbox de 16 px) ganha área invisível (`::after`). Vale para o que abre em portal: opção de select (`min-h-11`, e2e com a lista aberta) e botão de fechar de modal e gaveta (`size-11`).
4. HTML semântico primeiro; ARIA só quando não basta. `lang="pt-BR"`.
5. Link "Ir para o conteúdo" em toda página, apontando para `<main id tabIndex={-1}>`.
6. Botão só com ícone tem rótulo em PT-BR (ex.: "Fechar" no modal e na gaveta). Ícone decorativo fica oculto do leitor de tela.
7. Estado nunca só por cor: sempre com texto.
8. Modal/gaveta: foco entra, fundo inerte, Esc fecha, foco volta ao gatilho.
9. Animação some ou para com `prefers-reduced-motion` (regra global em `tokens.css`). Carrossel com movimento reduzido fica parado e só anda se o usuário pedir (o autoplay nasce parado; o auto-scroll sai). Conteúdo que se move tem pausa visível: `CarouselPlayPause` de `ui/carousel.tsx` (`ui/button` com rótulo "Pausar" / "Reproduzir"); o mouse em cima e o foco só pausam enquanto duram, e a pausa pedida vale até o usuário pedir "Reproduzir". A barra de avisos (`Header/AnnouncementBar.tsx`) segue a mesma regra com o botão de ícone "Pausar avisos" / "Reproduzir avisos" (some com 1 aviso só) e não usa `aria-live` (o giro não interrompe o leitor de tela).
10. Toast: `aria-live` educado (sucesso) ou assertivo (erro). Erro crítico não some sozinho.
11. Tela nova passa por revisão de acessibilidade. Biblioteca acessível não tira a nossa responsabilidade (contraste, foco visível, rótulos, ordem do DOM).

## Formulários

1. Rótulo sempre visível acima do campo (o `QuantitySelector` nasce com rótulo; `showLabel={false}` só com motivo escrito). Placeholder nunca substitui rótulo. `ui/label` já sai legível (`texto-primario`); controle indisponível pinta o rótulo de `texto-desabilitado` (`Field` faz isso sozinho), nunca com opacidade. Cor de texto com transparência (`text-x/50`) reprova no guarda de cor: o gate mede o token cheio, não a mistura.
2. Erro abaixo do campo, com ícone + texto, ligado ao campo por `aria-describedby`.
3. Validar no blur ou no envio, não a cada tecla.
4. Envio com erros: resumo no topo, foco no resumo, links para os campos.
5. Botão de envio não fica desabilitado antes da 1ª tentativa. Usar `aria-disabled` durante o envio, nunca `disabled` (o foco cai no `body`).
6. Região `aria-live` existe desde o 1º render.
7. Fluxo de compra funciona sem JavaScript.
8. CEP `#####-###` com teclado numérico. `autocomplete` em e-mail, nome e endereço. Não pedir dado que não é necessário.
9. CPF, CEP e celular: `BrField` (react-hook-form + zod). Máscara pela `react-number-format`, validação pela `@brazilian-utils/brazilian-utils` (dígitos do CPF, DDD existente); esquemas em `src/lib/brFields.ts`. O formulário guarda só os números. `useForm` com `mode: 'onBlur'` e `reValidateMode: 'onBlur'`.

## Estados e imagens

1. Vazio: acolhe e mostra o próximo passo. Nunca beco sem saída.
2. Carregando conteúdo → skeleton com tamanho reservado. Ação do usuário → indicador inline. Nunca os dois no mesmo bloco.
3. Erro de pagamento: o que houve + o que fazer, dados preservados.
4. Imagem de produto 1:1, fundo claro neutro, foto real, sem moldura pesada. Como fotografar: `docs/guia-fotos.md`.
5. Alt vem do cadastro do produto; nunca vazio nem nome de arquivo. Alt diferente por ângulo da galeria. Se o cadastro vier vazio, o `StoreImage` usa o `fallbackLabel` (nome do produto): a foto nunca fica decorativa.
6. Imagem que falhou: fundo `superficie-elevada` + ícone neutro + nome do produto. Nunca ícone de imagem quebrada.
7. Sempre com dimensões declaradas (no `StoreImage`, pela caixa com token de proporção + `fill`, não por `width`/`height`). Imagem principal da página de produto com `preload` e `fetchPriority="high"` (o `priority` do next/image está obsoleto no Next 16); miniaturas e zoom não têm nenhum dos dois; o resto, lazy abaixo da dobra.

## Fotos

1. Um componente só: `StoreImage` (`src/components/store/StoreImage.tsx`), next/image + Cloudinary (`CldImage` quando a foto tem `publicId`; `src` local só para arquivo do próprio site). Nada de `<img>` ou `next/image` solto em página da loja: o lint reprova `next/image` e `next-cloudinary` nas pastas base (exceção: a vitrine da marca, que mostra os arquivos do logo).
2. O uso define tudo (`src/lib/imageUsages.ts`): `productCard`, `catalogCard`, `productMain`, `productThumb`, `productZoom` e `cartThumb` (1:1; `catalogCard` é o card na grade do catálogo, 3 colunas ao lado dos filtros; `productThumb` é a miniatura da galeria, 72 px; `productMain` é a foto principal da página de produto e, no celular, vem no máximo em 2× a caixa mesmo em tela 3× (`phoneMaxDensity`: é o LCP, e 2× já é nítido no celular); `productZoom` é a foto do zoom, maior que a principal e baixada só ao abrir; `cartThumb` é a miniatura do carrinho: 68 px na linha da página, 84 px a partir de `md`, e é esse o `sizes` dela; a do mini-carrinho (52 px) e a da busca (44 px) cabem nele), `category` (4:3, `.fin-media`), `blog` (16:9, `.b-media`), `heroSlide` (slide do hero, sem proporção fixa: preenche a caixa de altura `altura-hero`/`altura-hero-movel`) e `editorial` (foto de "A história por trás", `.story-media`, sem proporção fixa: preenche a coluna; no celular, a caixa de 220 px no topo). Proporções são tokens (`aspect-produto`, `aspect-categoria`, `aspect-blog`).
3. Espaço reservado: a caixa tem a proporção antes de a foto chegar e a foto preenche por cima (`fill`). Nada pula (e2e mede a caixa com a rede lenta).
4. `sizes` pela largura real mostrada em cada faixa, contando 1176 px de conteúdo (1240 − 2 × 32) e o vão de 20 px das grades. Mudou a grade → atualizar o `sizes` do uso.
5. Produto: foto inteira, nunca cortada. No Cloudinary, foto não quadrada é completada até 1:1 com a cor da borda dela (`b_auto,c_pad,ar_1:1`, antes da largura do srcset): sem faixa, desde que o fundo seja liso (`docs/guia-fotos.md`). O next-cloudinary não monta essa combinação (não põe `ar_` no pad e separa o `b_`, que o Cloudinary recusa com 400), por isso vai em `rawTransformations`; `tests/net/store-image-cloudinary.net.spec.tsx` prova na rede (`pnpm test:net`) (quadrada, cantos com a cor da borda, produto inteiro). Foto local (só a vitrine): `object-contain` sobre `superficie-cartao`. Categoria e blog: preenchem a caixa e o Cloudinary corta na proporção, no ponto de interesse (`c_fill`, `g_auto`); o slide do hero também preenche (`c_fill`, `g_auto`, sem `ar_`: a caixa muda de proporção entre celular e computador, e o corte final é o `object-cover`), então só a área mostrada trafega. Formato e qualidade automáticos (`f_auto`, `q_auto`), sem parâmetro de analytics.
6. Alt sempre do cadastro, nunca vazio (vazio → `fallbackLabel`). Falhou ou não tem foto: substituto com ícone neutro e o rótulo (`fallbackLabel`, obrigatório: nome do produto), mesma caixa e mesmo nome acessível. A falha vale só para aquela foto: trocar de foto (galeria) tenta de novo.

## Texto para o cliente

1. Posicionamento: "Confiança e clareza para a sua prática de Umbanda." A loja orienta a compra, nunca a fé.
2. Tom: claro, acolhedor, respeitoso, confiável. Frases curtas. Termo do nicho explicado na 1ª aparição. Sem infantilizar o praticante.
3. CTA: verbo + objeto, sem pressão ("Adicionar ao carrinho"). Vetado: "Compre já!", "Última chance", contagem regressiva.
4. Erro: o que houve + como resolver, sem culpar ("Informe um CEP válido (8 números).").
5. Descrever o que o produto **é** (material, tamanho, uso prático, origem), nunca o que "faz" espiritualmente.
6. Preço, frete e prazo claros antes dos dados pessoais. Sem custo escondido, sem opção pré-marcada contra o cliente.
7. Discrição: confirmação e e-mail não detalham conteúdo religioso além do necessário.
8. Dúvida de prática espiritual → "converse com quem te orienta". A loja responde sobre o produto.

### Bloqueia publicação (qualquer item)

- Promessa ou insinuação de resultado espiritual ("garantido", "infalível", "poderoso", "resultado em X dias").
- Prescrição ritual ou postura de autoridade religiosa.
- Exotizar, folclorizar ou satanizar (em especial Exu/Pombagira). "Macumba/feitiço" nunca pejorativo.
- Urgência, escassez ou medo dirigidos a quem sofre.
- Credencial, selo, história ou dado legal inventado.
- "Abrir caminho" fora do sentido de compra (nunca "destravar a vida").
- Hierarquia entre linhas de direita e esquerda.
