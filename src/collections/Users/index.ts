import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { adminOrSelf } from '@/access/adminOrSelf'
import { ACCOUNT_NAME_MAX } from '@/lib/auth/accountName'
import { forgotPasswordHandler, RESET_EMAIL, RESET_TTL_MS } from '@/lib/auth/passwordReset'

import { deleteAccountData } from './hooks/deleteAccountData'
import { enforcePasswordPolicy } from './hooks/enforcePasswordPolicy'
import { ensureFirstUserIsAdmin } from './hooks/ensureFirstUserIsAdmin'
import { failUnsureMe } from './hooks/failUnsureMe'
import { guardLogin } from './hooks/guardLogin'
import { keepEmail } from './hooks/keepEmail'
import { forgetLogin, limitAuth } from './hooks/limitAuth'
import { refuseForeignLogin } from './hooks/refuseForeignLogin'
import { refuseUnconfirmedEmail } from './hooks/refuseUnconfirmedEmail'
import { requireCurrentPassword } from './hooks/requireCurrentPassword'
import { validateEmail } from './hooks/validateEmail'
import { validateName } from './validateName'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Usuário', plural: 'Usuários' },
  // Apagar conta só uma a uma (a tela da conta): no lote, o Payload salva o que deu certo e
  // guarda o erro de cada uma, e os endereços de uma conta que não saiu já teriam saído
  // (`deleteAccountData`). O servidor, pela Local API, ainda apaga em lote.
  disableBulkDelete: true,
  access: {
    admin: isAdmin,
    // A cliente se cadastra pela rota da loja (`/conta/cadastro`, src/lib/auth/account.ts): a
    // resposta é igual para e-mail novo ou com conta, e o e-mail é confirmado por código.
    create: isAdmin,
    delete: isAdmin,
    read: adminOrSelf,
    unlock: isAdmin,
    update: adminOrSelf,
  },
  admin: {
    group: 'Usuários',
    // Na lista de contas do painel. Texto do dono (lote da parte 6, D-0058).
    description:
      'Apagar uma conta apaga também os endereços salvos e os carrinhos abertos dela. Pedidos e pagamentos ficam.',
    defaultColumns: ['name', 'email', 'roles'],
    useAsTitle: 'name',
  },
  // Sem a trava de edição do painel: com ela, a conta aberta no painel pelo dono recusa, por até
  // 5 minutos, o nome e a senha que a cliente salva em "Minha conta". A loja tem um admin só.
  lockDocuments: false,
  auth: {
    tokenExpiration: 1209600,
    // Sem trava da conta por senhas erradas: qualquer pessoa travaria a conta de outra. O
    // limite por IP e por IP + e-mail faz esse papel (hooks/limitAuth.ts).
    maxLoginAttempts: 0,
    // O cookie de login só por HTTPS em produção; o dev e o e2e rodam em http://localhost.
    cookies: { secure: process.env.NODE_ENV === 'production', sameSite: 'Lax' },
    // A chave da sessão viaja só no cookie de login, que o código da página não lê: nenhuma
    // resposta (login, "quem sou eu", sessão renovada, senha nova) a repete no corpo.
    removeTokenFromResponses: true,
    // O "esqueci a senha" da loja e do painel (src/lib/auth/passwordReset.ts): e-mail em
    // português com o link para a tela da loja, sempre no endereço da configuração.
    forgotPassword: {
      expiration: RESET_TTL_MS,
      // Quem manda o e-mail é a loja (`requestPasswordReset`), depois de o Payload gravar o token:
      // a espera entre dois e-mails é a da cota dela, de no mínimo um minuto (o intervalo do
      // Payload, de 15 s, só vale quando é ele que manda). O assunto e o texto ficam aqui para um
      // envio do Payload nunca sair com o link do painel.
      generateEmailSubject: () => RESET_EMAIL.subject(),
      generateEmailHTML: (args) =>
        RESET_EMAIL.html(args?.req?.payload.config.serverURL ?? '', args?.token ?? ''),
    },
  },
  // Antes dos endpoints do Payload (o 1º que casa vale): o "esqueci a senha" responde antes do
  // trabalho, no mesmo tempo para e-mail com conta ou sem (P-1320).
  endpoints: [
    { path: '/forgot-password', method: 'post', handler: forgotPasswordHandler },
    // A confirmação por link do Payload: a loja confirma por código (`/conta/codigo`) e não a liga
    // (`auth.verify`), mas o Payload registra o endpoint assim mesmo, e ele responde 500 com erro
    // no log a cada chamada. Aqui, o "não encontrado" de uma rota que não existe.
    {
      path: '/verify/:id',
      method: 'post',
      handler: (req) =>
        Response.json({ errors: [{ message: req.t('general:notFound') }] }, { status: 404 }),
    },
  ],
  hooks: {
    // O login de outro site recusado antes de tudo (P-1720). A regra da senha (não cria nada nem
    // conta se um e-mail existe), o limite do login (e a conta das senhas erradas), depois
    // do limite o login sem conta ou por confirmar igual à senha errada
    // (`guardLogin`), e a senha atual na troca de senha da cliente. O limite de toda escrita na
    // `/api` vale antes de todos.
    beforeOperation: [
      refuseForeignLogin,
      enforcePasswordPolicy,
      limitAuth,
      guardLogin,
      requireCurrentPassword,
    ],
    beforeValidate: [validateEmail],
    beforeChange: [keepEmail],
    beforeLogin: [refuseUnconfirmedEmail],
    afterLogin: [forgetLogin],
    afterMe: [failUnsureMe],
    // Apagar a conta apaga os endereços e os carrinhos abertos dela (P-2106).
    beforeDelete: [deleteAccountData],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: 'Nome',
      maxLength: ACCOUNT_NAME_MAX,
      validate: validateName,
    },
    {
      name: 'roles',
      type: 'select',
      label: 'Perfil',
      access: {
        create: isAdmin,
        read: isAdmin,
        update: isAdmin,
      },
      defaultValue: ['customer'],
      hasMany: true,
      hooks: {
        beforeChange: [ensureFirstUserIsAdmin],
      },
      options: [
        {
          label: 'Administrador',
          value: 'admin',
        },
        {
          label: 'Cliente',
          value: 'customer',
        },
      ],
    },
    {
      // Só a conta criada pelo cadastro da loja nasce `true`; o código confirmado a desliga. Vazio
      // (contas de antes, criadas no painel ou pelo seed) vale como confirmada.
      name: 'emailUnconfirmed',
      type: 'checkbox',
      label: 'E-mail ainda não confirmado',
      defaultValue: false,
      access: { create: () => false, read: isAdmin, update: () => false },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description:
          'A cliente ainda não digitou o código que confirma o e-mail. Não entra na conta.',
      },
    },
    {
      // O código da confirmação (src/lib/auth/emailCode.ts): só o resumo, nunca o código, e a
      // contagem dos e-mails da conta para o endereço. Fora da API e do painel.
      name: 'emailCode',
      type: 'group',
      label: 'Código de confirmação',
      hidden: true,
      access: { create: () => false, update: () => false },
      fields: [
        { name: 'hash', type: 'text', label: 'Resumo do código' },
        { name: 'expiresAt', type: 'date', label: 'Vale até' },
        { name: 'attempts', type: 'number', label: 'Tentativas' },
        { name: 'sentAt', type: 'date', label: 'Último e-mail da conta' },
        { name: 'windowStartedAt', type: 'date', label: 'Início das 24 horas dos e-mails' },
        { name: 'sentInWindow', type: 'number', label: 'E-mails nas 24 horas' },
      ],
    },
    {
      // A troca de e-mail pedida pela cliente (src/lib/auth/emailChange.ts): o endereço novo, o
      // resumo do código mandado a ele e a contagem dos e-mails da troca (cota própria). O e-mail
      // da conta só muda com o código. Fora da API.
      name: 'emailChange',
      type: 'group',
      label: 'Troca de e-mail',
      hidden: true,
      access: { create: () => false, update: () => false },
      fields: [
        { name: 'email', type: 'text', label: 'E-mail novo' },
        { name: 'hash', type: 'text', label: 'Resumo do código' },
        { name: 'expiresAt', type: 'date', label: 'Vale até' },
        { name: 'attempts', type: 'number', label: 'Tentativas' },
        { name: 'sentAt', type: 'date', label: 'Último e-mail da troca' },
        { name: 'windowStartedAt', type: 'date', label: 'Início das 24 horas dos e-mails' },
        { name: 'sentInWindow', type: 'number', label: 'E-mails nas 24 horas' },
      ],
    },
    {
      // A contagem dos e-mails do "esqueci a senha" (src/lib/auth/account.ts,
      // `QUOTA_RULES`): a espera entre eles dobra até uma hora. Fora da API.
      name: 'passwordReset',
      type: 'group',
      label: 'E-mails de senha nova',
      hidden: true,
      access: { create: () => false, update: () => false },
      fields: [
        { name: 'sentAt', type: 'date', label: 'Último e-mail de senha nova' },
        { name: 'windowStartedAt', type: 'date', label: 'Início das 24 horas dos e-mails' },
        { name: 'sentInWindow', type: 'number', label: 'E-mails nas 24 horas' },
      ],
    },
    {
      name: 'orders',
      type: 'join',
      label: 'Pedidos',
      collection: 'orders',
      on: 'customer',
      admin: {
        allowCreate: false,
        defaultColumns: ['id', 'createdAt', 'total', 'currency', 'items'],
      },
    },
    {
      // Só o carrinho aberto, o mais novo antes: o provider do plugin abre o 1º. Depois de uma
      // compra com sobra, é o carrinho novo da sobra (D-0049, src/payments/mercadopago/settle.ts).
      name: 'cart',
      type: 'join',
      label: 'Carrinho',
      collection: 'carts',
      on: 'customer',
      where: { purchasedAt: { exists: false } },
      defaultSort: '-createdAt',
      admin: {
        allowCreate: false,
        defaultColumns: ['id', 'createdAt', 'total', 'currency', 'items'],
      },
    },
    {
      name: 'addresses',
      type: 'join',
      label: 'Endereços',
      collection: 'addresses',
      on: 'customer',
      admin: {
        allowCreate: false,
        defaultColumns: ['id'],
      },
    },
  ],
}
