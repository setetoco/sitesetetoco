---
name: contract-first
description: Usar quando uma rota da loja ganhar uma resposta nova ou mudar um campo que a tela lê, quando nascer um estado novo de pedido ou pagamento, ou quando uma escrita em serviço de fora puder ficar sem resposta, como um reembolso.
---

# Tela e servidor falando a mesma língua

Cada resposta de rota tem **um** combinado escrito num lugar só. O servidor escreve por ele, a tela lê por ele e o teste confere a resposta de verdade contra ele.

**Quando não usar:** tudo muda no mesmo arquivo ou no mesmo commit e ninguém mais lê aquela resposta (dado lido no servidor por uma página, por exemplo). Aí um tipo comum basta. Não criar gerador, versão de API nem pasta nova.

Nomes de coleção e hook são da skill `payload`. O pagamento segue o `docs/03-arquitetura/fluxos/pedido-e-pagamento.md`, que vence.

## 1. Um tipo só por resposta

O lugar é o `contract.ts` da área: `src/lib/checkout/contract.ts` e `src/lib/shipping/contract.ts`. Ele guarda só tipos e esquemas, sem código de servidor, porque o navegador também o importa (`docs/03-arquitetura/camadas.md`).

Começar pela tela: o que ela precisa mostrar em cada caso? Escrever um tipo com **todas** as respostas, também as de recusa e de erro. Dizer o que significa um campo faltar, vir vazio ou vir `null`. Dinheiro é sempre inteiro, em centavos. Coluna do banco não é combinado.

```ts
// No contract.ts da área. O nome e os campos são de exemplo.
export type RespostaReembolso =
  | { estado: 'devolvido'; valorCentavos: number }
  | { estado: 'conferindo' } // ainda sem resposta do Mercado Pago
  | { estado: 'recusado'; motivo: string }
```

- **Servidor:** a rota declara que devolve esse tipo. Nada de campo solto acrescentado no fim.
- **Tela:** lê pela mesma forma e confere o que chegou antes de usar, porque o tipo não existe na hora em que o JSON chega. Estado desconhecido é **erro**, nunca sucesso. Um campo secundário torto sai sozinho, e o estado fica: um resumo quebrado nunca derruba um "pago". Os modelos são `readSummary` e `fetchCheckoutStatus`, em `src/components/Checkout/api.ts`.
- **Conversão forçada** (`as unknown as`) esconde o problema. Não usar.

**Mudar o combinado vem antes de mudar o código.** Primeiro o tipo, depois o servidor e a tela, no mesmo commit. O compilador mostra quem faltou, e a linha da rota em `docs/05-backend/rotas-e-api.md` muda junto.

## 2. Estado novo obriga a tratar todos os casos

Quem decide pelo estado usa um `Record` completo ou um `switch` em que o `default` só tem o `never`. Assim, criar um estado reprova o `tsc` em cada lugar que ainda não sabe dele.

```ts
switch (resposta.estado) {
  case 'devolvido':
    return textoDevolvido(resposta.valorCentavos)
  case 'conferindo':
    return TEXTO_CONFERINDO
  case 'recusado':
    return resposta.motivo
  default: {
    const faltou: never = resposta
    return faltou
  }
}
```

Na loja, o modelo é `SITUATION_LABELS`, em `src/lib/order/situation.ts`. O texto que a cliente lê precisa do OK do dono.

## 3. O teste confere a resposta real

- Chamar a rota de verdade e conferir **cada caminho**: certo, cada recusa, sem login, serviço de fora sem resposta, lista vazia.
- Resposta simulada na tela é tipada pelo combinado (`satisfies RespostaReembolso`), nunca um objeto solto. Senão o teste fica verde com um formato que o servidor não manda.
- Provar quebrando: trocar o nome de um campo só no servidor tem de reprovar.

## 4. Escrita sem resposta nunca se repete às cegas

Vale para dinheiro e para todo serviço que grava. O pedido saiu e a resposta não voltou: **pode ter dado certo**.

1. Gravar a intenção antes, com uma chave que não muda na repetição (a chave de idempotência).
2. Sem resposta: estado "conferindo". A tela espera, e nunca diz "tente de novo".
3. Perguntar ao serviço o que aconteceu, pela referência, antes de qualquer nova tentativa.
4. Repetir só com a **mesma** chave e só depois de saber que não aconteceu.
5. Não deu para saber: parar e avisar o dono.

Nenhuma repetição automática genérica em volta de uma escrita.

## Dar erro, devolver resultado ou seguir sem o bloco?

| Situação                                          | O que fazer                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| A cliente pode resolver (CEP errado, sem estoque) | Resultado previsto no combinado, com o texto                             |
| Dinheiro, com dúvida                              | Não cobra nem devolve: responder que está conferindo                     |
| Um bloco da página não carregou, e o resto vale   | `safely`, de `src/lib/safely.ts`: registra o erro limpo e a página segue |
| Defeito nosso                                     | Erro. Nunca vira lista vazia, zero ou sucesso                            |

## Serviço de fora novo

Ler [references/servico-novo.md](references/servico-novo.md) antes da primeira linha.

**Reconferir na etapa 15:** se já existe um tipo comum para a resposta do iniciar pagamento, como o Mercado Pago recebe a chave de idempotência no reembolso e as decisões da P-1507.
