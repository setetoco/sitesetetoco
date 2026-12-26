# Marca e identidade

> Objetivo: dizer o que a identidade da loja é e o que é proibido no visual. · Ler antes de: mudar cor, logo, fonte, tom visual ou conteúdo de exemplo. · Fonte de verdade de: a identidade visual (decisão do dono).
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Identidade (decisão do dono)

1. Identidade visual é do dono. Skills de design ajudam em acessibilidade, layout, espaçamento e acabamento; **nunca trocam cores, marca ou estilo**.
2. Protótipo é referência antiga, não fonte de verdade. Em conflito, **WCAG vale mais que o protótipo**, e o doc da tela também ([arquivos de referência](README.md#arquivos-de-referência)). Dados fictícios do protótipo (preços, avaliações, números, WhatsApp) nunca vão para o ar: em desenvolvimento, só como exemplo marcado (9).
3. Paleta: marrom, dourado e creme (valores no `tokens.css`). Mudou um token → rodar o gate de contraste.
4. Logo: heptagrama {7/3} em traço + nome em maiúsculas com tracking largo (Lora 600) + começo do nome (`wordmarkAccent`, hoje "7") em dourado, itálico e maior + slogan em maiúsculas pequenas (Inter 500). Texto em contorno (fontes OFL), então o logo não depende de fonte; nome acessível = `brand.name` ("Loja 7 Toco"). As fontes do script ficam em `scripts/brand/fonts/` e nunca vão para o site.
5. Favicon: quadrado arredondado `superficie-inversa-elevada` com o heptagrama `destaque-marca` e traço mais grosso. O quadrado separa o símbolo da aba clara e da escura; nada de media query de tema.
6. Fontes: Inter (texto) e Lora (títulos), hospedadas no próprio site (sem CDN de fontes). Preço e tabela sempre com números tabulares (`tnum`).
7. Mood: sóbrio, acolhedor, digno, confiável. Não é premium nem luxuoso.
8. Proibido no visual: caveiras, vermelho-e-preto agressivo, letra gótica, visual esotérico genérico, contador de urgência, escassez fabricada, pop-up agressivo, selo ou credencial inventados, símbolos só da linha de esquerda.
9. Nunca avaliação ou número fictício no ar. O fictício do protótipo (preços, notas, depoimentos, números, cupom, CNPJ, WhatsApp) é **exemplo visual**:
   - O item ou bloco que pode ser real ou exemplo tem no painel o campo "Conteúdo de exemplo" (`isExample`, `src/fields/isExample.ts`); o bloco que só existe como exemplo não tem a caixa, só o aviso na descrição. Em desenvolvimento aparece com o selo "EXEMPLO" (`ExampleSeal`, `src/components/store/ExampleSeal.tsx`); em produção não é renderizado (`isVisible` de `src/lib/example.ts`), nem se o banco de dev for para o ar.
   - Bloco ou item que só existe como exemplo (Ofertas da semana, Quem compra recomenda, Saberes do axé, Newsletter, Favoritos, as redes sociais da gaveta; no catálogo, as ordens "Mais avaliados" e "Melhor nota", os filtros "Últimas unidades" e "Sob encomenda" e o coração do card) nunca renderiza em produção (`isExampleOnlyVisible`, que só lê o ambiente). No catálogo esses itens são inertes: escolher só mostra o aviso de exemplo, sem mudar endereço nem resultado.
   - Produção decidida no componente de servidor (`process.env.NODE_ENV === 'production'`), que passa `isProduction` como prop; nenhum componente lê `NODE_ENV` sozinho para mostrar ou esconder exemplo. Exceções que não são exemplo (a espera do carrinho que só o StrictMode do dev pede): `useCartState` (`src/components/Cart/useCartState.ts`) e `ConfirmationView` (`src/components/Checkout/ConfirmationView.tsx`, `devMountKey`). Dois componentes de servidor leem `NODE_ENV` e decidem sozinhos, sem passar a prop: `Orders/OrderContact.tsx` (o contato de exemplo na tela do pedido) e `BeforeDashboard/index.tsx` (o painel).
   - Os textos fictícios ficam num arquivo só, `src/endpoints/seed/homeExamples.ts`; o `pnpm check:launch` acusa `BEMVINDO`, o CNPJ e o WhatsApp de exemplo e o "+12 mil" até ele sair (etapa 24; o comando também lê os testes, e um deles ainda traz o WhatsApp de exemplo: P-1331).
   - Sem dado real, o bloco some (nada de seção vazia). A vitrine da home sem vendas suficientes sorteia produtos 1 vez por dia com o título "Destaques"; "Mais vendidos" só com 8+ produtos vendidos em 30 dias (`BEST_SELLERS`, `src/lib/showcase.ts`).
