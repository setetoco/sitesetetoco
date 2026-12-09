# Git

> Objetivo: ramos, commits e o que precisa do OK do dono. · Ler antes de: criar ramo, fazer commit, push, merge ou PR. · Fonte de verdade de: o fluxo de git da loja.
> Conferido contra o repositório em: 2026-12-08, commit 73e07d0.

## O que precisa do OK do dono

| Ação | Regra |
| --- | --- |
| Push, merge na `main`, abrir PR | Só com aprovação explícita do dono, a cada vez (instruções do projeto) |
| Force push, reescrever histórico já enviado, apagar ramo remoto | Só com OK do dono |
| Commit | Livre durante o trabalho, no ramo da tarefa |

## Ramos

| Ramo | Para quê |
| --- | --- |
| `main` | Etapas fechadas (1 a 10 hoje) |
| `etapa-NN-nome` | Uma etapa em andamento (ex.: `etapa-11-checkout`) |
| `claude/<assunto>` | Trabalho feito pelo Claude, a partir do ramo da etapa |
| `claude/project-thread-<id>` | Uma camada da reorganização (D-0022), feita numa thread do projeto. Cada uma parte do ramo da camada anterior e o contém inteiro; o ramo de origem fica em `git config branch.<ramo>.base`. Vão juntos para a `main` no fim, com OK do dono |

A CI (`.github/workflows/ci.yml`) roda em todo pull request e em todo push na `main`; o que ela confere está em `docs/07-qualidade/testes.md`. Ainda não há proteção de ramo nem deploy pela CI (etapa 20, P-2001).

## Commits

- Formato Conventional Commits: `tipo(escopo): resumo`. Tipos em uso: `feat`, `fix`, `refactor`, `test`, `docs`, `ci`, `chore`. Escopo é a área (`cart`, `shipping`, `payment`, `roadmap`, `stage-10`).
- Um assunto por commit; teste e código da mesma mudança juntos.
- Resumo em português do Brasil (D-0026). O histórico até a etapa 11 fica em inglês, como está.
- Autor: `setetoco`, o mesmo do histórico (D-0026). No ambiente na nuvem, o padrão é `Claude <noreply@anthropic.com>`: configurar `user.name` e `user.email` do repositório antes do primeiro commit.
- Sem linhas de assinatura do Claude (`Co-Authored-By` e afins): decisão do dono de 01/12/2026, travada no `.claude/settings.json` ([Claude Code](claude-code.md)).
- Segredo nunca entra em commit. Os arquivos de ambiente ficam no `.gitignore`.
- Antes de cada commit: o nível 2 do [Pronto](../07-qualidade/pronto.md); em pagamento ou segurança, também as revisões de lá. Antes do push: o nível 3.
