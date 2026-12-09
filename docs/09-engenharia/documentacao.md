# Como escrever a documentação

> Objetivo: regras e modelos para todo doc do repositório. · Ler antes de: criar ou mudar um doc. · Fonte de verdade de: forma da documentação.
> Conferido contra o repositório em: 2026-12-09, commit fa12fbb.

## Regras

1. **Um fato, um lugar.** Cada assunto tem um doc dono, listado no [índice](../README.md). Os outros docs apontam para ele, nunca copiam.
2. **Regra no presente.** O doc diz como é hoje. Como chegou aqui vai para `10-decisoes/` ou `historico/`.
3. **Cada pasta responde a uma pergunta.** Produto, planejamento, arquitetura, frontend, backend, integrações, qualidade, operação, engenharia e decisões ficam separados (tabela no [índice](../README.md)).
4. **Cabeçalho padrão** em todo doc (modelo abaixo).
5. **Sem `arquivo:linha`.** Citar arquivo + símbolo: `settlePayment` em `src/payments/mercadopago/settle.ts`. Número de linha envelhece a cada mudança.
6. **Todo caminho citado existe.** Vale para caminhos entre crases e para links.
7. **Todo doc está no índice.**
8. **Pendência tem ID e status**, numa tabela só. Nada de nota solta em parágrafo.
9. **Decisão tem número** no registro de decisões; o texto cita o número.
10. **Fluxo tem diagrama** em Mermaid (texto versionado que o GitHub desenha).
11. **Nada da máquina de alguém.** Caminhos `~/`, sistema operacional, plugins de escopo usuário ficam fora.
12. **Arquivo só com conteúdo real.** Nenhum arquivo vazio "para depois".
13. **Português do Brasil**, frases curtas, listas e tabelas. Nomes de código ficam como estão no código.
14. **Termo da casa** vem do [glossário](../glossario.md); termo novo entra lá no mesmo commit.

O teste `tests/int/docs-index.int.spec.ts` cobra a regra 7 e, nos docs da estrutura nova (`README.md`, `glossario.md` e as pastas `01` a `10`), a regra 5 e parte da 6: caminhos entre crases que começam por `src/`, `tests/`, `scripts/`, `docs/`, `public/` ou `patches/`, e links relativos. Arquivo da raiz (`package.json`, `next.config.ts`…), âncora (`#seção`) e `historico/` ficam para quem revisa.

## Modelos

### Cabeçalho de todo doc

```markdown
# Título

> Objetivo: uma frase. · Ler antes de: tipo de tarefa. · Fonte de verdade de: assunto.
> Conferido contra o código em: AAAA-MM-DD, commit abc1234.
```

O commit é o do código conferido, e precisa estar num ramo publicado: commit só local pode mudar de hash (rebase, troca de autor) e a citação morre.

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

O registro fica em `02-planejamento/pendencias.md`, uma tabela por etapa (a etapa é a seção). `**L**` ao lado do ID = bloqueia o lançamento.

```markdown
| ID | O que falta | Onde | Origem |
| --- | --- | --- | --- |
| P-1701 **L** | O que falta, numa frase | `arquivo` + símbolo | D-0000, revisão ou etapa |
```

Status: sem marca = aberta. Os outros vêm em negrito no começo de "O que falta": `**em parte**` (o que falta), `**feita no código**` (falta conferir fora do código, ex.: a 1ª execução da CI), `**feita**` (com o commit), `**descartada**` (com o motivo). O texto de antes fica depois de "Antes:".

### Etapa

Modelo para quando uma etapa de construção abrir: um arquivo em `02-planejamento/etapas/NN-nome.md` (a pasta nasce com o primeiro). Hoje não há nenhum: a etapa 11 é de antes desta estrutura e o plano dela está no histórico.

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
