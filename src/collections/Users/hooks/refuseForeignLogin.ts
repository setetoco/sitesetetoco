import { Forbidden, type CollectionBeforeOperationHook } from 'payload'

import { fromForeignSite } from '@/lib/http/foreignSite'

/**
 * As operações que entram na conta e põem o cookie de login: o login e a nova senha do "esqueci a
 * senha" (`reset-password` entra na conta ao trocar a senha).
 */
const SIGN_IN = new Set(['login', 'resetPassword'])

/**
 * O login vindo de outro site (P-1720): um formulário comum de fora (`multipart/form-data` com o
 * campo `_payload`, que o Payload aceita sem CORS) faria o navegador da cliente entrar na conta de
 * outra pessoa e comprar nela. Vale também para a nova senha: o atacante pede o link para a conta
 * dele e manda o token por um formulário de fora. Recusado com 403 antes do trabalho e dos limites
 * do login (o limite geral da `/api` já contou); a loja e o painel pedem da própria origem
 * (`fromForeignSite`, D-0052).
 */
export const refuseForeignLogin: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (SIGN_IN.has(operation) && req.headers && fromForeignSite(req.payload, req)) {
    throw new Forbidden(req.t)
  }
  return args
}
