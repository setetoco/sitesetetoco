# Glossário

> Objetivo: definir as palavras da casa, para todo doc e toda conversa usarem o mesmo sentido. · Ler antes de: qualquer tarefa. · Fonte de verdade de: o significado de cada termo.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

Cada termo diz onde ele vive no código (arquivo + símbolo). Termo novo entra aqui no mesmo commit em que aparece num doc.

## Projeto

| Termo | Significado |
| --- | --- |
| 1ª venda | O escopo mínimo para a loja fazer a primeira venda real. Só ele é construído agora ([escopo](01-produto/escopo.md)). |
| Etapa | Um bloco do [roadmap](02-planejamento/roadmap.md), numerado (ex.: etapa 11, checkout). A etapa atual é a primeira que não está fechada, salvo decisão do dono registrada no roadmap. |
| Fase | Grupo das etapas já fechadas no roadmap (A Fundação, B Pagamento, C Loja). As que faltam seguem a ordem da tabela "O que falta, na ordem de execução". |
| Pronto | As verificações em 3 níveis (mudança, commit, `main`) e o que fecha uma etapa ([Pronto](07-qualidade/pronto.md)). |
| Nível 1, 2 e 3 | Os níveis do Pronto: 1 depois de cada mudança (`pnpm check --agora`, skill `/verificar`), 2 antes de cada commit (`pnpm check`), 3 uma vez, no PC do dono, antes da `main` (`pnpm check:full`, skill `/pronto`; quando é dispensado, o Pronto diz). O que cada um roda: [Pronto](07-qualidade/pronto.md). |
| Camada | Dois sentidos, pelo contexto: (1) a camada do código (rotas, componentes, regras, dados; [camadas](03-arquitetura/camadas.md)); (2) a camada de sobreposição da tela, o z-index por token (`z-<nome>`; [design system](04-frontend/design-system.md), "Camadas"). |
| Ramo base | O ramo de onde o ramo atual partiu, gravado em `git config branch.<ramo>.base` ao criar o ramo. O `pnpm check` confere só o que mudou desde ele (`baseRef`, `scripts/check/run.ts`; sem ele, `origin/main`). |
| Nuvem | As threads do projeto no claude.ai: sem arquivo de ambiente (só o `.env.example`) e sem os ganchos do `.claude/settings.json` ([Claude Code](09-engenharia/claude-code.md)). |
| PC do dono | O computador do dono, onde estão os arquivos de ambiente, o banco de teste e as chaves; é lá que roda o nível 3 do Pronto ([Pronto](07-qualidade/pronto.md)). |
| CI completa | O check do GitHub que junta lint, tipos, formato, knip, contraste, `test:int`, `test:e2e` e `test:perf` (`.github/workflows/ci.yml`). A `main` só aceita commit com ele verde ([git](09-engenharia/git.md)). O `test:net` e o `test:sandbox` rodam à parte (`internet.yml`). |
| Dono | O dono da loja. Decide escopo, textos para o cliente, dinheiro e tudo que não se desfaz. |
| Prova de quebra | Quebrar o código de propósito para ver o teste novo falhar, e desfazer a quebra. Prova que o teste testa algo. |
| Revisor independente | Subagente sem o contexto da sessão que revisa uma mudança ou um plano ([Pronto](07-qualidade/pronto.md), "Revisões"). Classifica achados em Critical, Important e Minor. |
| ADR | Registro de uma decisão grande de arquitetura ou de ferramenta: contexto, opções, decisão e consequências. Começa como proposta; vale quando o dono aprova ([decisões](10-decisoes/README.md)). |

## Loja e catálogo

| Termo | Significado |
| --- | --- |
| Variação | Versão de um produto com opção própria (ex.: tamanho), com preço e estoque próprios. Coleção `variants` do plugin de e-commerce. |
| Lista do catálogo | Classificação do produto além da categoria: Orixás, finalidades e materiais. As três coleções nascem da mesma fábrica (`catalogList`, `src/collections/catalogList.ts`). |
| Vitrine (`/design-system`) | Página interna que mostra componentes e estados; só fora de produção (`src/app/(app)/design-system/page.tsx`). |
| Vitrine da home | Bloco de produtos da página inicial (`src/lib/showcase.ts`, tag de cache `home-showcase`). Não confundir com a anterior. |
| Loja no ar | O servidor de produção de verdade: `NODE_ENV=production`, fora do `next build` e do teste local de produção (`isStoreLive`, `src/lib/startup/readyToServe.ts`). |
| Trava da subida | A conferência que encerra a loja no ar com configuração faltando ou de teste (`stopUnlessReady`, `src/lib/startup/readyToServe.ts`; [visão geral](03-arquitetura/visao-geral.md), "Conferências na subida"). |
| Exemplo (selo EXEMPLO) | Conteúdo marcado `isExample` (`src/fields/isExample.ts`), ou bloco que só existe como exemplo (`isExampleOnlyVisible`, `src/lib/example.ts`): só aparece no desenvolvimento, nunca no site no ar. |
| Sobra do template | Resto do template do Payload (Stripe, marca, dados dos EUA, texto em inglês). O `pnpm check:launch` (`scripts/launch/`) acusa as que estão no código e na configuração; as que estão só no banco (menus e páginas do painel) se conferem à mão, no [lançamento](02-planejamento/lancamento.md). |

## Carrinho e checkout

| Termo | Significado |
| --- | --- |
| Convidado | Cliente sem login. O carrinho dele é lido com um segredo. |
| Conta por confirmar | Conta criada pelo cadastro da loja cujo e-mail ainda não foi confirmado (`emailUnconfirmed`). Não entra nem paga até confirmar o e-mail, com o código ou pelo link do "esqueci a senha" (D-0047; `refuseUnconfirmedEmail`, `src/collections/Users/hooks/refuseUnconfirmedEmail.ts`). |
| Código do e-mail | 6 dígitos que vão ao e-mail no cadastro (confirmam a conta, digitados com a senha dela: `confirmCode` em `src/lib/auth/account.ts`) e na troca de e-mail (`confirmEmailChange` em `src/lib/auth/emailChange.ts`). A regra é uma só: `src/lib/auth/emailCode.ts`. |
| Segredo do carrinho | Senha do carrinho de convidado. Vai no cabeçalho `X-Cart-Secret` (`cartSecretFromHeader`, `src/collections/Carts/cartSecretFromHeader.ts`) ou no corpo do pedido: nas rotas de item (`src/collections/Carts/lockCartEdits.ts`), na junção do login (`src/app/(app)/conta/carrinho/route.ts`) e no pagamento (`src/components/Checkout/api.ts`). A loja nunca o põe na URL. |
| Carrinho comprado | Carrinho com `purchasedAt` gravado. Não aceita mudança nem novo pagamento (`src/collections/Carts/lockCart.ts`). |
| Foto da compra | Itens, preços, frete e total gravados na tentativa de pagamento quando ela nasce. É o que o pedido leva; o que entrou no carrinho depois vai para um carrinho novo da conta (D-0049, `settleCart` em `src/payments/mercadopago/settle.ts`). |
| Tentativa em andamento | A tentativa ainda aberta do carrinho barra outra: no Pix sem resposta do Mercado Pago, a nova recebe "em andamento"; no cartão, ou na que está sendo liquidada, "sendo confirmado" (D-0049, `createAttempt` em `src/payments/mercadopago/initiate/attempt.ts`). |
| Junção do login | O carrinho de convidado que passa para a conta quando a cliente entra (`src/lib/cart/mergeGuestCart.ts`; [carrinho](03-arquitetura/fluxos/carrinho.md), "Login com carrinho de convidado"). |
| Trava | Três sentidos, pelo contexto: (1) a do carrinho, a linha do banco travada enquanto ele muda ou é pago (`lockCart`, `src/collections/Carts/lockCart.ts`); (2) a do botão "Finalizar compra", que não deixa seguir enquanto há linha que não dá para comprar ([tela do carrinho](04-frontend/telas/carrinho.md), "Carrinho 10"); (3) a do painel, que deixa o dono mudar só o andamento e o endereço do pedido (D-0100). "Trava da subida" tem linha própria, acima. |
| Cotação | Cálculo do frete de um carrinho para um CEP, só no servidor (`quoteCart`, `src/lib/shipping/quote.ts`). |
| Servidor falso | Melhor Envio e ViaCEP de mentira usados pelo e2e e pelo `test:sandbox`, na porta 3999 (`tests/helpers/fakeShipping.ts`). |

## Pagamento

| Termo | Significado |
| --- | --- |
| Tentativa | Um pedido de pagamento feito ao Mercado Pago a partir de um carrinho. É um documento da coleção `transactions` do plugin de e-commerce. |
| Referência | UUID da tentativa. Vai ao Mercado Pago como `external_reference` e como chave de idempotência (campo `mercadopago.reference`, `src/payments/mercadopago/adapter.ts`). |
| Liquidar | Aplicar na loja o pagamento lido do Mercado Pago: cria o pedido, baixa o estoque ou fecha a tentativa, ou marca o estorno, a contestação ou o dinheiro sem pedido (`settlePayment`, `src/payments/mercadopago/settle.ts`). Só o servidor liquida; o navegador nunca confirma pagamento. Quem liquida: [pedido e pagamento](03-arquitetura/fluxos/pedido-e-pagamento.md), "Quem liquida". |
| Conciliação | Ler no Mercado Pago o estado de uma tentativa sem notícia do webhook e liquidá-la (`src/lib/checkout/status.ts`; também no começo de um novo pagamento do mesmo carrinho, em `/checkout/anterior` e na conferência periódica). Os outros docs dizem "quem liquida" ou "conferência periódica". |
| Fila do pagamento | O trabalho que continua mesmo se o servidor cair depois da resposta: tarefas nos Jobs do Payload, fila `pagamentos` (`src/payments/jobs/`; [fila e avisos](03-arquitetura/fluxos/fila-e-avisos.md)). |
| Conferência periódica | A tarefa da fila que, a cada 10 min, lê no Mercado Pago os pagamentos parados (`paymentCheckTask`, `src/payments/jobs/paymentCheck.ts`). |
| Aviso ao dono | E-mail ao admin quando algo de dinheiro ou de segurança pede ação, sem dado da cliente (`OWNER_ALERTS`, `src/payments/jobs/ownerAlert.ts`). |
| Pix aberto | Pix ainda pagável de uma tentativa anterior, que a tela pode mostrar de novo (`/checkout/pix-aberto`, `src/app/(app)/checkout/pix-aberto/route.ts`). |
| Histórico do pagamento | Um evento, só de acréscimo, por mudança de uma tentativa: origem, status, status e detalhe do MP, id do pagamento e nome dos campos gravados, sem nada pessoal (coleção `paymentEvents`, `src/payments/mercadopago/history.ts`). Ver [pedido e pagamento](03-arquitetura/fluxos/pedido-e-pagamento.md), "Histórico". |
| Não cobra | Estado do Mercado Pago em que a tentativa não vai mais cobrar (`NOT_CHARGING`, `src/lib/checkout/notCharging.ts`). |
| Pagamento em dobro | Pedido pago de um carrinho que outro pagamento já tinha comprado. O pedido nasce marcado "pagamento em dobro — reembolsar" (`DOUBLE_PAYMENT`, `src/lib/orderIssue.ts`). |
| Sem estoque | Pedido pago sem estoque suficiente. Nasce marcado "sem estoque — reembolsar" (`STOCK_ISSUE`, `src/lib/orderIssue.ts`). |
| Código do pedido | O que a cliente vê, ex.: "7K4-P2Q9": sorteado ao criar o pedido, não sequencial e único (`newOrderCode`, `src/lib/orderCode.ts`). |
| Situação | O estado do pedido em palavras para a cliente (ex.: "Pagamento aprovado"), tirado do status e das marcas numa regra só (`src/lib/order/situation.ts`). |
| Desistência | O direito de arrependimento pedido na tela do pedido (`requestWithdrawal`, `src/lib/order/withdrawal.ts`). Reembolso e devolução são feitos pelo dono. |
| Totais do pedido | O total e o total no Pix, calculados do subtotal e do frete numa regra só (`orderTotals`); as parcelas saem de `installmentPlan` sobre esse total (as duas em `src/lib/payment.ts`). |
| Marca | Três sentidos, pelo contexto: (1) a identidade da loja (`src/lib/brand.ts`; [marca](04-frontend/marca.md)); (2) o aviso de problema gravado no pedido ou na tentativa (`stockIssue`, `paymentIssue`; os valores em `src/lib/orderIssue.ts`); (3) na tela, o frete ou o total ainda não confirmado. |
| Dinheiro sem pedido | Pagamento aprovado no Mercado Pago que não virou pedido: aprovado numa tentativa cancelada, vencida ou estornada, com valor diferente ou já devolvido em parte (a tentativa que tinha falhado e é aprovada depois vira pedido normal). A tentativa é marcada e o carrinho não aceita cobrança nova até o dinheiro voltar (`isMoneyIssue`, `src/lib/orderIssue.ts`; `isUnsettledMoney`, `src/lib/checkout/purchase.ts`; [pedido e pagamento](03-arquitetura/fluxos/pedido-e-pagamento.md), "Dinheiro sem pedido barra a cobrança nova"). |
| Estorno e contestação | Estorno: o dinheiro volta à cliente, inteiro ou em parte. Contestação: a cliente reclama a cobrança no banco dela, e o dinheiro fica em disputa. Os dois chegam do Mercado Pago depois do pedido e viram marca nele (`PAYMENT_ISSUES`, `src/lib/orderIssue.ts`; [pedido e pagamento](03-arquitetura/fluxos/pedido-e-pagamento.md), "Estorno e contestação"). |
| Andamento | O status do pedido que o dono muda no painel (campo `status`; D-0100). Não confundir com a situação, que é o que a cliente lê. |

## Testes

| Termo | Significado |
| --- | --- |
| Banco de teste | Postgres local `sitesetetoco_test`, configurado no arquivo de ambiente de teste. Os testes nunca usam o banco de desenvolvimento (`loadTestEnv`, `tests/helpers/testEnv.ts`). |
| Fixture | Dado preparado para um teste (ex.: catálogo do e2e em `tests/helpers/catalogFixtures.ts`). |
| Teste instável | Teste que às vezes passa e às vezes falha sem mudança no código. Reprova a suíte (`failOnFlakyTests` em `playwright.config.ts`). |
| Guarda | Teste ou comando que não prova comportamento: prova que o código segue uma regra (ex.: cor só por token, segredo só no servidor). Lista em [guardas](07-qualidade/guardas.md). |
