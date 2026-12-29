# Tela: checkout

> Objetivo: o que vale em todas as telas do checkout e o mapa das regras de cada uma. · Ler antes de: mexer em qualquer tela de `/checkout`. · Fonte de verdade de: endereços, moldura, grade, guarda, resumo, dados entre as telas e foco do checkout.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

Código: `src/app/(app)/checkout/`, `src/components/Checkout/`, `src/lib/checkout/`. Desenho de partida (antigo): `docs/prototypes/checkout-entrega.html` e `docs/prototypes/checkout-pagamento.html`; em conflito vale este documento. O porquê do desenho: `docs/historico/superpowers/specs/2026-11-16-checkout-design.md`.

"Checkout N" é o título de mesmo número:

| Número | Assunto | Arquivo |
| --- | --- | --- |
| 1 a 6, 10 e 14 | Endereços, moldura, grade, guarda, estados, resumo, dados entre as telas e foco | este |
| 7 e 8 | Entrega e os anúncios dela | [checkout-entrega.md](checkout-entrega.md) |
| 9 | Pagamento (Pix, Cartão, recusas, prazos da tela) | [checkout-pagamento.md](checkout-pagamento.md) |
| 11 a 13 | Confirmação, espera pelo estado e limpeza do carrinho | [checkout-confirmacao.md](checkout-confirmacao.md) |

## Checkout

### Checkout 1: endereços

- `/checkout` → `/checkout/entrega`; `/checkout/pagamento`; `/checkout/confirmacao/<referência>` (o UUID da tentativa: não se adivinha).
- Abas "Entrega — Finalizar compra", "Pagamento — Finalizar compra" e "Pedido — Finalizar compra".
- Todas `noindex` e `Cache-Control: no-store` (`/checkout/:path*` em `next.config.ts`).

### Checkout 2: moldura

Mínima (Cabeçalho e rodapé 1), sem menu, busca nem mini-carrinho.

- **`CheckoutHeader`**, que não fica preso no topo:
  - logo: link para a home; na Confirmação, numa carga nova, pelo mesmo motivo do "Continuar comprando" (`CheckoutLogoLink`);
  - escudo `shieldCheck` + "Pagamento seguro pelo Mercado Pago" (no celular, só para o leitor; no lugar do "Ambiente 100% seguro" do protótipo);
  - "Voltar ao carrinho"; na Confirmação, em qualquer estado, "Continuar comprando" → `/shop`, numa carga nova, porque o carrinho pago pode ainda estar na memória (decisão do dono, 07/12/2026; `CheckoutBackLink`).
- **Etapas** (`CheckoutSteps`, `nav` "Etapas da compra"): Carrinho · Entrega · Pagamento.
  - Concluída: visto verde e link de volta; atual: círculo dourado e `aria-current="step"`; próxima: o número, sem link.
  - No celular, o nome da concluída fica só para o leitor e o link é o círculo, com alvo de 44 px.
  - A Confirmação não tem etapas.
- **`CheckoutFooter`** (a lei no checkout, P-1146):
  - os links das políticas do painel ("Links das políticas" no global `footer`: trocas e devoluções, arrependimento, privacidade). Página sem slug não vira link; sem nenhum, a lista some; na Confirmação, abrem numa carga nova, como o logo (`ConfirmationFreshLinks`);
  - como desistir da compra e como o dinheiro volta: "Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Para isso, use o “Desistir da compra” do pedido, em Meus pedidos, ou fale com a gente pelo e-mail ou telefone abaixo. Devolvemos todo o valor pago, com o frete, pelo mesmo meio de pagamento: no cartão, como estorno na fatura; no Pix, na conta que pagou." Texto do dono (D-0054, com a menção a Meus pedidos da D-0056); CDC, art. 49, e Decreto 7.962/2013, art. 5º. Como a desistência funciona: [desistir da compra](pedidos.md#desistir-da-compra-p-1185);
  - a linha legal do global `footer` (com os dados da empresa) e as formas em texto (Pix, Visa, Master, Elo; sem Boleto).
- Atrás das telas, o heptagrama `backdrop` (Ícones 6), decorativo.
- No Pagamento, a partir de `lg`, o rodapé começa abaixo da 1ª tela (a altura mínima da tela é a janela menos o cabeçalho e as etapas: o resumo que cresce quando o carrinho chega não move nada à vista), então a tela sempre rola um pouco até ele; sem JavaScript (só o aviso) não há altura mínima.
- A reserva de rolagem da loja (`scroll-padding-top` do `html`, a altura do cabeçalho preso) vale também aqui, onde o cabeçalho não é preso, de propósito: o salto por `#campo` para com o rótulo do campo à vista. No foco por script o Chrome centraliza o campo.
- As duas molduras (a da loja e a do checkout) vão no HTML de toda página e só uma aparece (`StoreChrome`). Aceito: a da loja pesa só cerca de 8 KB comprimidos no checkout; medir de novo com o menu real.

### Checkout 3: grade

Layout 5: `container-estreito`; abaixo de `lg`, 1 coluna com o resumo acima da tarefa; a partir de `lg`, tarefa + resumo (`grid-cols-tarefa-resumo`), o resumo preso ao rolar. O resumo vem antes no DOM também no computador (o Tab passa por ele, curto, e depois pela tarefa).

### Checkout 4: guarda de entrada

`useCheckoutGuard`. Antes das regras, a junção que a entrada não chegou a fazer: a conta que abre a etapa já logada, com um carrinho de convidado anotado antes do login (a página recarregou entre o login e a junção), vê o esqueleto enquanto a guarda junta, e a mesma página abre de novo, inteira, com o aviso da junção. Nada redireciona nesse meio-tempo. Só antes de a 1ª etapa da carga abrir: da Entrega ao Pagamento nada junta mais. Não deu para juntar: Checkout 5. A regra inteira: [carrinho](../../03-arquitetura/fluxos/carrinho.md#a-página-recarregou-entre-o-login-e-a-junção).

Antes de tudo, a sessão que acabou sem o "Sair": a página do checkout recarregada com o carrinho de uma conta ainda salvo no aparelho (a chave `cart` do plugin, sem o segredo que só o de convidado tem) e o servidor dizendo "visitante" (as leituras da conta que falharam todas não contam: a tela não afirma o que o servidor não disse, P-2463). O visitante não lê esse carrinho, e os itens seguem na conta: a Entrega mostra só o bloco da conta, com "A sua sessão terminou. Entre de novo para continuar a compra." no lugar da introdução (dito ao leitor de tela), sem o resumo e sem ir ao `/carrinho` vazio; o Pagamento vai à Entrega. Quem entra pelo bloco fica nele até a página abrir de novo. Não vale depois de um "Sair" nem para quem chega ao checkout por dentro da loja (`src/components/Checkout/endedSession.ts`).

Depois, confere nesta ordem:

1. **Carrinho já comprado**: sai do navegador e o `/carrinho` abre numa carga nova, com o aviso. Quem o tira é o vigia único da loja, e a guarda só mostra o esqueleto enquanto a página sai (se ela não sair em 30 s, o erro do carrinho, com "Tentar de novo", que recarrega a página). A regra inteira, com o que segura a saída no Pagamento: [carrinho já comprado](carrinho.md#carrinho-já-comprado).
2. **Carrinho vazio ou com linha que não pode ser paga** → `/carrinho` (que mostra o motivo na linha). Exceção: enquanto o Pagamento acompanha um pagamento, ou não se sabe se há Pix aberto (a pergunta em curso, ou o limite de perguntas), a variação que só perdeu uma opção no painel não tira ninguém da tela (`pixOpen` em `toCartLines`; decisão do dono, 24/12/2026). O comprado que o vigia não conseguiu tirar (o navegador não deixou apagar as chaves) mostra o erro do carrinho (item 1).
3. **No Pagamento, sem login** (a sessão ainda conferida: esqueleto) **ou com a Entrega incompleta** → Entrega.
4. **No Pagamento, sem o CPF em memória e sem Pix a reabrir** → Entrega, com o foco no CPF. Enquanto a pergunta do Pix corre, o esqueleto; se não dá para saber (limite de perguntas), a tela abre sem o CPF e não volta à Entrega ([Pagamento](checkout-pagamento.md)). Exceção às 4 regras: quem entra na conta pelo bloco da Entrega fica com as linhas de antes, sem redirecionamento, até a recarga (a junção esvazia o carrinho de convidado, e isso não pode mandá-la ao `/carrinho`).

As idas de 2 a 4 são por `router.replace`.

### Checkout 5: estados de Entrega e Pagamento

- Carregando: esqueleto com as caixas da tela pronta e "Carregando…" uma vez (nada pula quando ela chega; o esqueleto do resumo tem o teto do resumo pronto, a janela menos 40 px, e em tela baixa corta em vez de rolar).
- O carrinho não chegou: `CartLoadError` (Carrinho 3).
- O carrinho escolhido antes de entrar não foi para a conta, e ela não tem itens seus no aparelho: `CartJoinError`, "Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar." + "Tentar de novo" (marrom), dito ao leitor de tela, sem formulário, resumo nem bloco da conta, e nunca o carrinho vazio. Enquanto tenta de novo, a tela fica no lugar, com o botão ocupado (`aria-busy`) e o foco nele; o leitor ouve "Carregando…", e a falha que se repete é dita de novo. Com o aparelho já no carrinho da conta, com itens, a etapa abre, com o aviso de falha da junção ([carrinho](carrinho.md), "Entrou na conta com um carrinho de convidado").
- Pronto: a tela. Sem JavaScript: Formulários 7.

### Checkout 6: resumo do pedido

`CheckoutSummary`, nas duas telas.

- Conteúdo: as linhas, "Editar carrinho" (→ `/carrinho`), Subtotal, Entrega ("A escolher" → serviço e preço), "Desconto Pix − R$ X" só com o Pix marcado (o "−" vira "menos" para o leitor) e o Total (com o Pix, o do Pix), por `orderTotals`. Abaixo dele, pelo `Price` (Componentes 11): sem forma escolhida, a linha do Pix e as parcelas; com o Cartão, as parcelas.
- Abaixo de `lg`: o botão "Resumo do pedido (N itens) · R$ total" com `aria-expanded`, fechado ao chegar; com o ponteiro em cima, o fundo do botão `secondary` (`superficie-elevada`; o protótipo só trocava o cursor), e, aberto, a base reta (uma faixa em cima do painel).
- A partir de `lg`, a linha dourada do topo é do cartão: quando o resumo rola por dentro (Layout 5), ela fica no lugar, por cima do que rola.
- Mudou o Total: "Total: R$ …" uma vez, numa região educada (`ValueAnnouncer`, a mesma regra do Subtotal do carrinho: Carrinho 6), nunca o do frete salvo que a Entrega restaura ao abrir nem o do meio de uma cotação. O carrinho relido desmonta o resumo, que volta com a região vazia (e a peça também a esvazia se deixar de estar pronta: o mesmo Total dito de novo depois é ouvido).
- Enquanto o Pagamento acompanha um pagamento e o carrinho relido chega comprado (Checkout 4), o resumo, os totais e os valores dos painéis (o QR do Pix, as parcelas e o Cartão) ficam como estavam antes da compra (as linhas da guarda, `useCheckoutGuard`): o estoque que a própria compra baixou não muda nem anuncia nada. Fora dessa espera, valem as linhas de agora (Carrinho 4).

### Checkout 10: dados entre as telas

`CheckoutState`, montado no layout: os dados sobrevivem à troca de tela.

- **Estado**: o `sessionStorage['checkout']` (some ao fechar a aba) guarda tudo **menos o CPF**, que fica só em memória (some no F5: a guarda, Checkout 4).
- **Rascunho da Entrega** (`sessionStorage['checkout_entrega']`, `deliveryDraft.ts`): guarda a cada mudança o que a cliente digitou e ainda não enviou, **menos o CPF** e o e-mail (o da conta): voltar do carrinho ou dar F5 não perde nada.
  - Ele volta depois de hidratar e vence o estado (é o mais novo; o campo que ela apagou fica vazio).
  - O endereço dele é do CEP dele (a resposta desse CEP só preenche o campo vazio).
  - Se o carrinho cotou outro CEP depois do rascunho (ela voltou e trocou lá), vale o CEP novo do carrinho, como o frete escolhido lá: o CEP e o endereço do rascunho saem, o resto fica (o rascunho guarda o CEP do carrinho de quando foi gravado). O carrinho que cotou o mesmo CEP que ela digitou na Entrega não muda nada.
  - O frete marcado não entra no rascunho: continua vindo do estado, senão do carrinho (Checkout 7).
- **Entrega já enviada**: o CEP, o endereço e o frete vêm juntos do estado (o que ela enviou e conferiu), mesmo que o carrinho cote outro CEP depois: nunca um CEP de um lugar e o frete de outro. A rua que ela corrigiu fica. Com o mesmo CEP no carrinho, a forma de envio marcada é a última escolhida, lá ou aqui ([Entrega](checkout-entrega.md), "Forma de envio").
- O rascunho sai com o estado: na compra paga (`clear`, Checkout 13) e na saída da conta.
- **De uma conta só**: o estado (também o CPF em memória) e o rascunho guardam a conta que os digitou. Enquanto não se sabe a conta, a tela espera. Sem conta (a sessão venceu sem o "Sair"), nada aparece e nada se apaga: a mesma conta que entra de novo continua de onde parou. Outra conta que entra os apaga. Quando cada dado sai: [dados pessoais](../../03-arquitetura/dados-pessoais.md#no-aparelho-da-cliente).

### Checkout 14: foco

- O `h1` da etapa ("Entrega", "Pagamento"; só para o leitor, porque o protótipo não tem título à vista) recebe o foco ao chegar por navegação dentro do site ("Finalizar compra", "Continuar para o pagamento", "Alterar", o voltar do navegador, a guarda).
- A carga nova do documento deixa o foco no início (link direto, F5, voltar do navegador), menos a aberta por um link do próprio site, como o "Finalizar compra", que é um `<a>` por causa da CSP rígida (D-0053): pelo tipo da navegação (`navigate`) e pelo `referrer` da mesma origem, ela também leva o foco ao `h1` (`useStepHeadingFocus`).
- Um pedido de foco para a Entrega (o CPF, ou o que o servidor recusou ao pagar: a Cidade, a UF ou a forma de envio) vale mais que o `h1` só na Entrega: no Pagamento e na Confirmação o pedido que sobrou sem uso não vale, e o foco vai ao `h1`.
- Se a hidratação falhar (uma extensão mexeu no HTML), a carga nova também leva o foco ao `h1`: aceito. Sem anel à vista: Acessibilidade 2.
- Confirmação: o 1º estado é anunciado pela região viva, sem mexer no foco, salvo se o foco já estava no título (chegou do Pagamento); cada mudança de estado e o "Atualizar" levam o foco ao título.
- Recusa (Pix e Cartão): o foco vai à mensagem. Código gerado agora: o foco vai ao "Copiar código". Código que saiu com o foco no painel: "Gerar novo código".
