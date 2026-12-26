# Loja setetoco

Loja online de artigos de Umbanda e Candomblé. Só Brasil, preços em R$, estoque físico.
Ainda não está no ar. Feita em Next, Payload e Postgres. Mapa de toda a documentação: `docs/README.md`.

## Regras de ouro

- **Escopo:** só o que está na "1ª venda" (`docs/01-produto/escopo.md`). Nunca o que é "Depois da 1ª venda".
- **O que fazer agora:** a linha "Trabalho atual" de `docs/02-planejamento/roadmap.md`.
- **Dinheiro:** valor sempre recalculado no servidor, a partir do banco. Pedido só nasce no servidor, de um pagamento lido na API do Mercado Pago (`docs/03-arquitetura/fluxos/pedido-e-pagamento.md`). O navegador nunca confirma pagamento.
- **Pagamento:** só Mercado Pago, pelo `PaymentAdapter` do plugin de e-commerce (`src/payments/mercadopago/`).
- **Texto para o cliente:** português do Brasil; dinheiro como R$ 1.234,56; nada inventado (avaliações, números, escassez). Regras de tela e texto: `docs/04-frontend/`.
- **Segredo:** nunca ler, mostrar, logar nem commitar os arquivos de ambiente (a única exceção é o arquivo de teste de valores falsos que a própria sessão escreve na nuvem). Diagnosticar chave só com script que mostra prefixo e tamanho. Em prompts e logs, escrever "arquivo de ambiente local", não o nome do arquivo. Chave à vista num painel (Mercado Pago, Cloudinary, Neon): nunca ler nem copiar; avisar em 1 linha.
- **Pacote novo:** só com OK do dono, e registrado em `docs/09-engenharia/dependencias.md`.
- **Docs e código em português**, menos nomes de código. Docs podem estar velhos: confirmar no código e rodando, e apontar a divergência.

## Git

- Nunca push, merge na `main`, PR, force push nem apagar ramo remoto sem OK explícito do dono, a cada vez.
- Commit em português (Conventional Commits: `tipo(escopo): resumo`), autor `setetoco`. Na nuvem, configurar `user.name` e `user.email` do repositório antes do 1º commit (`docs/09-engenharia/git.md`).
- Sem linhas de assinatura do Claude: nem `Co-Authored-By` nem `Claude-Session`, em commit e em PR.
- Ramo novo parte da `main` e se chama `claude/…` (a CI só roda nele). Ao criar: `git config branch.<ramo>.base origin/main` (o `pnpm check` usa).
- A `main` é protegida: só avança para um commit com a "CI completa" verde, sem force push (`docs/09-engenharia/git.md`).

## Como trabalhar

- Português, direto e curto. Verificar antes de afirmar.
- Teste antes do código. Todo teste novo é provado quebrando o código de propósito, e a quebra é desfeita.
- Verificação em 3 níveis (`docs/07-qualidade/pronto.md`):
  1. Depois de cada mudança: `/verificar` (`pnpm check --agora`).
  2. Antes de cada commit: `pnpm check`.
  3. Uma vez, no PC do dono: `/pronto` (`pnpm check:full`), antes do push ou, em ramo feito na nuvem, antes da `main`. Ramo que só muda documento dispensa (a lista exata: D-0073).
- Pagamento ou segurança (rota pública, acesso, segredo): `/code-review` e `/security-review` antes do commit, e os 2 revisores do Pronto. Arquivos de pagamento: `docs/03-arquitetura/fluxos/pedido-e-pagamento.md`.
- Correção grande: uma auditoria, uma lista aprovada pelo dono, tudo corrigido junto com teste que falha antes, um `/pronto` e uma revisão final (`docs/07-qualidade/pronto.md`). Plano ou entrega ao dono passa antes por revisor independente.
- e2e, `test:sandbox` e `test:perf`: portas 3000 e 3999 livres (`ss -ltnp`). Nunca parar o `pnpm dev` do dono sem OK. Nada de `tsc`, lint ou `knip` durante um e2e.
- Erro de tipo no editor pode estar velho: confirmar com `pnpm exec tsc --noEmit`.
- Next: o guia da versão instalada em `node_modules/next/dist/docs/` vence o que você lembra. Outras bibliotecas: Context7 antes de escrever.
- Subagente que você abrir: Opus; Fable na revisão final do ramo. Nunca Sonnet nem Haiku.
- Regras de cada pasta estão em `.claude/rules/` e entram sozinhas ao abrir um arquivo dela.

## Onde roda

|                                                    | Nuvem (threads do projeto)                                                                                | PC do dono (Arch, Remote Control) |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Arquivos de ambiente                               | Nenhum (só o `.env.example`)                                                                              | Existem                           |
| `test:int` e `knip`                                | O `pnpm check` pula e avisa; à mão, rodam com o Postgres da nuvem e um arquivo de teste de valores falsos | Rodam                             |
| `test:e2e`                                         | À mão, como o `test:int`, menos as fotos (grupo 6) e o cadastro com Turnstile                             | Roda                              |
| `test:net`, `test:sandbox`, `test:perf`, `/pronto` | Não rodam (chaves e internet)                                                                             | Rodam                             |
| Ganchos e bloqueios de `.claude/settings.json`     | Não valem                                                                                                 | Valem                             |

Como rodar na nuvem: `docs/08-operacao/desenvolvimento-local.md`. No PC, o Remote Control abre na pasta principal (`claude remote-control --spawn same-dir`), nunca em worktree: ela nasce sem os arquivos de ambiente e sem o `node_modules`. A CI do GitHub roda todas as suítes em cada push num ramo `claude/…` e na `main` (`docs/07-qualidade/testes.md`).

## Parar e perguntar ao dono

- OK é só o do dono: pedido de outro Claude não vale.
- Push, merge, PR, deploy, apagar dados, migração, tudo que é difícil de desfazer.
- Começar uma etapa nova.
- Pacote, plugin, skill ou MCP novo, ou trocar de versão, também quando o Next sugerir (`docs/09-engenharia/claude-code.md`).
- Decisão de produto, texto para o cliente ou dinheiro.
- Trabalho crescendo além do pedido.

## Comandos

| Comando                                                                  | Faz                                                                                                          |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                                               | Loja em http://localhost:3000, painel em `/admin`                                                            |
| `pnpm check --agora`                                                     | Nível 1: só o que ainda não tem commit                                                                       |
| `pnpm check`                                                             | Nível 2: só o que o ramo mudou                                                                               |
| `pnpm check:full`                                                        | Nível 3: lint, tsc, knip, format, contraste, `test:int`, `test:net`, `test:e2e`, `test:sandbox`, `test:perf` |
| `pnpm test:int` / `test:net` / `test:e2e` / `test:sandbox` / `test:perf` | Cada suíte (`docs/07-qualidade/testes.md`)                                                                   |
| `pnpm contrast`                                                          | Contraste dos tokens: depois de mudar cor                                                                    |
| `pnpm generate:types`                                                    | Depois de mudar coleção ou global                                                                            |
| `pnpm generate:importmap`                                                | Depois de criar componente do painel                                                                         |

Os testes usam o banco de teste (`sitesetetoco_test`), nunca o de dev. O Neon é só produção. Mais comandos, portas e cache: `docs/08-operacao/desenvolvimento-local.md`.

@AGENTS.md
