/**
 * O nome do cookie do pedido de sair (`src/components/Account/signOutRequest.ts`), lido no navegador e
 * no servidor (`signedInOrLogin`). Em https, com o prefixo que o navegador só aceita da própria loja:
 * um subdomínio não consegue gravá-lo e tirar a cliente da conta (D-0052). Em http, só no
 * desenvolvimento (o computador, ou o celular pela rede de casa), o prefixo não vale.
 */
export const signOutCookie = (https: boolean): string =>
  https ? '__Host-sair_pedido' : 'sair_pedido'
