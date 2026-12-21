# Tela: Meus pedidos e o pedido

> Objetivo: regras de Meus pedidos, do resumo na Minha conta e da tela do pedido, com a desistência. · Ler antes de: mexer em `/orders`, `/orders/<código>`, nos últimos pedidos da `/account` ou em `src/components/Orders/`. · Fonte de verdade de: as telas de pedido da cliente.
> Conferido contra o código em: 2026-12-15, commit cd431fe (parte 5 do checkout). Textos em `src/components/Orders/copy.ts`, aprovados no lote da parte 5 (D-0056).

Os pedidos são só da conta: sem convidado, sem link com chave (D-0036; P-1178). As telas leem pelo servidor, por `listMyOrders` e `getMyOrder` (`src/lib/order/read.ts`), sempre com o filtro pela conta e só o dado pronto; nunca as marcas internas, o CPF, o telefone nem o e-mail (o fluxo e o acesso: [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md) e [controle de acesso](../../03-arquitetura/controle-de-acesso.md)). Todas ficam fora do Google (`noindex`, no layout da conta) e na zona rígida da CSP (`src/lib/csp.ts`): quem chega de fora dela usa link comum (`<a>`), não o do roteador.

## Moldura da conta

1. Layout da conta (`src/app/(app)/(account)/layout.tsx`): o menu da conta (`AccountNav`: Minha conta, Meus pedidos, Sair; "Endereços" saiu em 21/12/2026, P-1321; textos aprovados na parte 3) ao lado do conteúdo a partir de `md`; no celular, numa fileira acima dele. Some na impressão.
2. Sem login, as telas levam a "Entrar" e voltam ao mesmo endereço (`signedInOrLogin`).

## Meus pedidos (`/orders`)

1. `h1` "Meus pedidos"; com mais de uma página, "Página N de M" ao lado.
2. Do mais novo para o mais antigo, 10 por página (`?pagina=2`); página torta ou que não existe dá 404.
3. Cada pedido é um cartão (`OrderCard`): "Pedido <código>" (`h2`), a data por extenso, a situação (`SituationBadge`, abaixo), "1 item" / "N itens", o total pago (com os juros do parcelamento, se houve: a regra da tela do pedido, `paidTotalOf`) e "Ver pedido" (secundário; o leitor de tela ouve também o código).
4. Sem pedidos: "Você ainda não fez nenhum pedido", "Quando você comprar, seus pedidos aparecem aqui." e "Ver produtos" (`/shop`).
5. Falha do banco: a tela de erro, nunca "sem pedidos" (P-1303).

## Últimos pedidos na Minha conta (`/account`)

Seção "Últimos pedidos" com os 3 mais novos (o mesmo cartão, com `h3`) e "Ver todos os pedidos" (`/orders`); sem pedidos, o mesmo vazio de Meus pedidos.

## Situação do pedido

Uma regra só, no servidor (`orderSituation`, `src/lib/order/situation.ts`), lida das marcas e do status, nunca só do status cru (o estorno e a contestação não mudam o status). O texto vai sempre junto da cor:

| Situação | Cor | Botão de desistir |
| --- | --- | --- |
| "Pagamento aprovado", "Concluído" | verde | sim |
| "Desistência recebida" | amarelo | não (a confirmação fica) |
| "Em análise pela loja" (pago sem estoque ou em dobro, decisão 6) | amarelo | não |
| "Parte do pagamento devolvida", "Pagamento contestado" | amarelo | não: o contato da loja |
| "Pagamento devolvido", "Cancelado" | neutro | não |

## Tela do pedido (`/orders/<código>`)

1. O endereço é o código do pedido (decisão 7; `parseOrderRef`); só o pedido anterior ao código, nos bancos de dev, abre pelo número. Endereço torto, pedido que não existe ou de outra conta: o mesmo 404. Falha do banco: a tela de erro (P-1315). Título da aba: "Pedido <código>" (endereço torto: "Meus pedidos").
2. Topo: "Meus pedidos" (voltar, 44 px), `h1` "Pedido <código>", "Feito em <data por extenso>" e a situação.
3. Só o que a compra gravou (o retrato), nunca o produto de agora:
   - "Itens": foto da loja (`cartThumb`; P-1309), o nome gravado (link para o produto com `?variacao`, P-1310, enquanto ele existir; apagado, só o nome; sem nome, "Item do pedido"), a variação gravada, "Quantidade: N" e o valor da linha;
   - "Resumo": Subtotal, Entrega, "Desconto Pix" (no cartão, "Desconto"), "Juros do parcelamento" quando a cliente pagou mais que o pedido (o cartão parcelado com juros do Mercado Pago), "Total pago" e "Forma de pagamento" ("Pix", "Cartão de crédito", "Cartão de crédito em Nx"), pela mesma regra do resumo da Confirmação (`orderAmountsOf` e, para os juros e o total pago, `paidTotalOf`, em `src/lib/order/amounts.ts`; P-1117);
   - "Entrega": "Para <nome>", o endereço, "CEP …", "Referência: …", o serviço e o prazo ("N a M dias úteis após a confirmação", "chega até …").
4. Impressão e PDF: a moldura da loja e o menu saem, os cartões perdem a borda, e o pedido fica limpo para a cliente guardar a compra (Decreto 7.962, art. 4º, IV; `data-imprimir-pedido`).

## Desistir da compra (P-1185)

Na coluna da direita, depois da Entrega (seção "Desistir da compra"). O fluxo no servidor: [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md), "Desistência da compra pela loja".

1. Com o botão (decisão 1): o texto do direito ("Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Devolvemos todo o valor pago, com o frete.") e "Desistir da compra" (secundário). Some na impressão.
2. O botão abre a pergunta no lugar (`WithdrawPanel`), com o foco nela: "Quer mesmo desistir deste pedido?", o que acontece (pedido inteiro, respondemos por e-mail, a devolução do valor dentro dos 7 dias), o motivo opcional (decisão 3: "Prefiro não dizer", o padrão, e a lista de `src/lib/order/withdrawalReasons.ts`; rádios com a linha de 44 px), "Confirmar desistência" e "Voltar" (o foco volta ao botão, nada é enviado).
3. Confirmar: um envio só (o botão fica ocupado). Deu certo: "Desistência recebida em <data> às <hora>." com a hora gravada pelo servidor (nunca a do aparelho) e "Vamos enviar a confirmação para o seu e-mail.", com o foco nela; a página é lida de novo e a situação muda. Recusa: a mensagem no formulário (409: a situação mudou, e a página é lida de novo; 429, 503, sem internet: as mensagens da conta).
4. Já pedida: só a confirmação, em qualquer situação, também depois de um estorno (é a prova da cliente), e ela fica na impressão.
5. Com estorno parcial ou contestação: o contato da loja no lugar do botão (`OrderContact`: o e-mail, link `mailto:` de 44 px, e o telefone da linha legal do rodapé, com a regra do exemplo; sem eles, aponta os contatos do fim da página).

## Caminhos até o pedido

- Rodapé da loja: a coluna "Sua conta" ([cabeçalho e rodapé](cabecalho-e-rodape.md)).
- Confirmação do checkout: "Ver meu pedido" ([checkout](checkout.md), 11).
- O e-mail da desistência leva o link do pedido.
