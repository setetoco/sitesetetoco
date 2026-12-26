# Design system

> Objetivo: regras de token, camada, ícone e nome. · Ler antes de: criar ou mudar token, cor, raio, tamanho, camada, ícone ou nome no CSS. · Fonte de verdade de: tokens, camadas, ícones e nomes.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Tokens

1. Cor, raio, sombra e tipografia só por token. Nada de valor solto em componente. Os guardas valem nas pastas base (`tests/helpers/guardedFiles.mjs`; as de fora, P-1304): `tests/int/no-hardcoded-color.int.spec.ts` (cor, inclusive nos e2e, que leem a cor do token por `tests/helpers/tokens.ts`) e `tests/int/no-loose-scale.int.spec.ts` (raio, sombra, tamanho, peso, família, altura de linha, inclusive o sufixo `text-sm/6`, e espaçamento de letra, em classe, CSS e estilo inline). Exceção só no guarda de escala, na própria linha, com `token-ok: <motivo>`; o guarda de cor tem lista fixa com motivo (`ALLOWED`, hoje vazia).
2. Token tem nome pelo papel (`acao-primaria`), nunca pela cor (`marrom-500`).
3. Onde o CSS não chega, a cor sai do token por gerador: `themeColor` vem de `src/app/(app)/themeColor.generated.ts` (`pnpm brand`); a imagem OG segue a mesma regra quando for feita (etapa 18).
4. Tema único (sem dark mode no MVP). O modo escuro do sistema nunca muda a loja; `dark:` só vale dentro de um bloco escuro (`.superficie-escura`). Painel claro dentro dele leva `foco-claro`, que devolve o anel de foco à cor normal.
5. Quatro raios, só os dos protótipos: `miudo` (6 px, selo e amostra), `controle` (10 px, todo controle), `cartao` (16 px, cartão e painel) e `pill` (chip, busca). A ponte shadcn em `globals.css` ainda deriva `rounded-sm…xl` para as páginas do template; sai com os namespaces padrão (P-1304).
6. Texto corrido 16 px. Uma escala de tamanho para a loja toda, checkout incluído: xs…4xl + `mini` (`4xl`, 40 px, só no título do hero, o teto do `clamp` de `home.html`). Título com `text-balance` e texto corrido com `text-pretty` (a última linha não fica com uma palavra só; nada é cortado): regra para tela nova (as mais antigas ainda não seguem todas).
7. Larguras: loja `container-loja` (1240 px); checkout `container-estreito` (1080 px); conta na largura da loja, com os formulários de entrar, criar conta e senha em `max-w-lg`; texto corrido `container-leitura` (42rem = 672 px, a `.desc` de `produto.html`); resumo do pedido `coluna-resumo` (340 px). Espaço entre seções da página: `secao` (48 px, `gap-secao`/`mt-secao`); na home, cada bloco carrega a margem do protótipo (categorias 8 px, hero 20 px, cartões 40 px) em vez do vão uniforme. Breakpoints: ver Layout.
8. Cor de erro nunca como fundo de promoção ou desconto.
9. Auditoria histórica dos protótipos: `docs/historico/design-audit.md`. Em conflito, valem as regras de `04-frontend/`.
10. Um token só existe se algum protótipo de `docs/prototypes/` usa o papel. O valor segue o protótipo, salvo ajuste com motivo escrito no `tokens.css`: WCAG (ex.: `borda-enfase`, `texto-desabilitado`) ou valores unidos (ex.: hero com `radius-cartao`). Novo namespace de token → cadastrar em `src/utilities/tokenScales.ts`.
11. Tokens enxutos (`tests/int/design-tokens.int.spec.ts` confere):
    - Cores quase iguais (ΔE < 3) viram uma só. Mesmo valor com papéis diferentes pode (ex.: `acao-primaria` e `superficie-inversa-elevada`).
    - Nome é papel genérico, nunca de uma página (funil, cabeçalho, miniatura…). Específico só com motivo escrito no `tokens.css`, ao lado do token (as alturas do cabeçalho, do menu de categorias, da barra de avisos e do hero; `coluna-resumo`, `aspect-blog` e `duracao-longa`).
    - Superfície escura em 3 camadas, como a clara: `superficie-inversa` (rodapé, avisos), `-elevada` (cabeçalho, gaveta), `-realce` (hover, miniatura sem foto).
12. `borda-enfase` (campo, chip, quadro): tom suave, mas ≥ 3:1 sobre base, cartão e elevada (gate). `borda-padrao` é divisória e contorno de cartão, e contorno de controle que o texto, a foto ou o ícone já identifica (a paginação, as miniaturas e o "Ampliar foto", a caixa da forma de pagamento, e o botão "Limpar filtros" do catálogo, como o `.f-clear` do protótipo: o texto identifica o controle, a borda não precisa dos 3:1). O dourado `acao-destaque-forte` como borda ou anel só alcança 3:1 sobre `superficie-cartao` (2,8:1 sobre base): a seleção dourada (`shadow-selecionado`) soma espessura ao anel e vive em cartão.
13. `texto-desabilitado` também valida 4,5:1. Por isso difere do secundário pela cor (cinza neutro × marrom) e, sempre, por pista fora da cor: fundo elevado, borda tracejada e o motivo em texto ("Esgotado").

## Camadas (z-index)

1. Só por token (`z-<nome>`), nunca número. `tests/int/z-index-tokens.int.spec.ts` reprova `z-50`, `z-[60]`, `z-index: 3` e `zIndex` nas pastas base (as de `tests/helpers/guarded.ts`).
2. Ordem única, de baixo para cima (os valores ficam no `tokens.css`):
   - locais, dentro do cartão: `link-esticado` < `sobre-link`
   - globais: `fixo` (cabeçalho e barra fixa do resumo) < `avisos` (barra de avisos: rola com a página, e o alvo de 44 px dos botões dela passa 6 px por cima da linha presa do cabeçalho) < `sobreposicao` (fundo escuro de gaveta e modal) < `gaveta` < `modal` < `menu` < `toast` < `pular-conteudo`
3. `menu` fica acima de modal e gaveta: menu só abre a partir da camada ativa (o resto está inerte), e a lista de um select dentro do modal precisa aparecer por cima dele.
4. Uma camada modal por vez: nunca abrir modal por cima de gaveta.
5. O sonner põe o toaster em 999999999; `tokens.css` devolve à camada `toast`, abaixo do link de pular, com `:root [data-sonner-toaster]` (o sonner 2 injeta o CSS dele no `<head>` depois do nosso, com o mesmo peso de seletor).

## Ícones

1. Um componente só: `Icon` de `src/components/ui/icon.tsx` (`<Icon name="check" size="sm" />`). Só ele importa `lucide-react` (o lint reprova nas pastas base). Ícone novo: cadastrar no catálogo `ICONS`.
2. Quatro tamanhos: `sm` 16 px (dentro de texto e controle), `md` 20 px (aviso), `lg` 24 px (destaque, substituto de foto — com o desenho da categoria do produto quando há —, estado vazio), `xl` 32 px (o disco das "Categorias populares"; 34 no protótipo). Nada de `size-*` por fora.
3. Uma espessura: 1,5 px na tela em qualquer tamanho (o componente calcula o traço do desenho; o `absoluteStrokeWidth` do Lucide fica obsoleto na 1.x). Motivo: o protótipo usa 1.8 no desenho de 24 mostrado em 18 px (≈ 1,35 px), arredondado para meio pixel.
4. Ícone próprio na grade 24 do Lucide, com 2 px de respiro, pontas e junções redondas, via `createLucideIcon`.
   - Hoje: `heptagram` ({7/3}, como o logo) e os da fileira de categorias com desenho do `docs/prototypes/home.html`: `goblet` (taça, Firmas), `pendant` (pingente, Pingentes), `gem` (gema, Pedrarias), `key` (chave, Chaveiros), `droplet` (gota, Aromaterapia), `leaf` (folha, Naturais), `candle` (vela, Velas) e `beads` (contas, Guias). `gem` e `key` são próprios porque o Lucide 0.563 redesenhou os dois, `leaf` porque o Lucide 1.x a redesenhou e `droplet` porque o 1.x reescreveu o caminho (o desenho ficou igual): próprio, o desenho não muda sem aviso numa atualização.
   - Os do cabeçalho também são o desenho do protótipo: `search`, `arrowRight`, `message` (WhatsApp), `heart`, `user`, `cart`, `menu` e `close`.
   - Os da faixa de confiança do rodapé: `truck` (frete), `refresh` (troca) e `shieldCheck` (pagamento seguro).
   - A `star` da nota (preenchida, `fill="currentColor"` como no protótipo), só nos cartões de exemplo: os da home (vitrine, ofertas e depoimentos) e o card de exemplo do `/design-system`.
   - A `compass` (bússola) do cartão "Para iniciantes" de "Compre por finalidade".
   - O `filter` (três linhas que encolhem) do botão "Filtrar" da categoria, de `docs/prototypes/categoria.html`.
   - Os do módulo de entrega do carrinho, de `docs/prototypes/carrinho.html`: `mapPin` (alfinete do CEP) e `bolt` (raio, SEDEX; o PAC usa o `truck`).
   - A `arrowLeft` (seta de voltar) do checkout, de `docs/prototypes/checkout-entrega.html`: "Voltar ao carrinho" do cabeçalho (na Confirmação, "Continuar comprando") e da Entrega; e o "Meus pedidos" (voltar) da tela do pedido.
   - O `trash` (lixeira do "Remover" da linha do carrinho), de `docs/prototypes/carrinho.html`.
   - O `copy` (do Lucide) está no catálogo sem uso: o "Copiar código" do Pix ficou sem ícone.
5. Decorativo por padrão (`aria-hidden`); com `label`, vira imagem com nome em PT-BR.
6. **Ilustração decorativa ≠ ícone.** Os tamanhos de ícone (2) valem para a interface. O desenho grande do protótipo no lugar de uma foto que ainda não existe (`.fin-media`, `.b-media`, `.story-media` de home.html) e a marca-d'água da newsletter (`.marca-dagua`) são ilustração: `Illustration` de `src/components/ui/illustration.tsx` (`<Illustration name="beads" size="panel" />`), o mesmo desenho do catálogo `ICONS`, em quatro tamanhos do protótipo (`card` 56 px, para os 52–64 px dos cartões; `panel` 110 px; `watermark` 220 px; `backdrop` 520 px, o fundo das telas do checkout, `body::after` de checkout-entrega.html) e um traço por tamanho (no desenho de 24: 1.3, 1.1, 0.6 e 0.45; o do `card` foi unificado, porque nos cartões de 52–64 px o protótipo varia de 1.2 a 1.5), sempre `aria-hidden` e sem rótulo possível. O fundo do desenho provisório é o gradiente radial do protótipo, pelos tokens (`bg-radial-[…] from-… to-…`; os dois tons que só existem nele são `arte-provisoria-escura` e `arte-provisoria-quente`, com o motivo no `tokens.css`). `lucide-react` segue importado só em `ui/icon`.
7. **Símbolo do Pix: não é ícone da loja.** É marca do Banco Central ([Manual de Uso da Marca Pix v1.6](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/I_manual_uso_marca_pix.pdf)). O BCB não publica os arquivos; o desenho vem da [Simple Icons 16.38.1](https://cdn.jsdelivr.net/npm/simple-icons@16.38.1/icons/pix.svg) (CC0, traçado da página do Pix do BCB), pelo `PixMark` de `src/components/ui/pixMark.tsx` e pelo token `marca-pix` (`#77B6A8`, o verde oficial).
   - Nunca redesenhar nem mudar a cor (sem gradiente, contorno, sombra ou efeito). 24 px fixos, o mínimo do manual.
   - Decorativo ao lado da palavra "Pix" (`aria-hidden`; com `label`, imagem com nome, como o `Icon`). Sem par no gate de contraste: o sentido está no texto ao lado.
   - Hoje só na escolha da forma do checkout (`PaymentStep`).
   - Decisão do dono: o símbolo ao lado da palavra "Pix", como faz o mercado, embora o manual peça a marca completa (símbolo + logotipo) nesse caso. Risco aceito.

## Nomes

1. Tokens (variáveis e utilitários do CSS, como `--color-acao-primaria` e `transicao-suave`) em português.
2. Código em inglês: arquivos, componentes, props, funções, variáveis e tipos.
3. Texto para o cliente e mensagens (inclusive títulos de teste e saída de scripts) em português.
