import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { adminOrSelf } from '@/access/adminOrSelf'

import { enforcePasswordPolicy } from './hooks/enforcePasswordPolicy'
import { ensureFirstUserIsAdmin } from './hooks/ensureFirstUserIsAdmin'
import { guardLogin } from './hooks/guardLogin'
import { keepEmail } from './hooks/keepEmail'
import { limitAuth } from './hooks/limitAuth'
import { refuseUnconfirmedEmail } from './hooks/refuseUnconfirmedEmail'
import { requireCurrentPassword } from './hooks/requireCurrentPassword'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Usuário', plural: 'Usuários' },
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
    defaultColumns: ['name', 'email', 'roles'],
    useAsTitle: 'name',
  },
  auth: {
    tokenExpiration: 1209600,
    // Sem trava da conta por senhas erradas: qualquer pessoa travaria a conta de outra. O
    // limite por IP e por IP + e-mail faz esse papel (hooks/limitAuth.ts).
    maxLoginAttempts: 0,
    // O cookie de login só por HTTPS em produção; o dev e o e2e rodam em http://localhost.
    cookies: { secure: process.env.NODE_ENV === 'production', sameSite: 'Lax' },
  },
  hooks: {
    // A regra da senha (não cria nada nem conta se um e-mail existe), o limite do login e do
    // "esqueci a senha", depois do limite o login sem conta ou por confirmar igual à senha errada
    // (`guardLogin`), e a senha atual na troca de senha da cliente. O limite de toda escrita na
    // `/api` vale antes de todos.
    beforeOperation: [enforcePasswordPolicy, limitAuth, guardLogin, requireCurrentPassword],
    beforeChange: [keepEmail],
    beforeLogin: [refuseUnconfirmedEmail],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: 'Nome',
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
