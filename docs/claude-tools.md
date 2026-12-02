# Ferramentas do Claude Code

O que ajuda o Claude a construir a loja: plugins, skills e MCPs. Nada daqui faz parte do código do projeto nem chega ao cliente. A stack do projeto (loja, testes e build) está em `docs/stack.md`.

## Regras

- Não instalar, ligar, desligar ou trocar ferramenta sem perguntar ao dono antes.
- Ferramenta de terceiros: conferir origem e conteúdo antes de instalar.
- Mudou alguma ferramenta: atualizar este arquivo no mesmo commit.

## Quando usar cada ferramenta

Tabela por situação: para cada momento do trabalho, a ferramenta que resolve. Toda ferramenta do inventário abaixo cai em um de três casos: tem um gatilho (A a J), só roda a pedido do dono (K) ou não se usa neste projeto, com o motivo (L).

- Consultar antes de cada tarefa e de cada prompt, e mostrar ao dono o que entra e o que fica fora, com o motivo em 1 linha.
- O objetivo é a ferramenta certa na hora certa, não usar mais ferramentas.
- Ferramenta nova instalada: ganha uma linha aqui no mesmo commit.

### A. Começo de etapa ou de algo novo

| # | Quando | Usar |
|---|---|---|
| 1 | Vai criar algo novo (etapa, tela, comportamento) | `superpowers:brainstorming`: desenho antes de qualquer código |
| 2 | O desenho foi aprovado | `superpowers:writing-plans`: plano passo a passo |
| 3 | O dono quer um plano sem que nada seja tocado | modo de planejamento (`EnterPlanMode`) |
| 4 | Executar as tarefas de um plano | `superpowers:subagent-driven-development`: um subagente por tarefa |
| 5 | O dono escolheu executar sem subagentes, ou não há subagente disponível | `superpowers:executing-plans` |
| 6 | O trabalho precisa ficar isolado do checkout atual (o dono está usando a loja do dev; experimento arriscado) | `superpowers:using-git-worktrees`, com `EnterWorktree` e `ExitWorktree`. A cópia não isola o banco nem as portas 3000 e 3999 |
| 7 | 2 ou mais problemas soltos e independentes (ex.: 3 testes falhando por causas diferentes) | `superpowers:dispatching-parallel-agents` |
| 8 | Muitas tarefas grandes que precisam de orquestração | Workflow, carregando `workflow-authoring` antes (o Claude Code só deixa rodar com pedido do dono em palavras) |
| 9 | Uma tarefa lateral que precisa do contexto desta conversa | subagente `fork` |
| 10 | Busca ampla, em muitas pastas, em que só a conclusão importa | subagente `Explore`. Alvo conhecido: busca direta, sem subagente |
| 11 | Ler um desenho ou plano longo, ou planejar | subagente `Plan` |
| 12 | Um subagente já está rodando ou acabou de responder | continuar com `SendMessage`, em vez de abrir outro; `ListAgents` mostra os ativos; `TaskStop` para um travado |

### B. Código

| # | Quando | Usar |
|---|---|---|
| 13 | Toda mudança de comportamento | `superpowers:test-driven-development`: teste antes, com prova de quebra |
| 14 | Mexer em coleção, campo, hook, acesso ou API do Payload; depurar validação, relação ou transação | skill `payload` |
| 15 | Vai escrever código do Next | o guia em `node_modules/next/dist/docs/` (regra do `CLAUDE.md`) |
| 16 | Vai usar a API de outra biblioteca (Vitest, Playwright e as demais) | Context7 (`resolve-library-id` → `query-docs`; skill `context7-mcp`) antes de escrever |
| 17 | Erro de tipo, "onde isso é usado", ir para a definição | LSP (confirmar com `tsc`) |
| 18 | Processo longo rodando (build, e2e, perf) | `Monitor`, em vez de laço de espera |
| 19 | O diff ficou grande (mais de ~300 linhas ou 5 arquivos) | `/simplify`, antes da revisão. Limpeza que é um trabalho à parte: subagente `pr-review-toolkit:code-simplifier` (pode editar) |
| 20 | Implementar o que não tem especialista | subagente `general-purpose` (ou `claude`, equivalente), com as skills da tarefa no prompt |

### C. Telas

| # | Quando | Usar |
|---|---|---|
| 21 | Criar ou remodelar uma tela | `frontend-design:frontend-design`, comparando com o protótipo |
| 22 | Adicionou controle, formulário ou diálogo; e ao terminar cada página | `fixing-accessibility` |
| 23 | Terminou uma página | `baseline-ui` (acabamento) |
| 24 | Ver a mudança funcionando de verdade; tirar os screenshots em 1440 e 320 px | skill `run` |
| 25 | Painel web com login (Mercado Pago, Cloudinary, Neon) | `chrome-browser` (Chrome do dono) ou `built-in-browser` (app de desktop); `computer-use` só para aplicativo do computador. Nunca ler nem copiar chave mostrada no painel; avisar em 1 linha |

### D. Pagamento (Mercado Pago)

| # | Quando | Usar |
|---|---|---|
| 26 | Mudar ou depurar `src/payments/mercadopago/` ou o webhook, quando o risco é a regra do Mercado Pago | subagente `mercadopago:mp-integration-expert`, sempre com `model: opus` (o padrão dele é Sonnet) e "não usar mp-integrate" no prompt. Ele escolhe uma das quatro skills do plugin (`mp-integrate`, `mp-webhooks`, `mp-test-setup`, `mp-review`) e a lê e segue pelo `Read`; não tem as ferramentas `Skill` nem `Agent` (não chama skills como ferramenta nem auxiliares) |
| 27 | Dúvida sobre a API do Mercado Pago | MCP `search_documentation` (documentação oficial) antes de escrever |
| 28 | Precisa de cartão de teste | `/mp-test-cards` (não pede login) |
| 29 | Precisa de usuário de teste com saldo | `mercadopago:mp-test-setup` (`create_test_user`, `add_money_test_user`) |
| 30 | Webhook: validar assinatura, ou notificação que não chegou | `mercadopago:mp-webhooks` e MCP `notifications_history` |
| 31 | Antes de todo commit de pagamento | `/mp-review` + `/code-review` |
| 32 | Antes do lançamento (etapa 24) | lista oficial de qualidade: MCP `quality_checklist` e `quality_evaluation` |

As ferramentas MCP do Mercado Pago (linhas 27, 29, 30 e 32) pedem login na conta: se o MCP não estiver conectado, esperam o dono (`/mp-connect`).

### E. Banco

| # | Quando | Usar |
|---|---|---|
| 33 | Banco local, o do dia a dia (dev e teste) | `psql` pelo Bash (`psql -d sitesetetoco_test`; o de dev só com pedido). O MCP do Neon não alcança o banco local |
| 34 | Boas práticas de SQL, schema, índice ou busca | skill `neon:neon-postgres` (ponto de partida: `neon:neon`) |
| 35 | Neon (produção): ver o schema, consultar, ler a documentação | MCP `get_database_tables`, `describe_table_schema`; leitura com `run_sql`; `search_docs` e `get_doc` |
| 36 | Testar uma migração do Payload com dados reais (etapa 16) | `neon:neon-postgres-branches` (`create_branch`) + MCP `prepare_database_migration`. O `complete_database_migration` aplica na produção: só com OK do dono |
| 37 | Antes de uma mudança arriscada no Neon | MCP `create_snapshot` |
| 38 | Consulta lenta | MCP `list_slow_queries`, `explain_sql_statement`, `prepare_query_tuning`. O `complete_query_tuning` só com OK do dono |
| 39 | Erro vindo do banco; ou o Neon parece fora do ar | MCP `query_logs`; `list_incidents` |
| 40 | Consumo acima do normal (`get_project_consumption`), ou consulta nova sem limite ou com `SELECT *` | `neon:neon-postgres-egress-optimizer` (foi tráfego que estourou a cota em 12/11/2026) |
| 41 | Comparar o schema de um branch do Neon com o do pai ou de outro branch | MCP `compare_database_schema` |

### F. Quando algo dá errado

| # | Quando | Usar |
|---|---|---|
| 42 | Teste falhou, bug ou comportamento estranho | `superpowers:systematic-debugging` **antes** de propor correção |
| 43 | A sessão foi mal (trabalho repetido, plano ignorado, demorou, ficou cara) e o dono quer saber por quê | `superpowers:diagnosing-superpowers` |
| 44 | Uma ferramenta do Claude Code falhou, ou eu agi errado | `SendFeedback` (rascunho; só sai com aprovação do dono) |
| 45 | Dúvida sobre o próprio Claude Code (hook, configuração, permissão) | subagente `claude-code-guide` |

### G. Revisão

Por tarefa entra **um** revisor: o da linha cujo risco é o da tarefa.

| # | Quando | Usar |
|---|---|---|
| 46 | Revisão de uma tarefa comum | `pr-review-toolkit:code-reviewer` |
| 47 | O risco da tarefa são os testes (novos ou com expectativa mudada) | `pr-review-toolkit:pr-test-analyzer` |
| 48 | O risco são falhas engolidas (`catch`, fallback, erro de rede) | `pr-review-toolkit:silent-failure-hunter` |
| 49 | Tipo novo que guarda regra do domínio (dinheiro, pedido, estado do pagamento) | `pr-review-toolkit:type-design-analyzer` |
| 50 | A tarefa escreve muitos comentários ou JSDoc | `pr-review-toolkit:comment-analyzer` |
| 51 | Tarefa de dinheiro ou segurança | **dois** revisores: `code-reviewer` + o especialista do risco (`silent-failure-hunter` para erro de rede e webhook; `mp-integration-expert` em Opus para regra do Mercado Pago); e `/code-review` (achados pelo `ReportFindings`) |
| 52 | Pagamento, rota pública, acesso ou segredo; e o branch inteiro antes do lançamento | `/security-review` |
| 53 | Chegaram achados de uma revisão | `superpowers:receiving-code-review` |
| 54 | Fim da rodada | revisor novo sem contexto (`code-reviewer`, Opus); Codex se a conta voltar |
| 55 | Fim da etapa | revisão final do branch (`code-reviewer`, `model: fable`), pedida pelo `superpowers:requesting-code-review` |
| 56 | O dono pediu a revisão de um pull request | `/review-pr` completo (6 agentes) |

### H. Fechar o trabalho

| # | Quando | Usar |
|---|---|---|
| 57 | Antes de dizer "pronto" | `superpowers:verification-before-completion` |
| 58 | Etapa pronta, decidir como integrar | `superpowers:finishing-a-development-branch` (merge e push só com pedido do dono) |
| 59 | A sessão ensinou algo durável sobre o projeto | propor ao dono o `/revise-claude-md` (só muda com aprovação) |

### I. Falar com o dono

| # | Quando | Usar |
|---|---|---|
| 60 | Decisão com opções claras | `AskUserQuestion`, ou lista numerada |
| 61 | Números ao longo do tempo ou entre categorias | `mcp__easel__chart` (e `dataviz` se o gráfico for numa página) |
| 62 | Relatório, diagrama ou página para o dono ver | `Artifact`, com `artifact-design`, `artifact-diagramming`, `artifact-capabilities` ou `web-artifacts-builder`. O dono comentou na página: `ArtifactComments`; dados da página: `ArtifactData` |
| 63 | Tarefa de mais de ~15 minutos, ou o dono avisou que ia sair | `PushNotification` ao terminar |

### J. Pesquisa

| # | Quando | Usar |
|---|---|---|
| 64 | Pesquisa na internet | `WebSearch`; para ler uma página, subagente `web-fetch` |
| 65 | Pesquisa longa com várias fontes (comparar ferramentas, regra legal) | `deep-research` |
| 66 | Pergunta sobre modelo, preço ou limite do Claude | `claude-api`, antes de responder |

### K. Só quando o dono pedir

| # | Ferramenta | Por quê |
|---|---|---|
| 67 | Cron, `schedule`, `loop`, `ScheduleWakeup`, `RemoteTrigger` | Tarefa repetida ou agendada |
| 68 | `ship`, `steward` | Push e pull request: só o dono inicia |
| 69 | `SendToProject`, `DesignSync` | Só com o comando do dono |
| 70 | `update-config`, `init`, `fewer-permission-prompts`, `keybindings-help`, `statusline-setup` | Configuração do Claude Code |
| 71 | `plugin-authoring`, `skill-creator`, `mcp-builder`, `superpowers:writing-skills` | Criar plugin, skill ou MCP |
| 72 | `claude-md-management:claude-md-improver` | Auditar o `CLAUDE.md`; se ele parecer desatualizado, avisar o dono |
| 73 | `/mp-connect`, MCP `save_webhook`, `create_application`, `application_list`, `form_homologation` | Mexem na conta do Mercado Pago |
| 74 | Aplicar no Neon: `complete_database_migration`, `complete_query_tuning` e tudo com `destructiveHint` | Muda a produção ou é difícil de desfazer |

### L. Não usar neste projeto

| # | Ferramenta | Motivo |
|---|---|---|
| 75 | `mercadopago:mp-integrate` | Monta uma integração do zero; a da loja já existe pelo `PaymentAdapter` |
| 76 | Mercado Pago: MCP `get_credentials`. Neon: `get_connection_string`, `create_credential`, `reset_postgres_role_password`, `rotate_credential`, `get_realtime_secret`, `rotate_realtime_secret`, `rotate_auth_oauth_client_secret` | Devolvem ou trocam segredo |
| 77 | Skills `neon-auth`, `neon-functions`, `neon-object-storage`, `neon-ai-gateway` e as funções MCP dessas famílias (`provision_neon_auth`, `create_storage_bucket`, `deploy_function`, `enable_realtime`, `provision_neon_data_api`) | Fora da stack (login é do Payload, fotos no Cloudinary) |
| 78 | `pyright-lsp` | O projeto não tem Python |
| 79 | Conectores Claude Docs, Canva e Exa; skills de escritório desligadas | Fora da stack |
| 80 | `claude-approvals` | O projeto não usa |
| 81 | `using-superpowers`, `cc-plugin-you-should-know`, hook do Prettier | Rodam sozinhos; nada a acionar |
| 82 | Planejadas (Web Quality Skills, Chrome DevTools MCP, Motion skill, Cloudflare) | Ainda não instaladas; entram na etapa delas, com OK do dono |

## Onde fica a configuração

| Arquivo | Vale para | Vai para o git |
|---|---|---|
| `.claude/settings.json` | plugins do projeto (escopo projeto) e o hook do Prettier | sim |
| `.claude/settings.local.json` | skills desligadas (`skillOverrides`) e commits e PRs sem assinatura do Claude (`attribution` vazio; decisão do dono, 01/12/2026) nesta máquina | não |
| `~/.claude/settings.json` | plugins do usuário (escopo usuário) e permissões, em todos os projetos | não |
| `.claude/skills/` | skills do projeto | sim |

## Instaladas

| Ferramenta | Tipo e escopo | Para quê | Estado |
|---|---|---|---|
| superpowers 7.0.2 (`superpowers@claude-plugins-official`) | plugin, usuário | Método de trabalho: 15 skills e o hook `session-start` (ver "Skills do superpowers") | ligado |
| context7 (`context7@claude-plugins-official` d9e78ca5fbf5) | plugin com MCP e a skill `context7-mcp`, usuário | Documentação atual das bibliotecas (Next.js, Payload e outras) | ligado |
| typescript-lsp (`typescript-lsp@claude-plugins-official` 1.0.0) | plugin, projeto e usuário (ligado nos dois) | Erros de tipo após cada edição | ligado |
| pyright-lsp (`pyright-lsp@claude-plugins-official` 1.0.0) | plugin, usuário | Erros de tipo em Python (o projeto não tem Python) | instalado e desligado (`false` em `~/.claude/settings.json`) |
| cc-plugin-you-should-know (`cc-plugin-you-should-know@builtin`) | plugin embutido do Claude Code, usuário | Vem com o próprio Claude Code; não aparece no `claude plugin list` | ligado (`true` em `~/.claude/settings.json`) |
| easel (`cc-plugin-easel`) | plugin embutido do Claude Code com MCP (`easel`, uma ferramenta: `chart`), sem escopo de configuração | Desenha um gráfico quando números ao longo do tempo ou entre categorias ficam mais claros assim; no projeto, só em relatórios para o dono (ex.: tempos do `test:perf` entre rodadas), nunca no código da loja. Vem com o próprio Claude Code; o dono não instalou | ligado (não está em `~/.claude/settings.json` nem em `.claude/settings.json`, nem em `~/.claude/plugins/installed_plugins.json`) |
| Skill do Payload (oficial) | skill, projeto (`.claude/skills/payload/`) | Boas práticas do Payload | ligado |
| neon (`neon@anthropic-plugin-directory` 2.1.2) | plugin com MCP (OAuth), projeto | Só produção: dev e testes usam o Postgres local (`docs/stack.md`), e o MCP não alcança o banco local. Consultar o banco Neon do projeto `sitesetetoco` (`mute-bar-93178299`, São Paulo, Postgres 18): tabelas, colunas, extensões, índices, branches; comparar schema entre branches, migração testada em branch (`prepare_database_migration` → `complete_database_migration`, etapa 16), consultas lentas e `explain`, snapshots, logs e consumo; skills na seção "Skills do Neon". Regras: escrita não destrutiva que a tarefa exige (extensão, índice, branch de teste) pode sem perguntar; o que apaga, sobrescreve, reseta ou restaura (ferramentas com `destructiveHint`) e qualquer coisa no banco de produção só com OK do dono a cada vez; nunca pedir connection string nem senha (`get_connection_string`, `create_credential`, `reset_postgres_role_password`) | ligado desde 09/11/2026 (etapa 7), com acesso total autorizado pelo dono |
| baseline-ui (terceiros: [ibelick/ui-skills](https://github.com/ibelick/ui-skills), MIT, commit `97dea9e`, 07/11/2026) | skill, projeto (`.claude/skills/baseline-ui/`) | Acabamento de tela (espaçamento, hierarquia, tipografia, estados), ao terminar cada página da loja. Só texto, sem script. Regras do projeto valem mais: não cortar nome de produto (`line-clamp`, WCAG 1.4.12), `tracking-*` e gradientes por token são da marca, `motion/react` e `Base UI` não estão na stack | ligado desde 09/11/2026 (etapa 7) |
| fixing-accessibility (terceiros: [ibelick/ui-skills](https://github.com/ibelick/ui-skills), MIT, commit `97dea9e`, 07/11/2026) | skill, projeto (`.claude/skills/fixing-accessibility/`) | Revisão de acessibilidade (nomes, teclado, foco, formulários, anúncios), ao terminar cada página da loja; correções pequenas. Só texto, sem script | ligado desde 09/11/2026 (etapa 7) |
| frontend-design (oficial Anthropic, 1.1.1) | plugin, projeto | Visual coerente, sem "cara de IA" | ligado |
| Mercado Pago (`mercadopago@claude-plugins-official` 4.3.2) | plugin, projeto | Comandos `/mp-integrate`, `/mp-review` (junto com `/code-review` antes de commit de pagamento), `/mp-test-cards` e `/mp-connect`; skills `mp-test-setup` e `mp-webhooks`; agente `mp-integration-expert`. Tudo que pede `/mp-connect` (login na conta) espera o dono | instalado na etapa 5; desligado de 04/11 a 16/11/2026; religado em 16/11/2026 para a etapa 11 (o hook `validate_mp_credentials.py` volta a bloquear todo comando que cite `.env`, `.env.test` ou `test.env`) |
| pr-review-toolkit (oficial Anthropic, 1.0.1-d9e78ca5fbf5) | plugin, projeto | `/review-pr` completo, com os 6 agentes (`code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`, `type-design-analyzer`, `comment-analyzer`, `code-simplifier`, que pode editar o código); não substitui o `/code-review` de pagamento e segurança | ligado desde 04/11/2026 |
| claude-md-management (oficial Anthropic, 1.0.0-d9e78ca5fbf5) | plugin, usuário | `claude-md-improver` (audita o `CLAUDE.md` contra o código) e `/revise-claude-md` (aprendizados da sessão); só muda com aprovação do dono | ligado desde 04/11/2026 |

## Conectores do claude.ai (MCP)

Vêm da conta do claude.ai; ligar ou desligar por `/mcp`, só com OK do dono.

| Conector | Para quê | Estado |
|---|---|---|
| Claude Docs | Documentos do claude.ai | desligado neste projeto |
| Canva | Designs no Canva (fora da stack: o visual vem de `docs/prototypes/` e dos tokens) | desligado neste projeto |
| Exa | Busca na internet (o WebSearch já cobre) | desligado neste projeto |

Navegador (Claude in Chrome, navegador do app) e computador: as skills existem, mas as ferramentas só aparecem quando o Claude roda no app de desktop ou com a extensão; no terminal, o navegador da loja é o do Playwright.

## Skills do superpowers

O hook `session-start` carrega o `using-superpowers` em toda sessão; ele manda usar a skill que se aplica, mas quem escolhe é o Claude (não é automático). Cada skill usada é anunciada ("Usando X para Y"); o dono pode pedir qualquer uma pelo nome (`/superpowers:<skill>`). Lista na ordem de uma etapa:

| # | Skill | Para quê |
|---|---|---|
| 1 | `brainstorming` | Entender o que construir antes de começar |
| 2 | `writing-plans` | Escrever o plano passo a passo |
| 3 | `using-git-worktrees` | Cópia isolada do projeto para trabalhar (quando isolar) |
| 4 | `subagent-driven-development` | Executar o plano com um subagente por tarefa |
| 5 | `executing-plans` | Executar o plano sem subagentes (alternativa ao 4) |
| 6 | `dispatching-parallel-agents` | Problemas independentes ao mesmo tempo (liberado quando a tarefa precisar: decisão do dono, 01/12/2026) |
| 7 | `test-driven-development` | Teste antes do código, em cada tarefa |
| 8 | `systematic-debugging` | Achar a causa de um bug ou falha antes de corrigir |
| 9 | `requesting-code-review` | Pedir revisão do que foi feito |
| 10 | `receiving-code-review` | Avaliar a revisão com rigor antes de aceitar |
| 11 | `verification-before-completion` | Rodar as provas antes de dizer "pronto" |
| 12 | `finishing-a-development-branch` | Decidir como integrar o trabalho (merge, PR, manter) |
| 13 | `using-superpowers` | Como usar as skills (carregada pelo hook) |
| 14 | `writing-skills` | Criar ou editar skills |
| 15 | `diagnosing-superpowers` | Investigar uma sessão que deu errado |

## Hook do projeto

- **Prettier ao salvar** (`.claude/settings.json`, `PostToolUse` em `Write|Edit`): todo arquivo `.ts`, `.tsx`, `.mts`, `.js`, `.mjs`, `.scss`, `.css`, `.json` ou `.md` dentro do projeto que o Claude grava passa por `pnpm exec prettier --write`. Falha do Prettier não trava a edição (`|| true`); arquivo fora do projeto não é tocado.

## Permissões

- `~/.claude/settings.json`: `defaultMode: bypassPermissions` (o Claude não pede confirmação de ferramenta). Desde 10/11/2026, a pedido do dono, sem listas `ask` e `deny` (saíram `rm -rf`, `git commit`, `git push`, `git reset --hard`, `git clean`, `sudo` e `git push --force`).
- Sem trava técnica, valem as regras escritas: commit só durante a etapa (fluxo do dono); push, force push, `sudo`, apagar dados, migração e tudo que é difícil de desfazer só com OK do dono a cada vez (`~/.claude/CLAUDE.md`, "Honesty and safety").
- `.claude/settings.local.json` não guarda permissões (só `skillOverrides` e `attribution`).

## Skills embutidas do Claude Code

Vêm com o próprio Claude Code (não são plugin). As que o projeto usa:

| Skill | Para quê |
|---|---|
| `/code-review` | Revisão de bugs do diff; obrigatória em pagamento e segurança (regra 8 do "Pronto") |
| `/security-review` | Revisão de segurança das mudanças do branch |
| `/simplify` | Limpeza (reuso, simplificação) do código mudado; só em diff grande (mais de ~300 linhas ou 5 arquivos), antes da revisão |
| `run` | Abrir a loja e ver a mudança funcionando |
| `ship`, `steward` | Commit, push, PR e acompanhar o PR no GitHub; só o dono os inicia (digitando `/ship` ou `/steward`), e push continua pedindo o OK dele |
| `claude-approvals` | Regras do Claude Approvals no GitHub (`.claude/approvals.yml`); o projeto não usa |
| `deep-research` | Pesquisa longa com fontes (comparar ferramentas, regras legais) |
| `claude-api` | Modelos, preços e limites do Claude: consultar antes de responder pergunta sobre isso |
| `workflow-authoring` | Como escrever um Workflow: carregar antes de rodar um |
| `init`, `update-config`, `fewer-permission-prompts`, `keybindings-help`, `loop`, `schedule`, `plugin-authoring`, `skill-creator`, `mcp-builder` | Configuração e automação do próprio Claude Code; só quando o dono pedir |
| `artifact-design`, `artifact-diagramming`, `artifact-capabilities`, `dataviz`, `web-artifacts-builder` | Páginas e diagramas para o dono ver (relatórios); nada vai para a loja |
| `built-in-browser`, `chrome-browser`, `computer-use` | Navegador e computador do dono; liberados sem perguntar quando a tarefa precisar (dono, 10/11/2026) |

Desligadas em `.claude/settings.local.json` (`skillOverrides: off`): `canvas-design`, `pdf`, `docx`, `pptx`, `xlsx`, `google-workspace`, `doc-coauthoring`, `docs`, `algorithmic-art`, `artifact-emulator`, `brand-guidelines`, `import-memory`, `internal-comms`, `morning`, `slack-gif-creator`, `theme-factory` (todas `anthropic-skills:`).

## Skills do Neon (plugin `neon`)

| Skill | Uso no projeto |
|---|---|
| `neon-postgres` | Banco, SQL, schema, índices, busca (`pg_trgm`) |
| `neon-postgres-branches` | Bancos de teste, migração testada em branch (etapa 16) |
| `neon-postgres-egress-optimizer` | Custo de tráfego do banco (consulta que traz dado demais) |
| `neon` | Visão geral; ponto de partida das outras |
| `neon-auth`, `neon-functions`, `neon-object-storage`, `neon-ai-gateway` | **Fora da stack** (login é do Payload, fotos no Cloudinary): não usar sem o dono aprovar |

## Subagentes

Modelos (decisão do dono, de volta em 16/11/2026, quando o limite do Fable renovou): implementar e revisar tarefa (inclusive a revisão da rodada no lugar do Codex) com Opus 5.5 em esforço alto (`model: opus`); corrigir achados (fixer, corretor em lote) e a revisão final do branch com Fable em esforço alto (`model: fable`). Se o limite do Fable acabar, tudo em Opus. Nunca Sonnet nem Haiku. Todos os tipos podem ser usados: para cada tarefa, escolher o certo e mais eficiente e dizer o motivo em 1 linha; nenhum é o padrão (decisão do dono, 01/12/2026). Revisão: 1 revisor por tarefa, o do risco; 2 só em dinheiro ou segurança. O implementador pode chamar `Explore` e `Plan`, nunca um revisor próprio:

| Tipo | Para quê |
|---|---|
| `Plan` | Ler desenho, planejar (só leitura, garantida pela ferramenta) |
| `Explore` | Achar código e arquivos (só leitura) |
| `general-purpose` | Implementar o que não tem especialista, com as skills da tarefa escritas no prompt |
| `pr-review-toolkit:*` (6) | Revisar código: `code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`, `type-design-analyzer`, `comment-analyzer`, `code-simplifier` (pode editar) |
| `mercadopago:mp-integration-expert` | Especialista do plugin do Mercado Pago: implementar, revisar ou depurar a integração (etapas 11, 15); escolhe uma das quatro skills do plugin (`mp-integrate`, `mp-webhooks`, `mp-test-setup`, `mp-review`) e a lê e segue pelo `Read`; não tem as ferramentas `Skill` nem `Agent` (não chama skills como ferramenta nem auxiliares), e só conecta o MCP na hora de uma ferramenta ao vivo. Vem com Sonnet como padrão: sempre passar `model: opus` ou `fable`. Pode encaminhar para o `mp-integrate`, que o projeto não usa: proibir no prompt |
| `web-fetch` | Lê uma página pública da internet e devolve a resposta (desde o Claude Code 2.1.331, 24/11/2026, substitui a ferramenta WebFetch); não abre página com login |
| `claude-code-guide` | Dúvida sobre o próprio Claude Code |
| `fork` | Cópia do Claude com o contexto da conversa, para uma tarefa paralela |
| `claude`, `statusline-setup` | Genérico / linha de status do terminal (raro) |

Subagente já despachado: `SendMessage` continua a conversa com ele (mesmo contexto), `ListAgents` lista os ativos, `TaskStop` para um que está rodando.

## Outras ferramentas da sessão

| Ferramenta | Para quê |
|---|---|
| LSP (typescript-lsp) | Erros de tipo, "ir para definição", referências |
| WebSearch | Pesquisa na internet (ler uma página: subagente `web-fetch`); documentação de biblioteca vai primeiro pelo Context7 |
| Monitor | Acompanhar processo longo (build, e2e) até terminar |
| Worktree (`EnterWorktree`) | Cópia isolada do projeto para trabalhar sem mexer no checkout atual |
| Workflow | Vários subagentes orquestrados; liberado sem perguntar quando a tarefa precisar (dono, 10/11/2026), no tamanho que a tarefa pede (gasta muito); carregar a skill `workflow-authoring` antes, e o Claude Code só roda um com pedido do dono em palavras |
| Modo de planejamento (`EnterPlanMode`) | Planejar sem editar nada até o dono aprovar |
| AskUserQuestion | Pergunta ao dono com opções para escolher |
| ReportFindings | Lista dos achados de uma revisão (`/code-review`) |
| Cron / `schedule` / `loop` / ScheduleWakeup / RemoteTrigger | Tarefa repetida ou agendada (local ou rotina na nuvem do claude.ai); só quando o dono pedir |
| Artifact (+ ArtifactComments, ArtifactData) | Página privada no claude.ai para o dono ver (relatório, diagrama), com comentários e dados da página |
| PushNotification | Aviso no celular do dono ao terminar algo longo |
| SendToProject | Manda o trabalho para um projeto do claude.ai/code; só quando o dono roda `/send-to-project` |
| DesignSync | Sincroniza componentes com um design system do claude.ai/design; só com `/design-sync` do dono (o Claude Design avulso fecha em 14/12/2026) |
| SendFeedback | Rascunho de feedback sobre o Claude Code; só sai com aprovação do dono |
| Codex (fora do Claude) | Revisor do fim de cada rodada (lê o `AGENTS.md`, que manda ler o `CLAUDE.md`). Sem conta desde 12/11/2026: no lugar dele, um revisor novo sem o contexto da sessão (`pr-review-toolkit:code-reviewer`, Opus 5.5) com o mesmo prompt; volta quando o dono disser |

## Planejadas

| Ferramenta | Para quê | Quando instalar |
|---|---|---|
| Web Quality Skills (Addy Osmani) | Core Web Vitals, acessibilidade e SEO para Next.js | Etapas de SEO técnico e testes/performance |
| Chrome DevTools MCP | Análise de desempenho e rede no navegador | Só na etapa de performance; desligar depois |
| Motion skill (opcional) | Animações suaves | Só se a biblioteca Motion for adotada |
| Cloudflare (plugin ou MCP oficial, a conferir) | DNS do domínio e chaves reais do Turnstile | Etapa 23 (decisão do dono, 24/11/2026); só com OK do dono |
