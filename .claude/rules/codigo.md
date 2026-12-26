---
paths:
  - 'src/**/*.{ts,tsx}'
  - 'scripts/**/*.ts'
  - '*.ts'
---

# Código em TypeScript

Nomes, pastas, dinheiro, datas e logs: `docs/09-engenharia/convencoes.md`. Em que pasta cada código mora: `docs/03-arquitetura/camadas.md`.

O `tsc` e o lint da loja não acusam a maior parte disto. Vale para o código novo e para o que a tarefa já muda: não sair trocando o resto.

## Dado de fora

Corpo, endereço, cookie, `localStorage`, resposta de rota ou de serviço.

- Entra como `unknown` e só vira tipo da loja depois de conferido: Zod, ou teste campo a campo. `as Tipo` não confere nada.

```ts
const quote = (await res.json()) as Quote // errado: o tipo mente se vier outra coisa
const parsed = quoteSchema.safeParse(await res.json()) // certo (nomes de exemplo)
```

- Zod 4: `z.email()`, `z.uuid()`, `z.iso.date()`; a forma antiga `z.string().email()` ainda compila, mas está para sair.
- Id em texto: `parseDbId` (`src/lib/dbId.ts`). `Number('')` dá 0 e `Number('+12')` dá 12.
- Toda chamada a serviço ou rota tem prazo: `AbortSignal.timeout` ou `AbortController` com `setTimeout` no servidor; no navegador, só o segundo (aparelho velho).

## "Não sei" não é "não tem"

- Falha, prazo estourado, 429 e resposta torta são um caso próprio do resultado, separado do "não achei" (404). Nunca viram `null`, lista vazia ou zero. Modelo: `LookupResult` em `src/lib/shipping/viaCep.ts`. Exceção: bloco opcional da página, por `safely` (`src/lib/safely.ts`).

```ts
catch { return [] } // errado: sem rede, a tela diz "nenhum pedido"
catch { return { ok: false, reason: 'unavailable' } } // certo
```

- Um item torto não derruba a resposta inteira: ele sai, com log, e o resto segue. Só se nada válido sobrar é "não sei". Modelo: `src/lib/shipping/melhorEnvio.ts`. No valor a cobrar é o contrário: torto, recusar tudo. Depois de pago, não: valor diferente não vira pedido e avisa o dono; item com problema vira pedido marcado.
- Preço ou frete que faltou, em valor a cobrar: recusar, nunca `?? 0`. Estoque vazio é zero e não vende (`hasStock` em `src/lib/product/stock.ts`).
- Zero é valor: `typeof cents === 'number'`, nunca `cents && …`.
- Situação desconhecida cai no caso mais seguro, nunca em sucesso. Quem decide por situação usa `Record<Situacao, …>` completo ou `switch` com `never`: a nova reprova o `tsc`. Modelo: `src/lib/checkout/cardMessages.ts` (texto para todas, e o código desconhecido cai no geral).

## O que o tipo esconde

- Campo a mais passa. O que sai do servidor ou vai para o navegador guardar (resposta, prop de `'use client'`, `sessionStorage`, corpo para um serviço) é montado campo a campo, nunca com o registro inteiro nem `{ ...registro }`.
- `lista[0]` e `mapa[chave]` podem faltar, e o tipo não diz: conferir antes de usar.
- Relação do Payload vem como id, objeto ou `null`: o id sai por `idOf` (`src/lib/product/stock.ts`).
- `as` e `!` só com a garantia à vista ou escrita ao lado.
- Promessa sem `await` nem `catch` e `forEach(async …)` passam no lint. Sem esperar de propósito: `void`, com o erro tratado dentro.

## Banco, pela API do Payload

- Em chamada nova, `overrideAccess` sempre escrito: no Payload instalado, sem ele a leitura ignora o acesso.
  - Conteúdo público (produto, página, menu): `false` e só publicado. Modelo: `src/lib/cart/publicRead.ts`.
  - Dado da conta: `true` só depois de saber quem é a dona, com o filtro dela na consulta. Modelo: `src/lib/order/read.ts`.
- Dentro de hook ou transação, toda leitura e escrita leva o `req`. Sem ele, usa outra conexão: não vê o que ainda não foi gravado e pode travar. Exceção: a consulta que pode falhar sem desfazer o resto vai fora da transação, com o motivo escrito (`firstPurchase` em `src/payments/mercadopago/settle.ts`). Não "consertar" essas.
- Gravar só os campos que mudam, nunca o registro lido antes. Se outro pode gravar junto (aviso, fila, outra aba): travar e reler, ou gravar só se a situação ainda é a esperada.

## Ao escrever

- Antes de criar um ajudante, procurar em `src/lib/` e `src/utilities/`. A mesma regra em dois lugares já deu defeito aqui.
- Trechos parecidos só viram um se são a **mesma regra**; se não são, ficam separados, com o motivo em 1 linha. Outra cópia fora do pedido: apontar na resposta, não mexer. Em pagamento, estoque, segurança (rota pública, acesso, segredo) ou dado de cliente, juntar só se o pedido disser isso.
- Antes de somar, ver o que sai no que a tarefa já muda: ramo morto, opção que ninguém usa, função que só repassa e tem um uso.
- Estado, referência, efeito ou ramo novo num arquivo com mais de 600 linhas: pensar antes "e se este caso existisse desde o começo?", e dizer na resposta se ele cabe na forma de hoje. Não cabe: a mudança de forma é tarefa própria, com OK do dono; agora, só o pedido.
- Comentário: o porquê que o código não mostra, no presente e curto. A história (data, etapa, número de item, "antes era") fica no git e nos docs; citar a `D-` ou a `P-` pode. O porquê de uma proteção não se corta; repetido, fica no arquivo dono da regra.
- **Proteção não é sobra**, mesmo repetida: conferência, trava, limite, prazo, ramo de situação desconhecida, erro na subida ou `catch` com motivo, em dinheiro, estoque, segurança (rota pública, acesso, segredo) ou dado de cliente, não sai em tarefa nenhuma sem OK do dono. Parece a mais, ou há uma melhor para pôr no lugar: apontar a ele.
- Função nova exportada diz o tipo do que recebe e do que devolve; componente e hook podem deixar o retorno por conta do TypeScript.
- Não mudar objeto ou lista recebidos: `[...lista].sort()`. Exceção: o `data` dos hooks do Payload.
- Em `src/`, sem `console.log`.
