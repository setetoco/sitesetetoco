---
name: agent-eval
description: Usar quando for preciso saber, com medida, se um agent do Claude Code acha defeitos de verdade, antes de adotar, trocar ou tirar um agent da loja. Não usar para abrir um agent numa tarefa, para revisar código nem para medir uma skill.
---

# O agent acha mesmo o defeito?

Também dá para chamar com `/agent-eval <agent>`. São três passos: **ajustar**, **provar** e **decidir**. A prova usa defeitos que a loja já teve e já corrigiu, então a resposta certa é conhecida.

**Gasta muito uso.** Dizer antes quantas rodadas serão e esperar o OK do dono. Começar sempre pelo teste pequeno.

Serve para agents. Para medir uma skill, a ferramenta é a `anthropic-skills:skill-creator`.

## 1. Ajustar

Ler o arquivo do agent inteiro e acertar antes de gastar rodada:

- [ ] `model: opus`. Nunca Sonnet nem Haiku.
- [ ] Só as ferramentas de que precisa. Quem revisa **não edita**.
- [ ] Os comandos são os da loja (`pnpm …`), sem baixar programa na hora.
- [ ] Aponta para o `CLAUDE.md` e para o documento do assunto, em vez de repetir regra.
- [ ] A resposta tem forma fixa: o resultado, os achados (Critical, Important, Minor, com arquivo e cenário) e **o que não conseguiu conferir**.
- [ ] Diz quando parar: a mesma coisa falhou duas vezes, para e conta. `maxTurns` definido.
- [ ] Detalhe longo vem de uma skill, pelo campo `skills:`. Skill com `disable-model-invocation` não pode ir por ali.
- [ ] Não repete outro agent, nem o `revisor`.

Mudar arquivo em `.claude/agents/` pede OK. Agent ainda não adotado fica fora do repositório durante a prova. O já instalado é provado na cópia. Os dois entram só naquela rodada, pela opção `--agents` do `claude`.

## 2. Provar

### Escolher os casos

De 3 a 5 casos de trabalho nosso, com pelo menos **um trecho limpo**, sem defeito, para contar alarme falso. Prontos:

| Caso   | O conserto | O código com o defeito | O defeito a achar                                                                       | Para qual agent                                   |
| ------ | ---------- | ---------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------- |
| P-1730 | `3f265dda` | `8ecc67bd`             | Linha só com a variação, sem produto, pula a conferência de venda (`guardCartStock.ts`) | Os que revisam código ou segurança, e o `revisor` |
| P-1730 | `3f265dda` | `8ecc67bd`             | Nenhum teste cobre preço não publicado (`cart-subtotal.int.spec.ts`)                    | `pr-review-toolkit:pr-test-analyzer`              |
| P-1730 | `3f265dda` | `8ecc67bd`             | Comentário que promete uma recusa que não acontece (`cartSubtotal.ts`)                  | `pr-review-toolkit:comment-analyzer`              |
| P-1217 | `68291a50` | `a9423d7d`             | A fila cancela um Pix que a cliente voltou a ver                                        | Caso difícil: vários arquivos e corrida           |

Cada agent só responde pelo assunto dele. Escrever **antes de rodar**: o que conta como "achou" (o arquivo e o motivo certo, e não só a área) e o que decide se o agent fica.

### Montar cada caso, sem entregar a resposta

O histórico do git e os documentos contam o defeito. Por isso o agent trabalha numa **cópia sem histórico**, no scratchpad:

```bash
CASO="<pasta do scratchpad>/caso-1"
mkdir -p "$CASO/loja"
git archive 8ecc67bd src tests | tar -x -C "$CASO/loja"
```

Depois, escrever em `$CASO/loja/diff.txt` a mudança que ele vai revisar: a que **criou** o defeito (`git log -S '<trecho>'` ajuda a achar) ou o trecho com o defeito, escrito como código novo. Nunca a que o consertou, que é a resposta. Tirar da cópia e do diff todo comentário ou teste que conte o defeito, menos quando o defeito é o próprio comentário.

O pedido é o mesmo em todas as rodadas, e termina assim:

> O diff é o arquivo `diff.txt`, e o código está nesta pasta. Trabalhe só aqui. Não use git nem abra outra pasta.

Abrir o `claude`, com o agent na opção `--agents`, **de dentro de `$CASO/loja`**, nunca da pasta da loja: o agent começa na pasta em que a conversa foi aberta. Rodada em que o agent olhou a pasta da loja, o histórico ou as pendências é **anulada**: conferir na lista do que ele abriu.

### Rodar

- **3 vezes** cada caso, porque a resposta muda de uma vez para outra.
- Dois agents em comparação: mesmo modelo, mesmo esforço, mesmo pedido, mesmos casos.
- Um por vez, e sem dizer a ele que é um teste.
- Quem confere é o critério escrito antes. Dúvida se achou ou não: conta como não achou.

**Teste pequeno, para começar:** o `pr-review-toolkit:pr-test-analyzer`, que é o que a loja usa, contra a versão editada para a loja (guardada no PC do dono, em `~/tmp-ecc/agents/prontos/agents/`), com 1 defeito e 1 trecho limpo, 3 vezes cada. São **12 rodadas**. Só depois dele decidir se vale medir os outros.

## 3. Decidir

| Agent | Achou o defeito | Alarmes falsos | Uso | Tempo |
| ----- | --------------- | -------------- | --- | ----- |
| `<a>` | 3 de 3          | 0              | …   | …     |
| `<b>` | 2 de 3          | 4              | …   | …     |

- **Fica:** acha sempre, ou quase, e com pouco alarme falso.
- **Ajusta:** erra sempre do mesmo jeito. Mudar uma coisa só e repetir **os mesmos** casos.
- **Sai:** não acha, ou acha tanto alarme falso que ninguém vai ler, ou faz o mesmo que outro mais barato.

Três rodadas mostram uma tendência, não uma certeza: dizer isso ao dono. Um agent que acha tudo, mas gasta dez vezes mais, pode não valer.

Resposta: a tabela, a recomendação, quanto gastou e o que ficou sem medir. Apagar as cópias do scratchpad no fim.

**Reconferir a cada uso:** a forma da opção `--agents`, os campos aceitos no arquivo do agent e se os dois casos ainda servem.
