# Pronto

> Objetivo: o que precisa passar antes de dizer "pronto", fazer commit, fazer push e fechar uma etapa. · Ler antes de: commit, push ou fechar etapa. · Fonte de verdade de: os 3 níveis de verificação e as revisões.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

São 3 níveis (D-0032). Cada nível inclui o anterior. A bateria completa roda uma vez, antes da `main`, e não a cada lote (D-0073):

- Trabalho feito no PC: antes do push.
- Ramo feito na nuvem: vai ao GitHub antes, com OK do dono, porque só assim chega ao PC; a bateria roda lá antes da `main`.
- Se `git diff --name-only origin/main` só lista `*.md`, `docs/**` ou `.env.example`: não precisa dela; basta a "CI completa" verde. Comentário em código conta como código. A dispensa é só da bateria: as [revisões](#revisões) continuam, na nuvem ou no PC.

Fora esse último caso, a CI não troca a bateria do PC, soma: todo push num ramo `claude/**` e na `main` roda no GitHub o mesmo do `check:full`, e a `main` só aceita um commit com o check "CI completa" verde (P-2001; o que entra nesse check: [testes](testes.md#ci); o caminho até a `main`: [git](../09-engenharia/git.md)).

## Os níveis

| Nível | Quando | O que roda | Onde |
| --- | --- | --- | --- |
| 1. Mudança | Depois de cada mudança (skill `/verificar`, `pnpm check --agora`) | Só o que ainda não tem commit: ESLint e Prettier nos arquivos mudados. Mudou TypeScript, `tsconfig.json` ou `package.json`: `pnpm exec tsc --noEmit`. Mudou cor (`tokens.css` ou `scripts/contrast/`): `pnpm contrast`. Sempre: `tests/int/docs-index.int.spec.ts`, `tests/int/docs-registros.int.spec.ts` e `tests/int/claude-files.int.spec.ts`. Mudou código: `knip` e os testes de `test:int` ligados ao que mudou (`vitest --changed`, que segue imports: os guardas que leem arquivo, de cor, escala, links, segredo e log, não são chamados; no nível 2, rodar à mão os que a regra da pasta lista em `.claude/rules/`; o `test:int` inteiro roda no nível 3 e na CI, P-2058). Mais o teste do arquivo mudado, pelo nome | Nuvem e PC |
| 2. Commit | Antes de cada commit (`pnpm check`) | O mesmo do nível 1, sobre tudo que o ramo mudou desde o ponto de partida, mais o que não tem commit. Mudou tela: o e2e daquela tela, pelo nome (ex.: `pnpm test:e2e tests/e2e/cart.e2e.spec.ts`). Pagamento ou segurança: as revisões abaixo | Completo no PC. Fora dele, o `pnpm check` pula o que precisa dos arquivos de ambiente e avisa (abaixo) |
| 3. `main` | Uma vez, antes do push (PC) ou antes da `main` (ramo da nuvem), com a dispensa acima (skill `/pronto`, `pnpm check:full`) | Tudo, do mais barato ao mais caro, parando na 1ª falha: lint, tsc, knip, format, contraste → `test:int` → `test:net` → `test:e2e` → `test:sandbox` → `test:perf` (que já faz o build de produção). Depois: as revisões e os screenshots | Só no PC do dono (precisa do banco de teste, das chaves de teste e da internet) |

O build com o ambiente real (`pnpm build`) roda antes do deploy, não no "Pronto": o do `test:perf` usa o ambiente de teste e chaves de mentira.

### Como o `pnpm check` escolhe

O plano é `planCheck` em `scripts/check/plan.ts`; quem roda é `scripts/check/run.ts`, parando na 1ª falha.

- Ponto de partida do ramo, nesta ordem: a variável `CHECK_BASE`; o `git config branch.<ramo>.base`; o `origin/main` (o certo para ramo novo, que parte da `main`). Com `--agora`, o `HEAD`.
- Conta como código (`CODE` em `scripts/check/plan.ts`): `src/`, `tests/`, `scripts/`, os `.ts`, `.mts`, `.mjs` e `.js` da raiz e o `package.json`. Mudança só em `patches/`, `knip.json`, `pnpm-lock.yaml` ou `.github/` não chama `knip` nem teste de código: mudou `patches/`, rodar `tests/int/plugin-refresh-cart.int.spec.tsx` à mão (P-2438).
- Arquivo apagado não passa por ESLint nem Prettier, mas conta para os outros passos (quem o usava precisa conferir).
- Os testes dos docs rodam em toda mudança: doc cita caminho do código, e código cita pendência e decisão.
- Sem o arquivo de ambiente local ou sem o de teste: pula `knip` e os testes ligados ao ramo. Sem o de teste: pula também os testes dos docs. O `pnpm check` só confere se os arquivos existem; nunca lê o conteúdo.
- Na nuvem não há arquivo de ambiente: o `pnpm check` roda ESLint e Prettier nos mudados, e `tsc` e contraste quando a mudança os pede; pula o resto e avisa. Como rodar `test:int` e `knip` lá: [desenvolvimento local](../08-operacao/desenvolvimento-local.md).

## Regras de todo nível

1. Teste antes do código. Todo teste novo é provado quebrando o código de propósito, e a quebra é desfeita.
2. Teste instável reprova.
3. Falhou um teste: roda só ele até passar; no fim, o nível inteiro de novo.
4. Nada de `tsc`, lint ou `knip` durante um e2e: a carga deixa testes instáveis.
5. e2e e `test:sandbox`: portas 3000 e 3999 livres; `test:perf`: a 3000 (`ss -ltnp`). Servidor que você subiu: parar pelo PID. O `pnpm dev` do dono: só com o OK dele.

## Revisões

| Caso | Revisão | Quando |
| --- | --- | --- |
| Toda mudança | Revisor independente (agente `revisor`, sem o contexto da sessão), só no que mudou e no que isso afeta | Nível 3; dispensado o nível 3, antes da `main` |
| Dinheiro ou segurança (pagamento, rota pública, acesso, segredo) | 2 revisores: o `revisor` e o especialista do risco (agente `pr-review-toolkit:silent-failure-hunter` em pagamento, só no PC: [como chamar, e o que fazer na nuvem](../09-engenharia/claude-code.md#os-4-do-plugin-pr-review-toolkit); `security-reviewer` em rota pública, acesso ou segredo; os dois, se a mudança for dos dois tipos); `/code-review` e `/security-review` | Antes de cada commit |
| Pagamento | Também `/mp-review`, onde o plugin do Mercado Pago estiver instalado | Antes de cada commit |
| Fim do ramo | Revisão final do ramo inteiro, com o modelo Fable: o agente `revisor`, com o modelo passado na chamada (vence o do arquivo) | Antes da `main` |

Achado de segurança, ou que muda dinheiro ou texto para a cliente, vai ao dono antes de corrigir. Os outros Critical e Important são corrigidos na hora; os Minor entram no lote do fim da etapa, triado e corrigido antes da `main`.

### Correção grande (método do dono, 17/12/2026)

Para não cair em ciclos de achar, corrigir e testar de novo:

1. Uma auditoria só, completa, só leitura: revisores por área em paralelo e a documentação oficial; cada achado conferido no código, com prova.
2. Uma lista única ao dono, que a aprova uma vez.
3. Tudo corrigido junto, cada item com um teste que falha antes.
4. Um `/pronto` no PC e uma revisão final; o achado da revisão final também é corrigido antes da `main`. Conserto depois do `/pronto` pede outro `/pronto`: ele vale para o commit que vai à `main`.

Nada do checkout e do pagamento fica para depois do lançamento. Exceção: os riscos aceitos pelo dono (D-0076, D-0082 e D-0088). Os riscos dessas 3 decisões estão em [riscos aceitos](../02-planejamento/pendencias.md#riscos-aceitos); os dois de lá sem decisão registrada esperam a confirmação dele (P-2443). Todo plano ou entrega que vai ao dono passa antes por um revisor independente.

## Fecha uma etapa

1. Nível 3 verde.
2. Telas tocadas: axe sem violações, toque ≥ 44 px, sem rolagem lateral em 320 px; screenshots em 1440 e 320 px.
3. Texto para o cliente segue o [frontend](../04-frontend/texto.md); nada inventado (avaliações, números, escassez).
4. Dependência nova: com o OK do dono e registrada nas [dependências](../09-engenharia/dependencias.md).
5. Docs batem com o código: [roadmap](../02-planejamento/roadmap.md), [stack](../09-engenharia/stack.md), [frontend](../04-frontend/README.md) e o doc do que mudou.
6. Pendências da etapa: um revisor procura cada `P-` dela no repositório inteiro (`git grep`, nos docs, no código e nos testes) e confere que nada ainda a trata como aberta.
7. Foco na 1ª venda: se o trabalho cresceu além do pedido, parar e avisar o dono.
8. Os agents e as skills do fim da etapa, e a ordem deles: `AGENTS.md`, passo 6 e "Fim da etapa".
