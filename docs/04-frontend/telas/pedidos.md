# Telas da conta: entrar, Minha conta, Meus pedidos e o pedido

> Objetivo: regras das telas da conta: entrar, criar conta, senha, Minha conta, Meus pedidos e o pedido, com a desistência. · Ler antes de: mexer em `/login`, `/create-account`, `/forgot-password`, `/reset-password`, `/logout`, `/account`, `/orders`, `src/components/Account/` ou `src/components/Orders/`. · Fonte de verdade de: as telas da conta e de pedido da cliente.
> Conferido contra o código em: 2027-01-01, commit e36dae17.

Textos em `src/components/Orders/copy.ts` (D-0056) e, nas telas de entrar e da conta, no topo de cada formulário (D-0052).

Os pedidos são só da conta: sem convidado, sem link com chave (D-0036; P-1178). As telas leem pelo servidor, por `listMyOrders` e `getMyOrder` (`src/lib/order/read.ts`), sempre com o filtro pela conta e só o dado pronto; nunca as marcas internas, o CPF, o telefone nem o e-mail (o fluxo e o acesso: [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md) e [controle de acesso](../../03-arquitetura/controle-de-acesso.md)). Todas as telas da conta ficam fora do Google (`noindex`) e na zona rígida da CSP (`src/lib/csp.ts`): quem chega de fora dela usa link comum (`<a>`), não o do roteador.

## Moldura da conta

1. Layout da conta (`src/app/(app)/(account)/layout.tsx`): o menu da conta (`AccountNav`: Minha conta, Meus pedidos, Sair) ao lado do conteúdo a partir de `md`; no celular, numa fileira acima dele. Some na impressão.
2. No menu, só o item aberto fica sublinhado (e mais forte), não só pela cor. O leitor de tela ouve "página atual" em Minha conta e em Meus pedidos; na tela de um pedido, "Meus pedidos" é só "atual" (`aria-current="true"`), para a cliente não achar que está na lista.
3. Sem login, as telas levam a "Entrar" e voltam ao mesmo endereço (`signedInOrLogin`).
4. Nenhum aviso tirado do endereço da página: na conta, só a loja escreve avisos (P-1302).
5. Sem tela de carregando na rota (`loading.tsx`): ela começaria a resposta antes de a página saber se o pedido é da conta, e o 404 do pedido de outra conta viraria 200. O sinal fica no "Ver pedido" (`LinkPending`): o ícone, sempre no lugar e apagado (o botão não muda de tamanho), gira, e o leitor de tela ouve "Carregando…" até a página chegar, por um aviso fora do link (o nome dele não muda).

## Entrar, criar conta e senha

Código: `src/components/Account/`. Quem pode o quê, limites e prazos no servidor: [controle de acesso](../../03-arquitetura/controle-de-acesso.md). "Entrar", "Criar conta" e "Esqueci minha senha" são os mesmos formulários no bloco da conta da Entrega ([Entrega](checkout-entrega.md), Checkout 7).

1. As respostas são neutras: nenhuma tela diz se um e-mail tem conta. "Criar conta", "Reenviar código" e "Esqueci minha senha" pedem o anti-robô antes de enviar; o "Entrar", não ([Turnstile](../../06-integracoes/turnstile.md)).
2. Entrar (`/login`, `SignInForm`): uma recusa só para e-mail sem conta, senha errada e conta por confirmar (a resposta 401 do login; outra recusa sem frase da loja mostra o aviso geral de falha, nunca "e-mail ou senha incorretos"); abaixo, "Criou a conta e não confirmou o e-mail? Faça o cadastro de novo com o mesmo e-mail e enviaremos um novo código."
3. Criar conta (`/create-account`, `SignUpForm`): nome, e-mail e senha (8 caracteres ou mais) → "Confirme o seu e-mail", com o código de 6 números que vale 15 minutos, "Confirmar e entrar", "Reenviar código" (1 minuto entre dois envios) e as 3 saídas: "Corrigir o e-mail" (o formulário volta preenchido), "Entrar" e "Esqueci minha senha" (o link de senha nova também confirma o e-mail). O "Reenviar código" manda o nome e a senha da tela, que passam a valer junto com o código novo. Outra senha para o mesmo e-mail dentro desse minuto é recusada na tela com o porquê: o código recebido só vale com a senha anterior (P-1166). A página recarregada volta a este passo (`pendingSignUp`: a aba guarda o nome e o e-mail, nunca a senha) e pede a senha de novo; no checkout, o bloco da conta abre nele.
4. Esqueci minha senha (`/forgot-password`, `ForgotPasswordForm`): o link do e-mail vale 1 hora, e só o último vale. Nova senha (`/reset-password`, `ResetPasswordForm`): o token vem depois do `#` e sai do endereço ao abrir; link vencido, usado ou incompleto diz isso e oferece "Pedir novo link"; salvou, já entra.
5. Depois de entrar (`useFinishSignIn`), a página abre numa carga nova no destino, com os itens do carrinho de convidado na conta (Carrinho 3). O `?redirect=` só vale para caminho da própria loja, nunca `/admin` nem `/logout` (`redirectOf`); quem já entrou não vê "Entrar" nem "Criar conta".
6. Sair (`/logout`, D-0052): pelo "Sair" do menu, sai ao abrir; aberta por um link ou favorito, pergunta "Quer sair da sua conta neste aparelho?". Diz o que houve (saiu, já tinha saído ou não conseguiu, com "Tentar de novo"). O "Sair" do menu abre a tela numa carga nova; "Voltar" depois de sair não mostra nada da conta, e antes de a saída terminar leva de volta a ela (D-0091, `src/components/Account/signOutRequest.ts`).
7. Em todos os formulários da conta: nenhum campo é opcional, e cada um diz ao leitor de tela que é obrigatório (`aria-required`), sem marca na tela. Enquanto envia, o botão mostra "Enviando…" e a região viva do formulário diz o mesmo ao leitor de tela (`AccountStatus`). O campo do código não tem teto de caracteres: o código colado com um espaço na frente chega inteiro. Depois de entrar (login, código do cadastro, nova senha), o botão segue ocupado até a página sair; se ela não sai em 20 segundos, ou se a cliente volta a ela pelo histórico, o botão volta a valer (`useLeaving`); na nova senha, esse outro clique só segue ao destino, porque o link já foi usado. O e-mail mostrado no passo do código e no "link enviado" quebra de linha onde for preciso (320 px).

As páginas da conta também somem e recarregam quando a conta sai, ou troca, em outra aba ([segurança](../../03-arquitetura/seguranca.md#csp)).

## Meus pedidos (`/orders`)

1. `h1` "Meus pedidos"; com mais de uma página, "Página N de M" ao lado.
2. Do mais novo para o mais antigo, 10 por página (`?pagina=2`); página torta ou que não existe dá 404. O título da aba diz a página a partir da 2ª ("Meus pedidos – página 2", a regra do catálogo, `pageTitle`): o Next só anuncia a troca de página ao leitor de tela quando o título muda.
3. Cada pedido é um cartão (`OrderCard`): "Pedido <código>" (`h2`), a data por extenso, o que foi comprado (a miniatura do 1º produto, decorativa: sem a leitura dos produtos, o cartão segue sem ela, com o nome gravado; e "<nome>" ou "<nome> e mais N produtos", contando as linhas; sem nome gravado, "Item do pedido"), a situação (`SituationBadge`, abaixo), "1 item" / "N itens" (as unidades, com o ponto de milhar), o total pago (com os juros do parcelamento, se houve: a regra da tela do pedido, `paidTotalOf`; o leitor de tela ouve "Total pago" antes) e "Ver pedido" (secundário; o leitor de tela ouve também o código).
4. Sem pedidos: "Você ainda não fez nenhum pedido", "Quando você comprar, seus pedidos aparecem aqui." e "Ver produtos" (`/shop`).
5. Falha do banco: a tela de erro, nunca "sem pedidos" (P-1142).

## Minha conta (`/account`)

1. Seção "Últimos pedidos" com os 3 mais novos (o mesmo cartão, com `h3`; a leitura busca só esses 3) e, com mais de 3, "Ver todos os pedidos" (`/orders`); sem pedidos, o mesmo vazio de Meus pedidos.
2. `AccountSettings`, cada parte com o próprio botão: "Seu nome"; "E-mail" (pede a senha atual e só muda com o código enviado ao endereço novo, que vale 15 minutos); "Senha" (pede a senha atual).

## Situação do pedido

Uma regra só, no servidor (`orderSituation`, `src/lib/order/situation.ts`; a ordem de força das situações está em [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md#situação-do-pedido-para-a-cliente), e "Pagamento devolvido" só sai com a marca lida no Mercado Pago), lida das marcas e do status, nunca só do status cru (o estorno e a contestação não mudam o status). O texto vai sempre junto da cor:

| Situação | Cor | Botão de desistir |
| --- | --- | --- |
| "Pagamento aprovado", "Concluído" | verde | sim |
| "Desistência recebida" | amarelo | não (a confirmação fica) |
| "Em análise pela loja" (pago sem estoque ou em dobro, D-0055; com alerta de fraude do Mercado Pago ainda não liberado, D-0115; ou num andamento que a loja não conhece) | amarelo | não: o contato da loja (D-0113) |
| "Parte do pagamento devolvida", "Pagamento contestado" | amarelo | não: o contato da loja |
| "Pagamento devolvido", "Cancelado" | neutro | não |

## Tela do pedido (`/orders/<código>`)

1. O endereço é o código do pedido (D-0055; `parseOrderRef`); só o pedido anterior ao código, nos bancos de dev, abre pelo número. Endereço torto, pedido que não existe ou de outra conta: o mesmo 404, dentro da conta, com o menu: "Pedido não encontrado" e "Meus pedidos" (`orders/[id]/not-found.tsx`; aba "Meus pedidos", nunca o código do endereço). Falha do banco: a tela de erro (P-1315). Título da aba: "Pedido <código>" (endereço torto: "Meus pedidos").
2. Topo: "Meus pedidos" (voltar, 44 px), `h1` "Pedido <código>", "Feito em <data por extenso> às <hora>" (de Brasília, com a marcação de data), a situação e "Imprimir pedido" (secundário, abre a impressão do navegador; some no papel). Abaixo do selo, uma frase só onde ele sozinho não explica: "Em análise pela loja": "Estamos conferindo seu pedido e vamos falar com você."; "Pagamento devolvido": "O valor inteiro foi devolvido. No cartão, pode demorar para aparecer na fatura."; "Cancelado": "Este pedido foi cancelado. Se o valor ainda não voltou para você, fale com a gente." (o cancelado é o pedido sem a marca de devolução: a loja não sabe se o dinheiro voltou).
3. Só o que a compra gravou (o retrato), nunca o produto de agora:
   - "Itens": foto da loja (`OrderThumb`, `cartThumb`; P-1309; sem foto, só o desenho da categoria, sem o nome cortado dentro), o nome gravado (link para o produto com `?variacao`, P-1310, sempre sublinhado, enquanto ele estiver publicado; apagado, na lixeira ou fora do ar, só o nome; sem nome, "Item do pedido"), a variação gravada, "Quantidade: N" e o valor da linha (o leitor de tela ouve "no total" depois);
   - "Resumo": Subtotal, Entrega, "Desconto Pix" (no cartão, "Desconto"), "Juros do parcelamento" quando a cliente pagou mais que o pedido (o cartão parcelado com juros do Mercado Pago), "Total pago" e "Forma de pagamento" ("Pix", "Cartão de crédito", "Cartão de crédito em Nx"), pela mesma regra do resumo da Confirmação (`orderAmountsOf` e, para os juros e o total pago, `paidTotalOf`, em `src/lib/order/amounts.ts`);
   - "Entrega": "Para <nome>" (quem recebe; sem ele, quem comprou), o endereço, "CEP …", "Referência: …", o serviço e o prazo ("N a M dias úteis após a confirmação", "chega até …"). O "chega até" só no pedido que segue normal ("Pagamento aprovado" e "Concluído", `promisesArrival`); com problema (em análise, devolvido, contestado, cancelado, desistência), só o prazo do serviço, como a Confirmação (D-0112).
4. Impressão e PDF: a moldura da loja e o menu saem, os cartões perdem a borda, e o pedido fica limpo para a cliente guardar a compra (Decreto 7.962, art. 4º, IV; `data-imprimir-pedido`). No fim do papel, a linha legal do rodapé (`OrderPrintLegal`: nome, CNPJ e contato, arts. 2º e 4º), que só aparece na impressão; os dados de exemplo somem em produção.

## Desistir da compra (P-1185)

Na coluna da direita, depois da Entrega (`WithdrawSection`): "Desistir da compra" e, depois da desistência, "Desistência da compra". A página desenha a seção em toda situação, e ela some quando não tem nada a mostrar: assim, a resposta do envio fica à vista depois da nova leitura da página. O fluxo no servidor: [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md), "Desistência da compra pela loja".

1. Com o botão (D-0055): o texto do direito ("Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Devolvemos todo o valor pago, com o frete.") e "Desistir da compra" (secundário). Some na impressão.
2. O botão abre a pergunta no lugar (`WithdrawPanel`), com o foco nela: "Quer mesmo desistir deste pedido?", o que acontece (pedido inteiro, respondemos por e-mail, a devolução do valor dentro dos 7 dias), o motivo opcional ("Prefiro não dizer", o padrão, e a lista de `src/lib/order/withdrawalReasons.ts`; rádios com a linha de 44 px), "Confirmar desistência" (o leitor de tela ouve junto o que acontece) e "Voltar" (o foco volta ao botão, nada é enviado).
3. Confirmar: um envio só (o botão fica ocupado, e a região viva diz "Enviando…"). Deu certo: "Desistência recebida em <data por extenso> às <hora>." (com a marcação de data) com a hora gravada pelo servidor (nunca a do aparelho) e "Vamos enviar a confirmação para o seu e-mail.", com o foco nela; a página é lida de novo e a situação muda. A situação mudou no meio (409): "Não é possível desistir deste pedido por aqui. Fale com a gente pelos contatos no fim da página." entra no lugar do formulário, com o foco nela, e fica depois da nova leitura da página. A sessão venceu (401): a página lida de novo leva a "Entrar", que volta a este pedido. 429, 503 e sem internet: a mensagem da conta no formulário, que segue aberto.
4. Já pedida: só a confirmação, em qualquer situação, também depois de um estorno (é a prova da cliente), e ela fica na impressão.
5. Com estorno parcial, contestação ou em análise: o contato da loja no lugar do botão (`OrderContact`: o e-mail, link `mailto:` de 44 px, e o telefone da linha legal do rodapé, com a regra do exemplo; sem eles, aponta os contatos do fim da página).

## Caminhos até o pedido

- Cabeçalho da loja: "Olá, <primeiro nome>" (ou "Minha conta") leva a Minha conta, com os últimos pedidos ([cabeçalho e rodapé](cabecalho-e-rodape.md)).
- Rodapé da loja: a coluna "Sua conta" ([cabeçalho e rodapé](cabecalho-e-rodape.md)).
- Confirmação do checkout: "Ver meu pedido" ([Confirmação](checkout-confirmacao.md), Checkout 11).
- O e-mail da desistência leva o link do pedido.
