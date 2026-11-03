# Roadmap de construção

Ordem de construção. Trabalhar só na etapa atual (a primeira sem ✅).

Etapas com pagamento, dinheiro ou segurança: rodar /code-review antes do commit.

## Fase A — Fundação
1. ✅ Brasil: R$, pt-BR, fuso (escopo 16)
2. ✅ Dados: produtos, 8 categorias, variações, estoque (escopo 7, 13, 18)
3. ✅ Imagens: Cloudinary (escopo 18)
4. ✅ Design system: tokens dos HTMLs + frontend-design (escopo 19)

## Fase B — Pagamento
5. Adaptador Mercado Pago + webhook + túnel cloudflared (escopo 27)

## Fase C — Loja
6. Home, header, footer (escopo 20) — carrossel do hero com botão de pausa (docs/design.md, Acessibilidade 9)
7. Catálogo, filtros, busca (escopo 21)
8. Página de produto (escopo 22) — variação como grupo de rádio (`radiogroup`), não `Chip` com `aria-pressed`; foto principal com `StoreImage` `productMain` + `preload`
9. Carrinho (escopo 24) — AddToCart precisa mostrar erro ao falhar (hoje falha em silêncio; usar o toast de erro); seletor de quantidade com rótulo visível (`showLabel`, Formulários 1) ou motivo escrito para usar só `aria-label` na linha do carrinho
10. Frete: Melhor Envio + ViaCEP (escopo 14) — tornar SKU, peso e medidas obrigatórios
11. Checkout completo: Bricks, Zod, Turnstile (escopo 24) — Pix e parcelas só de `src/lib/payment.ts` (mesma regra da vitrine); campos BR com `BrField`; símbolo do Pix só com o arquivo oficial do BCB e as regras de `docs/design.md` (Ícones 6)
12. E-mails de pedido: Resend + React Email (escopo 24)
13. Conta do cliente (escopo 25)

## Fase D — Backoffice
14. Admin: pedidos, estoque, clientes (escopo 26)
15. Estorno e reembolso (escopo 27)

## Fase E — Qualidade
16. Migrações do banco: trocar o ajuste automático do Payload por migrações controladas (obrigatório antes do deploy)
17. Segurança (escopo 30) — rechecar happy-dom (alertas altos) quando o Payload atualizar o richtext-lexical
18. SEO técnico (escopo 34)
19. Sentry + PostHog (escopo 32, 37)
20. Testes E2E + CI + performance (escopo 31) — investigar teste do carrinho instável só na suíte completa

## Fase F — Lançamento
21. Políticas, LGPD, trocas (escopo 11, 15)
22. Produtos reais: fotos, textos, preços — dono da loja (escopo 9, 23)
23. Domínio, hospedagem, nota fiscal — dono da loja (escopo 11, 17)
24. Checklist + compra real (escopo 39)
25. Lançamento (escopo 40)

Em paralelo (dono da loja): nome e marca (6), embalagem e envio (13).
