# Git

> Objetivo: ramos, commits e o que precisa do OK do dono. · Ler antes de: criar ramo, fazer commit, push, merge ou PR. · Fonte de verdade de: o fluxo de git da loja.
> Conferido contra o repositório em: 2026-12-26, commit cb51da05.

## O que precisa do OK do dono

| Ação | Regra |
| --- | --- |
| Push, merge na `main`, abrir PR | Só com aprovação explícita do dono, a cada vez (instruções do projeto) |
| Force push, reescrever histórico já enviado, apagar ramo remoto | Só com OK do dono |
| Commit | Livre durante o trabalho, no ramo da tarefa |
| `git push` no PC | O Claude Code pergunta antes de cada um (`.claude/settings.json`, D-0075). É um lembrete: não troca o OK do dono |

## Ramos

| Ramo | Para quê |
| --- | --- |
| `main` | A loja de hoje: tudo que está pronto e conferido. Protegida (abaixo) |
| `claude/<assunto>` ou `claude/project-thread-<id>` | Um trabalho em curso. Parte da `main` (a exceção está abaixo) |

- Ao criar: `git config branch.<ramo>.base origin/main`. O `pnpm check` compara o ramo com essa base (sem ela, também com `origin/main`; `CHECK_BASE` passa por cima).
- Trabalho que depende de outro ainda fora da `main`: partir do ramo dele e gravar esse nome como base.
- O nome precisa começar por `claude/`: a CI só roda em `claude/**` e na `main`.
- Depois de o trabalho entrar na `main`, o ramo é apagado, com OK do dono.

A `main` de antes da reorganização (16/11/2026) está na tag `v0-antes-da-reorganizacao` (`b56c80e`). A lista dos ramos antigos, todos já na `main`, está no [histórico](../historico/roadmap-historico.md).

## O caminho até a `main`

1. Publicar o ramo, com OK do dono. O trabalho feito na nuvem só chega ao PC dele assim. Feito no PC e com código: o `/pronto` vem antes do push (D-0073).
2. A CI roda sozinha no push (`.github/workflows/ci.yml` e `internet.yml`; o que cada uma confere: [testes](../07-qualidade/testes.md)). Não há `pull_request`: pull request de fork ou de ramo com outro nome não roda nada.
3. Mudou código da loja, teste ou configuração de execução: `/pronto` no PC do dono, neste mesmo commit. Só documento: a "CI completa" verde basta no lugar dele (D-0073; a lista exata está no [Pronto](../07-qualidade/pronto.md)). Nos dois casos, a revisão final do ramo vem antes da `main`.
4. Com o check "CI completa" verde no commit, e com outro OK do dono, avançar a `main` para **aquele mesmo commit** (avanço direto, sem commit de junção). Quem avança é o PC do dono: a sessão da nuvem só publica no ramo da própria thread.

A regra "Proteger main" (D-0064; Settings > Rules > Rulesets, desde 21/12/2026, P-2001) vale para todos, até o dono: a `main` não pode ser apagada nem receber force push, e só aceita um commit que já tem o "CI completa" verde, vindo do GitHub Actions, em modo estrito. O "Testes com internet" fica fora dela, porque depende de serviço de fora (P-2036). O deploy é da [etapa 23](../02-planejamento/roadmap.md#roteiro-da-etapa-23).

## Commits

- Formato Conventional Commits: `tipo(escopo): resumo`. Tipos em uso: `feat`, `fix`, `refactor`, `test`, `docs`, `style`, `perf`, `ci`, `chore`. Escopo é a área, em português e sem acento nos commits novos (`seguranca`, `mini-carrinho`, `pendencias`, `deps`); no histórico em inglês, `cart`, `shipping`, `stage-10`.
- Um assunto por commit; teste e código da mesma mudança juntos.
- Resumo em português do Brasil (D-0026). O histórico até a etapa 11 fica em inglês, como está.
- Autor: `setetoco`, o mesmo do histórico (D-0026). No ambiente na nuvem, o padrão é `Claude <noreply@anthropic.com>`: configurar `user.name` e `user.email` do repositório antes do primeiro commit.
- Sem linhas de assinatura do Claude (`Co-Authored-By` e afins): decisão do dono de 01/12/2026, travada no `.claude/settings.json` ([Claude Code](claude-code.md)).
- Segredo nunca entra em commit. Os arquivos de ambiente ficam no `.gitignore`.
- Antes de cada commit: o nível 2 do [Pronto](../07-qualidade/pronto.md); em pagamento ou segurança, também as revisões de lá. Antes da `main`: o nível 3, que no trabalho feito no PC roda já antes do push (D-0073).
