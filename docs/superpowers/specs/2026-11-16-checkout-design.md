# Etapa 11 — Checkout completo: desenho

Data: 16/11/2026. Escopo 24 (carrinho, frete, checkout, pagamento e criação de pedido). Protótipos: `docs/prototypes/checkout-entrega.html` e `docs/prototypes/checkout-pagamento.html` (visual **igual ou melhor**; WCAG 2.2 AA vale mais que o protótipo). Regras de tela e texto: `docs/design.md`. Base no servidor: `src/payments/mercadopago/` (etapa 5) e `src/lib/shipping/` (etapa 10).

## Intenção

O cliente sai do `/carrinho` e termina a compra em duas telas, sem conta: **Entrega** (quem é, para onde vai, como vai) e **Pagamento** (Pix com 5% de desconto nos produtos ou cartão em até 3x sem juros). O valor cobrado é sempre recalculado no servidor (produtos, frete e desconto), o pedido continua nascendo só no webhook e o cliente vê, sem mentira, em que pé está a compra. É a peça que faltava para a 1ª venda.

## Decisões do dono

1. (16/11/2026) **Campos seguros do Mercado Pago com o visual da loja** (Secure Fields do SDK JS v2, "Core Methods"): número, validade e CVV em iframes do Mercado Pago dentro do nosso formulário; o resto é nosso. Substitui o "Payment Brick + Status Screen Brick" do `docs/stack.md`.
2. (16/11/2026) Fluxo aprovado: `/carrinho` → Entrega → Pagamento → Confirmação; compra sem conta (login é a etapa 13).
3. (03/11/2026, etapa 5) Pix com 5% de desconto, código vale **60 min** (`PAYMENT.pixExpirationMinutes`); cartão até **3x sem juros**; **boleto só depois da 1ª venda**. Desconto e parcelas seguem provisórios até a etapa 24.
4. (13/11/2026, etapa 10) **Desconto do Pix só nos produtos**; parcelas sobre o total com frete; frete só Correios (PAC/SEDEX).
5. (16/11/2026) **CPF do titular do cartão** como campo próprio no painel do cartão, já preenchido com o CPF da Entrega (editável: cartão de outra pessoa). Desvio consciente do protótipo, que não tem o campo.
6. (16/11/2026) Textos sem promessa falsa: sai "Boleto", "código vale 30 minutos", "Pedido reservado", "E-mail confirmado" e "Ambiente 100% seguro" do protótipo.

## Metas

1. `/checkout/entrega` fiel a `checkout-entrega.html`: Identificação (e-mail, nome completo, celular, CPF), Endereço pelo CEP (ViaCEP preenche; campos editáveis), Forma de envio (rádios PAC/SEDEX da cotação), resumo do pedido ao lado (recolhível no celular), "Continuar para o pagamento".
2. `/checkout/pagamento` fiel a `checkout-pagamento.html`: bloco "Entrega para …" com "Alterar", escolha Pix × Cartão, painel do Pix (gerar código, QR, copiar, validade, espera automática), painel do cartão (campos seguros, nome impresso, CPF do titular, parcelas), resumo com "Desconto Pix" quando o Pix está escolhido.
3. Confirmação `/checkout/confirmacao/<referência>`: estados "confirmando", "pago" (com o nº do pedido), "em análise", "recusado", "expirado"; o carrinho comprado sai do navegador.
4. Servidor: frete recotado e cobrado; Pix desconta só os produtos; endereço, frete e contato gravados na transação e copiados para o pedido; Turnstile conferido antes de criar o pagamento; identificação do aparelho e dados do pagador enviados ao Mercado Pago; reabrir o Pix pendente válido; estado da compra consultável pela referência.
5. Provas: `test:int` (regras do servidor e telas), `test:e2e` (as três telas, sem rede), `test:net` (pagamento real no sandbox com frete), axe/toque/320 px nas telas novas.

## Fora (não construir)

- Boleto, cupom, frete grátis, retirada, motoboy, salvar cartão, 1-clique, conta/login no checkout (etapa 13), e-mails de pedido (etapa 12), estorno (etapa 15), limite por IP (etapa 17), Política de privacidade e LGPD completas (etapa 21), 3-D Secure (anotar; ver "Escolhas minhas" 6).
- Etiqueta e rastreio pelo site (etapa 14; a etiqueta é comprada à mão no Melhor Envio).

## Antimetas (falha mesmo funcionando)

- Número, validade ou CVV do cartão passando pelo nosso servidor, banco ou log (só o token).
- Valor vindo do navegador; frete ou total que muda entre a tela e a cobrança **sem aviso**.
- Promessa que a loja não cumpre: "pedido reservado", "você vai receber um e-mail", "e-mail confirmado", "100% seguro", prazo inventado.
- Opção marcada contra o cliente (ex.: aceite de newsletter); o frete escolhido no carrinho pode vir marcado (foi escolha dele).
- Dado de outro cliente visível por um endereço adivinhável (nº do pedido em sequência).
- Cobrança em dobro (clique duplo, voltar e pagar de novo, Pix velho pago depois de um novo).
- Checkout travado sem saída: toda falha diz o que fazer e deixa tentar de novo.
- Dado pessoal (CPF, e-mail, telefone, endereço) em log do servidor ou em mensagem de erro; CPF guardado no navegador.
- O cartão quebrar o Pix (ou o contrário): um falhando, o outro continua funcionando.

## Abordagens consideradas (cartão)

1. **Campos seguros (escolhida pelo dono):** visual da loja quase idêntico ao protótipo (o `style` dos campos aceita fonte, cor, tamanho, `padding`, `placeholderColor`; `customFonts` por URL; `srLabel`/`ariaRequired` para leitor de tela). Mais trabalho nosso: bandeira, parcelas, validação e mensagens. Fora do escopo PCI do site (o número nunca toca nosso código).
2. Payment Brick: o Mercado Pago desenha Pix e cartão; só cores e cantos mudam; longe do protótipo.
3. Brick só no cartão + Pix nosso: meio-termo, o cartão com a cara do Mercado Pago.

## Como funciona

### Servidor

1. **Entrada do `initiatePayment`** (`src/payments/mercadopago/initiatePayment.ts`, Zod com mensagens em pt-BR) ganha: `contato` (nome completo, celular com DDD), `entrega` (CEP, rua, número ou "S/N", complemento, bairro, cidade, UF da lista das 27, destinatário opcional, referência opcional), `frete` (`servico` de `SHIPPING_SERVICES` + `valorVisto` em centavos), `deviceId` e `turnstileToken`; no cartão, também o CPF do titular. O e-mail segue em `customerEmail` e o CPF do comprador em `payer.cpf` (vai para o contato e a nota fiscal). Ao Mercado Pago, `payer.identification` leva o CPF do **titular** no cartão e o do comprador no Pix. Limites de tamanho em todo texto.
   - **Ordem das conferências** (a mais barata e a que não mexe em nada primeiro): entrada (Zod) → Turnstile → carrinho, estoque e preços do banco (`cartCharge`) → frete recotado → cancelar o Pix antigo (item 8) → criar o pagamento. Assim um frete indisponível ou um robô nunca cancelam o Pix que o cliente ainda pode pagar.
2. **Turnstile** primeiro: `siteverify` da Cloudflare com o token (e o IP do pedido); falhou → 403 "Não conseguimos confirmar que você não é um robô. Tente de novo." sem chamar o Mercado Pago. Chaves por variável (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`), validadas na subida; dev e testes com as chaves de teste públicas da Cloudflare; produção na etapa 24.
3. **Frete recotado:** `quoteCart` (`src/lib/shipping/quote.ts`) com o CEP do endereço e os itens do carrinho do banco; o serviço pedido tem de estar entre as opções. Sumiu → 409 `frete_indisponivel` ("Esta forma de envio não está mais disponível para o seu CEP. Escolha outra."). Valor diferente de `valorVisto` → 409 `frete_mudou` com o valor novo; a tela mostra o novo total e pede para confirmar de novo. Os itens cotados têm de ser **todos** os itens cobrados (pendências (a) e (c) da etapa 10): linha que o servidor não vende → 409 com o motivo e volta ao carrinho. Unificar a soma por `stockKeyOf` e as leituras públicas com `carrinho/estoque` (pendência (d)).
4. **Valor:** `cartCharge` + frete → `orderTotals(subtotal, frete)` (`src/lib/payment.ts`): Pix = produtos com desconto + frete cheio; cartão = total com frete, parcelas por `installmentPlan(totalCents)`. O `chargeFor` (`amount.ts`) deixa de aplicar `pixPrice` ao total inteiro.
5. **Mercado Pago:** `payer` com `first_name`/`last_name` (do nome completo) e telefone; `additional_info.payer` e `additional_info.shipments.receiver_address`; `additional_info.items` como hoje; o frete como item próprio ou `shipping_amount` (o construtor confere na referência qual soma no total sem duplicar); cabeçalho de sessão do aparelho (`X-meli-session-id`, do `MP_DEVICE_SESSION_ID` que o script de segurança do Mercado Pago cria no navegador; o construtor confere na referência como carregá-lo). Cartão: `token`, `payment_method_id`, `issuer_id`, `installments` como hoje.
6. **Transação** (`transactions`, campos da loja além do plugin): `shippingAddress` (endereço completo + destinatário + referência), `shipping` (serviço, centavos, prazo mín./máx. em dias úteis) e `contact` (nome, celular). O webhook (`settle.ts`) copia endereço, frete e contato para o pedido (`orders.shippingAddress` do plugin + campos da loja). Admin só leitura nesses campos.
7. **Estado da compra:** `GET /checkout/estado?ref=<referência>` (rota da loja, fora de `/api`, `no-store`): `{ estado: 'aguardando' | 'pago' | 'em_analise' | 'recusado' | 'expirado' | 'cancelado', pedido?: número, pix?: { qrCode, qrCodeBase64, expiraEm } }` — só o necessário, sem CPF, e-mail ou endereço. A referência é o UUID já gravado (`transactions.mercadopago.reference`): não se adivinha. Pix pendente sem webhook há mais de alguns segundos: o servidor pode ler o pagamento no Mercado Pago pelo caminho que já existe (`getPayment` + aplicar como o webhook), no máximo 1 vez a cada 10 s por referência.
8. **Reabrir ou cancelar o Pix:** ao abrir `/checkout/pagamento`, se o carrinho tem transação Pix pendente, dentro da validade e com os **mesmos itens, o mesmo frete e o mesmo endereço e contato**, a tela mostra o mesmo código (sem criar outro e sem pedir o CPF de novo). Qualquer diferença, ou nova tentativa (outro Pix ou cartão): antes de criar o pagamento novo, o servidor **cancela o Pix antigo no Mercado Pago** (`PUT /v1/payments/{id}` com `status: cancelled`, método novo no cliente de `src/payments/mercadopago/client.ts`) e só então segue a reconciliação da etapa 5. Cancelamento recusado porque o Pix já foi pago → aplicar como o webhook (vira pedido) e responder 409 "já comprado"; cancelamento que falha por rede ou erro do Mercado Pago → 503 "Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes." sem criar o novo (nunca dois Pix pagáveis ao mesmo tempo). O "pagamento em dobro — reembolsar" da etapa 5 continua como última rede (corrida entre o pagamento e o cancelamento).
9. **Endereço coerente:** quando o ViaCEP conhece o CEP, o servidor confere que a UF (e a cidade, sem acento e sem caixa) batem com ele; não bate → 400 no campo ("A cidade e o estado não batem com o CEP. Confira."), porque a etiqueta dos Correios sairia errada. ViaCEP fora do ar ou CEP novo que ele não conhece → aceita o que o cliente digitou.
10. **Erros do `initiatePayment`:** o plugin responde 200 com `{ error: true, status, message }` em erro esperado (`docs/stack.md`, Pendências 1): a tela lê o corpo, nunca só o `response.ok`.

### Telas

11. **Moldura do checkout** (`/checkout/*`): cabeçalho mínimo como o protótipo (logo da marca, "Voltar ao carrinho", "Pagamento seguro pelo Mercado Pago" com o ícone de escudo), etapas "Carrinho ✓ · Entrega · Pagamento" (`nav` com `aria-current="step"`), rodapé mínimo com a linha legal do global `footer` e os selos Pix/Visa/Master/Elo (sem Boleto). Sem menu, busca nem mini-carrinho. `/checkout` → `/checkout/entrega`. Todas as páginas `noindex` e sem cache. Cada tela tem título próprio ("Entrega — Finalizar compra", "Pagamento — …", "Pedido confirmado — …") e, ao trocar de tela, o foco vai ao título da tela. Carrinho vazio, comprado ou com linha indisponível/acima do estoque → volta ao `/carrinho` (que já mostra o motivo).
12. **Resumo do pedido** (as duas telas): linhas com miniatura, nome, variação, quantidade e preço; "Editar carrinho" (link para `/carrinho`); Subtotal; Entrega ("A escolher" → serviço + preço); "Desconto Pix − R$ X" só com o Pix escolhido; Total; parcelas. Valores pela mesma regra (`orderTotals`, `Price`). No celular, botão "Resumo do pedido (N itens) · R$ total" com `aria-expanded`, fechado por padrão.
13. **Entrega:** campos pelo `Field`/`BrField` da loja (react-hook-form + Zod, `mode: 'onBlur'`), com `autocomplete` (`email`, `name`, `tel-national`, `postal-code`, `address-line1`, `address-line2`, `address-level2`, `address-level1`) e teclado certo. CEP já preenchido com o do carrinho (`localStorage['frete']`); ViaCEP preenche rua/bairro/cidade/UF (editáveis; fora do ar → preencher à mão); "Trocar CEP"; "Não sei meu CEP" abre a busca dos Correios em nova aba (dito no link); "Sem número" grava "S/N". Forma de envio pela mesma peça da etapa 10 (rádios, etiquetas, prazo, "chega até"), cotada com o CEP do endereço (trocar o CEP recota; escolha que some cai, como no carrinho); o serviço escolhido no carrinho vem marcado se ainda estiver na cotação. Sem cotação (Melhor Envio fora) não dá para continuar: a mensagem da etapa 10 com "Tentar de novo". Enviar com erro → resumo de erros no topo com foco e links para os campos (`docs/design.md`, Formulários 4).
14. **Dados entre as telas:** num estado do checkout que sobrevive à troca de tela; no `sessionStorage` (some ao fechar a aba) vai tudo **menos o CPF**. Ao abrir o Pagamento, a ordem é: (1) Pix pendente que pode ser reaberto (item 8 do Servidor) → mostra o código, sem pedir nada; (2) sem o CPF em memória → volta à Entrega com o resto preenchido e o foco no CPF.
15. **Pagamento:** "Entrega para <nome> · <endereço> · <serviço> — <prazo>" com "Alterar" (volta à Entrega). Escolha da forma (`radiogroup`, nenhuma marcada ao chegar): **Pix** (5% de desconto nos produtos; "Gerar código Pix" → QR com texto alternativo, "Copiar código" com confirmação anunciada, "Vale até HH:MM", espera automática pelo estado da compra a cada ~5 s, pausada com a aba escondida; expirado → "Gerar novo código"; no celular, "Copiar código" vem antes do QR (a pessoa paga no mesmo aparelho), no computador o QR vem antes; se o navegador bloquear a área de transferência, o código fica num campo só de leitura já selecionado; a validade não é anunciada a cada minuto, só quando o código vence) e **Cartão** (campos seguros: número, validade, CVV; nome impresso e **CPF do titular** (`BrField`, já com o CPF da Entrega, ajuda "Se o cartão for de outra pessoa, use o CPF dela.") nossos; bandeira pelo BIN `getPaymentMethods`; parcelas: só as contagens permitidas por `installmentPlan` **e** que o `getInstallments` do Mercado Pago devolve com juro zero (`installment_rate` 0) para aquele cartão e valor; se 2x/3x vierem com juro (conta sem o parcelamento sem juros ligado), a tela oferece só 1x, sem mentir "sem juros" e sem mostrar juro; `getInstallments` fora do ar → só 1x; "Pagar R$ X" dourado). Botões com `aria-disabled` durante o envio (clique duplo não cobra 2×: a idempotência da etapa 5 continua). Turnstile invisível na tela, token **novo a cada tentativa** (o da Cloudflare vale uma vez e por 5 min), pedido no clique de pagar. Cliente logado (etapa 13 ainda não tem tela, mas o admin pode comprar): e-mail da conta, campo travado.
   - **Falhas de carga:** o SDK do Mercado Pago não carregou (rede, bloqueador) → o painel do cartão diz "Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo." e o Pix continua; o script de segurança (identificação do aparelho) não carregou → paga sem ele (nunca bloqueia); o Turnstile não carregou → a mensagem do item 2 do Servidor.
16. **Respostas do cartão:** aprovado → Confirmação; `in_process`/`pending` → Confirmação "em análise"; recusado → mensagem por `status_detail` em pt-BR (dados errados, saldo/limite, recusado pelo banco, ligar para o banco, cartão desabilitado, valor acima do permitido, duplicado, genérico), na própria tela, com foco nela e o formulário pronto para tentar de novo (outro cartão ou Pix).
17. **Confirmação:** "Confirmando seu pagamento…" (estado `aguardando` com pagamento aprovado e pedido ainda não criado) → "Pedido nº N confirmado" (itens, total pago, forma, "Entrega para <primeiro nome> — <cidade/UF>", prazo "N a M dias úteis após a confirmação" e "chega até" pela mesma regra da etapa 10); "Pagamento em análise" (o que acontece e em quanto tempo, sem inventar); recusado/expirado/cancelado → volta ao Pagamento com o motivo. Sem e-mail prometido (até a etapa 12, "Anote o número do pedido para falar com a loja."); "Voltar à loja". A espera automática para quando o estado é final, com a aba escondida e depois de alguns minutos sem mudança (com "Atualizar" à mão). Ao ver "pago" ou "em análise", o carrinho comprado sai **só do navegador** (pelo provider do plugin, para o estado em memória não regravar as chaves `cart`/`cart_secret`; o construtor confere se o `clearCart` do plugin mexe no carrinho do servidor e, se mexer, limpa só o estado local; o carrinho no banco fica, marcado como comprado) e o `sessionStorage` do checkout é limpo.
18. **Sem JavaScript:** o checkout exige JavaScript como o carrinho (exceção de `docs/design.md`, Formulários 7): cada tela diz "Ative o JavaScript para finalizar a compra.".

## Textos (decididos aqui; o dono pode rever)

- Topo: "Pagamento seguro pelo Mercado Pago" (no lugar de "Ambiente 100% seguro").
- Identificação: "Usamos o e-mail para confirmar a compra e acompanhar o pedido." (sem "E-mail confirmado"); celular: "Para a transportadora falar com você, se precisar."; CPF: "Obrigatório para emissão da nota fiscal."
- Endereço: "Informe onde o pedido deve chegar. Nada é cobrado nesta etapa."; erros do protótipo ("Digite a rua.", "Obrigatório.", "Digite o bairro.", "Digite a cidade.", "Selecione.") e os do `BrField`.
- Forma de envio: "Todas as opções incluem código de rastreio." (verdade para PAC e SEDEX).
- Pix: "Este código vale por 60 minutos." (sem "Pedido reservado enquanto isso").
- Cartão: "Processado pelo Mercado Pago — não guardamos seu cartão." (verdade: só o token); "CPF do titular do cartão" com a ajuda "Se o cartão for de outra pessoa, use o CPF dela.".
- Botões: "Continuar para o pagamento", "Gerar código Pix", "Pagar R$ X", "Voltar à entrega", "Voltar ao carrinho".

## Escolhas minhas (o construtor pode seguir; o dono pode rever)

1. SDK JS do Mercado Pago pelo pacote oficial `@mercadopago/sdk-js` (carrega o script v2; idade ≥ 7 dias; registrar no `docs/stack.md`) ou pelo `<Script>` do Next direto de `sdk.mercadopago.com` — o construtor escolhe o que a referência oficial recomendar para React, só no cliente, só nas telas do checkout.
2. Turnstile pelo script oficial da Cloudflare (sem pacote), modo invisível/gerenciado; falha do Turnstile (fora do ar) → não paga, mensagem para tentar de novo (segurança antes de disponibilidade).
3. Confirmação lida por referência UUID e mostrando o mínimo (primeiro nome, cidade/UF): quem tiver o link não vê CPF, e-mail nem endereço completo.
4. Os dados da Entrega não vão ao servidor antes do clique de pagar (nada de "rascunho de pedido").
5. E2e sem rede: o SDK do Mercado Pago e o Turnstile são trocados por falsos no navegador (`page.route`), e o `initiatePayment`/estado da compra respondem pelo servidor de teste com o cliente do Mercado Pago simulado (padrão dos testes da etapa 5); o pagamento real (Pix criado, cartão de teste aprovado, frete somado) fica no `test:net`.
6. 3-D Secure desligado (`three_d_secure_mode` não enviado); anotar na etapa 24 para ligar se a recusa por segurança for alta.
7. Sem meta de velocidade nova (`test:perf`) para o checkout: não é página de entrada; CLS conferido nos e2e (resumo e painéis reservam altura).
8. Saem `forms/FormItem`, `forms/FormError` e `components/Message` do exemplo **se** nada mais os usar; se as telas de conta ainda usarem, a saída fica para a etapa 13 (anotar).

## Ações do dono (fora do código)

- No painel do Mercado Pago: confirmar o **parcelamento sem juros até 3x** (o vendedor assume a taxa); sem isso o Mercado Pago cobra juros do cliente e o "sem juros" vira mentira. Conferir antes do lançamento (etapa 24).
- Chave Pix cadastrada na conta de produção e chaves reais do Turnstile: etapa 24.

## Provas (além do "Pronto")

- `test:int`: entrada do `initiatePayment` (cada campo e mensagem), Turnstile recusado não chama o Mercado Pago, Pix antigo cancelado antes do novo (cancelou; já estava pago → pedido + 409; falhou → 503 sem criar), Pix reaberto sem CPF, frete recotado (sumiu, mudou, igual), itens cotados = itens cobrados, valor Pix/cartão com frete (Pix só nos produtos), transação e pedido com endereço/frete/contato, estado da compra (cada estado, nada pessoal, referência inválida), endereço × CEP (UF errada recusada; ViaCEP fora aceita), nenhum dado pessoal nos logs, Pix reaberto só com os mesmos itens e frete, mapa de `status_detail`; telas: estados, validação, resumo de erros, CPF do titular preenchido e editável (vai ao token e ao `payer.identification`), dados entre telas sem CPF no `sessionStorage`, nada marcado ao chegar.
- `test:e2e`: Entrega → Pagamento → Confirmação com Pix (falso pago) e com cartão (aprovado, recusado com mensagem, em análise); frete mudou → aviso; Alterar; recarregar no Pagamento (com e sem Pix pendente); SDK do Mercado Pago bloqueado → Pix funciona; carrinho limpo depois de pago; teclado; axe 1440/320; toque ≥ 44 px; 320 px sem rolagem lateral.
- `test:net`: pagamento real no sandbox com frete (Pix criado com o valor certo e cancelado por um novo; cartão de teste aprovado em 1x com o total certo; as parcelas sem juros que a conta de teste oferece ficam registradas no relatório, sem reprovar se a conta ainda não tiver o parcelamento sem juros).
- Screenshots 1440 e 320 de cada estado em `~/Downloads`, lado a lado com os protótipos.

## Docs no mesmo trabalho

`docs/stack.md` (Secure Fields no lugar de Payment/Status Screen Brick; Turnstile instalado; variáveis; pacote do SDK se houver), `docs/design.md` (seção "Checkout": moldura, telas, estados, textos), `docs/roadmap.md` (etapa 11 ✅; notas: 12 — o e-mail confirma o pedido e substitui o "Anote o número"; 13 — checkout com login e endereço salvo; 14 — pedidos com endereço/frete/contato para comprar a etiqueta; 17 — limite por IP no `initiatePayment` e no `GET /checkout/estado`, e CSP liberando só Mercado Pago e Cloudflare; 19 — eventos do funil (entrega, pagamento, pago) e alerta de Turnstile/Mercado Pago fora; 21 — link da Política de privacidade nas telas do checkout; 24 — chaves reais do Turnstile, chave Pix, parcelamento sem juros, 3-D Secure), `.env.example` (nomes novos), `CLAUDE.md` se um comando mudar.
