# Dados pessoais (mapa mínimo)

> Objetivo: dizer que dado pessoal a loja guarda, onde, para quê, quem lê, para quem vai e por quanto tempo. Vale como o registro das operações (LGPD, art. 37) até a etapa 21. · Ler antes de: criar campo, coleção, log ou integração que toque dado de cliente. · Fonte de verdade de: o mapa dos dados pessoais e os prazos provisórios (D-0057, decisão 5).
> Conferido contra o código em: 2026-12-29, commit c524230.

Prazos provisórios até o contador e o advogado confirmarem (P-2103). A rotina que apaga sozinha e o "Apagar dados da cliente" no painel são da etapa 21 (P-2107), junto da política de privacidade e da base legal.

## Dado que pode revelar religião

A loja vende artigos de Umbanda e Candomblé: o que a cliente compra (itens do carrinho, da tentativa e do pedido, o nome dos produtos) pode revelar a religião dela, dado sensível (LGPD, art. 5º, II, e art. 11). Marcado com **(R)** nas tabelas. Por isso o assunto e o texto dos e-mails à cliente não levam o nome dos produtos (no e-mail do pedido, da etapa 12, a escolha é do dono: P-1202), e nenhum log leva nome, contato nem o que uma cliente comprou: só números internos (conta, tentativa, pedido).

## Na loja (banco da loja)

| Dado | Onde | Para quê | Quem lê | Prazo provisório |
| --- | --- | --- | --- | --- |
| E-mail, nome, senha (só o resumo PBKDF2), perfil, o e-mail novo de uma troca em curso, o resumo dos códigos, o token do link de senha nova (em claro, vale 1 h; P-1734) e as sessões abertas (id e datas) | `users` | Conta, login, e-mails da conta | A própria cliente (menos o perfil e a marca de e-mail por confirmar) e o admin; os resumos e o e-mail da troca, ninguém (campos ocultos) | Enquanto a conta existir; apagar a conta (só o admin, uma por vez) apaga também os endereços e os carrinhos abertos (`deleteAccountData`, P-2106); pedido e tentativa ficam, sem a ligação com a conta; a conta que ajustou estoque não pode ser apagada |
| Nome, telefone, endereço | `addresses` (endereços salvos; nenhuma tela da loja grava hoje, só a API) | Guardar para as próximas compras | A própria cliente e o admin | Enquanto a conta existir; saem junto com ela |
| Itens **(R)**, a conta | `carts` | Carrinho | A dona (convidado: pelo segredo) e o admin | Aberto: sai com a conta. De convidado que nunca entra na conta: hoje não sai nunca; prazo a decidir (P-2107). Comprado ou com tentativa: fica com a compra |
| Contato (nome, telefone, CPF), entrega (endereço, destinatário do presente, referência), itens **(R)**, valor, conta, e o resumo do checkout (`checkoutFingerprint`, feito do nome, do celular, do endereço, do frete e dos itens) | `transactions` (tentativa de pagamento) | Cobrar, entregar, nota fiscal, contestação | Só o admin | Sem cobrança e sem marca: 90 dias depois de fechar. Com cobrança ou marca: no mínimo 180 dias (estorno e contestação do Mercado Pago). Hoje nada apaga, e o histórico (linha abaixo) segura a tentativa: falta decidir se ela sai ou só perde os dados pessoais (P-2107) |
| Status e detalhe do pagamento, sem nada pessoal | `paymentEvents` (histórico) | Prova do que aconteceu | Só o admin | 5 anos (D-0046); a tentativa com histórico não pode ser apagada (`refuseDeleteWithHistory`) |
| Itens **(R)**, endereço, contato, conta, motivo da desistência | `orders` | Entregar, nota fiscal, Código de Defesa do Consumidor | A dona, sem o CPF nem o motivo da desistência, e o admin | 5 anos depois da compra |
| Nome, e-mail, telefone (opcional), mensagem e qualquer campo que o dono puser no formulário | `form-submissions` (contato) | Responder | Só o admin | 1 ano |
| Resumo protegido do IP, do e-mail ou da conta (HMAC com segredo derivado do `PAYLOAD_SECRET`) | `rate_limits` (limites) | Limite contra robô | Ninguém pelo painel | A janela do limite (até 1 h; 1 dia nos cadastros por IP e no endereço que recebe o código da troca de e-mail); a fila apaga as vencidas a cada hora (`limparLimites`): uma linha dura até a janela mais 1 h. As marcas de "uma vez só" (id de tentativa ou de pagamento, nada pessoal) duram mais, até 30 dias; a do "Já resolvi" do dono num aviso que não saiu (nada pessoal), 10 anos; e os contadores dos e-mails da loja (o dia do Resend e a marca de envio que falhou, nada pessoal), 2 dias e até 30 dias |
| Números do pedido e da tentativa, sem nada pessoal | `payload-jobs` (fila) | Avisos e conferências | Ninguém pela API nem pelo painel; o admin só roda, enfileira e cancela | A que termina sai; a que falha de vez fica, com o erro (sem dado pessoal) |

## No aparelho da cliente

O CPF nunca é gravado no navegador: fica só na memória da página. O CPF do titular do cartão, quando é outra pessoa, passa pelo servidor só para seguir ao Mercado Pago: a loja não o grava (a tentativa guarda o CPF de quem compra).

| Dado | Onde | Quando sai |
| --- | --- | --- |
| Id e segredo do carrinho | `localStorage` (`cart`, `cart_secret`, do plugin) | "Sair" e compra paga |
| CEP do frete, o serviço escolhido (nunca o preço) e a conta de quem é o CEP | `localStorage` (`frete`) | "Sair", ou outra conta entrar |
| Carrinho de convidado que não entrou na conta: id e segredo, a conta e a data da 1ª falha | `localStorage` (`cart_join_pending`) | "Sair"; não vale depois de 24 horas |
| Carrinho de convidado do aparelho na hora do último pedido de entrada na conta: id, segredo e a hora; nada da cliente | `localStorage` (`cart_join_started`) | A junção dele concluir, o admin entrar, o próximo pedido de entrada sem carrinho de convidado ou "Sair"; não vale depois de 24 horas |
| Resumo das últimas 50 compras, nunca a referência | `localStorage` (`checkout_forgotten_carts`) | Fica |
| Dados do checkout: a conta, e-mail, nome, celular, a entrega, o frete visto | `sessionStorage` (`checkout`) | "Sair", outra conta entrar, compra paga ou fechar a aba |
| Rascunho da Entrega: a conta, nome, celular, CEP, endereço, destinatário, referência; nunca o e-mail | `sessionStorage` (`checkout_entrega`) | "Sair", outra conta entrar, compra paga ou fechar a aba |
| Cadastro que espera o código: o nome e o e-mail digitados; nunca a senha | `sessionStorage` (`conta_cadastro`) | A conta entrar, "Corrigir o e-mail", "Sair" (também o de outra aba, na carga seguinte) ou fechar a aba |
| Código e hora dos últimos 20 cliques em "Pagar" | `sessionStorage` (`checkout-envios`) | Fechar a aba |
| Pedido de sair da conta, sem nada da cliente | Cookie `sair_pedido` (em https, `__Host-sair_pedido`) | Quando a saída termina, ou em 2 minutos |
| Marca sorteada a cada conta que entra ou sai, com a da última saída, sem nada da cliente | `localStorage` (`conta_trocas`) | Fica |
| A última saída que a aba já viu, sem nada da cliente | `sessionStorage` (`conta_saida_vista`) | Fechar a aba |
| Os 2 avisos do carrinho (juntado e já comprado) | `sessionStorage` (`cart_join_notice`, `cart_purchased_notice`) | Ao aparecer, ou fechar a aba |

Os dados da Entrega são da conta que os digitou: sem conta (a sessão venceu), ficam guardados sem aparecer, menos o CEP do frete no carrinho; a mesma conta que volta os recupera, e outra que entra os apaga (`useFinishSignIn`, `src/components/Account/useFinishSignIn.ts`). O CEP digitado sem conta passa à conta que entrar. A conta que sai com a aba em outro site: os dados da Entrega saem na volta à loja (`src/providers/Auth/storedData.ts`).

O "Sair" é o `useSignOut` (`src/components/Account/useSignOut.ts`). O cookie de login está em [segurança](seguranca.md#conta-e-senha). O que o Mercado Pago e o Turnstile gravam por conta própria falta conferir (P-2104).

## Para fora da loja

| Para quem | O que vai | Para quê | Onde no código |
| --- | --- | --- | --- |
| Mercado Pago | Nome, e-mail e telefone de quem compra; o CPF de quem paga (no cartão, o do titular, que pode ser outra pessoa); o endereço da entrega (CEP, rua, número, bairro, cidade e UF), também como o de quem compra, sem destinatário, complemento nem referência; itens com o nome **(R)** e o valor, só quando somam o total (no Pix com desconto, não vão); a identificação do aparelho (`deviceId`). Os dados do cartão vão do navegador direto ao Mercado Pago (o Brick), nunca à loja; no cartão, o e-mail e o CPF de quem compra já preenchem esse formulário, no navegador | Cobrar e analisar fraude | `src/payments/mercadopago/orderMapping.ts`, `src/payments/mercadopago/initiate/orderBody.ts` |
| Melhor Envio | CEP de origem e de destino, peso, medidas e valor declarado dos itens (nada da cliente além do CEP) | Cotar o frete | `src/lib/shipping/melhorEnvio.ts` |
| ViaCEP | O CEP digitado, e mais nada. A resposta traz a cidade, a UF e, quando ele tem, a rua e o bairro | Conferir a cidade e a UF e preencher o endereço da Entrega | `src/lib/shipping/viaCep.ts` |
| Cloudflare (Turnstile) | O token do anti-robô e o IP do pedido, inteiro. O navegador também baixa o script de lá: a Cloudflare vê o IP ao abrir a tela | Confirmar que não é robô | `src/lib/turnstile.ts`, `src/lib/humanCheck.ts` |
| Resend | O e-mail da cliente e o texto do e-mail: o código da conta, "você já tem conta", o link para criar a senha nova, a troca de e-mail e a confirmação da desistência (sem o nome dos produtos); os avisos ao dono, sem dado de cliente; e, se o dono configurar um e-mail no formulário de contato, o que a visitante escreveu (`src/lib/forms/contactGuard.ts`) | Mandar o e-mail | `src/lib/email.ts` |
| Cloudinary | Fotos de produto. O navegador da cliente as baixa de lá: o Cloudinary vê o IP e a foto pedida **(R)** | Guardar e servir as fotos | `src/lib/cloudinaryEnv.ts` |
| Hospedagem | Registro de acesso (IP, endereço pedido **(R)**: ele traz o produto, a categoria e a busca; hora) e os logs da loja (sem dado da cliente) | Rodar a loja | Etapa 23 (retenção dos logs) |

## O que fica de fora daqui

- Base legal de cada operação, texto da política de privacidade e canal da cliente: etapa 21 (advogado).
- Rotina de prazos e o botão do painel: etapa 21.
- Retenção dos logs da hospedagem e do Resend: etapa 23.
