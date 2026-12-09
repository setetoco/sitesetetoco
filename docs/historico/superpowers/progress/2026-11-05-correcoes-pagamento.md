# SDD ledger — plan: docs/superpowers/plans/2026-11-05-correcoes-pagamento.md

> Histórico, só leitura: diário de trabalho da etapa, em inglês curto. Copiado de `.superpowers/` (pasta local, fora do git) em 09/12/2026, sem mudar o texto. Os caminhos citados são os da época; os relatórios, briefs e diffs citados não foram guardados.

Spec: achados da revisão externa (texto no cabeçalho do plano), confirmados no código em 05/11/2026.
Ruling: branch fix-etapa-5-pagamento no checkout principal, sem worktree — padrão da etapa 6 — custo: nenhum.
Ruling: dono pediu "toda correção", inclui o achado 5 (muda o banco: colunas opcionais) — custo: push automático do Payload no banco de dev.
Pre-flight scan:
| Par/Tarefa | Produz × consome | Achado |
| T1×T2 | T1 produz mercadopago.reference; T2 busca por ela | coerente |
| T1×T4 | ambos em initiatePayment.ts (schema × criação) | áreas distintas, sequencial |
| T1×T5, T2×T5 | settle.ts/initiatePayment.ts/plugins/index.ts | sequencial; T5 copia itens no approve já alterado por T2 |
| T3 | só amount.ts | coerente |
| T6 | docs + provas | coerente |
| Cada tarefa | testes × código | coerentes; T2 testes de tempo via createdAt na Local API |
Models: implementers opus/high; reviews opus/high; fix rounds fable (preferência do dono).
Task 1: dispatched (base 69c199e, opus/high)
Task 1: implemented (57641f8) DONE_WITH_CONCERNS — legacy tx sem reference ignoradas; coluna nova precisa de migração em prod (etapa 16); guarda !external_reference sem teste; 2 logs no valor divergente
Task 1: review 1 — spec ✅, quality Approved
Task 1: minor (deferred): warn "pagamento sem transação" também sai quando a recuperação recusa por valor (log enganoso)
Task 1: minor (deferred): pagamento rejected/cancelled com valor divergente deixa a transação pending para sempre (Task 2 reconcilia)
Task 1: minor (deferred): mercadopago.reference com index mas sem unique
Task 1: minor (deferred): guarda !external_reference sem teste próprio; fake gateway não falha se find != 1 doc
Task 1: complete (commits 69c199e..57641f8, review clean)
Task 2: dispatched (base 57641f8, opus/high)
Task 2: implemented (ce8612f) DONE_WITH_CONCERNS — int 1487, net 15
Ruling: searchPayments devolve PaymentSearchResult[] (tipo real do SDK) em vez de PaymentResponse[] — o tipo do plano exigiria cast — custo: nenhum
Ruling: purchasedAt do carrinho por troca atômica no approve (em vez de leitura) — a leitura deixava 2 webhooks simultâneos passarem, provado — custo: nenhum
Ruling: StockIssueAlert dizendo "faltou estoque" no pagamento em dobro é texto falso ao dono → corrigir no fix round da Task 2 — custo: 1 linha
Ruling: Pix pendente achado na busca (tentativa sem resposta) bloquearia o carrinho 1 h → Pix pendente não conta como cobrança: fecha a antiga como failed e segue (approve aceita failed; pagamento em dobro vira pedido marcado) — custo: fix round
Ruling: clique duplo sem transação anterior gravada (janela entre as duas leituras) fica como está — botão já bloqueia no navegador; trava no banco seria escopo novo — custo: raro, cai na rede do pagamento em dobro
Task 2: note: home-seed.int.spec.ts falhou 1× sem teste falho na 1ª rodada do test:int (não reproduziu) — vigiar nas provas finais
Task 2: review 1 — spec ✅, quality Needs fixes (1 Important: cartão rejected na criação vira 409 falso)
Task 2: minor (deferred): erro de banco antes do createPayment mostra mensagem de 'confirmar pagamento' (imprecisa, sem dano)
Task 2: minor (deferred): janelas de corrida restantes (clique duplo sem tentativa gravada; Pix com paymentId + cartão antes do commit do webhook) caem no DOUBLE_PAYMENT — trava por carrinho fica para etapa 11
Task 2: minor (deferred): cartão in_process sem webhook bloqueia o carrinho sem prazo (raro)
Task 2: minor (deferred): home-seed.int.spec.ts instável 1× — investigar nas provas finais
Ruling: fix round com Fable (preferência do dono para correções) em vez de retomar o implementador — custo: contexto novo lê o relatório
Ruling: Fable bateu o limite (429) no fix round 1 sem mudar arquivos → retomar o implementador original (opus/high), como o dono escolheu na etapa 6 — custo: correções em Opus, não Fable
Task 2: fix round 1 implemented (dabbaca, opus) — int 1501, net 16; busca sandbox 218-224 ms; home-seed.int instável 2/4 rodadas (investigar)
Task 2: fix round 1/5 (5 addressed, 0 open; commits ce8612f..dabbaca)
Task 2: minor (deferred): cancelled na criação não distingue expired (só rótulo)
Task 2: minor (deferred): teste net deixa Pix pendente no sandbox (inofensivo)
Ruling: investigar home-seed.int instável na Task 6 (antes das provas finais), com systematic-debugging — não é do pagamento e rodar em paralelo com os implementadores mexeria no mesmo banco de teste — custo: Task 6 maior
Task 2: complete (commits 57641f8..dabbaca, review clean)
Task 3: dispatched (base dabbaca, opus/high)
Task 3: implemented (4b15143) — int 1505 ok, home-seed.int falhou de novo como arquivo (3ª vez); aguardando decisão do dono sobre processo mais leve
Owner: processo completo, Task 5 agora 2026-11-05T15:47:57-03:00
Task 3: review 1 — spec ✅, quality Approved
Task 3: minor (deferred): amount.ts:114 `!product ||` redundante (e product! na 129)
Task 3: minor (deferred): sem teste "mesma variação 2+3=5 passa"
Task 3: complete (commits dabbaca..4b15143, review clean)
Task 4: dispatched (base 4b15143, opus/high)
Task 4: implemented (5528835) — int 1518, home-seed não falhou
Ruling: sem payment / payment {} mantém "Forma de pagamento indisponível. Escolha Pix ou cartão." (já pt-BR, mais útil; teste antigo depende) em vez de "Dados de pagamento inválidos." — custo: nenhum
Task 4: review 1 — spec ❌ só no desvio já decidido (Ruling acima), quality Approved
Task 4: minor (deferred): .min/.regex com error redundante (herda do schema) — inofensivo
Task 4: complete (commits 4b15143..5528835, review clean)
Task 5: dispatched (base 5528835, opus/high)
Task 5: implemented (b2addaf) — int 1521, net 16, home-seed ok
Ruling: telas de pedido (conta do cliente, find-order, OrderItem do exemplo) seguem mostrando o nome atual pela relação — são refeitas na etapa 13 e os e-mails nascem na 12: anotar no roadmap (Task 6) que usem title/unitPrice gravados — custo: até lá, tela antiga do exemplo mostra o nome atual
Task 5: review 1 — spec ✅, quality Approved
Task 5: minor (deferred): readOnly só no painel (admin pode mudar title/unitPrice pela REST)
Task 5: minor (deferred): unitPrice é sem desconto do Pix — documentar no JSDoc de itemSnapshot.ts
Task 5: minor (deferred): validação de unitPrice testada só em transactions; teste "renomear" prova pouco (quebra de propósito é a prova)
Task 5: complete (commits 5528835..b2addaf, review clean)
Ruling: Task 6 inclui investigar home-seed.int instável (systematic-debugging) antes das provas finais — "Pronto" exige zero instáveis — custo: Task 6 maior
Task 6: dispatched (base b2addaf, opus/high)
Task 6: implemented (b3f1bd6, eabcf6f, 6b946b2) — todas as provas ok; causa do home-seed instável: product-data.net apaga categorias e deixa submenus null; cleanup corrigido + teste
Task 6: review 1 — spec ✅, quality Approved
Task 6: minor (deferred): cleanup.int não apaga a categoria de teste se falhar antes; supõe megaMenus inicial sem null (comentar)
Task 6: minor (deferred): roadmap etapa 20 não registra a causa achada do home-seed (afterAll) — acrescentar frase
Task 6: minor (deferred): linha longa em itemSnapshot.ts com o check-launch-ok
Task 6: complete (commits b2addaf..6b946b2, review clean)
Final review: dispatched (c374781..6b946b2, opus/high)
Code review (/code-review high): 10 achados em .superpowers/sdd/2026-11-05-correcoes-pagamento/code-review-findings.md — aguardando revisão final para uma rodada única
Final review: done (opus) — With fixes: I1 (gravações não atômicas → DOUBLE_PAYMENT falso); minors M1–M4; triagem do ledger: nenhum minor bloqueia
Ruling: uma rodada única para I1 + M1 + M2/CR4 + M4 + CR1–CR4, CR6–CR10 — achados do /code-review entram na mesma rodada (regra 8 do Pronto) — custo: rodada maior
Ruling: CR5 (transações de dev sem reference) não corrigido — dado só de dev/teste, produção começa limpa; nota no roadmap — custo: carrinho de teste antigo pode travar (apagar à mão)
Ruling: CR1 resolvido por "insere e reconfere, menor id segue" sem coluna nova — custo: se errado, clique duplo ainda cai na rede DOUBLE_PAYMENT
Final fix wave: dispatched (base 6b946b2, fable/high; fallback opus se limite)
Ruling: Fable bateu o limite (429) na rodada final sem mudar arquivos → mesma rodada em opus/high — custo: correção em Opus
Final fix wave: done (6b946b2..a4d9a59, opus) — int 1539, net 16, build ok; DONE_WITH_CONCERNS
Ruling: CR1 por trava na linha do carrinho até o commit (em vez de "menor id segue", que o implementador provou falho: id no INSERT, visibilidade só no COMMIT) — custo: nenhum esquema novo; se a trava falhar, rede DOUBLE_PAYMENT
Ruling: in_mediation conta como cobrança viva — dinheiro retido em disputa — custo: carrinho preso até a disputa
Ruling: residuais aceitos (webhook aprova outra tentativa entre o commit e o createPayment → DOUBLE_PAYMENT; cartão estornado sem webhook / tentativa aprovada sem webhook → 409 até o webhook) — nunca cobram 2× sem rede nem perdem pagamento — custo: carrinho travado / reembolso manual em casos raros
Final fix wave re-review: all addressed (A–K), no new Critical/Important
Final: minor (parked): teste de clique duplo — prova por mutação provável, não garantida (lado verde é determinístico)
Final: minor (parked): createAttempt fixa 'transactions' em vez de transactionsSlug (mesmo valor)
Final: parked — fechamento por 4xx no catch usa payload.update sem guarda pending — Ruling: 4xx = MP não criou nada, sem webhook — custo: nenhum prático
Final: parked — Pix antigo travado como processing pelo webhook enquanto cartão novo é cobrado → DOUBLE_PAYMENT — Ruling: rede de segurança + reembolso manual (etapa 15) — custo: reembolso raro
Final: parked — cartão estornado/contestado lido no D trava o carrinho com 409 — Ruling: seguro (não cobra), raro; etapa 14 — custo: carrinho preso
Provas finais (09/11/2026): contrast 54/54; test:perf 5/5 (LCP 2304 ms, CLS 0.0003, INP 72 ms); test:e2e 1ª rodada 100 ok + 1 instável (admin-locale "datas no formato brasileiro": clique no produto não navegou em 30 s, ficou na lista); 2ª rodada completa 101/101 sem instável
Investigação do instável: spec sozinho 3× ok (~1,3 s), com .next/dev apagado ok (1,4 s), suíte inteira de novo ok — não reproduz; candidato não provado: 1ª rodada depois de 4 dias com cache .next/dev antigo (2 GB). Nenhuma correção aplicada (seria remendo sem causa); se voltar, gravar com --trace=retain-on-failure
Code review 2 (/code-review high 6b946b2..a4d9a59, 09/11/2026): 10 achados; novos reais CR2-1 (Pix com QR pulado), CR2-2 (aprovado sem webhook → 409 eterno), CR2-3 (charging falha aberta), CR2-4 (mensagem IN_PROGRESS enganosa); resto já aceito ou só otimização
Owner: corrigir CR2-1..4 numa rodada só (09/11/2026)
CR2 fix: dispatched (base a4d9a59, fable/high; fallback opus se limite)
CR2 fix: done (a4d9a59..ff59ae9, fable) — int 1541 + 1 falha fora do escopo (pnpm-release-age expirou 08/11), net 16, knip ok; DONE_WITH_CONCERNS
CR2 fix: review 1 (opus) — spec ✅ nas 4, quality Approved, 0 Critical/Important
CR2: minor (parked): sem teste de getPayment falhando após busca achar approved (503)
CR2: minor (parked): aprovado ignorado pelo settle (valor divergente) → 409 IN_PROGRESS sem prazo — dado anômalo, logger.error, não cobra
CR2: minor (parked): teste da correção 4 'succeeded' não marca o carrinho (prova o ramo do createAttempt, não a trava)
CR2: minor (parked): getPayment por Pix antigo com QR a cada nova tentativa — aceitável
CR2 fix: complete (a4d9a59..ff59ae9, review clean); pendente: pnpm-release-age expirado (decisão do dono)
Pronto (09/11/2026, HEAD fba346d): lint 0 erros, tsc, contrast, knip, int 1542/1542, net 16/16, e2e 101/101 sem instável, build, perf 5/5 (LCP 2288, CLS 0.0003, INP 72) — tudo verde
Revisão do Codex (09/11/2026): 4 achados conferidos e reais — CX1 Pix com QR < 2 min não lido (alto), CX2 guarda do banco de teste compara texto (médio), CX3 dois ts no x-signature (baixo: replay só relê o pagamento), CX4 carrinho apagado esconde pagamento em dobro (médio, raro; mergeCart apaga carrinho de convidado)
Owner: corrigir CX1-4 numa rodada; CX4 = bloquear exclusão de carrinho com transação
CX fix: dispatched (branch fix-etapa-5-codex, base fba346d, fable/high)
CX fix: done (fba346d..3d8d648, fable) — int 1558, net 16, knip ok; DONE
CX fix: review dispatched (opus/high)
CX fix: review 1 (opus) — CX1/CX2/CX4 ✅, CX3 ❌ (TS= / ts = passam: SDK normaliza chave), Needs fixes
CX fix round 1: dispatched (fable, mesmo implementador) — I1 CX3 parse igual ao SDK; M1 -pooler do Neon; M4 teste Pix recente getPayment falha → 503
CX: minor (parked): teste só da função sameDatabase, não da ligação no loadTestEnv
CX: minor (parked): TOCTOU contar/apagar carrinho (exigiria FK RESTRICT) — improvável
CX fix round 1: done (3d8d648..ec12f69, fable) — int 1563, net 16; conferido no diff: fresh() lê como o SDK, -pooler normalizado
Code review 3 (/code-review high fba346d..ec12f69): 6 achados — CY1 TOCTOU no hook de exclusão, CY2 mescla no login deixa Pix no carrinho de convidado (2 pedidos sem alerta), CY3 leituras Pix em sequência, CY4 guarda do banco diverge do pg (?host=, %xx, banco omitido), CY5 isPixShown duplica isCard; parser do x-signature sem achado
Owner: corrigir os 5; CY2 = mover transações do carrinho de convidado para o da conta na mescla; CY4 via pg-connection-string 2.14.1 como devDependency (já no lockfile)
Pronto 2 interrompido (lint/tsc/contrast/knip/int/net ok em ec12f69) para não disputar o banco de teste
CY fix: dispatched (base ec12f69, fable/high)
CY fix: done (ec12f69..e471e2c, fable) — int 1577, net 16, knip ok; DONE; mescla via envelope do endpoint /:id/merge; não move se G/U comprado ou G succeeded
CY fix: review dispatched (opus/high)
CY fix: review 1 (opus) — 5 itens ✅, Needs fixes: I1 approve usa transaction.cart lido sem trava → mescla concorrente faz U não ser marcado (2 pedidos sem alerta)
CY fix round 1: dispatched (fable, mesmo implementador) — I1 idOf(claimed.cart); M1 teste Request real; M2 teste alvo alheio; M3 teste 500; M4 comentário
Ruling: cartão pending de G movido para U na mescla — se aprovado, itens próprios de U recebem 409 — custo: cliente refaz o carrinho; deixar em G permitiria pagar 2× sem alerta
CY fix round 1: done (e471e2c..3fa82f9, fable) — int 1581, net 16; conferido no diff: idOf(claimed.cart)
Pronto 3 + /code-review high ec12f69..3fa82f9: dispatched
Code review 4 (/code-review high ec12f69..3fa82f9): 10 achados, 8 na mescla (deadlock mescla×webhook, Pix movido compra U inteiro, pedido sem customer, sentinela 500 frágil, corpo ilegível engolido, envelope por string, trava repetida, succeeded morto) + Promise.all derruba Pix já lido
Ruling (dono): trocar desenho — mescla RECUSADA (409) se o carrinho de convidado tem transação ou está comprado; sem mover nada — custo: itens do convidado não vão para a conta nesse caso raro
Pronto 3 interrompido (lint/tsc/contrast/knip/int ok em 3fa82f9)
CZ fix: dispatched (base 3fa82f9, fable, mesmo implementador)
Codex 2 (09/11): corrida checagem×mescla (médio, raro) → anotada na etapa 13 do roadmap; comentário de refuseDeleteWithTransactions corrigido
Revisão final (09/11): revisor independente Approved (0 Critical/Important); /code-review high fba346d..bc71ec0: 9 achados, nenhum em uso real hoje (login com mescla não está ligado no app)
Parked → roadmap etapa 13: join users.cart sem filtro de comprado; 409 da mescla engolido pelo provider; PATCH customer em carrinho de convidado com Pix/comprado
Parked: Pix recente com leitura falhando bloqueia troca para cartão (503, não cobra); already-settled + leitura falha → 503 em vez de 409; multipart no merge → 400; purchasedAt redundante e 3 consultas em sequência no merge; log só da 1ª leitura falha; guarda do banco ignora options=endpoint do Neon; 400 antes de 401 no merge
Pronto 4 (bc71ec0): lint 0 erros, tsc, contrast, knip, int 1582, net 16, e2e 101/101 sem instável, build, perf 5/5 (LCP 2292, CLS 0.0003, INP 88) — verde
