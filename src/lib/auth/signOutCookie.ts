/**
 * O nome do cookie do pedido de sair (`src/components/Account/signOutRequest.ts`), lido no navegador e
 * no servidor (`signedInOrLogin`). Em https, com o prefixo que o navegador só aceita da própria loja:
 * um subdomínio não consegue gravá-lo e tirar a cliente da conta (D-0052). Em http, só no
 * desenvolvimento (o computador, ou o celular pela rede de casa), o prefixo não vale.
 */
export const signOutCookie = (https: boolean): string =>
  https ? '__Host-sair_pedido' : 'sair_pedido'

/**
 * O cabeçalho do `POST /conta/sair` que o "Sair" do menu adianta (`requestSignOut`): a resposta dele pode
 * chegar com a cliente já de volta à conta, e não mexe no login do aparelho.
 */
export const SIGN_OUT_EARLY = { 'X-Saida-Adiantada': '1' } as const
