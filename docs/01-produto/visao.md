# Visão da loja

> Objetivo: dizer o que a loja é, para quem, e o que ela nunca faz. · Ler antes de: qualquer tarefa nova. · Fonte de verdade de: o propósito e os limites da loja.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

## O que é

Loja virtual de artigos religiosos de Umbanda e Candomblé, com estoque físico próprio. Vende só no Brasil, em reais, com textos em português do Brasil.

| Dado | Valor | Onde |
| --- | --- | --- |
| Nome | Loja 7 Toco (curto: 7 Toco) | `brand` em `src/lib/brand.ts` |
| Slogan | "artigos de umbanda" | `brand.tagline` |
| Posicionamento | "Confiança e clareza para a sua prática de Umbanda." | `brand.positioning` |
| Nome na fatura do cartão | LOJA 7 TOCO | `brand.statementDescriptor` |
| Estado | Em construção, ainda não está no ar | [roadmap](../02-planejamento/roadmap.md) |

## Para quem

Praticantes de Umbanda e Candomblé que compram pela internet artigos para a sua prática. A loja orienta a compra, nunca a fé: dúvida de prática espiritual é com quem orienta o cliente.

## Promessas ao cliente

1. Preço sempre à vista; frete e prazo podem ser calculados no carrinho, só com o CEP, antes de qualquer dado pessoal.
2. Nenhum número, avaliação, selo ou escassez inventados.
3. Descrever o que o produto é (material, tamanho, uso prático, origem), nunca o que ele "faz" espiritualmente.
4. Discrição: confirmação e e-mail não detalham conteúdo religioso além do necessário.
5. Respeito a todas as linhas, sem hierarquia entre direita e esquerda.

As regras completas de visual e de texto estão em [marca](../04-frontend/marca.md) e [texto para o cliente](../04-frontend/texto.md).

## O que a loja nunca faz

- Vender fora do Brasil ou em outra moeda.
- Confirmar pagamento pelo navegador: só o servidor, lendo o Mercado Pago ([regras de negócio](regras-de-negocio.md)).
- Usar urgência, contagem regressiva ou medo para vender.
- Construir o que está fora da [1ª venda](escopo.md).
