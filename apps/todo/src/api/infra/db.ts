import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'

import * as schema from '@/db'

/** A local SQLite file unless `DATABASE_URL` names another libSQL database. */
export const db = drizzle(process.env.DATABASE_URL ?? 'file:local.db', { schema })

// `migrations/` is what `pnpm generate` writes from `schema.prisma`; applying it here means
// a fresh clone has its table the first time a server starts.
await migrate(db, { migrationsFolder: 'migrations' })
