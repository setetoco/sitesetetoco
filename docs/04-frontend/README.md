# Frontend: regras da loja

> Objetivo: mapa das regras de visual, texto e acessibilidade da loja. · Ler antes de: qualquer trabalho de tela, componente ou texto para o cliente. · Fonte de verdade de: onde cada regra de design está.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Mapa das regras

Uma referência como "Formulários 4" quer dizer "seção Formulários, item 4"; a tabela diz em que arquivo está cada seção. No carrinho e no checkout, o número é um título: "Carrinho 3" é `### Carrinho 3: …`, e "Checkout 9" é `### Checkout 9: …`.

| Seção | Arquivo |
| --- | --- |
| Arquivos de referência | este arquivo |
| Identidade | [marca.md](marca.md) |
| Tokens, Camadas (z-index), Ícones, Nomes | [design-system.md](design-system.md) |
| Componentes | [componentes.md](componentes.md) |
| Layout | [layout.md](layout.md) |
| Home | [telas/home.md](telas/home.md) |
| Catálogo e busca | [telas/catalogo-e-busca.md](telas/catalogo-e-busca.md) |
| Página de produto | [telas/produto.md](telas/produto.md) |
| Carrinho 1 a 13 | [telas/carrinho.md](telas/carrinho.md) |
| Checkout 1 a 6, 10 e 14 | [telas/checkout.md](telas/checkout.md) |
| Checkout 7 e 8 (Entrega) | [telas/checkout-entrega.md](telas/checkout-entrega.md) |
| Checkout 9 (Pagamento) | [telas/checkout-pagamento.md](telas/checkout-pagamento.md) |
| Checkout 11 a 13 (Confirmação) | [telas/checkout-confirmacao.md](telas/checkout-confirmacao.md) |
| Cabeçalho e rodapé | [telas/cabecalho-e-rodape.md](telas/cabecalho-e-rodape.md) |
| Telas da conta, Meus pedidos e o pedido | [telas/pedidos.md](telas/pedidos.md) |
| Páginas do painel, contato, não encontrada e erro | [telas/paginas-e-erros.md](telas/paginas-e-erros.md) |
| Acessibilidade (WCAG 2.2 AA) | [acessibilidade.md](acessibilidade.md) |
| Navegadores antigos (Safari de antes do 16.4) | [navegadores-antigos.md](navegadores-antigos.md) |
| Formulários | [formularios.md](formularios.md) |
| Estados e imagens, Fotos | [imagens.md](imagens.md) |
| Texto para o cliente | [texto.md](texto.md) |

Outros docs de frontend: o [guia de fotos](../guia-fotos.md) (para o dono), o [logo](logo.md), as [fontes](../../src/fonts/FONTES.md) e os [protótipos](../prototypes/).

## Arquivos de referência

- Protótipos: `docs/prototypes/` (home, categoria, produto, carrinho, checkout-entrega, checkout-pagamento). São o desenho de partida, antigo: **vale o doc da tela; se o código divergir dele, apontar**. Dado, preço e texto deles nunca vão para a loja
- Tokens do app: `src/app/(app)/tokens.css` (fonte única; ponte shadcn em `globals.css`)
- Auditoria dos protótipos (histórica; em conflito, valem as regras de `04-frontend/`): `docs/historico/design-audit.md`
- Logo e favicon: gerados por `pnpm brand` ([logo](logo.md)); `Logo.tsx` desenha a geometria gerada, e no celular, no rodapé e no topo do checkout vai sem slogan (`<Logo tagline={false} />`, símbolo + nome). Não editar os gerados à mão
- Marca (nome, tagline, WhatsApp): `src/lib/brand.ts` · categorias: coleção `categories` do painel (lista inicial do seed em `src/lib/categories.ts`) · pagamento (Pix, parcelas): `src/lib/payment.ts`
- Componentes base: `src/components/ui/` (shadcn: botão, campo, rótulo, toast, ícone…) e `src/components/store/` (loja) · vitrine: `/design-system` (fora de produção; em produção responde 404), com estados, layout, camadas, ícones e fotos
- Guia de fotos para o dono: `docs/guia-fotos.md`
- Fontes: `src/fonts/` (Inter + Lora via `next/font/local`, ver `FONTES.md`)
- Gate de contraste: `pnpm contrast` (pares de uso + anel de foco; sai com erro se algo falhar; também roda no `test:int`)
