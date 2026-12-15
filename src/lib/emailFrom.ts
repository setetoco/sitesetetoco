/**
 * Só o endereço, sem nome nem `<>`: o nome do remetente é o da marca. O `@` vai entre
 * colchetes: escrito antes de `[`, o guarda de breakpoints o lê como container query.
 */
const PLAIN_ADDRESS = /^[^\s@<>"]+[@][^\s@<>"]+\.[^\s@<>"]+$/

/**
 * Remetente que serve à loja no ar: só o endereço, e nunca o de teste do Resend (`@resend.dev`),
 * que só entrega no e-mail da conta. Usado pelo adaptador de e-mail (src/lib/email.ts) e pela
 * trava da subida (src/lib/startup/), sem puxar o Resend para ela.
 */
export const isStoreFromAddress = (from: string): boolean =>
  PLAIN_ADDRESS.test(from) && !from.toLowerCase().endsWith('@resend.dev')
