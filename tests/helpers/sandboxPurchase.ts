/**
 * O segredo com que `pnpm test:sandbox` assina o aviso do Mercado Pago: o servidor da rodada sobe
 * com ele (`playwright.sandbox.config.ts`), e o teste assina com o mesmo
 * (`signedNotification`). Só deste teste: o segredo do arquivo de ambiente fica para o túnel.
 */
export const SANDBOX_WEBHOOK_SECRET = 'segredo-do-teste-da-compra-inteira'
