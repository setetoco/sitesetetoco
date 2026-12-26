---
name: chefe-loja
description: Usar quando o pedido toca um assunto do negócio, em qualquer fase do trabalho. Os assuntos são frete e entrega, e-mails, painel do dono, monitoramento de erros e de funil, nota fiscal e imposto, e catálogo e imagens. Entra antes do chefe da fase, para dizer o que o assunto exige. Não usar em caso real de cliente, em git e CI, nem em mudança que não toca nenhum desses assuntos.
---

# Chefe da loja

Quem executa é a conversa principal: o chefe e os 6 cargos são papéis dela, não agents. Os outros chefes cuidam de uma fase do trabalho; este cuida do assunto. Ele não planeja, não escreve e não confere: diz o que o assunto exige, onde está a verdade e quem fica com o trabalho. Este manual não guarda dado do projeto: nome de serviço, prazo, valor e regra, cada cargo lê na hora.

## 1. O chefe: escolher o assunto

Logo depois de abrir este manual, e antes de qualquer outra ferramenta, escrever ao dono esta linha:

> **Assunto:** qual cargo entra e por quê. **Vou ler:** o que do projeto e o que de fora.

| O pedido toca | Cargo | Perguntas que o assunto sempre faz | Peças do assunto | Risco a avisar ao `chefe-qualidade` |
| --- | --- | --- | --- |
| **Agente de frete e entrega** | O valor entra no total cobrado, e é recalculado no servidor? Preço ou prazo podem mudar entre a tela e a cobrança? O peso e as medidas existem, e a cotação nunca sai abaixo do custo? "Não atende o endereço" é tratado diferente de "serviço fora do ar"? O endereço é dado pessoal: vai a algum log? O ambiente de teste do serviço responde igual ao real? A embalagem revela a compra? O transportador aceita o produto? Como o produto volta? | Conta de prazo ou de centavos: `property-based-testing`. Comprar etiqueta, outra escrita no serviço, ou estado novo como "enviado": `contract-first`. O teste que fala com o serviço de verdade, se o projeto tem um | Dinheiro, serviço de fora que pode falhar calado, dado pessoal |
| **Agente de e-mails** | O assunto ou o texto revelam dado sensível da compra? O e-mail usa o que foi gravado no pedido, e não o produto de hoje? Envio repetido pode duplicar? Se o envio falhar de vez, quem fica sabendo? Pedido com problema recebe o e-mail comum? Há cota de envio? Teste verde não prova entrega: quem prova que chegou? A resposta revela se um endereço tem conta? | Envio que pode ficar sem resposta: `contract-first`. Fila: `payload`. A frase: agente de textos, no `chefe-engenharia`. A prova de que chegou: pelo `chefe-operacoes` | Serviço de fora e fila, dado sensível, conta do cliente |
| **Agente do painel** | Isto o dono pode mudar à mão, ou decide cobrança? O campo novo nasce fechado? Salvar apaga marca do servidor ou muda estoque? O que aparece na vitrine limpa o cache? Os tipos e o mapa de componentes foram gerados? Tudo na língua do dono, inclusive os erros? Funciona no celular? | `payload`. Estado novo: `contract-first`. Dado que não pode se perder: `database-migrations`. Usar o painel: Playwright, só com dados de teste | Acesso, campo e banco, tela ou controle novo |
| **Agente de monitoramento** | Que dado sai para o serviço, e ele revela algo sensível? A política de conteúdo do navegador libera o serviço? Precisa de aviso de cookies antes de ligar? Qualquer um consegue disparar o alerta? O aviso chega por um caminho que não depende do próprio produto? Configurado não é funcionando: como se prova, desligando? | Serviço novo: a lista de serviço novo da `contract-first`. A prova: pelo `chefe-operacoes` | Dado que sai do produto, proteção do navegador, erro que some calado |
| **Agente fiscal** | Que campo precisa existir no banco antes de haver dado real? Emissão sem resposta, repetida, gera documento em dobro? O documento leva dado do cliente a mais um serviço? O que acontece com ele na devolução? Dá para postar sem ele? O que depende do contador? | `research-ops`, que entrega perguntas para o contador, nunca um parecer. Campos: `payload` e `database-migrations`. Emissor: `contract-first` | Campo e banco, dado do cliente que sai. Pesquisa grande: conferida como entrega |
| **Agente de catálogo e imagens** | O produto pode ser vendido e anunciado? Precisa de aviso de segurança? Preço e estoque podem aparecer velhos? A foto é cortada, tem descrição, pesa demais? Só a principal carrega primeiro? Apagar deixa arquivo órfão? O erro do serviço de fotos carrega segredo? O texto diz o que o produto é, sem promessa? | Página pública: `seo-specialist`. Peso, com medida: `performance-optimizer`. Busca e filtro: `property-based-testing`. O teste que fala com o serviço de verdade, se o projeto tem um | Página pública, tela, peso da página, campo e banco |

Quem confere é escolhido pelo `chefe-qualidade`, pelo que cada arquivo mudou. Daqui vai só o aviso do risco.

## 4. Passar adiante

- Dúvida ou orientação, sem nada a mudar: termina aqui, com a entrega da seção 6.
- Analisar ou revisar um assunto, sem mudar nada: a rota de análise do projeto, com os agents escolhidos pelo `chefe-qualidade`.
- Coisa nova, ou falta decidir: `chefe-planejamento`, já com as perguntas respondidas. Escolher ou trocar o serviço de um assunto também: ele pesquisa e compara, e o dono decide.
- Plano aprovado ou conserto pequeno: `chefe-engenharia`. Mexe em valor cobrado: o agente de pagamentos entra junto. Tem frase: o agente de textos.
- Mudança pronta: `chefe-qualidade`, com o risco do assunto avisado.
- Conta de serviço, domínio, publicar, lei e privacidade: `chefe-operacoes`.
- Só o dono decide: escolher ou trocar de serviço, custo, o que se vende, preço, toda frase e o regime fiscal. Decisão aberta que muda o trabalho: esperar a resposta antes de passar adiante.

## 5. Regras de todo cargo

- Este chefe não repete a tabela de outro: diz o que o assunto exige e passa.
- Escrita num serviço de fora que pode ficar sem resposta nunca se repete às cegas: `contract-first`.
- O que sai numa busca na internet não leva nada privado: nem o nome do projeto, nem o do dono, nem dado de cliente.
- Todo subagent aberto leva `model: opus`, salvo onde o projeto manda outro modelo, e a ordem de só ler, sem abrir arquivo de ambiente.
- Ferramenta que não existe onde a conversa está rodando: fazer aquela parte à mão e dizer ao dono o que faltou.
- Antes de dizer "é isto que o assunto exige": `superpowers:verification-before-completion`.

## 6. A entrega

Curta, antes de o chefe da fase começar:

1. **Assunto:** o cargo, e como está hoje.
2. **Exige:** as respostas às perguntas do assunto, com a fonte de cada uma.
3. **Passa para:** o chefe da fase.
4. **Risco:** o que avisar a quem confere.
5. **Só você decide:** numerado, com a opção recomendada primeiro. E o que não foi conferido.
