# Como escrever a documentação

> Objetivo: regras e modelos para todo doc do repositório. · Ler antes de: criar ou mudar um doc. · Fonte de verdade de: forma da documentação.
> Conferido contra o repositório em: 2026-12-26, commit cb51da05.

## Regras

1. **Um fato, um lugar.** Cada assunto tem um doc dono, listado no [índice](../README.md). Os outros docs apontam para ele, nunca copiam.
2. **Regra no presente.** O doc diz como é hoje. Como chegou aqui vai para `10-decisoes/` ou `historico/`. O histórico é só leitura: recebe a etapa e a pendência que fecham. Diário de trabalho não entra: fica no git (D-0074).
3. **Cada pasta responde a uma pergunta.** Produto, planejamento, arquitetura, frontend, backend, integrações, qualidade, operação, engenharia e decisões ficam separados (tabela no [índice](../README.md)).
4. **Cabeçalho padrão** em todo doc (modelo abaixo), menos ADR e histórico (só o aviso no topo).
5. **Sem `arquivo:linha`.** Citar arquivo + símbolo: `settlePayment` em `src/payments/mercadopago/settle.ts`. Número de linha envelhece a cada mudança.
6. **Todo caminho citado existe.** Vale para caminhos entre crases e para links.
7. **Todo doc está no índice.**
8. **Pendência tem ID e status**, num registro só, com uma tabela por etapa; os itens de conta e chave do lançamento ficam só em `02-planejamento/lancamento.md`. Nada de nota solta em parágrafo.
9. **Decisão tem número** no registro de decisões; o texto cita o número.
10. **Fluxo tem diagrama** em Mermaid (texto versionado que o GitHub desenha).
11. **Nada da máquina de alguém.** Caminhos `~/`, sistema operacional, plugins de escopo usuário ficam fora.
12. **Arquivo só com conteúdo real.** Nenhum arquivo vazio "para depois".
13. **Português do Brasil**, frases curtas, listas e tabelas; nenhuma linha, nem a de uma tabela, passa de 1.500 caracteres. Nomes de código ficam como estão no código.
14. **Termo da casa** vem do [glossário](../glossario.md); termo novo entra lá no mesmo commit.

Dois testes cobram as regras 4 a 9 e o tamanho de linha da 13 (as outras ficam para quem revisa), e a lista de arquivos deles vem do git. O `pnpm check` os roda em toda mudança, se o arquivo de ambiente de teste existe. O que eles deixam passar: doc dentro de pasta que o índice liga inteira (`historico/`, `prototypes/`, `10-decisoes/adr/`) não precisa de linha própria; caminho com `*`, `<>`, `{}` ou `NN` não é conferido (P-2438); e `arquivo:linha` só é visto entre crases. O dos registros reprova também número pulado ou linha sem as 5 colunas no registro de decisões, faixa de IDs ao contrário e variável repetida no `.env.example`.

| Teste | Reprova |
| --- | --- |
| `tests/int/docs-index.int.spec.ts` (a forma) | Doc fora do índice; doc sem o cabeçalho do modelo (do histórico, só o aviso no topo); link de qualquer `.md` nosso, também do histórico, com arquivo ou âncora que não existe; seção citada que o doc não tem (o título entre aspas, ou depois da palavra "seção", logo após o link; no código, logo após o caminho do doc). Nos docs que valem hoje, no `README.md` da raiz e em `src/fonts/FONTES.md`: `arquivo:linha`, linha com mais de 1.500 caracteres, e caminho entre crases que não existe (os que começam por `src/`, `tests/`, `scripts/`, `docs/`, `public/`, `patches/`, `.github/` ou `.claude/`, menos `.claude/worktrees/`, que é da máquina de cada um). |
| `tests/int/docs-registros.int.spec.ts` (os registros) | `P-` ou `D-` que não existe, citado em doc, código ou `.claude/`, também no meio de uma faixa ("D-0036 a D-0048"); ID repetido, ou em aberto e fechado; resumo das pendências ou total das fechadas com conta errada; bloqueio que não é o mesmo nas [pendências](../02-planejamento/pendencias.md) e no [lançamento](../02-planejamento/lancamento.md); bloqueio sem etapa a fazer, ou etapa futura do roadmap sem nenhum item; pendência com `**Prazo:**` ou `**Começa já**` que não está no roadmap, ou o contrário; decisão fora de ordem ou trocada sem a marca de qual a trocou, ou cujo "Vale em" não leva a nada que valha hoje (doc vivo, arquivo, pendência aberta ou outra decisão), menos a que diz "Cumprida em DD/MM/AAAA"; variável que está só no `.env.example` ou só na tabela "Da loja" de [ambiente](../08-operacao/ambiente.md) |

Fica para quem revisa: se o texto é verdade, se o commit do cabeçalho está na `main` (o teste só vê o formato: a CI não tem o histórico) e caminho de arquivo da raiz (`package.json`, `next.config.ts`…).

## Modelos

### Cabeçalho de todo doc

```markdown
# Título

> Objetivo: uma frase. · Ler antes de: tipo de tarefa. · Fonte de verdade de: assunto.
> Conferido contra o código em: AAAA-MM-DD, commit abc1234.
```

O commit é o do código conferido, e precisa estar publicado e a caminho da `main` (o melhor é o topo dela): commit só local pode mudar de hash (rebase, troca de autor), ramo apagado some, e a citação morre.

### Decisão (linha do registro)

O registro fica em `10-decisoes/README.md`, uma linha por decisão, a mais nova em cima.

```markdown
| ID | Data | Decisão | Motivo | Vale em |
| --- | --- | --- | --- | --- |
| D-0001 | AAAA-MM-DD | O que foi decidido, numa frase; se troca outra, termina com "Substitui D-0000" | Por quê, numa frase | doc ou pasta onde a regra mora |
```

### ADR (só decisão grande de arquitetura)

Um arquivo por decisão em `10-decisoes/adr/NNNN-titulo.md`.

```markdown
# NNNN — Título

> Status: proposta | aceita | substituída por NNNN. · Data: AAAA-MM-DD. · Decisão no registro: D-0000.

## Contexto
O problema e as restrições.

## Opções consideradas
1. Opção — prós, contras.

## Decisão
O que foi escolhido.

## Consequências
O que fica mais fácil, o que fica mais difícil, o que precisa ser vigiado.
```

### Pendência (linha do registro)

O registro fica em `02-planejamento/pendencias.md`, uma tabela por etapa (a seção é a etapa que resolve). `**L**` ao lado do ID = bloqueia o lançamento.

```markdown
| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-2306 **L** | O que falta, numa frase | `arquivo` + símbolo | D-0000, revisão ou etapa |
```

O registro só tem o que falta. Sem marca = aberta; `**em parte**` = o texto diz o que falta; `**feita no código**` = falta conferir fora do código; `**Começa já**` e `**Prazo: data**` = aparecem também no roadmap (as outras marcas estão no cabeçalho do registro). Ao fechar, a linha sai do registro e entra em `historico/pendencias-fechadas.md`, com `**feita**` (e o commit), `**descartada**` (e o motivo) ou `**juntada à P-NNNN**`, no mesmo commit do trabalho; a contagem do resumo muda junto.

### Etapa

Modelo para quando uma etapa de construção abrir: um arquivo em `02-planejamento/etapas/NN-nome.md` (a pasta nasce com o primeiro). Hoje não há nenhum: as etapas 1 a 11 são de antes deste modelo, e os planos das etapas 4 a 11.1 estão no histórico; a 11.2, só de acertos, começou sem ele, e o que falta dela é a seção das pendências.

```markdown
# Etapa NN — Nome

> Status: futura | atual | fechada em AAAA-MM-DD. · Escopo: itens N, M.

## Objetivo
Uma frase: o que a loja ganha.

## Entregas
- O que existe ao fim.

## Critério de aceite
- Verificável por teste ou comando.

## Depende de
- Etapas ou pendências.

## Pendências
- P-0000, P-0000.

## Fora desta etapa
- O que parece daqui, mas não é.
```
