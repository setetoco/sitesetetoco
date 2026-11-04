# Roadmap de construção

Ordem de construção. Trabalhar só na etapa atual (a primeira sem ✅).

Etapas com pagamento, dinheiro ou segurança: rodar /code-review antes do commit.

## Fase A — Fundação
1. ✅ Brasil: R$, pt-BR, fuso (escopo 16) — fuso (04/11/2026): o painel mostra toda data no horário de São Paulo, não no do navegador: "Publicado em" com fuso fixo (`timezone` do campo, campo de fuso virtual, sem coluna no banco) e o plugin `src/plugins/adminDates.ts` formata as células de data das listas e os "Criado em / Atualizado em" de todas as coleções (inclusive pedidos e transações do e-commerce), vigiado por `tests/int/admin-dates.int.spec.tsx`, `published-on.int.spec.ts` e o e2e `admin-locale` (depende de classes internas do Payload: `doc-controls__meta`; conferir ao atualizar o Payload); painel em pt-BR vigiado por `tests/int/admin-pt-br.int.spec.ts` (rótulos, grupos, abas e opções das coleções e globais do projeto); texto de plugin que a configuração não alcança está em `PLUGIN_TEXT` do teste e é traduzido na etapa 14
2. ✅ Dados: produtos, 8 categorias, variações, estoque (escopo 7, 13, 18) — regras do modelo vigiadas por `tests/int/product-model.int.spec.ts` (slug em pt-BR, SKU único por coleção, estoque ≥ 0, publicado só com foto e preço inteiro > 0, variação com uma opção por tipo); a coleção `categories` do painel é a fonte de verdade (a lista em `src/lib/categories.ts` é só o seed)
3. ✅ Imagens: Cloudinary (escopo 18) — pasta por ambiente (`CLOUDINARY_FOLDER` = dev | test | prod, validada na subida em `src/lib/cloudinaryEnv.ts`), CDN direto (`disablePayloadAccessControl`), foto da loja por `StoreImage` + `src/lib/imageUsages.ts` (o `CartModal` e o `components/Media` do exemplo ainda usam `next/image`: saem nas etapas 9 e 8); regras de `src/collections/Media.ts` vigiadas por `tests/int/media-rules.int.spec.ts` (só JPEG/PNG/WebP, mínimo 1200 × 900, nome repetido com outra extensão recusado, foto em uso não pode ser apagada); envio real e transformação provados em `test:net`
4. ✅ Design system: tokens dos HTMLs + frontend-design (escopo 19) — tokens só em `src/app/(app)/tokens.css`, vigiados por `tests/int/no-hardcoded-color`, `no-loose-scale`, `z-index-tokens` e `breakpoints` (pastas de `tests/helpers/guarded.ts`), `design-tokens` (4 raios, ΔE < 3, nomes por papel) e `cn` (namespaces em `tokenScales.ts`); contraste e anel de foco por `pnpm contrast` (`scripts/contrast/*.test.ts`, também no `test:int`) e `shadcn-bridge`; marca por `brand-assets`, `brand-logo` e `brand`; componentes por `button`, `icon`, `price`, `payment`, `store-components`, `store-image`, `base-controls`, `br-fields`, `toast` e `carousel-motion`; `/design-system` no e2e: axe WCAG 2.2 AA no `#conteudo` em 1440 e 320 px (cabeçalho e rodapé na etapa 6), 320 px sem rolagem, toque ≥ 44 px, snapshots, fontes locais, favicon, tema único e container (`design-system`, `design-system-visual`, `fonts`, `favicon`, `single-theme`, `container`)

## Fase B — Pagamento
5. ✅ Adaptador Mercado Pago + webhook + túnel cloudflared (escopo 27) — fechada em 04/11/2026: adaptador próprio em `src/payments/mercadopago/` (API de Payments), pedido nasce só no webhook assinado e idempotente, estoque nunca negativo, ponta a ponta no sandbox (`test:net`) e webhook real pelo túnel; `/mp-review` e `/code-review` sem bloqueio
   - Sem tela de checkout nesta etapa (a tela nova é a etapa 11). Pagamento testado ponta a ponta no **sandbox do Mercado Pago**, num teste de integração do `test:net` (testes que usam a internet; os de Cloudinary e mídia também vão para ele): cria o pedido pelo adaptador, paga com cartão de teste, o webhook confirma e o pedido fica pago. Pagamento recusado também é testado.
   - Sai o Stripe inteiro (lista em "Sobras do exemplo"), inclusive os e2e de checkout de `tests/e2e/frontend.e2e.spec.ts`; e2e de checkout voltam na etapa 11, com a tela nova.
   - Decisões do dono (03/11/2026): Pix (5% de desconto, código vale 1 h) e cartão (até 3x sem juros). Desconto e parcelas continuam **PROVISÓRIOS** em `docs/design.md` (Componentes 11) e `src/lib/payment.ts`: decisão final antes do lançamento (escopo 9, etapa 24), com as taxas do painel. Boleto: depois da 1ª venda.
   - O pedido nasce só no webhook (`src/payments/mercadopago/settle.ts`), com os itens do retrato guardado na transação; a transação pendente aparece no admin com o ID do pagamento. Reabrir o Pix pendente enquanto válido: etapa 11. Estoque zerado entre o pagamento e o webhook: o pedido nasce com `stockIssue` "sem estoque — reembolsar" e alerta no admin; estorno automático: etapa 15.
   - Plano e desvios registrados: `docs/superpowers/plans/2026-11-03-pagamento-mercado-pago.md`.

## Fase C — Loja
6. Home, header, footer (escopo 20) — carrossel do hero com botão de pausa (docs/design.md, Acessibilidade 9)
   - Cabeçalho e rodapé com o `Logo` da marca (`src/components/brand/Logo.tsx`) no lugar do logo do Payload (`components/icons/logo.tsx`).
   - Páginas `error.tsx` e `not-found.tsx` do exemplo (inglês, sem token) refeitas com `EmptyState`; entram nas pastas de `tests/helpers/guarded.ts`.
   - axe passa a valer na página inteira, não só no `#conteudo` (`tests/e2e/design-system.e2e.spec.ts`): hoje cabeçalho e rodapé do exemplo reprovam contraste, alvo de toque e nome de botão (`docs/design-audit.md`).
   - Bloco Banner do CMS (`src/blocks/Banner`) refeito com tokens: sai a exceção `bg-*/30` de `tests/int/no-hardcoded-color.int.spec.ts`.
7. Catálogo, filtros, busca (escopo 21)
   - Grade com `ProductCard` e `Skeleton` da loja: saem `ProductGridItem`, `Grid/tile`, `Grid/Label`, `shop/loading.tsx` e `LoadingSpinner` do exemplo.
   - Nome do produto no card não pode sumir com espaçamento de texto ampliado (WCAG 1.4.12): hoje o `line-clamp-2` corta o nome.
   - Ordenação em português (`src/lib/constants.ts`).
8. Página de produto (escopo 22) — variação como grupo de rádio (`radiogroup`), não `Chip` com `aria-pressed`; foto principal com `StoreImage` `productMain` + `preload`
   - Saem `components/Media` (foto pelo `StoreImage`) e `StockIndicator` (selo pelo `Badge`).
   - Sai `relatedProducts` do modelo e do seed: é cross-sell (escopo 10, depois da 1ª venda).
   - Com `components/Media` saem `src/cssVariables.js` (só ele usa), o `localPattern` `/api/media/file/**` do `next.config.ts` e o demo de falha da vitrine passa a usar uma URL local inexistente em `/design-system/`.
9. Carrinho (escopo 24) — saem `EditItemQuantityButton` e `DeleteItemButton` do exemplo (quantidade pelo `QuantitySelector`). AddToCart precisa mostrar erro ao falhar (hoje falha em silêncio; usar o toast de erro); seletor de quantidade já nasce com rótulo visível (Formulários 1); na linha do carrinho, `showLabel={false}` só com motivo escrito
10. Frete: Melhor Envio + ViaCEP (escopo 14) — tornar SKU, peso e medidas obrigatórios
11. Checkout completo: Bricks, Zod, Turnstile (escopo 24) — Pix e parcelas só de `src/lib/payment.ts` (mesma regra da vitrine); campos BR com `BrField`; símbolo do Pix só com o arquivo oficial do BCB e as regras de `docs/design.md` (Ícones 6); reabrir o Pix pendente enquanto válido (transação `pending` da etapa 5); o Brick lê `error` do corpo do `initiatePayment` (ver `docs/stack.md`, Pendências 1); endereço de entrega: o `initiatePayment` recebe `shippingAddress` mas a transação não o guarda (a transação do plugin só tem `billingAddress`; o pedido, só `shippingAddress`): criar o campo na transação, gravar no `initiatePayment` e copiar para o pedido no webhook (`settle.ts`)
   - e2e de checkout de volta (saíram na etapa 5 com o Stripe), agora com Bricks no sandbox.
   - Campos pelo `Field` da loja: saem `forms/FormItem`, `forms/FormError` e `components/Message` do exemplo.
12. E-mails de pedido: Resend + React Email (escopo 24)
13. Conta do cliente (escopo 25)
   - Última página do exemplo refeita. Depois dela: saem as variantes `default`, `outline`, `ghost`, `nav` e os tamanhos `default`/`clear` do `ui/button.tsx`, e os namespaces padrão do Tailwind são desligados em `tokens.css` (só tokens da loja); `tests/helpers/guarded.ts` passa a vigiar todo o `src/`.

## Fase D — Backoffice
14. Admin: pedidos, estoque, clientes (escopo 26) — estoque × rascunhos (achado do `/code-review`, 04/11/2026): a baixa de estoque do webhook (`settle.ts`, `payload.db.updateOne` atômico, igual ao `confirmOrder` do plugin) só muda a tabela principal de `products`/`variants`; a lista do painel lê os rascunhos (`draft: true`) e mostra o estoque de antes da venda, e publicar um rascunho pendente ou restaurar uma versão devolve o estoque vendido (a loja não vende negativo: o webhook recusa, e o pedido nasce "sem estoque — reembolsar"). Decidir: estoque fora das versões (campo não versionado/coleção própria) ou sincronizar a versão mais recente após a baixa; fechar como `expired` a transação do Mercado Pago `pending` sem `paymentId` mais velha que `PAYMENT.pixExpirationMinutes` (a rede caiu antes de o MP receber o pedido; nenhum webhook virá e o dono veria "Pendente" sem ID para sempre); traduzir os textos de plugin listados em `PLUGIN_TEXT` (`tests/int/admin-pt-br.int.spec.ts`: e-commerce, SEO e formulários) por override de coleção; campo de preço do plugin só aceita ponto decimal ("19,90" não funciona) — trocar o componente ou documentar para o dono; mensagens de validação do plugin (opções da variação) ainda em inglês
15. Estorno e reembolso (escopo 27) — inclui o pedido pago sem estoque (`stockIssue`, etapa 5), hoje reembolsado à mão

## Fase E — Qualidade
16. Migrações do banco: trocar o ajuste automático do Payload por migrações controladas (obrigatório antes do deploy)
17. Segurança (escopo 30) — rechecar happy-dom (alertas altos) quando o Payload atualizar o richtext-lexical
18. SEO técnico (escopo 34) — dados estruturados do produto (JSON-LD em `products/[slug]/page.tsx`) com o preço vindo de `src/lib/locale.ts`, sem conta própria de centavos
19. Sentry + PostHog (escopo 32, 37)
20. Testes E2E + CI + performance (escopo 31) — teste instável já reprova a suíte (`failOnFlakyTests` em `playwright.config.ts`): se o do carrinho, instável só na suíte completa, voltar, corrigir a causa na hora, sem esperar esta etapa; `test:int` instável (03/11/2026): 2 vezes suítes inteiras falharam no `beforeAll` com testes pulados — `tests/net/product-data.net.spec.ts`, hoje no `test:net` (6 pulados; `getPayload` + seed, que sobe imagens ao Cloudinary) e, na 2ª, também `tests/int/api.int.spec.ts` (1 pulado; `getPayload` com o tempo limite padrão de 10 s). A mensagem de erro não foi guardada. Não reproduziu em 8 tentativas: 5× build + `test:int` seguidos, 1× após 7 min com o banco de teste parado (descarta o Neon "dormindo"), 1× após e2e + build (a sequência da 2ª falha), 1× isolada. Suspeita restante: falha passageira de rede (Neon ou Cloudinary). Próximo passo: na CI, guardar o log completo do Vitest (artefato) para ter a mensagem quando acontecer de novo

## Fase F — Lançamento
21. Políticas, LGPD, trocas (escopo 11, 15)
22. Produtos reais: fotos, textos, preços — dono da loja (escopo 9, 23) — substituem as imagens provisórias do seed (`src/endpoints/seed/*.png`, alt marcado como provisório)
23. Domínio, hospedagem, nota fiscal — dono da loja (escopo 11, 17)
24. Checklist + compra real (escopo 39) — `pnpm check:launch` sai 0 (sem sobra do exemplo; ver abaixo)
25. Lançamento (escopo 40)

Em paralelo (dono da loja): nome e marca (6), embalagem e envio (13).

### Sobras do exemplo do Payload (remover antes do lançamento)

`pnpm check:launch` (`scripts/launch/`) reprova enquanto houver alguma. Fica fora do `test:int` de propósito (hoje reprova: 263 sobras em 04/11/2026, já sem o Stripe; eram 411 em 03/11/2026, antes de o Stripe sair e de o painel ser traduzido). Ele varre `src/`, `tests/`, `public/`, os arquivos de configuração da raiz (inclusive o `.env.example`) e o `.env`; o que existe só no banco (menus e páginas cadastrados no painel) é conferido à mão no item 24.

- **Stripe:** saiu na etapa 5 (04/11/2026), categoria zerada no `check:launch` (pacotes, adaptador, telas de checkout, seed, e2e, `knip.json`, variáveis `STRIPE_*`). O detector continua vigiando a palavra.
- **Marca do Payload:** rodapé ("Crafted by Payload" + link), logo do Payload (`src/components/icons/logo.tsx`, usado no cabeçalho e no rodapé), imagem OG em `src/utilities/mergeOpenGraph.ts` e textos em `generateMeta.ts`, links para payloadcms.com e para o GitHub do exemplo (seed, checkout), remetente `demo@payloadcms.com` do formulário de contato, `description` do `package.json` ("Ecommerce template for Payload"), `README.md` do exemplo, `COMPANY_NAME` ("Payload Inc."), `SITE_NAME`, `TWITTER_CREATOR` e `TWITTER_SITE` do exemplo no `.env`.
- **Fora do Brasil:** "Designed in Michigan" no rodapé, lista de estados americanos em `src/blocks/Form/State/options.ts`, USD no README. O detector também acusa `London` e `country: 'XX'` diferente de BR (o endereço inglês do seed já saiu).
- **Banco do exemplo:** `mongodb` no README (a loja usa Postgres; o `.env.example` já mostra Postgres).
- **Navegação do exemplo** (seed e páginas): itens "Home", "Shop", "Account" no cabeçalho; "Admin", "Find my order", "Source Code" e "Payload" no rodapé; página "Find my order".
- **Textos em inglês** (206 em 51 arquivos): `scripts/launch/english.ts` lê o código com o parser do TypeScript e acusa texto de tela (JSX, `title`/`label`/`placeholder`/`aria-label`/`alt`/`description`/`message`, `new Error`, `toast`) com palavra que só existe em inglês. Exceção na própria linha, com motivo obrigatório e só para texto em inglês (termo que fica em inglês de propósito): `// check-launch-ok: <motivo>`. Sem motivo, a linha reprova; Stripe, marca do Payload, fora do Brasil, banco do exemplo e navegação do exemplo nunca têm exceção. Inclui conta, pedidos, login, criar conta, esqueci a senha, carrinho (`CartModal`, `AddToCart`), menu do celular, busca, ordenação ("Sort by"), produto (estoque, variações, relacionados), checkout, endereços, erros (`not-found`, `error`), formulários (`blocks/Form`), "All rights reserved." no rodapé. Boas-vindas do painel (`BeforeLogin`, `BeforeDashboard`, botão de dados de exemplo) já estão em pt-BR, vigiadas por `tests/int/admin-welcome.int.spec.ts`; o botão de dados de exemplo só aparece fora de produção. As páginas da loja são refeitas nas etapas 6 a 13; o que sobrar depois disso, traduzir.
