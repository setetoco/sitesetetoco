# Auditoria dos protótipos (etapa 4)

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época (o `docs/design.md` de então é hoje [design-system.md](../04-frontend/design-system.md) e os outros docs de [frontend](../04-frontend/README.md)).

Seis protótipos de `docs/prototypes/`, lidos inteiros e conferidos com `docs/design.md` e com os tokens da época (`docs/design/referencia/tokens-antigo.css`, removido no commit `dfd4e84`; só no histórico do git). Nomes de token abaixo: os atuais (`src/app/(app)/tokens.css`). Os itens que o dono já conhecia ficaram de fora: avaliações e números inventados, "6x" × "3x sem juros", cupons diferentes e "troca em 30 dias".
Severidade: **A** alto · **M** médio · **B** baixo. `L` = linha do protótipo.

## Problemas comuns a todas as páginas

- **A** Anel de foco dourado claro (`gold-400`) sobre fundo claro: 2,07–2,21:1, abaixo do mínimo de 3:1. → usar o token `foco` (#8a6318). `gold-400` só em fundo escuro.
- **A** Borda de campo com `--line` (12% de opacidade): 1,27–1,36:1, abaixo de 3:1. → usar o token `borda-enfase`.
- **A** Fontes pelo Google Fonts (CDN), o que é proibido. → usar `next/font/local` (já feito nesta etapa).
- **A** "CNPJ 00.000.000/0001-00" (ou 0000-00): dado legal inventado, bloqueia publicação.
- **A** Gavetas fechadas (menu, filtros) continuam recebendo foco pelo Tab. → `inert` quando fechada; ao abrir, o foco entra, Esc fecha e o foco volta ao gatilho.
- **A** O fluxo de compra não funciona sem JavaScript (formulários sem `action`, totais montados por JS).
- **M** Cor de sucesso antiga `#2E7D5B`, que reprovava o AA. → usar o token recalibrado (#2b7756).
- **M** Faltam ou estão errados: o link "Ir para o conteúdo" (às vezes "Pular…") e o `<main tabindex="-1">`.

## Por página

### home.html
- **A** Busca em tela cheia no celular sem como fechar (L515, 1797).
- **A** Hero (6 s) e barra de avisos (5 s) giram sem botão de pausa (L2609, 2723); `aria-live` anuncia a cada troca.
- **A** Preço em dourado `gold-500` em cartão claro: 3,04:1 (L765).
- **A** Texto: "Restam 4 unidades" e barra "X de Y vendidos" são escassez; "proteger a casa, o corpo e os caminhos" promete resultado espiritual; o blog prescreve ritual ("a ordem certa", "o preparo correto").
- **M** Header condensa animando `height`/`font-size`, o que causa CLS (L99–295). O comentário "zero CLS" não confere.
- **M** E-mail inválido na newsletter apaga o campo e põe o erro no placeholder (L2698).
- **M** "12 Tronos" e as atribuições aos Orixás são doutrina de uma escola só, apresentada como fato. Validar com o dono.

### categoria.html
- **A** XSS refletido: `?linha=<img onerror>` executa script (L2551, 2618). Parâmetros da URL não são validados; `?disp=foo` quebra a página.
- **A** Cada filtro ou troca de página re-renderiza por `innerHTML` e o foco cai no `<body>` (L2597).
- **A** A gaveta de filtros não é um diálogo, e "Ver produtos" fica depois dos 12 cards na ordem do Tab (L2736, 2141).
- **A** Toolbar estoura 320 px (410 px). O painel de filtros sticky (845 px) não cabe numa tela de 800 px.
- **M** Dois cliques rápidos travam "Adicionar" em "Adicionado ✓". Preço sem `tnum`.

### produto.html
- **A** `role="listitem"` no `<button>` das miniaturas apaga o papel de botão (L869).
- **A** `.escuro :focus-visible` não pega o próprio elemento: o foco no header fica em 2,12:1 (L98).
- **A** No celular, Entrar e Carrinho ficam sem nome acessível (L308).
- **A** Texto: "trabalhos de firmeza", "sustentação do pedido" e a seção "Como usar na tradição" são prescrição ritual. Trocar por "Uso e cuidados" + "converse com quem te orienta".
- **M** A descrição ("uma semana acesa") contradiz o aviso CDC ("nunca deixe acesa sem supervisão").
- **Requisitos (`.anot`, texto do dono — entram na etapa 8):**
  1. Imagem principal: alt obrigatório, `width`/`height` declarados, prioridade de carregamento (LCP) (L849).
  2. Zoom = sobreposição simples na própria página; miniaturas roláveis no celular; imagem por variante (L883).
  3. Preço em centavos (inteiro) no dado; `tnum` sempre (L904). O "sem parcelamento" da anotação foi substituído por "até 3x sem juros", **PROVISÓRIO**: a decisão final é na etapa 5, com a taxa do Mercado Pago. Parcelas vêm só de `src/lib/payment.ts` (`docs/design.md`, Componentes 11).
  4. Variante selecionada fica na URL; a esgotada continua focável e anuncia "indisponível", não some (L931). Seletor = `radiogroup` com `aria-checked`.
  5. Aviso de segurança sempre que o produto tiver classe de risco (CDC art. 31) (L955).
  6. CTA presente e em destaque desde já; a ação real vem com o carrinho (L979).
  7. Peso e dimensões vêm da variante selecionada; país de origem é lacuna declarada (L997).
  8. Seção editorial é só estrutura; o conteúdo real vem do dono (L1026).
  9. Variante única: sem seletor, mesmo layout, nada muda de lugar (L1135).
  10. Esgotado: preço visível em `texto-secundario`; CTA continua, com `aria-disabled` e foco preservado (L1169).
  11. Sob encomenda: o rótulo do CTA muda; o prazo extra entra como microcopy quando houver dado real (L1180).

### carrinho.html
- **A** O frete escolhido é guardado pelo preço, não pelo id: abaixo de R$ 199 o resumo mostra "Grátis" e o Total sai sem o frete (L2009).
- **A** Ao remover um item, o foco cai no `body`; "Desfazer" só aparece no toast, que some em 8 s.
- **A** Texto: "Últimas N unidades" em vermelho (escassez), "Pemba **consagrada**", "Complete o axé" (fé como gatilho de venda).
- **M** Contas em ponto flutuante (diferença de R$ 0,01 possível). → usar centavos inteiros.
- **Escopo:** cupom e sugestões de produto (cross-sell) são do item 10, "Depois da 1ª venda".

### checkout-entrega.html
- **A** Pede dados pessoais (e-mail, nome, CPF) **antes** de mostrar frete e prazo (design.md, Texto 6).
- **A** "Trocar CEP" deixa o rádio do frete marcado, mas o envio diz "Escolha uma forma de envio" (L762).
- **A** A máscara do celular trava no hífen (L728).
- **A** Campo com erro: a borda vermelha esconde o foco. Falta o resumo de erros no topo.
- **A** "Ambiente 100% seguro" é promessa absoluta, quase um selo. → trocar por um fato ("Pagamento processado pelo Mercado Pago").
- **M** "Sem número" usa `disabled`, então o campo não vai no envio.

### checkout-pagamento.html
- **A** Sem proteção contra envio duplo (risco de cobrança em dobro) (L744).
- **A** Não existe estado de pagamento recusado ou expirado ("o que houve + o que fazer, dados preservados").
- **A** No celular, os links do stepper ficam vazios (L252).
- **M** O resumo no celular esconde subtotal, frete e desconto.
- Nota: o formulário de cartão é só referência visual; o real será o Payment Brick do Mercado Pago.

## Diferenças entre as páginas

| Item | Diferença |
|---|---|
| Header | home, categoria e carrinho: header completo (WhatsApp, Favoritos, busca com `/`). produto: header diferente (busca em pill, botões com emoji, sem WhatsApp/Favoritos). checkout: header mínimo de 64 px com "Ambiente 100% seguro". |
| Barra de avisos | 3 frases que giram (frete, cupom, 6x) × produto: "Axé com respeito · Loja em construção". |
| Marca | "7 Toco" × "Loja 7 Toco"; tagline "artigos de umbanda" × "Artigos de Umbanda" (produto); sem tagline no checkout. |
| Busca | "Busque por firmas, pingentes, pedras…" × "Buscar velas, guias, ervas…" (produto). |
| Nav | "Institucional" aparece em home, categoria e carrinho, mas não em produto. A ordem das categorias no rodapé difere da do header. |
| CTA principal | produto: pill dourado claro (#d9a644). carrinho e funil: retangular dourado (#c08a2d), raio 10 ou 12. |
| Resumo do pedido | carrinho com coluna de 360 px; funil com 340. Entrega tem barra dourada no topo, pagamento não. h2 de 19 px × 18 px. No celular, o funil esconde subtotal e frete. |
| Rodapé | home, categoria e carrinho: completo (faixa de confiança, redes, colunas, "Feito com axé"). produto: simples ("Compra protegida", "Atendimento com respeito ao axé"). checkout: mínimo. |
| Card de produto | home: barra "vendidos" + nota. categoria: "Encomendar" + "Restam N". produto: sem relacionados. |
| Mini-carrinho | existe em home e categoria; não existe em produto e carrinho. |
| Link de pular | "Pular para o conteúdo" (home, categoria) × "Ir para o conteúdo" (checkout) × ausente (produto). |

## Conflitos de valores (protótipo × token) — decididos

> **Revisto em 2026-11-03 (design system parte A):** tokens enxutos. Sem tamanhos `*-funil` (uma escala só), sem `altura-cabecalho-funil`, `container-funil` → `container-estreito`, raios só `miudo`/`controle`/`cartao`/`pill`, `superficie-apoio` → `superficie-elevada`, cabeçalho/miniatura/selo → `superficie-inversa*`. Regras atuais: `docs/design.md`, seção Tokens.

**Decisão do dono (2026-11-03): todas as recomendações abaixo aprovadas.** CTA dourado único = `acao-destaque-forte` (#c08a2d); `acao-destaque`/hover removidos (o anel de foco no escuro virou o slot `foco-inverso`). Tokens novos: `container-loja` (1240) e `radius-cartao` (16); raios `*-funil` removidos. A revisão da parte A (acima) prevalece onde a tabela diverge: as linhas 9, 11, 12 e 15 já estão com o resultado dela.

| # | Protótipo | Token atual | Decisão |
|---|---|---|---|
| 1 | Foco `gold-400` em fundo claro | `foco` #8a6318 | Manter o token (WCAG vale mais que o protótipo). |
| 2 | Borda de campo `--line` 12% | `borda-enfase` #927d69 | Manter o token (WCAG). |
| 3 | Sucesso `#2E7D5B` | `feedback-sucesso-texto` #2b7756 | Manter o token (AA). |
| 4 | CTA dourado: `#d9a644` × `#c08a2d`; pill × retangular | dois slots | Decidido: `acao-destaque-forte` (#c08a2d). Forma: retangular (`radius-controle`) em toda a loja. |
| 5 | Texto corrido 15 px, altura de linha 1,6 | `text-base` 16 px, `leading-texto` 1,5 | 16 px (melhor leitura no celular). Altura de linha 1,5 ou 1,6: tanto faz. |
| 6 | Largura máxima 1240 px (todas as páginas da loja) | `max-w-6xl` 1152 / funil 1080 | Criar token `container-loja` = 1240 px. O funil segue em 1080. |
| 7 | Breakpoint 900 px | Tailwind `md` 768 / `lg` 1024 | Manter Tailwind (`lg` para gaveta → coluna), como pede o design.md. |
| 8 | Easing `(.32,.72,.28,1)`, 260 ms, spring | `ease-padrao` (.4,0,.2,1), 250 ms | Manter os tokens; diferença quase invisível. Sem spring (passa do alvo). |
| 9 | Raio de card 14 px (home, categoria) × 16 (funil); controle 10 × 6 | raios antigos 18 / 10 / 6 | Quatro raios: `cartao` 16, `controle` 10, `miudo` 6 e `pill`. |
| 10 | Sombra flutuante `0 20px 50px .22` (mini-carrinho, mega) | `shadow-sobreposto` | Usar `shadow-sobreposto`, sem token novo. |
| 11 | Meios-pixels (13,5 / 12,5 / 13 / 10,5 / 9,5 px) | escala xs…3xl | Uma escala só para a loja toda, checkout incluído; 9,5–10,5 → `mini`/`xs`. |
| 12 | Header do checkout 64 px | `altura-cabecalho` 76 / móvel 60 | Sem token próprio (tokens enxutos): o checkout usa as alturas de cabeçalho existentes. |
| 13 | Coluna do resumo 360 px (carrinho) | `coluna-resumo` 340 | Uma só: 340 px. |
| 14 | Vermelho de erro como fundo de selo de desconto/favorito | `feedback-erro-*` | Nunca usar cor de erro para promoção (desconto é "Depois da 1ª venda"). |
| 15 | Dourado `gold-500` como fundo de miniatura, `terra-500` como fundo | sem slot | Usar `superficie-inversa-realce` (miniatura sem foto); não criar slots só para foto provisória. |

## Fora dos protótipos: header e rodapé do template (resolvido na etapa 6)

O axe em `/design-system` acusava no header e rodapé do template: `color-contrast` (textos do rodapé), `target-size` (links do rodapé) e `button-name` (carrinho no celular). Resolvido em 05/11/2026 (etapa 6): os dois foram refeitos a partir de `home.html` (`src/components/Header`, `src/components/Footer`; regras em `docs/design.md`, "Cabeçalho e rodapé"), e o axe WCAG 2.2 AA passou a olhar a página inteira, não só o `#conteudo`, em 1440 e 320 px (`tests/e2e/design-system.e2e.spec.ts`, `home.e2e.spec.ts` e `checkout.e2e.spec.ts`, inclusive com submenu, gaveta, paleta de busca e mini-carrinho abertos).
