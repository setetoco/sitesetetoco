# Fluxo: frete

> Objetivo: mostrar como o frete é cotado no carrinho, na Entrega e no pagamento. · Ler antes de: mexer em `src/lib/shipping/`, em `src/lib/checkout/shippingCharge.ts`, no global "Frete" ou nas telas de frete. · Fonte de verdade de: o desenho do fluxo; os números ficam no código e nas [regras de negócio](../../01-produto/regras-de-negocio.md).
> Conferido contra o código em: 2026-12-29, commit 8702e5e.

## Uma regra, três lugares

A cotação é sempre `quoteCart` (`src/lib/shipping/quote.ts`). Muda só quem chama e o modo. As medidas do produto sobem para o cm inteiro antes de ir ao Melhor Envio, senão o frete sai abaixo do custo ([o que a loja manda](../../06-integracoes/melhor-envio-e-viacep.md#melhor-envio)).

| Onde | Quem chama | Modo |
| --- | --- | --- |
| Carrinho (calculadora) | `POST /carrinho/frete` (`src/app/(app)/carrinho/frete/route.ts`) | Linha que não está à venda ou sem estoque fica fora, calada (o carrinho já trava a compra dela) |
| Entrega do checkout | A mesma rota | Igual ao carrinho; a Entrega usa também rua e bairro do ViaCEP |
| Pagamento | `shippingForCharge` (`src/lib/checkout/shippingCharge.ts`), dentro do `initiate` | Estrito: toda linha cobrada precisa ser cotada, senão 409 `itens` |

## Passos de uma cotação

```mermaid
flowchart TD
  a[Pedido: CEP + itens só com ids e quantidade] --> b{CEP de origem no painel?}
  b -- não --> x1[indisponível]
  b -- sim --> c[Itens do banco: publicados, fora da lixeira, à venda, com estoque; preço, peso e medidas]
  c -- item sem peso ou medidas --> x1
  c -- nenhum item --> x2[itens]
  c --> d[Em paralelo: ViaCEP e Melhor Envio]
  d --> e{Melhor Envio respondeu?}
  e -- não --> x1
  e -- sim --> f{ViaCEP achou o CEP?}
  f -- não, e nenhuma opção --> x3[CEP não encontrado]
  f -- sim, ou CEP novo com opção --> g[Opções por preço, prazo = serviço + dias para postar, 'chega até' em dias úteis]
```

| Resposta da rota | Status | Quando |
| --- | --- | --- |
| Opções | 200 | Cotou; lista vazia = "Não entregamos neste CEP pelos Correios.". A tela confere o formato antes de usar (`parseQuoteBody` em `src/lib/shipping/quoteBody.ts`): a opção torta ou de serviço que a loja não conhece sai, o nome vem da lista da loja, e resposta fora do formato, ou com opções e nenhuma válida, é "agora não", nunca "Não entregamos" |
| `cep` | 400 | CEP fora do formato |
| `itens` | 400 | Corpo inválido ou nenhum item cotável. A tela relê o carrinho e o estoque e recota sozinha (P-1118; [tela do carrinho](../../04-frontend/telas/carrinho.md)) |
| `naoEncontrado` | 404 | ViaCEP não tem o CEP e o Melhor Envio não deu opção |
| `indisponivel` | 503 | Melhor Envio fora (rede, tempo, token recusado, limite de chamadas da conta, dado recusado, ou nenhuma linha válida na resposta), sem CEP de origem, item sem peso ou medidas, ou erro da própria loja (banco, variável faltando, ou o Payload que não abre, antes de tudo) |
| `indisponivel` | 403 | Pedido de outro site (`fromForeignSite` em `src/lib/http/foreignSite.ts`, a mesma regra do `/conta/sair`): antes do limite e de ler o corpo, sem cotar |
| A frase do limite | 429 | Passou do limite por IP (`shipping` em `src/lib/rateLimit/index.ts`), antes de ler o corpo |
| A frase da instabilidade | 503 | Loja no ar sem o IP do cliente (`limitRoute` em `src/lib/rateLimit/route.ts`, P-1136) |

## No pagamento

`shippingForCharge` recota com o CEP do endereço e compara com o que a tela mostrou (a regra é `shippingHolds` em `src/lib/checkout/pendingValidity.ts`, a mesma do Pix reaberto, P-1113, mais a data do "chega até", que só a cobrança confere, D-0103):

| Situação | Resposta |
| --- | --- |
| Linha que o servidor não vende, ou sem estoque | 409 `itens` |
| Melhor Envio fora (também quando nenhuma linha da resposta é válida e alguma veio fora do formato), sem CEP de origem, item sem peso ou medidas, ou valor cotado fora do formato | 503 `frete_fora` |
| Cidade ou UF diferentes das do ViaCEP (sem acento, caixa nem pontuação): "Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.". ViaCEP fora ou CEP que ele não conhece: vale a cidade digitada, e a UF tem de ser a da faixa do CEP (`stateOfCep` em `src/lib/checkout/cepState.ts`; CEP fora da tabela: aceita): "Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP.". A mesma conferência da Entrega (`cepMismatch` em `src/lib/checkout/address.ts`) | 400 `endereco_cep`, com `details.campo` (`city` ou `state`): o campo da Entrega que recebe a mensagem |
| Serviço escolhido que o Melhor Envio devolveu com aviso de erro ou fora do formato (preço zero e prazo invertido contam), ou que não veio numa resposta com linha que a loja não entendeu, quando sobrou ao menos uma opção válida ou todos vieram com aviso: "Não conseguimos confirmar esta forma de envio agora. Confira as opções e escolha de novo." A loja não sabe o motivo e não culpa o CEP; a Entrega cota de novo e mostra o que existe | 409 `frete_nao_confirmado` |
| Serviço escolhido que não veio numa resposta sem linha estranha, ou que o dono desligou no painel (também quando o ViaCEP não conhece o CEP e nenhum serviço o atende): "Esta forma de envio não está mais disponível para o seu CEP. Escolha outra." | 409 `frete_indisponivel` |
| Preço diferente do visto, prazo máximo maior que o visto, ou "chega até" depois do visto | 409 `frete_mudou`, com o preço e o prazo novos para a tela confirmar |

O endereço é conferido antes do serviço. O cobrado e o gravado na tentativa são sempre os da cotação nova. Prazo menor que o visto não pede confirmação, se a data também não ficou para depois. A data vista (`shipping.seenChegaAte` no pedido de pagamento, `YYYY-MM-DD`) é conferida porque os mesmos dias úteis contados de outro dia dão outra data: quem cota na sexta e paga na segunda veria uma data e receberia o pedido com outra (D-0103). Data igual ou mais cedo segue sem aviso; a aba que não manda a data (aberta antes deste campo) segue só pelos dias; data fora do formato é recusada na entrada, como os outros campos. A data vista só serve para comparar: não é cobrada nem gravada, e não entra na impressão digital do checkout. Toda recusa deixa no log a linha "Pagamento: frete recusado", só com o código.

## Prazo e "chega até"

| Regra | Onde |
| --- | --- |
| Prazo mostrado = prazo do serviço + dias para postar do painel | `deliveryWindow` em `src/lib/shipping/deliveryDate.ts` |
| "Chega até" em dias úteis no fuso de São Paulo, sem sábado, domingo, feriados nacionais (Carnaval incluso) e feriados da origem | `addBusinessDays`, `brazilNationalHolidays`, `originHolidays` |
| Teto do prazo do Melhor Envio: 60 dias úteis; dias para postar: até 30 | `MAX_DELIVERY_DAYS` em `src/lib/shipping/melhorEnvio.ts`, `MAX_HANDLING_DAYS` em `src/lib/shipping/services.ts` |

## Configuração

| O quê | Onde |
| --- | --- |
| CEP de origem, dias para postar, serviços ligados (PAC, SEDEX) | Global "Frete" (`src/globals/Shipping.ts`), lido a cada cotação, sem cache (`getShippingSettings`) |
| Serviços que a loja sabe cotar e o id de cada um no Melhor Envio | `SHIPPING_SERVICES` em `src/lib/shipping/services.ts` |
| Token, ambiente e e-mail do Melhor Envio | Variáveis de ambiente (`melhorEnvioEnv` em `src/lib/shipping/env.ts`) |

Detalhes das duas APIs em [Melhor Envio e ViaCEP](../../06-integracoes/melhor-envio-e-viacep.md).

## Aviso ao dono quando o frete para

A cliente só lê "tente de novo"; quem pode consertar é o dono. Com a loja no ar, a cotação (`quoteCart`) avisa por e-mail, pela fila, no máximo 1 vez por dia por causa (D-0105; `alarmShipping` em `src/lib/shipping/alarm.ts`; a marca `shippingAlarm` fica na tabela dos limites e vale para todos os servidores):

| Causa | Aviso |
| --- | --- |
| O Melhor Envio recusou o token (401 ou 403) | `frete-token` |
| CEP de origem vazio no painel | `frete-sem-origem` |
| A conta passou do limite de cotações do Melhor Envio (429) | `frete-limite` |
| Item publicado sem peso ou medidas | `produto-sem-medidas` ou `variacao-sem-medidas`, 1 por dia por produto ou variação, com o número e o link do painel |

Num carrinho com mais de um item sem medidas, todos avisam. Quem já avisou no dia fica sabendo pela memória do servidor, sem uma ida ao banco por cotação. A queda passageira (rede, tempo esgotado, erro 5xx, dado recusado) não avisa (P-1902). O aviso nunca muda a resposta da cotação: a falha ao contar ou ao enfileirar só vai ao log, e a vez do dia já foi gasta (P-1902). Os textos estão em [fila e avisos](fila-e-avisos.md#aviso-ao-dono-por-e-mail).

## Privacidade

O CEP do cliente nunca vai para log: as recusas do Melhor Envio vão ao log com todo dígito trocado por `*` e o texto cortado em 200 caracteres (o texto é do Melhor Envio: se ele citar a cidade por extenso, ela aparece), o id de uma linha só se for um número curto, e do dado recusado (422) só o nome do campo, de uma lista fixa (`QUOTE_FIELDS`). O teste `tests/int/shipping-secrets.int.spec.ts` trava o token fora dos logs e do navegador.
