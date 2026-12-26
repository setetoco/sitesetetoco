# Jornadas

> Objetivo: mostrar o caminho do cliente e do dono pela loja, tela a tela. · Ler antes de: mexer numa tela ou num fluxo que atravessa telas. · Fonte de verdade de: a ordem das telas e as rotas de cada passo.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

As regras de cada tela estão em [04-frontend/telas/](../04-frontend/README.md); as de dinheiro, em [regras de negócio](regras-de-negocio.md).

## Cliente: da vitrine ao pedido

```mermaid
flowchart LR
  H["Home /"] --> C["Categoria /categoria/slug"]
  H --> B["Busca /shop?q="]
  C --> P["Produto /produto/slug"]
  B --> P
  P --> K["Carrinho /carrinho"]
  K --> E["Entrega /checkout/entrega"]
  E --> G["Pagamento /checkout/pagamento"]
  G --> F["Confirmação /checkout/confirmacao/ref"]
```

| Passo | Rota | Arquivo | O que acontece |
| --- | --- | --- | --- |
| Home | `/` | `src/app/(app)/page.tsx` | Blocos montados no painel (página `home`) e vitrine de produtos |
| Catálogo | `/shop`, `/categoria/<slug>` | `src/app/(app)/shop/page.tsx`, `src/app/(app)/categoria/[slug]/page.tsx` | Filtros, ordenação e busca (`/shop?q=`); sugestões em `/busca/sugestoes` |
| Produto | `/produto/<slug>` | `src/app/(app)/produto/[slug]/page.tsx` | Variações, fotos, preço, adicionar ao carrinho (o frete é cotado no carrinho e na entrega) |
| Carrinho | `/carrinho` (e o mini-carrinho) | `src/app/(app)/carrinho/page.tsx` | Quantidades, estoque ao vivo, cálculo do frete |
| Entrega | `/checkout/entrega` (`/checkout` redireciona) | `src/app/(app)/checkout/entrega/page.tsx` | Sem login, o bloco da conta (entrar ou criar conta, `AccountGate`); com login, contato, CPF, endereço e escolha do frete |
| Pagamento | `/checkout/pagamento` | `src/app/(app)/checkout/pagamento/page.tsx` | Pix (QR e copia e cola) ou cartão (Brick do Mercado Pago), anti-robô |
| Confirmação | `/checkout/confirmacao/<ref>` | `src/app/(app)/checkout/confirmacao/[ref]/page.tsx` | Só para a conta que comprou (sem login, pede para entrar e volta; D-0093). Estado do pagamento lido no servidor; o Pix ainda válido, para pagar dali; o código do pedido quando pago |

## Cliente: depois da compra

| Passo | Rota | Arquivo | O que acontece |
| --- | --- | --- | --- |
| Entrar e criar conta | `/login`, `/create-account` | Páginas de mesmo nome em `src/app/(app)/`; formulários em `src/components/Account/` | O cadastro confirma o e-mail por código; o carrinho de visitante vai para a conta no login ([carrinho](../03-arquitetura/fluxos/carrinho.md)) |
| Senha esquecida | `/forgot-password`, `/reset-password` | Idem | Link por e-mail e senha nova |
| Minha conta | `/account` | `src/app/(app)/(account)/account/page.tsx` | Nome, e-mail (com código) e senha (com a atual); os 3 últimos pedidos. A tela de endereços não existe até o checkout usar endereço salvo (P-1301) |
| Meus pedidos | `/orders`, `/orders/<código>` | `src/app/(app)/(account)/orders/page.tsx`, `src/app/(app)/(account)/orders/[id]/page.tsx` | Lista e tela do pedido, com a situação e o "Desistir da compra" ([pedidos](../04-frontend/telas/pedidos.md)) |
| Sair | `/logout` | `src/app/(app)/logout/page.tsx` | Sai só pelo "Sair" da loja (aberta por um link de fora, pergunta antes) e tira do aparelho [os dados da cliente](../03-arquitetura/dados-pessoais.md#no-aparelho-da-cliente) |

## Dono: painel

| Tarefa | Onde | Estado |
| --- | --- | --- |
| Cadastrar produtos, variações, fotos | `/admin`, coleções `products`, `variants`, `media` | Pronto |
| Ajustar o estoque | "Ajustar estoque" no produto e na variação; cada ajuste fica na coleção `stockMovements` | Pronto |
| Montar a home, cabeçalho, rodapé | Página `home`, globais `header` e `footer` | Pronto |
| Configurar frete e busca | Globais "Frete" (`shipping`) e "Catálogo" (`catalog`) | Pronto |
| Ver pedidos e comprar etiqueta | Coleção `orders` (entrega, frete, contato, alertas de pagamento e desistência no pedido); etiqueta no painel do Melhor Envio | A tela é a do Payload; a própria é a etapa 14 |
| Mudar o andamento e corrigir o endereço de entrega | No pedido; o resto é só para olhar, e cancelar não devolve o dinheiro (D-0100; `src/lib/order/ownerEdits.ts`) | Pronto |
| Resolver alerta de dinheiro e desistência | E-mail da loja com o que houve e o link do painel ([avisos](../03-arquitetura/fluxos/fila-e-avisos.md#aviso-ao-dono-por-e-mail)) | Pronto |
| Reembolsar | Painel do Mercado Pago, à mão | Automação na etapa 15 |
