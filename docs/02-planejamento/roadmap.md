# Roadmap

> Objetivo: painel das etapas de construção da loja, do começo ao lançamento. · Ler antes de: começar ou fechar qualquer trabalho. · Fonte de verdade de: a ordem das etapas e o estado de cada uma.
> Conferido contra o código e o git em: 2026-12-21, commit 4ee3790 (linha "Trabalho atual"; o resto, 2026-12-09, commit fa12fbb).

## Onde estamos

| | |
| --- | --- |
| Etapas fechadas | 1 a 10, todas na `main` |
| Etapa 11 (checkout) | Fora da `main`: no ramo `etapa-11-checkout` e, por baixo, em toda a cadeia das camadas. Fechamento parado: faltam P-1102 a P-1104 e P-1106 (P-1101 feita na camada do frontend; P-1105 no passo 3.4 do checkout) |
| Trabalho atual | Organização do repositório inteiro (D-0022), uma camada por ramo `claude/project-thread-*`, cada uma a partir da anterior: documentação ✅ (`klrsjf`) → configuração ✅ (`xtaugl`) → dados ✅ (08/12/2026, `dswzcu`) → backend ✅ (08/12/2026, `7agjol`) → frontend ✅ (09/12/2026, `5lst9s`) → revisão visual ✅ (09/12/2026, `pavlsm`) → arquivos do Claude Code ✅ (09/12/2026, `gibdl6`, D-0031) → testes e segurança ✅ (09/12/2026, `ga2v51`) → **checkout e pagamento (11, 11.1): preparação feita (requisitos, auditoria e riscos, 09 e 10/12/2026); construção começou em 11/12/2026, em 8 partes (0 a 7). Feitas e publicadas: Parte 0 (teste no sandbox, P-1147) e Parte 1 (núcleo do dinheiro e e-mail: foto da compra D-0049, compra só com conta, histórico do pagamento, total pago, cancelamento dos outros Pix, logs limpos, Resend) em 11/12/2026; Parte 2 (webhook e conferência: fila do pagamento, estorno e contestação, conferência periódica) em 11/12/2026; Parte 3 (conta da cliente dentro do checkout, D-0052) em 15/12/2026; Parte 4 (telas do checkout: frete recotado, teto de recusas D-0044, 3DS, lei no checkout, CSP bloqueando D-0053, textos D-0054) em 15/12/2026, `635d548`. Parte 5 ("Meus pedidos", desistência pela loja com confirmação na tela e por e-mail, painel: código do pedido, alerta da desistência, "Ajustar estoque" com histórico; D-0055, textos D-0056; chave antiga `accessToken` fora, P-1178) em 15/12/2026, ramo `claude/project-thread-ysn23c`, `50cfa94`. Parte 6 (proteções e subida: limites por IP e por conta, tetos de leitura e de corpo na `/api`, anti-robô em cadastro, "esqueci a senha" e contato, trava da subida da loja no ar, conta do Mercado Pago conferida, mapa dos dados pessoais; D-0057, textos D-0058) em 16/12/2026, ramo `claude/project-thread-33zaaa`, `68d1595`. Parte 7 (junção: a compra inteira de verdade no sandbox, `pnpm test:sandbox`, no Chromium, no Firefox e no celular; uma compra com aviso real do Mercado Pago pelo túnel; Claude Security completo e revisões finais; trava da saída do painel, P-1725; aviso de total pago diferente; P-1160; P-1727; links da Confirmação em carga nova; triagem das pendências da 11.1; D-0059 a D-0061) em 17/12/2026, ramo `claude/project-thread-umr1hz`, `/pronto` todo verde no PC. Agora: atualização dos pacotes para a versão mais nova (D-0062, desde 17/12/2026, ramo `claude/project-thread-lav8zg`), por partes: 1 ferramentas (pnpm, Prettier, knip, PostCSS, vite-tsconfig-paths); 2 Payload, Next (com as correções de segurança de 15/12) e Mercado Pago juntos; 3 bibliotecas pequenas; 4 Playwright e Vitest; 5 saltos grandes, um por vez; 6 ESLint 10 (feitas em 17/12/2026 e conferidas no PC: bateria das partes 5 e 6 com 1 falha, o aviso acima do link de pular, corrigida em bf339cd e reconferida; produto medido lado a lado com a parte 4, igual em ~2440 ms; arquivos de ambiente do PC lidos igual no dotenv 18, conferido pelo dono); depois a auditoria do checkout (D-0063: o Pix criado sem código, P-1106, e a lista única de 39 itens aprovada pelo dono em 17/12/2026, `/mnt/project-files/auditoria-checkout/lista-final.md`), blocos 1 a 5 feitos e revisados a fundo (20/12/2026); a varredura de segurança das partes não lidas e as 4 correções dela (P-1728 a P-1731, 21/12/2026); a revisão final do ramo e os achados dela (P-1217, P-1321); o `/pronto` inteiro no PC em 4ee3790 (21/12/2026), aprovado pelo dono com 1 instável do sandbox do Mercado Pago (P-2036). O bloco 6 (só com a conta real do Mercado Pago) fica para a compra real, na etapa 24** → juntado na `main` em 21/12/2026 (avanço direto; a `main` de antes na tag `v0-antes-da-reorganizacao`). A CI completa entrou na `main` em 21/12/2026 (`cfb6aa9`), com a proteção da `main` (P-2001). Próximo: a etapa 12 → juntar as camadas na `main` (com OK do dono, P-1104) |
| Próxima etapa de construção | 12, depois do checkout e pagamento e da junção na `main` |

## Regras

1. Trabalhar só na etapa atual. A etapa atual é a primeira que não está fechada, salvo decisão do dono registrada acima.
2. Etapa com pagamento, dinheiro ou segurança: as revisões do [Pronto](../07-qualidade/pronto.md).
3. O que falta de cada etapa fica no [registro de pendências](pendencias.md), nunca em nota solta aqui.
4. Achou um problema de outra etapa: vira pendência nova na etapa que vai resolvê-lo.
5. Ao fechar uma etapa: marca fechada com a data aqui; o que ela construiu vai para o [histórico](../historico/roadmap-historico.md); as pendências que ela não resolveu passam para a etapa certa.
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
| 11 | Checkout completo: Pix, cartão (Brick), validação, anti-robô | 24 | ▶ fechamento | [P-1102 a P-1104 e P-1106](pendencias.md#11--checkout-fechamento) |
| 11.1 | Organização do checkout | 24 | ✅ partes 0 a 7 (17/12/2026) e a auditoria do checkout (21/12/2026); na `main` em 21/12/2026 | [P-1111 a P-1197](pendencias.md#111--organização-do-checkout) |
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
| 24 | Checklist + compra real | 39 | ○ | [lançamento](lancamento.md) |
| 25 | Lançamento | 40 | ○ | — |

Em paralelo, com o dono: nome e marca (escopo 6), embalagem e envio (escopo 13).

## Etapas: objetivo e critério de saída

Cada etapa futura ganha, quando começar, um desenho e um plano (os das etapas fechadas estão em `docs/historico/superpowers/`). O critério de saída de toda etapa é o "Pronto" mais o que a tabela abaixo pede. Objetivos e critérios propostos na migração dos docs (07/12/2026), tirados das notas do roadmap antigo: o dono confirma ao começar cada etapa.

| Nº | Objetivo | Sai quando |
| --- | --- | --- |
| 11.1 | Checkout organizado, sem mudar o que o cliente vê | Os itens do plano da 11.1 feitos, testes iguais ou mais fortes |
| 12 | O cliente recebe e-mail do pedido | Adaptador de e-mail ligado (P-1201), e-mails com os dados gravados no pedido |
| 13 | Telas de conta e pedidos refeitas no padrão da loja | Nenhuma tela do template na conta; P-13xx resolvidas |
| 14 | O dono opera pedidos e estoque pelo painel | Tela de pedidos com entrega, frete e contato; estoque coerente com os rascunhos |
| 15 | Reembolso pela loja | Pedidos "sem estoque" e "pagamento em dobro" reembolsáveis sem ir ao painel do Mercado Pago |
| 16 | Schema do banco por migrações | Banco novo nasce só pelas migrações; todas as colunas de P-16xx incluídas |
| 17 | Superfície pública protegida | Limite por IP, cabeçalhos de segurança, login protegido; `/security-review` limpo |
| 18 | Loja encontrável | Sitemap, JSON-LD completo, imagem OG |
| 19 | Erros e funil visíveis | Sentry com os alertas de P-19xx; PostHog com o funil |
| 20 | Qualidade automática | CI rodando tudo do "Pronto"; metas de velocidade com fotos reais |
| 21 | Loja legal | Políticas publicadas e ligadas nas telas; contato real |
| 22 | Catálogo real | Fotos, textos e preços reais no lugar dos provisórios |
| 23 | Loja no ar em domínio próprio | Domínio, hospedagem e emissor de nota fiscal configurados |
| 24 | Pronto para vender | Todos os itens do [lançamento](lancamento.md) feitos, compra real feita |
| 25 | Primeira venda | Lançamento controlado |
