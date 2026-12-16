# Jornadas

> Objetivo: mostrar o caminho do cliente e do dono pela loja, tela a tela. · Ler antes de: mexer numa tela ou num fluxo que atravessa telas. · Fonte de verdade de: a ordem das telas e as rotas de cada passo.
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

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
| Entrega | `/checkout/entrega` (`/checkout` redireciona) | `src/app/(app)/checkout/entrega/page.tsx` | Sem login, o bloco da conta (entrar ou criar conta, passo 3.6.3); com login, contato, CPF, endereço e escolha do frete |
| Pagamento | `/checkout/pagamento` | `src/app/(app)/checkout/pagamento/page.tsx` | Pix (QR e copia e cola) ou cartão (Brick do Mercado Pago), anti-robô |
| Confirmação | `/checkout/confirmacao/<ref>` | `src/app/(app)/checkout/confirmacao/[ref]/page.tsx` | Estado do pagamento lido no servidor; número do pedido quando pago |

## Cliente: depois da compra

| Passo | Rota | Arquivo | Estado |
| --- | --- | --- | --- |
| Conta | `/login`, `/create-account`, `/forgot-password`, `/reset-password`, `/account`, `/account/addresses`, `/orders`, `/logout` | `src/app/(app)/(account)/` e pastas de mesmo nome; formulários em `src/components/Account/` | Entrar, criar conta (com o código do e-mail), esqueci a senha e nova senha refeitas no passo 3.6.1 do checkout; os dados de Minha conta (nome, e-mail pelo código, senha com a atual) no 3.6.2; sair (`/logout`) tira do aparelho o carrinho, os dados do checkout da aba e o CEP do frete no 3.6.4; textos aprovados pelo dono, menu da conta em português e sair só por clique (o "Sair" do menu, ou o botão da /logout aberta por link) no 3.6.5 (D-0052); anti-robô invisível no criar conta, no "Reenviar código" e no esqueci a senha (parte 6, decisão 7); o resto (pedidos, endereços) é do template, refeito na etapa 13 |

## Dono: painel

| Tarefa | Onde | Estado |
| --- | --- | --- |
| Cadastrar produtos, variações, fotos | `/admin`, coleções `products`, `variants`, `media` | Pronto (etapas 2, 3, 8) |
| Montar a home, cabeçalho, rodapé | Página `home`, globais `header` e `footer` | Pronto (etapa 6) |
| Configurar frete e busca | Globais "Frete" (`shipping`) e "Catálogo" (`catalog`) | Pronto (etapas 7, 10) |
| Ver pedidos e comprar etiqueta | Coleção `orders`; etiqueta no painel do Melhor Envio | Tela de pedidos na etapa 14 |
| Reembolsar | Painel do Mercado Pago, à mão | Automação na etapa 15 |
