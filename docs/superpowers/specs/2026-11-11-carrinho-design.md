# Etapa 9 — Carrinho: desenho

Data: 11/11/2026. Escopo 24 (carrinho). Protótipo: `docs/prototypes/carrinho.html`. Regras visuais e de texto: `docs/design.md`.

## Intenção

O cliente revê o que vai comprar, ajusta a quantidade, remove o que não quer e segue para o pagamento com o total certo, sem surpresa de estoque no fim. É a ponte entre a página de produto (etapa 8) e o checkout (etapa 11).

## Metas

1. Página `/carrinho` fiel ao `carrinho.html` (visual sempre do protótipo; WCAG vale mais que o protótipo).
2. Quantidade muda no carrinho e no mini-carrinho do cabeçalho.
3. O servidor recusa quantidade acima do estoque já no carrinho, não só no pagamento.
4. Toda falha ao mexer no carrinho aparece para o cliente (hoje o plugin esconde).
5. Uma regra numa função só: preço da linha, subtotal, estoque e "adicionar com aviso" valem igual na página de produto, no catálogo, no mini-carrinho e na página do carrinho.

## Fora (não construir)

- **Fora do escopo da 1ª venda** (`docs/escopo.md`): favoritos ("Mover para favoritos"), cupom ("Tem um cupom?" e a linha "Cupom"), sugestões "Complete o axé e ganhe o frete" (cross-sell), "Últimas N unidades" (escassez; `docs/design.md` veta).
- **Etapa 10 (frete):** barra de frete grátis, "Calcular entrega"/CEP, transportadoras.
- **Etapa 11 (checkout):** logos de Pix e bandeiras (Pix só com o arquivo oficial do BCB), o fluxo de pagamento, limpar o carrinho comprado do navegador.
- **Etapa 13 (conta):** juntar o carrinho de convidado ao da conta no login.
- **Boleto:** depois da 1ª venda (decisão do dono, etapa 5).

## Antimetas (falha mesmo funcionando)

- Carrinho piscando "vazio" antes de carregar, ou pulando de lugar (CLS).
- Aviso de sucesso quando o item não entrou.
- Cliente preso: linha acima do estoque que não deixa diminuir.
- Texto inventado (escassez, avaliação, prazo).

## Decisões do dono

1. **O carrinho exige JavaScript** (11/11/2026). O plugin guarda o carrinho de convidado no navegador (`localStorage` `cart` e `cart_secret`); fazer sem JS exigiria uma camada própria em volta do plugin. Registrar a exceção em `docs/design.md` (Formulários 7). Sem JS, a página de produto mostra, no lugar do botão de compra, "Ative o JavaScript para comprar." (a escolha da variação sem JS da etapa 8 continua).
2. Visual fiel ao protótipo; o que o protótipo tem e está fora (lista acima) sai sem perguntar.

## A página `/carrinho`

Endereço em pt-BR, como `/produto` e `/categoria`. Título da aba "Carrinho". `noindex` (página pessoal).

Ordem (de `carrinho.html`):

1. **Caminho:** "Início / Carrinho".
2. **Título:** h1 "Seu carrinho" + contagem ao lado: soma das quantidades, "1 item" / "N itens"; nada com o carrinho vazio. A contagem é anunciada (`aria-live`) quando muda.
3. **Carrinho vazio:** "Seu carrinho está vazio", "Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas." e os links das categorias (as da coleção `categories`, como a fileira da home; não lista fixa).
4. **Linhas** (uma por produto + variação):
   - foto `cartThumb` (`StoreImage`), categoria, nome (link para `/produto/<slug>?variacao=…` da linha), linha da variação ("Cor: Branca · Tamanho: Grande");
   - preço da linha (`Price`) e, com quantidade > 1, "2 × R$ 24,90";
   - quantidade `− n +` (`QuantitySelector`, só os botões: o plugin só soma ou tira 1; sem digitar). O "+" trava no estoque com o motivo "Máximo disponível: N" (texto do `QuantitySelector`); o "−" em 1 não remove (remover é o botão próprio);
   - "Remover": tira a linha e mostra o toast "Item removido do carrinho." com "Desfazer" por 8 s; "Desfazer" devolve o item com a mesma quantidade (pode voltar no fim da lista: o plugin cria linha nova — escolha do construtor manter a posição se for simples);
   - linha que deixou de estar à venda (sem preço vendável pela regra `fromPriceCents`, ou sem estoque): mostra "Indisponível" (texto, nunca só cor), sem `− n +`, com "Remover"; não entra no subtotal;
   - linha cujo produto ou variação o navegador não consegue ler (despublicado ou na lixeira: o plugin devolve só o id, sem nome nem foto): linha genérica "Produto indisponível" com só "Remover" — nunca some calada (hoje o `toLine` do mini-carrinho a descarta);
   - linha acima do estoque atual (o estoque caiu depois de adicionar): mostra "Só N disponíveis. Diminua a quantidade." e o `−` funciona; o `+` fica travado.
5. **Resumo do pedido** (h2), coluna ao lado a partir de `lg`, embaixo no celular:
   - Subtotal; "Entrega: calculada na próxima etapa" (até a etapa 10); Total = subtotal; parcelas e Pix só pelo `Price` (`src/lib/payment.ts`, provisórios);
   - botão dourado "Finalizar compra" → `/checkout` (o único dourado da tela; o checkout de verdade é a etapa 11); "Continuar comprando" → `/shop`;
   - o pagamento recusa o carrinho inteiro se uma linha estiver indisponível ou acima do estoque (`cartCharge`). Então, com alguma linha assim, "Finalizar compra" fica `aria-disabled` (focável) e o resumo diz o motivo: "Remova os itens indisponíveis ou ajuste a quantidade para continuar." O Total nunca mostra um valor que o pagamento recusaria (*escolha do controlador*, como as grandes lojas: avisar na linha e travar o avanço, sem remover nada sozinho);
   - linha de confiança "Pagamento 100% seguro · Pix ou cartão", em texto, sem logos.
6. **Celular (abaixo de `lg`):** barra presa embaixo com "Total" e "Finalizar compra" (`docs/design.md` Layout 4–5: resumo sempre alcançável). Quando a barra existe, o botão dourado do resumo não é um segundo dourado visível ao mesmo tempo (o construtor resolve: esconder um, ou o da barra é o único dourado no celular).
7. **Cabeçalho nesta página:** o botão do carrinho tem `aria-current="page"` e o nome "Carrinho, você está nesta página"; não abre o mini-carrinho.

Carregando: o carrinho só existe no navegador, então a página nasce com um esqueleto do tamanho das linhas e do resumo (sem "carrinho vazio" e sem pulo de layout) até o plugin responder. O provider do plugin não diz "terminei de carregar" (sem carrinho salvo, `cart` fica `undefined` para sempre, igual a enquanto busca). Exceção única e escrita à regra de não ler o `localStorage` do plugin: uma função só (ex.: `hasSavedCart()`) olha se a chave `cart` existe — não existe → "vazio" na hora; existe → esqueleto até o `cart` chegar (com um limite de tempo, depois "vazio"). Um teste trava o nome da chave contra o código do plugin instalado (conferir ao atualizar o plugin) (*escolha do controlador*).

## Mini-carrinho do cabeçalho

`src/components/Cart/MiniCart.tsx`: ganha o `− n +` (mesmas regras das linhas), e "Ver carrinho completo" vira link real para `/carrinho` (sai o selo de exemplo). A barra de frete grátis de exemplo fica como está até a etapa 10.

## Estoque no servidor

O plugin não confere estoque ao adicionar ou mudar a quantidade (a validação dele só roda no pagamento, e o projeto a desliga: `src/plugins/index.ts`, `products.validation`). Novo gancho `beforeChange` na coleção `carts` (pelo `cartsCollectionOverride`, mantendo os ganchos do plugin):

- vale só para escrita do cliente pela API: `req.payloadAPI !== 'local'` (o seed e scripts usam a Local API: o seed tem carrinho com variação de estoque 0 e não pode quebrar), e não para admin (`checkRole(['admin'])`, edição no painel);
- não vale na junção de carrinhos do login (`/merge`, que já roda hoje pelo `onLogin` do provider): recusar a junção inteira deixaria os itens do convidado órfãos. O envoltório dos endpoints que já existe (`refuseMergeWithPayment`) marca `req.context` na junção e o gancho pula; o pagamento continua conferindo. Junção com estoque é etapa 13;
- confere só as linhas novas ou cuja quantidade **subiu** em relação ao `originalDoc` (diminuir ou remover sempre passa, mesmo se a linha estiver acima do estoque — o cliente nunca fica preso). Vale também no `create` (o 1º item de um carrinho novo vai pelo `POST /api/carts`, não pelo `add-item`);
- regra igual à do pagamento (`src/payments/mercadopago/amount.ts`, `cartCharge`): estoque da variação, senão do produto, somando linhas iguais; extrair a regra para uma função compartilhada em vez de copiar;
- recusa com erro 400 e a mensagem "Quantidade acima do estoque disponível.";
- passa `req` nas consultas (mesma transação); lê só `inventory`.

Com o erro, o plugin responde não-OK e o provider do plugin mantém o carrinho como estava (não zera). O pagamento continua conferindo de novo (rede de segurança).

## Avisos de falha (uma função só)

O provider do plugin engole todo erro (`addItem`, `incrementItem`, `decrementItem`, `removeItem` devolvem sem lançar). Um hook próprio da loja (ex.: `useCartActions`, em `src/components/Cart/`) envolve as ações e confere o resultado pelo próprio carrinho depois da ação (a linha entrou? a quantidade mudou? a linha saiu?). Se não mudou: toast de erro, sem toast de sucesso, e o estoque atual é buscado de novo para a linha mostrar o limite certo. O `refreshCart()` do plugin **não serve** para convidado (busca sem o segredo, recebe erro e lança). Em vez dele, uma rota própria só de leitura (ex.: `GET /carrinho/estoque?produtos=…&variacoes=…`) devolve o estoque dos ids pedidos, só de produto/variação publicados e fora da lixeira, sem nada além de id e estoque (a página de produto já mostra o estoque ao navegador); ids validados (número, quantidade máxima), cache curto. Textos:

- adicionar: sucesso "Item adicionado ao carrinho."; falha "Não foi possível adicionar ao carrinho. Tente de novo.";
- quantidade: falha "Não foi possível mudar a quantidade. O estoque pode ter mudado.";
- remover: falha "Não foi possível remover o item. Tente de novo.".

Usado pela página de produto (`AddToCart`), pelo cartão do catálogo (`CatalogCard`, hoje sempre mostra sucesso), pelo mini-carrinho e pela página do carrinho. Não ler `localStorage` do plugin nem chamar os endpoints dele por fora (acoplamento a detalhe interno).

## Regras que já existem e valem aqui

- Preço da linha: uma função em `src/lib/` usada pela página e pelo mini-carrinho, com a regra do pagamento (`fromPriceCents`/`priceOf`: preço ligado, publicado, fora da lixeira; variação, senão produto). O `toLine` atual do mini-carrinho lê o `priceInBRL` cru e não serve como está. O `populate` do carrinho em `src/providers/index.tsx` passa a pedir `priceInBRLEnabled`, `_status`, `deletedAt` e a 1ª categoria. O subtotal da tela vem dessa função (só linhas à venda), não do `cart.subtotal` do plugin (que soma tudo pelo preço cru).
- Estoque: `hasStock`/`isBuyable` (`src/lib/product/`), nunca `> 0` escrito à mão.
- Dinheiro só por `formatBRL`/`Price`; toque ≥ 44 px; 320 px sem rolagem lateral; axe sem violações em 1440 e 320; foco visível; textos em pt-BR.

## Provas

- Unidade/integração: gancho de estoque (subir acima recusa; diminuir acima passa; soma de linhas iguais; variação × produto; `create` com 1º item; mensagem pt-BR; Local API, admin e junção pulam; o seed continua passando), rota de estoque (só publicados, ids inválidos, nada além de id e estoque), `hasSavedCart` (nome da chave travado contra o plugin), "Finalizar compra" travado com linha indisponível/acima do estoque, linha "Produto indisponível", função de linha/subtotal, `useCartActions` (sucesso, falha silenciosa do plugin → toast de erro), contagem "1 item"/"N itens", carrinho vazio com categorias, linha indisponível fora do subtotal.
- e2e (`tests/e2e/cart.e2e.spec.ts`): adicionar na página de produto → `/carrinho` mostra a linha; `+` até o estoque trava com "Máximo disponível"; `−`; remover + "Desfazer"; vazio; mini-carrinho muda a quantidade; esqueleto sem "vazio" ao carregar; axe 1440/320, toque ≥ 44 px, sem rolagem lateral em 320 px; teclado.
- Sem JS: página de produto mostra "Ative o JavaScript para comprar.".
- `test:perf` não ganha a página do carrinho (não é página de entrada; decisão do construtor se houver motivo).

## Deixado para o construtor

- Nome e lugar exatos dos arquivos novos; se o `Desfazer` mantém a posição da linha.
- Como esconder o segundo dourado no celular.
- Ordem das tarefas no plano (pequenas, cada uma testada e com commit).
