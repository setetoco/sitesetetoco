# Git

> Objetivo: ramos, commits e o que precisa do OK do dono. · Ler antes de: criar ramo, fazer commit, push, merge ou PR. · Fonte de verdade de: o fluxo de git da loja.
> Conferido contra o repositório em: 2026-12-08, commit 1cd3ee9.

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

Não há CI nem proteção de ramo configurada no repositório (não existe `.github/`; CI na etapa 20, P-2001).

## Commits

- Formato Conventional Commits: `tipo(escopo): resumo`. Tipos em uso: `feat`, `fix`, `refactor`, `test`, `docs`. Escopo é a área (`cart`, `shipping`, `payment`, `roadmap`, `stage-10`).
- Um assunto por commit; teste e código da mesma mudança juntos.
- Sem linhas de assinatura do Claude (`Co-Authored-By` e afins): decisão do dono de 01/12/2026, hoje registrada em `docs/claude-tools.md`.
- Segredo nunca entra em commit. Os arquivos de ambiente ficam no `.gitignore`.
- Antes de commit de pagamento ou segurança: `/code-review` (e `/mp-review` no pagamento), como pede o "Pronto" do `CLAUDE.md`.

## Pontos abertos

| Ponto | Situação |
| --- | --- |
| Língua do resumo do commit | O histórico até a etapa 10 está em inglês; os commits da reorganização dos docs (07/12/2026 em diante) estão em português. Falta o dono escolher uma |
| Autor dos commits feitos no ambiente na nuvem | Saem como `Claude <noreply@anthropic.com>` (configuração do ambiente), não como o dono. Ajustar antes do push, se o dono quiser |
