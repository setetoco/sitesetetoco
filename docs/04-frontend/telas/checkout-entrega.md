# Tela: Entrega do checkout

> Objetivo: regras da tela de Entrega (`/checkout/entrega`). · Ler antes de: mexer no formulário, no CEP ou na forma de envio do checkout. · Fonte de verdade de: a tela de Entrega (Checkout 7 e 8).
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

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
- E-mail: o da conta, só leitura ("É o e-mail da sua conta e não muda aqui.").
- Nome completo: abre com o nome da conta, aberto para ela trocar; o que ela digitar ou apagar nesta compra vence o da conta. Nome e sobrenome, com 3 caracteres ou mais e ao menos uma letra em cada parte; senão, "Digite seu nome e sobrenome.". Acima de 80 caracteres, "Use no máximo 80 caracteres.". É a mesma regra do cadastro e de "Minha conta" (`fullNameSchema` em `src/lib/nameRule.ts`).
- Celular / WhatsApp: 11 números, com o DDD e o 9 na frente; senão, "Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.". O "+55" e o zero da frente do DDD saem sozinhos de um número colado (`mobilePhoneSchema` e `nationalMobile` em `src/lib/brFields.ts`).
- CPF: 11 números com os dígitos de conferência certos; vazio, "Informe o CPF."; errado, "Informe um CPF válido (11 números)." (`cpfSchema` em `src/lib/brFields.ts`). Fica só na memória da página, nunca gravado no navegador.
- Os textos que o esqueleto da página repete ficam num lugar só (`deliveryCopy.ts`).

#### CEP e endereço

- CEP primeiro: "Comece pelo CEP" (já com o CEP do rascunho, senão o salvo do checkout, senão o do carrinho, `localStorage['frete']`), "Digite o CEP e buscamos o endereço." e "Não sei meu CEP" (busca dos Correios em nova aba, dito ao leitor).
- A resposta preenche rua, bairro, cidade e UF (editáveis) e mostra os outros campos (número, complemento, quem vai receber e ponto de referência; os 3 últimos são opcionais; os limites estão em `src/lib/checkout/contract.ts`). Outro CEP válido esvazia os 4 campos na hora, também os digitados à mão; o mesmo CEP nunca troca o que ela digitou; e os outros campos nunca mudam; o CEP vira a linha do lugar com "Trocar CEP".
- Depois de "Trocar CEP", o mesmo CEP colado por cima (ou preenchido pelo navegador) traz o endereço de volta, com o foco nele (só o CEP inteiro, com ou sem a máscara: a tecla que a máscara recusa não conta); sair do campo sem mexer não traz (aí quem mostra é o envio).
- A opção vazia da UF fica vazia na tela ("Selecione" não cabe nos 90 px do campo) e se chama "Selecione" para o leitor de tela (`aria-label`; conferido no Chrome).
- "Sem número" grava `S/N`.

#### Forma de envio

- A peça do carrinho (`ShippingOptions`, Carrinho 13), cotada com o CEP do endereço; vem marcado o serviço salvo do checkout, senão o do carrinho, se estiver na cotação.
- Sem CEP: "Preencha o CEP acima para ver as opções e os prazos.".
- Sem cotação: o aviso no cartão ("Tentar de novo" quando a rota falhou) e "Continuar para o pagamento" `aria-disabled`, ligado ao aviso.

#### Envio do formulário

- Válido: grava o estado (Checkout 10) e vai ao Pagamento.
- Com erro: resumo de erros no topo, com o foco (Formulários 4). O erro do limite de caracteres leva o rótulo do campo na frente, só no resumo ("Rua / Avenida: use no máximo 80 caracteres."; ao lado do campo fica o texto do contrato).
- Sem frete escolhido: "Escolha uma forma de envio." no cartão e no resumo.
  - Esse erro é do envio feito com um CEP válido, que a rota não recusou, e sem opção marcada: fica até haver escolha. Trocar o CEP depois de um envio com escolha, ou digitar o CEP depois de um envio sem ele, não o traz (e o CEP válido digitado tira o "Informe o CEP." do campo e do resumo).
  - O link dele no resumo leva ao 1º rádio; consultando (sem rádios), ao erro no cartão (focável enquanto está na tela).
- Válido, mas com o endereço escondido ("Trocar CEP" sem CEP novo): não passa. O endereço aparece com o aviso "Confira o endereço antes de continuar." (cor de aviso, no cartão e uma vez na região viva), até o próximo envio ou outro "Trocar CEP".

#### Foco da Entrega

Nunca no `body`:

- o resumo de erros ou o erro da escolha que some com o foco nele (a resposta da cotação chegou) → o CEP, se ela o recusou (ele volta com o erro); o rádio marcado, se trouxe o serviço; senão o "Continuar" (`useFocusLeave`);
- a linha do lugar que some com o foco em "Trocar CEP" (a recotação do mesmo CEP foi recusada) → o CEP, que voltou com o erro;
- o endereço à vista sem cotação possível continua à vista quando ela passa a ser possível, até a resposta do CEP;
- link do resumo para um campo que não aceita o foco: segue o `#` (Formulários 4);
- apertar um botão, link ou rótulo do formulário com o ponteiro não tira o foco do campo em que o cliente está (`keepFocusOnPress`, em `src/components/store/`, no `<form>`): o erro do blur mudaria a altura da tela, o controle sairia de baixo do ponteiro antes de soltar, e o clique se perderia. O campo é conferido quando o foco sai dele ou no envio, o clique segue normal e o teclado não muda. Apertar um campo de texto ou a lista da UF leva o foco, como sempre;
- a caixa "Sem número" desliga o Número: marcada com o ponteiro com o cursor nele, o foco vai à caixa;
- o CEP some com o foco nele → o 1º campo vazio do endereço, ou a caixa "Sem número";
- a resposta do "Tentar de novo" → o rádio marcado, senão o 1º rádio, senão o que sobrou;
- tentar enviar sem cotação (Enter, ou o botão travado) → o aviso do cartão.

### Checkout 8: anúncios da Entrega

- "Carregando…" uma vez, pelo esqueleto da página (a 1ª cotação do CEP salvo não repete; outro CEP digitado antes dessa resposta já é espera do cliente, e é dita).
- A região educada das opções, a mesma do carrinho (Carrinho 13: "N opções de entrega para …" ou o erro, inclusive o CEP recusado).
- O resumo de erros, pelo foco (sem `role="alert"`).
- O Total, pelo resumo (Checkout 6).
