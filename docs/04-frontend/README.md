# Frontend: regras da loja

> Objetivo: mapa das regras de visual, texto e acessibilidade da loja. · Ler antes de: qualquer trabalho de tela, componente ou texto para o cliente. · Fonte de verdade de: onde cada regra de design está.
> Conferido contra o código em: 2026-12-09, commit fa12fbb. Veio do antigo doc de design (fase 4); onde a migração corrigiu algo, a seção "Correções da migração" no fim diz o quê.

## Mapa das regras

As regras vieram do antigo doc de design (fase 4 da reorganização). Uma referência como "Carrinho 3" quer dizer "seção Carrinho, item 3"; a tabela diz em que arquivo está cada seção.

| Seção | Arquivo |
| --- | --- |
| Arquivos de referência | este arquivo |
| Identidade | [marca.md](marca.md) |
| Tokens, Camadas (z-index), Ícones, Nomes | [design-system.md](design-system.md) |
| Componentes | [componentes.md](componentes.md) |
| Layout | [layout.md](layout.md) |
| Catálogo e busca | [telas/catalogo-e-busca.md](telas/catalogo-e-busca.md) |
| Página de produto | [telas/produto.md](telas/produto.md) |
| Carrinho | [telas/carrinho.md](telas/carrinho.md) |
| Checkout | [telas/checkout.md](telas/checkout.md) |
| Cabeçalho e rodapé | [telas/cabecalho-e-rodape.md](telas/cabecalho-e-rodape.md) |
| Meus pedidos e o pedido | [telas/pedidos.md](telas/pedidos.md) |
| Acessibilidade (WCAG 2.2 AA) | [acessibilidade.md](acessibilidade.md) |
| Formulários | [formularios.md](formularios.md) |
| Estados e imagens, Fotos | [imagens.md](imagens.md) |
| Texto para o cliente | [texto.md](texto.md) |

Outros docs de frontend: o [guia de fotos](../guia-fotos.md) (para o dono), o [logo](logo.md), as [fontes](../../src/fonts/FONTES.md) e os [protótipos](../prototypes/).

## Arquivos de referência

- Protótipos: `docs/prototypes/` (home, categoria, produto, carrinho, checkout-entrega, checkout-pagamento)
- Tokens do app: `src/app/(app)/tokens.css` (fonte única; ponte shadcn em `globals.css`)
- Auditoria dos protótipos (histórica, da etapa 4; em conflito, valem as regras de `04-frontend/`): `docs/historico/design-audit.md`
- Logo e favicon: gerados por `pnpm brand` (`scripts/brand/generate.ts`) a partir de `src/lib/brand.ts` e dos tokens → `public/brand/` (logo claro, escuro e só o símbolo), `public/icon.svg`, `public/favicon.ico`, `public/apple-icon.png` e `src/components/brand/logoGeometry.generated.ts` (geometria que `Logo.tsx` desenha; `compact` = símbolo + nome sem slogan, para o celular: `<Logo tagline={false} />`). Não editar os gerados à mão
- Marca (nome, tagline, WhatsApp): `src/lib/brand.ts` · categorias: coleção `categories` do painel (lista inicial do seed em `src/lib/categories.ts`) · pagamento (Pix, parcelas): `src/lib/payment.ts`
- Componentes base: `src/components/ui/` (shadcn: botão, campo, rótulo, toast, ícone…) e `src/components/store/` (loja) · vitrine: `/design-system` (fora de produção; em produção responde 404), com estados, layout, camadas, ícones e fotos
- Guia de fotos para o dono: `docs/guia-fotos.md`
- Fontes: `src/fonts/` (Inter + Lora via `next/font/local`, ver `FONTES.md`)
- Gate de contraste: `pnpm contrast` (pares de uso + anel de foco; sai com erro se algo falhar; também roda no `test:int`)

## Correções da migração

Conferidas no repositório em 08/12/2026.

- "Arquivos de referência": a auditoria foi para `docs/historico/design-audit.md`, e "em conflito, vale este arquivo" (que era o antigo doc de design inteiro) virou "valem as regras de `04-frontend/`".
