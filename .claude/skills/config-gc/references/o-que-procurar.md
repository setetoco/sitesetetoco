# O que procurar em cada parte

## 1. Memória do PC

A pasta é `~/.claude/projects/<projeto>/memory/`, com o índice em `MEMORY.md`.

| Sinal                                                          | O que fazer                                 |
| -------------------------------------------------------------- | ------------------------------------------- |
| Cita um caminho que não existe mais                            | Conferir no repositório e corrigir ou tirar |
| O "estado atual" é mais velho que a `main`                     | Reescrever com o estado de hoje             |
| Afirma uma decisão que o `docs/10-decisoes/README.md` desmente | Vale o registro                             |
| Arquivo sem linha no índice, ou linha sem arquivo              | Acertar o índice                            |
| Assunto de etapa fechada                                       | Tirar, se o repositório já conta a história |
| Regra que vale também na nuvem                                 | O lugar é o repositório, com OK do dono     |
| Duas notas do mesmo assunto                                    | Juntar numa só                              |

O índice é cortado na leitura depois de 200 linhas ou 25 KB. Índice e arquivos que não batem (sem diferença, não mostra nada):

```bash
M=~/.claude/projects/<projeto>/memory
diff <(grep -oE '\]\([^)]+\.md\)' "$M/MEMORY.md" | tr -d '()]' | sort -u) \
     <(find "$M" -maxdepth 1 -name '*.md' ! -name MEMORY.md -printf '%f\n' | sort)
```

**Um lugar por informação:** antes de gravar uma nota, procurar se ela já existe. Código e regra ficam no repositório; na memória, só o que é do PC ou do jeito de trabalhar.

## 2. Skills e agents

Ler cada uma inteira. O veredito leva o motivo por extenso; "sem mudança" não basta.

| Veredito        | Quando                                                           |
| --------------- | ---------------------------------------------------------------- |
| Manter          | Útil, certa e sem repetição                                      |
| Melhorar        | Vale, mas está longa, vaga ou com gatilho ruim                   |
| Atualizar       | Cita comando, caminho ou versão que mudou                        |
| Juntar em outra | Quase tudo já está numa segunda. Dizer qual e o que levar        |
| Aposentar       | Errada, sem uso possível ou coberta por outra. Dizer o que cobre |

Conferir em cada uma:

- contraria o `CLAUDE.md` ou um documento da loja;
- cita Sonnet ou Haiku, ou abre agente sem `model: opus`;
- cita comando ou caminho que não existe;
- tem o nome igual ao de uma embutida, ou o mesmo gatilho de outra;
- skill de terceiro sem `LEIA.md` com a origem e a licença, ou agent de terceiro sem esse registro em `docs/09-engenharia/claude-code.md`.

São muitas? Um agente avaliador, `model: opus`, só leitura, com até 20 por vez.

**Falta uma skill?** Antes de criar, procurar pronta: `.claude/skills/`, depois a pasta de reserva do dono, depois fora. De fora, conferir a licença, um commit fixo, o modelo que ela pede, ganchos, acesso a segredo e se obedece às regras da loja. Criar ou instalar só com OK.

## 3. Regras

- Regra que um teste, o lint ou uma trava já garante.
- Regra repetida no `CLAUDE.md`, em `.claude/rules/` e num doc: fica no doc dono, e os outros apontam.
- Regra que ninguém consegue seguir, porque o comando mudou.

**Vale virar regra?** Só com as quatro: apareceu em dois lugares, ou causou um erro real nosso; diz "faça" ou "não faça"; o risco de não seguir é claro; ainda não está escrita. O destino, nesta ordem: teste ou trava, documento dono, regra da pasta, pendência.

## 4. Ganchos, plugins e conectores

Configurado não é funcionando. Dizer em qual estado cada um está: **conferido há pouco**, **com login, sem prova**, **só configurado**, **velho ou quebrado**, **faltando**.

| O quê              | Como provar                                                                     |
| ------------------ | ------------------------------------------------------------------------------- |
| Gancho             | O efeito no arquivo: salvar um arquivo fora do formato e ver o Prettier arrumar |
| Plugin             | A linha que ele deixa no próprio registro                                       |
| Conector           | Uma leitura simples, sem dado privado                                           |
| Trava de permissão | O pedido de confirmação aparece num `git push --dry-run`                        |
| CI                 | A última rodada verde: `gh run list --branch main --limit 3`                    |

Também: dois plugins que fazem o mesmo, conector que nenhuma etapa usa, e permissão ampla demais no `settings` (citar só o item).
