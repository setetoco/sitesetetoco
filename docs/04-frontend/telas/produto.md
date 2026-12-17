# Tela: página de produto

> Objetivo: regras da página de produto. · Ler antes de: mexer em `/produto`, galeria, variação ou ficha. · Fonte de verdade de: a página de produto.
> Conferido contra o código em: 2026-12-09, commit fa12fbb. Veio do antigo doc de design (fase 4); onde a migração corrigiu algo, a seção "Correções da migração" no fim diz o quê.

## Página de produto

Como `docs/prototypes/produto.html`. Código: `src/app/(app)/produto/[slug]/page.tsx`, `src/components/product/`, `src/lib/product/`.

1. Endereço `/produto/<slug>`; o antigo `/products/<slug>` → 308 (`redirects.ts`, com a query). Todo link passa por `productHref` (`src/lib/product/href.ts`). Slug inexistente, rascunho ou produto sem preço vendável → 404 da loja.
2. Variação no endereço: `?variacao=<slug da opção>`, um por grupo na ordem dos grupos, unidos por `_` (`?variacao=verde_grande`). Repetido, vazio, com mais de 200 caracteres ou desconhecido → ignorado (escolha padrão), nunca erro. O antigo `?variant=<id>` → 308 para o novo. Canonical sem `?variacao`.
3. Escolha padrão: a variação comprável mais barata (empate → ordem do cadastro); nenhuma comprável → a mais barata com preço ("Esgotado").
4. Trocar a variação empilha o endereço (`pushState`, sem ir ao servidor); voltar/avançar restaura a anterior.
5. Ordem: caminho (`Breadcrumb`: Início › 1ª categoria › nome) → galeria × compra (lado a lado a partir de `lg`, galeria presa ao rolar; uma coluna abaixo) → "Sobre este produto" e "Uso e cuidados" (lado a lado a partir de `lg`; uma embaixo da outra abaixo).
6. Compra, de cima para baixo: nome da 1ª categoria acima do `h1`; selo `Badge` `lg` "Disponível"/"Esgotado"; `Price` (normal, Pix, parcelas) e "unidade · 700 g" só com peso (o da variação, como na ficha); seletor de variação; aviso de segurança; botão dourado; "Compra segura · Mercado Pago"; ficha do produto.
7. "Sob encomenda" não aparece na página (sem regra de prazo): só como exemplo no `/design-system` (decisão do dono).
8. Esgotado: preço visível em `texto-secundario`, botão "Esgotado" com `aria-disabled` (segue focável). Variação sem preço (aberta por link): nenhum preço na tela, nem o de outra. Todo o estoque do item (a variação escolhida, senão o produto) já no carrinho, somando as linhas pela conta do carrinho (`totalsByStockKey`): botão "Todo o estoque já está no carrinho" com `aria-disabled` (focável; o clique não manda nada), o selo segue "Disponível"; muda na hora quando o carrinho muda com a página aberta (`Cart/AddToCart.tsx`).
9. Galeria: foto principal 1:1 (`productMain`, `preload` + `fetchPriority="high"`, foto inteira); miniaturas de 72 px (`productThumb`) roláveis na horizontal, botões "Foto 2 de 4" com `aria-current` na atual e borda `acao-primaria` (o `borda-enfase` do protótipo não tem 3:1).
10. Foto por variação (campo `variantOption` da galeria): ao abrir, a 1ª foto da variação, senão a 1ª geral; ao trocar, a 1ª foto da nova variação; sem foto própria, fica a atual.
11. Zoom: botão de ícone "Ampliar foto" no canto da foto abre `ui/dialog` com o nome do produto e a foto `productZoom` (baixada só ao abrir); Esc fecha e o foco volta ao botão.
12. Seletor: um `radiogroup` por tipo, rótulo "Cor: Branca", `role="radio"` + `aria-checked`, um ponto de Tab por grupo (a marcada). Setas passam por todas as opções; chegar numa comprável a escolhe, numa indisponível só leva o foco.
13. Clique numa opção: vai à variação comprável com essa opção que guarda a escolha dos outros grupos, na ordem dos grupos (o 1º pesa mais); empate → a mais barata → a 1ª (`variantForChoice`, `src/lib/product/selection.ts`). Assim toda variação comprável é alcançável. A opção marcada de uma variação sem estoque (aberta por link) leva a uma comprável com ela, se houver.
14. Opção "indisponível" = nenhuma variação a usa; "sem estoque" = há variação com ela, mas nenhuma comprável. As duas: `aria-disabled`, borda tracejada, fundo elevado e o motivo em texto (Componentes 5).
15. Região `aria-live` educada, presente desde o 1º render: "<Opção>: <preço>, disponível"; se o clique trocou outro grupo, soma "; Tamanho mudou para Grande"; indisponível → "<Opção>: indisponível" ou "<Opção>: sem estoque".
16. Sem JavaScript: os grupos somem (`noscript:hidden`) e o `<noscript>` traz um formulário GET com uma lista de rádios nativos por combinação cadastrada ("Verde · Grande"; a sem estoque desabilitada, "sem estoque") e o botão "Escolher"; o servidor lê o `?variacao`.
17. Aviso de segurança: `SecurityNotice` com o texto livre do campo "Aviso de segurança" do produto; vazio → não aparece.
18. Ficha do produto (cartão): Material, Peso, Dimensões (A × L × C cm), Origem e SKU (da variação escolhida, senão do produto), nessa ordem (`specRows`, `src/lib/product/specs.ts`). Peso e dimensões: os da variação escolhida (antes da escolha, a padrão), nunca misturados com os do produto; sem variações, os do produto (`packageOf`). Linha vazia some; sem linhas, sem cartão. Cada par é uma linha só (`grid-cols-subgrid`): a divisória atravessa rótulo e valor e os dois ficam na mesma linha de base (no protótipo, o vão entre as colunas cortava a divisória).
19. "Sobre este produto" (descrição) e "Uso e cuidados" (caixa `superficie-elevada`) em `container-leitura`, lado a lado a partir de `lg` (empilhadas, a metade direita da página ficava vazia: desvio do protótipo, que as empilha), montados no servidor (os textos longos não vão ao navegador). "Uso e cuidados" termina com a linha fixa "Dúvida sobre a prática? Converse com quem te orienta." (Texto 8). Texto vazio, só espaços ou quebras → a seção não aparece. Títulos h1/h2 do painel saem como h3.
20. Rascunho só para administrador logado (`isAdminPreview`, `src/lib/preview/isAdminPreview.ts`: cookie do modo rascunho **e** login de admin), com `noindex`; sem isso, a página pública.
21. Dados do cache por slug (tag `catalog`, 1 h; `src/lib/product/load.ts`), página montada a cada pedido. Velocidade: LCP abaixo de 2700 ms no celular lento, meta provisória até a etapa 20 (D-0061, P-2004; a das outras páginas é 2500 ms; `tests/perf/product.perf.spec.ts`; medida na P-1101), com o CSS no HTML (`experimental.inlineCss` em `next.config.ts`; decisão do dono, P-1101 feita); medir antes de pôr mais coisa na dobra.

## Correções da migração

Conferidas no código e nas pendências em 07/12/2026.

- Item 21: o LCP era "2400 ms, ~100 ms de folga"; na migração, a medida era 2432 a 2452 ms (P-1101, depois feita).
