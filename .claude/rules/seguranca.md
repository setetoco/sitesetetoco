---
paths:
  - 'src/app/**/route.ts'
  - 'src/access/**'
  - 'src/collections/Users/**'
  - 'src/collections/Products/stockEndpoints.ts'
  - 'src/lib/auth/**'
  - 'src/lib/rateLimit/**'
  - 'src/lib/http/**'
  - 'src/lib/order/**'
  - 'src/lib/shipping/**'
  - 'src/lib/cart/**'
  - 'src/lib/startup/**'
  - 'src/lib/forms/contactGuard.ts'
  - 'src/lib/turnstile.ts'
  - 'src/lib/humanCheck.ts'
  - 'src/lib/csp.ts'
  - 'src/proxy.ts'
  - 'src/instrumentation*.ts'
  - 'securityHeaders.ts'
  - 'next.config.ts'
  - 'imagesConfig.ts'
  - 'redirects.ts'
  - 'src/payload.config.ts'
  - 'src/lib/safeErrorFields.ts'
  - 'src/lib/emailRule.ts'
  - 'src/lib/nameRule.ts'
  - 'src/lib/safely.ts'
  - 'src/lib/preview/**'
  - 'src/providers/Auth/**'
  - 'src/components/Account/**'
  - 'src/app/(app)/(account)/**'
  - 'src/app/(app)/login/**'
  - 'src/app/(app)/logout/**'
  - 'src/app/(app)/forgot-password/**'
  - 'src/app/(app)/reset-password/**'
  - 'src/collections/Addresses.ts'
  - 'src/globals/**'
  - 'src/blocks/Form/publicForm.ts'
---

# Segurança

Este arquivo é de rota pública, conta, limite ou proteção. Antes de mudar, ler `docs/03-arquitetura/seguranca.md`; em rota ou acesso, também `docs/03-arquitetura/controle-de-acesso.md` e `docs/05-backend/rotas-e-api.md`.

- Rota nova da loja: limite por IP (`limitRoute` em `src/lib/rateLimit/route.ts`; de propósito sem ele, só `/conta/sair` e as de `/next`). Endpoint da `/api`: o limite geral e o teto do corpo vêm do `withApiGuard` (`src/lib/http/apiGuard.ts`). No checkout e na conta, também `maxDuration` de 120 s (cobra: `tests/int/max-duration.int.spec.ts`).
- Corpo da rota: lido por `readBody` (`src/lib/http/readBody.ts`), que tem teto, e conferido com Zod, com máximo em cada texto e lista. Modelo: `accountBody` em `src/lib/auth/accountRoute.ts`. E-mail: sempre a regra da loja, `emailSchema` em `src/lib/emailRule.ts`.
- Rota que muda dado só com o cookie, sem senha, código nem segredo: recusar pedido de outro site (`fromForeignSite` em `src/lib/http/foreignSite.ts`). Toda rota que entra na conta (põe o cookie de login) também recusa, mesmo com senha ou token (`refuseForeignLogin`).
- Leitura em nome da cliente: `overrideAccess: false`, ou conferir a dona antes; dado de outra conta responde o mesmo 404 do que não existe.
- Nenhum dado da cliente em log; erro só por `safeErrorFields` e `failedFields` (`src/lib/safeErrorFields.ts`).
- Resposta, tempo e mensagem nunca dizem se um e-mail tem conta.
- Achou falha: parar e levar ao dono antes de corrigir; enquanto ela está aberta, nada no repositório diz como provocá-la (D-0078).
- Antes do commit: `/code-review`, `/security-review` e os 2 revisores do Pronto (`docs/07-qualidade/pronto.md`).
- Testes no nível 2: em `tests/int/`, os de limite (`rate-limit`, `route-limits`, `auth-limits`, `cart-limits`, `client-ip`, `no-client-ip`), de API (`api-guard`, `api-reads`, `api-surface`, `clean-rest-errors`), de acesso (`access`, `order-read`, `preview-access`, `preview-route`, `form-block-public`, `addresses-limits`), de conta (os `account-*`, os `password-policy*`, `stored-page-guard`, `email-rule`, `steady-time`), de cabeçalho (`csp`, `proxy`, `security-headers`, `startup-guard`, `images-config`), do contato (`contact-guard`) e de segredo (`safe-error-fields` e os `*-secrets`).
