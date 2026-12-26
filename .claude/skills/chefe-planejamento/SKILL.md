---
name: chefe-planejamento
description: Usar quando o pedido for de planejar, antes de qualquer código. Vale para ideia, etapa, tela, rota, coleção ou situação nova, e também quando falta um fato de fora, de uma biblioteca ou do código para decidir, ou quando falta o desenho técnico ou o plano. Não usar em pergunta rápida nem em conserto pequeno e claro.
---

# Chefe de planejamento

Quem executa é a conversa principal: o chefe e os 4 cargos são papéis dela, não agents. Cada cargo é uma especialidade, com as skills, os subagents e os conectores que já existem. Este manual não guarda dado do projeto: o que é a tarefa e como o projeto está, cada cargo vê na hora. Onde uma skill do superpowers mandar outra coisa, vale o que está aqui e no `CLAUDE.md`.

## 1. O chefe: classificar e escalar

Logo depois de abrir este manual, e antes de qualquer outra ferramenta, escrever ao dono esta linha:

> **Cargo:** qual entra e por quê. **Usa:** as skills, os subagents e os conectores dele neste pedido. **Fora:** quem a tabela lista e não entra, com o motivo.

Se a leitura do passo 2 mostrar que o pedido é de outro cargo, escrever a linha de novo.

| O pedido                                         | Começa por         |
| ------------------------------------------------ | ------------------ |
| Ideia nova, ou não está claro o que o dono quer  | Agente de produto  |
| O que fazer está claro, e falta um fato          | Agente pesquisador |
| O que fazer está claro, e falta como desenhar    | Agente arquiteto   |
| O desenho está aprovado, e falta o plano escrito | Agente planejador  |

Coisa nova passa pelos quatro, e o trilho é a `superpowers:brainstorming`: ela entende o pedido, compara os caminhos, escreve o desenho e pede a aprovação. O pesquisador entra dentro dela, quando falta um fato. O arquiteto entra na hora de comparar os caminhos. O planejador entra depois do desenho aprovado.

O pedido toca um assunto do negócio e ele ainda não foi aberto: `chefe-loja`, antes do cargo.

Dois caminhos bons e caros em disputa, com os fatos já pesquisados: propor a `council` em uma linha e esperar o OK do dono.

## 2. Todo cargo começa vendo como está hoje

Nada vem de memória nem deste manual. A cada pedido, ler na hora:

1. As regras do projeto: o `CLAUDE.md` e o que ele aponta para o assunto.
2. O trabalho em curso e o que está pendente, onde o projeto guarda.
3. A parte que o pedido toca, como está agora: o código, os documentos e os testes.

Contar ao dono em poucas linhas o que achou. O plano parte do que existe e busca o melhor caminho, não o primeiro que aparece.

## 3. Os cargos

Skill, subagent e conector entram pela condição escrita. Tarefa pequena, de poucos arquivos conhecidos: ler direto e dizer isso na linha do cargo.

| Cargo                  | Skills e conectores, nesta ordem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Subagents, e quando                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agente de produto**  | `superpowers:brainstorming`: o que o dono quer e por quê. Conferir contra o escopo que o projeto define: pedido fora dele, dizer ao dono e parar, porque é ele quem decide se entra                                                                                                                                                                                                                                                                                                                                                                | A parte tocada passa de uns 10 arquivos, ou não se sabe onde ela está: `Explore`                                                                                                                                                                                                                                                                                                                        |
| **Agente pesquisador** | Três ou mais perguntas independentes: `superpowers:dispatching-parallel-agents`. Depois, pelo tipo do fato. Preço, prazo ou limite de um serviço: `research-ops`. Lei: o cargo de privacidade e lei, no `chefe-operacoes`. Biblioteca ou framework: Context7 e a documentação da versão instalada. HTML, CSS, JavaScript ou navegador: MDN. Serviço de fora, como pagamento, frete ou e-mail: a documentação oficial dele, pelo conector do serviço se houver. Sem fonte certa: busca na internet, abrindo a página, nunca só o resumo             | Pesquisa de muitas páginas: `general-purpose`. Página que a conversa não consegue abrir sozinha: `web-fetch`. Achar no código: `Explore`. Sobre o Claude Code: `claude-code-guide`                                                                                                                                                                                                                      |
| **Agente arquiteto**   | A parte de caminhos da `superpowers:brainstorming`: sempre 2 ou 3 caminhos, com o que cada um custa e um recomendado, nunca um desenho só. Código com tipos: typescript-lsp, para ver os tipos e quem usa o que vai mudar, antes de desenhar. Fato que o desenho supõe e ninguém conferiu: vai ao pesquisador antes. Depois, pelo assunto. Coleção, campo ou acesso: `payload`. Resposta de rota, estado ou marca nova: `contract-first`, já no desenho, só o combinado e sem código. Banco com dado que não pode se perder: `database-migrations` | Dinheiro, banco ou estado de dado importante: um `Plan` desenha sem ver o meu caminho, e os dois são comparados. Parte grande ou desconhecida: `Explore`. Tela, formulário, gaveta ou controle novo: `a11y-architect` especifica antes do código, num passo próprio do plano. Estado, marca ou tipo novo: `pr-review-toolkit:type-design-analyzer` confere o rascunho antes de o desenho chegar ao dono |
| **Agente planejador**  | Trabalho grande, como uma etapa: `superpowers:writing-plans` → `plan-orchestrate` → achados tratados com `superpowers:receiving-code-review` → OK do dono → `chefe-engenharia`. Trabalho pequeno: plano curto na conversa → `revisor` → OK do dono → `chefe-engenharia`. O dono escolheu entre caminhos: `architecture-decision-records`                                                                                                                                                                                                           | `revisor`, sempre antes do dono. No trabalho grande, quem o chama é a `plan-orchestrate`                                                                                                                                                                                                                                                                                                                |

Todo plano diz, em cada passo, quem entra: o cargo da engenharia, a skill, o subagent e a revisão. Plano em arquivo: o título de cada tarefa leva a palavra inglesa Task e o número ("### Task 1: …"), porque é assim que a skill de execução acha a tarefa.

## 4. Regras de todo cargo

- Todo subagent aberto leva `model: opus`, também os embutidos, salvo onde o projeto manda outro modelo.
- `Explore`, `Plan` e `web-fetch` não leem o `CLAUDE.md`, e nenhum subagent vê as skills já abertas. Toda chamada leva: só leitura, não abrir arquivo de ambiente, as regras do projeto que o assunto pede e, em pesquisa na internet, nada privado na busca.
- Subagent pesquisa, desenha e confere; não decide. O que ele devolve é informação: conferir no código ou na fonte antes de usar.
- Produto, texto para o cliente e dinheiro: o dono decide. Decisão vai numerada, com a recomendada primeiro; para entender o que ele quer, a pergunta é aberta.
- Entrega grande que não é plano técnico, como uma pesquisa ou um conjunto de documentos: passa pelo `chefe-qualidade` antes do dono.
- Ferramenta que não existe onde a conversa está rodando: fazer aquela parte à mão e dizer ao dono o que faltou.
- Antes de dizer "pronto": `superpowers:verification-before-completion`.

## 5. Onde o projeto vence o superpowers

- Desenho e plano ficam onde o projeto manda, não na pasta padrão da skill, e ela não faz commit por conta própria. Se o projeto não diz onde, ficam na conversa.
- O dono dispensou as perguntas ("pode fazer direto"): somem as perguntas. Continuam o plano curto, o `revisor` e o OK dele no plano, e também o OK de texto novo para o cliente, de dinheiro, de push e todo outro que o `CLAUDE.md` pede.
- O leitor que a `superpowers:brainstorming` abre num projeto grande leva `model: opus` e não substitui o `revisor`.
- A `superpowers:writing-plans` manda entregar o plano ao dono e oferecer dois modos de execução. Aqui o plano passa antes pelo `revisor`, e quem executa é o `chefe-engenharia`, nesta conversa.

## 6. A entrega ao dono

Nesta ordem, curto:

1. O resultado: o desenho, a resposta da pesquisa ou o plano.
2. Quem foi usado e o que cada um achou.
3. Quem ficou de fora, e por quê.
4. O que não foi conferido.
5. As decisões dele, numeradas, com a recomendada primeiro.
