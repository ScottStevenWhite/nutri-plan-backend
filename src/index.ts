import 'dotenv/config'
import { createYoga } from 'graphql-yoga'
import { createServer } from 'node:http'
import { PrismaClient } from '@prisma/client'
import { StateStore } from './store.js'
import { schema, type Context } from './graphql.js'

const PORT = Number(process.env.PORT ?? 4000)

const prisma = new PrismaClient()
const store = new StateStore(prisma)

const yoga = createYoga<Context>({
  schema,
  graphqlEndpoint: '/graphql',
  cors: {
    origin: [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://swanforge.home.arpa:5173",
      "http://10.200.20.100:5173",
    ],
    credentials: false,
  },
  context: async () => ({
    prisma,
    store,
    envFdcApiKey: process.env.FDC_API_KEY,
  }),
})

const server = createServer(yoga)

server.listen(PORT, "0.0.0.0", () => {
  // eslint-disable-next-line no-console
  console.log(`nutri-plan-backend listening on http://0.0.0.0:${PORT}/graphql`)
})

process.on('SIGINT', async () => {
  await prisma.$disconnect()
  process.exit(0)
})
