---
name: config-gc
description: Usar quando o dono pedir faxina, limpeza ou revisão da memória, das skills, dos agents, das regras, dos ganchos, dos plugins ou dos conectores do Claude Code, logo depois de instalar várias dessas peças, ou logo depois que uma etapa fechada entrar na main. Não usar para instalar ou mudar uma peça só, nem para limpar código da loja.
---

# Faxina do Claude Code

Também dá para chamar com `/config-gc`, ou `/config-gc memória` para olhar só uma parte. Se o dono não pediu a faxina, propor em uma linha e esperar.

Memória, skills e regras só crescem, e as velhas passam a mandar errado. Esta skill acha o que está velho, repetido ou quebrado e propõe o conserto. **Quem decide cada item é o dono. Nada é apagado de vez.**

## O que nunca abrir nem mostrar

Estes arquivos podem guardar chaves ou conversas inteiras:

- arquivos de ambiente;
- `~/.claude.json` e `~/.claude/.credentials.json`;
- as conversas gravadas (`*.jsonl`), `file-history/`, `shell-snapshots/` e `security/`, dentro de `~/.claude/`.

Dos `settings.json`, nunca mostrar o bloco `env` nem a lista de permissões inteira. Citar só o item em questão.

Para ver os conectores, `claude mcp list` puro e `claude mcp get` **mostram chaves**. Usar só esta forma, que mostra apenas os nomes, ou pedir ao dono que olhe o `/mcp`:

```bash
claude mcp list 2>/dev/null | awk -F": " 'NF>1{print $1}'
```

Achou uma chave à vista em qualquer lugar: não copiar, e avisar em uma linha onde está.

## Os 5 passos

1. **Pedir ao dono, se ele estiver no terminal do PC,** o resultado de `/doctor prompt-audit`, `/skill-doctor` e `/insights`. Eles não abrem pelo Remote Control. Se o `/doctor` oferecer liberar comandos sem pergunta, recusar. Sem eles, seguir assim mesmo e dizer que faltaram.
2. **Olhar nesta ordem:** memória; skills e agents; regras (`CLAUDE.md` e `.claude/rules/`); ganchos; plugins e conectores.
3. **Quatro perguntas para cada item,** com prova:
   - Está certo? O que ele afirma ainda é verdade no código e nos docs?
   - Repete outro?
   - Funciona? Com que prova?
   - Contraria uma regra da loja?
4. **Mostrar uma lista numerada, com até 7 itens,** os mais graves primeiro. Cada um com a prova, a recomendação e como desfazer. O dono responde todos de uma vez ("1 sim, 2 não…"). O que passar de 7 fica para a próxima faxina.
5. **Fazer só o que ele aprovou,** conferir e contar o que mudou.

Velho não é morto: uma skill da etapa 23 pode passar meses parada. Idade é pista, não motivo.

## O que procurar em cada parte

A lista completa, com os comandos, está em [references/o-que-procurar.md](references/o-que-procurar.md). Ler antes do passo 2.

## Como tirar sem perder

| O quê                                        | Como                                                                                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquivo do repositório (skill, regra, agent) | Commit próprio, que dá para desfazer. Plugin, skill ou conector só sai com OK, e o `docs/09-engenharia/claude-code.md` muda no mesmo commit                             |
| Memória do PC                                | `command mv` para uma pasta de lixeira **fora** de `memory/`, e tirar a linha do índice. Duas notas que se contradizem: ler as duas e ficar com a que o código confirma |
| Skill que só não deve abrir agora            | Desligar em `skillOverrides` ou no `/plugin`. Não renomear a pasta                                                                                                      |
| Regra nova que nasceu da faxina              | O teste "vale virar regra?" da lista. Mudar o `CLAUDE.md` pede OK                                                                                                       |

Fora da pasta do projeto, a escrita só chega ao disco com o sandbox desligado nesse passo. Conferir com `ls`, também sem sandbox.

## Resposta

```
FAXINA de AAAA-MM-DD: <partes olhadas>
SAIU OU MUDOU: 1. <item>: <o quê>. Desfazer: <como>
FICOU PARA A PRÓXIMA: …
NÃO CONFERI: …
```

O registro é esta resposta e o commit. Não criar um diário da faxina.
