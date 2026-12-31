import { implement } from '@orpc/server'
import { contract } from '../../api'

const os = implement(contract)

export const getSearch = os.getSearch.handler(async ({ input }) => {})
