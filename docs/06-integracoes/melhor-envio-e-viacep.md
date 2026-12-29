# Melhor Envio e ViaCEP

> Objetivo: dizer como a loja fala com o Melhor Envio (preço e prazo do frete) e com o ViaCEP (endereço do CEP). · Ler antes de: mexer em `src/lib/shipping/` ou nas chaves do Melhor Envio. · Fonte de verdade de: a integração; o fluxo está em [frete](../03-arquitetura/fluxos/frete.md).
> Conferido contra o código em: 2026-12-29, commit c524230.

## Melhor Envio

| Item | Valor | Onde |
| --- | --- | --- |
| Chamada | `POST /api/v2/me/shipment/calculate` (cotação por produtos: o Melhor Envio monta os volumes) | `quoteMelhorEnvio` em `src/lib/shipping/melhorEnvio.ts` |
| Base | `https://sandbox.melhorenvio.com.br` ou `https://melhorenvio.com.br`, por `MELHOR_ENVIO_ENV` | `src/lib/shipping/env.ts` |
| Cabeçalhos | `Authorization: Bearer <token>` e `User-Agent` com o nome da loja e o e-mail de contato (o Melhor Envio exige) | `quoteMelhorEnvio` |
| Tempo máximo | 8 s; depois, "agora não" ao cliente | `TIMEOUT_MS` |
| Serviços | PAC (id 1) e SEDEX (id 2), dos Correios | `SHIPPING_SERVICES` em `src/lib/shipping/services.ts` |
| O que a loja manda | Por item: medidas em cm inteiros, arredondadas para cima (`Math.ceil`: a API encolhe a medida decimal, 16,5 vira 16, e o pacote menor cotaria abaixo do custo), peso em kg, quantidade e o seguro, o preço unitário em reais (`insurance_value`) | `quoteMelhorEnvio` |
| O que a loja lê | Só `price` e `delivery_range`; nunca os `custom_` do painel do Melhor Envio | `quoteMelhorEnvio` |

| Resposta | O que a loja faz |
| --- | --- |
| 401 ou 403 | Token recusado: frete indisponível, erro no log e, com a loja no ar, o aviso `frete-token` ao dono, 1 vez por dia ([frete](../03-arquitetura/fluxos/frete.md#aviso-ao-dono-quando-o-frete-para)) |
| 429 | Limite de chamadas da conta: frete indisponível, com log próprio (`limited`) e, com a loja no ar, o aviso `frete-limite` ao dono, 1 vez por dia |
| 422 | Dado recusado: frete indisponível; o log diz os campos recusados, só os da lista `QUOTE_FIELDS`, nunca a mensagem nem o valor |
| Outro erro HTTP, rede fora ou tempo esgotado | Frete indisponível |
| Serviço com `error` | Sai da lista, e a recusa vai ao log, com os dígitos trocados por `*` e o texto cortado em 200 caracteres; todos assim = "Não entregamos neste CEP pelos Correios." O texto do aviso não diz se é o trecho ou uma falha do serviço (P-1904) |
| Linha fora do formato | Sai com log (o id só aparece se for um número curto); nada válido sobrando = indisponível |
| Prazo acima de 60 dias úteis, ou mínimo maior que o máximo | Fora do formato (`MAX_DELIVERY_DAYS`, `toQuoted`) |
| Preço zero | Fora do formato: a loja não tem frete grátis (D-0066) |
| Serviço pedido que saiu com `error` ou fora do formato, ou que não veio numa resposta com linha de serviço desconhecido | Fica em `unconfirmed`: no pagamento, se era o escolhido, a cliente volta à Entrega (409 `frete_nao_confirmado`, [fluxo do frete](../03-arquitetura/fluxos/frete.md#no-pagamento)) |
| Preço | Texto (`"9.94"`) convertido em centavos sem passar por número decimal (`priceToCents`) |

### Variáveis

| Variável | Para quê |
| --- | --- |
| `MELHOR_ENVIO_TOKEN` | Token da API (só servidor). Tem validade: o do sandbox vence em 13/11/2027, e a do de produção é anotada no lançamento (P-2419). Vencido, o Melhor Envio responde 401 e o dono recebe o aviso `frete-token` |
| `MELHOR_ENVIO_ENV` | `sandbox` ou `production` |
| `MELHOR_ENVIO_CONTACT_EMAIL` | E-mail do `User-Agent` |
| `MELHOR_ENVIO_BASE_URL` | Só fora de produção: aponta para o servidor falso dos testes |

As três primeiras são exigidas na subida (`melhorEnvioEnv`). Na loja no ar, a subida recusa `sandbox` (`src/lib/startup/readyToServe.ts`).

O sandbox dá preço até para CEP que não existe: preço no teste não prova que o CEP é válido.

## ViaCEP

| Item | Valor | Onde |
| --- | --- | --- |
| Chamada | `GET /ws/{cep}/json/` | `lookupCep` em `src/lib/shipping/viaCep.ts` |
| Base | `https://viacep.com.br`; `VIACEP_BASE_URL` só fora de produção (servidor falso dos testes) | `viaCepBaseUrl` em `src/lib/shipping/env.ts` |
| Tempo máximo | 4 s; depois, a cotação segue sem a cidade | `TIMEOUT_MS` |
| Sem chave | API pública | — |

| Resposta | O que a loja faz |
| --- | --- |
| `{ "erro": true }` (ou `"true"`, em texto) | CEP não existe (`notFound`) |
| Rede, HTTP diferente de 200, tempo, formato estranho (a UF que não é uma das 27 também) | `unavailable`: segue sem a cidade, e a UF é conferida pela faixa do CEP |
| CEP geral da cidade | Vem sem rua e bairro: a resposta da cotação só os traz quando o ViaCEP os tem |
| CEP fora de 8 números | Nem vai ao ViaCEP (`notFound`) |

Sem a cidade do ViaCEP (`notFound` ou `unavailable`), a loja ainda confere a UF do endereço pela faixa do CEP: `stateOfCep` em `src/lib/checkout/cepState.ts`, uma tabela fixa com as faixas das 27 UFs (30 faixas: o Amazonas, o Distrito Federal e Goiás têm 2 cada). CEP fora da tabela não é recusado. A tabela é a das faixas de CEP por UF dos Correios (a busca de faixas do `buscacepinter.correios.com.br`), conferida em 2026-12-29 em 3 listas públicas iguais. Faixa de UF muda muito raramente; ao mudar, é nesse arquivo, com o teste `tests/int/cep-state.int.spec.ts`.

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/melhor-envio.int.spec.ts`, `tests/int/viacep.int.spec.ts` | Respostas, erros, formatos |
| `tests/int/shipping-quote.int.spec.ts`, `tests/int/shipping-route.int.spec.ts` | A cotação e a rota |
| `tests/int/shipping-secrets.int.spec.ts` | Token fora do navegador e dos logs |
| `tests/int/checkout-shipping-charge.int.spec.ts`, `tests/int/delivery-date.int.spec.ts`, `tests/e2e/shipping.e2e.spec.ts` | O frete cobrado no pagamento, a data de entrega e a tela |
| `tests/int/shipping-calculator.int.spec.tsx`, `tests/int/shipping-options.int.spec.tsx`, `tests/int/checkout-delivery-cep.int.spec.tsx`, `tests/int/checkout-delivery-shipping.int.spec.tsx` | O CEP do carrinho, a lista de opções, e o CEP e a forma de envio na Entrega |
| `tests/int/shipping-settings.int.spec.ts`, `tests/int/shipping-data.int.spec.ts` | O global "Frete", e o peso e as medidas exigidos para publicar |
| `tests/net/melhor-envio.net.spec.ts` | Chamada real ao sandbox do Melhor Envio e ao ViaCEP |
| e2e e `test:sandbox` | Servidor falso do Melhor Envio e do ViaCEP na porta 3999 (`tests/helpers/fakeShipping.ts`, ligado no `playwright.config.ts`) |

## Privacidade

O CEP do cliente é dado pessoal: nunca vai para log, nem no erro.
