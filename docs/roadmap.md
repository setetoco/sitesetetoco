# Roadmap de construção

Ordem de construção. Trabalhar só na etapa atual (a primeira sem ✅).

## Fase A — Fundação
1. ✅ Brasil: R$, pt-BR, fuso (escopo 16)
2. ✅ Dados: produtos, 8 categorias, variações, estoque (escopo 7, 13, 18)
3. Imagens: Cloudinary (escopo 18)
4. Design system: tokens dos HTMLs + frontend-design (escopo 19)

## Fase B — Pagamento
5. Adaptador Mercado Pago + webhook + túnel cloudflared (escopo 27)

## Fase C — Loja
6. Home, header, footer (escopo 20)
7. Catálogo, filtros, busca (escopo 21)
8. Página de produto (escopo 22)
9. Carrinho (escopo 24)
10. Frete: Melhor Envio + ViaCEP (escopo 14) — tornar SKU, peso e medidas obrigatórios
11. Checkout completo: Bricks, Zod, Turnstile (escopo 24)
12. E-mails de pedido: Resend + React Email (escopo 24)
13. Conta do cliente (escopo 25)

## Fase D — Backoffice
14. Admin: pedidos, estoque, clientes (escopo 26)
15. Estorno e reembolso (escopo 27)

## Fase E — Qualidade
16. Segurança (escopo 30)
17. SEO técnico (escopo 34)
18. Sentry + PostHog (escopo 32, 37)
19. Testes E2E + CI + performance (escopo 31)

## Fase F — Lançamento
20. Políticas, LGPD, trocas (escopo 11, 15)
21. Produtos reais: fotos, textos, preços — dono da loja (escopo 9, 23)
22. Domínio, hospedagem, nota fiscal — dono da loja (escopo 11, 17)
23. Checklist + compra real (escopo 39)
24. Lançamento (escopo 40)

Em paralelo (dono da loja): nome e marca (6), embalagem e envio (13).
