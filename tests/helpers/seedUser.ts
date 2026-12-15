import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

export const testUser = {
  email: 'dev@payloadcms.com',
  password: 'test',
}

/**
 * Cria (ou recria) uma conta pela Local API: `POST /api/users` é só do admin, e a cliente se
 * cadastra pela rota da loja, com o código no e-mail (`/conta/cadastro`). Conta confirmada.
 */
export async function seedUser(
  user: { email: string; password: string },
  roles: ('admin' | 'customer')[],
): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: user.email,
      },
    },
  })

  await payload.create({
    collection: 'users',
    data: { ...user, roles },
  })
}

/**
 * Seeds a test user for e2e admin tests.
 */
export async function seedTestUser(): Promise<void> {
  await seedUser(testUser, ['admin'])
}

/**
 * Cleans up test user after tests
 */
export async function cleanupTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })
}
