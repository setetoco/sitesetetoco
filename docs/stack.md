# Stack do projeto

Decisões de tecnologia. Não trocar nem adicionar ferramentas sem perguntar antes.

## Ferramentas

| Item do escopo | Ferramenta |
|---|---|
| 16 Base | Next.js 16 (>= 16.2.6, exigência do Payload) + TypeScript + pnpm + ESLint + Prettier |
| 16/26 Núcleo + painel admin | Payload 3 (coleções, painel, permissões) |
| 19 Visual | Tailwind 4 + shadcn/ui |
| 18 Banco + backup | Neon (Postgres) via `@payloadcms/db-postgres` |
| 18 Imagens | Cloudinary (plugin do Payload) |
| 25 Login | Auth do próprio Payload (admin e clientes) |
| 24 Carrinho e pedidos | Plugin de e-commerce do Payload |
| 30 Validação | Zod + React Hook Form (formulários da loja) via `@hookform/resolvers` |
| 30 Campos BR | `@brazilian-utils/brazilian-utils` (CPF com dígitos, CEP, celular com DDD válido) + `react-number-format` (máscara) |
| 30 Anti-robô | Cloudflare Turnstile |
| 24/27 Pagamento | Mercado Pago (Payment Brick + Status Screen Brick) |
| 27 Webhooks em dev | Túnel cloudflared |
| 14 Frete | Melhor Envio (sandbox em dev) + ViaCEP |
| 21 Busca | Plugin de busca do Payload |
| 34 SEO | Nativo do Next.js + plugin de SEO do Payload |
| E-mails | Resend (adaptador do Payload) + React Email |
| 31 Testes | Vitest + Testing Library + Playwright + @axe-core/playwright (acessibilidade nos e2e) + GitHub Actions |
| 32 Erros | Sentry |
| 37 Analytics | PostHog |

## Ferramentas do Claude Code (instalar na etapa indicada)

| Ferramenta | Para quê | Quando instalar |
|---|---|---|
| typescript-lsp (oficial) | Erros de tipo após cada edição | Já instalado (projeto) |
| Skill do Payload (oficial) | Boas práticas do Payload | Já instalado (projeto) |
| frontend-design (oficial Anthropic) | Visual coerente, sem "cara de IA" | Etapa de design system |
| baseline-ui + fixing-accessibility | Acabamento de estados, espaçamentos e acessibilidade | Ao terminar cada página da loja |
| Web Quality Skills (Addy Osmani) | Core Web Vitals, acessibilidade e SEO para Next.js | Etapas de SEO técnico e testes/performance |
| Chrome DevTools MCP | Análise de desempenho e rede no navegador | Só na etapa de performance; desligar depois |
| Motion skill (opcional) | Animações suaves | Só se a biblioteca Motion for adotada |

Antes de instalar qualquer ferramenta de terceiros: conferir origem e conteúdo.

## Não usar

- Better Auth (o Payload já faz login)
- Drizzle direto (o Payload gerencia o banco)
- TanStack Table (o painel do Payload já tem listas)
- Cloudflare R2 (pede cartão; usar Cloudinary)
- Construir à mão o que uma ferramenta acima já faz

## Dependências: idade mínima de 7 dias

- `pnpm-workspace.yaml` tem `minimumReleaseAge: 10080` (minutos = 7 dias). O pnpm só instala versão publicada há pelo menos 7 dias, inclusive dependência transitiva: versão maliciosa costuma ser retirada do registro antes disso.
- Versão nova de uma lib = a mais nova com 7+ dias (o próprio pnpm escolhe).
- Exceção só com `nome@versão` exato em `minimumReleaseAgeExclude`, com motivo e data de validade.
- Exceção atual (temporária): os 81 pacotes que já estavam no lockfile quando a regra entrou (03/11/2026), entre eles o Payload 3.92.1. **Remover a lista em 08/11/2026.** A partir de 09/11 o `test:int` falha se ela ainda existir (`tests/int/pnpm-release-age.int.spec.ts`).

## Requisitos

- Node.js `^22.23.4 || >=24.22.1`
- pnpm

## Pendências (conferir ao construir)

1. Maturidade do plugin de e-commerce do Payload e como ligar o Mercado Pago nele
2. Plugin do Cloudinary (é da comunidade)
3. Login com Google (o Payload não traz nativo)
4. Banner de cookies (LGPD)
5. WhatsApp/contato para atendimento

## Custo

- Desenvolvimento: zero (tudo local ou em plano grátis sem cartão)
- Lançamento: hospedagem (~US$ 5/mês), domínio e emissor de nota fiscal
