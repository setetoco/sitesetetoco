---
name: chefe-qualidade
description: Usar quando uma mudança está pronta e precisa ser conferida, antes do commit ou antes de entrar no ramo principal. Usar também quando o dono pede para conferir, revisar ou fechar uma etapa, quando chegam achados de uma revisão e quando uma entrega grande vai ao dono. Não usar para escrever ou consertar código nem para planejar.
---

# Chefe de qualidade

Quem executa é a conversa principal: o chefe é um papel dela. Aqui os cargos são agents que já existem: o chefe escolhe quem entra, chama, confere o que voltou e entrega. Quem escreveu não se confere. Comentário e documento a conversa mesma confere no dia a dia e diz isso; antes do ramo principal, a revisão independente continua. Este manual não guarda dado do projeto: o que mudou e o que o projeto exige, o chefe vê na hora. Onde uma skill do superpowers mandar outra coisa, vale o que está aqui e no `CLAUDE.md`.

## 1. O chefe: classificar e escalar

Depois de ver o diff, pela seção 2, e antes de chamar alguém, escrever ao dono esta linha:

> **Conferem:** os cargos que entram, pelo assunto da mudança. **Comandos:** os que rodam junto, com o nível. **Fora:** quem a tabela lista e não entra, com o motivo.

| O pedido                                                | O que fazer                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| Chegaram achados de uma revisão                         | Direto à seção 5                                                     |
| Fechar uma etapa ou um trabalho grande                  | Seções 2 a 6                                                         |
| Entrega grande ao dono que não é código                 | Agente avaliador de entrega                                          |
| Mudança pronta, antes do commit ou do ramo principal    | Seções 2 a 5, com os cargos do assunto                               |
| Analisar sem mudar nada                                 | Os cargos do assunto, cada um com uma pergunta, como o projeto manda |
| O produto pode abrir ao público, ou já está na internet | Não é daqui: `chefe-operacoes`, no cargo de publicação               |
| Adotar, trocar ou tirar um agent do time                | `agent-eval`, só com OK do dono                                      |

- Um pedido cabe em mais de uma linha: vale a primeira da tabela que serve. Sem diff, o que se vê na seção 2 são os arquivos.
- Pressa, mudança pequena ou "já olhei" não tiram a conferência que o projeto exige.
- O dono pediu para conferir: nenhum commit sai sem perguntar a ele no fim.
- Conserto não é daqui: volta ao `chefe-engenharia`.

## 2. Ver antes de chamar

Nada vem de memória nem deste manual. A cada pedido, ver na hora:

1. A regra de revisão do projeto: o que é obrigatório para cada tipo de mudança, e em que momento.
2. O diff inteiro, parado, num arquivo: nada muda enquanto os agents leem. Arquivo novo, que ainda não está no git, entra junto.
3. O pedido do dono, literal, e o passo do plano.
4. A saída do que rodou: `verificar` e os testes da área. Vermelho: parar e devolver ao `chefe-engenharia`.
5. O assunto de cada arquivo mudado: dinheiro, acesso, banco, tela, tipo, texto público. É ele que escolhe os cargos.

## 3. Os cargos

Quando cada agent entra e quando não entra: a tabela dos agents, no AGENTS.md. Aqui está o que anda junto com cada um e como se confere o que ele devolve.

| Cargo                                         | Agent                                                                                                                                                     | Anda junto                                                                                                                                                               | Para conferir o achado                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agente revisor**                            | `revisor`                                                                                                                                                 | `/code-review`, com o nível escrito, pela seção 4                                                                                                                        | Rodar o teste que ele cita. typescript-lsp                                                                                                                       |
| **Agente de segurança**                       | `security-reviewer`                                                                                                                                       | `/security-review`. Varredura funda, com o Claude Security: só com OK do dono                                                                                            | Ler o código até provar a falha. O teste que a prova vem com o conserto, depois do OK do dono, e nada no repositório diz como provocá-la enquanto estiver aberta |
| **Agente de erros silenciosos**               | `pr-review-toolkit:silent-failure-hunter`                                                                                                                 | Em pagamento: `/mp-review`, só a parte que não mexe na conta, e a documentação oficial do serviço, pelo conector dele                                                    | Seguir o erro até o fim, no código. O teste que força a falha vem com o conserto                                                                                 |
| **Agente revisor de banco**                   | `database-reviewer`                                                                                                                                       | Nenhum                                                                                                                                                                   | Rodar, só em leitura, a consulta que ele escreveu, no banco de teste. Dado perdido e corrida: um teste, que vem com o conserto                                   |
| **Agente revisor de React**                   | `react-reviewer`                                                                                                                                          | Mudou estado que várias telas dividem: `click-path-audit`                                                                                                                | Playwright, com o console e a rede                                                                                                                               |
| **Agente de acessibilidade**                  | `a11y-architect`                                                                                                                                          | Os testes de acessibilidade do projeto e, se mudou cor, o de contraste                                                                                                   | Playwright, só com o teclado. MDN                                                                                                                                |
| **Agente de tipos**                           | `typescript-reviewer`                                                                                                                                     | typescript-lsp                                                                                                                                                           | typescript-lsp                                                                                                                                                   |
| **Agente de desenho de tipos**                | `pr-review-toolkit:type-design-analyzer`                                                                                                                  | `contract-first`, como régua do que foi combinado. Já conferiu o rascunho no desenho: repetir só se o tipo mudou depois                                                  | typescript-lsp, por quem usa o tipo                                                                                                                              |
| **Agente analista de testes**                 | `pr-review-toolkit:pr-test-analyzer`                                                                                                                      | Nenhum                                                                                                                                                                   | Quebrar o código de propósito e ver se algum teste acusa: nenhum acusou, o achado vale. Só depois que todos os agents terminarem, e desfazer                     |
| **Agente de comentários**                     | `pr-review-toolkit:comment-analyzer`                                                                                                                      | Nenhum                                                                                                                                                                   | Ler o código que o comentário descreve                                                                                                                           |
| **Agente de velocidade**                      | `performance-optimizer`                                                                                                                                   | Entra com a medida perto da meta, e recebe a página, os números, o aparelho, o commit e quantas medições. Lentidão ainda sem causa é do depurador, no `chefe-engenharia` | Medir antes e depois, no mesmo aparelho                                                                                                                          |
| **Agente de SEO**                             | `seo-specialist`                                                                                                                                          | Nenhum                                                                                                                                                                   | Abrir a página e ler o que sai: título, descrição, endereço oficial, marca de não indexar e dados estruturados. A documentação do buscador                       |
| **Agente de conformidade com a documentação** | `spec-compliance-checker`, sempre por `spec-to-code-compliance`, depois de conferir as condições que o projeto põe para ela, inclusive o modelo da sessão | Nenhum                                                                                                                                                                   | Ler a linha do documento e a do código que ele cita                                                                                                              |
| **Agente avaliador de entrega**               | `agent-evaluator`                                                                                                                                         | Nenhum                                                                                                                                                                   | Conferir cada afirmação da entrega no arquivo                                                                                                                    |

O que não tem agent próprio, e quem fica com isso:

- Conta de dinheiro: o `revisor` olha, e a prova é o teste e um exemplo em valor para o dono.
- Texto para o cliente fora de página pública: o guia de textos do projeto e o dono.
- Aparência: fotos de antes e depois, e `browser-qa`.
- Pacote novo ou atualizado: o registro e o OK que o projeto pede.

## 4. Como chamar

- Só os cargos do assunto, nunca todos. Juntos, em segundo plano, uma vez, com o diff parado.
- Cada um recebe: o pedido do dono, literal, os arquivos, o diff num arquivo e a saída do que rodou. Ver na hora o que cada agent consegue rodar: quem só lê arquivo recebe o diff e as saídas prontos. Nunca vai a conclusão de quem chama, nem "já está certo". A exceção é o `agent-evaluator`, que recebe também o rascunho da mensagem final ao dono.
- Toda chamada leva `model: opus`, salvo onde o projeto manda outro modelo, e a ordem de só ler, menos quem grava o próprio relatório, e de não abrir arquivo de ambiente. Agent de plugin leva também o texto que o projeto guarda para ele.
- Os comandos rodam junto com os agents, onde o projeto os exige. Conferir que cada comando leu os arquivos mudados: o que só lê o que já tem commit não vê a mudança pronta. Não leu: fica "não conferido", e isso é dito. Se o projeto exige o comando, o commit espera.
- O `/code-review` sai sempre com o nível escrito, porque sem nível ele repete o último usado. Nível médio no geral e alto em dinheiro e segurança. `max` e `ultra`, só com OK do dono. Nunca com a opção de consertar sozinho nem a de publicar comentário.
- Agent que falhou duas vezes ou não respondeu: dizer ao dono que aquela conferência não foi feita. Se o projeto a exige, o commit espera, salvo a exceção que o projeto escreve.
- Ferramenta que não existe onde a conversa está rodando: fazer aquela parte à mão e dizer ao dono o que faltou.

## 5. Receber

- Cada achado é conferido no código, na tela ou na fonte antes de ir ao dono ou virar conserto. O que não se confirma sai, e isso é dito.
- Achado sobre biblioteca: Context7 e a documentação da versão instalada. Sobre navegador: MDN. Sobre serviço de fora: a documentação oficial dele.
- Segurança, dinheiro e texto para o cliente: ao dono antes de qualquer conserto. Texto que um agent sugere é só sugestão.
- Os outros graves voltam ao `chefe-engenharia`, com o teste que falha antes. Depois do conserto, só o que mudou é conferido de novo. Segunda volta com achado novo: parar e levar a lista ao dono.
- Os pequenos seguem o que o projeto manda: corrigir já ou juntar num lote.
- Achado confirmado: procurar o mesmo erro no resto do código.
- Dois agents discordam: a regra escrita do projeto, depois um teste. Sem regra, o dono.

## 6. Fechar uma etapa

Além dos cargos do assunto:

1. O código contra o documento: `spec-to-code-compliance`, que grava arquivos.
2. As telas usadas como um cliente usaria: `browser-qa`, pelo `chefe-operacoes`, por quem não fez a tela.
3. Os agentes de tipos, analista de testes e de comentários, juntos.
4. Os consertos, pelo `chefe-engenharia`.
5. A bateria completa, que só o dono chama: `pronto`.
6. A revisão final do ramo inteiro, pelo `revisor`, no modelo que o projeto manda.
7. A entrega e a mensagem final, já escritas, conferidas pelo `agent-evaluator`.

Antes de dizer que fechou: a lista de fechamento do projeto e o lote dos achados pequenos. Conserto depois da bateria: o projeto diz se ela roda de novo.

## 7. Onde o projeto vence o superpowers

- A revisão que o superpowers abre por conta própria não entra: quem revisa é o `revisor`.
- Antes de dizer "conferido": `superpowers:verification-before-completion`.

## 8. A entrega ao dono

Nesta ordem, curto:

1. O veredito: pode seguir, pode com ajustes, ou não pode.
2. Quem conferiu o quê, o que cada um achou e o que se confirmou.
3. Quem ficou de fora, e por quê. Quem falhou.
4. O que não foi conferido.
5. As decisões dele, numeradas, com a recomendada primeiro. Push: sempre perguntar. Commit: perguntar quando o pedido foi só conferir; no trabalho com plano aprovado, ele volta ao `chefe-engenharia`, depois da checagem do projeto.
