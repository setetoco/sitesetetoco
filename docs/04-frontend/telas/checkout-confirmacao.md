# Tela: Confirmação do checkout

> Objetivo: regras da Confirmação (`/checkout/confirmacao/<referência>`): os estados, a espera e a limpeza do carrinho pago. · Ler antes de: mexer na Confirmação, na espera pelo pagamento ou no que tira o carrinho pago do navegador. · Fonte de verdade de: a tela de Confirmação (Checkout 11 a 13).
> Conferido contra o código em: 2027-01-02, commit 75e893d.

O que vale em todas as telas (moldura, foco): [checkout](checkout.md). Código: `ConfirmationView` em `src/components/Checkout/` e `src/components/Checkout/forgetPurchasedCart.ts`.

## Confirmação

**Só para a dona da compra** (D-0093). O endereço sozinho não mostra nada:

- Sem login, vai a "Entrar", que volta a esta mesma compra (`signedInOrLogin`, como Meus pedidos). Quem segue logada nunca passa por ali, nem ao chegar do banco ou do aplicativo.
- Outra conta: "Pedido não encontrado", igual ao da compra que não existe.
- A conta saiu com a tela esperando (o estado responde 401): os dados saem na hora, e a página abre de novo e pede o login (`reopenConfirmation`); se a página nova não vem em 30 s, a tela mostra "Não foi possível consultar o pedido agora.". Na espera do Pix no Pagamento, a tela também abre a Confirmação; o código fica até a página trocar. Falha do banco ou da rede não é falta de login (`signedInUser`): a tela segue conferindo, e a página que abre nessa hora mostra a tela de erro. Na confirmação do cartão no banco, a página do banco fica até o fim.

### Checkout 11: estados

`ConfirmationView`: o estado vem da `GET /checkout/estado` (a tela nunca confirma um pagamento). Esqueleto até o 1º estado; depois, um `h1` por estado, com o ícone num quadro redondo. O leitor de tela ouve o título e o texto abaixo dele: no 1º estado, pela região viva; a cada mudança, o foco vai ao título e a região viva diz o texto. O código Pix que chega na mesma tela também é anunciado ("Aguardando o pagamento do Pix").

A compra deste carrinho já paga por outro caminho (o servidor manda a `compra` junto do `cancelado` ou do `expirado`: outra tentativa virou pedido): a tela abre a Confirmação dela numa carga nova, e nunca o "pague de novo". Se a página nova não vem em 30 s, "Não foi possível consultar o pedido agora.".

- **"Confirmando seu pagamento…"**.
- **"Aguardando o pagamento do Pix"** (texto do dono, 17/12/2026): com um Pix pendente (o servidor traz o `pix` no `aguardando`, sempre com o valor; sem valor gravado, nenhum QR). É para quem abriu a Confirmação no celular ou de novo, depois de fechar a página (D-0069).
  - Traz o código para pagar dali: "Pix de R$ X" e "Entrega para <primeiro nome> — <cidade>/<UF>" (o de quem recebe; sem ele, o de quem comprou; decisão do dono: nada mais da cliente) e o mesmo bloco do Pagamento (`PixResult`: copia e cola, "Copiar código", o QR "QR Code do Pix de R$ X" e só o "Vale até HH:MM (horário de Brasília)": a duração cheia enganaria numa página aberta depois), sem mexer no foco.
  - Só antes da validade, pelo relógio do aparelho. Na validade, o QR sai com "Este código Pix venceu." anunciado (o foco que estava nele vai ao título), e o título volta a "Confirmando seu pagamento…".
  - Vencido, cancelado (um Pix novo do mesmo carrinho cancela este), recusado ou pago, o estado muda e o QR sai. Uma resposta sem o `pix` (o Mercado Pago ainda não lido) não tira o QR válido. A leitura que falha ou ainda está no ar é "sem resposta" (503, P-2487): o QR fica, e a espera segue; sem resposta até o fim dela, "Esta página parou de se atualizar sozinha." (com nada mostrado antes, "Não foi possível consultar o pedido agora.").
- **"Pedido N confirmado"**, com "Anote o número do pedido para falar com a loja.". N é o código do pedido, como "7K4-P2Q9", nunca o número do banco; só um pedido anterior ao código, nos bancos de dev, mostra o número.
  - O "Resumo do pedido" pago: itens, com a miniatura (`OrderThumb`, a da tela do pedido: decorativa; sem foto, o desenho da categoria) e a variação gravada na compra abaixo do nome, Subtotal (pronto do servidor), Entrega, "Desconto Pix" quando houve (no cartão, "Desconto"), "Juros do parcelamento" quando houve (o cartão parcelado com juros do Mercado Pago; o texto e a regra da tela do pedido, `paidTotalOf`), "Total pago" (o que a cliente pagou, com os juros), forma ("Pix", "Cartão de crédito", "Cartão de crédito em Nx"), "Entrega para <primeiro nome> — <cidade>/<UF>" (quem recebe; sem ele, quem comprou), o serviço ("Correios PAC", "Correios SEDEX"), "N a M dias úteis após a confirmação" e "chega até …". Juros, forma, prazo, "chega até" e desconto vêm de `ORDERS_COPY.detail`, os da tela do pedido. "Subtotal", "Entrega" e "Total pago" estão escritos no `ConfirmationView.tsx`, com o texto da tela do pedido. O título "Resumo do pedido" e a linha "Entrega para…" são só da Confirmação.
  - O pedido com problema mostra a situação real, como Meus pedidos (`situacao` no `pago`, lida por `orderSituation`), sem o "chega até":
    - sem estoque, pago em dobro ou com alerta de fraude não liberado ("Em análise pela loja"): "Recebemos seu pagamento", com "Estamos conferindo seu pedido e vamos falar com você.", cor de aviso (texto do dono, 31/12/2026);
    - parte devolvida ou contestado: "Pedido N confirmado", com a cor de aviso, e o "Ver meu pedido", onde está o contato da loja (com desistência pedida, a tela do pedido mostra a desistência recebida no lugar do contato);
    - desistência pedida: o mesmo, e o "Ver meu pedido" mostra a desistência recebida;
    - situação que a tela não conhece (o servidor mais novo que ela): como "em análise", nunca o pedido normal;
    - devolvido inteiro: "Pagamento devolvido" (abaixo);
    - cancelado: "Pagamento cancelado" (abaixo).
  - O resumo não aparece quando o pedido não traz entrega, frete ou contato, não tem itens ou tem item sem título ou preço gravado.
  - "Ver meu pedido" (secundário, link comum para `/orders/<código>`: a conta é da zona rígida da CSP; só no pago, no devolvido inteiro e no cancelado, com o número do pedido: o código, ou o número do banco no pedido anterior ao código; D-0056) e "Voltar à loja".
- **"Pagamento em análise"**, com "O Mercado Pago está analisando o pagamento. Quando ele responder, o resultado aparece nesta página.".
- **"Gerando seu código Pix…"**, com "Assim que ele ficar pronto, aparece aqui para você pagar." (`gerando`, o Pix criado sem código, P-1106; sem botão, a espera continua e o QR entra quando chega).
- **"Estamos conferindo seu pagamento"**, com "Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página." (`conferindo`: o carrinho já comprado por outra tentativa, o pagamento com problema, ou outra tentativa do carrinho com dinheiro recebido sem pedido; sem botão de pagar, a espera continua). No Pix e no desafio do Cartão, o `conferindo` leva à Confirmação, como o `pago`. Textos do dono (17/12/2026).
- **"Pagamento não aprovado"**: o motivo do cartão, só para a tentativa de cartão, que o servidor indica em `forma` (o cartão pausado pelo teto de recusas, `cartaoPausado`, leva a frase da pausa, como no [Pagamento](checkout-pagamento.md)); no Pix, sem motivo ou nos dois motivos cujo texto é do painel do Cartão (parcelas e pagamento duplicado), "Você pode tentar de novo com Pix ou com outro cartão.". Com "Voltar ao pagamento".
- **"Código Pix vencido"** ("Este código Pix venceu. Gere um novo para pagar.") e **"Pagamento cancelado"** ("Este pagamento foi cancelado. Escolha como pagar para tentar de novo."), com "Voltar ao pagamento". O pedido pago e depois cancelado (a situação "Cancelado" de Meus pedidos) vem com o código: o mesmo título, a frase da tela do pedido ("Este pedido foi cancelado. Se o valor ainda não voltou para você, fale com a gente."), "Ver meu pedido" e "Voltar à loja", e o carrinho comprado sai do navegador, como no devolvido abaixo.
- **"Pagamento devolvido"**: "O valor inteiro deste pagamento foi devolvido. No cartão, pode demorar para aparecer na fatura. Se ainda quiser comprar, escolha como pagar.", com "Voltar ao pagamento" (`devolvido`; texto do dono, 26/12/2026). O pedido pago e depois devolvido inteiro (a situação "Pagamento devolvido" de Meus pedidos, decisão do dono de 31/12/2026) vem com o código: o mesmo título, a frase da tela do pedido ("O valor inteiro foi devolvido. No cartão, pode demorar para aparecer na fatura."), "Ver meu pedido" e "Voltar à loja", e o carrinho comprado sai do navegador, como no `pago` (Checkout 13); nunca o convite a pagar de novo, porque o carrinho já foi comprado. No Pix e no desafio do Cartão, leva à Confirmação, como o `conferindo`.
- **"Pagamento não concluído"** (a tentativa fechada sem nada no Mercado Pago): "Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.", cor de aviso, a espera continua, com "Voltar ao pagamento".
- **"Pedido não encontrado"** (referência desconhecida ou de outra conta), com "Confira se o endereço desta página está completo." e "Voltar à loja".

### Checkout 12: espera pelo estado

`useStatusWatch`, no Pix, no desafio do cartão e na Confirmação: a cada 5 s com a aba à vista (escondida, para; ao voltar, confere na hora).

- A Confirmação para em estado final.
- Com um Pix pendente à vista, confere até 5 min depois da validade dele (o cliente paga no app do banco e a tela passa sozinha ao pedido).
- Sem ele, ~5 min sem mudança → "Esta página parou de se atualizar sozinha." com "Atualizar" (sem nenhuma resposta: "Não foi possível consultar o pedido agora.").
- Cada parada é anunciada (o "Atualizar" limpa o aviso da anterior), e a página parada volta a conferir sozinha quando a aba volta à vista (os ~5 min correm também com ela escondida; se vencem logo depois da volta, a espera recomeça em vez de parar; o foco que estava no "Atualizar" vai ao título).

### Checkout 13: a limpeza do carrinho pago

**Quando sai.** O carrinho comprado sai do navegador **só em `pago`** e no `devolvido` e no `cancelado` que trazem o código do pedido (`forgetPurchasedCart`, `isPurchased`), nunca em `em_analise` (a análise pode terminar em recusa, e o cliente volta ao Pagamento com o carrinho), e **só se o carrinho do navegador é o comprado** (`purchasedAt`, lido de novo ao ver o `pago`): o link da Confirmação aberto noutro aparelho, ou reaberto com um carrinho novo, não mexe no carrinho de lá. O que acontece com ele nas outras telas: [carrinho já comprado](carrinho.md#carrinho-já-comprado).

**O que acontece, em ordem:**

1. A tela lê o carrinho de novo. A leitura que falha é tentada mais 2 vezes, a cada 5 s; enquanto nenhuma responde, o "Voltar à loja" abre a loja numa carga nova, que lê o carrinho do servidor, para a loja não mostrar os itens já pagos.
2. Grava no `localStorage` uma marca curta da compra (das últimas 50; nunca a referência, que é a chave desta tela), antes da limpeza, para ela rodar uma vez por compra. Sem poder gravar a marca (`localStorage` bloqueado ou cheio), a página não recarrega: a Confirmação recarregada tiraria o carrinho de novo, sem fim.
3. Saem as chaves `cart` e `cart_secret` (só se ainda são as do carrinho comprado: com as de um carrinho novo, montado noutra aba, elas ficam, e a recarga mostra o carrinho atual) e o estado do checkout, sem gravar nada no servidor (o carrinho do banco fica, marcado como comprado).
4. A página recarrega, também com o carrinho da conta (P-1149): na carga nova o plugin abre o carrinho aberto mais novo da conta (o da sobra) ou nenhum, e o cabeçalho e o `/carrinho` não mostram mais o comprado. Se a cliente já saía por um link (a página nova ainda a caminho, na rede lenta), a carga nova é a da página que ela pediu, numa entrada nova do histórico (o "Voltar" traz a Confirmação), nunca a Confirmação de volta; a carga que ela parou, ou que não abriu página, não conta onde o navegador avisa (`navigateerror`, da Navigation API; sem ela, vale a página pedida). O 2º clique vence o 1º.

**O `pago` espera essa limpeza antes de entrar na tela** (decisão do dono: sem isso, a recarga engole o clique em "Ver meu pedido" e o pedido pisca): com o carrinho comprado no navegador, a página recarrega sem mostrar o pedido, e a carga nova o mostra. Na espera: o esqueleto, ou "Confirmando seu pagamento…" (a análise e o "não concluído" já não valem; o título novo leva o foco), sem o Pix já pago (o foco que estava nele vai ao título), sem botões e sem o "Atualizar".

O pedido entra:

- na hora, quando não há o que limpar: nenhum carrinho no navegador (nem a chave salva, conferida a cada 1 s, porque o plugin a apaga quando não consegue restaurar o carrinho), o carrinho lido não é o comprado, a leitura falhou ou a recarga não foi pedida (a compra já marcada, ou a marca não pôde ser gravada);
- em 10 s, se nada disso acontecer (também quando outra aba gravou a chave depois de esta abrir: o plugin só a lê ao montar);
- em até 30 s depois de pedida a recarga, se ela não sair (a página nova ainda a caminho, na rede lenta).

No `next dev`, "nenhum carrinho no navegador" vale também para a chave do 1º desenho, que o StrictMode apaga: lá, o carrinho salvo que não existe mais faz o pedido esperar os 10 s.

O comprado descoberto com o pedido já na tela (a leitura seguinte a uma falha, ou a que chega depois dos 10 s) sai sem recarga, que engoliria um clique: as chaves e o estado saem, a compra é marcada, e o "Voltar à loja" abre a loja numa carga nova.

**A compra é do carrinho inteiro**, como foi pago (D-0049): cada tentativa guarda a foto da compra (itens, variações e quantidades), e a liquidação, com a linha do carrinho travada, marca o carrinho todo como comprado (`purchasedAt`), uma vez.

- O que entrou depois da foto (ex.: item posto depois de gerar o Pix) vai para um carrinho novo da mesma conta, com o preço de agora; a conta abre sempre o carrinho aberto mais novo (o `cart` da conta só lista os não comprados).
- Convidado não paga: o servidor recusa o pagamento sem login (`login`, 401) ou com carrinho que não é da conta (`conta`, 403), D-0036; a entrada na conta dentro do checkout é o bloco da conta da Entrega (Checkout 7); o tratamento dessas recusas na tela, P-1151. Assim a sobra tem conta para onde ir, salvo se a conta foi apagada com o Pix aberto: aí ela só vai ao log (P-2106).
- Carrinho comprado recusa toda mudança: "Este carrinho já foi comprado." (409, `lockCartEdits`), e a tentativa nova recebe a mesma recusa.
- Pagamento aprovado num carrinho já comprado é a cobrança dupla (`DOUBLE_PAYMENT`): não baixa estoque nem move sobra. Não há versão do carrinho nem marca à parte: a tentativa pendente é o "em andamento".
