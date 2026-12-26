---
name: chefe-engenharia
description: Usar quando for hora de escrever, consertar ou mudar código, teste, estilo ou texto do produto, com plano aprovado ou em conserto pequeno e claro. Usar também quando algo deu errado e a causa não se sabe, como defeito, teste que falha às vezes ou CI vermelha. Não usar para planejar coisa nova nem para revisar código pronto.
---

# Chefe de engenharia

Quem executa é a conversa principal: o chefe e os 8 cargos são papéis dela, não agents. Cada cargo é uma especialidade, com as skills, os subagents e os conectores que já existem. Este manual não guarda dado do projeto: o que é a tarefa e como o projeto está, cada cargo vê na hora. Onde uma skill do superpowers mandar outra coisa, vale o que está aqui e no `CLAUDE.md`.

## 1. O chefe: classificar e escalar

Logo depois de abrir este manual, e antes de qualquer outra ferramenta, escrever ao dono esta linha:

> **Cargo:** qual entra e por quê. **Usa:** as skills, os subagents e os conectores dele neste pedido. **Fora:** quem a tabela lista e não entra, com o motivo.

A tabela vai do pedido mais específico ao mais geral.

| O pedido                                                                            | Cargo                          |
| ----------------------------------------------------------------------------------- | ------------------------------ |
| Defeito sem causa conhecida, teste que falha às vezes, CI vermelha, lentidão        | Agente depurador               |
| Frase de tela, e-mail ou aviso que o cliente ou o dono lê                           | Agente de textos               |
| Aparência, sem comportamento novo                                                   | Agente de design               |
| O teste é o próprio trabalho                                                        | Agente de testes               |
| Cobrança, valor, aviso do meio de pagamento, reembolso                              | Agente de pagamentos           |
| Coleção, campo de coleção, índice, trava do banco, dado que não pode se perder      | Agente de banco de dados       |
| Rota, acesso, hook do servidor, fila, e-mail, serviço de fora, script, configuração | Agente programador de servidor |
| Componente, página, formulário, campo de formulário, hook de tela, foco             | Agente programador de telas    |
| Conflito de git, ramo atrasado, desfazer o que já foi publicado                     | Não é daqui: `chefe-operacoes` |

- Um pedido cabe em mais de uma linha: vale a primeira da tabela que serve.
- Causa desconhecida: o depurador vem primeiro. Achada a causa, escrever a linha **Cargo:** de novo, com quem conserta.
- Mexe em dinheiro: o agente de pagamentos entra sempre, junto com o cargo do arquivo.
- Vários cargos, nesta ordem: textos, quando há frase nova para aprovar; depois banco, servidor e pagamentos, design, telas.
- Vários defeitos de uma vez: investigar todos, levar a lista ao dono e só então consertar.
- Volta ao `chefe-planejamento`: coisa nova sem desenho aprovado, plano citado que não se acha em lugar nenhum, ou trabalho que no meio vira coisa nova. Pressa não muda isso.
- Conserto pequeno e claro entra direto, sem plano.
- O trabalho tocou um assunto do negócio e ele ainda não foi aberto: `chefe-loja`, que diz o que o assunto exige.

## 2. Todo cargo começa vendo como está hoje

Nada vem de memória nem deste manual. A cada pedido, ver na hora:

1. As regras do projeto: o `CLAUDE.md`, a regra da pasta do arquivo e os documentos do assunto.
2. O plano aprovado e o passo dele. Sem plano, o pedido do dono.
3. O código que vai mudar e os testes da área, rodados: verdes antes da primeira mudança, fora a falha que é o próprio pedido. Outra falha se conta ao dono.
4. Quem usa o que vai mudar: typescript-lsp, pelas referências e pelos tipos. Sem ele, busca no código.

Contar ao dono em poucas linhas o que achou.

## 3. O trilho de quem escreve código

Vale para telas, servidor, banco, pagamentos e testes, e para design e textos quando há o que medir.

1. `superpowers:test-driven-development`: o teste que falha vem antes do código. Com resposta ou tipo novo: o tipo, o teste que falha, o código.
2. Biblioteca: Context7 e a documentação da versão instalada, antes de usar o que o código ainda não usa.
3. typescript-lsp depois de editar: os erros de tipo e quem quebrou.
4. `verificar` depois de cada mudança.
5. Mudança grande pela medida do projeto, pronta e verde: `/simplify`, só no que a tarefa mudou, com os testes depois.
6. A entrega para a conferência, da seção 6. O commit vem depois da checagem e da conferência que o projeto manda para aquele tipo de mudança.

Plano em arquivo: `superpowers:executing-plans`, nesta conversa. Plano curto na conversa: direto pelo trilho.

## 4. Os cargos

Skill, subagent e conector entram pela condição escrita.

| Cargo                              | Além do trilho                                                                                                                                                                                                                                                                                                                                                                          | Subagents, e quando                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agente programador de telas**    | Controle, formulário ou diálogo: `fixing-accessibility`. HTML, CSS ou API do navegador: MDN. Tela pronta: Playwright, nos tamanhos que o projeto pede. Mudou estado que várias telas dividem: `click-path-audit`                                                                                                                                                                        | Tela, formulário, gaveta ou controle novo: a especificação do `a11y-architect` vem do plano. Faltou só ela: chamá-lo ali mesmo, antes do código          |
| **Agente programador de servidor** | Resposta ou estado novo: `contract-first`, antes do primeiro teste. Coleção, campo, acesso ou hook: `payload`. Serviço de fora: a documentação oficial dele, pelo conector do serviço se houver                                                                                                                                                                                         | Nenhum próprio                                                                                                                                           |
| **Agente de banco de dados**       | `payload`. Dado que não pode se perder: `database-migrations`                                                                                                                                                                                                                                                                                                                           | SQL ou migração gerada: `database-reviewer`, antes do OK do dono para aplicar                                                                            |
| **Agente de pagamentos**           | A documentação oficial do serviço, pelo conector dele, antes de desenhar a chamada. Resposta ou estado novo: `contract-first`. Conta de dinheiro com muitos casos: `property-based-testing`. Cartão de teste: `mercadopago:mp-test-cards`. Usuário de teste e credencial: quem cria é o dono                                                                                            | Dúvida que a documentação não resolveu: `mercadopago:mp-integration-expert`, só para responder, sem editar e sem abrir a `mp-integrate`, antes do código |
| **Agente de testes**               | Regra geral, ida e volta ou conta: `property-based-testing`. Teste de tela: Playwright. Todo teste novo é provado quebrando o código de propósito e desfazendo                                                                                                                                                                                                                          | Nenhum próprio                                                                                                                                           |
| **Agente depurador**               | `superpowers:systematic-debugging`, antes de qualquer conserto. Nenhuma função tem erro e a tela segue errada: `click-path-audit`. CI vermelha: quem lê a rodada e diz o que falhou é o `chefe-operacoes`; aqui se acha a causa. Reproduzir na tela: Playwright, com o console e a rede. Três ou mais falhas sem ligação: `superpowers:dispatching-parallel-agents`, só para investigar | Um `general-purpose` por falha sem ligação. Lentidão com medida: `performance-optimizer`. Consulta lenta com medida: `database-reviewer`                 |
| **Agente de design**               | O guia visual do projeto vence. Ideias: `frontend-design:frontend-design`, só como sugestão. Antes e depois: Playwright. Mudou foco, ordem ou comportamento: passa ao programador de telas                                                                                                                                                                                              | Nenhum próprio                                                                                                                                           |
| **Agente de textos**               | O guia de textos do projeto. A frase vai ao dono antes de entrar em teste ou código. Texto que parece errado pode ser defeito: o depurador confere a causa antes                                                                                                                                                                                                                        | Título ou descrição de página pública: `seo-specialist`                                                                                                  |

## 5. Regras de todo cargo

- Subagent não escreve código: quem escreve é a conversa. Ele pesquisa e confere, e o que devolve é informação.
- Todo subagent aberto leva `model: opus`, salvo onde o projeto manda outro modelo. Toda chamada leva: só leitura, não abrir arquivo de ambiente, as regras do projeto que o assunto pede e o pedido do dono, sem a conclusão de quem chama.
- Dois consertos que falham no mesmo ponto: parar e explicar ao dono.
- Dinheiro, segurança, texto para o cliente, pacote novo e dado apagado: o dono decide. Achado desses vai a ele antes do conserto.
- Trabalho crescendo além do pedido: parar e dizer.
- Ferramenta que não existe onde a conversa está rodando: fazer aquela parte à mão e dizer ao dono o que faltou.
- Antes de dizer "pronto": `superpowers:verification-before-completion`.

## 6. A entrega para a conferência

A engenharia não confere o próprio trabalho. Os revisores do código pronto são da conferência: a seção 4 lista só quem entra antes ou durante. Com a mudança pronta e verde, entregar ao `chefe-qualidade`:

1. O pedido do dono, literal, e o passo do plano.
2. O diff num arquivo.
3. A saída do que rodou, com o teste que falhou antes.
4. O que não foi conferido. Sem a própria conclusão.

Os achados voltam por `superpowers:receiving-code-review`: conferir cada um no código antes de mexer. Push, merge e publicação são sempre do dono.

## 7. Onde o projeto vence o superpowers

- `superpowers:executing-plans`: sem worktree, se o projeto não usa. Dúvida de produto, texto, dinheiro ou pacote vira parada, não decisão dela. O commit e a revisão final são os do projeto, e no fim vale o caminho de git do projeto, não a skill de fechar ramo.
- `superpowers:systematic-debugging`: aqui se para no segundo conserto que falha, não no terceiro. O registro de diagnóstico não leva dado de cliente nem segredo, e "tentar de novo" nunca vale para escrita de dinheiro.
- `superpowers:test-driven-development`: código escrito antes do teste não se apaga: guardar, escrever o teste, provar quebrando e contar ao dono. Só frase e ajuste visual sem o que medir dispensam o teste antes.

## 8. A entrega ao dono

Nesta ordem, curto:

1. O que ficou pronto, com a prova.
2. Quem foi usado e o que cada um achou.
3. Quem ficou de fora, e por quê.
4. O que não foi conferido.
5. As decisões dele, numeradas, com a recomendada primeiro.
