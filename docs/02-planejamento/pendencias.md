# Pendências

> Objetivo: registro único de tudo que falta, por etapa, com ID e status. · Ler antes de: começar ou fechar uma etapa. · Fonte de verdade de: o que está pendente.
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

Cada pendência tem um ID fixo `P-EENN` (EE = etapa que resolve, NN = ordem). O ID nunca é reaproveitado. Ao resolver: status `feita` com o commit; ao desistir: `descartada` com o motivo. Pendência nova entra na etapa que vai resolvê-la. As de 11.1 são do checkout e ficam detalhadas no [plano da etapa 11.1](../historico/superpowers/plans/2026-12-07-organizacao-checkout.md).

Todas estão `aberta` nesta migração (07/12/2026), salvo indicação. **L** = bloqueia o lançamento.

## Resumo

| Etapa | Pendências | Bloqueiam o lançamento |
| --- | --- | --- |
| 11 Checkout (fechamento) | 5 (1 feita) | — |
| 11.1 Organização do checkout e checkout novo | 37 (1 feita) | — |
| 12 E-mails de pedido | 7 | 1 (P-1201) |
| 13 Conta do cliente | 20 | — |
| 14 Admin | 16 | — |
| 15 Estorno e reembolso | 6 | — |
| 16 Migrações do banco | 7 | 1 (P-1601) |
| 17 Segurança | 19 (7 feitas) | 1 (P-1701) |
| 18 SEO técnico | 4 | — |
| 19 Sentry e PostHog | 11 | — |
| 20 Testes, CI e performance | 39 (17 feitas) | — |
| 21 Políticas e LGPD | 6 | — |
| 22 Produtos reais | 6 | — |
| 23 Domínio e hospedagem | 4 | — |
| 24 Checklist e compra real | ver [lançamento](lancamento.md) | todas |
| Ao atualizar o Payload | 3 | — |

## 11 — Checkout (fechamento)

A etapa fechou enxuta por decisão do dono (07/12/2026, D-0014); estes são os passos de fechamento que faltam. O checkout ficou para o fim do plano geral de organização (D-0022).

| ID | O que falta | Onde |
| --- | --- | --- |
| P-1101 | **feita** (3f4c998, camada 5): `experimental.inlineCss`, decisão do dono 09/12/2026; produto 2232 ms, home 1492, categoria 1512 no celular lento. Antes: Decisão do dono sobre o LCP da página de produto (2432–2452 ms, meta 2500 ms). A opção medida `experimental.inlineCss` reprova o teste que impede o CSS da loja no painel. Nunca subir a meta. | `tests/perf/product.perf.spec.ts`, `tests/perf/not-found.prod.spec.ts`; medições em `docs/historico/progress.md` ("CLOSING ITEM 3") |
| P-1102 | Proposta ao dono de uma regra para o `test:net` (fechamento, passo 4) | `vitest.net.config.mts` |
| P-1103 | Nível 3 do "Pronto" e a revisão final de pagamento, incluindo o commit `df2e411` | `docs/07-qualidade/pronto.md` |
| P-1104 | Perguntar ao dono a ordem do merge na `main` (ele faz o merge) | ramo `etapa-11-checkout` |
| P-1105 | Na junção de carrinhos do login, o esvaziamento do carrinho de convidado (`payload.db.updateOne` em `refuseMergeWithPayment`) roda sem o `req`, fora da transação da junção. Conferir se é de propósito (o plugin desfaz a transação quando falha ao apagar a origem) e escrever o porquê, ou passar o `req` | `src/collections/Carts/refuseMergeWithPayment.ts` |

## 11.1 — Organização do checkout

Detalhe, tabelas de itens e regras no [plano da etapa 11.1](../historico/superpowers/plans/2026-12-07-organizacao-checkout.md). Os números de linha daquele plano são de 03/12/2026: reler no código antes de mexer.

| ID | O que falta | Seção do plano |
| --- | --- | --- |
| P-1111 | Dividir `src/payments/mercadopago/initiatePayment.ts` (940 linhas em 09/12/2026): 1 commit só de movimento, depois as simplificações | 1 |
| P-1112 | 503 "Estamos conferindo seu pagamento anterior": rota só de leitura `/checkout/anterior` (opção 1 do dono); a regra de "quem liquida" ([fluxo do pedido](../03-arquitetura/fluxos/pedido-e-pagamento.md)) e o limite por IP (P-1701) ganham a rota | 2 |
| P-1113 | Validade do pagamento pendente numa regra só, incluindo a troca de CEP no meio do "Pagar" | 2 |
| P-1114 | Blocos B, C e D do G11b (testes) e o G11d (helpers de teste repetidos, `axe-core` como dependência de desenvolvimento) | 3 |
| P-1115 | Dividir os 4 arquivos de teste grandes (mesma contagem de testes antes e depois) | 4 |
| P-1116 | G12: comentários e docs do checkout; os Minors adiados no fechamento da etapa 11 | 5 e seguintes |
| P-1117 | Regra repetida (revisão da camada 4, 08/12/2026): a busca da "compra que vale" (`cartVersion` + `stockIssue`) em `checkout/tentativa/route.ts` e `settle.ts`; o acesso ao carrinho por segredo ou dono em `pix-aberto` e `tentativa`; o subtotal em `settle.ts` (`subtotalOf`) e `cartSubtotal.ts`. Uma função só em `src/lib/checkout/` para cada | — |
| P-1118 | Frete recusado com 400 `itens` (item saiu de venda ou do estoque entre a tela e a cotação): o carrinho e a Entrega mostram "indisponível" e "Tentar de novo" repete o mesmo pedido. Ler de novo o carrinho e o estoque e recotar sozinho. O hook é dividido com a Entrega do checkout (`src/components/Shipping/useShippingQuoteFor.ts`, `src/components/Cart/useCartActions.ts`) | — |

### Checkout novo: requisitos e riscos (preparação de 09 e 10/12/2026)

A preparação do checkout novo (requisitos R1 a R30, auditoria do código antigo e matriz de 36 riscos, feitas no Claude e só de leitura) deixou estes itens para a construção. As decisões que eles seguem são D-0036 a D-0048. As pendências antigas que eles tocam continuam com o seu número e são citadas na linha.

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1119 | Compra só com conta, criada ou com login dentro do próprio checkout; o visitante só monta o carrinho; a junção do carrinho no login passa a rodar (junto de P-1305, P-1307, P-1308, P-1717) | `src/payments/mercadopago/initiatePayment.ts`, `src/components/Cart/CartSummary.tsx`, provider do carrinho | D-0036 |
| P-1120 | `try` com log limpo (`safeErrorFields`) na liquidação do webhook e nos 2 `findOne` com o segredo do carrinho: hoje uma falha do banco leva CPF, e-mail, endereço ou o segredo ao log. Teste pela rota REST real, forçando a falha | `webhook.ts`, `src/collections/Carts/lockCartEdits.ts`, `refuseMergeWithPayment.ts` | auditoria G1 |
| P-1121 | Conferência periódica pelos Jobs do Payload: relê no MP toda tentativa aberta, fecha o Pix vencido (P-1402) e o cartão que não cobra mais, e marca o "aprovado sem pedido" | `src/payload.config.ts` (sem `jobs`) | D-0037, auditoria G3 |
| P-1122 | Estorno, estorno parcial e contestação gravam marca no pedido e na tentativa, com aviso ao dono; estorno parcial sem pedido não cria pedido cheio; tentativa pendente fecha em todo status que não cobra (P-1505) | `settle.ts`, `orderMapping.ts` | D-0038, auditoria G2 |
| P-1123 | `mercadopago.paymentId` único no banco (migração da etapa 16) | `src/payments/mercadopago/adapter.ts` | matriz de riscos, risco 4 |
| P-1124 | Aviso do MP sem `data.id` vira erro, nunca 200 calado; comparar ids sem diferenciar maiúsculas; ler valor com mais de 2 casas; teste de moeda diferente de BRL só no webhook | `webhook.ts`, `client.ts`, `orderMapping.ts` | riscos 3 e 5 |
| P-1125 | Ler o `total_paid_amount` da order, nunca o `paid_amount` do pagamento (no sandbox, 3x de R$ 100,00 gravou 99,99 no pagamento), e alertar quando passar do total (juros ou arredondamento); mandar o máximo de parcelas e o "sem juros" no corpo da order (P-2409, P-2414) | `orderMapping.ts` | riscos 11 e 24 |
| P-1126 | Limites de valor do MP (mínimo e máximo, Pix e cartão; a documentação da Orders não dá e o sandbox aceitou cartão de R$ 0,50 e Pix de R$ 0,01, então conferir na compra real) conferidos na fonte e checados antes de criar a order, com texto aprovado pelo dono; o comentário "mínimo aceito pelo Mercado Pago" não tem fonte | `src/lib/payment.ts` | risco 12 |
| P-1127 | Aprovar um Pix cancela os outros Pix abertos do carrinho (P-1414); fechar uma tentativa sem resposta cancela no MP o que a busca achar; travas por conta, não só por carrinho | `settle.ts`, `initiatePayment.ts` | risco 1 |
| P-1128 | Tentativa aberta guardada no servidor, ligada à conta, e a tela pergunta por ela ao abrir o Pagamento; a rota do Pix devolve a referência da paga quando o Pix vira pedido no cancelamento; sessão vencida no "Pagar" com mensagem em pt-BR | `checkout/pix-aberto/route.ts`, `src/components/Checkout/usePaymentAttempt.ts` | risco 2 |
| P-1129 | Tentativa fechada que o MP aprovou depois: marca gravada "aprovado sem pedido" (não só log, P-1503, P-1907) e a tela mostra "estamos conferindo", nunca "cancelado" | `src/lib/checkout/status.ts`, `settle.ts` | riscos 6 e 13 |
| P-1130 | Histórico do pagamento: eventos só de acréscimo por tentativa (quando, de onde, status e detalhe do MP, nada pessoal); gravar número de parcelas e data de aprovação | `src/payments/mercadopago/adapter.ts`, `settle.ts` | R27, risco 8 |
| P-1131 | 3DS `on_fraud_risk` com a tela do desafio (no sandbox de 11/12 o desafio não apareceu: testar com a resposta da documentação), tratar `in_review` e o motivo `canceled_transaction`, que a documentação não lista, e a tela "em análise" (a API de Orders não tem modo binário); a análise que passa do prazo combinado é cancelada no MP pela conferência periódica | `orderMapping.ts`, `src/lib/checkout/status.ts` | D-0039, auditoria G9, P-2415 |
| P-1132 | Textos de recusa para cada `status_detail` da API de Orders (14 motivos de `failed`), em pt-BR com OK do dono; a resposta ao navegador leva só a categoria da mensagem, não o motivo cru; teto de recusas de cartão por conta e por IP (D-0044) | `initiatePayment.ts`, `src/components/Checkout/paymentRefusal.ts` | R16, risco 17 |
| P-1133 | `PATCH /api/carts/:id` da cliente sem `items`, ou passando pela trava do carrinho: hoje pode devolver ao carrinho itens já pagos numa corrida com a liquidação (palpite, não reproduzido) | `src/collections/Carts/lockCartEdits.ts` | risco 31 |
| P-1134 | Limite do carrinho pelo IP real: os endpoints do plugin chamados com segredo perdem os cabeçalhos e todos os visitantes caem no balde `sem-ip`; teto de linhas do carrinho antes de qualquer consulta e uma consulta por coleção | `src/lib/rateLimit/index.ts`, `src/collections/Carts/guardCartStock.ts`, `cartSubtotal.ts` | Claude Security S1, S3, S5, S6 |
| P-1135 | 429 tratado em todas as telas: no Pix aberto não pode virar "sem Pix" e gerar um Pix novo; login com a frase em pt-BR (P-1716) | `src/components/Checkout/api.ts`, `src/components/forms/LoginForm/index.tsx` | risco 19 |
| P-1136 | Em produção, pedido sem o cabeçalho de IP é erro com alarme, não balde comum: hoje a subida só confere o formato de `TRUSTED_IP_HEADER` | `src/lib/rateLimit/clientIp.ts` | risco 33 |
| P-1137 | Limite por IP também no GET da `/api` e teto de `limit` e `depth` | `src/lib/http/apiGuard.ts` | risco 34 |
| P-1138 | A subida de produção para sem o token ou o segredo do webhook do MP; o `check:launch` reprova conta de teste do MP, Melhor Envio em sandbox e chave de teste do Turnstile (P-1713, P-2413, P-2417, P-2421) | `src/plugins/index.ts`, `scripts/launch/` | riscos 22 e 25 |
| P-1139 | "Pedido pago sem estoque: reembolsar" no nível erro, não aviso; todo alerta de dinheiro no nível erro com texto fixo | `settle.ts` | risco 28 |
| P-1140 | Tempo máximo declarado na rota da API que roda o pagamento, conferido no `check:launch` (P-2303) | `src/app/(payload)/api/[...slug]/route.ts` | risco 20 |
| P-1141 | Estoque só leitura no formulário do produto, mudado por "ajustar estoque" com diferença: o formulário regrava o estoque que carregou e desfaz uma venda feita entre abrir e salvar (palpite, não reproduzido; mesma família de P-1401) | `src/collections/Products/index.ts` | risco 32 |
| P-1142 | "Meus pedidos" mostra só o que foi gravado no pedido (preço pago, entrega, frete, forma de pagamento), em pt-BR, e erro do banco mostra erro, não "You have no orders." (P-1303) | `src/app/(app)/(account)/orders/[id]/page.tsx`, `orders/page.tsx`, `src/components/ProductItem/index.tsx` | auditoria G10, risco 30 |
| P-1143 | Sair da conta limpa o carrinho (`clearSession`) e os dados do checkout guardados na aba; textos da tela de saída em pt-BR (P-1317) | `src/app/(app)/logout/LogoutPage/index.tsx`, `src/providers/Auth/index.tsx` | auditoria G6 |
| P-1144 | Conta da cliente: confirmar o e-mail antes da 1ª compra, por código digitado no próprio checkout (D-0047), mesma resposta para e-mail novo ou existente no cadastro e na troca de e-mail, login sem diferença de tempo, teto de tentativas por conta, senha atual para trocar e-mail ou senha, "esqueci a senha" na loja (P-1320) | `src/collections/Users/index.ts`, `src/components/forms/` | Claude Security S2, S4, S7, S10; auditoria G7 |
| P-1145 | O segredo do carrinho de visitante deixa de abrir o carrinho depois que ele vira da conta (o campo do plugin não aceita mudança) | plugin `createCartsCollection.js`, `src/fields/cartServerFields.ts` | auditoria G14 |
| P-1146 | Lei no checkout (R25): rodapé com razão social, CNPJ, endereço e contato; links de trocas, arrependimento e privacidade; parcelado sempre com o total; como volta o dinheiro no arrependimento (o MP devolve até 180 dias, no cartão e no Pix) (P-2102, P-2105) | `src/components/Checkout/CheckoutFooter.tsx`, `src/components/store/Price.tsx` | auditoria G12, risco 27 |
| P-1147 | **feita** (11/12/2026, no PC do dono): resultado em [Mercado Pago](../06-integracoes/mercado-pago.md), "Comportamento conferido no sandbox". Ficou de fora: pagar um Pix já cancelado (o sandbox não deixa) e ver o desafio 3DS (não apareceu com o cartão de teste). A URL de teste do webhook ficou apontando para um túnel desligado: cadastrar a nova no próximo teste | PC do dono | divergências da auditoria |

## 12 — E-mails de pedido

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1201 **L** | Ligar um adaptador de e-mail. Sem ele, o Payload usa o `consoleEmailAdapter`, que escreve no log "To: <e-mail do cliente>" a cada envio, e o link de acesso ao pedido nunca chega ao cliente. | `src/payload.config.ts` (sem a chave `email`) | etapa 11, revisão da Tarefa 20E |
| P-1202 | O e-mail mostra o nome e o preço gravados no item do pedido, não o produto atual | `src/fields/itemSnapshot.ts` | etapa 5 (05/11/2026) |
| P-1203 | A mensagem `CONFIRMING` ("Seu pagamento está sendo confirmado. Não pague de novo.") pode voltar a citar o e-mail quando o e-mail de pedido existir | `CONFIRMING` em `src/payments/mercadopago/initiatePayment.ts` | etapa 11 (24/11/2026) |
| P-1204 | O e-mail confirma o pedido e substitui, na Confirmação, o "Anote o número do pedido para falar com a loja." | `NOTE` em `src/components/Checkout/ConfirmationView.tsx` | etapa 11 |
| P-1205 | O e-mail do pedido com Pix pendente leva o link da Confirmação (`/checkout/confirmacao/<referência>`), que mostra o QR até a validade; hoje nenhuma tela leva a ela com o Pix pendente | `src/app/(app)/checkout/confirmacao/[ref]/page.tsx` | decisão do dono, 07/12/2026 |
| P-1206 | Quem paga o Pix no app do banco e fecha a aba antes de a Confirmação ver "pago" nunca vê o número do pedido: o e-mail leva o número e o link de acompanhamento | `src/components/Cart/PurchasedCartWatch.tsx` | revisão 11D, decisão do dono (03/12/2026) |
| P-1207 | O e-mail de acesso ao pedido (`sendOrderAccessEmail`) ainda tem assunto e corpo em inglês ("Access your order #…"). Texto novo em pt-BR com OK do dono | `src/lib/orders/sendOrderAccessEmail.ts` | revisão final da camada 5 (09/12/2026) |

## 13 — Conta do cliente

Objetivo da etapa: refazer as telas de conta e pedidos do template. As telas de pedido mostram o nome e o preço gravados no item do pedido, não o produto atual.

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1301 | Checkout com login e endereço salvo; hoje o cliente logado só ganha o e-mail da conta, travado, e o endereço é sempre digitado | `useAuth` em `src/components/Checkout/DeliveryForm/index.tsx` | etapa 11 |
| P-1302 | Saem `FormItem`, `FormError` e `Message` do template; os campos refeitos usam o `Field`/`BrField` da loja | `src/components/forms/`, `src/components/Message/`, `src/blocks/Form/` | etapa 11, decisão do dono (01/12/2026) |
| P-1303 | A tela de pedido e o seed ainda usam o `shippingAddress` do plugin; mostrar o grupo `delivery` gravado pelo checkout | `src/app/(app)/(account)/orders/[id]/page.tsx`, `src/endpoints/seed/index.ts`, `deliveryFields` em `src/fields/checkoutData.ts` | etapa 11 |
| P-1304 | Depois da última página do template refeita: saem as variantes `default`, `outline`, `ghost`, `nav` e os tamanhos `default`/`clear` do botão; os namespaces padrão do Tailwind são desligados em `tokens.css`; `tests/helpers/guarded.ts` passa a vigiar todo o `src/` | `src/components/ui/button.tsx`, `src/app/(app)/tokens.css` | etapas 6 a 13 |
| P-1305 | Junção do carrinho no login (o app ainda não a chama): recusar quando a marca de pagamento em andamento do convidado vale; registrar no log a falha ao esvaziar o convidado; origem igual ao destino → sucesso sem chamar o plugin | `src/collections/Carts/refuseMergeWithPayment.ts` | revisão de pagamento da etapa 11 (07/12/2026) |
| P-1306 | A junção confere se o carrinho de convidado tem tentativa que ainda pode cobrar, mas não o trava até o plugin terminar; um pagamento criado nesse instante (outra aba) deixa itens nos dois carrinhos. Travar ou avisar | `src/collections/Carts/refuseMergeWithPayment.ts` | revisão do Codex (09/11/2026) |
| P-1307 | Ao ligar o login com carrinho (`onLogin`/`mergeCart` do provider, hoje não chamados): (a) o join `cart` de usuários não filtra carrinho comprado; (b) o provider engole o 409 da junção recusada; (c) conta sem carrinho recebe o carrinho de convidado com Pix pendente ou comprado | `src/collections/Users/index.ts` (campo `cart`) | `/code-review` (09/11/2026) |
| P-1308 | A junção não confere estoque (a conta pode passar do estoque e travar o "Finalizar compra"); conferir de ponta a ponta. O `guardCartStock` deve conferir só as linhas novas ou mudadas, não todas | `src/collections/Carts/guardCartStock.ts` (`context.cartMerge`) | etapa 9, revisão do Codex (11/11/2026) |
| P-1309 | Faxina das molduras do template: falta `components/Media` (usado pelos heros e pelo `ProductItem` da conta; o `localPattern` `/api/media/file/**` do `next.config.ts` sai junto) e os heros. A camada 5 já tirou o `cssVariables.js`, o `Media/Video`, o `Grid` e os blocos Carrossel, Grade de 3, Arquivo, Banner, Chamada, Mídia e Código (decisão do dono, 09/12/2026). Até os heros saírem: página com hero cujo texto não tem título fica sem h1 (o título da página só vira h1 sem hero). Antes da etapa 21 | `src/components/Media/`, `src/heros/` | decisão do dono (10/11/2026) |
| P-1310 | `ProductItem` monta `?variant=<id>` (funciona pelo redirecionamento 308); usar a `?variacao` do `productHref` | `src/components/ProductItem/index.tsx`, `productHref` em `src/lib/product/href.ts` | revisão final da etapa 8 |
| P-1311 | Mapeamento mídia → foto (`{ publicId, alt }`) repetido em 7 lugares: criar um `storeImageOf`, junto com P-1309 | `src/lib/catalog/load.ts`, `src/lib/showcase.ts`, `src/lib/product/load.ts`, `src/lib/cart/lines.ts`, `src/blocks/home/HeroOrixas/Component.tsx`, `src/blocks/home/EditorialStory/Component.tsx`, `src/blocks/home/PurposeCards/Component.tsx` | revisão final da etapa 8 |
| P-1312 | Depois de um erro ao carregar o carrinho da conta, o "Adicionar" do cliente logado é recusado até recarregar | `src/components/Cart/useCartActions.ts` | revisão final da etapa 9 |
| P-1313 | A tela de pedido do convidado lê com `overrideAccess` e `depth: 2`: manter o `contact` (CPF) fora do `select` e baixar o `depth` ao que a tela mostra | `src/app/(app)/(account)/orders/[id]/page.tsx` | etapa 11 |
| P-1314 | O link de acesso ao pedido leva o token na URL (`/orders/<id>?email=…&accessToken=…`): fica em logs e no histórico. Trocar por cookie e redirecionar para a URL limpa | `src/lib/orders/sendOrderAccessEmail.ts`, `src/app/(app)/(account)/orders/[id]/page.tsx` | etapa 11, revisão da Tarefa 20E |
| P-1315 | Na tela de pedido, toda falha do banco vira 404 "pedido não encontrado". Erro de dado do visitante (Postgres `22xxx`) = 404; o resto = erro novo, sem `cause` | `src/app/(app)/(account)/orders/[id]/page.tsx` | etapa 11, revisão da Tarefa 20E |
| P-1316 | O carrinho pago do cliente logado volta pelo login (o plugin traz o carrinho da conta). O `/carrinho` e o mini-carrinho já travam o "Finalizar compra" com "Este carrinho já foi comprado."; falta a saída de vez do carrinho comprado da conta | `src/components/Checkout/forgetPurchasedCart.ts`, `src/components/Cart/PurchasedCartWatch.tsx` | etapa 11, Tarefa 18B |
| P-1317 | A tela de saída (`LogoutPage`) mostra uma mensagem genérica em qualquer falha; dizer o que houve (sem rede × já saiu) | `src/app/(app)/logout/LogoutPage/index.tsx` | revisão final da camada 5 (09/12/2026) |
| P-1318 | Criar conta e Esqueci a senha chamam o `fetch` sem `try/catch`: sem rede, o botão volta sem aviso. Mostrar o erro como o login já faz | `src/components/forms/CreateAccountForm/`, `src/components/forms/ForgotPasswordForm/` | revisão final da camada 5 (09/12/2026) |
| P-1319 | As telas de criar conta e de minha conta não mostram o erro da senha que o servidor manda (D-0034): a de criar conta mostra o `statusText` (vazio no HTTP/2, aí o texto do template em inglês); a de conta, uma frase genérica. Ler `errors[0].data.errors` e pôr a mensagem com `path: 'password'` no campo (textos já aprovados, `PASSWORD_MESSAGES`). A regra só vale para pedidos de fora (REST): uma tela que grave senha por server action e Local API chama `passwordProblem` direto | `src/components/forms/CreateAccountForm/index.tsx`, `src/components/forms/AccountForm/index.tsx` | revisão independente da camada de testes e segurança (09/12/2026) |
| P-1320 | "Esqueci a senha" da loja leva a cliente à tela do painel: o formulário chama `/api/users/forgot-password` e o e-mail padrão do Payload aponta para `/admin/reset/<token>`; não há `forgotPassword.generateEmailHTML` nem tela de nova senha da loja. Criar a tela da loja (senha de 8 a 64, D-0034) e o e-mail em pt-BR (junto com a etapa 12) | `src/components/forms/ForgotPasswordForm/`, `src/collections/Users/index.ts` | conferência dos docs (09/12/2026) |

## 14 — Admin: pedidos, estoque, clientes

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1401 | Estoque × rascunhos: a baixa do webhook (`payload.db.updateOne`) só muda a tabela principal; a lista do painel lê os rascunhos e publicar um rascunho pendente devolve o estoque vendido. Decidir: estoque fora das versões, ou sincronizar a versão após a baixa | `src/payments/mercadopago/settle.ts` | `/code-review` (04/11/2026) |
| P-1402 | Fechar como `expired` a tentativa `pending` sem `paymentId` mais velha que a validade do Pix, no carrinho abandonado (o dono veria "Pendente" sem ID para sempre) | `src/payments/mercadopago/settle.ts`, `PAYMENT.pixExpirationMinutes` | etapa 5 (05/11/2026) |
| P-1403 | Traduzir os textos de plugin listados em `PLUGIN_TEXT` (e-commerce, SEO, formulários) | `tests/int/admin-pt-br.int.spec.ts` | etapa 1 |
| P-1404 | O campo de preço do plugin só aceita ponto decimal ("19,90" não funciona): trocar o componente ou documentar ao dono | plugin de e-commerce | etapa 2 |
| P-1405 | Mensagens de validação do plugin (opções da variação) ainda em inglês | plugin de e-commerce | etapa 2 |
| P-1406 | A baixa de estoque do webhook não revalida a vitrine da home nem o catálogo (até 1 h com o esgotado à venda). Revalidar `home-showcase` e `catalog` com `revalidateStoreTag` após a baixa | `src/lib/showcase.ts`, `src/lib/catalog/load.ts`, `src/lib/cacheTags.ts` | etapa 7 |
| P-1407 | Foto usada só em blocos da home pode ser apagada sem aviso: a guarda de mídia em uso só olha produtos; estender a `pages` | `beforeDelete` em `src/collections/Media.ts` | etapa 8 |
| P-1408 | `reindexProducts` faz `findByID` + `update` por produto (2N consultas ao renomear uma lista grande): ler todos com um `find` | `src/plugins/search.ts` | `/code-review` da etapa 7 |
| P-1409 | Opção de variação na lixeira não conta no valor único por tipo; conferir se restaurar uma opção repetida passa pela validação (sem teste) | `src/fields/variantOptions.ts` | revisão final da etapa 8 |
| P-1410 | A barra do admin na loja não tem "sair da pré-visualização": a rota `/next/exit-preview` existe e nada a chama | `src/components/AdminBar/index.tsx`, `src/app/(app)/next/exit-preview/route.ts` | revisão final da etapa 8 |
| P-1411 | Produto na lixeira dentro de carrinhos faz o hook de subtotal do plugin dar 404 nas mudanças das outras linhas. Decidir o que acontece com os carrinhos quando um produto vai para a lixeira | hook `beforeChange` de carrinhos do plugin de e-commerce | etapa 9 (11/11/2026) |
| P-1412 | Frete: (a) o grupo "Envio" do produto fica visível com variações, e falta o teste do produto com variações e nenhuma à venda (`packageOf`); (b) o CEP de origem digitado com máscara é acusado depois de um salvar que falhou; (c) a dica "Ex.: R$ 199" do aviso em destaque é resto do frete grátis; (d) a cotação pode voltar com N pacotes, e os Correios pedem uma etiqueta por pacote | `src/fields/shippingData.ts`, `packageOf` em `src/lib/product/specs.ts`, `src/globals/Shipping.ts`, `src/globals/Header.ts` | revisão final da etapa 10 |
| P-1413 | A tela de pedidos do admin mostra endereço, frete e contato do pedido (grupos `delivery`, `shipping`, `contact`) para comprar a etiqueta | `src/fields/checkoutData.ts` | etapa 11 |
| P-1415 | Mensagem do link inválido no texto rico: o Lexical mostra só "The following fields are invalid: url" em inglês, sem dizer qual link nem por quê (o campo de link fora do texto rico mostra a frase em português). Texto rico com link antigo sem `https://` nem `/` (ex.: `www.site.com`) passa a ser recusado ao salvar. Os links gravados hoje no dev são todos válidos (conferido em 08/12/2026); a mensagem no painel não foi conferida | `src/payload.config.ts` (LinkFeature), `src/fields/link.ts` | `/code-review` da camada de dados (08/12/2026) |
| P-1416 | Formulário do painel com confirmação "Redirecionar" para uma página do painel (não endereço): a tela só segue o endereço digitado; depois do envio fica a caixa vazia. Hoje nenhum formulário usa (o de contato mostra mensagem). Resolver no painel: ler a página escolhida ou tirar a opção | `src/blocks/Form/Component.tsx`, `src/blocks/Form/publicForm.ts` | `/code-review` da camada 5 (09/12/2026) |
| P-1414 | O webhook que aprova o Pix A não cancela outro Pix B pendente do mesmo carrinho (só o `initiatePayment` cancela os outros). Só acontece se o cancelamento perdeu a corrida; pago B, nasce "pagamento em dobro" | `src/payments/mercadopago/settle.ts`, `src/payments/mercadopago/initiatePayment.ts` | etapa 11, Tarefa 7 |

## 15 — Estorno e reembolso

Objetivo da etapa: reembolsar pela loja os pedidos marcados "sem estoque" e "pagamento em dobro", hoje reembolsados à mão. O estorno de um pedido não devolve itens ao carrinho.

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1501 | "Pagamento em dobro" hoje é: outro pagamento do mesmo carrinho virou pedido depois de esta tentativa ser criada (versão do carrinho). Refletir no estorno | `approve` em `src/payments/mercadopago/settle.ts` | decisão do dono (07/12/2026) |
| P-1502 | Estorno no painel do Mercado Pago e contestação (chargeback) não mudam nada na loja: `settlePayment` só aplica aprovado, recusado e cancelado. Reembolso total pela API de Orders: `POST /v1/orders/{id}/refund` com corpo vazio | `src/payments/mercadopago/settle.ts` | migração para a API de Orders (05/12/2026) |
| P-1503 | Pagamento aprovado numa tentativa cancelada ou vencida fica sem pedido; hoje vai ao log "Pagamento aprovado sem pedido: conferir e reembolsar". Falta o reembolso | `src/payments/mercadopago/settle.ts` | revisão de pagamento da etapa 11 (07/12/2026) |
| P-1504 | O "Conferir" do cartão leva o carrinho pago à Confirmação da 1ª tentativa `succeeded`. Se o estorno mudar o status dessa tentativa, manter a resposta `comprado` para o carrinho com `purchasedAt` | `src/app/(app)/checkout/tentativa/route.ts` | revisão do G10a-2 (07/12/2026) |
| P-1505 | Cartão `pending` que vira `refunded` ou `charged_back` no Mercado Pago deixa o carrinho recusado para sempre: `closedStatus` só fecha recusado e cancelado. Fechar também nos outros status de `NOT_CHARGING` | `closedStatus` em `src/payments/mercadopago/settle.ts`, `src/lib/checkout/notCharging.ts` | `/code-review` da G1b (03/12/2026) |
| P-1506 | Reembolsar pela loja os pedidos com `STOCK_ISSUE` e `DOUBLE_PAYMENT` | `src/lib/orderIssue.ts` | etapa 5 |

## 16 — Migrações do banco

Objetivo da etapa: trocar o ajuste automático do schema do Payload por migrações controladas. **Obrigatório antes do deploy.** O banco de produção nasce pelas migrações; nada é copiado do dev.

| ID | O que a migração precisa incluir | Onde | Origem |
| --- | --- | --- | --- |
| P-1601 **L** | Ligar as migrações (sem elas não há deploy) | `src/payload.config.ts` (`postgresAdapter`) | decisão do dono |
| P-1602 | `transactions.mercadopago_reference` (+ índice) e `title`/`unit_price` em `orders_items` e `transactions_items` | `src/payments/mercadopago/adapter.ts`, `src/fields/itemSnapshot.ts` | etapa 5 (05/11/2026) |
| P-1603 | `slug` em `orixas`, `purposes`, `materials` (a coluna fica aceitando nulo: ver [modelo de dados](../03-arquitetura/modelo-de-dados.md); o script de preenchimento saiu em 6bd8c4c, porque dev e teste não têm lista sem slug); `categories.description`; global `catalog`; tabelas `search` e `search_rels`; índice GIN `search_search_text_trgm_idx`. A extensão `pg_trgm` precisa existir na produção (conferir permissão no Neon). `unaccent` saiu da configuração: apagar ou não é decisão do dono. Depois, `scripts/backfill-search-index.ts` se houver produto publicado | `src/collections/catalogList.ts`, `src/globals/Catalog.ts`, `src/plugins/search.ts` | etapa 7 |
| P-1604 | `origin`, `safety_notice` e `usage_care` em `products` (e as `version_*` em `_products_v`); saem as tabelas dos blocos "Seções" e a ligação `relatedProducts` | `src/collections/Products/index.ts` | etapa 8 |
| P-1605 | `weight`, `height`, `width`, `length` em `variants` (e `_variants_v`); global `shipping` (tabelas `shipping` e `shipping_services`) | `src/fields/shippingData.ts`, `src/globals/Shipping.ts` | etapa 10 |
| P-1606 | `contact_cpf` em `transactions` e `orders`; `checkout_version` em `carts` e `cart_version` em `transactions`; `checkout_in_flight_click` e `checkout_in_flight_until` em `carts` e `checkout_click` (com índice) em `transactions`. Todas aceitam nulo | `src/fields/checkoutData.ts`, `src/fields/checkoutVersion.ts`, `src/fields/checkoutInFlight.ts` | etapa 11 |
| P-1607 | Decidir se saem do banco o `shippingAddress` de `orders` e o `billingAddress` de `transactions` (do plugin, sem uso), depois de P-1303 | `src/fields/hidePluginField.ts` | etapa 11, G2 (03/12/2026) |

## 17 — Segurança

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1701 **L** | **feita no código** (de1c6a4): limite por IP no Postgres (`src/lib/rateLimit/`) em todas essas rotas, mais login, cadastro, "esqueci a senha", contato, carrinho e toda escrita na `/api`. Fica para o lançamento: definir `TRUSTED_IP_HEADER` com a hospedagem e conferir os números com tráfego real. Antes: Limite de chamadas por IP em: `POST /api/payments/mercadopago/initiate`, `GET /checkout/estado`, `POST /checkout/pix-aberto`, `POST /checkout/tentativa`, `GET /busca/sugestoes`, `GET /carrinho/estoque`, `POST /carrinho/frete` (e `/checkout/anterior` quando existir, P-1112). Bloqueio de lançamento. Por quê: cada pedido vai ao banco (sugestões com cache de 30 s; estoque com até 50 ids e cache de 10 s), ao Melhor Envio e ViaCEP (frete, sem cache) ou ao Mercado Pago (estado: no máximo 1 leitura a cada 10 s por referência; pix-aberto; "Conferir": 2 leituras do banco a cada 2 s) | `src/app/(app)/checkout/*/route.ts`, `src/app/(app)/busca/sugestoes/route.ts`, `src/app/(app)/carrinho/*/route.ts`, `src/payments/mercadopago/initiatePayment.ts` | decisão do dono (07/12/2026) e etapas 7, 9, 10, 11 |
| P-1702 | **em parte**: o log saiu na P-1714 (`safeErrorFields`) e a página `/shop?q=` ganhou o limite por IP `catalogSearch` (b30ea92). Falta: o "Você quis dizer" (`suggestTerm`) varre todas as palavras do índice a cada busca sem resultado, como a própria busca lê a tabela inteira; basta para poucas centenas de produtos. Rever junto com a busca quando o catálogo crescer (o índice de trigramas `SEARCH_TEXT_INDEX` já existe; usá-lo pede o limiar do `pg_trgm` na sessão) | `suggestTerm` em `src/lib/search/query.ts` | etapa 7 |
| P-1703 | **feita** (76259b2): cliente logada leva 403 na leitura e na troca do global "Frete"; a trava de log lê a chamada inteira (`logCalls`), mesmo em várias linhas. Antes: Teste do cliente logado → 403 no global "Frete" (hoje só o anônimo); a trava de log dos segredos só vê `console.*`/`logger.*` de uma linha | `tests/int/shipping-settings.int.spec.ts`, `tests/int/shipping-secrets.int.spec.ts` | revisão final da etapa 10 |
| P-1704 | **em parte** (7fdd900): falta a CSP (camada do checkout, D-0033) e, depois de decidir o domínio (etapa 23), `includeSubDomains` e `preload` no HSTS. Os outros cabeçalhos e o HSTS (só no build de produção, sem `X-Powered-By`) já saem (`securityHeaders` em `securityHeaders.ts`, na raiz). Na CSP, os scripts de fora são do Mercado Pago (`sdk.mercadopago.com`, `www.mercadopago.com`) e da Cloudflare (`challenges.cloudflare.com`); o que o SDK carrega depois, conferir no navegador | `next.config.ts`, `securityHeaders.ts`, `src/components/Checkout/useMercadoPago.ts`, `src/components/Checkout/useDeviceId.ts`, `src/components/Checkout/useTurnstile.ts` | 24/11/2026 e etapa 11 |
| P-1705 | **em parte** (de1c6a4): a trava por conta saiu (qualquer um travaria a conta de outra) e o limite por IP e por IP + e-mail entrou; a senha mínima entrou (e7a7fb8, D-0034: `passwordProblem` em `src/lib/auth/passwordPolicy.ts`). Falta: 2 etapas no admin; o dono trocar a senha do painel se ela tiver menos de 15 caracteres (a regra só vale para senha nova). Promover cliente a admin não acontece: um só admin, a conta do dono (D-0035, fa12fbb). Antes: Login no painel e na conta: hoje vale o padrão do Payload (`maxLoginAttempts` 5 e `lockTime` 10 min, por conta; conferido em 07/12/2026). Falta decidir esses números, o limite por IP (P-1701), senha forte e talvez 2 etapas no admin | `src/collections/Users/index.ts` | 24/11/2026 |
| P-1711 | **feita** (86c0754, camada do backend): `auth.cookies.secure` em produção. Antes: O cookie de login sai sem `Secure`: o padrão do Payload é `cookies.secure: false` e a coleção `users` não o muda. Ligar em produção | `src/collections/Users/index.ts` | 07/12/2026 (conferência dos docs) |
| P-1712 | **feita** (86c0754, camada do backend): `graphQL.disable` e rotas removidas. Antes: A API GraphQL do Payload está ligada (rotas do template) e nada da loja a usa; o playground já fica desligado em produção (padrão do Payload). Desligar (`graphQL.disable`) e tirar as rotas, para reduzir a superfície | `src/payload.config.ts` | 07/12/2026 (conferência dos docs) |
| P-1713 | Camada de configuração (08/12/2026): segue aberta. Sem a hospedagem, o app não separa a produção de verdade do build de produção local (o `test:perf` também roda com `NODE_ENV=production`), então a trava da subida entra com a P-1804 (etapa 23); as variáveis do Mercado Pago entram na camada do checkout. Já feito: o `.env.example` não traz mais segredo de exemplo e o `pnpm check:launch` reprova `PAYLOAD_SECRET` e `PREVIEW_SECRET` com o valor do exemplo do Payload (839006c). Variáveis sem conferência na subida: `NEXT_PUBLIC_SERVER_URL` cai em `http://localhost:3000` sem aviso no `getServerSideURL` (o provider de login já usa caminhos relativos, conferido em 09/12/2026); `PREVIEW_SECRET`, `MERCADOPAGO_ACCESS_TOKEN` e `MERCADOPAGO_WEBHOOK_SECRET` só falham na hora do uso. Em produção, parar na subida como as do Cloudinary e do Melhor Envio | `src/utilities/getURL.ts`, `src/providers/Auth/index.tsx`, `src/plugins/index.ts` | conferência dos docs (08/12/2026) |
| P-1714 | **feita** (62eeaef). Antes: Rotas e páginas que mandam o erro inteiro ao `console.error` (o do banco pode levar a consulta e os parâmetros; o do frete, o CEP): `/busca/sugestoes` (também em P-1702), `/carrinho/estoque`, `/carrinho/frete`, `/categoria/[slug]` e `/shop`. Trocar por `safeErrorFields`, como no `/checkout`, e estender a trava de log a elas | `src/app/(app)/busca/sugestoes/route.ts`, `src/app/(app)/carrinho/estoque/route.ts`, `src/app/(app)/carrinho/frete/route.ts`, `src/app/(app)/categoria/[slug]/page.tsx`, `src/app/(app)/shop/page.tsx` | revisão independente dos docs (08/12/2026) |
| P-1715 | O endereço de redirecionamento do formulário (`forms.redirect.url`, do form-builder) não passa pelo `validateLinkUrl` e vai direto ao `router.push`: o admin pode pôr `//outro-site.com` ou `javascript:`. Ligar a mesma regra dos links pelo `formOverrides` (fica em `src/plugins/index.ts`, que conta como arquivo de pagamento: precisa do `/mp-review`) | `src/plugins/index.ts`, `src/blocks/Form/Component.tsx` | `/code-review` da camada de dados (08/12/2026) |
| P-1706 | Backup e recuperação do banco de produção; `/security-review` do ramo antes do lançamento | — | 24/11/2026 |
| P-1707 | **feita** (de1c6a4): `withApiGuard` (`src/lib/http/apiGuard.ts`) põe teto em toda escrita na `/api` antes de o Payload ler. Antes: `POST` com `X-Payload-HTTP-Method-Override: GET` em qualquer rota `/api` faz o Payload ler o corpo inteiro antes da rota, fora do teto de 16 KB do `initiate`: teto de corpo na frente do app | `src/payments/mercadopago/initiateGuard.ts` | etapa 11 |
| P-1708 | **feita** (de1c6a4): `clientAddress`/`clientIp` (`src/lib/rateLimit/clientIp.ts`) leem só `TRUSTED_IP_HEADER` ou o último item do `x-forwarded-for`. Antes: O IP do `siteverify` do Turnstile vem de `cf-connecting-ip` ou do 1º `x-forwarded-for`, forjáveis fora da Cloudflare. Antes de usar IP no limite (P-1701), confiar só no cabeçalho da hospedagem | `src/lib/turnstile.ts` | etapa 11 |
| P-1709 | O `deviceId` da tela (só teto de tamanho) vai ao cabeçalho `X-Meli-Session-Id`; com CR/LF o cabeçalho é recusado e o pagamento falha. Aceitar só o formato do id | `src/payments/mercadopago/initiatePayment.ts` | etapa 11 |
| P-1716 | **em parte** (conferido em 09/12/2026): o frete já trata o 429 e mostra a frase do limite (`useShippingQuoteFor`). Falta o Pix aberto, na camada do checkout. Antes: A tela não trata o 429 do limite por IP: `fetchOpenPix` (`src/components/Checkout/api.ts`) o lê como "sem Pix aberto" e o frete como "indisponível". Mostrar a frase do limite (já aprovada). Camada do frontend | `src/components/Checkout/api.ts`, `src/components/Shipping/useShippingQuoteFor.ts` | revisão da camada 4 (08/12/2026) |
| P-1717 | A confirmar: a junção dos carrinhos no login (`refuseMergeWithPayment`) confere as tentativas sem travar o carrinho de convidado; um `initiate` no mesmo instante pode duplicar a sobra (o pedido sai certo). Teste com `lockCart` antes de contar | `src/collections/Carts/refuseMergeWithPayment.ts` | revisão da camada 4 (08/12/2026) |
| P-1710 | Rechecar os alertas altos do happy-dom quando o Payload atualizar o richtext-lexical. Conferido em 09/12/2026 com `pnpm audit`: o 3.95.0 (08/12) ainda usa `@lexical/headless` 0.50.0, que pede happy-dom `^20.9.0`; a correção está na 21.0.4 (o `@lexical/headless` 0.54.0 já pede `^21.0.4`). Risco hoje: o happy-dom só é carregado por `@lexical/headless/dom`, que nem o Payload nem o nosso código importam, e os testes usam jsdom. Os outros alertas do `pnpm audit` são de ferramenta de desenvolvimento: `cross-spawn` (crítico e altos, só no Windows, via eslint), `minimatch` (eslint), `esbuild` (via drizzle-kit, só o servidor do esbuild), `postcss-selector-parser` (CSS nosso, no build) e o `vitest`, já no 4.1.12 (85f434b: o alerta do mocker do 4.1.0 saiu; subida aprovada pelo dono em 09/12/2026) | `pnpm-lock.yaml` | etapa 1 |
| P-1718 | O otimizador de imagem do Next aceita pedidos sem limite por IP: um robô pode gastar CPU e cota de imagens | `next.config.ts` | Claude Security S8 (baixo) |
| P-1719 | `?trash=true` deixa qualquer um ler produto na lixeira pela API | `src/access/adminOrPublishedStatus.ts` | Claude Security S9 (baixo) |

## 18 — SEO técnico

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1801 | `sitemap.xml` com categorias e produtos; ao criar, apontar o `robots.ts` para ele (a camada 5 tirou a linha do sitemap que não existia) | `src/app/robots.ts` | etapa 7 |
| P-1802 | JSON-LD completo do produto: uma oferta por variação (hoje um `Offer` só, com o "a partir de"), preço formatado por `src/lib/locale.ts` sem conta própria de centavos | `productJsonLd` em `src/lib/product/seo.ts` | etapa 8 |
| P-1803 | Imagem OG da loja (os metadados OG já são da loja, sem imagem) | `src/utilities/mergeOpenGraph.ts` | etapa 6 |
| P-1804 | O `getURL.ts` lê a `VERCEL_PROJECT_PRODUCTION_URL` (variável automática da Vercel); tirar o que é da Vercel depois de escolher a hospedagem (etapa 23). O `robots.ts` já usa o endereço da loja (camada 5) | `src/utilities/getURL.ts` | conferência dos docs (08/12/2026) |

## 19 — Sentry e PostHog

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1901 | Trocar a variação (`history.pushState`) tira os `utm_*` do endereço | `src/components/product/ProductView.client.tsx`, `productHref` em `src/lib/product/href.ts` | revisão final da etapa 8 |
| P-1902 | Alerta quando o log disser "Melhor Envio: token recusado" (token vencido; o do sandbox vence em 13/11/2027) | `src/lib/shipping/melhorEnvio.ts` | etapa 10 |
| P-1903 | Recusa parcial de serviço (ex.: PAC fora, SEDEX cotado) não deixa log; serviço não pedido cai no log de "resposta fora do formato": decidir com dados reais | `logRefused` em `src/lib/shipping/melhorEnvio.ts` | revisão final da etapa 10 |
| P-1904 | "Serviço indisponível no momento" do Melhor Envio conta como recusa e vira "Não entregamos neste CEP pelos Correios.": decidir a mensagem com os motivos reais do log, junto com P-1903 | `NO_DELIVERY` em `src/lib/shipping/messages.ts` | revisão final da etapa 10 |
| P-1905 | Eventos do funil (entrega, pagamento, pago) e alerta quando o Turnstile ou o Mercado Pago caírem ("Turnstile: siteverify …", "Falha ao criar pagamento no Mercado Pago") | `src/lib/turnstile.ts`, `src/payments/mercadopago/initiatePayment.ts` | etapa 11 |
| P-1906 | O alerta do Turnstile conta também os avisos "recusado (timeout-or-duplicate)" (muitos seguidos = tela reenviando o mesmo token) | `src/lib/turnstile.ts` | `/code-review` da G2 (03/12/2026) |
| P-1907 | Alerta no log de erro "Pagamento aprovado sem pedido" (conferir e reembolsar à mão; no dev pode ser ruído da conta de teste) | `src/payments/mercadopago/settle.ts` | etapa 11 (03/12/2026) |
| P-1908 | Alerta no log de erro "Possível cobrança dupla: reembolsar" (leva `orderID`, `paymentId`, `firstOrderID`, `firstPaymentId`) | `approve` em `src/payments/mercadopago/settle.ts` | pedido do dono (07/12/2026) |
| P-1909 | Alerta no log de erro "Pagamento aprovado com valor diferente da transação: pedido não criado" | `approve` em `src/payments/mercadopago/settle.ts` | decisão 7a do dono (07/12/2026) |
| P-1910 | Alerta no log de erro "ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)" | `logOpenPix` em `src/payments/mercadopago/initiatePayment.ts` | pedido do dono (07/12/2026) |
| P-1911 | `requestQuote` engole todo erro sem log: o cliente vê "agora não" e ninguém sabe por quê. Mandar ao Sentry | `src/components/Shipping/useShippingQuoteFor.ts` | etapa 11, Tarefa 13C3 |

## 20 — Testes E2E, CI e performance

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-2001 | **em parte** (f9ebad7): `.github/workflows/ci.yml` roda lint, tsc, formato, knip, contraste e `test:int` (Postgres de serviço, ambiente de teste com valores falsos). Falta: `test:e2e`, `test:perf`, `test:net` e o build, que precisam de chaves de sandbox. Antes: GitHub Actions (CI): rodar lint, tsc, `test:int`, `test:e2e`, `test:perf`, knip e build. A CI precisa de `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ENV`, `MELHOR_ENVIO_CONTACT_EMAIL` e `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` (o app e o build param sem elas), e dos arquivos de ambiente para o knip carregar os configs | `src/lib/shipping/env.ts`, `src/lib/mercadoPagoPublicKey.ts`, `knip.json` | etapas 10 e 11 |
| P-2002 | Teste instável reprova a suíte: o do carrinho, instável só na suíte completa, corrigir a causa na hora se voltar. Voltou em 09/12/2026: `tests/e2e/cart.e2e.spec.ts`, "produto despublicado", falhou 1 vez em 4 rodadas inteiras (passou na repetição; sozinho, 7 de 7). Medido: o teste leva 8 a 14 s dos 30 (com a CPU ocupada); na falha, a página da categoria pedida no `finally` (`refreshPage`) respondeu "200 OK" e travou mais de 16 s no envio do resto. Descartado: recompilação do `next dev` (com Turbopack o `onDemandEntries` não descarta rotas; a categoria levou cerca de 1 s com carga, depois de 30 s parada). Se voltar: registro de tempo no servidor só na falha | `playwright.config.ts` (`failOnFlakyTests`) | etapa 9 |
| P-2003 | **feita no código** (f9ebad7; conferir a 1ª execução no GitHub): a CI guarda o log inteiro do `test:int` como artefato (`test-int-log`, 14 dias). Antes: `test:int` instável (03/11/2026, 2×, sem mensagem guardada; não reproduziu em 8 tentativas). Na CI, guardar o log completo do Vitest como artefato | `vitest.config.mts` | etapa 2 |
| P-2004 | Velocidade com folga pequena: LCP da home ≈ 2,3–2,4 s, produto ≈ 2,4 s (09/12/2026, no PC: 2604 e 2628 ms, acima do limite de 2500 do `product.perf`, também no e2da911; ≈ 1,4 s é o download da foto no Cloudinary), categoria com foto real chegou a 2840 ms; FCP ≈ 2,35 s. Medir com fotos reais e, se precisar, limitar a 2× (`phoneMaxDensity`) em `catalogCard`, `productCard` e `heroSlide` | `src/lib/imageUsages.ts`, `src/fonts/FONTES.md` | etapas 6 e 8 |
| P-2005 | **feita** (e2da911): o e2e usa a pasta `.next-e2e` (`E2E_DIST_DIR`, `distDir.ts`). Antes: E2e e `pnpm dev` dividem `.next/dev/cache/fetch-cache`: dar `distDir` próprio ao `webServer` do Playwright | `playwright.config.ts` | etapa 7 |
| P-2006 | E2e em paralelo (mais de 1 worker) depois das migrações (P-1601) | `playwright.config.ts` | decisão do dono (01/12/2026) |
| P-2007 | Depois de trocar o CEP, um "+" recota o CEP recusado anterior; `handlingDays` acima de 30 gravado antes do teto não é conferido na leitura | `src/components/Cart/ShippingCalculator.tsx`, `src/lib/shipping/getShippingSettings.ts` | `/code-review` da etapa 10 |
| P-2008 | **feita** (c81f442): envio com prazo de 60 s e 2ª tentativa (`uploadWithRetry`). Na CI, quando o e2e entrar (P-2001), rever se vale a foto já hospedada. Antes: `tests/e2e/shop-images.e2e.spec.ts` sobe foto real ao Cloudinary e já falhou 1× por tempo: na CI, dar tempo limite e nova tentativa próprios, ou usar foto já hospedada | `tests/e2e/shop-images.e2e.spec.ts` | "Pronto" da etapa 10 |
| P-2009 | Cache Components (`use cache`) no lugar de `unstable_cache`: trocar a loja inteira de uma vez, com o `test:perf` antes e depois; conferir depois o foco do checkout (`useStepHeadingFocus`), que supõe que a tela velha desmonta | `src/lib/`, `src/components/Checkout/useStepHeadingFocus.ts` | decisão do dono (10/11/2026) e etapa 11 |
| P-2010 | **em parte** (675f3c4): nenhum `networkidle` nos e2e fora do pagamento (hidratação e fotos no lugar, `tests/helpers/hydration.ts`); no perf fica de propósito, com o motivo escrito; os do pagamento vão para a camada do checkout. Antes: `waitForLoadState('networkidle')` é frágil: esperar pelo que o teste usa. Conferido em 09/12/2026: 30 usos em 13 arquivos de `tests/`, não só no `frontend` (o do `card-brick.net` é do pagamento: fica para o checkout) | `tests/e2e/`, `tests/perf/`, `tests/net/` | revisão final da etapa 8 |
| P-2011 | **feita** (fe59e0d): a fixture compara o texto inteiro (`richTextPlain`) e o perf confere que a foto real saiu do HTML. Antes: `productFixtureIsStale` só compara o 1º parágrafo; o `afterAll` do perf do produto regrava o cache sem conferir que a foto real saiu do HTML | `tests/helpers/catalogFixtures.ts`, `tests/perf/product.perf.spec.ts` | revisão final da etapa 8 |
| P-2012 | **feita** (1d4cc09, conferida em 09/12/2026). Antes: `queryPageBySlug` não usa o `cache()` do React (2 leituras por pedido) | `src/app/(app)/[slug]/page.tsx` | revisão final da etapa 8 |
| P-2013 | **feita** (bbb8c22). Antes: `imageSizes()` separa o `sizes` por `", "`, que quebra com vírgula dentro de `min(…, …)` | `src/lib/imageUsages.ts` | revisão final da etapa 8 |
| P-2014 | Meta de CLS do `/carrinho`; altura máxima da galeria presa (telas baixas); em 320 × 568 o toast cobre o "Ver carrinho completo"; e2e do "Desfazer" no mini-carrinho | `tests/perf/`, `src/components/Cart/` | revisão final da etapa 9 |
| P-2015 | **feita** (3528bfd). `test:e2e` e `test:perf` gravam no mesmo `test-results/` (a prova de um instável se perdeu: `cart.e2e.spec.ts`, foco depois do "Remover"; e LCP da categoria 2964 ms no 1º teste, com a máquina carregada): dar `outputDir` próprio a cada config | `playwright.config.ts`, `playwright.perf.config.ts` | "Pronto" da revalidação (13/11/2026) |
| P-2016 | `guardCartStock` faz `findByID` por linha: agrupar por coleção quando os carrinhos crescerem | `src/collections/Carts/guardCartStock.ts` | `/code-review` da etapa 9 |
| P-2017 | "Desfazer" depois de ir a `/carrinho` devolve o item no fim e sem foco; "Finalizar compra" que troca de link para botão deixa o foco no `<body>` | `src/components/Cart/` | revisão 9D |
| P-2018 | Anel de foco pode ser cortado perto da base da tela em outras páginas (o `scroll-padding-bottom` é só a barra presa) | `src/app/(app)/tokens.css` (`--altura-barra-fixa`), `src/components/Cart/CartSummary.tsx` | etapa 10, Tarefa 12b |
| P-2019 | **feita no código** (eba78d7); a prova por quebra do e2e do frete, do aviso longo e do `test:net` do ViaCEP roda no PC. Antes: Testes fracos ou que faltam da etapa 10: rascunho → publicar por update parcial e SKU vazio; negativas que passam antes de a tela mudar; selo EXEMPLO no teste do aviso longo; `/frete/i` largo demais; o servidor falso importa o seed inteiro; ViaCEP fora de `viaCepBaseUrl()` no teste de rede | `tests/int/shipping-data.int.spec.ts`, `tests/e2e/shipping.e2e.spec.ts`, `tests/e2e/home.e2e.spec.ts`, `tests/int/header.int.spec.tsx`, `tests/helpers/fakeShipping.ts`, `tests/net/melhor-envio.net.spec.ts` | revisão final da etapa 10 |
| P-2020 | Tela do frete: 2 anúncios ao voltar ao carrinho com CEP guardado; preço de 3 dígitos quebra a linha "Entrega" em 320 px; com `handlingDays` 0 o resumo pula ~16 px; 2 selos somam uma linha em 320 px; `mb-3.5` repetido; margem de rolagem no rádio escondido; nome acessível do campo sem "CEP" | `src/components/Shipping/ShippingOptions.tsx`, `src/components/Cart/ShippingCalculator.tsx`, `src/components/Cart/CartSummary.tsx` | revisão final da etapa 10 |
| P-2021 | **feita** (8d7cd60). Texto velho no comentário de `vitest.net.config.mts` (falta Melhor Envio e ViaCEP). Os do `.env.example` ("Postgres (Neon)", "API de Payments", "Used to preview drafts") foram corrigidos na fase 5 da documentação (08/12/2026) | `vitest.net.config.mts` | revisão final da etapa 10 e diagnóstico dos docs (07/12/2026) |
| P-2022 | `quoteCart` lê as configurações de frete e os itens em fila: paralelizar; `melhorEnvioEnv()` roda a cada cotação: guardar o valor validado | `quoteCart` em `src/lib/shipping/quote.ts`, `src/app/(app)/carrinho/frete/route.ts` | `/code-review` da etapa 10 |
| P-2023 | Contornos de cache dos e2e. Conferido em 09/12/2026 no PC: sem o `refreshDevCache` caem 13 e2e (cache com dados velhos), então ele fica; sem o `toPass` da `/shop` o `frontend.e2e` passou numa rodada: tirar depois de confirmar em mais rodadas | `tests/helpers/devCache.ts` | etapa 9 |
| P-2024 | UF vazia da Entrega tem nome "Selecione" só para leitor de tela: conferir no Safari com VoiceOver (computador e iPhone) | `src/components/Checkout/DeliveryForm/` | revisão da G8b (05/12/2026) |
| P-2025 | `keepFocusOnPress`: conferir num celular de verdade (Chrome Android, Safari iPhone) e no Safari do computador que o toque vale de primeira e o teclado não cobre os erros | `src/components/store/` | G10c (05/12/2026) |
| P-2026 | O `sizes` das fotos conta 1176 px de conteúdo, mas o respiro lateral é de 20 px (1200): acertar cálculo e regra juntos, medindo antes e depois. Conferido em 09/12/2026: os dois respiros convivem. Catálogo, produto, carrinho e rodapé usam `max-w-loja px-5` (20 px, conteúdo 1200); o `container` usa 32 px a partir de `md` (1176). Escolher um só | `src/lib/imageUsages.ts`, `docs/04-frontend/imagens.md` (Fotos 4) | auditoria do design (01/12/2026) |
| P-2027 | **feita** (e1f9b42). `pnpm ii` e `pnpm reinstall` usam `--ignore-workspace`, que desliga a regra dos 7 dias (`minimumReleaseAge`); o `reinstall` ainda apaga o lockfile. Tirar os dois scripts | `package.json` | diagnóstico dos docs (07/12/2026) |
| P-2028 | **feita** (6bcba14, 1a5f817 e 5b5a2ed). Configuração sem efeito ou duplicada: `.npmrc` (`legacy-peer-deps` é do npm, o pnpm não a lê; `enable-pre-post-scripts=true` já é o padrão); `pnpm.onlyBuiltDependencies` anulava o `allowBuilds` (o esbuild não compilava); versão do pnpm não fixada (`packageManager`); `tsconfig.json` inclui `redirects.js` e `next.config.js`, que não existem; o ESLint ignora o arquivo `payload-generated-schema.ts` em `src/`, que não existe. Proposta no [ADR 0002](../10-decisoes/adr/0002-fixar-versao-do-pnpm.md) | `.npmrc`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `eslint.config.mjs` | conferência dos docs (08/12/2026) |
| P-2029 | **feita** (5b5a2ed). Duas listas do "código base" que deviam ser uma: `GUARDED` (guardas de token) vigia `src/app/(app)/checkout`, `src/components/Checkout`, `src/components/Shipping` e `src/components/StoreChrome.tsx`; o `BASE_FILES` do ESLint (ícone e foto só pelos componentes da loja) não. Hoje nenhum deles fura a regra | `tests/helpers/guarded.ts`, `eslint.config.mjs` | conferência dos docs (08/12/2026) |
| P-2030 | **feita** (3798343). Duas versões do Tailwind instaladas: `tailwindcss` 4.3.3 (`^4.1.18` no `package.json`) e `@tailwindcss/postcss` 4.1.18 fixo, que compila com o seu próprio `tailwindcss` 4.1.18. Alinhar as duas na mesma versão e rodar as metas de velocidade e o e2e visual | `package.json` | conferência dos docs (08/12/2026) |
| P-2031 | **feita** (043bf74, 33a1b14 e e1f9b42 (`pnpm format:check`)). 22 arquivos de `src/`, `tests/` e `scripts/` fora do formato do Prettier (contados com `prettier --check` em 08/12/2026); nada cobra o formato (nem o "Pronto" nem um script). Formatar de uma vez num commit só de formato e pôr `prettier --check` no "Pronto" e na CI | `.prettierrc.json`, `package.json` | conferência dos docs (08/12/2026) |
| P-2032 | Camada de atualização de dependências, depois da reorganização: ESLint 9 sem suporte (10 é a atual), TypeScript 5.7 (7 é a atual; o `tsconfig.json` já está sem `baseUrl`), Vitest 4 → 5, `@vitejs/plugin-react` 4 → 6, `vite-tsconfig-paths` (usa o `tsconfck`, marcado sem manutenção), `dotenv` 8, `sonner` 1, `lucide-react` 0.x, `@hookform/resolvers` 6. Um pacote ou família por commit, com o "Pronto" inteiro. Conferido com `pnpm outdated` e `pnpm audit deprecations` em 08/12/2026. O Payload já subiu para 3.94.2 com o patch do e-commerce (ad9b2cf) e o Vitest para 4.1.12 (P-1710) | `package.json` | camada de configuração (08/12/2026) |
| P-2033 | **feita** (95c0943; provas do Pronto em 3 níveis): o teste estava certo e a tela também. Os espiões do bloco "onRestored (13D1)" eram zerados num `afterEach` que roda antes do `cleanup` de fora; com a máquina carregada, o aviso atrasado do teste anterior ("com CEP salvo e o CEP recusado": o SEDEX salvo volta com o CEP novo) caía entre o zerar e o fechar a tela e contava no teste seguinte. Agora zerados num `beforeEach`. Prova: o bloco com 14 processos ocupando a CPU falhava 6 de 6; com a troca passou 10 de 10, e o arquivo inteiro passou. Antes: `tests/int/checkout-delivery.int.spec.tsx`, "sem CEP salvo: logo depois de hidratar", falhou 1× na suíte completa (`onRestored` chamado 2× em vez de 1×) e passou em 3 de 3 rodadas sozinho. Na camada de dados (08/12/2026): falhou de novo na suíte completa e em 1 de 3 rodadas sozinho. Achar a causa na camada do checkout | `tests/int/checkout-delivery.int.spec.tsx`, `src/components/Checkout/DeliveryForm/` | "Pronto" da camada de configuração (08/12/2026) |
| P-2034 | **feita** (eae1027). Antes: Seed: se apagar uma foto falhar, o seed para depois de já ter apagado o resto (sem transação, de propósito: os arquivos do Cloudinary não voltam). A rota `/next/seed` só revalida o cache quando dá certo, então o dev segue mostrando categorias e cabeçalho antigos até a próxima rodada. Revalidar num `finally` | `src/app/(app)/next/seed/route.ts` | `/code-review` da camada de dados (08/12/2026) |
| P-2035 | **feita** (f716a2f). Antes: `seedHome` procura a categoria pelo slug e cria a que falta; com o nome único (D-0030), uma "Velas" que já existe com outro slug faz a criação falhar e para o seed da home (e2e e perf). Procurar por slug ou nome | `src/endpoints/seed/seedHome.ts` | `/code-review` da camada de dados (08/12/2026) |
| P-2036 | `test:net`: "Pix aprovado (APRO)" ficou `pending` por 60 s 3 vezes seguidas no PC (09/12/2026) e depois passou 3 vezes; o código do pagamento não mudou. Sandbox do Mercado Pago oscilando: ver na camada do checkout se o teste espera o bastante ou repete | `tests/net/` | `/pronto` no PC (09/12/2026) |
| P-2037 | Vitrine da home em 320 px (dev, com o seed): o selo EXEMPLO cobre "Mais vendido", "-23%" e "Restam 4 unidades", e o preço antigo riscado sai cortado na borda do cartão ("R$ 109"). Conferir com produto real e corrigir o cartão | `src/components/store/ProductCard.tsx` | prints da vitrine no PC (09/12/2026) |
| P-2038 | `tests/int/shipping-calculator.int.spec.tsx` instável com a CPU ocupada no PC (09/12/2026, cad6166): "o cliente esperou no módulo → o foco vai à 1ª opção" com o foco no `<body>` (1 vez no `/pronto`) e "404 → recotação sozinha… Alterar" (1 de 6 rodadas sob carga). Sozinho passa; na nuvem passou 6 de 6 sob carga; no e2da911, 8 de 8. Nem o arquivo nem o componente mudaram na camada de testes e segurança. Achar a causa (o pedido de foco `focusNext` cai num estado intermediário?) | `src/components/Cart/ShippingCalculator.tsx` | `/pronto` no PC (09/12/2026) |
| P-2039 | O `pnpm check:launch` acusa texto em português como inglês: `ENGLISH_ONLY` tem "for" e "order", e reprova o placeholder "Se for presente…" (`DeliveryForm`) e 5 mensagens de erro de `client.ts` ("Criação da order…"). Ajustar a lista ou pôr exceção com motivo; o `client.ts` é de pagamento (camada do checkout). Sem isso a P-2401 nunca sai 0 | `scripts/launch/english.ts`, `src/components/Checkout/DeliveryForm/index.tsx`, `src/payments/mercadopago/client.ts` | conferência dos docs (09/12/2026) |

## 21 — Políticas, LGPD, trocas

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-2101 | A Política de privacidade cita a guarda do CPF do comprador (tentativa e pedido; só o admin lê) para nota fiscal e entrega | `contactFields` em `src/fields/checkoutData.ts` | decisão do dono (24/11/2026) |
| P-2102 | Link da Política de privacidade nas telas do checkout | `src/components/Checkout/CheckoutFooter.tsx` | etapa 11 |
| P-2103 | Prazo de guarda do CPF e o que acontece depois: decidir com o dono e escrever junto | — | etapa 11 |
| P-2104 | Banner de cookies, só se a loja guardar dado no navegador que não seja estritamente necessário (ex.: PostHog); conferir antes o que a loja grava | — | decisão do dono (03/12/2026) |
| P-2106 | Apagar a conta do cliente deixa os endereços salvos dele no banco, com nome, telefone e endereço (`addresses.customer` vira nulo, ON DELETE SET NULL). Decidir com o dono: apagar junto ou manter, e escrever na política | `addresses` do plugin de e-commerce, `src/collections/Users/index.ts` | camada de dados (08/12/2026) |
| P-2105 | WhatsApp ou outro contato real no painel, nas políticas e no rodapé (hoje só o fictício do protótipo) | `brand.whatsapp` em `src/lib/brand.ts`, `src/endpoints/seed/homeExamples.ts` | decisão do dono (03/12/2026) |

## 22 — Produtos reais (dono da loja)

Objetivo da etapa: fotos, textos e preços reais substituem as imagens provisórias do seed (`src/endpoints/seed/*.png`).

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-2201 | A foto do `test:perf` do produto vem de `src/endpoints/seed/tshirt-white.png`: passar para `tests/fixtures/` quando as provisórias saírem | `tests/helpers/productPhoto.ts` | revisão final da etapa 8 |
| P-2202 | Fixtures do e2e: opção desconhecida numa foto vira foto geral em silêncio (reprovar); as 4 mídias do produto 13 são gravadas antes de saber se o produto existe | `tests/helpers/catalogFixtures.ts` | revisão final da etapa 8 |
| P-2203 | Nome longo de categoria quebra em duas linhas no menu: conferir em 1440 com os nomes reais | `src/components/Header/` | revisão final da etapa 9 |
| P-2204 | Sem foto, as miniaturas do carrinho (84 px) e do mini-carrinho (52 px) cortam o nome que entra no lugar: conferir com as fotos reais | `fallbackLabel` do `StoreImage`, `src/components/Cart/CartLine.tsx` | revisão final da etapa 10 |
| P-2205 | O dono revisa a lista de sinônimos da busca (global "Catálogo") | `src/globals/Catalog.ts`, seed em `src/endpoints/seed/index.ts` | etapa 7 |
| P-2206 | Decisão final de preços (escopo 9) | `src/lib/payment.ts` | escopo |

## 23 — Domínio, hospedagem, nota fiscal (dono da loja)

| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-2301 | Logs de acesso da hospedagem sem a query string das URLs (2ª camada; o segredo do carrinho já vai no cabeçalho, mas o link do pedido ainda leva token na URL, P-1314) | hospedagem | decisão do dono (07/12/2026) |
| P-2302 | Avaliar o plugin ou MCP oficial da Cloudflare (DNS e chaves do Turnstile); instalar só com OK do dono | — | decisão do dono (24/11/2026) |
| P-2303 | Tempo máximo de função na hospedagem ≥ 100 s (o caminho mais longo do pagamento soma 90 s; `PAYMENT_DEADLINE_MS`) | `src/lib/checkout/deadline.ts` | etapa 11, G10a-1 |
| P-2304 | A trava de 1 leitura do Mercado Pago a cada 10 s por referência fica na memória do processo: em serverless vale por instância (sem risco de dinheiro) | `src/lib/checkout/status.ts` | etapa 11, Tarefa 8 |

## 24 — Checklist e compra real

Tudo desta etapa está no [checklist de lançamento](lancamento.md).

## Ao atualizar o Payload

| ID | Conferir | Onde |
| --- | --- | --- |
| P-9001 | O e2e `admin-locale` depende de classes internas do Payload (`doc-controls__meta`) | `tests/e2e/admin-locale.e2e.spec.ts` |
| P-9002 | O patch do plugin de e-commerce vale só para a versão exata 3.94.2: refazer as duas mudanças (`refreshCart` e o segredo no cabeçalho) no patch novo | `patches/@payloadcms__plugin-ecommerce@3.94.2.patch`, `tests/int/plugin-refresh-cart.int.spec.tsx` |
| P-9003 | Alertas altos do happy-dom: ver P-1710 | — |
