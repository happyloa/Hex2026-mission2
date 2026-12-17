import { createHash } from 'node:crypto'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const root =
  process.env.CF_PAGES === '1' || process.env.NITRO_PRESET === 'cloudflare-pages-static'
    ? 'dist'
    : '.output/public'
const hashes = new Set()
for (const file of await readdir(root, { recursive: true })) {
  if (!file.endsWith('.html')) continue
  const html = await readFile(join(root, file), 'utf8')
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!body.trim() || /\btype=["']application\/(?:ld\+)?json["']/i.test(attrs)) continue
    hashes.add(
      "'sha256-" + createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64') + "'"
    )
  }
}
const target = join(root, '_headers')
const original = await readFile(target, 'utf8')
const policy = original.replace(
  "script-src 'self' 'unsafe-inline'",
  "script-src 'self' " + [...hashes].sort().join(' ')
)
if (!hashes.size || original === policy || policy.split('\n').some((line) => line.length > 2000))
  throw new Error('Invalid static script policy')
await writeFile(target, policy)
