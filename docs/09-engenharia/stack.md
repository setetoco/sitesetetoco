# Stack

> Objetivo: as ferramentas da loja, a versão de cada uma e onde está o detalhe. · Ler antes de: adicionar, trocar ou atualizar ferramenta. · Fonte de verdade de: quais ferramentas a loja usa e em que estado estão.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

Ferramenta nova ou troca de ferramenta: proposta com motivo, alternativas e impacto num ADR em `10-decisoes/adr/`, e o OK do dono antes de mexer no código. O dono autorizou (07/12/2026) trocar, adicionar ou substituir quando for comprovadamente melhor; cada troca continua precisando do seu ADR. Os pacotes um a um estão em [dependências](dependencias.md). As ferramentas do Claude Code estão em [claude-code.md](claude-code.md).

## Ferramentas

| Área | Ferramenta | Versão instalada | Estado | Detalhe |
| --- | --- | --- | --- | --- |
| Framework | Next.js (App Router), React | 16.5.3, 19.3.1 | Em uso | [visão geral](../03-arquitetura/visao-geral.md) |
| Linguagem | TypeScript, `strict` | 6.0.3 (o máximo que o `typescript-eslint` e o `eslint-config-next` aceitam, `<6.1`; o 7 fica de fora até eles aceitarem. O `tsconfck` do `vite-tsconfig-paths` pede `^5` como par opcional e só avisa) | Em uso | `tsconfig.json` |
| Pacotes | pnpm | 12.29.0 (fixo) | Em uso | [dependências](dependencias.md) |
| Núcleo, painel e login | Payload 3 (coleções, painel, permissões, auth de admin e clientes) | 3.97.0 | Em uso | [Payload](../05-backend/payload.md) |
| Banco | Postgres pelo `@payloadcms/db-postgres`, extensão `pg_trgm` | 3.97.0 | Local no dev e nos testes; Neon na produção (D-0007) | [banco](../08-operacao/banco-e-migracoes.md) |
| Carrinho e pedidos | `@payloadcms/plugin-ecommerce`, com patch da loja | 3.97.0 | Em uso | [carrinho](../03-arquitetura/fluxos/carrinho.md), [dependências](dependencias.md) |
| Busca | `@payloadcms/plugin-search` + SQL de trigramas pelo Drizzle do adaptador (D-0002) | 3.97.0 | Em uso | [busca](../03-arquitetura/fluxos/busca.md) |
| SEO | Metadados do Next + `@payloadcms/plugin-seo` | 3.97.0 | Plugin em uso; SEO técnico na etapa 18 | [Payload](../05-backend/payload.md) |
| Formulários do CMS | `@payloadcms/plugin-form-builder` | 3.97.0 | Em uso (bloco Form do template) | [Payload](../05-backend/payload.md) |
| Fotos | Cloudinary pelo `@jhb.software/payload-cloudinary-plugin`; na loja, `next-cloudinary` dentro do `StoreImage` | 0.5.0; 7.1.1 | Em uso | [Cloudinary](../06-integracoes/cloudinary.md) |
| Visual | Tailwind 4 + shadcn/ui (Radix) | `tailwindcss` e `@tailwindcss/postcss` 4.3.5 | Em uso | [design system](../04-frontend/design-system.md) |
| Formulários da loja | React Hook Form + Zod (`@hookform/resolvers`) | 7.93.0, 4.6.7 | Em uso | [formulários](../04-frontend/formularios.md) |
| Campos do Brasil | `@brazilian-utils/brazilian-utils` (CPF, CEP, celular) + `react-number-format` (máscara) | 2.5.0, 5.4.5 | Em uso | [formulários](../04-frontend/formularios.md) |
| Pagamento | Mercado Pago, API de Orders, SDK `mercadopago` no servidor; Card Payment Brick e `security.js` pelo script oficial (sem pacote) | 3.7.0 | Em uso (D-0010, D-0013) | [Mercado Pago](../06-integracoes/mercado-pago.md) |
| Frete | Melhor Envio + ViaCEP por `fetch` direto (sem SDK) | — | Em uso | [Melhor Envio e ViaCEP](../06-integracoes/melhor-envio-e-viacep.md) |
| Anti-robô | Cloudflare Turnstile pelo script oficial e `siteverify` (sem pacote) | — | Em uso; chaves reais no lançamento | [Turnstile](../06-integracoes/turnstile.md) |
| Limite de chamadas por IP | `rate-limiter-flexible` (`RateLimiterPostgres`, tabela `rate_limits` no Postgres da loja; memória como reserva se o banco cair). Escolhido por não pedir serviço novo (Redis) e valer para vários servidores | 11.8.0 | Em uso | `src/lib/rateLimit/` |
| Datas do painel | Plugin próprio `src/plugins/adminDates.ts` (horário de São Paulo) | — | Em uso | [painel](../05-backend/painel-admin.md) |
| Testes | Vitest + Testing Library + jsdom; Playwright + `@axe-core/playwright` | 5.1.2 (jsdom 31.3.0); 1.66.0 | Em uso | [testes](../07-qualidade/testes.md) |
| Qualidade | ESLint (`eslint-config-next`), Prettier, knip | 10.17.0 (o `eslint-plugin-react`, o `-import` e o `-jsx-a11y` do `eslint-config-next` ainda não listam o 10 como par e só avisam; o Next diz que funciona, e as regras de cada um foram conferidas com violações de propósito), 3.10.3, 6.56.2 | Em uso | [guardas](../07-qualidade/guardas.md), [convenções](convencoes.md) |
| Contraste e marca | Scripts próprios `pnpm contrast` e `pnpm brand` | — | Em uso | [guardas](../07-qualidade/guardas.md), [logo](../04-frontend/logo.md) |
| Fontes | `pyftsubset` (fonttools) por `uvx`, uso único; fora do `package.json` | 4.68.0 | Usado na etapa 8 | `src/fonts/FONTES.md` |
| Webhook no dev | Túnel `cloudflared` | — | Em uso | [desenvolvimento local](../08-operacao/desenvolvimento-local.md) |
| E-mails | Resend, pela API dele, só com `fetch` (`src/lib/email.ts`) | — | Em uso: os e-mails da conta, a confirmação da desistência e os avisos ao dono (a lista está em Resend). Domínio e chave de produção no lançamento (P-1201) | [Resend](../06-integracoes/resend.md) |
| E-mails de pedido | React Email | — | Etapa 12 | [roadmap](../02-planejamento/roadmap.md) |
| CI | GitHub Actions (`.github/workflows/ci.yml` e `internet.yml`) | — | Em uso: a bateria do `check:full` em várias máquinas (`test:int` em 4, e2e em 6, perf com o build; `test:net` e `test:sandbox` à parte); a `main` só aceita commit com a "CI completa" verde (P-2001) | [testes](../07-qualidade/testes.md) |
| Atualização de dependências | Dependabot ou Renovate | — | Proposta ([ADR 0003](../10-decisoes/adr/0003-atualizacao-de-dependencias.md)) | — |
| Erros | Sentry | — | Etapa 19 | [pendências](../02-planejamento/pendencias.md) |
| Analytics | PostHog | — | Etapa 19 | [pendências](../02-planejamento/pendencias.md) |
| Hospedagem | Não escolhida | — | Etapa 23 | [lançamento](../02-planejamento/lancamento.md) |

Versões lidas de `node_modules` em 23/12/2026. Onde o `package.json` usa `^`, a instalada pode ser mais nova que a declarada.

## Não usar

| Não usar | Por quê |
| --- | --- |
| Better Auth | O Payload já faz login |
| Drizzle direto, pacote do Drizzle no `package.json` | O Payload gerencia o banco. Exceções: o SQL da busca pelo `payload.db.drizzle` do adaptador, sempre com parâmetros (D-0002), e a tabela `rate_limits`, declarada no schema do adaptador (`beforeSchemaInit`) e usada pelo `rate-limiter-flexible` com parâmetros; e, de propósito, as travas e os prazos de transação do carrinho, do estoque e da junção do login (`set local …`, `for no key update`) e as marcas de "uma vez só" na `rate_limits` |
| TanStack Table | O painel do Payload já tem listas |
| Cloudflare R2 | Pede cartão; as fotos ficam no Cloudinary |
| Construir à mão o que uma ferramenta acima já faz | — |

## Configurações que valem para a loja toda

| Configuração | Onde | Por quê |
| --- | --- | --- |
| `experimental.globalNotFound` | `next.config.ts` | O app tem duas root layouts (loja e painel); o 404 de endereço sem rota é `src/app/global-not-found.tsx` (renderizado a cada pedido, para o nonce da CSP: P-1192), com CSS e fontes próprios para o painel não carregar os da loja |
| `experimental.turbopackServerFastRefresh: false` (o `pnpm dev` mostra "⨯") | `withPayload` do `@payloadcms/next`, não o nosso `next.config.ts` | O Payload desliga de propósito ("Server fast refresh breaks HMR"; ainda assim no 3.97.0). Só o `next dev`; não mexer enquanto o Payload desligar |
| `experimental.inlineCss` | `next.config.ts` | Só no build de produção: o CSS vem dentro do HTML, e o 1º desenho no celular lento não espera o arquivo de estilos (medidas na P-1101). Custos: quem volta baixa os estilos de novo em cada página, o painel também recebe o CSS dele dentro do HTML, e a opção é experimental (rever a cada atualização do Next). O `tests/perf/not-found.prod.spec.ts` prova pelo conteúdo que o CSS da loja não entra no painel |
| `src/app/(app)/[slug]` com `force-dynamic` | `src/app/(app)/[slug]/page.tsx` | No Next 16.4, ISR + `notFound()` recarregava em laço (`tests/perf/not-found.prod.spec.ts` confere) |
| `images` | `next.config.ts`, `imagesConfig.ts` | Em produção, o otimizador só busca as fotos da loja no Cloudinary, com tetos de tamanho e de cache (P-1718) |
| `headers()` com `securityHeaders` e `poweredByHeader: false` | `next.config.ts`, `securityHeaders.ts` | Cabeçalhos de segurança em toda resposta e sem `X-Powered-By` (D-0033; [segurança](../03-arquitetura/seguranca.md), "Cabeçalhos"); `no-store` no `/checkout` ([cache](../03-arquitetura/cache.md)) |
| `distDir` | `next.config.ts`, `distDir.ts` | O e2e compila em `.next-e2e`, longe da `.next` do `pnpm dev` (P-2005; [testes](../07-qualidade/testes.md)) |
| `reactStrictMode` | `next.config.ts` | Efeitos rodam duas vezes no dev; o carrinho tem um contorno só fora de produção ([carrinho](../03-arquitetura/fluxos/carrinho.md)) |

## Custo

| Fase | Custo |
| --- | --- |
| Desenvolvimento | Zero: tudo local ou em plano grátis sem cartão |
| Lançamento | Hospedagem, banco pago, domínio e emissor de nota fiscal; e-mail e fotos conforme a cota. O valor por mês sai na P-2319, e o dono aprova antes |
