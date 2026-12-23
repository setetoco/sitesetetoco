# Roadmap

> Objetivo: painel das etapas de construção da loja, do começo ao lançamento. · Ler antes de: começar ou fechar qualquer trabalho. · Fonte de verdade de: a ordem das etapas e o estado de cada uma.
> Conferido contra o código e o git em: 2026-12-23, commit 03f5385.

## Onde estamos

| | |
| --- | --- |
| Etapas fechadas | 1 a 11 e 11.1, todas na `main` |
| Última etapa fechada | 11 e 11.1, checkout e pagamento, em 21/12/2026. Com ela terminou a organização do repositório inteiro (D-0022). O que cada parte fez está no [histórico](../historico/roadmap-historico.md) |
| Trabalho atual | Nenhuma etapa em curso. **Antes de qualquer outra coisa, até 24/12/2026:** a [P-2053](pendencias.md#20--testes-e2e-ci-e-performance); sem ela, a partir de 25/12/2026 nada entra na `main` |
| Próxima etapa | 12, e-mails de pedido. Só começa com o OK do dono |
| No ar | Não. O que bloqueia está no [lançamento](lancamento.md) |

## Regras

1. Trabalhar só na etapa atual: a primeira que não está fechada, salvo decisão do dono registrada acima. Etapa nova só começa com o OK dele.
2. Etapa com pagamento, dinheiro ou segurança: as revisões do [Pronto](../07-qualidade/pronto.md).
3. O que falta de cada etapa fica no [registro de pendências](pendencias.md), nunca em nota solta aqui.
4. Achou um problema de outra etapa: vira pendência nova na etapa que vai resolvê-lo.
5. Ao fechar uma etapa: marca fechada com a data aqui; o que ela construiu vai para o [histórico](../historico/roadmap-historico.md); as pendências feitas vão para as [fechadas](../historico/pendencias-fechadas.md), e as que ela não resolveu passam para a seção da etapa certa.
6. Toda etapa fecha com o nível 3 do [Pronto](../07-qualidade/pronto.md).

## Etapas

Legenda: ✅ fechada · ▶ em curso · ○ futura. "Escopo" cita os itens do [escopo](../01-produto/escopo.md).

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
| 12 | E-mails de pedido: Resend + React Email | 24 | ○ | [P-12xx](pendencias.md#12--e-mails-de-pedido) |
| 13 | Conta do cliente | 25 | ○ | [P-13xx](pendencias.md#13--conta-do-cliente) |

### Fase D — Backoffice

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 14 | Admin: pedidos, estoque, clientes | 26 | ○ | [P-14xx](pendencias.md#14--admin-pedidos-estoque-clientes) |
| 15 | Estorno e reembolso | 27 | ○ | [P-15xx](pendencias.md#15--estorno-e-reembolso) |

### Fase E — Qualidade

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 16 | Migrações do banco (obrigatório antes do deploy) | 18 | ○ | [P-16xx](pendencias.md#16--migrações-do-banco) |
| 17 | Segurança | 30 | ○ | [P-17xx](pendencias.md#17--segurança) |
| 18 | SEO técnico | 34 | ○ | [P-18xx](pendencias.md#18--seo-técnico) |
| 19 | Sentry + PostHog | 32, 37 | ○ | [P-19xx](pendencias.md#19--sentry-e-posthog) |
| 20 | Testes E2E + CI + performance | 31 | ○ | [P-20xx](pendencias.md#20--testes-e2e-ci-e-performance) |

### Fase F — Lançamento

| Nº | Etapa | Escopo | Estado | Pendências |
| --- | --- | --- | --- | --- |
| 21 | Políticas, LGPD, trocas | 11, 15 | ○ | [P-21xx](pendencias.md#21--políticas-lgpd-trocas) |
| 22 | Produtos reais: fotos, textos, preços (dono) | 9, 23 | ○ | [P-22xx](pendencias.md#22--produtos-reais-dono-da-loja) |
| 23 | Domínio, hospedagem, nota fiscal (dono) | 11, 17 | ○ | [P-23xx](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| 24 | Checklist + compra real | 39 | ○ | [lançamento](lancamento.md) e [conta real](pendencias.md#24--compra-real-conta-real-do-mercado-pago) |
| 25 | Lançamento | 40 | ○ | — |

Em paralelo, com o dono: nome e marca (escopo 6), embalagem e envio (escopo 13).

## Etapas: objetivo e critério de saída

Cada etapa futura ganha, quando começar, um desenho e um plano (os das etapas fechadas estão em `docs/historico/superpowers/`). O critério de saída de toda etapa é o "Pronto" mais o que a tabela abaixo pede. Objetivos e critérios propostos na migração dos docs (07/12/2026), tirados das notas do roadmap antigo: o dono confirma ao começar cada etapa.

| Nº | Objetivo | Sai quando |
| --- | --- | --- |
| 12 | O cliente recebe e-mail do pedido | E-mails com os dados gravados no pedido (o adaptador já está ligado; o domínio e a chave de produção são a P-1201) |
| 13 | Conta completa: endereço salvo no checkout e as sobras do template fora (entrar, criar conta, Minha conta e Meus pedidos já foram refeitos na 11) | Nenhuma tela do template na conta; as pendências da seção 13 resolvidas |
| 14 | O dono opera pedidos e estoque pelo painel (entrega, frete e contato no pedido, "Ajustar estoque" e o alerta da desistência já existem, da 11) | Painel todo em português, preço com vírgula, desistência com desfecho |
| 15 | Reembolso pela loja | Pedidos "sem estoque" e "pagamento em dobro" reembolsáveis sem ir ao painel do Mercado Pago |
| 16 | Schema do banco por migrações | Banco novo nasce só pelas migrações; todas as colunas de P-16xx incluídas |
| 17 | Superfície pública protegida (limite por IP, cabeçalhos, CSP e anti-robô já existem, da 11) | Limites conferidos com a hospedagem, 2 etapas no painel, backup do banco; `/security-review` limpo |
| 18 | Loja encontrável | Sitemap, JSON-LD completo, imagem OG |
| 19 | Erros e funil visíveis | Sentry com os alertas de P-19xx; PostHog com o funil |
| 20 | Qualidade automática (a CI completa e a proteção da `main` já existem) | Nenhum teste instável conhecido; metas de velocidade com fotos reais, com o LCP do produto de volta a 2500 ms (D-0061) |
| 21 | Loja legal | Políticas publicadas e ligadas nas telas; contato real |
| 22 | Catálogo real | Fotos, textos e preços reais no lugar dos provisórios |
| 23 | Loja no ar em domínio próprio | Domínio, hospedagem e emissor de nota fiscal configurados |
| 24 | Pronto para vender | Todos os itens do [lançamento](lancamento.md) feitos, compra real feita |
| 25 | Primeira venda | Lançamento controlado |
