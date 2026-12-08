import type { PostgresAdapterArgs } from '@payloadcms/db-postgres'
import { bigint, integer, pgTable, varchar } from '@payloadcms/db-postgres/drizzle/pg-core'

/** Tabela dos contadores do limite de pedidos (`rate-limiter-flexible`). */
export const RATE_LIMIT_TABLE = 'rate_limits'

type SchemaHook = NonNullable<PostgresAdapterArgs['beforeSchemaInit']>[number]

/**
 * A tabela entra no schema do Drizzle (`beforeSchemaInit`), no formato que a biblioteca usa:
 * o ajuste de schema do dev a cria, a migração do lançamento também, e a biblioteca não roda
 * `CREATE TABLE` sozinha (`tableCreated: true`).
 */
export const rateLimitTable: SchemaHook = ({ schema }) => ({
  ...schema,
  tables: {
    ...schema.tables,
    [RATE_LIMIT_TABLE]: pgTable(RATE_LIMIT_TABLE, {
      key: varchar('key', { length: 255 }).primaryKey(),
      points: integer('points').notNull().default(0),
      expire: bigint('expire', { mode: 'number' }),
    }),
  },
})
