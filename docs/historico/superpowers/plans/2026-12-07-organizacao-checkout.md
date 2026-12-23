# Organização do checkout (etapa 11.1) — pendências da etapa 11

> Plano **executado** da etapa 11.1 (D-0014), fechada em 21/12/2026 dentro da auditoria do checkout (D-0063): os itens das seções 1 a 4 estão nas [pendências fechadas](../../pendencias-fechadas.md), P-1111 a P-1115; os das seções 5 e 6 foram descartados em bloco na P-1116, e 3 deles têm [pendência própria](../../../02-planejamento/pendencias.md): P-2057, P-2059 e P-2303. Em conflito com a documentação de regra ([índice](../../../README.md)), vale a regra. Os caminhos e as linhas são os da época.

A etapa 11 fechou enxuta por decisão do dono (07/12/2026). O que não é dinheiro nem dado do cliente passou para cá, item por item. A triagem de origem (`batch-triage.md`, 03/12/2026) fica só na pasta local de registro (`.superpowers/`, fora do git); as linhas abaixo foram copiadas dela. **Os números de linha são de 03/12/2026: reler cada item no código antes de mexer** (vários já mudaram de lugar).

Regras da etapa 11 que continuam valendo: teste antes do código e prova de quebra; revisão por risco (pagamento ou segurança = completa; só testes = prova de quebra + `pr-test-analyzer`); nenhum texto novo para o cliente sem o OK do dono.

## 1. Divisão do `initiatePayment.ts`

`src/payments/mercadopago/initiatePayment.ts` (~900 linhas). Commit 1 só de movimento (nenhum comportamento muda, testes iguais; `code-reviewer` com `git diff --color-moved`); commit 2 as simplificações (`code-simplifier` só nele). Antes: Explore de quem importa o arquivo (`cancelPix`, `CheckoutDeps`, `initiatePayment`, os textos).

## 2. Pagamento anterior "sendo conferido" (503) e a validade do pagamento pendente

- **Opção 1 do dono para o 503** "Estamos conferindo seu pagamento anterior. Não pague de novo." (07/12/2026), em cima do código dividido (item 1): código próprio no 503; a tela fica sem botão de pagar, mas nunca trava. Rota nova só de leitura `POST /checkout/anterior` (mesmo acesso do Pix aberto) → `comprado` (Confirmação), `conferindo` (segue sem botão de pagar) ou `livre` (o pagamento volta). A tela consulta na hora e a cada 5 s por até 2 min 30 s, depois só pelo botão "Conferir" (só consulta, nunca cobra, nunca cancela Pix). No Mercado Pago, no máximo 1 leitura a cada 10 s por carrinho. Condições do dono: a liquidação continua pelo mesmo `settlePayment` (nenhum caminho novo de criar pedido; só um ponto de entrada novo) e a lista de "Orders are created only…" do `CLAUDE.md` é atualizada; a rota entra na lista do limite por IP da etapa 17; testes dos dois casos do 503 (o que resolve em segundos: leitura do MP que falhou; e o outro: aprovado sem pedido, tentativa sem referência); revisão PAGAMENTO completa + `/security-review`.
- **Centralizar a validade do pagamento pendente**: uma regra só para "este pagamento/QR ainda vale para o checkout da tela" (hoje espalhada entre `pixOutdated`/`useOutdatedPix` em `PixPanel.tsx`, o `pix-aberto`, o `shippingForCharge` e o `usePaymentAttempt`), incluindo a troca de CEP na Entrega no meio do "Pagar" (mesmo serviço e valor, outro prazo: hoje o prazo da recotação do endereço antigo pode ser gravado com a marca; se corrige no próximo clique).

## 3. Blocos B, C e D do G11b e o G11d

### G11b (testes)

| Fonte | Item | Classe | Prova / arquivo:linha de hoje | Grupo |
|---|---|---|---|---|
| p:196 (2) | nomes de teste repetidos em `checkout-api` | vale | `tests/int/checkout-api.int.spec.ts:339` e `:432` | G11b |
| p:389 | muitos itens empurram o rodapé (sem teste) | vale | `checkout-payment.e2e.spec.ts:223` | G11b |
| p:396 | teste: consulta em voo abortada ao esconder | vale | `tests/int/checkout-pix.int.spec.tsx:785` | G11b |
| p:396 | teste: 400 do pix-aberto | vale | `checkout-pix.int.spec.tsx:1020` | G11b |
| p:396 | teste: token novo depois do 403 | vale | `checkout-pix.int.spec.tsx:720-724` | G11b |
| p:398 | teste: callback do Turnstile depois do prazo | vale | `checkout-pix.int.spec.tsx:1830` | G11b |
| p:433 A3 | teste de duplo envio não prova "nada resolve antes" | vale | `tests/int/checkout-card.int.spec.tsx:842-848` | G11b |
| p:433 A4 | testes do cartão sem `requestFocus` | vale | `checkout-card.int.spec.tsx:819`, `:989` | G11b |
| p:434 B5 | testes do cartão para status 0 e 5xx | vale | `checkout-card.int.spec.tsx:1001` (confirmando/em_andamento já cobertos) | G11b |
| p:474 (1) | teste do Turnstile não guarda mais o `settled` | vale | `checkout-pix.int.spec.tsx:1868-1884` × `useTurnstile.ts:152` | G11b |
| p:485 | `flush` duplicado | vale | `tests/int/brick-a11y.int.spec.ts:299` × `:308` | G11b |
| p:499 (3) | teste de perf do `no-store` não lista a Confirmação | vale | `tests/perf/checkout-cache.prod.spec.ts:15-19` | G11b |
| p:509 | sem teste que trave o nome da chave `cart_secret` | vale | `purchasedCart.ts:10` | G11b |
| p:509 | e2e só cobre a corrida do StrictMode de dev | vale | `playwright.config.ts:62` | G11b |
| p:516 | teste 1: URL conferida antes do `aguardando` | vale | `tests/e2e/checkout.e2e.spec.ts:478-479` | G11b |
| p:516 | nome exato do QR depois do `frete_mudou` | vale | `checkout.e2e.spec.ts:667-668` | G11b |
| p:516 | teste 4 `toHaveLength(1)` frágil e sem fim pago | vale | `checkout.e2e.spec.ts:698` | G11b |
| p:516 | aviso `frete_mudou`: 44 px + 320 px | vale | `checkout.e2e.spec.ts:661-663` | G11b |
| p:516 | axe na Confirmação `em_analise` | vale | `checkout.e2e.spec.ts:610-614` | G11b |
| p:516 | título do teste 6 | vale | `checkout.e2e.spec.ts:738` (incerto) | G11b |
| p:554 | campo do código pode encolher sem ser visto (≥ 64 px) | vale | `checkout-payment.e2e.spec.ts:558` | G11b |
| p:554 | validade por `p:last-child` | vale | `checkout-payment.e2e.spec.ts:564` | G11b |
| p:554 | só compara com a borda do painel | vale | `checkout-payment.e2e.spec.ts:553-558` | G11b |
| p:623 (1) | barra do celular só em R$ 0,00 | vale | `tests/e2e/cart.e2e.spec.ts:707-710` | G11b |
| p:623 (2) | anunciador do Subtotal mudo no "−" ainda acima do estoque | vale | `tests/int/mini-cart.int.spec.tsx:959-1006` | G11b |
| p:623 (3) | `cartSummary` 2+2 linhas, estoque 3 | vale | `tests/int/cart-lines.int.spec.ts:374-436` | G11b |

### G11d

| Fonte | Item | Classe | Prova / arquivo:linha de hoje | Grupo |
|---|---|---|---|---|
| p:35 | token falso do Turnstile repetido nos testes int e net | vale | `tests/int/mercadopago-initiate.int.spec.ts:170`, `mercadopago-initiate-body-cap.int.spec.ts:249`, `tests/net/mercadopago.net.spec.ts:89` (o helper existe: `tests/helpers/fakeTurnstile.ts:10`) | G11d |
| p:215 M1 | `axe-core` como devDependency (dono aprovou, p:217) + tipos do pacote | vale | `tests/helpers/axe.ts:16`; `package.json` sem `axe-core` | G11d |
| p:216 | `tests/helpers/axe.ts` ignora `incomplete` sem comentário | vale | `tests/helpers/axe.ts:31` | G11d |
| p:249 | rota falsa de cotação repetida em 3 specs | vale | `checkout-delivery.int.spec.tsx:98`, `shipping-calculator.int.spec.tsx:81`, `shipping-options.int.spec.tsx:237` | G11d |
| p:285 | `untilAborted` repetido em 3 specs | vale | `shipping-calculator.int.spec.tsx:89`, `checkout-delivery.int.spec.tsx:114`, `shipping-options.int.spec.tsx:249` | G11d |
| p:312 (a) | helpers e2e de carrinho repetidos | vale | `tests/e2e/shipping.e2e.spec.ts:105`, `cart.e2e.spec.ts:83/149/157`, `tests/helpers/checkoutE2e.ts:71` | G11d |
| p:312 (b) | helper `useCatalogFixtures` | vale | `cart.e2e.spec.ts:52` | G11d |
| p:312 (c) | helper `DropsSavedCartKeyOnMount` | vale | `checkout-state.int.spec.tsx:385`, `cart-state:251`, `purchased-cart-watch:288` | G11d |
| p:312 (d) | `expectDeliveryReady` + URL | vale | `checkoutE2e.ts:156` | G11d |
| p:312 (e) | carrinho de convidado pelo `beforeAll` via API | vale | `checkoutE2e.ts:162` | G11d |
| p:312 (f) | espera do toast só no teste de toque | vale | `checkoutE2e.ts:158` (incerto) | G11d |

## 4. Divisão dos 4 arquivos de teste grandes

`tests/int/mercadopago-initiate.int.spec.ts` (~3550 linhas), `tests/int/checkout-delivery.int.spec.tsx` (~2920), `tests/int/checkout-card.int.spec.tsx` (~2790) e `tests/int/checkout-pix.int.spec.tsx` (~2640). Prova: a mesma contagem de testes antes e depois (`verification-before-completion`), nenhum teste mudado.

## 5. G12 (docs)

| Fonte | Item | Classe | Prova / arquivo:linha de hoje | Grupo |
|---|---|---|---|---|
| p:98 (3) | spec Servidor 1: ordem das conferências sem "→ total visto" | vale | `docs/superpowers/specs/2026-11-16-checkout-design.md:54` | G12 |
| p:116 (2) | `StoreChrome` sem comentário apontando a exceção de foco | vale | `StoreChrome.tsx:40` × `scripts/contrast/focus.ts:53-54` | G12 |
| p:189 (2) | comentário sobre os limites do teste de tipo `toExtend` | vale | `tests/int/checkout-api.int.spec.ts:445` | G12 |
| p:205 (4) | plano `:41` aponta para linhas velhas (`Cart/useShippingQuote.ts:127`, `OptionCard :159`) | vale | `docs/superpowers/plans/2026-11-16-checkout.md:41` | G12 |
| p:215 M2 | `docs/stack.md` diz axe só no e2e (hoje também no Vitest) | vale | `docs/stack.md:27`, `:66` | G12 |
| p:221 | comentário ambíguo do foco por chave no `ErrorSummary` | vale | `ErrorSummary.tsx:52` | G12 |
| p:299 | comentário "(o foco está nele)" sem foco no teste | vale | `checkout-delivery.int.spec.tsx:1565` | G12 |
| p:311 | comentários velhos "dev perde o carrinho" | vale | `tests/e2e/cart.e2e.spec.ts:22`, `shipping.e2e.spec.ts:26`, `tests/helpers/fakeEcommerce.tsx:8` | G12 |
| p:413 | design-system: "arquivo oficial do Banco Central" | vale | `src/app/(app)/design-system/_sections/IconsSection.tsx:14-15` | G12 |
| p:474 (4) | comentário no arquivo de exemplo de ambiente: chave pública obrigatória em produção | vale | arquivo sem mudança desde `089d801` (git log; conteúdo não lido, regra do hook) | G12 |
| p:482 | comentário velho "o script que falhou já saiu" | vale | `src/components/Checkout/useMercadoPago.ts:100` | G12 |
| p:499 (4) | título da aba: spec "Pedido confirmado — …" × código "Pedido — Finalizar compra" | vale | spec `:68` (o código está certo) | G12 |
| p:509 | comentário "única leitura" do `useCartState` falso | vale | `src/components/Cart/useCartState.ts:13` | G12 |
| p:536 (1) | `claude-tools.md`: "só conecta o MCP na hora…" (o agente não tem ferramenta de MCP) | vale | `docs/claude-tools.md:278`; agente `mp-integration-expert.md:6` (`tools:` sem MCP) | G12 |
| p:543 (1) | comentário quebrado no meio da frase | vale | `CheckoutSummary.tsx:121-122` | G12 |
| p:543 (2) | comentário do `TotalAnnouncer` "página pronta" | vale | `CheckoutSummary.tsx:136` | G12 |
| p:543 (3) | `design.md` Checkout 9 sem o "confirmando" | vale | `docs/design.md:249-252` | G12 |
| p:551 | `melhorEnvio.ts:181` × `:182` no roadmap | vale | `docs/roadmap.md:95` cita `:181` (comentário); o log está em `:182` | G12 |
| p:551 | alerta do Turnstile sem `turnstile.ts:97` | vale | `docs/roadmap.md:96` | G12 |
| p:571 | linhas velhas no roadmap (`page.tsx:85/:190`; `initiatePayment.ts:687`) | vale | `docs/roadmap.md:39` (hoje `:86`/`:195`), `:96` (hoje `:690`) | G12 |
| p:583 / codex-11D RARO | spec `:68` título da aba | = p:499 (4) | — | G12 |
| p:609 (4) | comentário "na página seguinte" na Confirmação | vale | `ConfirmationView.tsx:267-269` | G12 |
| p:610 | logado com chave velha Z + carrinho comprado X: reload pode repetir | vale | anotar na etapa 13 (`docs/roadmap.md:51` não cobre) | G12 |
| p:622 | plano velho do carrinho diz subtotal = ok + acima do estoque | vale | `docs/superpowers/plans/2026-11-11-carrinho.md:115` | G12 |

Mais, do registro da etapa 11: `docs/claude-tools.md` (Neon 3.0.11 sem `neon-postgres-branches`/`-egress-optimizer`, com `neon-realtime`; hashes de context7, pr-review-toolkit e claude-md-management; Artifact virou o MCP `claude-artifacts`; faltam `SendToProjectContext`, `McpTaskCheck`, as ferramentas de recursos MCP e o plugin embutido `cc-plugin-agents-md`; o fluxo inline da etapa 11; o MCP do Mercado Pago na conta vendedor de teste); notas do código de rastreio (etapas 12 e 14) e do rollback do deploy (etapa 23); a regra "o OK do grupo cobre os revisores" no `CLAUDE.md`.

## 6. Minors adiados do fechamento da etapa 11

Triagem de 07/12/2026 (os Minors registrados depois da triagem de 03/12). Corrigidos no fechamento, por envolverem dinheiro: pagamento aprovado numa tentativa já cancelada ou vencida agora vai ao log de erro ("Pagamento aprovado sem pedido"); o `pix-aberto` só reabre o Pix quando o Mercado Pago cobra o valor da tentativa; o alerta de cobrança dupla aponta a compra da mesma versão do carrinho. Nenhum envolvia dado do cliente. O resto, por assunto:

**Pagamento e Pix (tela e servidor)**
- `total_mudou` com a releitura do carrinho falhando (rede caída): o QR antigo fica à vista e pagável com o total de antes (o mesmo do resumo, que não foi relido); esconder o QR com a mensagem do servidor e "Tentar de novo", sem trocar a marca do servidor.
- Troca de CEP na Entrega no meio do "Pagar" com o mesmo serviço e valor: o prazo da recotação do endereço antigo é gravado com a marca (vai para o item 2, validade do pagamento pendente).
- O cartão que esperou o "Gerar código Pix" manda o frete do clique (decisão do bloco A); se o Pix gravou um prazo menor nesse meio-tempo, o `seenMaxDays` vai maior que o do resumo.
- Servidor recota duas vezes (o Pix recebeu A, o cartão recebe B): o cartão acaba em `left` calado (o Brick mostra o total novo; nada é cobrado sem vê-lo).
- O cartão que esperou o Pix ainda vai ao servidor depois de o Pix responder "sendo confirmado" (uma ida e um token a mais; o servidor responde o mesmo 409).
- `paymentSent` marcado antes do `toOrderBody` (um `RangeError` sem chamada ao MP vira "sendo confirmado").
- `cardLost` não confere de quem é a espera que acabou; o "Conferir" não tem saída quando o acesso ao carrinho some no meio (F5 resolve; o servidor protege).
- Melhor Envio com `prazoMin > prazoMax`: a tela nunca grava o prazo e cada "Confirmar" recebe `frete_mudou` de novo (recusar esse formato em `melhorEnvio.ts`).
- A marca do frete em memória com mais de 300 caracteres (impossível hoje, ~90) leva a guarda ↔ Entrega em laço; a marca vazia `''` é aceita no armazenamento e ignorada pelo portão (só editando o armazenamento à mão); o formato da marca em dois lugares (um `confirmMessageSchema`).
- O Pix reaberto promete o prazo gravado (menor) dentro dos 60 min dele (decisão 2b).
- O "uma vez por código" do QR desatualizado vale por página aberta; o pedido de cancelamento depois de reabrir pode só reabrir (o teste confere só a contagem); o aviso "cancelado" do código aposentado é anunciado e leva o foco, contradizendo a mensagem à vista.
- `createAttempt` roda `sameItems` antes das conferências de "sendo confirmado"/"em andamento" ("total mudou" enganoso com um cartão em análise); "total mudou" com os mesmos centavos (itens trocados ao mesmo preço); `pix-aberto` responde `{ reference: null }` quando o `cancelPix` o acha pago (a tela segue para um pagamento novo → "já comprado"); cancelamento + releitura até ~31 s contra os 10 s da espera da tela.
- O `settle.ts`: `theOrder` compara ids diferenciando maiúsculas; `amountOf` aceita só até 2 casas decimais (falha fechada, com o alerta "valor diferente").
- Confirmação: o fim da validade e um "pago" no mesmo instante anunciam "venceu" com o título de pago; o servidor mantém "aguardando" sem QR quando o MP aprovou e o pedido falhou (o QR, já pago, fica até a validade); o Pix reaberto (F5) ainda diz "vale por 60 minutos".
- Das correções de dinheiro do fechamento (re-revisão de `6d04115`): a releitura do `approve` com o `req`, se um dia um chamador abrir transação antes do `settlePayment`, engole no `.catch` um erro que já desfez a transação dele (relançar quando `!shouldCommit`; hoje nenhum chamador faz isso, e o comentário deve dizer que o caso é futuro); falta o teste do Pix com outro valor pago no meio do cancelamento (esperado `ignored`, nenhum pedido).
- Das correções de dinheiro do fechamento: o erro "Pagamento aprovado sem pedido" sai a cada liquidação do mesmo pagamento (webhook repetido, estado, novo pagamento; o alerta do Sentry da etapa 19 agrupa); falta o caso de moeda diferente de BRL no teste do `pix-aberto`; nenhum teste de cobrança dupla grava `cartVersion: 0` (o caso real da produção: o `initiatePayment` sempre grava).
- O alerta do Pix pagável: status não fechados além de `pending` (`in_process`) só avisam (alertar em todo status não fechado e pôr o `status` no log); o `refusePurchased` não passa a última leitura (alerta falso para um Pix vencido quando a releitura falha); o `getPayment` do `pix-aberto` que lança antes do cancelamento só registra "Pix aberto: falhou".

**Testes**
- Do passo 2 (e-mail da conta): `auth.user = undefined` é o estado "carregando", não "convidada" (tirar a linha); teste quase igual ao do e-mail já no estado (dizer a diferença no nome ou `test.each`); a variável de ambiente restaurada como `"undefined"` quando não existia (apagar); o teste da rota para no anti-robô (o `payer.email` fica com o teste do adaptador; comentar).
- Do QR desatualizado: "o total volta a bater" não prova nada; o teste do 400 do `pix-aberto` confere só o status; o alerta do Pix pagável usa `toHaveBeenCalledWith` (não prova "um só"); sem teste de `in_process`; o teste do "Confirmar" velho só no Cartão (o Pix usa o mesmo `confirmShown`).
- A trava de log: formas que nenhuma versão pega (`payload['logger'].error(…)`, `logger.child({}).error(…)`, `.then(ok, (r) => console.error(r))`, `.catch(onFail)` declarado em outro lugar, o erro copiado para outra variável); o `step` abreviado aceita qualquer valor; a trava da referência não pega objetos inteiros (`tx`, `transaction`, `payment`, `mercadopago` sem `.id`).
- O teste do relógio da janela da busca (28/02, 29/02 em ano bissexto, 01/03, virada de mês e de ano; o dono não dispensou o achado de fevereiro).
- Dívida dos 90 s numa requisição do pagamento (decidir com o dono no deploy, etapa 23).
