import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cp, mkdir, rm } from 'node:fs/promises'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const root = path.resolve(__dirname, '..')

const srcData = path.join(root, 'src', 'data')
const distData = path.join(root, 'dist', 'data')

await rm(distData, { recursive: true, force: true })
await mkdir(distData, { recursive: true })
await cp(srcData, distData, { recursive: true })

console.log('Copied src/data -> dist/data')
