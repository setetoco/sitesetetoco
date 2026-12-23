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
---

# Segurança

Este arquivo é de rota pública, conta, limite ou proteção. Antes de mudar, ler `docs/03-arquitetura/seguranca.md`.

- Rota nova da loja: limite por IP (`limitRoute` em `src/lib/rateLimit/route.ts`). No checkout e na conta, também `maxDuration` de 120 s (cobra: `tests/int/max-duration.int.spec.ts`).
- Corpo da rota: lido por `readBody` (`src/lib/http/readBody.ts`), que tem teto, e conferido com Zod, com máximo em cada texto e lista. Modelo: `accountBody` e `emailSchema` em `src/lib/auth/accountRoute.ts`.
- Rota que muda dado só com o cookie, sem senha, código nem segredo: recusar pedido de outro site (`fromForeignSite` em `src/lib/http/foreignSite.ts`).
- Nenhum dado da cliente em log; erro só por `safeErrorFields` (`src/lib/safeErrorFields.ts`).
- Resposta, tempo e mensagem nunca dizem se um e-mail tem conta.
- Antes do commit: `/code-review`, `/security-review` e os 2 revisores do Pronto (`docs/07-qualidade/pronto.md`).
