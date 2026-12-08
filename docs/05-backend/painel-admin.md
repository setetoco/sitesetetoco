# Painel do dono (admin)

> Objetivo: mostrar como o painel do Payload está arrumado para o dono e o que a loja mudou nele. · Ler antes de: mexer em grupo, rótulo, componente do painel ou texto que o dono lê. · Fonte de verdade de: o mapa do painel; as tarefas do dono estão em [jornadas](../01-produto/jornadas.md).
> Conferido contra o código em: 2026-12-07, commit d7e1eb7.

Endereço: `/admin` (`src/app/(payload)/admin/`). Só entra quem tem o papel `admin`; o cliente entra pela página de login da loja.

## Regras

1. Todo texto do painel em pt-BR. O teste `tests/int/admin-pt-br.int.spec.ts` reprova rótulo, grupo ou descrição em inglês; as exceções ficam listadas nele, com o motivo.
2. Datas no padrão brasileiro (`dd/MM/yyyy HH:mm`), no fuso de São Paulo.
3. Campo que o servidor grava fica só leitura no painel (ex.: grupo `mercadopago` da tentativa, `accessToken` e `stockIssue` do pedido).
4. Componente novo do painel: registrar pelo caminho em texto e rodar `pnpm generate:importmap` (o mapa fica em `src/app/(payload)/admin/importMap.js`).

## Grupos

| Grupo | O que tem (definido no código) |
| --- | --- |
| Loja | Produtos, carrinhos, pedidos, tentativas de pagamento |
| Catálogo | Categorias, Orixás, finalidades, materiais, o índice de busca, os globais "Catálogo" e "Frete" |
| Conteúdo | Páginas, fotos, formulários e envios |
| Usuários | Contas |

O resto (variações, tipos e opções, cabeçalho, rodapé) fica no grupo padrão do Payload ou do plugin.

## Componentes da loja no painel

| Componente | Onde aparece | Arquivo |
| --- | --- | --- |
| Aviso antes do login | Tela de login do painel | `src/components/BeforeLogin/index.tsx` |
| Boas-vindas e botão de dados de exemplo | Painel inicial | `src/components/BeforeDashboard/index.tsx` (botão chama `POST /next/seed`) |
| Alerta de problema no pedido | Topo do pedido com `STOCK_ISSUE` ou `DOUBLE_PAYMENT` | `src/components/admin/StockIssueAlert.tsx` |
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

Pedidos, estoque e clientes no painel: etapa 14. Estorno: etapa 15. Ver [pendências](../02-planejamento/pendencias.md).
