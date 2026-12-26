# Navegadores antigos

> Objetivo: o que acontece com quem usa Safari de antes do 16.4 e o que a loja faz. · Ler antes de: mudar o alvo do build, o login ou o aviso de navegador antigo. · Fonte de verdade de: a medição do Safari 15.
> Conferido contra o código em: 2026-12-26, commit 0523b6d1.

**Decisão do dono (26/12/2026, D-0095): a loja não atende o Safari de antes do 16.4 e mostra uma faixa de aviso a esses aparelhos.** A faixa ainda não existe: entra antes da etapa 12 (P-2436). Nada foi mudado na loja: abaixo está a medição.

Quem: iPhone parado no iOS 15 (6s, 7, SE de 1ª geração) e Mac sem atualizar. No iPhone, o Chrome e os outros navegadores usam o mesmo motor do Safari. Quantas clientes são: não se sabe.

## O que foi medido

Loja em modo de produção, banco de teste, 26/12/2026. Foi simulação: um Chromium sem o cabeçalho, sem as funções e sem os arquivos que o Safari 15.6 não lê. Falta um aparelho de verdade. O percurso para na escolha entre Pix e cartão: nenhum pagamento foi feito.

| A cliente | Hoje, só sem o cabeçalho | Hoje, Safari 15.6 inteiro | Com os 2 consertos |
| --- | --- | --- | --- |
| Vê as páginas | Sim | Sim | Sim |
| Põe no carrinho | Sim | **Não**: o botão não responde | Sim |
| Entra na conta | **Não**: a senha é aceita e a tela continua em "Entrar", sem aviso | **Não**: o botão não responde | Sim |
| Vê o carrinho depois de entrar | **Vazio**: os itens foram para a conta, que a loja não reconhece | — | Sim |
| Chega à escolha Pix ou cartão | **Não** | **Não** | Sim |
| Vê a Confirmação da compra dela | **Não**: vai a "Entrar" | **Não** | Sim |

## Por que falha

1. **O script da loja não carrega.** O Next 16 gera para o Safari 16.4 em diante. Um arquivo dele, pedido por toda página, usa `static {}`, que o Safari 15 não lê: nada na página responde.
2. **O login não vale.** O Payload só aceita o cookie num `GET` que diga de onde veio (`Origin` ou `Sec-Fetch-Site`). O Safari manda o segundo só a partir do 16.4.

## O resto da loja no Safari 15

- **Tailwind 4:** pede Safari 16.4. O 15.4 a 15.8 lê as camadas e os tamanhos de tela; faltam `@property` e `color-mix`, que têm reserva em parte. Aparência não medida. Do 15.0 ao 15.3, sem `@layer`, a página perde o estilo: a cliente precisa atualizar para o 15.8.
- **Formulário do Mercado Pago:** o SDK diz aceitar Safari 14 no computador e 13.3 no celular; a documentação do formulário do cartão não diz versão. Os scripts dos dois, baixados em 26/12/2026, não têm a sintaxe que o Safari 15.6 não lê. Digitar o cartão e pagar: não medido.
- **Turnstile:** a Cloudflare não garante sistema com mais de 5 anos, e o iOS 15 é de 2021. Sem ele, não sai nem Pix nem cartão. O script dele também se lê; se a conferência passa: não medido.
- **Painel:** o editor de texto usa outra sintaxe que o Safari 15 não lê. É só do dono.

## Os consertos possíveis (não adotados, D-0095)

1. **Construir para o Safari 15.6:** a linha `browserslist` no `package.json`. Medido só pela variável de ambiente: o `static {}` some, e o JavaScript comprimido cresce 0,5%.
2. **Login:** aceitar o cookie quando o pedido vem sem os 2 cabeçalhos, num lugar só (uma estratégia de login do Payload, umas 15 linhas). Não enfraquece a proteção:
   - O cookie é `SameSite=Lax`: o navegador não o manda a pedido escondido de outro site.
   - Um `POST` de navegador leva sempre a `Origin`, que segue conferida.
   - O link clicado em outro site leva o cookie, como já acontece hoje nos navegadores novos. Por isso a condição, que já vale hoje: nenhum `GET` da loja muda dado da conta. O conserto leva um teste que a cobre.
   - Medido com o conserto simulado, no Chromium: 5 tentativas escondidas a partir de outro site (`fetch`, imagem, moldura, formulário e `POST`), e nenhuma levou o cookie. No Safari 15, não medido.

Um sem o outro não resolve. Antes de dizer que atende: um iPhone com iOS 15 até o fim da compra, por Pix e por cartão.

## A faixa de aviso (a fazer)

O jeito previsto: uma faixa no topo, já no HTML e escondida, que um script curto, em sintaxe antiga, mostra quando o aparelho é iOS ou Safari de antes do 16.4. Funciona mesmo com o resto do script parado. A frase ainda não foi aprovada: o dono a vê antes.
