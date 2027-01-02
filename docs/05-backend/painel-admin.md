# Painel do dono (admin)

> Objetivo: mostrar como o painel do Payload está arrumado para o dono e o que a loja mudou nele. · Ler antes de: mexer em grupo, rótulo, componente do painel ou texto que o dono lê. · Fonte de verdade de: o mapa do painel; as tarefas do dono estão em [jornadas](../01-produto/jornadas.md).
> Conferido contra o código em: 2027-01-01, commit e36dae17.

Endereço: `/admin` (`src/app/(payload)/admin/`). Só entra quem tem o papel `admin` (`access.admin` em `src/collections/Users/index.ts`); o cliente entra pela página de login da loja.

## Quem entra

| Regra | Onde |
| --- | --- |
| Um só admin, a conta do dono. Promover cliente a admin não acontece (D-0035) | [Decisões](../10-decisoes/README.md) |
| 1º acesso: criar a conta do dono pela tela de primeiro acesso do `/admin`, antes de qualquer outra conta | `ensureFirstUserIsAdmin` em `src/collections/Users/hooks/ensureFirstUserIsAdmin.ts`; na produção, com a loja ainda fechada (P-2407 em [pendências](../02-planejamento/pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja)) |
| Senha do painel com no mínimo 15 caracteres (D-0034), conferida no servidor, também no 1º acesso. Vale só para senha nova: a antiga, mais curta, o dono troca. Verificação em 2 etapas ainda não há (P-1705) | Regra completa em [segurança](../03-arquitetura/seguranca.md) |
| Só o admin lê e muda o campo de papéis (`roles`) | [Controle de acesso](../03-arquitetura/controle-de-acesso.md) |

## Regras

1. Todo texto do painel em pt-BR. O teste `tests/int/admin-pt-br.int.spec.ts` reprova rótulo, grupo ou descrição em inglês; as exceções ficam listadas nele (`PLUGIN_TEXT`), com o motivo.
2. Datas no padrão brasileiro (`dd/MM/yyyy HH:mm`), no fuso de São Paulo.
3. Campo que o servidor grava fica só leitura no painel (ex.: grupo `mercadopago` da tentativa, `code`, `stockIssue`, `paymentIssue` e a desistência do pedido, o estoque real). Salvar o pedido nunca apaga uma marca do servidor (`keepServerMarks`), e salvar o produto nunca muda o estoque (`keepRealStock`).
4. O que decide cobrança nunca é mudado à mão (D-0100): a tentativa e o carrinho são só para olhar, sem os botões de criar, salvar e apagar; no pedido abrem só o andamento e a entrega ([o que o dono muda](../03-arquitetura/fluxos/pedido-e-pagamento.md#o-que-o-dono-muda-à-mão)): o andamento nunca fica vazio nem oferece "devolvido", o campo lembra "Cancelar não devolve o dinheiro. Reembolse no Mercado Pago.", e o endereço corrigido segue a regra do checkout. Campo novo do pedido já nasce fechado.
5. Componente novo do painel: registrar pelo caminho em texto e rodar `pnpm generate:importmap` (o mapa fica em `src/app/(payload)/admin/importMap.js`).
6. Usuários são apagados um de cada vez (`disableBulkDelete`). Apagar a conta apaga também os endereços salvos e os carrinhos abertos sem pagamento; pedidos e tentativas ficam (`deleteAccountData` em `src/collections/Users/hooks/deleteAccountData.ts`, P-2106). A conta que ajustou estoque não pode ser apagada ([controle de acesso](../03-arquitetura/controle-de-acesso.md)).

## Grupos

| Grupo | O que tem (definido no código) |
| --- | --- |
| Loja | Produtos, carrinhos, pedidos, "Transações" (as tentativas de pagamento; o rótulo é o do plugin), histórico de pagamentos (`paymentEvents`) e histórico do estoque (`stockMovements`), os dois só leitura |
| Catálogo | Categorias, Orixás, finalidades, materiais, o índice de busca, os globais "Catálogo" e "Frete" |
| Conteúdo | Páginas, mídias (as fotos), formulários e envios |
| Usuários | Usuários (admin e clientes) |

Variações, tipos e opções ficam fora do menu lateral (o plugin põe `group: false`) e endereços ficam escondidos (`hidden`). Os globais "Cabeçalho" e "Rodapé" ficam no grupo padrão de globais do Payload.

## Componentes da loja no painel

| Componente | Onde aparece | Arquivo |
| --- | --- | --- |
| Aviso antes do login | Tela de login do painel | `src/components/BeforeLogin/index.tsx` |
| "Esqueci a senha" | `/admin/forgot`: leva à tela da loja (`/forgot-password`), que passa pelo anti-robô | `src/components/admin/ForgotPasswordView.tsx` |
| Boas-vindas e botão de dados de exemplo | Painel inicial; o botão só fora de produção | `src/components/BeforeDashboard/index.tsx` (botão chama `POST /next/seed`) |
| Aviso de e-mail que não saiu | No topo do painel inicial, enquanto um envio da loja falhou e nenhum deu certo depois ([Resend](../06-integracoes/resend.md)) | `src/components/BeforeDashboard/index.tsx`, com `emailFailing` de `src/lib/emailHealth.ts` |
| Avisos por e-mail que não saíram | No topo do painel inicial, uma linha por aviso da fila que falhou de vez, até o dono apertar "Já resolvi" ([fila e avisos](../03-arquitetura/fluxos/fila-e-avisos.md#o-e-mail-que-não-saiu-aparece-no-painel)) | `src/components/BeforeDashboard/FailedAlerts/index.tsx`, com `failedAlerts` de `src/payments/jobs/failedAlerts.ts` |
| Alerta de problema no pedido | Topo do pedido com `STOCK_ISSUE` ou `DOUBLE_PAYMENT` | `src/components/admin/StockIssueAlert.tsx` |
| Alerta de problema no pagamento | Topo do pedido estornado, estornado em parte ou contestado no Mercado Pago (`PAYMENT_ISSUES`), e da tentativa com `ATTEMPT_ISSUES`: aprovada no MP sem pedido, com valor diferente, em análise longa (cartão há mais de 48 h que o MP não deixou cancelar, D-0107: a cliente já pode pagar de novo; Pix há mais de 24 h), ou com o cartão parado (aberto há mais de 1 h, que a loja não conseguiu cancelar ou conferir); os dois últimos, só enquanto a tentativa está pendente. O de dinheiro sem pedido tem um texto próprio enquanto a cliente contesta o pagamento, e some com o reembolso inteiro ou quando a tentativa vira pedido, menos o "valor diferente" de outro pagamento da mesma compra, que fica até a loja tirar a marca. O do valor diferente manda reembolsar só depois de conferir, porque pode ser o valor que a loja não leu de uma venda certa (texto do dono, 31/12/2026). Na tentativa, o alerta deveria ficar no topo; pela ordem dos campos, hoje vem depois da entrega, do frete e do contato (P-1423) | `src/components/admin/PaymentIssueAlert.tsx` |
| Alerta de fraude | Topo do pedido com o alerta de fraude do Mercado Pago (`fraudAlertAt`, D-0115): "não envie" até o dono conferir e marcar "Conferi a compra: liberar o pedido"; liberado, a marca fica como registro, com a data. Na lista de pedidos, a coluna diz "Não envie" ou "Liberado" | `src/components/admin/FraudAlert.tsx`, `src/components/admin/FraudAlertCell.tsx` |
| Alerta de desistência | Topo do pedido de que a cliente desistiu pela loja (`withdrawalRequestedAt`, P-1185): em amarelo, quando, o motivo e o que fazer (não enviar o que não saiu, prazo, devolução, reembolso no MP, estoque); a data também é coluna da lista, logo depois do andamento, e filtro | `src/components/admin/WithdrawalAlert.tsx` |
| Estoque com "Ajustar estoque" | Produto e variação: o estoque real (salvar nunca o muda) e o ajuste +/− com motivo, que grava o histórico (sem a confirmação da loja, o estoque é lido de novo para conferir antes de repetir); fora da edição em massa (D-0055) | `src/components/admin/StockField.tsx`, `src/fields/stockField.ts` |
| Histórico do pagamento | Dentro da tentativa: cada mudança, da mais nova para a mais velha (junção `history`, só o admin; P-1130) | `src/plugins/index.ts` |
| Código e cliente do pedido | O código que a cliente vê (`code`) é o título do pedido, uma coluna da lista e o campo da busca. A conta (`customer`) é a outra coluna, com o nome gravado no pedido, o mesmo da etiqueta e da nota (`src/components/admin/CustomerCell.tsx`): a célula do Payload busca o nome da conta ao abrir, se a linha está na altura da tela, e depois só quando a célula entra na tela: no celular, a linha que abre abaixo da tela sobe com a rolagem, mas a célula, fora à direita, não entra, e diria "<Nenhum(a) Cliente>" até o dono rolar para o lado. Ordenar e filtrar pela coluna seguem a conta; o e-mail de convidado do plugin, sempre vazio, fica fora do painel. Sem problema, as colunas de problema ficam em branco (`src/components/admin/IssueCell.tsx`) | `src/plugins/index.ts` |
| Datas de criação e mudança | Listas e topo de todo documento das coleções à vista no painel (os globais, não). Na 1ª coluna (pedidos, transações, históricos), a data é o link que abre o registro | `src/components/admin/AdminDates.tsx`, ligado por `adminDatesPlugin` |

## O que o dono configura

| Onde no painel | O que muda na loja |
| --- | --- |
| Produtos e variações | Catálogo, preço, estoque, fotos, peso e medidas. Ver [modelo de dados](../03-arquitetura/modelo-de-dados.md) |
| Global "Cabeçalho" | Avisos do topo, menus, sugestões da busca, itens extras |
| Global "Rodapé" | Selos, colunas, formas de pagamento, texto da marca, texto de SEO, texto legal |
| Global "Catálogo" | Faixas de preço dos filtros e sinônimos da busca |
| Global "Frete" | CEP de origem, dias para postar, serviços ligados |
| Página `home` | Blocos da home |
| Pedidos | Ver o pedido e os alertas, mudar o andamento e corrigir o endereço de entrega (D-0100); enviado, entregue, rastreio e etiqueta são da etapa 14, e o reembolso pela loja, da 15 |

## O que falta

Gestão de pedidos (enviado, entregue, rastreio, etiqueta) e clientes no painel: etapa 14 (o ajuste de estoque, o histórico dele e o alerta de desistência já existem, D-0055). Estorno: etapa 15. Ver [pendências](../02-planejamento/pendencias.md).
