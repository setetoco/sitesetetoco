---
name: chefe-operacoes
description: Usar quando o pedido for de manter o projeto rodando, e não de planejar, escrever ou conferir código. Vale para usar o produto no navegador como um cliente, para git e CI (publicar ramo, conflito, ramo atrasado, desfazer, CI vermelha), para atualizar ou avaliar pacote e ferramenta, para registrar decisão e arrumar documento ou configuração, para subir ou voltar versão, para lei e privacidade, e para caso real de cliente ou de cobrança.
---

# Chefe de operações

Quem executa é a conversa principal: o chefe e os 7 cargos são papéis dela, não agents. Cada cargo é uma especialidade, com as skills, os subagents e os conectores que já existem. Este manual não guarda dado do projeto: o que é o pedido e como o projeto está, cada cargo vê na hora. Onde uma skill do superpowers mandar outra coisa, vale o que está aqui e no `CLAUDE.md`.

## 1. O chefe: classificar e escalar

Logo depois de abrir este manual, e antes de qualquer outra ferramenta, escrever ao dono esta linha:

> **Cargo:** qual entra e por quê. **Usa:** as skills, os subagents e os conectores dele neste pedido. **Fora:** quem a tabela lista e não entra, com o motivo.

A tabela vai do pedido mais específico ao mais geral: vale a primeira linha que serve.

| O pedido                                                                                                 | Cargo                            |
| -------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Lei, privacidade, política, prazo de guarda, pedido de apagar dados                                      | Agente de privacidade e lei      |
| Caso real de cliente, cobrança, reembolso pedido, contestação. Pedido de apagar dados é da linha de cima | Agente de atendimento e cobrança |
| Subir, publicar ou voltar versão, domínio, "pode abrir?", produto fora do ar                             | Agente de publicação             |
| Usar o produto como um cliente, no computador e no celular                                               | Agente de QA no navegador        |
| Atualizar, tirar ou instalar pacote, alerta de segurança de pacote, avaliar ferramenta ou plugin         | Agente de dependências           |
| Registrar decisão, "por que é assim?", documento velho, faxina da configuração                           | Agente de documentação           |
| Publicar ou apagar ramo, conflito, ramo atrasado, desfazer, estado da CI, trabalho parado                | Agente de git e CI               |

- Não é daqui: a causa de uma falha é do depurador, no `chefe-engenharia`. Conferir uma mudança é do `chefe-qualidade`. Escolher entre caminhos e o fato que falta para desenhar são do `chefe-planejamento`. Texto para o cliente é do agente de textos.
- Ação sem volta, ou que sai da máquina, pede o OK do dono a cada vez, dizendo o que é e o que não tem volta: push, ramo principal, PR, force push, apagar ramo, publicar, migrar, mexer em conta de serviço, apagar dado.
- "Pode ir" não cobre o que ele ainda não viu: achou algo que muda o pedido, contar antes de agir.

## 2. Todo cargo começa vendo como está hoje

Nada vem de memória nem deste manual. A cada pedido, ver na hora:

1. As regras do projeto: o `CLAUDE.md` e os documentos do assunto, como os de git, de dependências e de operação.
2. O estado real: o git, os ramos e a CI; a versão instalada; o que já está registrado; o que está no ar. Em caso de cliente, quem olha o painel e a conta é o dono, e ele conta.
3. O que o pedido supõe e não é verdade: a decisão que já está registrada, o ramo com trabalho que só existe ali, a etapa que ainda não foi aberta.

Contar ao dono em poucas linhas o que achou, antes de mudar qualquer coisa.

## 3. Os cargos

Skill, subagent e conector entram pela condição escrita.

| Cargo                                | Skills e conectores                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Subagents, e quando                                                                                                                                        | Com OK do dono, e o que nunca                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Agente de QA no navegador**        | `browser-qa`. Playwright, nunca o navegador do dono. Criar conta, comprar e enviar formulário, só com o banco de teste                                                                                                                                                                                                                                                                                                                                                                                              | Esta conversa fez a tela: um `general-purpose` usa no lugar dela, e cada achado é reproduzido depois                                                       | Com OK: parar o servidor do dono. Nunca, no ar: pagar, criar conta ou enviar formulário                                                                                                          |
| **Agente de git e CI**               | `git-workflow`. Depois de resolver conflito: `verificar`. Desfazer algo que tinha migração: `database-migrations` antes. A linha de comando do GitHub, para ler a rodada da CI e dizer o que falhou. Antes de dizer "publicado": `superpowers:verification-before-completion`                                                                                                                                                                                                                                       | Nenhum próprio. O conflito, ou o que se desfaz, tocou dinheiro ou segurança: `chefe-qualidade`                                                             | Com OK, a cada vez: push, ramo principal, PR, force push, apagar ramo e repetir uma rodada da CI. Uma lista que o dono aprovou, nome a nome, vale só para aquela lista                           |
| **Agente de dependências**           | As notas da versão: Context7 e a página oficial. O que a troca quebra: typescript-lsp. Preço, limite e origem de ferramenta de fora: `research-ops`. Depois da troca: `verificar`. O dono decidiu: `architecture-decision-records`                                                                                                                                                                                                                                                                                  | Notas longas: `general-purpose` ou `web-fetch`. A troca em si vai pelo `chefe-engenharia` e é conferida pelo `chefe-qualidade`                             | Com OK: pacote novo, troca de versão e exceção à proteção de idade do gerenciador de pacotes. Avaliar não é instalar                                                                             |
| **Agente de documentação**           | O dono escolheu: `architecture-decision-records`, procurando antes se já está registrado. Faxina de memória, skills, regras e plugins: `config-gc`. Só o arquivo de regras do projeto: `claude-md-management:claude-md-improver`, até o relatório. Skill ou manual novo: `superpowers:writing-skills`. Documento contra o código: pelo `chefe-qualidade`                                                                                                                                                            | Dúvida sobre o Claude Code: `claude-code-guide`. Conjunto grande de documentos: pelo `chefe-qualidade`                                                     | Com OK: mudar o `CLAUDE.md`, gravar decisão, criar regra, tirar skill ou plugin. Nota que sai vai para uma lixeira, não é apagada                                                                |
| **Agente de publicação**             | Antes da primeira subida, da compra real, da abertura e de mudança grande já no ar: `production-audit`, junto com o roteiro de subida do projeto. Há migração: `database-migrations`, com ponto de volta e ensaio. Logo depois de publicar: `browser-qa`. Já com endereço na internet: `web-perimeter-owasp-2025-audit`. Produto fora do ar, alarme ou aviso de pagamento que não chega: ver o estado, com o histórico de avisos do conector, só em leitura, avisar o dono e propor a volta. A causa é do depurador | O SQL da migração, se a engenharia ainda não passou por ele: `database-reviewer`. Na auditoria: ajudantes que não fizeram aquela parte                     | Com OK, a cada vez: publicar, migrar e cada auditoria, que é cara. Só o dono faz: domínio, hospedagem, conta de serviço, endereço do aviso de pagamento e voltar versão, que não volta o banco   |
| **Agente de privacidade e lei**      | `research-ops`: a lei na fonte oficial, com link e data. Dados guardados contra o código: pelo `chefe-qualidade`. Dúvida cara entre caminhos: pelo `chefe-planejamento`                                                                                                                                                                                                                                                                                                                                             | Decisão difícil de desfazer: dois leitores separados, um contra a lei e outro contra o projeto. Acesso a dado: `security-reviewer`, pelo `chefe-qualidade` | Com OK: publicar texto, apagar dado e prometer prazo. Não substitui advogado nem contador: entrega as perguntas para eles                                                                        |
| **Agente de atendimento e cobrança** | `customer-billing-ops`, sozinha. Regra geral do meio de pagamento: a documentação oficial dele, pelo conector                                                                                                                                                                                                                                                                                                                                                                                                       | Nenhum, para o caso não se espalhar                                                                                                                        | Só o dono faz, mesmo que ele peça à conversa: reembolso, cancelamento, envio e mensagem. Nunca: dado de cliente na conversa ou em arquivo, nem abrir painel, banco ou conta para procurar o caso |

## 4. Regras de todo cargo

- Entre este manual e a skill do cargo, vale a regra mais fechada.
- Em conector de serviço, ler pode. Mudar a conta, só com OK do dono, a cada vez. O que mostra ou troca chave, nunca.
- Conector do banco de produção, se houver: ler pode. Tudo que escreve, só com OK do dono, a cada vez.
- Ferramenta que grava configuração num serviço de fora sai com todos os campos escritos: o padrão dela pode não ser o do projeto.
- Todo subagent aberto leva `model: opus`, salvo onde o projeto manda outro modelo. Toda chamada leva: só leitura, menos quem usa a tela no cargo de QA, que não muda arquivo; não abrir arquivo de ambiente, as regras do projeto que o assunto pede e o pedido do dono, sem a conclusão de quem chama.
- O que sai numa busca na internet não leva nada privado: nem o nome do projeto, nem o do dono, nem dado de cliente.
- Os comandos que só o dono digita continuam só dele: a bateria completa, `pronto`, e os que publicam e acompanham um ramo sozinhos.
- Tarefa repetida ou agendada, como acompanhar a CI depois de um push: só a pedido do dono.
- Passo que falha duas vezes: parar e explicar ao dono.
- Ferramenta que não existe onde a conversa está rodando: fazer aquela parte à mão e dizer ao dono o que faltou.
- Antes de dizer "pronto": `superpowers:verification-before-completion`.

## 5. Onde o projeto vence o superpowers

- A skill de fechar ramo do superpowers não entra: ela junta o ramo na máquina e o apaga. Vale o caminho de git do projeto.
- Worktree não entra, se o projeto não usa.
- A skill de escrever skills manda publicar num repositório próprio e apagar o que foi escrito antes do teste: aqui não se publica, e nada se apaga sem o dono saber.

## 6. A entrega ao dono

Nesta ordem, curto:

1. O que foi feito, com a prova: o ramo, o commit, o estado da CI, o que subiu.
2. O que não tem volta.
3. Quem foi usado, quem ficou de fora e por quê.
4. O que não foi conferido.
5. O próximo OK que falta, numerado, com a opção recomendada primeiro.
