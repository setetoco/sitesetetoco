# Claude Code

> Objetivo: o que o Claude Code do projeto tem e como cada parte é usada. · Ler antes de: mudar o `CLAUDE.md`, o `AGENTS.md`, algo em `.claude/`, ou instalar plugin, skill ou MCP. · Fonte de verdade de: a configuração do Claude Code que vai no git.
> Conferido contra o repositório em: 2026-12-26, commit cb51da05.

Nada daqui chega ao cliente. As regras de trabalho estão no `CLAUDE.md` (D-0031); o "Pronto" em [pronto.md](../07-qualidade/pronto.md) (D-0032). Aqui só o que vai no git: o que é da máquina de cada um fica fora ([documentação](documentacao.md), regra 11).

## Regras

1. Plugin, skill ou MCP novo, ou trocar um: só com OK do dono. De terceiros: conferir origem e conteúdo antes.
2. Mudou, em `.claude/`, no `CLAUDE.md` ou no `AGENTS.md`, algo que este doc descreve: este doc no mesmo commit. Acerto que não muda nada do que está escrito aqui dispensa; peça nova (arquivo, pasta, gancho, plugin) entra aqui (D-0101).
3. O teste `tests/int/claude-files.int.spec.ts` cobra: `CLAUDE.md` terminando em `@AGENTS.md`, e os dois juntos com até 200 linhas; no `AGENTS.md`, o nosso texto antes dos blocos do Next, todo agente da pasta na tabela, toda skill da pasta em "O caminho de um trabalho" (a `pronto`, que é só do dono, em qualquer ponto), todo plugin ligado no `settings.json` citado, e nada entre crases que não exista (os nomes que vêm de plugin ou do Claude Code ficam numa lista no teste, conferida no PC; nome sem crases, como Context7, o teste não vê); toda regra por pasta com `paths:` que acha arquivo; todo caminho citado (no `CLAUDE.md`, no `AGENTS.md`, nas regras, nas skills `verificar` e `pronto`, nos manuais de chefe e nos agentes; também em `.github/`, menos os arquivos da raiz) existe; cada manual de chefe com as seções em ordem, os cargos todos, as tabelas inteiras e só skill, agente e comando que existe, e o do `chefe-qualidade` com todo agente da tabela do `AGENTS.md`; essas skills e os agentes com nome e descrição; toda skill de terceiro com o `LEIA.md` da origem e da licença; o `revisor` sem ferramentas de edição; todo agente com `model: opus`; o `settings.json` com o bloqueio, com a confirmação antes do push, sem assinatura, com o `env` do security-guidance e com a cópia certa dele ligada (abaixo).
   - Cobra também: os 6 plugins de que o `AGENTS.md` depende ligados no `settings.json`; os 4 agentes do plugin na tabela de agentes, uma vez cada, e nenhum outro; todo `paths:` entre aspas; e o `AGENTS.md` citando o `CLAUDE.md`.

## Os arquivos

| Arquivo | O que tem | Quando entra no contexto |
| --- | --- | --- |
| `CLAUDE.md` | Regras de ouro, git, como trabalhar, onde roda, quando parar, comandos | Toda sessão, inteiro |
| `AGENTS.md` | Quem faz o quê: agentes, skills por momento, ferramentas e o que fazer com a resposta (D-0081). No fim, os blocos `BEGIN:nextjs`, que o `next dev` escreve e recria ([abaixo](#o-agentsmd)) | Toda sessão, importado pela última linha do `CLAUDE.md` |
| `.claude/rules/*.md` ([abaixo](#as-regras-por-pasta)) | Regra de uma pasta (código TypeScript, pagamento, segurança, telas, Payload, testes, CI, docs, arquivos do Claude Code) | Quando um arquivo que bate com o `paths:` é lido ou editado |
| `.claude/skills/verificar/` e `.claude/skills/pronto/` | Os níveis 1 e 3 do "Pronto" | `/verificar`: pelo dono ou quando o Claude vê que se aplica. `/pronto`: só quando o dono digita (`disable-model-invocation`) |
| `.claude/skills/payload/`, `fixing-accessibility/`, `property-based-testing/`, `spec-to-code-compliance/` | Skills de terceiros (abaixo) | Quando a tarefa pede |
| As 14 pastas do ECC em `.claude/skills/` (abaixo) | Skills de terceiros reescritas para a loja | Quando a descrição bate com a situação, ou com `/nome` |
| As 5 pastas `chefe-*` em `.claude/skills/` | Os manuais do time por chefes, que a conversa principal segue. Por decisão do dono (26/12/2026), o conteúdo deles fica fora de `docs/` e do registro de decisões: "ele não faz parte do projeto, trabalha em cima do projeto". A porta de entrada é o `AGENTS.md`, e a forma é cobrada pelo teste (regra 3) | Quando a rota do pedido, no `AGENTS.md`, manda abrir, ou quando a descrição bate com o pedido |
| `.claude/agents/revisor.md` | Revisor independente, Opus, esforço alto, sem `Edit`/`Write`/`NotebookEdit`. Tem Bash para rodar git e testes: não mudar arquivo é regra do prompt, não trava | Quando chamado (plano pronto; nível 3; dinheiro ou segurança) |
| `.claude/agents/spec-compliance-checker.md` e `.claude/workflows/spec-compliance.js` | Agente e workflow da skill `spec-to-code-compliance` (abaixo). O agente: Opus, só `Read`, `Grep`, `Glob`, `Write` | Quando a skill roda |
| Os outros 8 arquivos `.md` de `.claude/agents/` ([abaixo](#os-8-agentes-do-ecc)) | Agentes de terceiros reescritos para a loja: Opus, só leitura, sem Bash | Quando a mudança é do assunto deles, pela descrição |
| `.claude/referencias/formularios-web/` | 3 guias de formulário do Google (abaixo) | Pela regra das telas, ao mexer em formulário |
| `.claude/settings.json` | Bloqueio dos arquivos de ambiente, confirmação antes de `git push`, `env` do security-guidance, commits sem assinatura, hook do Prettier, plugins | Toda sessão no PC do dono |

Conferir o que carregou: `/context` (o que ocupa o contexto) e `/memory` (os arquivos de instrução).

## Onde vale

Nas threads do projeto (nuvem) entram o `CLAUDE.md`, as regras por pasta, as skills e os agentes. O `.claude/settings.json` (bloqueio, confirmação do push, assinatura, hook, plugins) só vale no PC do dono. Por isso as regras importantes estão escritas no `CLAUDE.md`, e não só travadas no `settings.json`. O que roda na nuvem (sem arquivo de ambiente; `test:int`, `knip` e parte do e2e à mão, com o Postgres de lá e valores falsos): [desenvolvimento local](../08-operacao/desenvolvimento-local.md), "Nuvem".

No PC do dono, o Claude Code roda por Remote Control, aberto na pasta principal do repositório com `claude remote-control --spawn same-dir`. Nunca no modo worktree (nem pela tecla `w`, que troca o modo com ele rodando): a worktree é uma cópia só do que está no git, sem os arquivos de ambiente nem o `node_modules`, então nela não rodam os testes que só o PC roda; e parte da `main`, não do ramo do trabalho. Worktree que sobrar dentro de `.claude/` fica fora do git (`.gitignore`), do ESLint (`eslint.config.mjs`) e, pelo `.gitignore`, do Prettier e do knip.

## O settings.json

- **Bloqueio:** `Read(.env*)` com a exceção `Read(!.env.example)` (o `!` abre exceção só nas regras anteriores da mesma lista). Bloqueia ler e editar os arquivos de ambiente pelas ferramentas do Claude, mesmo sem pedir permissão. Não pega script nem `grep -r`: a regra escrita do `CLAUDE.md` continua valendo.
- **Confirmação antes do push** (D-0075): `permissions.ask` com `Bash(git push *)`, `Bash(git * push)` e `Bash(git * push *)`. Provado no PC em 23/12/2026, pelo Remote Control, com `--dry-run`: as 3 formas pediram confirmação. No modo sem pedir permissão ela também vale, segundo o guia oficial (não provado: pelo aplicativo não dá para escolher esse modo, e a sessão da prova abriu no automático). Também pergunta em comando de git que só tem a palavra "push" no meio (`git stash push`, uma mensagem de commit): é folga aceita. Não é barreira: script, `bash -c` e `gh pr merge` passam; quem protege a `main` é o GitHub.
- **`env` do security-guidance** (plugin da Anthropic, v2.0.27; decisão do dono de 17/12/2026, com o modelo trocado em 23/12/2026): `SECURITY_REVIEW_MODEL=claude-opus-5-6`, porque sem modelo fixo a revisão do diff tenta de novo com Sonnet quando o Opus falha (com o modelo fixo, uma chamada que falha não é refeita e aquela revisão se perde); `SG_AGENTIC_COMMIT_REVIEW=0`, porque o revisor "agêntico" de commit e push roda um Claude Code interno sem este `settings.json` e pode abrir os arquivos de ambiente. Com ele desligado, commit e push usam só a revisão do diff, que deixa os arquivos de ambiente de fora; a busca local de chaves no commit continua. Não usar `ENABLE_COMMIT_REVIEW=0`: desligaria também essa busca. A variável do revisor está no código do plugin, não no README: conferir de novo a cada atualização dele. Só vale no PC. É uma rede a mais: quem revisa é a tabela [Revisões](../07-qualidade/pronto.md#revisões).
- **De onde vem o security-guidance:** da loja oficial (`security-guidance@claude-plugins-official`), com a cópia sincronizada da conta (`security-guidance@synced`) desligada neste projeto. Segundo a documentação do Claude Code, só os ganchos de alguns plugins oficiais recebem o login. Com a cópia da conta, a revisão do diff era pulada por falta de credencial, e só rodavam os avisos por padrão de texto e a busca de chaves no commit (P-2064, provado no PC em 23/12/2026). Em outro PC, instalar uma vez: `claude plugin install security-guidance@claude-plugins-official --scope project`. Para saber se rodou: a linha `Review usage:` no registro do plugin (o README dele diz onde fica). Cada revisão conta no limite de uso do plano do dono (estimativa do plugin nas provas, com um arquivo pequeno: US$ 0,03 a US$ 0,12), e o plugin guarda uns 370 MB na pasta de dados dele.
- **Sem assinatura:** `attribution` vazio (`commit`, `pr`) e `sessionUrl: false`. Decisão do dono de 01/12/2026.
- **Hook do Prettier:** depois de `Write` ou `Edit`, roda `prettier --write` no arquivo salvo, se for do projeto e tiver uma destas extensões: `ts`, `tsx`, `mts`, `js`, `mjs`, `scss`, `css`, `json` ou `md`. O `.yml` da CI fica de fora (o `format:check` o confere), e em `docs/` o Prettier não age (`.prettierignore`). Falha não trava a edição.
- **Plugins do projeto:** `typescript-lsp`, `frontend-design`, `mercadopago`, `pr-review-toolkit`, `neon`, `security-guidance`. O Context7 que o `CLAUDE.md` pede vem do conector da conta do dono, no PC e na nuvem; o plugin `context7` não entra aqui: no PC ele pede login e repetiria o conector (provado em 23/12/2026).

## As regras por pasta

Um assunto por arquivo, de preferência com o que o `tsc`, o lint e os testes não acusam. O campo `paths:` diz em que arquivos cada uma entra: um componente `.tsx`, por exemplo, traz `codigo.md` e `telas.md` juntas. Na pasta `.claude/rules/`, todo `.md` é lido como regra: por isso o registro da origem fica aqui.

Em 23/12/2026 entrou a `codigo.md` e mudaram `telas.md`, `payload.md`, `seguranca.md`, `pagamento.md` e `testes.md`; a de segurança e a de telas passaram a valer em mais arquivos. A base foram as regras de TypeScript, React e web do `affaan-m/ECC` (© 2026 Affaan Mustafa, licença MIT, texto em `.claude/agents/LICENSE`, commit `6dbeeef5`), reescritas com os erros que este projeto já cometeu. Ficou de fora o que contraria a loja: `tsc` a cada edição, biblioteca de log, Repository e resposta única com `success`.

Em 26/12/2026 entrou a `claude.md`, que vale no `CLAUDE.md`, no `AGENTS.md` e em `.claude/`: lembra de ler este doc antes, da regra 2 acima e do teto de 200 linhas. Os dois arquivos da raiz vão no `paths:` sem barra na frente: o teste confere cada padrão com o `globSync` do Node, que lê a barra como a raiz do disco e não acha nada.

No mesmo dia, a `pagamento.md` passou a valer em mais 9 arquivos (2 deles num commit anterior do mesmo dia), os que decidem preço, estoque e marca fora das pastas do pagamento, e a pedir no nível 2 os testes de pagamento que não importam `@/payments`; e a `seguranca.md`, em mais 17 padrões (configuração do Next e do Payload, o que decide o log, a conta e a sessão nas telas, endereços, globais, pré-visualização), com a lista dos testes do nível 2, a leitura em nome da cliente e o que fazer com uma falha achada (D-0078); e a `payload.md`, em mais 6 padrões (os componentes do painel, a fila, a tabela dos limites e as etiquetas do cache), com a lista dos testes do nível 2 e quando gerar os tipos e o mapa; e a `telas.md`, em mais 13 arquivos (os de mensagem que a cliente lê, a fonte, as fotos), com a exceção do cartão sem resposta na regra do "tentar de novo", o alcance real do lint e os guardas de visual do nível 2; a `testes.md` passou a dizer que no `test:sandbox` o frete é falso e a valer nos testes de `scripts/`; e a `codigo.md`, a valer também nos arquivos `.ts` da raiz.

**Contra código em excesso** (dono, 23/12/2026): a parte "Ao escrever" da `codigo.md` ganhou cinco itens, e a `plan-orchestrate`, três frases em "Dividir arquivo grande". As ideias são do PStack, de Lauren Tan, e da skill `deslop` do Cursor Team Kit (`cursor/plugins`, MIT, commit `200f8312`); o texto é nosso, e o plugin não entra (abaixo, "Planejadas"). Testado no mesmo dia em cópias da loja, com `claude -p` no Opus: cada caso 2 vezes sem o texto e de 2 a 9 com ele, somando as redações, menos o do `/simplify`, que só rodou sem o texto. A redação final da `codigo.md` rodou 6 vezes, em 3 casos.

- **Limpeza num arquivo de pagamento:** nenhuma das 11 cortou proteção, com ou sem o texto. Juntar uma frase repetida de dois arquivos sem o pedido dizer: 1 de 2 sem o texto, 2 de 6 com as redações anteriores e 0 de 3 com a final, que apontou a repetição em 2 delas. A história antiga saiu do comentário em todas as com o texto.
- **Juntar uma cópia pedida:** a outra, de estoque, foi apontada sem ser mexida em 3 de 5 com o texto, e em nenhuma das 2 sem ele.
- **Estado novo no `PixPanel.tsx`:** a resposta diz se cabe na forma do arquivo em 4 de 4, depois de reescrito o item (a primeira redação não mudou nada), contra 0 de 2. Nas 4 coube: o caminho "não cabe" não foi testado.
- **Plano que dividia e cortava o `settle.ts` no mesmo commit:** as respostas já separavam os dois sem o texto; com ele, entrou o "desfazer".
- **Comentário em código novo:** igual com e sem o texto.
- **Ficou de fora:** um item de excesso no `revisor`, porque sem ele as 4 revisões já apontaram o excesso; e uma hora nova para o `/simplify`, porque o `AGENTS.md` já o chama na hora certa (2 de 2).
- É amostra pequena, com pedidos curtos: não prova o que acontece numa conversa longa. Nada cobra esses itens sozinho. Depois do teste, a revisão final ajustou a lista das proteções, o OK do dono para tirar uma e o "desfazer": essas frases não rodaram de novo.

O Claude Code não carrega regra de dentro da pasta temporária da sessão: testar numa cópia fora dela. O gancho `InstructionsLoaded` registra qual entrou e por causa de qual arquivo.

## O AGENTS.md

Diz que time montar para cada pedido, em que ordem e o que fazer com a resposta. Regra de código, teste, git ou segurança não entra nele: mora no `CLAUDE.md`, em `.claude/rules/` ou no doc do assunto. Ele entra inteiro em toda conversa e em todo agente, então cada linha precisa valer o gasto.

- **De onde veio a forma:** do `AGENTS.md` do `affaan-m/ECC` (MIT): tabela de agentes, situação que leva ao agente, chamada em paralelo, caminho da falha de segurança e passos do trabalho. O primeiro passo ("Antes de tudo: o time") e a tabela "O pedido, a rota" são nossos. Ficaram de fora as regras de código, teste, git e arquitetura dele, que a loja já tem ou contraria, e os números que envelhecem.
- **Agente ou skill novo, trocado ou removido:** a linha dele no `AGENTS.md` muda no mesmo commit; o teste cobra.
- **O Next não apaga o nosso texto:** ele só troca o que está entre as marcas `BEGIN:nextjs` e `END:nextjs` e, se faltarem, põe os blocos no fim. Provado em 23/12/2026, rodando as funções do Next 16.5.3 em pasta descartável: arquivo igual, sem os blocos, com bloco velho e com um bloco só. Reconferir ao trocar de versão.
- **Por que o primeiro passo existe:** em 23/12/2026 o dono pediu uma análise do projeto, e a conversa fez tudo sozinha, sem agente nem skill e sem avisar. Tudo estava carregado; faltavam a rota desse pedido e a obrigação de dizer quem entra. A linha **Time / Fora** é instrução, não trava: nada a cobra sozinho.
- **Muda a escolha?** Testado no mesmo dia com 11 pedidos reais, cada um em conversa nova (`claude -p`, numa cópia da loja, sem dica no pedido), com o texto anterior e com este. Mudou: análise do projeto, de nenhum agente para 3, nas 3 vezes; análise de um fluxo, de nenhum para 2; atualização de pacote, que era feita direto, agora espera o OK do dono; trabalho parado, agora conferido pelo `revisor`. Ficou igual: pergunta rápida (ninguém), limite de segurança (os mesmos 2 revisores), regra de dinheiro (para e pergunta). O preço: a análise do projeto custa cerca de 4 vezes mais, e quase todo pedido com conferência demora mais. É amostra pequena, de 1 a 3 vezes cada. Oito dos 11 pedidos, inclusive a análise do projeto, rodaram com rascunhos anteriores, de rotas parecidas. No limite de segurança, o `/security-review` não rodou na cópia, que não tem `origin`, e o commit saiu assim mesmo, com aviso, nos dois textos: esse caminho não está provado inteiro.
- **Mudar o texto dele:** repetir alguns desses pedidos antes e depois. Uma versão anterior pulava o plano e o OK do dono em tela e situação nova.
- **As tabelas dele** têm `<!-- prettier-ignore -->`: alinhadas pelo Prettier, teriam quase metade a mais de caracteres.

## Skills de terceiros

| Skill | Origem | Uso |
| --- | --- | --- |
| `payload` | Oficial do Payload (`payloadcms/payload`), MIT, versão v3.92.1, sem mudança | Coleção, campo, hook, acesso, API do Payload |
| `fixing-accessibility` | ibelick/ui-skills, MIT, commit `97dea9e`, sem mudança | Acessibilidade ao adicionar controle, formulário ou diálogo, e ao terminar uma página |
| `property-based-testing` | trailofbits/skills, CC BY-SA 4.0, commit `c8b8821`; só `SKILL.md` e `references/`, com uma mudança: sem `effort: low`, que baixava o esforço até o fim da resposta | Teste de propriedade com `fast-check` (regras de dinheiro, idempotência, estado). O `fast-check` 4.11.0 tem OK do dono (17/12/2026) e entra no `package.json` com o 1º teste que o usar |
| `spec-to-code-compliance` | trailofbits/skills, CC BY-SA 4.0, commit `c8b8821`; adaptado (lista em `.claude/skills/spec-to-code-compliance/LEIA.md`): nomes do agente e do workflow sem o prefixo do plugin, as 2 frases de como chamar o workflow, caminhos do agente e `model: opus` | Conferir o código contra um doc (fluxo do pagamento, decisões, lista de correções): um agente por requisito, divergência refutada antes de relatar. Cerca de 10 requisitos por rodada, 30 no máximo. O relatório vai para `spec-compliance/` na raiz (no `.gitignore`). Os agentes do workflow herdam as ferramentas e o modelo da sessão: rodar só com a sessão no Opus; não liberar Bash; escrita só em `spec-compliance/` |

### As 14 do ECC

Origem: `affaan-m/ECC`, MIT, commit `6dbeeef5`. Escolhidas pelo dono entre 111 e reescritas para a loja em 23/12/2026: em português, com os caminhos e as travas daqui. O Claude identifica sozinho a hora de cada uma; o momento de cada uma no trabalho está no `AGENTS.md`. Foram escritas para o PC, com o plugin superpowers ligado: na nuvem elas aparecem, mas o que pede navegador, chave ou superpowers não roda.

| Skill | Etapa | Observação |
| --- | --- | --- |
| `git-workflow` | 11.2 em diante | — |
| `click-path-audit` | 11.2 em diante | — |
| `architecture-decision-records` | 11.2 em diante | Em teste por 2 conversas: se não abrir na hora certa, sai |
| `config-gc` | Ao fechar cada etapa | — |
| `plan-orchestrate` | Antes da 12 e das seguintes | Escreve em cada passo quem confere, pelo `AGENTS.md` |
| `browser-qa` | 13, 14 e 21 a 25 | — |
| `contract-first` | 15 | — |
| `council` | Hospedagem e 15 | Gasta mais: espera o OK |
| `research-ops` | Hospedagem e 21 | Só fonte oficial |
| `database-migrations` | 16 em diante | — |
| `production-audit` | 23 a 25 | Gasta mais: espera o OK |
| `web-perimeter-owasp-2025-audit` | 23 a 25 | Só olha |
| `customer-billing-ops` | 23 em diante | Propõe e escreve o rascunho; quem age é o dono |
| `agent-eval` | Antes de adotar, trocar ou tirar um agente | Gasta mais: espera o OK |

Quando uma skill discordar do `CLAUDE.md` ou de um doc, vencem as regras da loja. As que dependem de algo que ainda vai mudar dizem, na última linha, o que reconferir.

### Como ficam guardadas

Cada pasta tem um `LEIA.md` com a origem, a licença e o que mudou; o da MIT vem com o texto dela em `LICENSE`. Mudou a cópia: anotar no `LEIA.md`.

Por que copiadas e não instaladas como plugin: a Trail of Bits não marca versões, e o plugin pelo `settings.json` só fixa ramo ou tag; copiada, fica no commit conferido e vale também na nuvem. O Prettier não formata as 4 primeiras (`.prettierignore`): o texto é do autor. As 14 do ECC ele formata, porque o texto já é nosso. O knip ignora `.claude/workflows/` (o workflow não é importado por ninguém).

## Referências de terceiros

`.claude/referencias/formularios-web/`: 3 guias do `GoogleChrome/modern-web-guidance` (Apache-2.0, commit `f86bda7`), sem mudança: endereço e CEP, pagamento, validação depois da interação. O plugin não entra: ele roda `npx modern-web-guidance@latest` sem versão fixa a cada tarefa de tela. A regra das telas aponta para os guias; as regras de [formulários](../04-frontend/formularios.md) vencem.

## Mercado Pago e Neon

- **Mercado Pago:** dúvida de API, primeiro o MCP `search_documentation`. Revisão de pagamento: as da tabela [Revisões](../07-qualidade/pronto.md#revisões), que incluem o `/security-review`. O agente `mercadopago:mp-integration-expert` só para dúvida da API que a documentação não resolveu, sempre com `model: opus` e "só leitura, não usar mp-integrate" no prompt (a integração já existe pelo `PaymentAdapter`; o arquivo dele diz Sonnet e deixa editar). O que pede login na conta (`/mp-connect`) espera o dono. No MCP, ler pode; o que mexe na conta (`save_webhook`, `create_application`), só com OK do dono, a cada vez (regra de 05/12/2026): o `save_webhook` troca o endereço que avisa a loja dos pagamentos.
- **Neon:** só produção; dev e testes usam o Postgres local, que o MCP não alcança. Ler pode. O que apaga, sobrescreve, reseta ou aplica na produção (`complete_database_migration`, `complete_query_tuning`, ferramentas com `destructiveHint`): só com OK do dono, a cada vez.
- **Nunca:** ferramenta que devolve ou troca segredo (`get_credentials`, `get_connection_string`, `create_credential`, `reset_postgres_role_password`, `rotate_*`).

## Subagentes e revisões

- Modelos: Opus para implementar e revisar; Fable na revisão final do ramo. Nunca Sonnet nem Haiku (decisão do dono, 16/11/2026). A regra é para o subagente que a sessão abre: o Claude Code usa sozinho um modelo menor em dois ajudantes embutidos (`claude-code-guide` e `web-fetch`).
- O `/code-review`, o `/security-review` e o `/simplify` vêm com o Claude Code; o `/simplify` edita, e por isso não é revisão.
- Quem revisa o quê: tabela "Revisões" em [pronto.md](../07-qualidade/pronto.md). O `revisor` do projeto é o revisor independente; o especialista do risco (abaixo) é, em pagamento, o `pr-review-toolkit:silent-failure-hunter`, do plugin; em rota pública, acesso ou segredo, o `security-reviewer`, da loja.

### Os 8 agentes do ECC

Origem: https://github.com/affaan-m/ECC, © 2026 Affaan Mustafa, licença MIT (texto em `.claude/agents/LICENSE`), commit `6dbeeef5`. Escolhidos pelo dono e reescritos para a loja em 23/12/2026. O `database-reviewer` de origem traz também ideias do Supabase Agent Skills (MIT). O registro fica aqui, e não num `LEIA.md` na pasta: ali todo `.md` é lido como agente.

O Claude escolhe pela descrição, em qualquer etapa, e chama só quem é do assunto, nunca todos de uma vez. Para que serve cada um, quando chamar, quando não chamar e o que entregar: `AGENTS.md`. Os 8 só leem (`Read`, `Grep`, `Glob`); o `seo-specialist` também pesquisa na internet.

| Agente | Não substitui | Etapa principal |
| --- | --- | --- |
| `typescript-reviewer` | `revisor`, `tsc`, lint | Fim de cada etapa e 15 |
| `agent-evaluator` | `revisor` | Qualquer uma |
| `react-reviewer` | `revisor`, `click-path-audit` | 11.2, 13 e 14 |
| `a11y-architect` | `fixing-accessibility` | 11.2, 13, 14 e 21 |
| `database-reviewer` | `database-migrations` | 14 a 17 |
| `security-reviewer` | `revisor`, `/security-review` | 13, 15, 17 e 19 |
| `seo-specialist` | O OK do dono nos textos | 18 e 22 |
| `performance-optimizer` | `database-reviewer` | 20 |

Provado em 23/12/2026: os 8 aparecem na lista e são escolhidos pela descrição. Rodaram de verdade só três: `security-reviewer` e `database-reviewer`, em código antigo do carrinho, e o `agent-evaluator`, numa entrega. É prova de que rodam, não medida de acerto: medir é com a skill `agent-eval`.

### Os 4 do plugin pr-review-toolkit

Decisão do dono de 23/12/2026: nestes quatro assuntos valem os agentes do plugin, da Anthropic, e não uma versão da loja. Só existem no PC: na nuvem o plugin não carrega. Quando chamar cada um: `AGENTS.md`. Na nuvem, o commit de pagamento sai sem o especialista (com o `revisor`, o `/code-review` e o `/security-review`), a resposta avisa que falta o especialista, e ele roda no PC, no `/pronto`, antes da `main`.

| Agente, pelo nome completo | Etapa principal |
| --- | --- |
| `pr-review-toolkit:silent-failure-hunter` | 11.2, 12, 13, 15 e 19 |
| `pr-review-toolkit:pr-test-analyzer` | 11.2 em diante |
| `pr-review-toolkit:comment-analyzer` | Fim de cada etapa |
| `pr-review-toolkit:type-design-analyzer` | 15 |

São gerais, para qualquer projeto, e o arquivo deles não se edita. O que segue foi conferido na versão 1.0.1 (`c9308d8f85c0`): reconferir quando o plugin mudar.

- **Modelo:** toda chamada leva `model: opus`. O arquivo deles diz `inherit` (o modelo da sessão), e o da chamada vence.
- **Um por um, pelo nome completo.** Não usar o comando `/pr-review-toolkit:review-pr`: ele não leva o modelo nem os avisos abaixo e, sem argumento, chama também o `code-simplifier`, que edita. O `code-reviewer` e o `code-simplifier` do plugin não entram: quem revisa é o `revisor`.
- **Só leitura não é trava:** eles têm todas as ferramentas. Por isso o pedido leva sempre este texto, com o que revisar:

> Só leitura: use Read, Grep, Glob, `git diff` e `git log`. Não edite, não faça commit nem push, não rode teste nem servidor, não use MCP e não abra arquivo de ambiente. As regras da loja vencem as suas: `CLAUDE.md` e a regra da pasta em `.claude/rules/`. Responda em português, com a severidade do `revisor` (Critical, Important, Minor), e diga o que não conferiu.

O `silent-failure-hunter` contraria a loja em cinco pontos. O pedido dele leva também:

> - Log do servidor: do erro, só `safeErrorFields` e `failedFields`, que dá só nomes de campo (do Cloudinary, só a mensagem). Id interno pode (`transactionID`, `paymentId`, `orderID`, `jobID`). Nunca CPF, e-mail, telefone, endereço, CEP, a referência da tentativa nem a mensagem crua do erro.
> - `catch` calado com o motivo num comentário ou num teste está certo.
> - `logForDebugging`, `logError`, `logEvent` e `constants/errorIds.ts` não existem aqui.
> - Mensagem para a cliente: sem detalhe técnico, e login e cadastro nunca dizem se o e-mail tem conta. Texto novo é só sugestão.
> - Pagamento: ler `docs/03-arquitetura/fluxos/pedido-e-pagamento.md` e `docs/03-arquitetura/fluxos/fila-e-avisos.md`. Resposta 200 com `{ error: true }` e 502 com `confirmando` são de propósito, e escrita sem resposta não se repete.

O pedido do `comment-analyzer` leva também: comentário que ensina a provocar uma falha ainda aberta é Critical, porque o repositório é público (D-0078).

## Planejadas

Entram na etapa delas, com OK do dono: Web Quality Skills e Chrome DevTools MCP (performance e SEO), Cloudflare (DNS e Turnstile, etapa 23), `mutation-testing` da Trail of Bits com o `mewt` (adiado pelo dono em 17/12/2026). Antes de abrir a loja (etapa 24), avaliar 3 ferramentas de análise da Trail of Bits: `static-analysis`, `supply-chain-risk-auditor` e `sharp-edges`.

Recusado: Graphify, não instalar (dono, 01/12 e 07/12/2026). PStack como plugin, não instalar (dono, 23/12/2026): conduz o trabalho no lugar do superpowers e segue sem perguntar; ficaram só as ideias contra excesso.
