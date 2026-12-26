# Escopo

> Objetivo: dizer o que se constrói agora e o que fica para depois. · Ler antes de: qualquer tarefa nova. · Fonte de verdade de: o escopo da 1ª venda.
> Conferido contra o roadmap em: 2026-12-26, commit cb51da05.

## Regras

1. Construir **somente** os itens da "1ª venda".
2. Itens de "Depois da 1ª venda" **não** são criados agora, nem em parte. Exceção: os blocos só de exemplo da home (ofertas, newsletter), que nunca aparecem em produção ([marca](../04-frontend/marca.md), item 9).
3. Algo novo parece necessário: perguntar ao dono antes de criar.
4. "Elite" é fazer muito bem o que está no escopo (rápido, bonito, seguro, testado), não ter mais funcionalidades.

## 1ª venda — 27 itens

A coluna "Etapas" diz quais etapas do [roadmap](../02-planejamento/roadmap.md) constroem o item. Parte dos itens 26 e 30 já veio com a etapa 11; o roadmap diz qual, nos objetivos da 14 e da 17. Os números dos itens são fixos: o roadmap e os outros docs citam "escopo N".

| Nº | Bloco | Item | Etapas |
| --- | --- | --- | --- |
| 1 | I Estratégia e fundação | Governança, escopo, limites e critérios de pronto (+ escopo escrito e `CLAUDE.md` do projeto) | contínuo |
| 6 | I Estratégia e fundação | Marca, identidade, posicionamento e tom de voz | dono, em paralelo |
| 7 | II Produto e modelo comercial | Produtos, categorias, curadoria e sortimento | 2 |
| 9 | II Produto e modelo comercial | Modelo financeiro, margem e precificação | 22, 24 |
| 11   | III Legal e operação | Jurídico, fiscal, LGPD, CDC e políticas da loja | 21, 23 |
| 13 | III Legal e operação | Operação, estoque físico, embalagem e expedição | 2; embalagem: dono, em paralelo |
| 14 | III Legal e operação | Logística, frete, rastreamento e logística reversa | 10, 14, 21 |
| 15 | III Legal e operação | Atendimento, SAC, trocas e devoluções | 21 |
| 16 | IV Fundação técnica | Arquitetura técnica, stack e padrões de desenvolvimento | 1 |
| 17 | IV Fundação técnica | Infraestrutura, contas, domínio e DNS | 23 |
| 18 | IV Fundação técnica | Banco de dados, storage, cache e modelagem | 2, 3, 16 |
| 19 | IV Fundação técnica | Design system, UI/UX, responsividade e acessibilidade | 4 |
| 20 | V Loja e experiência | Home, navegação e estrutura visual | 6 |
| 21 | V Loja e experiência | Catálogo, vitrine, categorias, busca, filtros e ordenação | 7 |
| 22 | V Loja e experiência | Página de produto, variações, imagens e informações comerciais | 8 |
| 23   | V Loja e experiência | Conteúdo de produto, fotos, descrições e cadastro | 22 |
| 24 | V Loja e experiência | Carrinho, frete, checkout, pagamento e criação de pedido | 9, 11, 11.1, 11.2, 12 |
| 25 | V Loja e experiência | Conta do cliente, login, endereços e histórico | 11, 13 |
| 26 | VI Backoffice e integrações | Painel admin: produtos, pedidos, clientes e estoque | 14 |
| 27   | VI Backoffice e integrações | Pagamentos, webhooks, conciliação, estorno e reembolso | 5, 15 |
| 30 | VII Qualidade, segurança e resiliência | Segurança, secrets, permissões e controle de acesso | 17 |
| 31 | VII Qualidade, segurança e resiliência | Testes, QA, E2E, performance e Core Web Vitals | 20 |
| 32 | VII Qualidade, segurança e resiliência | Monitoramento de erros, backups e rollback (mínimo) | 19, 23 |
| 34 | VIII Crescimento e dados | SEO técnico e indexação | 18 |
| 37 | VIII Crescimento e dados | Analytics básico e funil | 19 |
| 39   | IX Lançamento | Pré-lançamento, checklist, simulação de compra | 24 |
| 40 | IX Lançamento | Lançamento controlado e primeira venda | 25 |

## Depois da 1ª venda — 14 itens (não construir agora)

| Nº | Item |
| --- | --- |
| 2 | Roadmap V1/V2 |
| 3 | Validação do negócio |
| 4 | Pesquisa de mercado |
| 5 | Personas |
| 8 | Fornecedores e dropshipping |
| 10 | Promoções, cupons e cross-sell |
| 12 | Governança de dados avançada |
| 28 | Integrações extras |
| 29 | Dropshipping |
| 33 | Matriz de riscos |
| 35 | Marketing e mídia paga |
| 36 | CRM e retenção |
| 38 | Runbooks e documentação completa |
| 41 | Pós-lançamento e escala |

Também ficaram para depois, por decisão do dono:

- Boleto (03/11/2026, D-0001) e cartão de débito (pedido em 03/12/2026; D-0077).
- Login com Google (03/12/2026).
- Frete grátis, motoboy, transportadora, retirada na loja e cotação na página do produto ([desenho do frete](../historico/superpowers/specs/2026-11-13-frete-design.md), 13/11/2026; D-0066).
- Cache novo do Next (P-2009, D-0077).
