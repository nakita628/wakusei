import { drizzle } from 'drizzle-orm/libsql'

import * as schema from '@/db'

export const db = drizzle('file:local.db', { schema })
