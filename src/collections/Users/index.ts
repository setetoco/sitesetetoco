import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { adminOrSelf } from '@/access/adminOrSelf'

import { enforcePasswordPolicy } from './hooks/enforcePasswordPolicy'
import { ensureFirstUserIsAdmin } from './hooks/ensureFirstUserIsAdmin'
import { limitAuth } from './hooks/limitAuth'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Usuário', plural: 'Usuários' },
  access: {
    admin: isAdmin,
    create: publicAccess,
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
    // A regra da senha antes do limite: senha recusada não gasta a cota de cadastros do IP (a
    // cliente que tenta 5 senhas fracas não fica 1 hora sem conseguir criar a conta). A regra não
    // cria nada nem conta se um e-mail existe; o limite de toda escrita na `/api` vale antes dos dois.
    beforeOperation: [enforcePasswordPolicy, limitAuth],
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
