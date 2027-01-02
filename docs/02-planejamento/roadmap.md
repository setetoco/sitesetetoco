# Roadmap

> Objetivo: painel das etapas de construção da loja, do começo ao lançamento. · Ler antes de: começar ou fechar qualquer trabalho. · Fonte de verdade de: a ordem das etapas e o estado de cada uma.
> Conferido contra o código e o git em: 2027-01-02, commit eef546a6.

## Onde estamos

| | |
| --- | --- |
| Etapas fechadas | 1 a 11 e 11.1, todas na `main` |
| Última etapa fechada | 11 e 11.1, checkout e pagamento, em 21/12/2026. Com ela terminou a organização do repositório inteiro (D-0022). O que cada parte fez está no [histórico](../historico/roadmap-historico.md) |
| Trabalho atual | Revisão da etapa 11 por categoria, pedida pelo dono em 28/12/2026: pedido e estoque; conta e contato; entrega e frete; Pix; cartão; confirmação e "Meus pedidos"; desistência e avisos. Uma por vez: cada categoria entra na `main`, com a CI verde, antes da próxima. Já entraram: pedido e estoque, conta e contato, entrega e frete (29/12/2026); Pix (30/12/2026); cartão (31/12/2026); confirmação e "Meus pedidos" (01/01/2027). Desistência e avisos, a última, entrou em 01/01/2027 (D-0113). O teste de tudo junto foi feito em 02/01/2027, sem nada grave, e os 3 detalhes que ele achou entraram no mesmo dia (D-0114, P-2508). Os 3 avisos opcionais do Mercado Pago (alerta de fraude, contestação e reclamação) entraram na `main` em 02/01/2027 (D-0115 a D-0118; sobras na P-2509 e na P-2510). Falta rodar de novo o `test:net` e o `test:sandbox` no topo da `main` (75e893d), quando o Mercado Pago de teste voltar a responder normal: em 02/01/2027 ele respondia "em análise" a todo pagamento, também na `main` de antes. Aberta antes dela e ainda sem fechar: a revisão dos documentos, um assunto por vez, de 26/12/2026 (a rodada de segurança e pagamento da 11.2 entrou na `main` nesse dia). As pendências da [seção 11.2](pendencias.md#112--acertos) seguem abertas e esperam o OK do dono |
| Próxima etapa | O resto da 11.2, acertos. Só começa com o OK do dono |
| No ar | Não. O que bloqueia está no [lançamento](lancamento.md) |

## Regras

1. Trabalhar só na etapa atual: a primeira que não está fechada, na ordem da tabela "O que falta", salvo decisão do dono registrada acima. Etapa nova só começa com o OK dele.
2. Etapa com pagamento, dinheiro ou segurança: as revisões do [Pronto](../07-qualidade/pronto.md).
3. O que falta de cada etapa fica no [registro de pendências](pendencias.md), nunca em nota solta aqui. Toda pendência com `**Prazo:**` aparece também na linha "Com prazo" do quadro acima; sem nenhuma, a linha some.
4. Achou um problema de outra etapa: vira pendência nova na etapa que vai resolvê-lo.
5. Ao fechar uma etapa: marca fechada com a data aqui; o que ela construiu vai para o [histórico](../historico/roadmap-historico.md); as pendências feitas vão para as [fechadas](../historico/pendencias-fechadas.md), e as que ela não resolveu passam para a seção da etapa certa.
6. Toda etapa fecha com o nível 3 do [Pronto](../07-qualidade/pronto.md), que diz quando a bateria é dispensada.
7. O quadro "Onde estamos" muda no mesmo commit que abre ou fecha um trabalho.

## Etapas

Legenda: ✅ fechada · ▶ em curso · ○ futura. As fechadas vêm primeiro, por fase; as que faltam, numa tabela só. "Escopo" cita os itens do [escopo](../01-produto/escopo.md).

### Fase A — Fundação

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 1 | Brasil: R$, pt-BR, fuso | 16 | ✅ | — |
| 2 | Dados: produtos, 8 categorias, variações, estoque | 7, 13, 18 | ✅ | — |
| 3 | Imagens: Cloudinary | 18 | ✅ | — |
| 4 | Design system: tokens dos protótipos | 19 | ✅ | — |

### Fase B — Pagamento

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 5 | Adaptador Mercado Pago + webhook + túnel de dev | 27 | ✅ 04/11/2026 | — |

### Fase C — Loja

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 6 | Home, cabeçalho, rodapé | 20 | ✅ 05/11/2026 | — |
| 7 | Catálogo, filtros, busca | 21 | ✅ 10/11/2026 | — |
| 8 | Página de produto | 22 | ✅ 11/11/2026 | — |
| 9 | Carrinho | 24 | ✅ 12/11/2026 | — |
| 10 | Frete: Melhor Envio + ViaCEP | 14 | ✅ 16/11/2026 | — |
| 11 | Checkout completo: Pix, cartão (Brick), validação, anti-robô, conta da cliente, Meus pedidos | 24, 25 | ✅ 21/12/2026 | — |
| 11.1 | Organização e auditoria do checkout | 24 | ✅ 21/12/2026 | — |

### O que falta, na ordem de execução

A ordem é da decisão do dono de 23/12/2026 (ainda sem número no registro: P-2444); **os números das etapas não mudam**. Por que não é a dos números: a 22 enche o banco de produção, que só existe depois da 23; a 19 pode precisar do aviso de cookies, que é da 21; e a 1ª migração (16) vem depois das etapas que ainda mudam o banco.

| Ordem | Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- | --- |
| 1 | 11.2 | Acertos: defeitos pequenos, testes que enfraquecem ou travam a CI, e os acertos de pagamento, conta e estoque que o dono pôs antes da etapa 12 | 24 | ▶ | [seção 11.2](pendencias.md#112--acertos) |
| 2 | 12 | E-mails de pedido: Resend + React Email | 24 | ○ | [seção 12](pendencias.md#12--e-mails-de-pedido) |
| 3 | 13 | Conta do cliente | 25 | ○ | [seção 13](pendencias.md#13--conta-do-cliente) |
| 4 | 14 | Admin: pedidos, estoque, clientes | 14, 26 | ○ | [seção 14](pendencias.md#14--admin-pedidos-estoque-clientes) |
| 5 | 15 | Estorno e reembolso | 27 | ○ | [seção 15](pendencias.md#15--estorno-e-reembolso) |
| 6 | 17 | Segurança | 30 | ○ | [seção 17](pendencias.md#17--segurança) |
| 7 | 21 | Políticas, LGPD, trocas | 11, 14, 15 | ○ | [seção 21](pendencias.md#21--políticas-lgpd-trocas) |
| 8 | 19 | Sentry + PostHog | 32, 37 | ○ | [seção 19](pendencias.md#19--sentry-e-posthog) |
| 9 | 18 | SEO técnico | 34 | ○ | [seção 18](pendencias.md#18--seo-técnico) |
| 10 | 16 | Migrações do banco | 18 | ○ | [seção 16](pendencias.md#16--migrações-do-banco) |
| 11 | 20 | Testes E2E + CI + performance | 31 | ○ | [seção 20](pendencias.md#20--testes-e2e-ci-e-performance) |
| 12 | 23 | Domínio, hospedagem, nota fiscal (dono) | 11, 17, 32 | ○ | [seção 23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| 13 | 22 | Produtos reais: fotos, textos, preços (dono) | 9, 23 | ○ | [seção 22](pendencias.md#22--produtos-reais-dono-da-loja) |
| 14 | 24 | Checklist + compra real | 9, 39 | ○ | [seção 24](pendencias.md#24--compra-real) e [lançamento](lancamento.md) |
| 15 | 25 | Lançamento | 40 | ○ | [seção 25](pendencias.md#25--lançamento) |

### Em paralelo, com o dono

Demoram ou dependem de fora: começam já, sem esperar a vez da etapa.

- [P-2111](pendencias.md#21--políticas-lgpd-trocas): nome final da loja (escopo 6); libera o domínio, o e-mail e as políticas.
- [P-2110](pendencias.md#21--políticas-lgpd-trocas): empresa pronta para vender (escopo 11).
- [P-2311](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja): escolher a hospedagem antes da etapa 21 e comprar o domínio logo depois do nome.
- [P-2314](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja): nota fiscal, com o contador; o que pedir campo no banco se decide antes da etapa 16.
- [P-2318](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja): botão "pausar vendas" ou só os dias para postar; se pedir campo no banco, decide-se antes da etapa 16.
- [P-2113](pendencias.md#21--políticas-lgpd-trocas): consulta ao advogado, antes de fechar a etapa 21.
- [P-1419](pendencias.md#14--admin-pedidos-estoque-clientes): o que a loja vende, não vende e por onde envia.
- [P-2210](pendencias.md#22--produtos-reais-dono-da-loja): embalagem escolhida e testada (escopo 13).
- [P-2408](lancamento.md): conta real do Mercado Pago.
- [P-2418](lancamento.md): conta oficial do Melhor Envio.
- [P-2062](pendencias.md#20--testes-e2e-ci-e-performance): proteções grátis do GitHub.

## Etapas: objetivo e critério de saída

Cada etapa futura ganha, quando começar, um arquivo só, `docs/02-planejamento/etapas/NN-nome.md`, no modelo "Etapa" do [guia de escrita](../09-engenharia/documentacao.md#etapa), com o desenho e o plano como seções dele (os das etapas fechadas estão em `docs/historico/superpowers/`, que não recebe mais nada). A 11.2, só de acertos, não tem esse arquivo: o que falta dela é a seção das pendências. O critério de saída de toda etapa é o "Pronto", com as pendências da seção dela resolvidas, mais o que a tabela abaixo pede. O dono confirma objetivo e critério ao começar cada etapa.

| Nº | Objetivo | Sai quando |
| --- | --- | --- |
| 11.2 | Tirar o que já incomoda a cliente e o que deixa a CI instável, e fazer os acertos de pagamento, conta e estoque que o dono pôs antes da etapa 12 | As pendências da seção resolvidas, cada defeito com um teste que falhava antes. Entre elas, dois bloqueios da abertura: a P-1740 (envio seguro dos formulários de senha) e a P-2441 (a faixa de aviso a quem usa Safari antigo). O terceiro, a P-2469 (o aviso de e-mail que não acendia com a chave do Resend escrita errada), fechou em 29/12/2026 |
| 12 | A cliente e o dono ficam sabendo do pedido por e-mail | Saem o e-mail do pedido pago, o do Pix pendente e o aviso ao dono, com os dados gravados no pedido; pedido com marca (sem estoque, em dobro) não recebe o "confirmado" comum. O domínio e a chave de produção são a P-1201 |
| 13 | Conta completa: endereço salvo no checkout e as sobras do template fora (entrar, criar conta, Minha conta e Meus pedidos já foram refeitos na 11) | Nenhuma tela do template na conta; endereço salvo e escolhido no checkout |
| 14 | O dono opera pedidos e estoque pelo painel (entrega, frete e contato no pedido, "Ajustar estoque" e o alerta da desistência já existem, da 11) | O dono marca enviado e entregue com o código de rastreio, e a cliente o vê no e-mail e em Meus pedidos; painel todo em português, preço com vírgula, desistência com desfecho |
| 15 | Reembolso pela loja | Desistência e pedidos "sem estoque", "pagamento em dobro", "aprovado sem pedido" e "valor diferente" reembolsáveis sem ir ao painel do Mercado Pago; a P-1510 e a P-1914 fechadas |
| 17 | Superfície pública protegida (limite por IP, cabeçalhos, CSP e anti-robô já existem, da 11) | 2 etapas no painel; a P-1183 fechada; `/security-review` limpo. O que depende da hospedagem é da 23: esta etapa não a espera |
| 21 | Loja legal | Textos das políticas, dos Termos e da ajuda aprovados, e a parte de código pronta. Publicar é da 22 |
| 19 | Erros e funil visíveis | Sentry com os alertas da seção; PostHog com o funil, sem dado que revele a religião da cliente |
| 18 | Loja encontrável | Sitemap, JSON-LD completo (o que é "completo" se define ao começar, P-1802), imagem OG |
| 16 | Schema do banco por migrações | Um banco vazio criado só pelas migrações fica igual ao schema, e a CI reprova campo novo sem migração |
| 20 | Qualidade automática (a CI completa e a proteção da `main` já existem) | Nenhum teste instável conhecido; metas de velocidade na página de produto e no carrinho com foto de referência, e o LCP do produto de volta a 2500 ms (D-0061). A medida se repete com as fotos reais na 22 |
| 23 | Loja no ar em domínio próprio, fechada ao público | O roteiro abaixo feito inteiro, e a nota fiscal pronta para emitir (os dados fiscais de cada produto entram na 22) |
| 22 | Catálogo real | Conteúdo, produtos e políticas publicados no banco de produção, no lugar dos provisórios |
| 24 | Pronto para vender | Compra real feita com a loja fechada e nenhum **L** aberto no [lançamento](lancamento.md) |
| 25 | Primeira venda | Começa por abrir a porta (tirar a senha da P-2320). Sai com o 1º pedido de uma cliente pago, entregue e com nota |

### Roteiro da etapa 23

Nesta ordem, porque cada passo precisa do anterior. A trava da subida (`src/lib/startup/readyToServe.ts`) exige domínio, e-mail, contas e chaves reais: por isso eles vêm antes da 1ª subida.

1. Plano pago e região da hospedagem (P-2311, P-2319), com o tempo máximo de função que o pagamento pede (P-2303).
2. Domínio comprado e e-mail verificado (P-1201).
3. Contas e chaves reais, no nome da empresa e com 2 etapas (P-2317): Mercado Pago com o segredo do aviso (P-2408, P-2410, P-2411; a aplicação criada com a API de Orders, P-2435), Melhor Envio (P-2418), Turnstile (P-2417) e Cloudinary (P-2313).
4. Banco de produção, na mesma região (P-2312).
5. Segredos e as outras variáveis da subida (P-2313), com o nome do cabeçalho do IP que a hospedagem grava: sem ele a loja não sobe.
6. `payload migrate` (P-1601).
7. Build já com o endereço final (P-2305).
8. Subir com a loja fechada (P-2320).
9. Conta do dono (P-2407).
10. Um endereço só, com o login e uma gravação testados nele (P-2321).
11. Agendador (P-1156), prova de que só o proxy chega à loja (P-2306), monitor (P-2315) e backup (P-1706).

Fora da ordem, antes de a etapa fechar: o guia do dono (P-2316).
