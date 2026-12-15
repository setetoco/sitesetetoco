// Cabeçalhos de segurança de toda resposta (loja, painel e API), ligados no next.config.ts.
// A CSP sai pelo `src/proxy.ts` (`src/lib/csp.ts`, D-0053): rígida no checkout e na conta.
// Prova: tests/int/security-headers.int.spec.ts e tests/perf/security-headers.prod.spec.ts.

type Header = { key: string; value: string }

export function securityHeaders(production: boolean): Header[] {
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // SAMEORIGIN, não DENY: a prévia ao vivo do painel abre a loja num iframe do mesmo endereço.
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
    },
    // Só no build de produção: o dev não fixa HSTS no localhost do dono (em http o navegador o
    // ignora; em https, como o `next dev --experimental-https`, valeria por 2 anos).
    // Sem includeSubDomains nem preload até o domínio estar decidido (etapa 23).
    ...(production ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000' }] : []),
  ]
}
