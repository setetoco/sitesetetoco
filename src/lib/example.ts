/** Conteúdo de exemplo: nunca aparece em produção. O ambiente vem do servidor (nunca de NODE_ENV no componente). */
export type AppEnv = 'production' | 'development'

export function envOf(isProduction: boolean): AppEnv {
  return isProduction ? 'production' : 'development'
}

/** `false` só quando é exemplo e o ambiente é produção. */
export function isVisible(isExample: boolean | null | undefined, env: string): boolean {
  return !(isExample === true && env === 'production')
}

/** Blocos que só existem como exemplo (sem dados reais ainda). */
export function isExampleOnlyVisible(env: string): boolean {
  return env !== 'production'
}

/** Aviso de item de exemplo sem destino (botão, nunca link para "#": docs/04-frontend/componentes.md, Componentes 15). */
export const EXAMPLE_ITEM_TOAST = 'Este é um item de exemplo.'
