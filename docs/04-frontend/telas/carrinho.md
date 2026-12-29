# Tela: carrinho

> Objetivo: regras do carrinho e do mini-carrinho. · Ler antes de: mexer em `/carrinho`, linha, resumo ou cálculo de entrega. · Fonte de verdade de: as telas do carrinho e o que acontece com o carrinho já comprado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

Código: `src/app/(app)/carrinho/`, `src/components/Cart/`, `src/lib/cart/`. Desenho de partida (antigo): `docs/prototypes/carrinho.html`; em conflito vale este documento. "Carrinho N" é o título de mesmo número.

## Carrinho

### Carrinho 1: endereço

`/carrinho`, aba "Carrinho", `noindex` (página pessoal). O carrinho só existe no navegador (o do convidado no `localStorage` do plugin; o do cliente logado vem da conta): o servidor monta só o caminho e as categorias do vazio; o resto é o `CartPage`, no cliente.

### Carrinho 2: ordem da página

1. Caminho (`Breadcrumb`: Início / Carrinho).
2. `h1` "Seu carrinho" com a contagem ao lado ("1 item" / "N itens", "1.234 itens": `itemsLabel` de `src/lib/cart/lines.ts`, a mesma do carrinho do cabeçalho; a soma das quantidades de todas as linhas, indisponíveis inclusive; nada enquanto carrega nem com o carrinho vazio; `aria-live` educado).
3. O estado (Carrinho 3). Pronto: lista ("Itens do carrinho") × resumo do pedido (Layout 5).

### Carrinho 3: estados

`useCartState`.

#### Carregando

Esqueleto com as caixas reais (2 linhas e o resumo, na mesma grade: nada pula), "Carregando…" anunciado uma vez, **nunca "vazio"**.

- Espera enquanto a página não hidratou, o login responde, o cliente logado tem carrinho na conta ou há carrinho salvo no navegador.
- Para saber o estado do carrinho, a loja não lê o `localStorage` do plugin: `hasSavedCart()` (`useCartState.ts`) olha só se a chave `cart` existe; o vigia do comprado e a junção do login também leem as chaves do plugin (`tests/int/cart-state.int.spec.tsx` trava o nome contra o plugin instalado). Não logado e sem a chave: "vazio" na hora; chave que o plugin descarta no meio da espera (conferida a cada 250 ms): "vazio".
- No dev, o StrictMode do React (`reactStrictMode`, `next.config.ts`) roda de novo os efeitos do provider do plugin ao montar e apaga a chave `cart` (ela volta com o id do carrinho): só fora de produção, a chave vista no 1º desenho segue valendo até a chave ou o carrinho aparecerem (`awaitingMountKey`); sem isso, um F5 na Entrega do checkout voltava ao `/carrinho`. Na produção a espera não existe e nada muda.

#### Erro

10 s esperando (cada espera tem o próprio prazo: o carrinho que o plugin zera ou o login que junta os carrinhos depois volta a "Carregando") → `CartLoadError`, "Não foi possível carregar o seu carrinho." + "Tentar de novo" (marrom; recarrega a página, o único jeito de buscar de novo o carrinho do convidado). Nunca "vazio" (seria aviso falso).

Dito uma vez ao leitor de tela (entra no lugar do esqueleto sem ação do cliente; vale na página, no mini-carrinho e nas telas do checkout; no mini-carrinho só com o painel aberto, a cada abertura: a região viva que aparece já com o texto não é anunciada).

#### Vazio

`EmptyState` "Seu carrinho está vazio", "Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas." e as categorias da coleção `categories` em chips (links), na ordem do cadastro.

#### Pronto

As linhas e o resumo. Sem JavaScript: Formulários 7.

#### Carrinho já comprado

De convidado ou da conta (`purchasedAt`; a Confirmação não chegou a ver o `pago`, ou outra aba pagou). Ele nunca aparece, em nenhuma página da loja, salvo nas páginas com formulário, até a página seguinte. Um vigia único (`PurchasedCartWatch`, em `src/components/Cart/`, montado uma vez com o provider do plugin em `src/providers`) o tira do navegador (as chaves `cart` e `cart_secret`; o do banco fica) e abre uma carga nova:

| Onde a cliente está | O que acontece |
| --- | --- |
| Fora do checkout (home, busca, produto, `/carrinho`) | A mesma página recarrega: ela fica onde está |
| Entrega e Pagamento | Abre o `/carrinho` (Checkout 4) |
| Pagamento acompanhando um pagamento: o código Pix à vista, uma tentativa sendo conferida ou o "Pagar" do cartão em envio | A tela segura a saída (`usePurchasedCartExit`): o carrinho fica, e a espera leva à Confirmação (Checkout 13) |
| Confirmação | O vigia não age: quem tira o carrinho é ela ([Checkout 13](checkout-confirmacao.md#checkout-13-a-limpeza-do-carrinho-pago)). Se ela não chegou a ver o `pago`, o vigia o tira na página seguinte que o ler comprado |
| Páginas com formulário: login, criar conta, esqueci a senha, nova senha, minha conta e tudo abaixo dela (`FORM_PAGES`) | O vigia não age, porque a recarga apagaria o que a cliente digitou: ele sai na próxima página (D-0070). Nelas, o mini-carrinho mostra o carrinho comprado com o "Finalizar compra" travado |

- **Enquanto a página sai**, o carrinho fica "carregando" em toda tela (`useCartState`): o esqueleto aqui e no mini-carrinho, o botão do carrinho sem a contagem dele, e o "Adicionar ao carrinho" espera (nada entra no carrinho que já virou pedido).
- **Na carga nova**, o carrinho vazio e o toast de erro "Este carrinho já foi comprado." (o texto do servidor), uma vez, em qualquer página.
- **As chaves só saem se ainda são as do carrinho comprado** (as abas dividem o `localStorage`): com as de um carrinho novo, montado noutra aba, nada sai e nada é avisado; a página só recarrega no lugar e mostra o carrinho atual (a chave é conferida de novo depois de o plugin gravar a do carrinho que chegou: a chave antiga de um carrinho de convidado de antes do login não conta como "outro carrinho").
- **A saída é pedida uma vez só.** Se o cliente navega pela loja antes de a recarga acontecer, só o destino dela muda (a página nova, também uma com formulário, ou o `/carrinho` a partir do checkout; a troca só de variação, filtro ou busca na mesma página não muda o destino).
- **Se a recarga não vier em 30 s** (cancelada, ou o navegador não deixou apagar as chaves; nesse caso a página nem recarrega, para não recarregar sem fim), o carrinho mostra o erro, com "Tentar de novo", que recarrega a página, nunca o esqueleto para sempre.
- **O "Voltar ao carrinho"** que o Pagamento mostra quando o servidor recusa o carrinho abre o `/carrinho` numa carga nova (o carrinho é lido de novo, e o comprado sai com o aviso).
- **O comprado que ainda está na tela** (página com formulário, ou o navegador não deixou apagar as chaves) fica com o "Finalizar compra" travado e ligado a "Este carrinho já foi comprado." no mini-carrinho das páginas com formulário; no `/carrinho`, a página mostra o esqueleto e, em 30 s, o erro (Carrinho 10).
- **O carrinho da conta** (P-1149) sai do mesmo jeito. Na carga nova o plugin abre o carrinho aberto mais novo da conta (o da sobra, D-0049) ou nenhum: o carrinho da conta lista só os abertos, então o comprado não volta pelo login e a página não recarrega sem fim.

#### Entrou na conta com um carrinho de convidado

Os itens vão para o carrinho da conta (a regra: [carrinho](../../03-arquitetura/fluxos/carrinho.md), "Login com carrinho de convidado") e a página seguinte diz uma vez o que houve (`CartJoinWatch`, `JOIN_NOTICES`):

- "Os itens que você escolheu antes de entrar foram para o carrinho da sua conta.", com " Alguns ficaram com menos unidades ou de fora, por falta de estoque." quando for o caso;
- "Os itens que você escolheu antes de entrar não foram para o carrinho da sua conta, porque já há um pagamento registrado para eles.";
- na falha, "Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar. Vamos tentar de novo.", e a junção é tentada de novo: no checkout, antes de a 1ª etapa da carga abrir; no resto da loja, na próxima página que não tem formulário.

A página que recarrega entre o login e a junção não perde os itens: a loja aberta já com a conta retoma a junção, com os mesmos avisos (no checkout, antes de a etapa abrir: [Checkout 4 e 5](checkout.md)).

### Carrinho 4: linha

`CartLine`, a mesma do mini-carrinho (`.cart-item`):

- foto `cartThumb` (68 px; 84 a partir de `md`; `aria-hidden`, o nome está ao lado), 1ª categoria, nome (link pelo `productHref`, com o `?variacao=` da linha quando a variação está completa), linha da variação ("Cor: Branca · Tamanho: Grande", na ordem dos tipos do produto) e "Remover" (ícone `trash`; nome "Remover {nome}");
- preço da linha (`Price`) e, com quantidade > 1, "2 × R$ 24,90";
- quantidade `− n +` (`QuantitySelector` `stepperOnly`, Formulários 1): o "+" trava no estoque ("Máximo disponível: N"), o "−" em 1 (remover é o botão próprio).

Preço, estoque e subtotal: `toCartLines`/`cartSummary` (`src/lib/cart/lines.ts`) pela regra do pagamento (`src/lib/cart/rules.ts`); linhas do mesmo item somam no estoque.

### Carrinho 5: estados da linha

`status`:

- **Acima do estoque** (o estoque caiu depois de adicionar): "Só N disponíveis. Diminua a quantidade para somar ao total." ("Só 1 disponível."; texto do dono, 07/12/2026; N = o estoque inteiro do item). O "−" funciona, 1 por vez; o "+" trava.
  - Sem lugar (o estoque todo em outra linha do mesmo item, com qualquer quantidade, porque diminuir nunca a põe no total; decisão do dono, 07/12/2026): "Este item já está em outra linha do carrinho. Remova esta linha."
  - Fica fora do subtotal (como a "Indisponível" e como na cotação do frete, Carrinho 13) até a quantidade caber no estoque, e trava "Finalizar compra" (decisão do dono, 03/12/2026: o Subtotal e o Total somam só o que dá para comprar agora).
- **"Indisponível"** (sem preço vendável, sem estoque, quantidade inválida ou variação que perdeu a opção de um tipo do produto, apagada ou na lixeira do painel: `hasEveryOption`): selo em texto com borda tracejada (Componentes 5), sem preço e sem `− n +`, só "Remover"; fora do subtotal.
- **"Produto indisponível"** (o navegador não lê o produto ou a variação: despublicado, na lixeira ou apagado; o plugin devolve só o id): o nome é esse texto, sem link, com a foto substituta e só "Remover". Nunca some calada.

### Carrinho 6: ação em andamento

Uma ação por vez na página inteira (uma fila só, `useCartActions`). Enquanto houver ação (`pending`), `− n +`, "Remover" e "Finalizar compra" (o mesmo link, sem navegar; no resumo, na barra do celular e no mini-carrinho) ficam `aria-disabled` (o foco fica neles), com cursor de espera e sem o visual de indisponível (Componentes 4).

- **Anúncio do subtotal.** A nova quantidade é anunciada, e o novo subtotal também: "Subtotal: R$ 49,80" (`formatBRL`), numa região educada só para o leitor (`SubtotalAnnouncer`), uma por superfície (a página e o painel do mini-carrinho; o Total da barra do celular não é outra).
  - A região nasce vazia junto com o resumo (só com o carrinho pronto e com linhas) e só fala quando o subtotal muda: nada ao abrir, enquanto carrega ou com o mesmo valor de novo; com a última linha removida, quem fala é o carrinho vazio.
  - O subtotal que muda sem ação do cliente (o estoque caiu e uma linha saiu da soma) também é dito: aceito (decisão do dono, 05/12/2026).
  - A regra do anúncio é uma só para o Subtotal do carrinho e o Total do checkout (`ValueAnnouncer`, em `src/components/store/`).
- **Falha.** Toda falha aparece (o plugin engole os erros; o hook confere pelo carrinho de depois): toast de erro e o carrinho é lido de novo (o limite passa a ser o dele; se a leitura falhar, vale o estoque atual de `GET /carrinho/estoque`, pedido sempre ao servidor, sem o cache do navegador); o carrinho também é lido de novo quando a aba volta à vista, uma vez por volta.
- **Item adicionado** (card ou página do produto): o mini-carrinho do cabeçalho abre perto do carrinho, sem tirar o foco do botão que adicionou, e fecha sozinho em 5 s (`ADDED_CLOSE_MS`; com o mouse ou o foco nele, fica; o clique no botão do carrinho o fixa; o foco indo a outro lugar o fecha na hora, para não cobrir o que vem; o clique em outro "Adicionar" e o que fecha na hora: Cabeçalho e rodapé 5). O leitor de tela ouve "Item adicionado ao carrinho." numa região que já existe (`data-slot="item-added"`), que se limpa em 5 s. Sem o mini-carrinho como botão (em `/carrinho` ele é link), vale o toast (`showItemAdded`, `src/components/Cart/itemAdded.ts`).
- **Textos**: "Item adicionado ao carrinho."; "Não foi possível adicionar ao carrinho. Tente de novo."; "Não foi possível mudar a quantidade. O estoque pode ter mudado."; "Não foi possível remover o item. Tente de novo.". Recusados antes de chamar o plugin (`useCartActions`): no card, o item com todo o estoque já no carrinho, "Todo o estoque já está no carrinho."; e o 51º produto diferente, "Seu carrinho já tem 50 produtos diferentes, o máximo permitido." (`MAX_STOCK_IDS`, `src/lib/cart/rules.ts`).

### Carrinho 7: remover e desfazer

- Toast "Item removido do carrinho." com "Desfazer" por 8 s (o tempo para com o mouse ou o foco no toast, `ui/sonner.tsx`).
- "Desfazer" devolve o item com a mesma quantidade (sem o toast de "adicionado"), **no mesmo lugar da lista**: o plugin cria a linha nova no fim, e a ordem da tela (`useCartRemoval`) guarda o lugar pelo item de estoque, só enquanto o "Desfazer" pode acontecer. Passados os 8 s (ou o toast arrastado para fora), recusado ou sem "Desfazer", o lugar sai, e o item adicionado de novo vai para o fim, como no plugin.
- Só a linha à venda tem "Desfazer" (decisão do dono): a "Indisponível", a acima do estoque e a "Produto indisponível" (também a do produto apagado de vez) saem com o toast "Item removido do carrinho." sem ação (devolvê-las traria de volta a trava do "Finalizar compra").

### Carrinho 8: foco

Anel `foco` em `focus:`; o nome sem link ganha `tabindex` só na hora (`focusCartLineName`).

- Depois de remover, se o foco se perdeu com a linha: o nome da próxima linha, senão da anterior, senão o `h1` (`tabIndex={-1}`). Quem já foi a outro controle fica onde está.
- Depois do "Desfazer", se o foco se perdeu ou estava no toast, o nome do item devolvido. "Desfazer" recusado pelo servidor (o toast de erro avisa) com o foco perdido: o `undoFocusFallback` de `useCartRemoval` (no mini-carrinho, o botão do carrinho); na página, o `h1` "Seu carrinho" (o mesmo de quando a última linha sai), nunca o `body`.
- No `− n +`, só depois da ação do próprio cliente: se a nova quantidade travou o botão em foco, o foco vai para o par. Estoque que muda por baixo não move o foco (WCAG 3.2).
- Linha que sai de venda com o foco no `− n +` (ele some): o foco vai ao "Remover" dela, não ao `body`.

### Carrinho 9: resumo do pedido

`CartSummary`, `aside` com o `h2` "Resumo do pedido". De cima para baixo:

- o módulo "Calcular entrega" (Carrinho 13);
- Subtotal (só as linhas à venda que cabem no estoque, Carrinho 4) e a linha "Entrega";
- Total e Pix por `orderTotals` e parcelas sobre esse Total (Carrinho 13), pelo `Price` (Componentes 11, provisórios);
- "Finalizar compra" dourado com a seta (→ `/checkout/entrega`, link comum, numa carga nova, por causa da CSP rígida: D-0053);
- "Continuar comprando" (link discreto → `/shop`);
- "Pagamento seguro · Pix ou cartão" (ícone `shieldCheck`; sem o "100%" do protótipo, promessa absoluta: decisão do dono, em texto, sem logos).

Foco no CEP do "Calcular entrega":

- Apertar um botão ou link do resumo com o ponteiro não tira o foco do CEP (`keepFocusOnPress` no `aside`, a regra da Entrega: Checkout 7): o CEP é conferido ao sair do campo, e o erro que entra ou sai moveria "Finalizar compra" e "Continuar comprando" entre apertar e soltar, e o clique se perderia.
- O "Calcular" clicado com o foco fora do módulo (o "+" de uma linha) traz o foco ao CEP ao pedir, para a resposta levá-lo às opções ou ao campo (Carrinho 13).

### Carrinho 10: trava do "Finalizar compra"

- Com alguma linha acima do estoque, "Indisponível" ou "Produto indisponível" (`canCheckout`: só com linhas e todas à venda), o pagamento (`cartCharge`) recusaria o carrinho inteiro. Então o botão fica `aria-disabled` (focável) e ligado por `aria-describedby` ao motivo, logo acima dele: "Remova os itens indisponíveis ou ajuste a quantidade para continuar." Nada sai do carrinho sozinho. Livre, é o link. A mesma trava vale na barra do celular e no mini-carrinho.
- O carrinho já comprado (Carrinho 3) trava do mesmo jeito no mini-carrinho das páginas com formulário, com "Este carrinho já foi comprado." no lugar do motivo (vale mais que o das linhas: tirar itens não destrava); sem a trava, a Entrega devolvia o cliente ao `/carrinho` a cada clique, sem dizer por quê. No `/carrinho`, a página mostra o esqueleto e, em 30 s, o erro de carregar o carrinho; a trava do resumo e da barra do celular (`CartSummary` `purchased`) ficou só como reserva (P-1330).

### Carrinho 11: barra do celular

Abaixo de `lg`: barra presa embaixo (camada `fixo`) com "Total" e "Finalizar compra" dourado.

- O dourado do resumo some abaixo de `lg` e a barra some a partir dele: **um dourado à vista** (Componentes 2).
- A barra fica fora do `aside` (o leitor não ouve o resumo duas vezes), só existe com linhas (some com o carrinho vazio) e respeita a área segura da tela (`safe-area-inset-bottom`).
- Ela mede a própria altura em `--altura-barra-fixa` (`ui/fixedBar.ts`): o `tokens.css` soma esse espaço no fim do `body` e no `scroll-padding-bottom` (o fim da página e o foco nunca ficam atrás dela) e o toast sobe a mesma altura; sem barra, 0.
- Travado, tocar no botão rola a página até o motivo (sem animação com movimento reduzido); o foco fica no botão, e o leitor já ouve o motivo pelo `aria-describedby`.

### Carrinho 12: o cabeçalho nesta página

O carrinho fica link (sem painel), com `aria-current="page"` e o nome "Carrinho, N itens, você está nesta página" ("1 item"; vazio: "Carrinho, você está nesta página"): a contagem à vista entra no nome (WCAG 2.5.3).

### Carrinho 13: entrega

`ShippingCalculator` + `useShippingQuote`, o `.cep` de `carrinho.html`; as opções são a peça `ShippingOptions` e a cotação o `useShippingQuoteFor`, em `src/components/Shipping/`, que a Entrega do checkout reaproveita; só a casca do carrinho, `useShippingQuote`, guarda no aparelho.

O módulo "Calcular entrega" fica no resumo, entre o `h2` e o Subtotal, **só no `/carrinho`** (o mini-carrinho mostra só o subtotal). Cota em `POST /carrinho/frete` só as linhas à venda; sem nenhuma, "Calcular" fica `aria-disabled`, ligado ao motivo da trava (Carrinho 10), e a rota não é chamada. "Finalizar compra" não espera o frete.

#### Os estados do módulo

- **Digitar**: `BrField` do CEP (Formulários 8–9) com o rótulo "Calcular entrega" (ícone `mapPin`), placeholder "Seu CEP" e "Calcular" marrom (`primary`) na mesma linha. Vazio só é erro no "Calcular" ou Enter (Formulários 3). Durante a consulta, "Calcular" fica ocupado (`pending` do botão: "Enviando…", `aria-busy` e `aria-disabled`, ainda focável): outro clique não cancela nem repete a consulta; outro CEP digitado a cancela, e o botão volta a valer.
- **Calculando**: dois cartões falsos com as caixas do cartão de opção e a linha da dica (o resumo não pula quando a cotação chega), "Carregando…" uma vez (`LoadingAnnouncer`). Sem `aria-busy` no módulo: calaria a região viva, que mora dentro dele. Digitar no campo durante o cálculo o cancela: a resposta trocaria o campo pelas opções no meio da digitação. Numa recotação pelos itens, a resposta anterior fica na tela até a nova chegar.
- **CEP calculado**: no lugar do campo, com as mesmas caixas (nada pula), o rótulo "Entrega para" (`mapPin`) e uma caixa de 44 px com o CEP ("09010-000"), a cidade/UF embaixo (sem resposta do ViaCEP, só o CEP) e "Alterar" (nome "Alterar CEP"; volta ao campo com o CEP preenchido). Decisão do dono, no lugar da faixa única do protótipo.
- **Opções**: abaixo.
- **Erros**: abaixo.

#### Opções de entrega

`radiogroup` "Opções de entrega", **nenhuma marcada** ao chegar (Texto 6). O cartão é o rótulo de um rádio nativo escondido, com o nome completo ("Correios SEDEX, 2 a 3 dias úteis, R$ 9,94") e a descrição ("chega até …" e as etiquetas).

- No cartão: ícone (`truck` no PAC, `bolt` no SEDEX), transportadora e preço no topo, nome do serviço, "N a M dias úteis" ("3 dias úteis" quando o mínimo e o máximo batem; "1 dia útil") e "chega até qua., 18 de nov." (dia de São Paulo; a linha quebra se o texto crescer, WCAG 1.4.12, e só a data não quebra).
- Etiquetas "Econômico" (a mais barata) e "Mais rápido" (a mais rápida, no dourado) só com 2+ opções e sem empate.
- Escolhida: borda e anel dourados (`shadow-selecionado`, Tokens 12), ícone em dourado e o visto no canto.
- Dica abaixo das opções, só depois da cotação: "Prazo já inclui 1 dia útil para postarmos." ("N dias úteis": os dias para postar do global "Frete"; 0 → some). O prazo mostrado já soma esses dias; "chega até" = hoje + o prazo máximo em dias úteis, sem sábado, domingo, feriados nacionais (Carnaval incluso) e os de Santo André e de SP (`src/lib/shipping/deliveryDate.ts`).

#### Erros da entrega

Abaixo do campo, com ícone + texto.

- No campo (`aria-invalid`): "Informe o CEP." (vazio), "Informe um CEP válido (8 números)." e "CEP não encontrado. Confira os números." (erro da rota: é daquele CEP, então sair do campo não o apaga; some ao sair do campo com outro valor, ao calcular de novo ou quando a resposta seguinte não o traz, como a recotação pelos itens que volta com opções).
- Fora do campo, ligados a ele pelo `describedBy`: "Não foi possível calcular o frete agora. Tente de novo em instantes." (rota, rede ou resposta fora do contrato), "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo." (a rota respondeu 429, o limite por IP; `TOO_MANY_REQUESTS` de `src/lib/rateLimit/messages.ts`) e "Não entregamos neste CEP pelos Correios." (nenhuma opção).

#### Anúncios da entrega

- Região viva educada do módulo, desde o 1º render: "2 opções de entrega para Santo André/SP" ("1 opção…"; sem cidade, o CEP) ou o texto do erro.
- A troca do total fala noutra região do resumo (`ShippingTotalAnnouncer`): escolher ou trocar a opção → "Total: R$ 84,64"; a escolha que some numa recotação que ainda traz opções → "Escolha uma opção de entrega. Total: R$ …"; se não sobra opção (nenhuma ou erro), a linha "Entrega" volta a "Calcule pelo CEP" e o anúncio é só "Total: R$ …"; opções que chegam sem escolha não mudam o total (quem fala é o módulo).
- Na volta ao carrinho, a escolha guardada no aparelho chega marcada com a 1ª cotação e **não** é anunciada (não foi ação do cliente; `restoring` do `useShippingQuote`); o que mudar depois, sim.

#### Foco da entrega

- "Calcular" com opções → a 1ª opção (o foco não marca); "Calcular" com erro no campo (vazio, inválido ou recusado pela rota) → o campo. Só se o cliente ainda está no módulo: quem foi para outro controle enquanto calculava (o "+", "Finalizar compra") fica onde está.
- "Alterar" → o campo, com o CEP selecionado.
- Recotação que tira da tela o controle em foco → a 1ª opção, senão o campo (nunca o `body`). Recotação sozinha (o "+") nunca move o foco, nem para as opções nem para o campo com erro: o erro da rota entra no campo por `setError`, sem foco (WCAG 3.2).

#### O que fica no aparelho e quando recota

- `localStorage['frete']` guarda o CEP, o serviço e a conta de quem é o CEP, **nunca o preço**, e sai no "Sair" (leitura e escrita em `try/catch`; sem armazenamento, só não lembra). O preço mostrado é sempre o da última cotação do servidor.
- O CEP é da conta que o digitou (só um CEP novo troca a dona): enquanto não se sabe a conta, ele não aparece nem é cotado; outra conta que entra não o recebe, e ele sai do aparelho. O digitado sem conta passa à conta que entrar (`claimSavedShipping`).
- Na volta ao carrinho, recota com o CEP guardado; itens à venda mudaram → recota 400 ms depois da última mudança, cancelando a anterior.
- A recotação pelos itens espera enquanto o campo mostra outro CEP que não o da resposta na tela, sem "Calcular" (um erro ou "Não entregamos…" de um CEP, e ela já digitando outro): a que estava no ar cai, e nada do CEP antigo aparece no novo. "Calcular" cota como sempre; o CEP antigo de volta no campo cota com os itens de agora, se eles mudaram (`holdRequote` em `src/components/Shipping/useShippingQuoteFor.ts`).
- A rota recusa os itens (400 `itens`: um saiu de venda ou do estoque depois que a página leu o carrinho; P-1118): o carrinho e o estoque são lidos de novo (`reread` do `useCartActions`, na fila das ações, que ficam ocupadas enquanto ela roda; uma vez por CEP, tentativa e itens: outro CEP relê de novo; P-1189), sem mostrar o erro, e a cotação sai sozinha com as linhas de agora. Se nada mudou, "Não foi possível calcular o frete agora…", e "Calcular" (na Entrega, "Tentar de novo") relê outra vez. A tela também desiste sozinha da cotação em 15 s e da releitura em 10 s, que aí conta como falha (`QUOTE_TIMEOUT_MS` e `REREAD_TIMEOUT_MS` em `src/components/Shipping/useShippingQuoteFor.ts`). O mesmo vale para a Entrega do checkout (a releitura vem da guarda).
- Outro CEP não herda a escolha; o serviço que some na nova cotação deixa de ser a escolha.
- A forma de envio que ela envia na Entrega, com o mesmo CEP, passa a ser a guardada aqui: na volta ao carrinho, é a marcada ([Entrega](checkout-entrega.md), "Forma de envio").

#### Linha "Entrega", Total, Pix e parcelas

- Linha "Entrega" do resumo: "Calcule pelo CEP" (sem cotação, com erro ou sem entrega) → "Escolha uma opção" (opções, nenhuma escolhida) → "Correios SEDEX R$ 9,94" (a escolhida).
- Total e Pix por uma regra só, `orderTotals` (`src/lib/payment.ts`; a barra do celular mostra o mesmo Total): o frete só entra escolhido; o desconto do Pix vale **só nos produtos** (decisão do dono).
- Sem frete, "R$ X no Pix (5% de desconto)", e nenhuma linha do Pix com o subtotal em R$ 0,00 (só linhas fora do subtotal; decisão do dono, 07/12/2026); com frete, "R$ X no Pix (5% de desconto nos produtos)" (`Price` `pixTotal`, X = produtos com desconto + frete cheio).
- Parcelas por um caminho só: `installmentPlan` sobre o Total de `orderTotals` (`Price` `installments`; o pagamento usa a mesma função).
