# Etapa 7 — Catálogo, filtros e busca (design)

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

Data: 09/11/2026. Roadmap: etapa 7 (escopo 21). Feita em duas rodadas: **7A** (catálogo, filtros, ordenação) e **7B** (busca). Cada rodada termina com a revisão do Codex (fluxo do dono: commits pequenos, só testes rápidos durante a rodada; "Pronto" inteiro, revisor independente e `/code-review` só depois do Codex limpo).

## Intenção

O cliente acha o produto em poucos segundos, sem pensar. Exemplo: quem procura uma vela de 7 dias para Ogum entra em Velas pelo menu (ou já em "Velas › Por Orixá › Ogum") ou digita "vela ogun" na busca, e vê na hora só o que serve, do jeito que quiser ordenar, num endereço que pode mandar pelo WhatsApp.

Nível pedido pelo dono: "elite, sênior". Visual: **igual ao protótipo** `docs/prototypes/categoria.html` (decisão do dono, como foi a home). Onde o protótipo conflita com WCAG ou com "nada inventado", vale a regra do `docs/design.md`, sem pedir licença de novo.

## Metas

1. Página de categoria igual ao protótipo: caminho (Início › Velas), `h1`, frase da categoria, filtros, chips dos filtros ativos, contagem, ordenação, grade de `ProductCard`, paginação, estado vazio, gaveta de filtros no celular.
2. Filtros com contagem real e endereço que guarda tudo (filtro, ordem, página): dá para compartilhar, e o "voltar" do navegador funciona.
3. Busca que acha com erro de digitação, sem acento, por sinônimo e pelo cadastro inteiro (não só pelo nome) — rodada 7B.
4. Rápida (mesmas metas da home no `test:perf`), acessível (axe sem violações, teclado, leitor de tela, 320 px) e boa para o Google.
5. Itens já anotados no roadmap da etapa 7 (abaixo, "Do roadmap").

## Não-metas

- Página de produto (etapa 8), carrinho completo (9), frete (10).
- Avaliações, favoritos, encomenda, promoções "de/por", recomendações, medir o que se busca (PostHog, etapa 19).
- Tornar editáveis pelo painel a ordenação, os 12 por página e os textos fixos (ficam no código: quase nunca mudam e mexer quebraria a página).

## Anti-metas (falha mesmo se "funcionar")

- Exemplo fictício no ar em produção (nota, estrelas, "restam 3", "de/por", favoritos, "Sob encomenda").
- Botão ou ordenação que não faz nada em produção.
- Filtro que leva a uma tela vazia sem saída.
- Mesmo produto em duas páginas, ou produto sumindo entre páginas (ordenação sem desempate).
- Rascunho ou produto não publicado aparecendo.
- Página pulando ao carregar ou ao filtrar (CLS).
- Link antigo (`/shop?category=3`) dando 404.

## Restrições

- Stack de `docs/stack.md`. Ferramentas novas aprovadas pelo dono nesta conversa: extensões `unaccent` e `pg_trgm` do Postgres (Neon suporta). O plugin de busca do Payload (`@payloadcms/plugin-search`) já está previsto na stack para a etapa 7: pacote novo segue a regra 5 do "Pronto" (7+ dias publicado, registrado no `docs/stack.md`).
- Tokens só de `tokens.css`; componentes da loja (`ProductCard`, `Skeleton`, `Badge`, `Price`, `Chip`, `EmptyState`, `ui/sheet`…) em vez de criar novos.
- Preço sempre em centavos e formatado por `src/lib/locale.ts`; preço no Pix e parcelas só de `src/lib/payment.ts` (mesma regra da vitrine).
- Mudança de coleção: `pnpm generate:types`; colunas/índices novos entram na lista da etapa 16 (migrações) no `docs/roadmap.md`.
- Teste antes do código, cada teste novo provado quebrando o código de propósito.

## Decisões do dono

- Seguir o protótipo, inclusive os itens que ainda não existem (favoritos, ordenar por avaliações, estrelas, "de/por", "Últimas unidades"/"restam 3", "Sob encomenda"/"Encomendar"): **em desenvolvimento** aparecem com o selo "EXEMPLO" (como e onde: "Exemplos em desenvolvimento", abaixo); **em produção** nunca aparecem (mesmo mecanismo da home: `isExampleOnlyVisible`, `ExampleSeal`, vigiado pelo `check:launch`). Viram reais nas etapas que os constroem.
- O grupo de filtro "Linha" do protótipo **é o Orixá** (no protótipo, cada guia tem `linha: "Ogum"` etc.): mantém o nome "Linha", com os dados da coleção `orixas`.
- Busca tolerante com `unaccent` + `pg_trgm`.
- Faixas de preço e sinônimos editáveis no painel, num global **Catálogo** (ver "Global Catálogo").
- Os 5 acréscimos: (1) busca pelo cadastro inteiro via plugin de busca; (2) sinônimos (no global Catálogo); (3) produto com variação mostra "a partir de" e conta como disponível se alguma variação tiver estoque; (4) links antigos redirecionam e os submenus do cabeçalho abrem a categoria já filtrada; (5) página de categoria no `test:perf`.
- Duas rodadas: 7A e 7B, no mesmo branch. Cada rodada é revisada pelo Codex; o "Pronto" inteiro, o revisor independente, o `/code-review` e o merge na `main` acontecem **uma vez**, no fim da 7B. Até a 7B, `/shop?q=` continua com a busca simples atual (nome e descrição), em português.

### Exemplos em desenvolvimento (como aparecem)

- O seed ganha produtos provisórios suficientes (como `product-vela.ts` e `product-guia.ts`: imagem provisória, alt marcado) ligados a Orixás, finalidades e materiais, para preencher as categorias e ter mais de 12 numa delas (paginação). Não são "exemplo do protótipo": são dados provisórios do seed, substituídos na etapa 22.
- Os itens só de exemplo ficam **inertes**, com o selo "EXEMPLO", e nunca são renderizados em produção:
  - ordenar por "Mais avaliados" e "Melhor nota" e os filtros "Últimas unidades" e "Sob encomenda": aparecem na lista, mas escolher mostra o aviso de exemplo (`EXAMPLE_ITEM_TOAST`) e não muda o resultado nem o endereço;
  - favorito (coração) no card: botão de exemplo com o mesmo aviso;
  - estrelas/nota, "de/por" e "restam 3": não entram nos cards de produto real (seria número inventado sobre produto de verdade); aparecem só num card de exemplo à parte na página `/design-system`.
- Mesma regra da home: um card ou é real ou é exemplo, nunca mistura dado real com número fictício.

## Rodada 7A — catálogo, filtros, ordenação

### Endereços

| Endereço | O que é |
|---|---|
| `/categoria/<slug>` | página de uma categoria (ex.: `/categoria/velas`) |
| `/shop` | todos os produtos; com `?q=` vira a página de resultados da busca (o cabeçalho já leva para `/shop?q=…`) |
| `/shop?category=<id>` (antigo) | redireciona permanente (308) para `/categoria/<slug>`, mantendo os outros parâmetros; id inexistente → `/shop` |
| `/categoria/<slug-inexistente>` | 404 da loja |

Parâmetros (todos opcionais, em português, valores por slug):

| Parâmetro | Valores | Escolha |
|---|---|---|
| `linha` | slugs de `orixas`, parâmetro repetido (`?linha=ogum&linha=oxum`, o formato nativo do formulário GET, então com e sem JavaScript o endereço é o mesmo) | múltipla (OU dentro do grupo) |
| `finalidade` | slugs de `purposes` | múltipla |
| `material` | slugs de `materials` | múltipla |
| `categoria` | slugs de `categories` — só em `/shop` | múltipla |
| `preco` | faixa do global Catálogo, pelo valor em reais (ex.: `ate-50`, `50-100`, `200-mais`, gerado dos limites) | única |
| `disp` | `em-estoque` (real); `ultimas`, `encomenda` só como exemplo em dev | múltipla |
| `ordem` | `relevancia` (padrão, omitido), `menor-preco`, `maior-preco`; `mais-avaliados`, `melhor-nota` só como exemplo em dev | única |
| `pagina` | 2, 3… (1 omitido) | — |

- Entre grupos: E. Valor desconhecido num parâmetro é ignorado (não quebra a página). `pagina` além da última → 404; `pagina` inválida (0, texto) → ignorada.
- Mudar filtro ou ordem volta para a página 1. Trocar de página leva a rolagem ao topo dos resultados (não ao topo do site), com o foco no título dos resultados.
- Faixa de preço: máximo incluído, mínimo excluído, como diz o rótulo (decisão do dono, 09/11/2026): `ate-50` = até R$ 50,00; `50-100` = R$ 50,01 a R$ 100,00; `100-200` = R$ 100,01 a R$ 200,00; `200-mais` = acima de R$ 200,00. Sobre o preço "a partir de". Faixa que mudou no painel deixa os links antigos com `preco` desconhecido, que é ignorado (a página abre sem esse filtro).

### Global Catálogo (painel)

Novo global "Catálogo" (grupo Catálogo do painel), só o admin edita, leitura pública só do que a loja usa:

- **Faixas de preço:** lista de limites em reais inteiros, em ordem crescente (ex.: 50, 100, 200 → "Até R$ 50", "R$ 50 a R$ 100", "R$ 100 a R$ 200", "Acima de R$ 200"). Rótulos gerados pelo `formatBRL`, não digitados. Regras ao salvar, com mensagem em português: de 1 a 5 limites (2 a 6 faixas), cada um inteiro > 0, estritamente crescentes. Assim não há buraco nem sobreposição por construção.
- **Sinônimos** (usados na 7B): lista de grupos; cada grupo tem 2 ou mais termos. Regras ao salvar: termo não vazio, sem repetir dentro do grupo nem em outro grupo, comparando sem acento e sem maiúsculas ("Iemanjá" = "iemanja").
- Seed: as faixas do protótipo (50, 100, 200) e a lista inicial de sinônimos que o builder propõe a partir das coleções do seed; **o dono revisa a lista antes do merge**.
- Salvar revalida o cache (tag própria) do catálogo e da busca: a loja muda em segundos.
- Global vazio ou ilegível: a loja usa as faixas padrão do protótipo e nenhum sinônimo, sem quebrar.
- `orixas`, `purposes` e `materials` ganham `slug` (`slugPt`, igual às categorias). Linhas que já existem no banco de dev recebem o slug (o builder decide como: script ou hook no seed).

### Filtros

- Grupos: **Linha**, **Finalidade**, **Material**, **Preço**, **Disponibilidade** (em `/shop`, também **Categoria**, na ordem do cadastro, por `getCategories` — item do roadmap).
- Um grupo só aparece se, na categoria (sem filtros), algum produto tiver opção nele. Dentro do grupo, só opções com pelo menos 1 produto na categoria.
- Controles: cada grupo é um `fieldset` com `legend` (como o protótipo). Linha, Finalidade, Material, Categoria e Disponibilidade = caixas de seleção (múltipla escolha); Preço = rádio (escolha única); "Ordenar por" = `select` nativo com rótulo visível (como o protótipo).
- Contagem ao lado de cada opção, calculada com os **outros** grupos aplicados (padrão de facetas, igual ao `matches(p, skip)` do protótipo). Produto com várias variações conta 1 vez. O leitor de tela ouve "Ogum, 8 produtos", não "Ogum parêntese 8".
- Opção que daria zero fica desabilitada, exceto se já estiver marcada, com o estilo de indisponível do `docs/design.md` (Componentes 5: borda tracejada, `texto-desabilitado`, nunca opacidade — o `.zero` do protótipo usa opacidade, vale a regra do design).
- Contagem de resultados no singular e no plural ("1 produto", "8 produtos").
- Chips dos filtros ativos acima da grade, cada um removível ("Remover filtro Ogum"), e "Limpar tudo".
- Computador (a partir de `lg`): coluna lateral; marcar aplica na hora.
- Celular (abaixo de `lg`): botão "Filtrar" (com o número de filtros ativos) abre a gaveta; mudanças aplicam ao tocar "Ver N produtos" (N já atualizado); "Limpar filtros" dentro da gaveta; Esc e "Fechar filtros" fecham sem aplicar.
- Controles da stack: caixas `ui/checkbox` e lista `ui/select` (shadcn/Radix, já com toque de 48 px e estilo de desabilitado do design system); preço com rádio nativo (como as abas da vitrine da home). Os filtros atualizam o endereço sem recarregar a página; chips, "Limpar tudo" e paginação são links e funcionam até sem JavaScript.
- Ao aplicar, o leitor de tela anuncia "N produtos" (região `aria-live`). No computador, o foco fica no controle que mudou; no celular, depois de "Ver N produtos", vai para o título dos resultados.

### Ordenação

- Rótulo "Ordenar por", opções em português (sai o `src/lib/constants.ts` em inglês).
- **Relevância** sem busca (minha escolha, ver "Escolhas minhas"): os mais novos primeiro (`createdAt` decrescente). Com busca (7B): o mais parecido com o que foi digitado.
- Em toda ordenação: esgotados depois dos disponíveis; desempate final por `id`, para a paginação ser estável.

### Grade e card

- `ProductCard` da loja, 12 por página (`PAGE_SIZE` do protótipo), 2 colunas no celular, 3–4 a partir de `md`/`lg` (`docs/design.md`, Layout 3).
- Nome inteiro: reserva a altura de 2 linhas, mas pode crescer (sai o `line-clamp-2` que corta com espaçamento ampliado — WCAG 1.4.12). Vale também para a vitrine da home, que usa o mesmo `ProductCard`; o `docs/design.md` (Componentes 10, "nome em até 2 linhas") é atualizado junto.
- Foto: `StoreImage` uso `productCard`; só a primeira linha da grade carrega com prioridade (LCP), o resto sob demanda.
- Produto com variação: preço "a partir de" o menor preço vendável entre as variações publicadas (sem variação com preço, o preço base), com o texto "a partir de" antes do preço no card; disponível se alguma variação tiver estoque > 0; ação "Ver opções" (já existe no `ProductCard`). Uma regra só para a loja inteira: muda `fromPriceCents` (`src/lib/productPrice.ts`, hoje o preço base) e a home passa a usar o mesmo valor, para o mesmo produto nunca mostrar dois preços. Filtro de preço, ordenação por preço e preço no Pix/parcelas usam esse valor.
- "Adicionar ao carrinho" no card é **real**, como na vitrine da home (`useCart().addItem`, mesmo `RealCard` de `ProductShowcase/Tabs.client.tsx`).
- Esgotado: selo "Esgotado" (já existe).
- Carregando: sem `loading.tsx` nas rotas do catálogo (um Suspense devolveria 200 antes do `notFound()`/`permanentRedirect()`: 404 e 308 virariam "soft"); entre filtros a tela antiga fica na transição (`docs/design.md`, Layout 3).
- Estado vazio (filtros sem resultado): `EmptyState` "Nenhum produto com esses filtros" + "Limpar todos os filtros" (texto do protótipo). Categoria sem nenhum produto publicado: `EmptyState` com link para `/shop`.
- Paginação: links de verdade (`<a>` com `aria-current="page"`), "Página anterior"/"Próxima página" com nome acessível; o protótipo usa botões.

### Topo da página

- Caminho: `nav` "Você está aqui" (Início › Velas), igual ao protótipo.
- `h1` com o nome da categoria e, embaixo, a frase da categoria.
- `categories` ganha o campo **Descrição** (texto curto, opcional, até 160 caracteres para servir também de descrição no Google; sem ele, a frase não aparece). O seed preenche só Guias, com a frase do protótipo; as outras ficam vazias para o dono escrever (nada de texto inventado).
- `/shop`: `h1` "Todos os produtos"; com busca, "N resultados para 'vela ogun'" e o termo também aparece preenchido ao abrir a busca de novo.
- No menu de categorias do cabeçalho, a categoria aberta fica marcada (`aria-current="page"` + visual de ativo).

### Links que mudam

- `getCategories` passa a dar `href: /categoria/<slug>` (menu, gaveta, fileira da home e rodapé).
- O seed dos submenus do cabeçalho passa a levar ao filtro certo: coluna "Por Orixá"/"Por linha" → `?linha=<slug>`, "Por material" → `?material=<slug>`, "Por finalidade"/"Proteção" → `?finalidade=<slug>`, quando o rótulo for um item cadastrado; senão, para a categoria sem filtro.
- Os links fixos do código para `/shop` (home, mini-carrinho, checkout, 404…) continuam válidos.

### SEO

- Título "Velas | Loja 7 Toco"; descrição = Descrição da categoria (ou uma frase padrão).
- `canonical`: a categoria sem filtros nem ordem; página 2+ aponta para si mesma (`?pagina=2`).
- Com filtro, ordem não padrão ou busca: `noindex, follow`.
- Dados estruturados do caminho (`BreadcrumbList`, JSON-LD).
- Fora desta etapa, anotado na etapa 18 do roadmap: `sitemap.xml` com as categorias (hoje o `robots.ts` aponta para um sitemap que ainda não existe).

### Dados e velocidade

- Rascunho nunca aparece (`_status: published`, `draft: false`, `overrideAccess: false`).
- Contagens e lista calculadas no servidor. O catálogo é pequeno (dezenas a poucas centenas de produtos); o builder escolhe entre Local API e SQL direto, desde que a página caiba nas metas.
- Cache por tags (`categories` já existe; produtos ganham a sua), revalidado quando um produto, variação, categoria ou lista (Orixá, finalidade, material) é salva ou apagada no painel.
- `test:perf`: a página `/categoria/<slug>` com as mesmas metas da home (LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms no celular lento), incluindo um clique de filtro para o INP.

### Erros

- Falha ao montar a contagem de um grupo: o grupo some e a grade continua (mesmo espírito do `safely`/`BlockBoundary` da home).
- Falha ao buscar os produtos: `EmptyState` de erro com "Tentar de novo", cabeçalho e rodapé de pé.

### Do roadmap (etapa 7)

- Saem `ProductGridItem`, `Grid/tile`, `Grid/Label`, `shop/loading.tsx` e `LoadingSpinner` do exemplo, e também `components/layout/search/*` (`Categories`, `filter`) e o `Search` da `shop/layout.tsx` (a busca é a paleta do cabeçalho).
- Filtro de categorias por `getCategories`: todas (sem o limite de 10) e na ordem do cadastro, provado por teste com 11+ categorias.

## Rodada 7B — busca

- `@payloadcms/plugin-search` mantém, para cada produto publicado, um texto de busca com: nome, SKU, categorias, Orixás, finalidades e materiais (nomes, não ids). Atualiza quando o produto ou uma dessas listas muda; rascunho e apagado saem do índice.
- O texto e a consulta passam por `unaccent` e minúsculas. Palavras vazias do português (de, da, do, das, dos, para, pra, com, e, o, a, os, as, em, no, na) e letras soltas são ignoradas; números ficam e precisam aparecer como estão ("7" em "vela de 7 dias para Ogum"). Cada palavra restante precisa achar algo no texto (E), aceitando erro de digitação pelo `pg_trgm` (similaridade por palavra) ou pedaço da palavra ("vel" acha "vela"). Índice GIN de trigramas na coluna normalizada.
- **Sinônimos:** do global Catálogo (cada grupo é intercambiável: Iemanjá/Yemanjá/Janaína; Oxóssi/Odé; Ogum/Ogun; guia/fio de contas/colar…). Mudar um grupo no painel vale na próxima busca, sem reindexar os produtos (a expansão é feita na consulta).
- Relevância com busca: mais parecido primeiro; depois disponíveis antes de esgotados; desempate por `id`.
- A página de resultados é a `/shop?q=…` da rodada 7A, com os mesmos filtros, chips e ordenação.
- Sem resultado: `EmptyState` "Nada encontrado para 'xyz'" + links para as categorias (na ordem do cadastro) e, se houver, o termo mais parecido ("Você quis dizer 'vela'?").
- Paleta do cabeçalho (`Header/SearchPalette.tsx`): enquanto digita (a partir de 2 letras, com espera curta entre teclas), mostra até 5 produtos (foto, nome, preço) como opções navegáveis por seta (como o `.result role="option"` do protótipo) e "Ver todos os N resultados" → `/shop?q=…`. As sugestões do painel continuam.
- Extensões: criadas de forma idempotente no banco de dev e no de teste (o builder verifica na doc do `@payloadcms/db-postgres`, que tem a opção `extensions`); anotar na etapa 16 (migrações) que a produção precisa delas.
- Endpoint de sugestões da paleta: só leitura, só produtos publicados, consulta de até 64 caracteres e 6 palavras (o resto é cortado), no máximo 5 resultados, resposta com cache curto. Limite de pedidos por IP fica para a etapa 17 (segurança), anotado no roadmap.
- SQL próprio (trigramas, `unaccent`) sempre com parâmetros, nunca texto do cliente colado na consulta. A coleção de índice do plugin de busca não é editável nem legível pelo público além do que a loja mostra.
- Busca e endpoint novo contam como segurança: `/code-review` obrigatório (regra 8 do "Pronto"), já previsto no fim da 7B.

## Provas (as duas rodadas)

- Teste para cada regra acima: filtros (E/OU, contagem por faceta, opção zero, valor desconhecido), faixas de preço nos limites, regras do global Catálogo (limite fora de ordem, repetido, zero, demais; sinônimo repetido com e sem acento; global vazio usa o padrão), variação ("a partir de", disponível), ordenação estável entre páginas, esgotado no fim, 404 de página e de categoria, redirecionamento do link antigo, rascunho nunca aparece, 11+ categorias no filtro, exemplos nunca em produção, busca (acento, erro de digitação, sinônimo, termo que só está no Orixá, várias palavras).
- e2e: filtrar, ordenar e paginar pelo teclado; gaveta no celular; "voltar" do navegador; axe sem violações em 1440 e 320 px; toque ≥ 44 px; sem rolagem lateral em 320 px; leitor de tela anuncia a contagem.
- Screenshots em 1440 e 320 px em `~/Downloads` (regra 9 do "Pronto").
- `pnpm check:launch` não pode ganhar sobra nova; o número de textos em inglês cai (sai a `/shop` do exemplo) e o novo número é anotado no roadmap.

## Documentos que mudam junto (regra 6 do "Pronto")

- `docs/roadmap.md`: etapa 7 com ✅ e o resumo; etapa 16 com o que entra nas migrações (slug de `orixas`/`purposes`/`materials`, `categories.description`, global Catálogo, coleção do plugin de busca, índice de trigramas, extensões `unaccent` e `pg_trgm`); etapa 17 com o limite de pedidos da busca; etapa 18 com o sitemap.
- `docs/stack.md`: plugin de busca "instalado", extensões do Postgres, pacotes novos na tabela.
- `docs/design.md`: nome do card que cresce (Componentes 10), regras dos filtros (controles, opção indisponível, gaveta), endereços da loja.
- `docs/claude-tools.md`: sem mudança (nenhuma ferramenta do Claude Code nova).

## Deixado para o builder

- Componentização, nomes de arquivos, Local API ou SQL, como o cliente atualiza o endereço (ex.: `router.replace`/`push` com transição), espera da digitação na paleta, limiar de similaridade do `pg_trgm`.
- Como dar slug às linhas já existentes de `orixas`/`purposes`/`materials` no banco de dev.
- Divisão em tarefas e ordem dentro de cada rodada.

## Escolhas minhas (o dono pode mudar)

1. Endereço `/categoria/<slug>`; busca continua em `/shop?q=`.
2. Relevância sem busca = mais novos primeiro; esgotados sempre no fim, em toda ordenação.
3. Finalidade e Material como grupos extras (o protótipo só tem Linha), só onde houver produto com eles.
4. "Últimas unidades" e "Sob encomenda" ficam como exemplo (só dev), como "restam 3".
5. "Adicionar ao carrinho" no card é real (já funciona na vitrine da home), não exemplo.
6. Filtros com os controles da stack (`ui/checkbox`, `ui/select`), sem recarregar a página; chips e paginação funcionam até sem JavaScript. Entrada de fora validada com Zod. (Antes era "filtros funcionam sem JavaScript"; trocado em 09/11/2026 para usar os componentes da stack, a pedido do dono.)
7. Campo novo **Descrição** na categoria (até 160 caracteres); o seed preenche só Guias, as outras ficam vazias.
8. "A partir de" = menor preço vendável entre as variações, na loja inteira (muda a home também).
9. Seed com produtos provisórios suficientes para filtros e paginação; itens de exemplo inertes; estrelas, "de/por" e "restam 3" fora dos cards reais.
10. Busca ignora palavras vazias e letras soltas; números contam.
11. Faixas de preço no painel guardadas como limites (não faixas soltas), para não haver buraco nem sobreposição; de 2 a 6 faixas.
12. Filtro com vários valores = parâmetro repetido no endereço (`?linha=ogum&linha=oxum`).
13. Opção de filtro com zero produtos segue o estilo de indisponível do `docs/design.md`, não a opacidade do protótipo.
14. Busca: até 64 caracteres e 6 palavras; limite de pedidos por IP fica para a etapa 17.
