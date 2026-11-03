/** A vitrine de tokens e componentes é ferramenta de desenvolvimento: 404 em produção. */
export function isDesignSystemEnabled(env: string | undefined = process.env.NODE_ENV): boolean {
  return env !== 'production'
}
