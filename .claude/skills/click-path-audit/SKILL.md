---
name: click-path-audit
description: Usar depois de mudar estado compartilhado do carrinho, do checkout ou da conta, ou quando a systematic-debugging já rodou, não achou erro em nenhuma função isolada, e o botão continua sem fazer nada, volta sozinho ou deixa a tela errada. Não usar em toda mudança de tela.
---

# Seguir o clique até o fim

Acha o defeito que a leitura comum não vê: cada função funciona sozinha, mas uma desfaz a outra, e a tela termina diferente do que o botão promete.

A depuração comum pergunta se a função existe, se quebra e se devolve o tipo certo. Aqui as perguntas são outras:

- A tela final bate com o que está escrito no botão?
- Alguma chamada desfaz, calada, o que a anterior fez?
- A memória compartilhada tem um efeito que cancela a ação?

**Exemplo da loja, "Trocar CEP" na Entrega:** `changeCep` fecha o endereço com `setRevealed(false)`. Só isso não bastaria: outra linha do mesmo arquivo reabre o endereço quando o CEP já tem resposta, e o botão pareceria morto. Por isso existe a memória `changing`, que segura a reabertura. Ver `useCepAddress` em `src/components/Checkout/DeliveryForm/useCepAddress.ts` e o teste `tests/int/checkout-delivery-cep.int.spec.tsx`.

## O tamanho

Um fluxo por vez: carrinho, Entrega, Pagamento, Confirmação ou conta. Mudou uma memória compartilhada: seguir só os botões que a usam. Não abrir um agente por página. Se um segundo olhar ajudar, um só, com `model: opus` e só leitura.

## Passo 1: mapa das memórias

Antes de olhar botão, listar onde o fluxo guarda estado e o que cada ação grava **e apaga**.

| Onde a loja guarda          | Exemplos para conferir                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Memória do checkout         | `createCheckoutStore` em `src/components/Checkout/CheckoutState.tsx`: `save`, `clear`, `requestFocus`                                  |
| Ações e estoque do carrinho | `src/components/Cart/useCartActions.ts`, `src/components/Cart/useCartRemoval.ts`                                                       |
| Frete                       | `src/components/Cart/useShippingQuote.ts`, `src/components/Shipping/useShippingQuoteFor.ts`                                            |
| Conta                       | `src/providers/Auth/index.tsx`                                                                                                         |
| Outras                      | O carrinho do plugin de e-commerce, `react-hook-form`, `useState`, `useRef`, `useSyncExternalStore`, `localStorage` e `sessionStorage` |

```
MEMÓRIA: <arquivo e função>
  <ação>  → grava: {…}   apaga: {…}
APAGA O QUE NÃO É DELA:
  <ação>  → apaga <campo>, que pertence a <outra ação>
```

Sem este mapa, o defeito fica invisível.

## Passo 2: seguir cada botão

Para cada botão, campo ou envio do fluxo:

1. Achar o que ele chama (`onClick`, `onSubmit`, `onChange`).
2. Seguir cada chamada **na ordem**: o que lê, o que grava, o que apaga de lado.
3. Alguma chamada posterior desfaz uma anterior?
4. O estado final é o que o botão promete?
5. Duas respostas podem chegar em ordem trocada?
6. Repetir o clique com a tela em outros estados: com erro à vista, com um campo mudado e não enviado, com um pedido ainda em andamento.

```
BOTÃO: "<texto>" em <arquivo, componente>
  1. <chamada> → grava {…}
  2. <chamada> → apaga {…}   ← desfaz o 1
  PROMETE: <o que a cliente espera>
  ACONTECE: <o que a tela mostra>
```

### Os defeitos para procurar

| Tipo                            | Como aparece                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------- |
| 1. Uma desfaz a outra           | A 1ª chamada liga, a 2ª desliga de lado                                           |
| 2. Corrida                      | Duas respostas gravam o mesmo campo, e vale a que chegar por último               |
| 3. Valor velho                  | A função usa o valor de quando a tela foi desenhada, e não o de agora             |
| 4. Falta a ação                 | O botão diz "Salvar", mas só confere e nunca grava; ou a rota não existe mais     |
| 5. Caminho morto                | A ação está dentro de um `if` que nunca é verdade naquele momento                 |
| 6. `useEffect` que atrapalha    | O botão muda um valor, e um efeito que observa esse valor o devolve               |
| 7. Duas memórias da mesma coisa | O campo mostra um CEP, e a cotação guarda outro (o caso da P-2007)                |
| 8. Erro com dado velho          | A ação falha, e a tela continua mostrando o resultado antigo como se fosse o novo |
| 9. Mudou antes da hora          | A tela muda antes da resposta do servidor e não volta atrás quando dá erro        |

## Passo 3: relatar, sem corrigir

Terminar o fluxo antes de mexer em qualquer linha. Cada achado:

```
<Critical | Important | Minor>: "<botão>" em <arquivo, símbolo>
  Tipo: <da tabela>
  Caminho: 1. … 2. … ← aqui desfaz
  Esperado: …   Acontece: …
  Conserto sugerido: …
  Teste que falha antes: <qual, ou "ainda não provado">
```

- Sem teste que falha, é **suspeita**, e assim fica escrito.
- Achado de dinheiro, segurança ou texto para a cliente vai ao dono antes de corrigir.
- "Nada encontrado" vem com a lista dos botões seguidos e dos que ficaram de fora.

## Com as outras skills

- **Antes:** `systematic-debugging`, que acha os outros tipos de erro.
- **Cada achado:** `test-driven-development`, com o teste que falha primeiro.
- **No fim:** `verification-before-completion` e o nível do `docs/07-qualidade/pronto.md`.

Não serve para resposta errada do servidor (`systematic-debugging`), aparência (`browser-qa`) nem velocidade (`pnpm test:perf`).
