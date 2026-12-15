# Painel do dono (admin)

> Objetivo: mostrar como o painel do Payload está arrumado para o dono e o que a loja mudou nele. · Ler antes de: mexer em grupo, rótulo, componente do painel ou texto que o dono lê. · Fonte de verdade de: o mapa do painel; as tarefas do dono estão em [jornadas](../01-produto/jornadas.md).
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

Endereço: `/admin` (`src/app/(payload)/admin/`). Só entra quem tem o papel `admin` (`access.admin` em `src/collections/Users/index.ts`); o cliente entra pela página de login da loja.

## Quem entra

| Regra | Onde |
| --- | --- |
| Um só admin, a conta do dono. Promover cliente a admin não acontece (D-0035) | [Decisões](../10-decisoes/README.md) |
| 1º acesso: com o banco sem nenhum usuário, o `/admin` abre a tela de primeiro acesso do Payload; a conta criada ali vira admin | `ensureFirstUserIsAdmin` em `src/collections/Users/hooks/ensureFirstUserIsAdmin.ts`; na produção, antes de abrir o cadastro (P-2407 em [lançamento](../02-planejamento/lancamento.md)) |
| Senha do painel com no mínimo 15 caracteres (D-0034), conferida no servidor, também no 1º acesso. Vale só para senha nova: a antiga, mais curta, o dono troca (P-1705) | Regra completa em [segurança](../03-arquitetura/seguranca.md) |
| Só o admin lê e muda o campo de papéis (`roles`) | [Controle de acesso](../03-arquitetura/controle-de-acesso.md) |

## Regras

1. Todo texto do painel em pt-BR. O teste `tests/int/admin-pt-br.int.spec.ts` reprova rótulo, grupo ou descrição em inglês; as exceções ficam listadas nele, com o motivo.
2. Datas no padrão brasileiro (`dd/MM/yyyy HH:mm`), no fuso de São Paulo.
3. Campo que o servidor grava fica só leitura no painel (ex.: grupo `mercadopago` da tentativa, `accessToken`, `code`, `stockIssue`, `paymentIssue` e a desistência do pedido, o estoque). Salvar o pedido nunca apaga uma marca do servidor (`keepServerMarks`), e salvar o produto nunca muda o estoque (`keepRealStock`).
4. Componente novo do painel: registrar pelo caminho em texto e rodar `pnpm generate:importmap` (o mapa fica em `src/app/(payload)/admin/importMap.js`).

## Grupos

| Grupo | O que tem (definido no código) |
| --- | --- |
| Loja | Produtos, carrinhos, pedidos, tentativas de pagamento, histórico do estoque (`stockMovements`, só leitura) |
| Catálogo | Categorias, Orixás, finalidades, materiais, o índice de busca, os globais "Catálogo" e "Frete" |
| Conteúdo | Páginas, fotos, formulários e envios |
| Usuários | Usuários (admin e clientes) |

Variações, tipos e opções ficam fora do menu lateral (o plugin põe `group: false`) e endereços ficam escondidos (`hidden`). Os globais "Cabeçalho" e "Rodapé" ficam no grupo padrão de globais do Payload.

## Componentes da loja no painel

| Componente | Onde aparece | Arquivo |
| --- | --- | --- |
| Aviso antes do login | Tela de login do painel | `src/components/BeforeLogin/index.tsx` |
| Boas-vindas e botão de dados de exemplo | Painel inicial; o botão só fora de produção | `src/components/BeforeDashboard/index.tsx` (botão chama `POST /next/seed`) |
| Alerta de problema no pedido | Topo do pedido com `STOCK_ISSUE` ou `DOUBLE_PAYMENT` | `src/components/admin/StockIssueAlert.tsx` |
| Alerta de problema no pagamento | Topo do pedido estornado, estornado em parte ou contestado no Mercado Pago (`PAYMENT_ISSUES`), e da tentativa aprovada no MP sem pedido (`ATTEMPT_ISSUES`) | `src/components/admin/PaymentIssueAlert.tsx` |
| Alerta de desistência | Topo do pedido de que a cliente desistiu pela loja (`withdrawalRequestedAt`, P-1185): quando, o motivo e o que fazer (prazo, devolução, reembolso no MP, estoque); a data também é coluna da lista e filtro | `src/components/admin/WithdrawalAlert.tsx` |
| Estoque com "Ajustar estoque" | Produto e variação: o estoque real (salvar nunca o muda) e o ajuste +/− com motivo, que grava o histórico; fora da edição em massa (D-0055) | `src/components/admin/StockField.tsx`, `src/fields/stockField.ts` |
| Histórico do pagamento | Dentro da tentativa: cada mudança, da mais nova para a mais velha (junção `history`, só o admin; P-1130) | `src/plugins/index.ts` |
| Colunas do código e da cliente | Lista dos pedidos: o código que a cliente vê (`code`), que também é o campo da busca, e a conta (`customer`), no lugar do e-mail de convidado, sempre vazio | `src/plugins/index.ts` |
| Datas de criação e mudança | Listas e topo de todo documento | `src/components/admin/AdminDates.tsx`, ligado por `adminDatesPlugin` |

## O que o dono configura

| Onde no painel | O que muda na loja |
| --- | --- |
| Produtos e variações | Catálogo, preço, estoque, fotos, peso e medidas. Ver [modelo de dados](../03-arquitetura/modelo-de-dados.md) |
| Global "Cabeçalho" | Avisos do topo, menus, sugestões da busca |
| Global "Rodapé" | Selos, colunas, formas de pagamento, texto legal |
| Global "Catálogo" | Faixas de preço dos filtros e sinônimos da busca |
| Global "Frete" | CEP de origem, dias para postar, serviços ligados |
| Página `home` | Blocos da home |
| Pedidos | Ver pedido e os alertas; a gestão de pedidos (status, etiqueta, reembolso) é das etapas 14 e 15 |

## O que falta

Gestão de pedidos (status, envio, etiqueta) e clientes no painel: etapa 14 (o estoque e a desistência vieram para a parte 5 do checkout, D-0055). Estorno: etapa 15. Ver [pendências](../02-planejamento/pendencias.md).
