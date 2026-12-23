# Glossário

> Objetivo: definir as palavras da casa, para todo doc e toda conversa usarem o mesmo sentido. · Ler antes de: qualquer tarefa. · Fonte de verdade de: o significado de cada termo.
> Conferido contra o código em: 2026-12-23, commit 03f5385.

Cada termo diz onde ele vive no código (arquivo + símbolo). Termo novo entra aqui no mesmo commit em que aparece num doc.

## Projeto

| Termo | Significado |
| --- | --- |
| 1ª venda | O escopo mínimo para a loja fazer a primeira venda real. Só ele é construído agora ([escopo](01-produto/escopo.md)). |
| Etapa | Um bloco do [roadmap](02-planejamento/roadmap.md), numerado (ex.: etapa 11, checkout). A etapa atual é a primeira que não está fechada, salvo decisão do dono registrada no roadmap. |
| Fase | Grupo de etapas do roadmap (A Fundação … F Lançamento). Não confundir com as fases da migração dos docs. |
| Pronto | As verificações em 3 níveis (mudança, commit, push) e o que fecha uma etapa ([Pronto](07-qualidade/pronto.md)). |
| Nível 1, 2 e 3 | Os níveis do Pronto: 1 depois de cada mudança (`pnpm check --agora`, skill `/verificar`), 2 antes de cada commit (`pnpm check`), 3 antes do push, no PC do dono (`pnpm check:full`, skill `/pronto`). O que cada um roda: [Pronto](07-qualidade/pronto.md). |
| Camada | Três sentidos, pelo contexto: (1) uma parte da reorganização do repositório (D-0022), cada uma no seu ramo; todas estão na `main` desde 21/12/2026 ([git](09-engenharia/git.md)); (2) a camada do código (rotas, componentes, regras, dados; [camadas](03-arquitetura/camadas.md)); (3) a camada de sobreposição da tela, o z-index por token (`z-<nome>`; [design system](04-frontend/design-system.md), "Camadas"). |
| Ramo base | O ramo de onde o ramo atual partiu, gravado em `git config branch.<ramo>.base` ao criar o ramo. O `pnpm check` confere só o que mudou desde ele (`baseRef`, `scripts/check/run.ts`; sem ele, `origin/main`). |
| Nuvem | As threads do projeto no claude.ai: sem arquivo de ambiente (só o `.env.example`) e sem os ganchos do `.claude/settings.json` ([Claude Code](09-engenharia/claude-code.md)). |
| PC do dono | O computador do dono, onde estão os arquivos de ambiente, o banco de teste e as chaves; é lá que roda o nível 3 do Pronto ([Pronto](07-qualidade/pronto.md)). |
| CI completa | O check do GitHub que junta lint, tipos, formato, knip, contraste, `test:int`, `test:e2e` e `test:perf` (`.github/workflows/ci.yml`). A `main` só aceita commit com ele verde ([git](09-engenharia/git.md)). O `test:net` e o `test:sandbox` rodam à parte (`internet.yml`). |
| Dono | O dono da loja. Decide escopo, textos para o cliente, dinheiro e tudo que não se desfaz. |
| Prova de quebra | Quebrar o código de propósito para ver o teste novo falhar, e desfazer a quebra. Prova que o teste testa algo. |
| Revisor independente | Subagente sem o contexto da sessão que revisa o que a etapa mudou. Classifica achados em Critical, Important e Minor. |
| ADR | Registro de uma decisão grande de arquitetura ou de ferramenta: contexto, opções, decisão e consequências. Começa como proposta; vale quando o dono aprova ([decisões](10-decisoes/README.md)). |
| Regra dos 7 dias | O pnpm só instala versão publicada há 7 dias ou mais (`minimumReleaseAge`), inclusive as dependências das dependências ([dependências](09-engenharia/dependencias.md)). |

## Loja e catálogo

| Termo | Significado |
| --- | --- |
| Variação | Versão de um produto com opção própria (ex.: tamanho), com preço e estoque próprios. Coleção `variants` do plugin de e-commerce. |
| Lista do catálogo | Classificação do produto além da categoria: Orixás, finalidades e materiais. As três coleções nascem da mesma fábrica (`catalogList`, `src/collections/catalogList.ts`). |
| Vitrine (`/design-system`) | Página interna que mostra componentes e estados; só fora de produção (`src/app/(app)/design-system/page.tsx`). |
| Vitrine da home | Bloco de produtos da página inicial (`src/lib/showcase.ts`, tag de cache `home-showcase`). Não confundir com a anterior. |
| Loja no ar | O servidor de produção de verdade: `NODE_ENV=production`, fora do `next build` e do teste local de produção (`isStoreLive`, `src/lib/startup/readyToServe.ts`). |
| Trava da subida | A conferência que encerra a loja no ar com configuração faltando ou de teste (`stopUnlessReady`, `src/lib/startup/readyToServe.ts`; [visão geral](03-arquitetura/visao-geral.md), "Conferências na subida"). |
| Exemplo (selo EXEMPLO) | Conteúdo marcado `isExample` (`src/fields/isExample.ts`): só aparece no desenvolvimento, nunca no site no ar. |
| Sobra do exemplo | Resto do template do Payload (Stripe, marca, dados dos EUA, texto em inglês). O `pnpm check:launch` (`scripts/launch/`) acusa cada uma. |

## Carrinho e checkout

| Termo | Significado |
| --- | --- |
| Convidado | Cliente sem login. O carrinho dele é lido com um segredo. |
| Conta por confirmar | Conta criada pelo cadastro da loja cujo e-mail ainda não foi confirmado (`emailUnconfirmed`). Não entra nem paga até o código (D-0047). |
| Código do e-mail | 6 dígitos que vão ao e-mail no cadastro e confirmam a conta, digitados com a senha dela (`src/lib/auth/emailCode.ts`, `confirmCode` em `src/lib/auth/account.ts`). |
| Segredo do carrinho | Senha do carrinho de convidado. Vai no cabeçalho `X-Cart-Secret`, nunca na URL; o servidor o lê em `cartSecretFromHeader` (`src/collections/Carts/cartSecretFromHeader.ts`). |
| Carrinho comprado | Carrinho com `purchasedAt` gravado. Não aceita mudança nem novo pagamento (`src/collections/Carts/lockCart.ts`). |
| Foto da compra | Itens, preços, frete e total gravados na tentativa de pagamento quando ela nasce. É o que o pedido leva; o que entrou no carrinho depois vai para um carrinho novo da conta (D-0049, `settleCart` em `src/payments/mercadopago/settle.ts`). |
| Marca de pagamento em andamento | A própria tentativa pendente do carrinho: enquanto ela existe sem resposta do Mercado Pago, outra tentativa recebe "em andamento" (D-0049, `createAttempt` em `src/payments/mercadopago/initiate/attempt.ts`). |
| Cotação | Cálculo do frete de um carrinho para um CEP, só no servidor (`quoteCart`, `src/lib/shipping/quote.ts`). |
| Servidor falso | Melhor Envio e ViaCEP de mentira usados pelo e2e, na porta 3999 (`tests/helpers/fakeShipping.ts`). |

## Pagamento

| Termo | Significado |
| --- | --- |
| Tentativa | Um pedido de pagamento feito ao Mercado Pago a partir de um carrinho. É um documento da coleção `transactions` do plugin de e-commerce. |
| Referência | UUID da tentativa. Vai ao Mercado Pago como `external_reference` e como chave de idempotência (campo `mercadopago.reference`, `src/payments/mercadopago/adapter.ts`). |
| Liquidar | Aplicar na loja o pagamento lido do Mercado Pago: cria o pedido, baixa o estoque ou fecha a tentativa (`settlePayment`, `src/payments/mercadopago/settle.ts`). Só o servidor liquida; o navegador nunca confirma pagamento. Quem liquida: [pedido e pagamento](03-arquitetura/fluxos/pedido-e-pagamento.md), "Quem liquida". |
| Conciliação | Ler no Mercado Pago o estado de uma tentativa sem notícia do webhook e liquidá-la (`src/lib/checkout/status.ts`; também no começo de um novo pagamento do mesmo carrinho, em `/checkout/anterior` e na conferência periódica). |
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
| Totais do pedido | Subtotal, frete, total, total no Pix e parcelas, calculados numa regra só (`orderTotals`, `src/lib/payment.ts`). |

## Testes

| Termo | Significado |
| --- | --- |
| Banco de teste | Postgres local `sitesetetoco_test`, configurado no arquivo de ambiente de teste. Os testes nunca usam o banco de desenvolvimento (`loadTestEnv`, `tests/helpers/testEnv.ts`). |
| Fixture | Dado preparado para um teste (ex.: catálogo do e2e em `tests/helpers/catalogFixtures.ts`). |
| Teste instável | Teste que às vezes passa e às vezes falha sem mudança no código. Reprova a suíte (`failOnFlakyTests` em `playwright.config.ts`). |
| Guarda | Teste ou comando que não prova comportamento: prova que o código segue uma regra (ex.: cor só por token, segredo só no servidor). Lista em [guardas](07-qualidade/guardas.md). |
