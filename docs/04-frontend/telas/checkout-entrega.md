# Tela: Entrega do checkout

> Objetivo: regras da tela de Entrega (`/checkout/entrega`). · Ler antes de: mexer no formulário, no CEP ou na forma de envio do checkout. · Fonte de verdade de: a tela de Entrega (Checkout 7 e 8).
> Conferido contra o código em: 2026-12-29, commit c524230.

O que vale em todas as telas (moldura, guarda, resumo, dados guardados, foco do título): [checkout](checkout.md). Código: `DeliveryStep` e `DeliveryForm` em `src/components/Checkout/`. Desenho de partida (antigo): `docs/prototypes/checkout-entrega.html`; em conflito vale este documento.

## Entrega

### Checkout 7: Entrega

Só compra quem tem conta (D-0036).

#### Sem login: o bloco da conta

- O resumo e, no lugar do formulário, o bloco da conta (`AccountGate`): "Para finalizar a compra, entre na sua conta ou crie uma. Seu carrinho continua o mesmo." e "Entrar", com "Criar conta" (com o código do e-mail) e "Esqueci minha senha" trocando no mesmo lugar, o foco no título (`h2`) da vista nova; o e-mail digitado numa vista segue para as outras.
- Entrou: o carrinho do aparelho vai para a conta (`useFinishSignIn`; menos na conta com o papel de admin, P-1737) e a Entrega abre de novo, numa carga nova, com o e-mail da conta.
- Enquanto a sessão é conferida, o esqueleto; o formulário nunca monta sem login.

#### Com login: o formulário

- Três cartões numerados: "Identificação" (E-mail, Nome completo, Celular / WhatsApp, CPF), "Endereço de entrega" e "Forma de envio". Embaixo, "Voltar ao carrinho" e o dourado "Continuar para o pagamento", com "Você ainda não será cobrado nesta etapa.".
- E-mail: sempre o da conta, só leitura ("É o e-mail da sua conta e não muda aqui."): o formulário só abre com login (D-0036), e não há caminho em que ele se digite aqui.
- O cartão do endereço abre com "Informe onde o pedido deve chegar."; "Você ainda não será cobrado nesta etapa." aparece uma vez só, ao lado do "Continuar".
- O que é obrigatório é dito ao leitor de tela: os campos obrigatórios levam `aria-required` (o Número, só sem o "Sem número"; os opcionais dizem "(opcional)" no rótulo), e o grupo das opções de envio também, com `aria-invalid` enquanto o erro da escolha está na tela.
- Nome completo: abre com o nome da conta, aberto para ela trocar; o que ela digitar ou apagar nesta compra vence o da conta. Nome e sobrenome, com 3 caracteres ou mais e ao menos uma letra em cada parte; senão, "Digite seu nome e sobrenome.". Com emoji, solto ou colado, "Digite o nome sem emoji." (D-0114): a etiqueta e a nota fiscal não o aceitam. Acima de 80 caracteres, "Use no máximo 80 caracteres.". É a mesma regra do cadastro e de "Minha conta" (`fullNameSchema` em `src/lib/nameRule.ts`).
- Quem vai receber (opcional): vai à etiqueta como o nome, e com emoji, solto ou colado, mostra a mesma "Digite o nome sem emoji." (D-0114); na lista de erros do topo, longe do campo, "Quem vai receber: digite o nome sem emoji." (`SUMMARY_TEXT` em `src/components/Checkout/DeliveryForm/deliveryFields.ts`).
- Celular / WhatsApp: 11 números, com o DDD e o 9 na frente; senão, "Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.". O "+55" e o zero da frente do DDD saem sozinhos de um número colado (`mobilePhoneSchema` e `nationalMobile` em `src/lib/brFields.ts`).
- CPF: 11 números com os dígitos de conferência certos; vazio, "Informe o CPF."; errado, "Informe um CPF válido (11 números)." (`cpfSchema` em `src/lib/brFields.ts`). Fica só na memória da página, nunca gravado no navegador.
- Os textos que o esqueleto da página repete ficam num lugar só (`deliveryCopy.ts`).

#### CEP e endereço

- CEP primeiro: "Comece pelo CEP" (já com o CEP do rascunho, senão o salvo do checkout, senão o do carrinho, `localStorage['frete']`), "Digite o CEP e buscamos o endereço." e "Não sei meu CEP" (busca dos Correios em nova aba, dito ao leitor).
- O endereço salvo abre sem o campo do CEP (a linha do lugar com "Trocar CEP") só quando o CEP que abriu a tela é válido. Se ela saiu no meio do "Trocar CEP" e o rascunho guardou o CEP pela metade ou vazio, o campo do CEP abre à vista, com o endereço, para ela terminar.
- O endereço na tela é do CEP que veio com ele (o do rascunho ou o do estado): a resposta desse CEP só preenche o campo vazio. Vale também quando o carrinho cotou outro CEP depois do envio e o rascunho voltou sem o CEP: a rua que ela corrigiu fica (`filledRef`).
- A resposta preenche rua, bairro, cidade e UF e mostra os outros campos (número, complemento, quem vai receber e ponto de referência; os 3 últimos são opcionais; os limites estão em `src/lib/checkout/contract.ts`). Outro CEP válido esvazia os 4 campos na hora, também os digitados à mão; o mesmo CEP nunca troca a rua e o bairro que ela digitou; e os outros campos nunca mudam; o CEP vira a linha do lugar com "Trocar CEP".
- A Cidade e a UF são as do CEP (D-0104). Quando ele as traz, ficam só de leitura, com o fundo da linha do lugar (a UF vira um campo de texto no lugar da lista, com o mesmo rótulo); seguem no Tab e no envio, e para mudar é "Trocar CEP" (`useCepAddress`).
  - A trava é do CEP, não da resposta na tela: a recotação que falha e o CEP incompleto não a abrem; outro CEP válido abre, até a resposta dele.
  - Valor que não passa no contrato (UF fora das 27, cidade vazia ou com mais de 80 caracteres) não trava: ninguém o corrigiria.
  - A cidade ou a UF que ela tinha (a guardada, ou a digitada com o ViaCEP fora) é trocada pela do CEP. Outra grafia da mesma cidade (acento, caixa, pontuação): em silêncio. Outra cidade ou outra UF: com o aviso "Confira o endereço antes de continuar.", até o próximo envio.
- Sem a cidade do CEP (ViaCEP fora, ou CEP que ele não conhece): Cidade e UF abertas. Depois da resposta, a UF é conferida pela faixa do CEP (`cepMismatch` em `src/lib/checkout/address.ts`, a mesma conferência do pagamento; a tabela está em `src/lib/checkout/cepState.ts`). O erro que entra ao sair da UF é dito ao leitor de tela como o dos outros campos, embora a frase more abaixo dos dois campos: "Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP." (com "do", "da" ou "do Distrito Federal", conforme o estado). A frase não cabe nos 90 px da UF: fica abaixo da Cidade e da UF, na largura dos dois, ligada à UF; no resumo de erros, vai inteira, sem o rótulo na frente. CEP fora da tabela: aceita. O erro é do CEP: outro CEP o tira, sem virar "Selecione.".
- O que não se vê sai do texto dos campos em silêncio, antes dos limites (colar do WhatsApp ou de uma planilha traz): quebra de linha e tabulação viram espaço; caracteres de controle e de formato (largura zero, direção do texto) saem (`contract.ts`).
- Depois de "Trocar CEP", o mesmo CEP colado por cima (ou preenchido pelo navegador) traz o endereço de volta, com o foco nele (só o CEP inteiro, com ou sem a máscara: a tecla que a máscara recusa não conta); sair do campo sem mexer não traz (aí quem mostra é o envio).
- A opção vazia da UF (a lista, quando o CEP veio sem a cidade) fica vazia na tela ("Selecione" não cabe nos 90 px do campo) e se chama "Selecione" para o leitor de tela (`aria-label`; conferido no Chrome).
- "Sem número" grava `S/N`; desmarcar devolve o número que estava digitado (um toque errado não obriga a digitar de novo).
- O CEP respondeu sem o endereço (ViaCEP fora, CEP que ele não conhece, ou a cotação fora do ar) e algum dos 4 campos está vazio: "Não conseguimos buscar o endereço deste CEP. Confira os números e preencha os campos abaixo." acima dos campos (cor de aviso, e uma vez na região viva), enquanto o CEP for esse. Com o endereço já preenchido (o salvo), o aviso não aparece.

#### Forma de envio

- A peça do carrinho (`ShippingOptions`, Carrinho 13), cotada com o CEP do endereço. Vem marcado, se estiver na cotação: com o mesmo CEP no carrinho e na tela, o serviço que o carrinho guardou (vale a última escolha, D-0106); senão o salvo do checkout; senão o do carrinho. O envio válido grava a escolha no `localStorage['frete']` quando o CEP guardado é o mesmo (`keepChosenService`): na volta ao carrinho, ela é a marcada. Com outro CEP guardado, nada muda lá.
- Sem CEP: "Preencha o CEP acima para ver as opções e os prazos.".
- A opção marcada some numa recotação do mesmo CEP (o carrinho mudou noutra aba, por exemplo): "Escolha uma opção de entrega." acima das opções (cor de aviso, e uma vez na região viva; a frase do carrinho, `CHOOSE_AGAIN` em `src/components/Shipping/messages.ts`), até ela escolher. No envio sem escolha fica só o erro da escolha, uma mensagem por vez.
- Sem cotação: o aviso no cartão, sempre com "Tentar de novo" (na falha, no limite de tentativas e em "Não entregamos neste CEP pelos Correios.", que pode ser só de agora), e "Continuar para o pagamento" `aria-disabled`, ligado ao aviso. A frase é a mesma na tela e no leitor (`unavailableOf`): no 429, "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.". Durante o "Tentar de novo", o aviso que estava na tela fica até a resposta.

#### Envio do formulário

- Válido: grava o estado (Checkout 10) e vai ao Pagamento.
- Com erro: resumo de erros no topo, com o foco (Formulários 4). O erro do limite de caracteres e o do emoji em "Quem vai receber" levam o rótulo do campo na frente, só no resumo ("Rua / Avenida: use no máximo 80 caracteres."; ao lado do campo fica o texto do contrato).
- Sem frete escolhido: "Escolha uma forma de envio." no cartão e no resumo.
  - Esse erro é do envio feito com um CEP válido, que a rota não recusou, e sem opção marcada: fica até haver escolha. Trocar o CEP depois de um envio com escolha, ou digitar o CEP depois de um envio sem ele, não o traz (e o CEP válido digitado tira o "Informe o CEP." do campo e do resumo).
  - O link dele no resumo leva ao 1º rádio; consultando (sem rádios), ao erro no cartão (focável enquanto está na tela).
- "Continuar" com a cotação ainda rodando e os campos certos: o envio espera a resposta (o botão mostra "Enviando…") e sai sozinho quando ela chega. Com o serviço marcado, vai ao Pagamento; sem ele, acusa a escolha. Mexer num campo, "Trocar CEP" ou "Voltar ao carrinho" durante a espera a cancelam. A resposta que troca a cidade ou a UF que ela tinha também a encerra sem enviar: o aviso de conferir o endereço fica, e o envio seguinte é dela. A espera é dita ao leitor de tela ("Enviando…", numa região viva: com o Enter num campo, o foco não está no botão). Erro de campo aparece na hora, sem esperar a cotação.
- Válido, mas com o endereço escondido ("Trocar CEP" sem CEP novo): não passa. O endereço aparece com o aviso "Confira o endereço antes de continuar." (cor de aviso, no cartão e uma vez na região viva), até o próximo envio ou outro "Trocar CEP".

#### A volta do Pagamento

O servidor recusou ao pagar e a tela volta à Entrega, com a mensagem dele no lugar a corrigir e o foco nela (uma vez; sem `role="alert"`: quem anuncia é o foco). O CEP grande não aparece: o CEP está certo.

- A tela abre com o que foi enviado, que é o que o servidor recusou: o rascunho mais novo, que ela não enviou, não entra.
- A recusa que chega depois de ela trocar o frete ou o endereço na Entrega não vale mais: nem mensagem, nem volta (`usePaymentAttempt`, a regra da P-1113). E o envio válido da Entrega descarta o pedido de foco que chegou com ela já aberta.

- **Cidade ou UF que não é a do CEP** (`endereco_cep`): a mensagem no campo que o servidor apontou (a Cidade; a UF, quando só o estado difere), com o foco nele. Fica no blur e no envio enquanto o CEP e o valor forem os mesmos (`refused`, lido pelo `resolver` de `deliveryFields.ts`). Sai quando ela corrige, com outro CEP (sem virar erro de campo vazio), ou quando a resposta do CEP traz a cidade: aí a tela corrige, trava, tira o erro e mostra "Confira o endereço antes de continuar.", sem mover o foco.
- **Forma de envio que sumiu ou não foi confirmada** (`frete_indisponivel`, `frete_nao_confirmado`): a mensagem no cartão "Forma de envio", acima das opções, desde o 1º desenho, com o foco. O serviço guardado não volta marcado: ela escolhe de novo. A mensagem sai quando ela escolhe (o foco que estava nela vai ao rádio marcado), quando outro CEP é cotado, quando o envio cobra a escolha ("Escolha uma forma de envio." toma o lugar), quando a cotação não traz o que escolher (o aviso do cartão toma o lugar e o foco) e quando ninguém acha o CEP (o foco vai ao CEP, com o erro dele) (`useShippingChoice`).

#### Foco da Entrega

Nunca no `body`:

- o resumo de erros ou o erro da escolha que some com o foco nele (a resposta da cotação chegou) → o CEP, se ela o recusou (ele volta com o erro); o rádio marcado, se trouxe o serviço; senão o "Continuar" (`useFocusLeave`);
- a linha do lugar que some com o foco em "Trocar CEP" (a recotação do mesmo CEP foi recusada) → o CEP, que voltou com o erro;
- a UF que troca de controle com o foco nela (a lista vira o campo só de leitura, ou o contrário) → o controle novo; na Cidade, que só muda de estado, o foco fica;
- o endereço à vista sem cotação possível continua à vista quando ela passa a ser possível, até a resposta do CEP;
- link do resumo para um campo que não aceita o foco: segue o `#` (Formulários 4);
- apertar um botão, link ou rótulo do formulário com o ponteiro não tira o foco do campo em que o cliente está (`keepFocusOnPress`, em `src/components/store/`, no `<form>`): o erro do blur mudaria a altura da tela, o controle sairia de baixo do ponteiro antes de soltar, e o clique se perderia. O campo é conferido quando o foco sai dele ou no envio, o clique segue normal e o teclado não muda. Apertar um campo de texto ou a lista da UF leva o foco, como sempre;
- a caixa "Sem número" desliga o Número: marcada com o ponteiro com o cursor nele, o foco vai à caixa;
- o CEP some com o foco nele → o 1º campo vazio do endereço, ou a caixa "Sem número";
- a resposta do "Tentar de novo" → o rádio marcado, senão o 1º rádio, senão o que sobrou;
- o rádio marcado some com o foco nele (a recotação o tirou) → o 1º rádio que ficou, senão o que sobrou;
- tentar enviar sem cotação (Enter, ou o botão travado) → o aviso do cartão;
- o aviso sem cotação que some com o foco nele ou no "Tentar de novo" (os itens mudaram e a recotação trouxe opções) → o rádio marcado, senão o "Continuar".

### Checkout 8: anúncios da Entrega

- "Carregando…" uma vez, pelo esqueleto da página (a 1ª cotação do CEP salvo não repete; outro CEP digitado antes dessa resposta já é espera do cliente, e é dita).
- A região educada das opções, a mesma do carrinho (Carrinho 13: "N opções de entrega para …" ou o erro, inclusive o CEP recusado).
- O resumo de erros, pelo foco (sem `role="alert"`).
- Os avisos dos cartões ("Confira o endereço antes de continuar.", o do CEP sem endereço e "Escolha uma opção de entrega."), cada um numa região educada que existe vazia desde que o formulário abre (Formulários 6) e esvazia na hora em que o aviso sai.
- O erro de um campo, ao sair dele (Formulários 2).
- O Total, pelo resumo (Checkout 6).
