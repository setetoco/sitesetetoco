# Ferramentas do Claude Code

O que ajuda o Claude a construir a loja: plugins, skills e MCPs. Nada daqui faz parte do código do projeto nem chega ao cliente. A stack do projeto (loja, testes e build) está em `docs/stack.md`.

## Regras

- Não instalar, ligar, desligar ou trocar ferramenta sem perguntar ao dono antes.
- Ferramenta de terceiros: conferir origem e conteúdo antes de instalar.
- Mudou alguma ferramenta: atualizar este arquivo no mesmo commit.

## Onde fica a configuração

| Arquivo | Vale para | Vai para o git |
|---|---|---|
| `.claude/settings.json` | plugins do projeto (escopo projeto) e o hook do Prettier | sim |
| `.claude/settings.local.json` | skills desligadas (`skillOverrides`) nesta máquina | não |
| `~/.claude/settings.json` | plugins do usuário (escopo usuário) e permissões, em todos os projetos | não |
| `.claude/skills/` | skills do projeto | sim |

## Instaladas

| Ferramenta | Tipo e escopo | Para quê | Estado |
|---|---|---|---|
| superpowers 7.0.0 (`superpowers@claude-plugins-official`) | plugin, usuário | Método de trabalho: 15 skills e o hook `session-start` (ver "Skills do superpowers") | ligado |
| context7 (`context7@claude-plugins-official`) | plugin com MCP, usuário | Documentação atual das bibliotecas (Next.js, Payload e outras) | ligado |
| typescript-lsp (`typescript-lsp@claude-plugins-official` 1.0.0) | plugin, projeto e usuário (ligado nos dois) | Erros de tipo após cada edição | ligado |
| pyright-lsp (`pyright-lsp@claude-plugins-official` 1.0.0) | plugin, usuário | Erros de tipo em Python (o projeto não tem Python) | instalado e desligado (`false` em `~/.claude/settings.json`) |
| cc-plugin-you-should-know (`cc-plugin-you-should-know@builtin`) | plugin embutido do Claude Code, usuário | Vem com o próprio Claude Code; não aparece no `claude plugin list` | ligado (`true` em `~/.claude/settings.json`) |
| easel (`cc-plugin-easel`) | plugin embutido do Claude Code com MCP (`easel`, uma ferramenta: `chart`), sem escopo de configuração | Desenha um gráfico quando números ao longo do tempo ou entre categorias ficam mais claros assim; no projeto, só em relatórios para o dono (ex.: tempos do `test:perf` entre rodadas), nunca no código da loja. Vem com o próprio Claude Code; o dono não instalou | ligado (não está em `~/.claude/settings.json` nem em `.claude/settings.json`, nem em `~/.claude/plugins/installed_plugins.json`) |
| Skill do Payload (oficial) | skill, projeto (`.claude/skills/payload/`) | Boas práticas do Payload | ligado |
| neon (`neon@anthropic-plugin-directory` 2.1.2) | plugin com MCP (OAuth), projeto | Consultar o banco Neon do projeto `sitesetetoco` (`mute-bar-93178299`, São Paulo, Postgres 18): tabelas, colunas, extensões, índices, branches; comparar schema entre branches, migração testada em branch (`prepare_database_migration` → `complete_database_migration`, etapa 16), consultas lentas e `explain`, snapshots, logs e consumo; skills na seção "Skills do Neon". Regras: escrita não destrutiva que a tarefa exige (extensão, índice, branch de teste) pode sem perguntar; o que apaga, sobrescreve, reseta ou restaura (ferramentas com `destructiveHint`) e qualquer coisa no banco de produção só com OK do dono a cada vez; nunca pedir connection string nem senha (`get_connection_string`, `create_credential`, `reset_postgres_role_password`) | ligado desde 09/11/2026 (etapa 7), com acesso total autorizado pelo dono |
| baseline-ui (terceiros: [ibelick/ui-skills](https://github.com/ibelick/ui-skills), MIT, commit `97dea9e`, 07/11/2026) | skill, projeto (`.claude/skills/baseline-ui/`) | Acabamento de tela (espaçamento, hierarquia, tipografia, estados), ao terminar cada página da loja. Só texto, sem script. Regras do projeto valem mais: não cortar nome de produto (`line-clamp`, WCAG 1.4.12), `tracking-*` e gradientes por token são da marca, `motion/react` e `Base UI` não estão na stack | ligado desde 09/11/2026 (etapa 7) |
| fixing-accessibility (terceiros: [ibelick/ui-skills](https://github.com/ibelick/ui-skills), MIT, commit `97dea9e`, 07/11/2026) | skill, projeto (`.claude/skills/fixing-accessibility/`) | Revisão de acessibilidade (nomes, teclado, foco, formulários, anúncios), ao terminar cada página da loja; correções pequenas. Só texto, sem script | ligado desde 09/11/2026 (etapa 7) |
| frontend-design (oficial Anthropic) | plugin, projeto | Visual coerente, sem "cara de IA" | ligado |
| Mercado Pago (`mercadopago@claude-plugins-official` 4.3.2) | plugin, projeto | `/mp-integrate`, `/mp-test-cards`, `/mp-test-setup`, `/mp-webhooks`, `/mp-review` (junto com `/code-review` antes de commit de pagamento). Tudo que pede `/mp-connect` (login na conta) espera o dono | instalado na etapa 5; desligado de 04/11 a 16/11/2026; religado em 16/11/2026 para a etapa 11 (o hook `validate_mp_credentials.py` volta a bloquear todo comando que cite `.env`, `.env.test` ou `test.env`) |
| pr-review-toolkit (oficial Anthropic) | plugin, projeto | `/review-pr` completo, com os 6 agentes (`code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`, `type-design-analyzer`, `comment-analyzer`, `code-simplifier`, que pode editar o código); não substitui o `/code-review` de pagamento e segurança | ligado desde 04/11/2026 |
| claude-md-management (oficial Anthropic) | plugin, usuário | `claude-md-improver` (audita o `CLAUDE.md` contra o código) e `/revise-claude-md` (aprendizados da sessão); só muda com aprovação do dono | ligado desde 04/11/2026 |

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
| 6 | `dispatching-parallel-agents` | Tarefas independentes ao mesmo tempo (só com aprovação: regra de uma tarefa por vez) |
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
- `.claude/settings.local.json` não guarda permissões (só `skillOverrides`).

## Skills embutidas do Claude Code

Vêm com o próprio Claude Code (não são plugin). As que o projeto usa:

| Skill | Para quê |
|---|---|
| `/code-review` | Revisão de bugs do diff; obrigatória em pagamento e segurança (regra 8 do "Pronto") |
| `/security-review` | Revisão de segurança das mudanças do branch |
| `/simplify` | Limpeza (reuso, simplificação) do código mudado |
| `run` | Abrir a loja e ver a mudança funcionando |
| `ship`, `steward` | Commit, push, PR e acompanhar o PR no GitHub; só o dono os inicia (digitando `/ship` ou `/steward`), e push continua pedindo o OK dele |
| `claude-approvals` | Regras do Claude Approvals no GitHub (`.claude/approvals.yml`); o projeto não usa |
| `deep-research` | Pesquisa longa com fontes (comparar ferramentas, regras legais) |
| `claude-api`, `init`, `update-config`, `fewer-permission-prompts`, `keybindings-help`, `loop`, `schedule`, `workflow-authoring`, `plugin-authoring`, `skill-creator`, `mcp-builder` | Configuração e automação do próprio Claude Code; só quando o dono pedir |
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

Modelos (decisão do dono, de volta em 16/11/2026, quando o limite do Fable renovou): implementar e revisar tarefa (inclusive a revisão da rodada no lugar do Codex) com Opus 5.5 em esforço alto (`model: opus`); corrigir achados (fixer, corretor em lote) e a revisão final do branch com Fable em esforço alto (`model: fable`). Se o limite do Fable acabar, tudo em Opus. Nunca Sonnet nem Haiku. Usar o tipo mais específico:

| Tipo | Para quê |
|---|---|
| `Plan` | Ler desenho, planejar (só leitura, garantida pela ferramenta) |
| `Explore` | Achar código e arquivos (só leitura) |
| `general-purpose` | Implementar uma tarefa do plano |
| `pr-review-toolkit:*` (6) | Revisar código: `code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`, `type-design-analyzer`, `comment-analyzer`, `code-simplifier` (pode editar) |
| `mercadopago:mp-integration-expert` | Especialista do plugin do Mercado Pago: implementar, revisar ou depurar a integração (etapas 11, 15); usa as skills do plugin e só conecta o MCP na hora de uma ferramenta ao vivo |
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
| Workflow | Vários subagentes orquestrados; liberado sem perguntar quando a tarefa precisar (dono, 10/11/2026), no tamanho que a tarefa pede (gasta muito) |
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
