---
name: architecture-decision-records
description: Usar logo depois que o dono escolher entre opções ou disser "vamos com", "não quero", "fica para depois" ou "registra isso", quando ele perguntar "por que é assim?", e depois de corrigir um erro que ensinou algo que vai se repetir. Não usar para escolha pequena que só vale na tarefa de agora.
---

# Registrar decisão e lição

**Em teste.** Vale por 2 conversas. Se não abrir sozinha na hora certa, sai, e uma linha no `CLAUDE.md` faz o trabalho dela.

As regras estão em `docs/10-decisoes/README.md` e em `docs/09-engenharia/documentacao.md`, e elas vencem. Esta skill só garante que a decisão não fique perdida na conversa. Ela age **depois** da escolha: comparar opções é da `brainstorming`, ou do dono com o `/council`.

## O dono decidiu

1. **Vale registrar?** Vale o que alguém poderia desfazer sem saber: produto, dinheiro, texto, arquitetura, serviço, processo e o que ficou de fora. Não vale nome de variável, cor de rascunho ou o que o código já deixa claro.
2. **Já existe?** Procurar o assunto no registro. Mudou uma decisão antiga: linha nova que termina com "Substitui D-NNNN", e a antiga passa a citar a nova. O número nunca muda nem é reaproveitado.
3. **Escrever a linha,** com o próximo número livre, no topo da tabela "Registro":

   ```
   | D-NNNN | AAAA-MM-DD | <o que foi decidido, no presente> | <por quê, com a opção recusada e o motivo dela> | <doc ou código onde vale> |
   ```

   - Motivo é o do dono, de preferência nas palavras dele. Ele não disse: escrever "não registrado", sem inventar.
   - "Vale em" aponta para algo que existe hoje.
   - Até 1.500 caracteres. Os detalhes moram no documento citado.
   - Nada de dado pessoal, chave ou o passo a passo de uma falha: o repositório é público.

4. **Mostrar a linha e esperar o OK.** Só então gravar, junto com os documentos que a decisão muda.
5. Conferir com `pnpm check --agora`, que roda os testes do registro.

**Proposta não é decisão.** Recomendação minha, resultado de conselho ou "acho que sim" não viram linha. Decisão antiga anotada agora leva a data em que foi tomada.

**Mudança grande de arquitetura ou de ferramenta** começa por um arquivo em `docs/10-decisoes/adr/`, com o modelo do `documentacao.md`: contexto, opções, decisão proposta e consequências, em leitura de 2 minutos. Vira linha D- só quando o dono aprova. Nunca criar outra pasta de decisões.

## "Por que é assim?"

Procurar o assunto em `docs/10-decisoes/README.md` e, se não estiver, em `docs/historico/`. Responder com o número, a data e o motivo. Não achou: dizer que não há registro e oferecer anotar. Nunca adivinhar o motivo.

## O erro ensinou algo

Serve para a causa que pode voltar em outro lugar. Conserto comum não vira lição.

1. Escrever em 2 a 4 linhas: **"Quando eu vir <sinal>, faço <ação>, porque <o que aconteceu>."**
2. Já existe uma com a mesma causa? Completar aquela, em vez de criar outra.
3. Guardar no primeiro lugar desta lista que servir:

   | Ordem | Lugar                                                                                 | Quando                              |
   | ----- | ------------------------------------------------------------------------------------- | ----------------------------------- |
   | 1     | Um teste                                                                              | Dá para um teste pegar sozinho      |
   | 2     | A regra da pasta, em `.claude/rules/`                                                 | Vale para todo arquivo dali         |
   | 3     | A parte de cuidados do documento do assunto, como a do `docs/03-arquitetura/cache.md` | É preciso entender para não repetir |
   | 4     | A memória do PC                                                                       | Só vale naquela máquina             |

4. Regra ou documento: mostrar o texto e esperar o OK. Não criar um diário de lições.
