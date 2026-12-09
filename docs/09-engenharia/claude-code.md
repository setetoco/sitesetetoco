# Claude Code

> Objetivo: o que o Claude Code do projeto tem e como cada parte é usada. · Ler antes de: mudar o `CLAUDE.md`, algo em `.claude/`, ou instalar plugin, skill ou MCP. · Fonte de verdade de: a configuração do Claude Code que vai no git.
> Conferido contra o repositório em: 2026-12-09, commit fa12fbb.

Nada daqui chega ao cliente. As regras de trabalho estão no `CLAUDE.md` (D-0031); o "Pronto" em [pronto.md](../07-qualidade/pronto.md) (D-0032). Aqui só o que vai no git: o que é da máquina de cada um fica fora ([documentação](documentacao.md), regra 11).

## Regras

1. Plugin, skill ou MCP novo, ou trocar um: só com OK do dono. De terceiros: conferir origem e conteúdo antes.
2. Mudou algo em `.claude/` ou no `CLAUDE.md`: este doc no mesmo commit.
3. O teste `tests/int/claude-files.int.spec.ts` cobra: `CLAUDE.md` com até 200 linhas e terminando em `@AGENTS.md`; o `AGENTS.md` só com o que o Next escreve e a linha que aponta o `CLAUDE.md`; toda regra por pasta com `paths:` que acha arquivo; todo caminho citado (no `CLAUDE.md`, nas regras, nas skills `verificar` e `pronto` e nos agentes) existe; essas skills e os agentes com nome e descrição; o `revisor` sem ferramentas de edição; o `settings.json` com o bloqueio e sem assinatura.

## Os arquivos

| Arquivo | O que tem | Quando entra no contexto |
| --- | --- | --- |
| `CLAUDE.md` | Regras de ouro, git, como trabalhar, onde roda, quando parar, comandos | Toda sessão, inteiro |
| `AGENTS.md` | Uma linha nossa; o resto o `next dev` escreve e recria (blocos `BEGIN:nextjs`) | Toda sessão, importado pela última linha do `CLAUDE.md` |
| `.claude/rules/*.md` | Regra de uma pasta (pagamento, telas, Payload, testes, docs) | Quando um arquivo que bate com o `paths:` é lido ou editado |
| `.claude/skills/verificar/` e `.claude/skills/pronto/` | Os níveis 1 e 3 do "Pronto" | `/verificar`: pelo dono ou quando o Claude vê que se aplica. `/pronto`: só quando o dono digita (`disable-model-invocation`) |
| `.claude/skills/payload/`, `baseline-ui/`, `fixing-accessibility/` | Skills de terceiros (abaixo) | Quando a tarefa pede |
| `.claude/agents/revisor.md` | Revisor independente, Opus, sem `Edit`/`Write`/`NotebookEdit`. Tem Bash para rodar git e testes: não mudar arquivo é regra do prompt, não trava | Quando chamado (nível 3; dinheiro ou segurança) |
| `.claude/settings.json` | Bloqueio dos arquivos de ambiente, commits sem assinatura, hook do Prettier, plugins | Toda sessão no PC do dono |

Conferir o que carregou: `/context` (o que ocupa o contexto) e `/memory` (os arquivos de instrução).

## Onde vale

Nas threads do projeto (nuvem) entram o `CLAUDE.md`, as regras por pasta, as skills e os agentes. O `.claude/settings.json` (bloqueio, assinatura, hook, plugins) só vale no PC do dono. Por isso as regras importantes estão escritas no `CLAUDE.md`, e não só travadas no `settings.json`. O que roda na nuvem (sem arquivo de ambiente; `test:int` e `knip` com o Postgres de lá e valores falsos): [desenvolvimento local](../08-operacao/desenvolvimento-local.md), "Nuvem".

No PC do dono, o Claude Code roda por Remote Control, aberto na pasta principal do repositório com `claude remote-control --spawn same-dir`. Nunca no modo worktree (nem pela tecla `w`, que troca o modo com ele rodando): a worktree nasce da `main`, parada no fim da etapa 10 ([git](git.md)), com o `CLAUDE.md` antigo e sem o bloqueio dos arquivos de ambiente no `settings.json`. Worktrees antigas que sobrarem dentro de `.claude/` ficam fora do git (`.gitignore`), do ESLint (`eslint.config.mjs`) e, por seguirem o `.gitignore`, do Prettier e do knip.

## O settings.json

- **Bloqueio:** `Read(.env*)` com a exceção `Read(!.env.example)` (o `!` abre exceção só nas regras anteriores da mesma lista). Bloqueia ler e editar os arquivos de ambiente pelas ferramentas do Claude, mesmo sem pedir permissão. Não pega script nem `grep -r`: a regra escrita do `CLAUDE.md` continua valendo.
- **Sem assinatura:** `attribution` vazio (`commit`, `pr`) e `sessionUrl: false`. Decisão do dono de 01/12/2026.
- **Hook do Prettier:** depois de `Write` ou `Edit`, roda `prettier --write` no arquivo salvo, se for do projeto e de um tipo que o Prettier formata. Falha não trava a edição.
- **Plugins do projeto:** `typescript-lsp`, `frontend-design`, `mercadopago`, `pr-review-toolkit`, `neon`.

## Skills de terceiros

| Skill | Origem | Uso |
| --- | --- | --- |
| `payload` | Oficial do Payload | Coleção, campo, hook, acesso, API do Payload |
| `baseline-ui` | ibelick/ui-skills, MIT, commit `97dea9e` | Acabamento ao terminar uma página. Vale mais o projeto: não cortar nome de produto; `motion/react` e `Base UI` fora da stack |
| `fixing-accessibility` | ibelick/ui-skills, MIT, commit `97dea9e` | Acessibilidade ao adicionar controle, formulário ou diálogo, e ao terminar uma página |

O Prettier não formata essas 3 pastas (`.prettierignore`): o texto é do autor.

## Mercado Pago e Neon

- **Mercado Pago:** dúvida de API, primeiro o MCP `search_documentation`. Revisão de pagamento: `/mp-review` + `/code-review` antes do commit. O agente `mercadopago:mp-integration-expert` sempre com `model: opus` e "não usar mp-integrate" no prompt (a integração já existe pelo `PaymentAdapter`). O que pede login na conta (`/mp-connect`) espera o dono.
- **Neon:** só produção; dev e testes usam o Postgres local, que o MCP não alcança. Ler pode. O que apaga, sobrescreve, reseta ou aplica na produção (`complete_database_migration`, `complete_query_tuning`, ferramentas com `destructiveHint`): só com OK do dono, a cada vez.
- **Nunca:** ferramenta que devolve ou troca segredo (`get_credentials`, `get_connection_string`, `create_credential`, `reset_postgres_role_password`, `rotate_*`).

## Subagentes e revisões

- Modelos: Opus para implementar e revisar; Fable na revisão final do ramo. Nunca Sonnet nem Haiku (decisão do dono, 16/11/2026).
- Quem revisa o quê: tabela "Revisões" em [pronto.md](../07-qualidade/pronto.md). O `revisor` do projeto é o revisor independente; os agentes do `pr-review-toolkit` entram como especialista do risco (`silent-failure-hunter` para erro engolido, `pr-test-analyzer` para testes, `type-design-analyzer` para tipo de domínio).

## Planejadas

Entram na etapa delas, com OK do dono: Web Quality Skills e Chrome DevTools MCP (performance e SEO), Cloudflare (DNS e Turnstile, etapa 23).
