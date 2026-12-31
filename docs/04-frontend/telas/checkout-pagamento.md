# Tela: Pagamento do checkout

> Objetivo: regras da tela de Pagamento (`/checkout/pagamento`): Pix, Cartão, recusas, mensagens e prazos. · Ler antes de: mexer no Pix, no Cartão ou em qualquer mensagem do pagamento. · Fonte de verdade de: a tela de Pagamento (Checkout 9).
> Conferido contra o código em: 2026-12-26, commit c11f37b2.

O que vale em todas as telas (moldura, guarda, resumo, dados guardados, foco do título): [checkout](checkout.md). O que o servidor faz: [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md). Código: `src/components/Checkout/` (`PaymentStep`, `PixPanel`, `PixResult`, `CardPanel`, `paymentRefusal.ts`). Desenho de partida (antigo): `docs/prototypes/checkout-pagamento.html`; em conflito vale este documento.

A regra que vale para tudo abaixo: **um pagamento por vez na tela, e nunca "tente de novo" no cartão sem saber se já cobrou.**

## Pagamento

### Checkout 9: Pagamento

#### Topo e escolha da forma

- No topo, o que a Entrega gravou (`DeliveryRecap`): "Entrega para <quem recebe, senão o nome>", o endereço e o serviço com o prazo e o "chega até", e "Alterar" (nome "Alterar entrega"; volta à Entrega preenchida).
- "Como você quer pagar?": `radiogroup` "Forma de pagamento" de rádios nativos, **nenhum marcado ao chegar** (salvo o Pix reaberto): Pix (`PixMark`, "Aprovação na hora, direto no app do seu banco" e o selo "5% de desconto nos produtos") e "Cartão de crédito" (as parcelas da vitrine).
- Escolhida: borda dourada e fundo de cartão; o painel dela abre abaixo do rótulo.

#### Ao abrir: o Pix que já existe

- **Pendente, válido e com o frete que a tela mostra**: volta marcado, com o mesmo código, sem pedir o CPF.
  - O prazo de entrega do topo é o daquele Pix (o gravado na tentativa, "chega até" contado de hoje), não o da cotação da Entrega (D-0069).
  - Ele só reabre se o prazo máximo que a tela mostra não for maior que o dele: o frete recotado que chega depois (o prazo cresceu) faz a rota cancelar o Pix antigo, como o que não bate mais, e a tela segue para um código novo (D-0069).
- **Pendente que não bate mais com o checkout da tela** (carrinho, preço, endereço, nome, celular ou frete): é cancelado no Mercado Pago quando o Pagamento o encontra (decisão do dono): o QR antigo, aberto no app do banco, não cobra o checkout de antes. A variação que só perdeu uma opção no painel não o cancela (decisão do dono, 24/12/2026). Se, ao cancelar, o Mercado Pago o mostra pago, em análise ou numa situação que a loja não conhece, a tela vai à Confirmação dele.
- **Outra tentativa do carrinho com dinheiro recebido sem pedido**: o Pix não volta nem é cancelado; as formas aparecem, e o pagamento novo responde "estamos conferindo" ([o fluxo](../../03-arquitetura/fluxos/pedido-e-pagamento.md#dinheiro-sem-pedido-barra-a-cobrança-nova)).
- **Pago ou em análise no Mercado Pago** (a rota do Pix aberto o leu agora, ou ele foi pago no instante em que ela o cancelava; P-1128): a tela vai à Confirmação dele (`router.replace`; o roteador falhou, numa carga nova, como no Cartão: `openConfirmation`, P-1190), no esqueleto até lá, sem mostrar as formas nem voltar à Entrega; lá o estado da compra concilia e diz o que houve.
- **Ainda sendo gerado**, com o mesmo checkout: igual, a Confirmação da referência (a rota responde `acompanhar`, P-1106). Com o checkout mudado, a rota segue sem ele e a fila cancela só esse Pix.
- **Sem Pix que reabra, o cartão desta compra** (a mesma rota olha as tentativas de cartão do carrinho; também atrás de um Pix vencido que a loja não conseguiu cancelar, P-2495):
  - em curso (processando, ou pendente ainda não liberado) → a Confirmação dele, como o Pix pago;
  - o desafio do banco ainda no prazo (41 min desde a criação): o Cartão marcado e "Seu pagamento está sendo confirmado. Não pague de novo.", sem o Brick, sem mover o foco, e a tela confere o estado como na espera do desafio até o fim do prazo. A página do banco não volta (P-2494). O Pix segue liberado e cancela o desafio antes de cobrar. Sem o CPF em memória (a Entrega ainda não o pediu de novo), o Brick não abre: "Usar outro cartão", e o "Tentar de novo" que fica no lugar do Brick quando o desafio acaba sem cobrar, vão à Entrega com o foco no CPF, para o cartão digitado não se perder no "Pagar". De volta, o desafio ainda aberto aparece de novo, e o segundo "Usar outro cartão" abre o Brick;
  - o desafio que passou do prazo: as formas livres (o pagamento novo o cancela);
  - em análise há mais de 48 h, liberado (D-0107): acima das formas, livres, "Seu pagamento com cartão ainda está em análise no Mercado Pago. Se pagar de outro jeito e os dois forem aprovados, devolvemos um deles." (cor de aviso, anunciado; texto 2a do dono). Um desafio mais novo vale mais que o liberado.
- **Carrinho já comprado** (por esta conta, com qualquer forma): a Confirmação da compra, sem ler nem cancelar nada no Mercado Pago. Comprado por outra conta: como sem Pix.
- **Não se sabe** (a rota do Pix aberto no limite por IP, 429, P-1716; recusada na loja no ar por chegar sem o IP do cliente, 503 com `NO_CLIENT_IP`, P-1136; o "não sei" da rota ou outro erro do servidor, 5xx; sem conexão; ou sem resposta no prazo da tabela de prazos): nenhuma forma (um Pix novo cancelaria o QR que a cliente pode ter aberto no banco) e, sem o CPF em memória, nada de voltar à Entrega.
  - No lugar do `radiogroup`, sob o título, a frase do caso (a do limite, "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo."; a do pedido sem IP; nos outros, "Não conseguimos conferir se há um código Pix aberto. Tente de novo em instantes."; anunciada uma vez) e "Tentar de novo" (`secondary`), que pergunta de novo, com o esqueleto.
  - A resposta desse clique leva o foco: a frase de novo, ou o título "Como você quer pagar?" com as formas (o botão saiu da tela).
  - O "Conferir" do Cartão que encontra o limite fica como sem resposta: "Não pague de novo" e "Conferir" (no cartão sem notícia, nunca "tente de novo").

#### Pix: o código à vista

`PixPanel`: "Gerar código Pix" (dourado) →

- o código num campo só leitura ("Código Pix copia e cola", borda `borda-enfase`, Tokens 12) com "Copiar código", e o QR ("QR Code do Pix de R$ …");
- "Este código vale por 60 minutos. Vale até HH:MM (horário de Brasília)". A hora é a de Brasília (`TIME_ZONE`), qualquer que seja o fuso do aparelho, e o texto o diz: texto do dono; o mesmo na Confirmação. A duração cheia só no código gerado agora: no reaberto e no que chegou depois de gerado, falta menos, e fica só o "Vale até";
  - o relógio do aparelho adiantado ou atrasado (B1): a tela mede a diferença pelo cabeçalho `Date` da resposta e conta a validade no relógio do aparelho (abaixo de 1 min, nada muda; acima, em minutos inteiros; a diferença medida só troca quando a nova passa 45 s dela, para a validade não trocar entre consultas). O código sai na hora certa, e o "Vale até" segue a hora de Brasília (a do servidor), a mesma do app do banco;
- sob eles, como pagar, numa lista ordenada (decisão do dono; o mesmo na Confirmação): "Abra o app do seu banco.", "Escolha pagar com Pix e use o QR Code ou o código copia e cola." e "Confirme. A confirmação aqui é automática, sem enviar comprovante.".

No celular "Copiar código" vem antes do QR (ordem do DOM: a pessoa paga no mesmo aparelho); a partir de `lg`, o QR antes. O código gerado agora leva o foco ao "Copiar código" (que traz a validade como descrição), e o leitor de tela ouve também "Código Pix pronto.", uma vez (B9). Copiou: "Código copiado." à vista e anunciado. Sem área de transferência, o campo recebe o foco com o código selecionado, e a mesma região diz "Não foi possível copiar. O código está selecionado: copie pelo teclado ou toque e segure." (texto 3 do dono, cor de aviso; B7).

O Pix pago durante a própria criação (o aviso do Mercado Pago liquidou antes de ela voltar; o `initiate` responde `approved`, sem QR): a Confirmação da referência, como o cartão aprovado, com a guarda segurando o carrinho comprado (Checkout 4). Até a página trocar, o botão fica na tela, ocupado ("Enviando…"), com o foco nele (B8).

O Pix criado com o código fora do formato (sem o valor, ou um campo torto; B13): como o que nasce sem código, abaixo. Nunca "Tente de novo" com um Pix pendente no Mercado Pago.

#### Pix: o código sendo gerado

O Pix criado sem código ainda (o `initiate` responde `pixGerando`, P-1106). No lugar do botão e do código, "Gerando seu código Pix. Isso leva alguns segundos. Não feche esta página." com o indicador de carregamento (decorativo) numa região viva, que leva o foco, e a tela busca o código no estado da compra a cada 5 s:

| O que o estado diz | O que a tela faz |
| --- | --- |
| Chegou (`aguardando` com o `pix`) | O código entra como o gerado agora (o foco no "Copiar código") e o leitor de tela ouve "Código Pix pronto.", uma vez. O foco só vai se ele ainda está no painel (ou em lugar nenhum): a cliente que foi a outro lugar fica onde está (WCAG 3.2) |
| Sem código em 90 s | A Confirmação da referência, que segue consultando (decisão do dono) |
| Pago, em análise, em conferência ou devolvido; cancelado com o código do pedido (pago e depois cancelado) | A Confirmação |
| Vencido, cancelado ou sem cobrança | O motivo de sempre e "Gerar novo código" |
| Recusado (nenhum código foi visto) | "Não foi possível iniciar o pagamento. Tente de novo." e "Tentar de novo" |
| Referência desconhecida (404) | "Não foi possível conferir o pagamento. Tente de novo." com "Tentar de novo", que gera de novo (o servidor confere a tentativa anterior antes de cobrar) |
| Encerrado num carrinho que outra compra da conta pagou (`compra`, A5) | A Confirmação dessa compra |

Com o Pix desta aba sendo gerado, o Cartão mostra "Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão." no lugar do Brick, sem botão, até o código chegar ou a espera acabar.

Um Pix desta compra ainda sendo gerado noutra aba, ou noutro clique (`pix_gerando`, 409; D-0063):

- o "Gerar código Pix" recebe a mensagem do servidor, "Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.", com "Tentar de novo";
- o "Pagar" do Cartão, "Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.", com o Brick pronto (nada foi ao Mercado Pago);
- as duas em cor de aviso, com o foco; nunca "sendo confirmado";
- a tela confere a tentativa indicada, e paga leva à Confirmação dela; o fim dessa espera não troca a mensagem.

#### Pix: o código que vence ou sai

- **Na validade**, o código sai (ninguém o paga mais), mas a tela segue conferindo por mais 2 min, a folga do servidor (`PIX_EXPIRY_MARGIN_MS`: o Pix pago nos últimos segundos aparece aprovado um instante depois). No lugar dele, "Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes." (texto do dono: a maioria só deixou vencer; cor de aviso), com "Gerar novo código", porque o servidor cancela o Pix vencido antes de gerar outro, e o pago no meio vira "já comprado". É o mesmo cuidado da Confirmação, que segue "Confirmando seu pagamento…" depois de o QR sair.
  - O foco que estava no código vai à frase, e sem ele a frase é anunciada (uma das duas, nunca as duas).
  - Um clique em "Gerar novo código" recusado nesses 2 min mostra a recusa no lugar dela, com o foco, e a folga segue.
  - A referência que some antes da validade também acaba em "venceu" na validade, nunca numa tela sem botão.
  - A última consulta da folga sem resposta (erro, limite, sem conexão, sem resposta em 10 s; B15): "não sei" não é "venceu". A frase fica, e a espera ganha mais 30 s, de novo a cada fim sem resposta: a tela consulta a cada 5 s com a aba à vista e, escondida, só no fim de cada 30 s. Com a resposta: pago → a Confirmação; vencido, ou ainda "aguardando" → "Gere um novo para pagar.".
  - O Pix reaberto no F5 já vencido, ainda na folga, chega assim, sem o código nunca aparecer (P-1213).
  - O Cartão segue livre nesses 2 min (o servidor cancela o Pix antes de cobrar, e o pago no meio vira "já comprado").
- **Pago, em análise, em conferência ou devolvido**, e o cancelado com o código do pedido (pago e depois cancelado: cobrou) → a Confirmação. Um estado que a tela não conhece (o servidor mais novo que ela) conta como "em conferência" (B15).
- **Encerrado (vencido ou cancelado) num carrinho que outra compra da conta pagou** (o cartão noutra aba; o estado traz a `compra`, A5) → a Confirmação dessa compra, nunca "gere um novo".
- **O servidor diz vencido, ou a folga acaba sem pagamento, ou a referência some** → "Este código Pix venceu. Gere um novo para pagar." e "Gerar novo código".
- **A espera do código parou** (a referência que o servidor não conhece, 400/404, com o código ainda válido; B10): "Não conseguimos conferir o pagamento agora. Se você já pagou, não pague de novo." (texto 4 do dono, cor de aviso) sob o código, com "Tentar de novo", que confere de novo e leva o foco ao "Copiar código" (B5).
- **A conta mudou neste navegador** (outra conta entrou noutra aba; P-2073): o servidor responde a ela como ao que não existe (D-0093), e quem sabe da troca é a tela, que lê a conta de agora (`/api/users/me`) quando a espera do código para sem um fim. Outra conta: "A conta mudou neste navegador. Se você já pagou, não pague de novo: entre na sua conta para ver o pedido." (texto 1 do dono, cor de aviso), sem o código, com "Atualizar" (uma carga nova, a tela da conta de agora). A mesma conta, nenhuma ou sem resposta: como sempre.
- **A conta saiu** (401): a Confirmação numa carga nova, que pede o login. Se a troca de página não acontece (a cliente a cancela), "Atualizar" a abre de novo (B2, P-2076); o foco que estava no botão que some vai a ele.
- **Venceu, cancelado ou recusado**: o motivo em 1 linha e "Gerar novo código", também quando a tela esperava esse código numa tentativa recusada (texto do dono: "Gere um novo para pagar." nunca vem com "Tentar de novo").
- **Esperou uma tentativa anterior** que o servidor indicou (a recusa 409 com referência: outro clique, o cartão ou outra aba) e ela acabou sem cobrar (recusada, cancelada ou vencida): nenhum código Pix daqui foi recusado, e o texto é "O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão." (cor de aviso) e "Tentar de novo". Sem a referência, a espera é do código que saiu da tela, com o motivo dele.

#### Um envio por vez

- Durante o envio, o botão fica `pending` e um 2º clique não chama de novo. Com o desafio do anti-robô à vista, nada foi ainda ao servidor: o "Gerar código Pix" fica bloqueado, sem "Enviando…" (B4).
- Envio ("Gerar código Pix" ou "Pagar") sem resposta por 10 s, contados do pedido ao servidor e não do clique (B4; no Cartão, a B3 do item 5): "Ainda processando. Não feche esta página." (texto secundário, anunciado) sob o botão ou o Brick, até a resposta. Com o desafio do anti-robô à vista ou o "Pagar" esperando o Pix, nada saiu, e o relógio não corre.
- Um erro que ninguém esperava antes do pedido (B12): "Não foi possível iniciar o pagamento. Tente de novo." com "Tentar de novo", nunca o botão de volta sem nada. Depois de o pedido do Cartão sair, ele pode ter cobrado: a [resposta perdida](#resposta-perdida-depois-do-pagar), com o "Conferir" daquele clique (B7).
- **"Pagar" do Cartão em envio**: depois que o pedido sai ao servidor (B3), o painel do Pix mostra "Seu pagamento com cartão está sendo enviado. Aguarde a resposta." (cor de aviso) no lugar do botão e do código, até a resposta. Antes disso (o desafio do anti-robô, a espera do Pix), o "Gerar código Pix" fica bloqueado, sem o aviso. Ele segue quando o cliente troca de forma: na volta ao Cartão antes da resposta, só esse mesmo aviso (sem o Brick: o resultado é do cartão já enviado).
- **Cobrado** (B1): o Brick não volta. Aprovado, o painel do Cartão mostra "Pagamento aprovado. Abrindo o seu pedido…" (cor de sucesso; texto 1 do dono), e o foco que estava no painel, ou perdido no `<body>`, vai a ela; em análise, nada no painel. O aviso do envio fica no Pix, até a tela sair para a Confirmação.
- **"Gerar código Pix" em envio**: o "Pagar" espera a resposta dele antes de ir ao servidor (o Brick segue no envio dele) e vai sempre com o frete do clique. Se o Pix gravou um frete recotado nesse meio-tempo, o Cartão nem vai ao servidor: a marca de frete não confirmado ([frete ou total mudou](#frete-ou-total-mudou)) pede "Confirmar" antes.
- **Recusa guardada**: a do Cartão segue à vista ao trocar de forma e voltar (a que chegou com o painel fora da tela leva o foco na volta) e sai quando outro envio, do Cartão ou do Pix, vai ao servidor. No Pix, o envio e a recusa dele ficam guardados com o Pix: trocar para o Cartão e voltar mostra o mesmo botão ocupado ou a mesma recusa (a que chegou com o Cartão marcado é lida na volta, uma vez, com o foco na escolha da forma, pela regra do foco abaixo; a já vista, não), e um "Pagar" do Cartão que vai ao servidor a apaga.

#### Cartão: o formulário (Brick)

`CardPanel`: o Card Payment Brick do Mercado Pago (só crédito), tema pelos tokens, com o e-mail da conta (o mesmo da cobrança; o guardado na Entrega pode ser o de antes de uma troca, B9), o CPF da Entrega e as parcelas até `installmentPlan`. Sem o CPF em memória (a volta depois do F5, com o Pix reaberto), o Brick não abre: no lugar dele, "Para pagar com cartão, confirme o seu CPF na Entrega." e "Ir para a Entrega" (`highlight`), que leva à Entrega com o foco no CPF; o cartão digitado não se perde no "Pagar" (P-2495; textos do dono, 31/12/2026).

- Carregando: esqueleto com a altura do Brick. Não carregou: "Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo." com "Tentar de novo".
- Apertar o "Pagar" (ou outro botão do Brick) com o ponteiro não tira o foco do campo em que o cliente está (`keepFocusOnPress` na caixa do Brick, a regra da Entrega, Checkout 7): o erro que o Brick mostra ao sair de um campo desce o botão antes de soltar, e o clique se perderia (conferido no Brick real, `test:net`). O Brick confere tudo no "Pagar".
- Cartão de um tipo que a loja não aceita (débito, pré-pago): o Brick segue na tela, com o aviso "Aceitamos só cartão de crédito. Use um cartão de crédito ou pague com Pix." anunciado, até o número mudar ou a mensagem de erro do Brick sair.
- CNPJ no documento: "Use o CPF do titular do cartão.".
- Erro grave do Brick com o foco dentro dele: o foco vai à mensagem da falha. Com o "Pagar" em envio, a falha espera a resposta dele (B6): cobrado, a tela segue para a Confirmação, sem "tente de novo"; recusado, a falha aparece depois, sem mover o foco da recusa.
- Nome e documento com erro dizem que estão inválidos (`aria-invalid`), e o "Pagar" de novo com os mesmos erros repete o resumo para o leitor de tela (`brickA11y.ts`).
- Respostas que não estão abaixo (qualquer outro status) → Confirmação.

#### Cartão: recusa e pausa

- Recusado: a mensagem da categoria do motivo (`recusa`, que o servidor tira do `status_detail`, P-1132; os textos em `src/lib/checkout/cardMessages.ts`), e o Brick volta para outro cartão.
- A recusa que atinge o [teto](../../03-arquitetura/fluxos/pedido-e-pagamento.md#teto-de-recusas-do-cartão) pausa o cartão. No lugar do motivo, "Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Pague com Pix ou tente o cartão mais tarde." (cor de erro, com o foco), sem o Brick: a escolha da forma, logo acima, leva ao Pix, que segue liberado.
- Se a recusa que pausou pode ter cobrado (erro técnico ou pagamento igual): "Antes de pagar de novo, confira no app do seu cartão se a compra foi aprovada. Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Se precisar, pague com Pix.".
- O "Pagar" durante a pausa recebe a primeira mensagem do servidor (`cartao_pausado`), também sem o Brick.
- A recusa que chega depois (no fim do desafio do banco ou de uma espera) e já pausou o cartão mostra a mesma frase da pausa, sem o Brick (B2): o estado da compra diz só que pausou (`cartaoPausado`, sem o prazo), e a Confirmação também a usa.
- Passada uma hora inteira desde a mensagem (a pausa certamente acabou; o prazo exato não vem do servidor), "Tentar o cartão de novo" (texto do dono, 17/12/2026) traz o Brick de volta, sem mover o foco ao aparecer (confere também quando a aba volta à vista). Se a pausa ainda vale, o "Pagar" recebe a mesma mensagem.

Textos da pausa: do dono (D-0054).

#### Cartão: o desafio do banco (3DS)

O banco pede a confirmação da compra (D-0039; nada foi cobrado ainda). Textos do dono (D-0054).

- No lugar do Brick: "Seu banco pediu uma confirmação desta compra. Siga os passos abaixo para concluir o pagamento." (cor de aviso, com o foco), a página do banco num iframe ("Confirmação da compra no seu banco"; 440 px de altura, 600 px a partir de `lg`, a largura do painel; `CardChallenge`) e "Usar outro cartão" (`secondary`), que traz o Brick de volta.
- O Pix segue liberado, e o servidor cancela o desafio antes de cobrar de outro jeito: o "Gerar código Pix" que vai ao servidor apaga também o desafio guardado no Cartão (B5). Enquanto a página está na tela, a guarda segura o carrinho comprado (Checkout 4).
- Sem a página do banco (o servidor manda o desafio sem URL, P-1190): nada a esperar, "A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix." com o foco e o Brick de volta (nunca a Confirmação, que ficaria em "Confirmando" até a order vencer).
- A página avisa que terminou (`postMessage` `COMPLETE`, só do próprio iframe e de uma página https do Mercado Pago): ela sai, e fica "Seu pagamento está sendo confirmado. Não pague de novo." com a espera de sempre.
- Sem esse aviso, a tela confere o estado a cada 5 s por 41 min:
  - pago, em análise, em conferência ou devolvido, e o cancelado com o código do pedido → Confirmação;
  - recusado → o motivo (o do 3DS, também o desafio vencido: "A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix.") e o Brick;
  - cancelado, vencido ou sem cobrança → "Não encontramos cobrança deste pagamento…" e o Brick, também depois do aviso de fim da página (B4);
  - sem notícia no fim, ou a tentativa desconhecida → "Não conseguimos confirmar se o pagamento passou. Não pague de novo." e "Conferir".

#### Pagamento sendo confirmado

- O servidor sem resposta definitiva do Mercado Pago no cartão (pode ter cobrado) responde "sendo confirmado" com a tentativa, e a tela a espera (nunca "tente de novo"). "Sendo confirmado" sem a tentativa indicada, no Cartão: a mensagem da resposta perdida ("Não conseguimos confirmar se o pagamento passou. Não pague de novo.") e "Conferir" (decisão do dono, 07/12/2026). No Pix, a mesma mensagem e "Conferir", que pergunta pelo pagamento anterior do carrinho (texto 7 do dono, B3).
- A espera do "sendo confirmado" e do "em andamento" dura 2 min 30 s, no Pix e no Cartão (mais que os 2 min que o servidor espera antes de conferir a tentativa), sem botão de pagar no Cartão. O fim dela, no Cartão:
  - sem notícia (ou com a tentativa desconhecida): "Não conseguimos confirmar se o pagamento passou. Não pague de novo." (cor de aviso) com "Conferir", que volta a acompanhar a tentativa, nunca "Tente de novo"; até ele, o Pix mostra a mesma mensagem, sem gerar;
  - recusada de verdade: a recusa (cor de erro) e "Tentar de novo";
  - a tentativa esperada era anterior a este "Pagar" (a recusa 409: outro clique, o Pix ou outra aba) e acabou sem cobrar (recusada, cancelada ou vencida): o cartão nunca foi recusado, e o texto é "O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix." (cor de aviso) e "Tentar de novo".
- **Sem cobrança.** A tentativa que o Mercado Pago nunca recebeu não fica esperando para sempre: passados os 2 min de espera do servidor sem nada no Mercado Pago, a consulta do estado a fecha como não cobrada, com um motivo próprio (`sem_cobranca`; no painel, o detalhe `nao_encontrado_no_mp`; o alerta no log), nunca como recusa (é suposição). No Cartão e no Pix, "Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix." (cor de aviso, nunca a de recusa) com "Tentar de novo" (o Pix volta); na Confirmação, o título "Pagamento não concluído" com o mesmo texto e "Voltar ao pagamento", e a espera continua.

#### Resposta perdida depois do "Pagar"

Rede caída, prazo de 100 s estourado ou resposta quebrada: não se sabe se cobrou, então nunca "tente de novo". "Não conseguimos confirmar se o pagamento passou. Não pague de novo." (cor de aviso, com o foco) e "Conferir", sem o Brick; o Pix mostra a mesma mensagem, sem gerar.

O "Conferir" pergunta pela tentativa daquele clique a cada 2 s:

- o carrinho já pago (ex.: o Pix aprovado) → a Confirmação do pedido pago, nunca "não encontramos";
- achou → "Seu pagamento está sendo confirmado. Não pague de novo." e a espera de sempre (paga → Confirmação);
- achou, mas ela já acabou sem cobrar (recusada, cancelada, vencida ou estornada) e o carrinho foi pago por outra → a Confirmação da que pagou; a estornada que voltou a aprovada, sem pedido, segue a dela;
- nada por 10 s, e nunca antes de 110 s do envio do "Pagar" → "Não encontramos pagamento nesta compra. Você pode tentar de novo." com o Brick de volta. Até lá o botão segue ocupado: o pedido da resposta perdida cedo talvez ainda esteja no servidor, que cria a tentativa até 90 s da chegada;
- sem resposta → a mesma mensagem e "Conferir" de novo.

A hora do envio fica com o código do clique no `sessionStorage['checkout-envios']` da aba (os últimos 20, só o código aleatório e a hora): vale também com o módulo recarregado (P-1154).

#### Pagamento anterior não confirmado

O 503 `conferindo_anterior` (P-1112), do "Gerar código Pix" ou do "Pagar": a mensagem do servidor, "Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página." (cor de aviso, com o foco), sem botão de pagar nem código Pix, nos dois painéis (sem o Brick no Cartão).

A tela pergunta à rota `/checkout/anterior` ([o pagamento anterior](../../03-arquitetura/fluxos/pedido-e-pagamento.md#o-pagamento-anterior-checkoutanterior)) na hora e a cada 5 s por até 2 min 30 s, só com a aba à vista (`usePreviousWatch`):

- `comprado` → a Confirmação da tentativa que comprou o carrinho;
- `livre` → "O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix." no Cartão e "O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão." no Pix (os textos do dono de 07/12/2026; cor de aviso, anunciado sem mexer no foco) e o botão de pagar de volta ("Tentar de novo": no Cartão traz o Brick; no Pix gera);
- sem resposta: segue perguntando;
- a conta saiu (401) → a Entrega, que pede o login com o mesmo carrinho (`useAskLogin`); o "Conferir" do Cartão faz o mesmo;
- ainda `conferindo` no fim → "Não conseguimos confirmar se o pagamento passou. Não pague de novo." (cor de aviso, anunciado) com "Conferir", no Pix também, que volta a perguntar por mais 2 min 30 s, com o foco na mensagem.

Enquanto a tela pergunta (e depois, até `livre`), a guarda segura o carrinho comprado (Checkout 4).

#### Recusas do servidor

Pix e Cartão leem a mesma recusa (`paymentRefusal`); a mensagem fica perto do botão.

- O 409 sem `code` com a referência da compra que pagou o carrinho (`details.reference`: o carrinho já comprado por outra tentativa da conta; A5) → a Confirmação dela, no Pix e no Cartão.
- O 404 do plugin (o carrinho que ele não acha para a conta: o de outra conta, que a tela ainda mostra) → "Este carrinho não é o da sua conta. Atualize a página para continuar.", a frase do servidor para o mesmo caso.
- O `em_andamento` (a tentativa anterior ainda sem resposta) no Pix: a mensagem do servidor em cor de aviso, como no Cartão, com "Tentar de novo" (B3, P-2095).
- O `confirmando` ("sendo confirmado") sem nenhuma tentativa a esperar (sem a referência do servidor e sem código que saiu desta tela; B3): "Não conseguimos confirmar se o pagamento passou. Não pague de novo." (texto 7, cor de aviso) com "Conferir", que pergunta pelo pagamento anterior do carrinho; nunca "sendo confirmado" sem fim.

| Recusa | Para onde vai |
| --- | --- |
| Frete ou total dos produtos mudou | Fica: o resumo com o valor novo, a mensagem em âmbar e "Confirmar" ([abaixo](#frete-ou-total-mudou)) |
| Frete indisponível, ou forma de envio que o servidor não confirmou | Volta à Entrega com a mensagem no cartão "Forma de envio" (Checkout 7, "A volta do Pagamento") |
| Cidade ou UF que não é a do CEP (`endereco_cep`) | Volta à Entrega com a mensagem na Cidade ou na UF, o campo que o servidor apontou (`details.campo`; sem ele, a Cidade). Nesta linha e na de cima: se ela trocou o frete ou o endereço enquanto o pedido ia, a recusa atrasada não vale e a tela fica como está |
| Itens, ou carrinho já comprado | O carrinho é lido de novo (comprado, o vigia da loja o tira do navegador: Checkout 4) e fica "Voltar ao carrinho" |
| Sem login no servidor (`login`, 401: a sessão caiu, pelo e-mail trocado ou pela saída noutro aparelho, D-0052) | A conta sai da memória da tela e a Entrega abre, com o bloco da conta para entrar de novo e o mesmo carrinho (P-1151) |
| O resto, também o carrinho que não é o da conta logada (`conta`, 403, cuja mensagem pede para atualizar a página) | "Tentar de novo" no Pix; no Cartão, o Brick pronto |

#### Frete ou total mudou

Regra: frete ou total que mudou no servidor fica marcado como não confirmado e trava o pagamento até o "Confirmar" (D-0067), e nunca há dois totais à vista (D-0068).

**O frete** (`frete_mudou`):

- O resumo da Entrega passa a mostrar também o prazo da cotação nova. O frete também "muda" quando o preço é o mesmo e o prazo máximo cresceu, ou quando os dias são os mesmos e o "chega até" ficou para depois (a cotação é de outro dia): a tela manda ao servidor a data que mostrou (`seenChegaAte`, junto do valor e do prazo vistos), e o "Confirmar" passa a valer a data nova.
- Os textos: "O prazo de entrega mudou: chega até <dia>. Confira e confirme." e, com o preço, "O frete mudou para R$ X e agora chega até <dia>. Confira o novo total e confirme." (o ponto do mês abreviado fecha a frase). Só o preço, sem prazo maior: "O frete mudou para R$ X. Confira o novo total e confirme.".
- A recusa que chega depois de a cliente trocar o frete, ou o CEP (mesmo com o mesmo serviço e valor: a recotação é a do endereço antigo, P-1113), não grava o frete antigo nem pede "Confirmar" (`sameDeliveryChoice` em `src/lib/checkout/pendingValidity.ts`).
- A marca é o `shipping.confirmMessage` no estado do checkout: só a mensagem do servidor, com o valor e a data, nada da cliente. Sobrevive ao F5 e à troca entre Pix e Cartão. Até o "Confirmar", nem o "Pagar" nem o "Gerar código Pix" vão ao servidor, só mostram a mensagem e "Confirmar".
- O "Confirmar" tira a marca só se a mensagem confirmada é a dela (a de um frete anterior ou do total dos produtos não a tira). Um frete diferente escolhido na Entrega nasce sem a marca, e o mesmo frete gravado de novo (a Entrega depois do F5) a mantém.
- Uma marca gravada fora do formato derruba o frete gravado (falha fechada: a cliente escolhe o frete de novo na Entrega, vendo o preço), nunca o resto da Entrega.

**O total dos produtos** (`total_mudou`):

- Fica marcado do mesmo jeito: `productsConfirm` no estado do checkout, só o total e a mensagem do servidor. Sobrevive ao F5 e à troca entre Pix e Cartão; só o "Confirmar" dessa mensagem a tira.
- Se o carrinho mudar de novo depois da marca (o resumo já com outro total), a marca velha sai e o próximo clique vai ao servidor, que confere o total do resumo (diferente do dele, outro `total_mudou` com a marca nova).
- A marca do total gravada fora do formato descarta o estado gravado (falha fechada: a Entrega de novo).

**O código Pix à vista**:

- O QR do Pix diz o valor que ele cobra, vindo do servidor (o `initiate` e o Pix aberto mandam o valor da tentativa; sem ele, nenhum QR).
- Ele não fica na tela como pagável quando cobra outro valor que o total de agora (o frete recotado pelo Cartão, o carrinho mudado em outra aba), ou quando há uma marca de "não confirmado": a do frete, ou a do total quando é a do total de agora (gravada antes de o carrinho ser relido, ela espera as linhas novas). Com a marca nenhum código novo sai: o da tela é de antes da recotação, mesmo quando só o prazo mudou.
- Sai o código, entra a mensagem da marca e "Confirmar". Sem marca, a marca do total nasce só com o total dos produtos, e cada forma diz o total dela com o texto do dono "O valor dos produtos mudou. O novo total é R$ X. Confira e confirme.", lido pelo leitor de tela com o foco. Quando é o servidor que vê a mudança, a mensagem é a dele: "O total dos produtos mudou para R$ X. Confira o novo total e confirme.". Uma marca do total de outro total que o do resumo dá lugar à deste total, com o aviso do total de agora.
- O código que saiu nunca volta à tela, nem depois do "Confirmar"; a espera dele segue (pago no último instante → a Confirmação).
- Nada disso antes de o carrinho chegar (no F5 com o Pix reaberto, o total vazio não é outro total).
- O Pagamento (também com o Cartão marcado, o painel do Pix fechado) pede à rota do Pix aberto, com o checkout de agora, o cancelamento do Pix que não bate mais, uma vez por código enquanto a tela está aberta (se para a rota ele ainda bate, ela só o reabre, e o próximo pagamento o cancela).
- O Pix gerado traz o prazo gravado nele (a recotação do servidor aceita um prazo menor sem aviso), e a tela o grava, como no Pix reaberto, para o F5 não mandar um prazo maior e cancelar esse Pix (só se o frete e o CEP ainda são os do clique).

#### Anti-robô

Pix e Cartão: invisível. Se a Cloudflare pede o clique, o desafio aparece perto do botão, com "Para continuar, confirme que você não é um robô." acima dele, anunciado ao leitor de tela (`TurnstileSlot`, D-0058), e o cliente tem até 5 min para resolver. Quando o desafio sai com o foco nele, o foco volta a quem pediu; se ele não serve (ninguém, um campo seguro do Brick, que reabriria o teclado do celular, ou o botão que saiu ou travou), vai ao painel do Cartão ou do Pix, em volta do desafio, até a resposta o levar (nos formulários de e-mail ainda não: P-2467). O painel que sai da tela no meio da verificação acaba essa tentativa sem mensagem. Os 4 formulários que mandam e-mail fazem igual ([Turnstile](../../06-integracoes/turnstile.md)).

#### Mensagens, cor e botão

Resumo do que está acima. Em cor de sucesso, só o cartão aprovado. Em cor de aviso fica o que não é recusa: a tentativa em conferência, a sem notícia, a sem cobrança e o fim de uma tentativa anterior ao clique; o resto é cor de erro, como toda mensagem que fica ao lado do Brick ou do "Gerar código Pix" pronto para outra tentativa. O foco vai à mensagem que responde a um clique (Checkout 14).

No Pix, a recusa só leva o foco se ele estava no painel do Pix ou em lugar nenhum (o corpo da página, ou o título da tela, que a loja foca ao chegar, fora do Tab). Com o foco noutro lugar (a escolha da forma, o resumo), ele fica onde está, e a mensagem é anunciada uma vez (D-0109; WCAG 3.2.2 na volta pelas setas da escolha).

| Situação | Texto | Cor | Botão no Pix | Botão no Cartão |
| --- | --- | --- | --- | --- |
| Frete ou total mudou | A mensagem com o valor novo | Aviso | "Confirmar" | "Confirmar" |
| Cartão em envio, visto do outro painel ou na volta | "Seu pagamento com cartão está sendo enviado. Aguarde a resposta." | Aviso | Nenhum | Nenhum |
| Sendo confirmado | "Seu pagamento está sendo confirmado. Não pague de novo."; no cartão criado no Mercado Pago e não gravado aqui, "Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes." ([o fluxo](../../03-arquitetura/fluxos/pedido-e-pagamento.md#o-que-o-initiate-devolve)) | Aviso | Nenhum | Nenhum |
| Pagamento anterior em andamento | "Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo." | Aviso | "Tentar de novo" | Nenhum; sem a tentativa indicada, o Brick pronto |
| Pagamento anterior em conferência | "Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página." | Aviso | Nenhum | Nenhum |
| Sem notícia, ou resposta perdida do "Pagar" | "Não conseguimos confirmar se o pagamento passou. Não pague de novo." | Aviso | "Conferir" no pagamento anterior e no "sendo confirmado" sem tentativa a esperar; na resposta perdida do Cartão, nenhum | "Conferir" |
| O "Conferir" não achou nada | "Não encontramos pagamento nesta compra. Você pode tentar de novo." | Erro | Não se aplica | O Brick de volta |
| Sem cobrança | "Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix." | Aviso | "Tentar de novo"; no código que saiu da tela, "Gerar novo código" | "Tentar de novo" |
| Tentativa anterior acabou sem cobrar | "O pagamento anterior não foi concluído. …", um texto por painel | Aviso | "Tentar de novo" | "Tentar de novo" |
| Código Pix sendo gerado nesta aba | Pix: "Gerando seu código Pix. …"; Cartão: "Seu código Pix ainda está sendo gerado. …" | Cartão: aviso | Nenhum | Nenhum |
| Código Pix sendo gerado noutra aba ou noutro clique | Pix: "Um código Pix desta compra ainda está sendo gerado. …"; Cartão: "Seu código Pix ainda está sendo gerado. …" | Aviso | "Tentar de novo" | O Brick pronto |
| Código venceu, na folga de 2 min | "Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes." | Aviso | "Gerar novo código" | O Brick (livre) |
| Código vencido, cancelado ou recusado | "Este código Pix venceu. Gere um novo para pagar.", "Este código Pix foi cancelado. Gere um novo para pagar." ou "O pagamento deste código Pix não foi aprovado. Gere um novo para pagar." | Erro | "Gerar novo código" | O Brick (livre) |
| Pix cuja referência a loja não conhece, sem código na tela, ou espera que acabou sem notícia | "Não foi possível conferir o pagamento. Tente de novo." | Erro | "Tentar de novo" | Não se aplica |
| A espera parou com o código Pix ainda válido | "Não conseguimos conferir o pagamento agora. Se você já pagou, não pague de novo." | Aviso | "Tentar de novo" | Não se aplica |
| A conta mudou neste navegador | "A conta mudou neste navegador. Se você já pagou, não pague de novo: entre na sua conta para ver o pedido." | Aviso | "Atualizar" | Não se aplica |
| Carrinho de outra conta (404 do plugin) | "Este carrinho não é o da sua conta. Atualize a página para continuar." | Erro | "Tentar de novo", como no `conta` (403) | O Brick pronto |
| Cartão recusado | A mensagem da categoria | Erro | Não se aplica | O Brick; depois de uma espera, "Tentar de novo" |
| Cartão pausado, também pela recusa que chega depois | "Por segurança, pausamos o pagamento com cartão …" (ou a que pede para conferir antes) | Erro | Gerar segue liberado | Nenhum; depois de 1 h, "Tentar o cartão de novo" |
| Cartão aprovado, a Confirmação abrindo | "Pagamento aprovado. Abrindo o seu pedido…" | Sucesso | O aviso do envio | Nenhum |
| Cartão em análise há mais de 48 h, na volta (liberado) | "Seu pagamento com cartão ainda está em análise no Mercado Pago. …", acima das formas | Aviso | O de sempre | O Brick |
| Desafio do banco | "Seu banco pediu uma confirmação desta compra. …" | Aviso | Gerar segue liberado | "Usar outro cartão" |
| Itens, ou carrinho já comprado | A mensagem do servidor | Erro | "Voltar ao carrinho" | "Voltar ao carrinho" |
| O resto | A mensagem do servidor; sem ela, "Não foi possível iniciar o pagamento. Tente de novo." | Erro | "Tentar de novo" | O Brick |

No Pix, a rede caída ao gerar o código mostra "Sem conexão. Confira a internet e tente de novo.", com "Tentar de novo": ali pode, porque o QR nunca foi visto e o servidor confere a tentativa anterior antes de cobrar.

#### Prazos da tela

Os do servidor (validade do Pix, espera, desafio, corte da tentativa) estão em [pedido e pagamento](../../03-arquitetura/fluxos/pedido-e-pagamento.md#prazos). Aqui, só os que a cliente sente:

| Prazo | Valor | O que acontece no fim | Onde |
| --- | --- | --- | --- |
| Script do Mercado Pago ou da Cloudflare | 30 s | Falha do carregamento | `SCRIPT_TIMEOUT_MS` em `src/components/Checkout/loadScript.ts` |
| Pergunta pelo Pix aberto, ao chegar | 20 s: o teto de 15 s da rota (`OPEN_PIX_CEILING_MS`) e a margem da rede | Não se sabe: "Não conseguimos conferir se há um código Pix aberto. Tente de novo em instantes." e "Tentar de novo" | `OPEN_PIX_WAIT_MS` em `src/lib/checkout/deadline.ts` |
| Envio sem resposta | 10 s | "Ainda processando. Não feche esta página." | `SLOW_SEND_MS` em `src/components/Checkout/paymentRefusal.ts` |
| Resposta do pagamento | 100 s | Resposta perdida | `PAYMENT_DEADLINE_MS` em `src/lib/checkout/deadline.ts` |
| Desafio visível do anti-robô | 5 min | A tentativa acaba com a mensagem do anti-robô | `INTERACTIVE_TIMEOUT_MS` em `src/components/Checkout/useTurnstile.ts` |
| Consulta do estado da compra e do pagamento anterior | A cada 5 s | | `WATCH_MS` em `src/components/Checkout/useStatusWatch.ts` e `src/components/Checkout/usePreviousWatch.ts` |
| Cada consulta do estado da compra, do pagamento anterior e do "Conferir" (B11) | 60 s: cabe com folga mais de uma leitura do Mercado Pago (até 21 s cada); passou, a tela pergunta de novo | Não se sabe: a espera segue, como sem conexão | `CHECKOUT_READ_WAIT_MS` em `src/lib/checkout/deadline.ts` |
| Código Pix sendo gerado | 90 s | A Confirmação | `GENERATING_WAIT_MS` em `src/components/Checkout/PixPanel.tsx` |
| Folga depois da validade do Pix | 2 min | "Gere um novo para pagar."; sem resposta, a conferência de novo | `PIX_EXPIRY_MARGIN_MS` em `src/lib/payment.ts` |
| A conferência de novo, depois da folga sem resposta (B15) | 30 s | Pago → a Confirmação; vencido ou "aguardando" → "Gere um novo para pagar."; sem resposta, de novo | `UNANSWERED_RECHECK_MS` em `src/lib/checkout/deadline.ts` |
| "Sendo confirmado", "em andamento" e pagamento anterior | 2 min 30 s | "Conferir" ou o que houve | `CONFIRMING_WAIT_MS` em `src/components/Checkout/paymentRefusal.ts` |
| "Conferir" da resposta perdida | 10 s sem achar, e nunca antes de 110 s do envio (o servidor cria a tentativa até 90 s da chegada) | "Não encontramos pagamento nesta compra." | `CHECK_WINDOW_MS` em `src/lib/checkout/deadline.ts` |
| Desafio do 3DS | 41 min | "Conferir" | `CHALLENGE_WAIT_MS` em `src/components/Checkout/CardPanel.tsx` |
| Cartão pausado | 1 h | "Tentar o cartão de novo" | `CARD_PAUSE_SECONDS` em `src/lib/checkout/cardMessages.ts` |
