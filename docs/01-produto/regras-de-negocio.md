# Regras de negócio

> Objetivo: reunir num lugar os números e as regras comerciais da loja. · Ler antes de: mexer em preço, pagamento, estoque, frete ou pedido. · Fonte de verdade de: as regras; os números vivem no código citado em cada linha.
> Conferido contra o código em: 2026-12-29, commit c524230.

O código é a fonte dos números. Esta página diz o que cada um significa e onde ele mora; mudou o número, muda o código e esta página no mesmo commit.

## Dinheiro

| Regra | Valor hoje | Onde |
| --- | --- | --- |
| Moeda | Real (BRL), formato R$ 1.234,56 | `src/lib/locale.ts` |
| Preços | Em centavos inteiros | `withPriceValidation` em `src/fields/price.ts` |
| Publicar produto ou variação | Preço ativo, inteiro e maior que zero; rascunho pode ficar sem preço | `withPriceValidation` |
| Produto com variações | Também tem preço: é o "a partir de" quando nenhuma variação está à venda; com alguma à venda, vale a menor | `withPriceValidation`; `lowestPriceCents` em `src/lib/productPrice.ts` |
| Desconto no Pix | 5%, só nos produtos; o frete entra cheio; meio centavo arredonda para cima | `PAYMENT.pixDiscountPercent`, `pixPrice`, `orderTotals` em `src/lib/payment.ts` |
| Parcelas | Até 3x sem juros, parcela mínima R$ 5,00; a parcela mostrada é a do Mercado Pago, no centavo mais próximo (R$ 32,90 em 3x: R$ 10,97), com o total exato ao lado | `PAYMENT.maxInstallments`, `PAYMENT.minInstallmentCents`, `installmentPlan` |
| Total do pedido | Produtos + frete; total no Pix = produtos com desconto + frete | `orderTotals` |
| Validade do Pix | 60 minutos | `PAYMENT.pixExpirationMinutes` |
| Boleto | Não há (depois da 1ª venda) | [escopo](escopo.md) |

Desconto do Pix e parcelas são **provisórios**: a decisão final é antes do lançamento, com as taxas do painel do Mercado Pago (P-2406). No lançamento, o parcelamento sem juros precisa estar ligado na conta real do Mercado Pago (P-2409, bloqueio; [lançamento](../02-planejamento/lancamento.md)).

## Pagamento e pedido

1. Só Mercado Pago: Pix e cartão de crédito. Compra só quem tem conta com o e-mail confirmado (D-0036, D-0047); o visitante monta o carrinho.
2. O valor é sempre recalculado no servidor, a partir do banco. O que a tela manda nunca define o preço.
3. O pedido nasce só no servidor, ao liquidar um pagamento lido no Mercado Pago (`settlePayment` em `src/payments/mercadopago/settle.ts`). O navegador nunca confirma pagamento. A lista de quem liquida está em [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md#quem-liquida).
4. O pedido leva a foto da compra, o que a cliente viu ao pagar. Pago, o carrinho vira comprado; o que ela pôs nele depois vai para um carrinho novo da conta, para outra compra (D-0049).
5. Estoque sem reserva: a baixa é só no pagamento pago, item a item, e nunca fica negativa (D-0040). Faltou estoque num pagamento aprovado: o pedido nasce marcado "sem estoque — reembolsar" (`STOCK_ISSUE` em `src/lib/orderIssue.ts`).
6. Carrinho pago duas vezes: o segundo pedido nasce marcado "pagamento em dobro — reembolsar" (`DOUBLE_PAYMENT`), sem mexer no carrinho nem no estoque.
7. Reembolso, hoje, é feito à mão no painel do Mercado Pago (etapa 15 automatiza). Estorno ou contestação no Mercado Pago depois do pedido marca o pedido ("estornado", "estorno parcial", "contestado") e avisa o dono (D-0038); o estoque não volta sozinho. Pagamento aprovado numa tentativa cancelada, vencida ou estornada, com valor diferente, ou já devolvido em parte, não vira pedido sozinho: a tentativa é marcada, a cliente vê "Estamos conferindo seu pagamento" e o dono decide (D-0045, no Pix pago depois de cancelado). A tentativa que tinha falhado (recusada, ou não achada no Mercado Pago) e é aprovada depois vira pedido normal. Enquanto esse dinheiro sem pedido não volta, a loja não cobra de novo aquele carrinho: só o libera o reembolso do valor inteiro, confirmado no Mercado Pago, ou, na compra com um pagamento só, a contestação da cliente (D-0084, D-0086, D-0089; [dinheiro sem pedido](../03-arquitetura/fluxos/pedido-e-pagamento.md#dinheiro-sem-pedido-barra-a-cobrança-nova)). Os alertas de dinheiro que pedem ação do dono chegam por e-mail ([avisos](../03-arquitetura/fluxos/fila-e-avisos.md#aviso-ao-dono-por-e-mail)).
8. O pedido guarda o nome e o preço do item na hora da compra; as telas mostram esses dados, não o produto atual (só a foto e o link são do produto de agora). Nenhum e-mail de hoje leva item; o do pedido é da etapa 12.
9. O CPF do comprador é guardado na tentativa e no pedido; só o admin lê.
10. Cartão recusado muitas vezes pausa só o cartão, por 1 h: 3 recusas numa hora na conta, ou 10 no mesmo IP; o Pix segue (D-0057; [teto de recusas](../03-arquitetura/fluxos/pedido-e-pagamento.md#teto-de-recusas-do-cartão)).
11. A cliente desiste da compra pela própria loja, na tela do pedido, do pedido inteiro. O dono confere o prazo da lei (7 dias do recebimento) e, dentro dele, devolve o valor com o frete (P-1185; [desistência](../03-arquitetura/fluxos/pedido-e-pagamento.md#desistência-da-compra-pela-loja)).
12. No painel, o dono muda só o andamento e o endereço de entrega do pedido; a tentativa de pagamento e o carrinho são só para olhar. Cancelar o pedido não devolve o dinheiro: isso é o reembolso no Mercado Pago (D-0100; [o que o dono muda à mão](../03-arquitetura/fluxos/pedido-e-pagamento.md#o-que-o-dono-muda-à-mão)).

## Estoque e catálogo

| Regra | Onde |
| --- | --- |
| Estoque nunca negativo | `tests/int/product-model.int.spec.ts` (no cadastro) e `tests/int/mercadopago-webhook.int.spec.ts` (na venda) |
| Produto publicado precisa de foto | `tests/int/product-model.int.spec.ts` |
| Publicar exige SKU, peso e medidas do pacote já embalado: em cada variação e no produto sem variações. O peso é em gramas, em número inteiro: o painel recusa 0,35 (peso digitado em quilos), também no rascunho; as medidas aceitam vírgula | `withShippingValidation` em `src/fields/shippingData.ts`, `tests/int/shipping-data.int.spec.ts` |
| Variação tem exatamente uma opção para cada tipo de variação do produto, e nenhuma de outro tipo. A que perde uma opção depois (apagada ou na lixeira) deixa de ser vendida | `src/fields/variantOptions.ts`; `hasEveryOption` em `src/lib/product/variantLabel.ts` |
| SKU único dentro de produtos e dentro de variações (não entre os dois) | `tests/int/product-model.int.spec.ts` |
| 8 categorias iniciais; a lista do painel é a fonte de verdade | `CATEGORIES` em `src/lib/categories.ts` (só o seed e a vitrine do design system) |
| Foto: os tipos do [guia de fotos](../guia-fotos.md) e no mínimo 1200 × 900; os 1200 × 1200 do produto são orientação do guia, o servidor não cobra | `src/collections/Media.ts` |
| Carrinho com até 50 produtos diferentes (variação conta como produto); o 51º é recusado com "Seu carrinho já tem 50 produtos diferentes, o máximo permitido." A junção do login não passa do teto; o carrinho que já passou só tira e muda quantidade | `MAX_STOCK_IDS` e `CART_FULL` em `src/lib/cart/rules.ts`, `src/collections/Carts/guardCartStock.ts`, `src/collections/Carts/normalizeCartItems.ts`, `mergeLines` em `src/lib/cart/mergeGuestCart.ts`, `tests/int/cart-stock-guard.int.spec.ts` |

## Frete

| Regra | Valor hoje | Onde |
| --- | --- | --- |
| Transportadora | Correios PAC e SEDEX, cotados pelo Melhor Envio | `SHIPPING_SERVICES` em `src/lib/shipping/services.ts` |
| CEP de origem | Configurado no painel ("Frete") | `src/globals/Shipping.ts` |
| Dias para postar | 0 a 30 dias úteis, somados ao prazo do serviço | `MAX_HANDLING_DAYS` em `src/lib/shipping/services.ts`, `deliveryWindow` em `src/lib/shipping/deliveryDate.ts` |
| Prazo | Dias úteis, sem os feriados nacionais (o Carnaval incluso) nem os da origem, cidade e estado, fixos no código para Santo André (P-2422) | `brazilNationalHolidays`, `originHolidays` |
| Cotação | Só no servidor; preço e prazo do Melhor Envio, cidade pelo ViaCEP | `quoteCart` em `src/lib/shipping/quote.ts` |
| Seguro | O preço de cada produto vai como valor declarado na cotação: o frete cotado já inclui o seguro (D-0066) | `insurance_value` em `quoteMelhorEnvio`, `src/lib/shipping/melhorEnvio.ts` |
| Frete grátis | Não há (D-0066): serviço cotado a preço zero sai da lista e não é cobrado | `toQuoted` em `src/lib/shipping/melhorEnvio.ts`, `shippingForCharge` |
| Prazo aceito | De 0 a 60 dias úteis; serviço com prazo fora disso, ou com o mínimo acima do máximo, sai da lista | `MAX_DELIVERY_DAYS` em `src/lib/shipping/melhorEnvio.ts` |
| Frete que mudou até a cobrança | O servidor cota de novo ao pagar. Preço diferente do visto, prazo maior ou data de entrega mais tarde: não cobra, mostra o novo e espera a cliente confirmar (D-0103) | `shippingForCharge` em `src/lib/checkout/shippingCharge.ts` |
| Cidade e estado da entrega | São os do CEP: a tela os trava quando o CEP os traz, e o servidor os confere antes de cobrar (D-0104) | `useCepAddress` em `src/components/Checkout/DeliveryForm/useCepAddress.ts`, `shippingForCharge` |

## Conteúdo

- Conteúdo de exemplo (selo EXEMPLO) nunca aparece em produção (`isExample`, ver [glossário](../glossario.md)).
- Sem dado real, o bloco some: nada de seção vazia nem número inventado.
