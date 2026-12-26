# Tela: home

> Objetivo: regras da página inicial e dos blocos dela. · Ler antes de: mexer em `/`, em `src/blocks/home/` ou na vitrine. · Fonte de verdade de: a tela da home e o que cada bloco mostra ou esconde.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

Código: `src/app/(app)/page.tsx` (que usa `src/app/(app)/[slug]/page.tsx`), `src/blocks/RenderBlocks.tsx`, `src/blocks/home/` e `src/lib/showcase.ts`. Desenho de partida (antigo): `docs/prototypes/home.html`; em conflito vale este documento.

## Home

1. O dono monta a home no painel, na página `home` da coleção `pages`: escolhe os blocos e a ordem. A loja usa só os blocos, nunca o hero do template. A página é estática e se refaz quando muda algo que ela mostra: a home, os produtos, o estoque, as categorias, as fotos, o cabeçalho e o rodapé ([cache](../../03-arquitetura/cache.md)).
2. Sem a página `home` publicada: "Loja em preparação", "A página inicial ainda está sendo montada. Enquanto isso, veja os produtos da loja." e "Ver produtos" → `/shop`. Nunca uma página em branco.
3. Um `h1` só: o título do hero. Sem hero (bloco ausente, sem título ou sem slide), o `h1` é o nome da loja, só para o leitor de tela.
4. Bloco sem dado some, e bloco que quebra some sozinho, com os outros de pé (`BlockBoundary`; para robô de busca, o Next sobe o erro para a página). Se a leitura da vitrine ou das categorias falhar, a página segue sem ela.
5. Conteúdo de exemplo nunca vai para o ar: a regra é a [marca](../marca.md), item 9.

### Blocos com dado real

| Bloco | O que mostra | Some quando |
| --- | --- | --- |
| `heroOrixas` | Texto fixo com o `h1`, os botões e o carrossel dos Orixás | Sem título ou sem slide com Orixá |
| `categoryIcons` | As categorias em discos, na ordem do cadastro; no celular, a fileira rola para o lado | Sem categoria |
| `featureCards` | Até 3 cartões, cada um com um produto e o "a partir de" | Sem cartão visível |
| `productShowcase` | A vitrine: "Mais vendidos" ou "Destaques" | Sem produto |
| `purposeCards` | "Compre por finalidade": até 4 cartões livres com foto, texto e link (sem destino, vai a `/shop`) | Sem cartão |
| `editorialStory` | Texto, foto, até 2 links e, se preenchido no painel, um "a partir de" digitado, que não vem de produto (P-1326) | Sem título; em produção, se estiver marcado como exemplo |

Texto rico (`content`) e formulário (`formBlock`) também entram na home, como nas [páginas do painel](paginas-e-erros.md).

### Blocos só de exemplo

`weeklyOffers` (Ofertas da semana), `socialProof` (Quem compra, recomenda), `blogTeaser` (Saberes do axé) e `newsletter` (Assine e ganhe) nunca aparecem em produção, mesmo com a caixa de exemplo desmarcada, e em desenvolvimento levam o selo. A newsletter não guarda nem envia nada: valida o e-mail e mostra a mensagem. As âncoras deles são fixas (`#ofertas`, `#prova-social`, `#blog`, `#newsletter`), para o teste de produção conferir que somem.

### Hero

- Botão principal, o dourado da tela (Componentes 2): leva à vitrine da própria home (`#mais-vendidos`; o destino não se edita no painel). Só aparece se a vitrine aparece.
- O rótulo segue a vitrine: "Ver mais vendidos" só com vendas de verdade; no sorteio, "Ver destaques". Com mais de uma vitrine na página, vale a primeira.
- O carrossel troca a cada 6 s, com botão de pausa à vista; para com o mouse ou o foco em cima; com um slide só, não gira e não tem botão (Acessibilidade 9).
- A 1ª foto vem com prioridade; cada outra só entra quando o slide anterior aparece, para não baixar as 12 de uma vez. Slide sem foto: o desenho provisório, com o nome e o Trono.
- "12 Tronos" é doutrina de uma escola só; o dono sabe e aceitou em 04/11/2026.

### Vitrine

- "Mais vendidos" (o título do painel) só com vendas pagas de 8 ou mais produtos diferentes nos últimos 30 dias (`BEST_SELLERS`): os 8 mais vendidos por quantidade. Esgotado aparece, como "Esgotado".
- Abaixo disso, um sorteio de 8 produtos com estoque, o mesmo o dia inteiro, trocado com o dia de São Paulo, quando a home se refaz (o cache dura até 1 h), com o título "Destaques": chamar sorteio de "mais vendidos" seria número inventado.
- Abas por categoria (`tabs` no painel): até 4, as dos primeiros cards, e só com 2 ou mais categorias (Componentes 6).
- Em desenvolvimento, a vitrine marcada como exemplo mostra os cartões do protótipo, com o selo.
- Âncora fixa `#mais-vendidos` na 1ª vitrine; as seguintes, `#mais-vendidos-2`, `-3`….

### Cartões de destaque

- Cartão com produto: o link e o preço vêm dele. O "a partir de" é o do catálogo (o menor preço entre todas as variações que a página do produto oferece). Produto fora do catálogo fica sem preço, nunca com o fixo do painel, que seria preço inventado.
- O preço digitado no painel só vale no cartão sem produto, que é de exemplo e só aparece em desenvolvimento.
- Cartão real sem produto (apagado ou despublicado) some.
