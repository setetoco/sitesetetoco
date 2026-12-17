# Git

> Objetivo: ramos, commits e o que precisa do OK do dono. · Ler antes de: criar ramo, fazer commit, push, merge ou PR. · Fonte de verdade de: o fluxo de git da loja.
> Conferido contra o repositório em: 2026-12-09, commit fa12fbb.

## O que precisa do OK do dono

| Ação | Regra |
| --- | --- |
| Push, merge na `main`, abrir PR | Só com aprovação explícita do dono, a cada vez (instruções do projeto) |
| Force push, reescrever histórico já enviado, apagar ramo remoto | Só com OK do dono |
| Commit | Livre durante o trabalho, no ramo da tarefa |

## Ramos

| Ramo | Para quê |
| --- | --- |
| `main` | Etapas fechadas (1 a 10 hoje). Parada em `b56c80e` desde o fim da etapa 10 |
| `etapa-NN-nome` | Uma etapa em andamento (ex.: `etapa-11-checkout`) |
| `claude/<assunto>` | Trabalho feito pelo Claude, a partir do ramo da etapa |
| `claude/project-thread-<id>` | Uma camada da reorganização (D-0022), feita numa thread do projeto (cadeia abaixo) |

### Cadeia das camadas

A reorganização (D-0022) anda numa cadeia de ramos. A primeira camada partiu de `etapa-11-checkout`; cada camada seguinte parte do ramo da anterior e o contém inteiro. Nenhuma está na `main`. No fim, a cadeia toda vai para a `main` de uma vez, com OK do dono.

| Ramo | Camada |
| --- | --- |
| `claude/project-thread-klrsjf` | Documentação |
| `claude/project-thread-xtaugl` | Configuração |
| `claude/project-thread-dswzcu` | Dados |
| `claude/project-thread-7agjol` | Backend |
| `claude/project-thread-5lst9s` | Frontend |
| `claude/project-thread-pavlsm` | Visual |
| `claude/project-thread-gibdl6` | Arquivos do Claude Code |
| `claude/project-thread-ga2v51` | Testes e segurança |

O estado de cada camada está no [roadmap](../02-planejamento/roadmap.md). Ramo novo de camada: partir do topo da última e gravar a origem com `git config branch.<ramo>.base <ramo de origem>`. O `pnpm check` compara o ramo com essa base (sem ela, com `origin/main`; `CHECK_BASE` passa por cima). A base precisa ser um nome que o git acha no clone: onde o ramo anterior só existe no GitHub, usar `origin/<ramo>`.

A CI (`.github/workflows/ci.yml` e `internet.yml`) roda em todo push na `main` e nos ramos `claude/**` e à mão (sem `pull_request`: pull request de fork ou de ramo com outro nome não roda nada); o que ela confere está em `docs/07-qualidade/testes.md`. Ainda não rodou (P-2003). Ainda não há proteção de ramo nem deploy pela CI (etapa 20, P-2001).

## Commits

- Formato Conventional Commits: `tipo(escopo): resumo`. Tipos em uso: `feat`, `fix`, `refactor`, `test`, `docs`, `style`, `perf`, `ci`, `chore`. Escopo é a área, em português nos commits novos (`segurança`, `mini-carrinho`, `pendências`, `deps`); no histórico em inglês, `cart`, `shipping`, `stage-10`.
- Um assunto por commit; teste e código da mesma mudança juntos.
- Resumo em português do Brasil (D-0026). O histórico até a etapa 11 fica em inglês, como está.
- Autor: `setetoco`, o mesmo do histórico (D-0026). No ambiente na nuvem, o padrão é `Claude <noreply@anthropic.com>`: configurar `user.name` e `user.email` do repositório antes do primeiro commit.
- Sem linhas de assinatura do Claude (`Co-Authored-By` e afins): decisão do dono de 01/12/2026, travada no `.claude/settings.json` ([Claude Code](claude-code.md)).
- Segredo nunca entra em commit. Os arquivos de ambiente ficam no `.gitignore`.
- Antes de cada commit: o nível 2 do [Pronto](../07-qualidade/pronto.md); em pagamento ou segurança, também as revisões de lá. Antes do push: o nível 3.
