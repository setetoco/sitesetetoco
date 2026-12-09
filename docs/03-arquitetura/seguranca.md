# Segurança

> Objetivo: listar o que protege a loja hoje e o que ainda falta. · Ler antes de: mexer em pagamento, login, rota, endpoint, cabeçalho, log ou variável de ambiente. · Fonte de verdade de: o mapa das proteções; cada uma tem prova no código ou num teste citado.
> Conferido contra o código em: 2026-12-09, commit cad6166.

## Segredos

| Regra | Como é garantida |
| --- | --- |
| Segredos só no arquivo de ambiente local, nunca no repositório | `.gitignore`; `.env.example` traz só os nomes (`tests/int/checkout-secrets.int.spec.ts`) |
| Nenhum segredo no navegador | Testes que seguem os imports: `tests/int/mercadopago-secrets.int.spec.ts`, `tests/int/shipping-secrets.int.spec.ts`, `tests/int/checkout-secrets.int.spec.ts` |
| Só três valores públicos vão ao navegador | A chave pública do Mercado Pago, a chave do site do Turnstile e o nome da nuvem do Cloudinary (`NEXT_PUBLIC_*`) |
| Nenhum segredo em log; erro só pelos campos seguros | `safeErrorFields` em `src/lib/safeErrorFields.ts`; mesmos testes |
| Variável faltando para a subida, com o nome e nunca o valor | Ver "Conferências na subida" em [visão geral](visao-geral.md) |
| `PAYLOAD_SECRET` vazio | O Payload não sobe ("missing secret key") |

## Dado pessoal

| Regra | Como é garantida |
| --- | --- |
| CPF, e-mail, telefone, endereço e a referência da tentativa nunca vão para log | `tests/int/checkout-secrets.int.spec.ts`; `tests/int/order-access-logs.int.spec.ts` |
| CPF só o admin lê | `contactFields` em `src/fields/checkoutData.ts` |
| CEP do cliente fora dos logs do frete | `src/lib/shipping/melhorEnvio.ts`, `src/lib/shipping/viaCep.ts` |
| Estado da compra e Confirmação mostram só primeiro nome e cidade/UF | `src/lib/checkout/status.ts` |

## Pagamento

| Proteção | Onde |
| --- | --- |
| Valor sempre do banco; o navegador não confirma | [Pedido e pagamento](fluxos/pedido-e-pagamento.md) |
| Webhook: assinatura HMAC conferida pelo SDK, `ts` dentro de 5 min e um só, pagamento lido de novo na API | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |
| Anti-robô antes de ler o carrinho e de falar com o Mercado Pago | `verifyTurnstile` em `src/lib/turnstile.ts`, chamado no `initiate` |
| Corpo do `initiate` com teto de 16 KB e limite por IP antes de ler o corpo | `guardInitiate` em `src/payments/mercadopago/initiateGuard.ts` |
| Corpo validado com Zod e tetos de tamanho por campo | `inputSchema` em `src/payments/mercadopago/initiatePayment.ts` |
| Segredo do carrinho no cabeçalho, não na URL | `cartSecretFromHeader`; patch do plugin |
| Limite de pedidos por IP (Postgres, vale para vários servidores; conexões próprias, separadas das da loja) em login (também por IP + e-mail), cadastro, "esqueci a senha", contato, carrinho, busca (sugestões e a página `/shop?q=`), estoque, frete, checkout, pagamento e toda escrita na `/api` | `src/lib/rateLimit/`, `src/lib/http/apiGuard.ts`; testes `rate-limit`, `auth-limits`, `route-limits`, `api-guard`, `catalog-page` |
| Teto de corpo em toda escrita na `/api` (1 MB; 10 MB só no upload das fotos), antes de o Payload ler; o `initiate` segue para o guarda dele (menos com cabeçalho de troca de método, que o Payload transforma em `GET` e lê antes); o webhook do Mercado Pago fora do limite geral | `withApiGuard` em `src/lib/http/apiGuard.ts` |
| IP do cliente do cabeçalho da hospedagem (`TRUSTED_IP_HEADER`, obrigatório em produção: sem ele o app nem sobe, porque o `x-forwarded-for` sem proxy vem do cliente); IPv4 escrito como IPv6 volta a IPv4; IPv6 contado por bloco /64 | `src/lib/rateLimit/clientIp.ts` |
| Conta não trava por senha errada (qualquer um travaria a conta de outra); o limite por IP + e-mail faz esse papel | `maxLoginAttempts: 0` em `src/collections/Users/index.ts` |
| Senha mínima no servidor: 15 caracteres no painel, 8 na conta da cliente, até 64, sem senha comum (lista de 2 mil) nem o próprio e-mail; no cadastro, na troca e na nova senha do "esqueci a senha" (token que não existe ou venceu: só a recusa do Payload, sem a regra, que contaria se o token vale e se é de admin). Senha recusada não gasta o limite de cadastros do IP (a regra vem antes dele). Senha antiga não é conferida (só a que é definida) | `src/lib/auth/passwordPolicy.ts`, `enforcePasswordPolicy` em `src/collections/Users/hooks/`; testes `password-policy`, `password-policy-api` e `auth-limits` |
| Cookie de login com `Secure` em produção | `auth.cookies` em `src/collections/Users/index.ts` |
| Cookie de login só vale vindo da própria loja (lista `csrf` com o `serverURL`); link do "esqueci a senha" absoluto | `serverURL` em `src/payload.config.ts` |
| "Acompanhar pedido" com limite por IP (cada envio manda e-mail à cliente) | `sendOrderAccessEmail` em `src/lib/orders/sendOrderAccessEmail.ts` |
| GraphQL desligada | `graphQL.disable` em `src/payload.config.ts` |
| Versões (rascunho e histórico) e travas de edição do painel só do admin | `readVersions` em páginas, produtos e variações; `src/access/adminOnlyDocumentLocks.ts` |
| Dono e data da compra do carrinho só pelo servidor | `src/fields/cartServerFields.ts` |

## Acesso

Ver [controle de acesso](controle-de-acesso.md). Rotas internas:

| Rota | Guarda |
| --- | --- |
| `POST /next/seed` | 403 em produção; fora dela, só admin logado |
| `GET /next/preview` | `PREVIEW_SECRET` e admin logado |

## Cabeçalhos

| Proteção | Onde |
| --- | --- |
| Em toda resposta (loja, painel, API, 404): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN` (a prévia ao vivo do painel abre a loja num iframe), `Permissions-Policy` sem câmera, microfone, localização e tópicos de anúncio | `securityHeaders.ts`, ligado no `next.config.ts`; testes `tests/int/security-headers.int.spec.ts` e `tests/perf/security-headers.prod.spec.ts` |
| Exceção: os redirecionamentos do `redirects.ts` (`/home`, `/products/:slug`, o do Internet Explorer) saem sem esses cabeçalhos, porque o Next não aplica o `headers()` a eles. A resposta não tem corpo, e o HSTS chega pelas outras respostas | `redirects.ts`; teste `tests/perf/security-headers.prod.spec.ts` |
| HSTS (2 anos) só no build de produção, sem `includeSubDomains` nem `preload` até o domínio estar decidido | `securityHeaders.ts` |
| Sem `X-Powered-By` (o Payload mandaria `Next.js, Payload`) | `poweredByHeader` no `next.config.ts` |

## Dependências

| Regra | Onde |
| --- | --- |
| Pacote novo só com 7 dias de publicado | `minimumReleaseAge` em `pnpm-workspace.yaml`; teste `tests/int/pnpm-release-age.int.spec.ts` |
| Patch no plugin de e-commerce registrado | `patches/@payloadcms__plugin-ecommerce@3.94.2.patch` |

## O que falta

| Lacuna | Pendência |
| --- | --- |
| Cabeçalho do IP da hospedagem (`TRUSTED_IP_HEADER`) a definir no lançamento (sem ele, a produção nem sobe); os números do limite a conferir com tráfego real (muitos clientes atrás do mesmo IP da operadora) | P-1701 |
| CSP (camada do checkout) e o fim do HSTS sem subdomínios | P-1704 |
| 2 etapas no admin | P-1705 |
| Cadastro diz se o e-mail já existe (resposta igual para todos depende do envio de e-mail) | P-1201 |
| `deviceId` aceito só por tamanho | P-1709 |
| Token do pedido na URL | P-1314 |
| Backup do banco e `/security-review` antes do lançamento | P-1706 |

Todas em [pendências](../02-planejamento/pendencias.md).
