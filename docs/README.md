# Documentação da loja

> Objetivo: mapa de toda a documentação. · Ler antes de: qualquer tarefa. · Fonte de verdade de: onde cada assunto está escrito.
> Conferido contra o repositório em: 2026-12-07, commit 73e07d0.

A documentação está em migração para a estrutura abaixo (plano aprovado pelo dono em 07/12/2026). Enquanto a migração não termina, os docs antigos continuam valendo e estão marcados como **em migração**. Todo doc do repositório aparece neste índice; o teste `tests/int/docs-index.int.spec.ts` reprova doc fora dele e caminho citado que não existe.

## Como usar

| Vou… | Leia |
| --- | --- |
| Começar qualquer trabalho | este índice, o [glossário](glossario.md), o [escopo](escopo.md) e o [roadmap](roadmap.md) |
| Mexer em tela, texto ou componente | [design](design.md) |
| Mexer em pacote ou ferramenta | [stack](stack.md) |
| Escrever ou mudar um doc | [guia de escrita](09-engenharia/documentacao.md) |
| Entender uma palavra da casa | [glossário](glossario.md) |

## Estrutura

Cada pasta responde a uma pergunta. Uma pasta só nasce quando há conteúdo real para ela.

| Pasta | Pergunta |
| --- | --- |
| `01-produto/` | O que a loja vende, para quem, com quais regras? |
| `02-planejamento/` | O que fazer agora e o que falta para lançar? |
| `03-arquitetura/` | Como as partes se ligam e por onde passa o dinheiro? |
| `04-frontend/` | Como a loja aparece e fala com o cliente? |
| `05-backend/` | O que o servidor expõe e como o Payload está montado? |
| `06-integracoes/` | Como falamos com cada serviço de fora? |
| `07-qualidade/` | Como provamos que está certo? |
| `08-operacao/` | Como rodar, configurar e manter? |
| `09-engenharia/` | Como escrevemos código e documentação? |
| `10-decisoes/` | Por que é assim e quem decidiu? |
| `historico/` | O que aconteceu antes (só leitura, não é regra) |

## Docs

### Base

| Doc | Para quê | Estado |
| --- | --- | --- |
| [README.md](README.md) | Este índice | regra |
| [glossario.md](glossario.md) | Termos da casa | regra |
| [09-engenharia/documentacao.md](09-engenharia/documentacao.md) | Como escrever um doc; os 4 modelos | regra |

### Em migração

Continuam valendo até o conteúdo ir para a pasta nova; então viram uma página curta "mudou para…".

| Doc | Para quê | Vai para |
| --- | --- | --- |
| [escopo.md](escopo.md) | O que entra na 1ª venda | `01-produto/` |
| [roadmap.md](roadmap.md) | Etapas e notas pendentes | `02-planejamento/` |
| [stack.md](stack.md) | Ferramentas e pacotes | `09-engenharia/`, `06-integracoes/`, `03-arquitetura/` |
| [design.md](design.md) | Regras de visual, texto e acessibilidade | `04-frontend/` |
| [guia-fotos.md](guia-fotos.md) | Guia de fotos para o dono | `04-frontend/` |
| [design/logo/README.md](design/logo/README.md) | Como o logo é gerado | `04-frontend/` |
| [prototypes/](prototypes/) | Os 6 protótipos HTML de referência | `04-frontend/` |
| [claude-tools.md](claude-tools.md) | Ferramentas do Claude Code | `09-engenharia/`, na última etapa do projeto |
| [../src/fonts/FONTES.md](../src/fonts/FONTES.md) | Origem e recorte das fontes | `04-frontend/` |

### Histórico

Registro do que já aconteceu. Não é regra: em conflito, vale o doc de regra.

| Doc | Para quê |
| --- | --- |
| [roadmap-historico.md](roadmap-historico.md) | O que cada etapa fechada construiu |
| [progress.md](progress.md) | Diário da etapa 11 (checkout), em inglês |
| [design-audit.md](design-audit.md) | Auditoria dos protótipos (etapa 4) |
| [superpowers/](superpowers/) | Desenhos e planos de cada etapa; o único ativo é [o plano da etapa 11.1](superpowers/plans/2026-12-07-organizacao-checkout.md) |

## Fora desta pasta

| Arquivo | Para quê |
| --- | --- |
| [../README.md](../README.md) | Apresentação do repositório (ainda é a do template do Payload; reescrita na fase 6) |
| [../CLAUDE.md](../CLAUDE.md) e [../AGENTS.md](../AGENTS.md) | Instruções dos agentes; revistos na última etapa do projeto (decisão do dono, 07/12/2026) |
| [../.env.example](../.env.example) | Modelo das variáveis de ambiente |
