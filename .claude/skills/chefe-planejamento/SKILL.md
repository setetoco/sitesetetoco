---
name: chefe-planejamento
description: Usar quando o pedido for de planejar, antes de qualquer código. Vale para ideia, etapa, tela, rota, coleção ou situação nova, e também quando falta um fato de fora, de uma biblioteca ou do código para decidir, ou quando falta o desenho técnico ou o plano. Não usar em pergunta rápida nem em conserto pequeno e claro.
---

# Chefe de planejamento

Quem executa é a conversa principal: o chefe e os 4 cargos são papéis dela, não agents. Cada cargo é uma combinação de skills e subagents que já existem; nada novo se cria aqui. Onde uma skill do superpowers mandar outra coisa, vale o que está aqui e no `CLAUDE.md`.

## 1. O chefe: classificar e escalar

Logo depois de abrir este manual, e antes de qualquer outra ferramenta, escrever ao dono esta linha:

> **Cargo:** qual entra e por quê. **Usa:** as skills e os subagents dele neste pedido. **Fora:** quem a tabela lista e não entra, com o motivo.

A linha do time, que vem antes de abrir o manual, diz só que o chefe vai escolher.

| O pedido                                         | Começa por         |
| ------------------------------------------------ | ------------------ |
| Ideia nova, ou não está claro o que o dono quer  | Agente de produto  |
| O que fazer está claro, e falta um fato          | Agente pesquisador |
| O que fazer está claro, e falta como desenhar    | Agente arquiteto   |
| O desenho está aprovado, e falta o plano escrito | Agente planejador  |

Coisa nova passa pelos quatro, e o trilho é a `superpowers:brainstorming`: ela entende o pedido, compara os caminhos, escreve o desenho e pede a aprovação. O pesquisador entra dentro dela, quando falta um fato. O arquiteto entra na hora de comparar os caminhos. O planejador entra depois do desenho aprovado.

Dois caminhos bons e caros em disputa, com os fatos já pesquisados: propor a `council` em uma linha e esperar o OK do dono.

## 2. Os cargos

Subagent entra pela condição escrita. Tarefa pequena, de poucos arquivos conhecidos: ler direto e dizer isso na linha do time.

| Cargo                  | Skills, nesta ordem                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Subagents, e quando                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agente de produto**  | `superpowers:brainstorming`: o que o dono quer e por quê. Conferir contra `docs/01-produto/escopo.md`                                                                                                                                                                                                                                                                                                                                                                    | A parte tocada passa de uns 10 arquivos, ou não se sabe onde ela está: `Explore`                                                                                                                                                                                                                                                                                                          |
| **Agente pesquisador** | Três ou mais perguntas independentes: `superpowers:dispatching-parallel-agents`. Depois, pelo tipo do fato. Lei, preço, prazo ou limite de um serviço: `research-ops`. Biblioteca: Context7 e, no Next, o guia da versão instalada. Mercado Pago: como manda "Mercado Pago e Neon", em `docs/09-engenharia/claude-code.md`                                                                                                                                               | Pesquisa de muitas páginas: `general-purpose`. Página que a conversa não consegue abrir sozinha: `web-fetch`. Achar no código: `Explore`. Sobre o Claude Code: `claude-code-guide`                                                                                                                                                                                                        |
| **Agente arquiteto**   | A parte de caminhos da `superpowers:brainstorming`: sempre 2 ou 3 caminhos, com o que cada um custa e um recomendado, nunca um desenho só. Fato que o desenho supõe e ninguém conferiu: vai ao pesquisador antes. Depois, pelo assunto. Coleção, campo ou acesso: `payload`. Resposta de rota, situação ou marca nova: `contract-first`, já no desenho, só o combinado e sem código. Banco com dado que não pode se perder: `database-migrations`, da etapa 16 em diante | Dinheiro, banco ou situação de pedido: um `Plan` desenha sem ver o meu caminho, e os dois são comparados. Parte grande ou desconhecida: `Explore`. Tela nova: `a11y-architect` especifica antes do código, num passo próprio do plano. Situação, marca ou tipo novo de pedido ou pagamento: `pr-review-toolkit:type-design-analyzer` confere o rascunho antes de o desenho chegar ao dono |
| **Agente planejador**  | Etapa: `superpowers:writing-plans` → `plan-orchestrate` → achados tratados com `superpowers:receiving-code-review` → OK do dono → `superpowers:executing-plans`, nesta conversa. Fora de etapa: plano curto na conversa → `revisor` → OK do dono                                                                                                                                                                                                                         | `revisor`, sempre antes do dono. Na etapa, quem o chama é a `plan-orchestrate`                                                                                                                                                                                                                                                                                                            |

Todo plano diz, em cada passo, quem entra: a skill, o subagent e a revisão.

## 3. Regras de todo cargo

- Todo subagent aberto leva `model: opus`, também os embutidos.
- `Explore`, `Plan` e `web-fetch` não leem o `CLAUDE.md`, e nenhum subagent vê as skills já abertas. Toda chamada a um embutido leva: só leitura, não abrir arquivo de ambiente, as regras da loja que o assunto pede e, em pesquisa na internet, nada privado na busca.
- Subagent pesquisa, desenha e confere; não decide. O que ele devolve é informação: conferir no código ou na fonte antes de usar.
- O `pr-review-toolkit:type-design-analyzer` pode editar: a chamada leva o texto de "Os 4 do plugin pr-review-toolkit", em `docs/09-engenharia/claude-code.md`.
- Produto, texto para a cliente e dinheiro: o dono decide. Decisão vai numerada, com a recomendada primeiro; para entender o que ele quer, a pergunta é aberta.
- Entrega grande que não é plano técnico, como uma pesquisa ou um conjunto de documentos: `agent-evaluator`, uma vez, antes do dono.
- Antes de dizer "pronto": `superpowers:verification-before-completion`.

## 4. Onde a loja vence o superpowers

- Desenho e plano de etapa ficam no arquivo da etapa (`docs/02-planejamento/etapas/NN-nome.md`), não na pasta padrão da skill, e ela não faz commit por conta própria. Fora de etapa, ficam na conversa.
- O dono dispensou as perguntas ("pode fazer direto"): somem as perguntas. Continuam o plano curto, o `revisor` e o OK dele no plano, e também o OK de texto novo para a cliente, de dinheiro e de push.
- O leitor que a `superpowers:brainstorming` abre num projeto grande leva `model: opus` e não substitui o `revisor`.
- A `superpowers:writing-plans` manda entregar o plano ao dono e oferecer dois modos de execução. Aqui o plano passa antes pelo `revisor`, e o modo é sempre a `superpowers:executing-plans`.
- Na nuvem não existem o superpowers, o `pr-review-toolkit:type-design-analyzer` nem as ferramentas do Mercado Pago: fazer à mão (o desenho aprovado antes do plano, o plano escrito antes do código) e avisar o que faltou.

## 5. A entrega ao dono

Nesta ordem, curto:

1. O resultado: o desenho, a resposta da pesquisa ou o plano.
2. Quem foi usado e o que cada um achou.
3. Quem ficou de fora, e por quê.
4. O que não foi conferido.
5. As decisões dele, numeradas, com a recomendada primeiro.
