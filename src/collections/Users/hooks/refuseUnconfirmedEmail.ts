import { AuthenticationError, type CollectionBeforeLoginHook } from 'payload'

/**
 * Depois da senha certa (o `beforeLogin` do Payload), a última barreira da conta com o e-mail por
 * confirmar (D-0047); a primeira é `guardLogin`, antes da senha.
 * - No "esqueci a senha" (`resetPassword`, marcado por `guardLogin`): o link chegou ao e-mail, então
 *   o e-mail está confirmado. Confirma na mesma transação da senha nova, e o código some. O nome
 *   sai junto: quem o digitou no cadastro não provou ser a dona do e-mail, e o nome da conta
 *   preenche a Identificação da compra. Ela põe o dela em "Minha conta" ou na Entrega.
 * - No login: o mesmo erro da senha errada (nada diz que a conta existe). A sessão criada no login
 *   é desfeita com o erro.
 */
export const refuseUnconfirmedEmail: CollectionBeforeLoginHook = async ({ req, user }) => {
  if (!(user as { emailUnconfirmed?: boolean | null }).emailUnconfirmed) return user
  if (!req.context.passwordReset) throw new AuthenticationError(req.t)
  await req.payload.db.updateOne({
    collection: 'users',
    id: user.id,
    data: {
      emailUnconfirmed: false,
      name: null,
      // Só o código: a contagem dos e-mails do grupo fica como está no banco.
      emailCode: { hash: null, expiresAt: null, attempts: null },
    },
    req,
  })
  return { ...user, emailUnconfirmed: false, name: null }
}
