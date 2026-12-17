import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

const root = resolve('.output/public')
const posts = JSON.parse(await readFile(resolve(root, 'api/blog/index.json'), 'utf8'))
const headers = await readFile(resolve(root, '_headers'), 'utf8')
const csp = headers.match(/Content-Security-Policy: (.+)/)[1]

const failures = new WeakMap()
test.beforeEach(async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /hydration|content security policy/i.test(msg.text()))
      errors.push(msg.text())
  })
  expect(csp.match(/script-src [^;]+/)[0]).not.toContain("'unsafe-inline'")
  await page.route('https://site.test/**', async (route) => {
    const url = new URL(route.request().url())
    const path = resolve(
      root,
      '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : '')
    )
    if (!path.startsWith(root + sep)) return route.abort()
    await route.fulfill({ path, headers: { 'Content-Security-Policy': csp } })
  })
  failures.set(page, errors)
})

test('blog hydration, filtering and article navigation', async ({ page }) => {
  await page.goto('https://site.test/blog/')
  const cards = page.locator('main li a[href^="/blog/"]')
  await expect(cards).toHaveCount(posts.length)
  const tag = posts
    .flatMap((post) => post.tags)
    .find((t) => posts.some((post) => !post.tags.includes(t)))
  const category = page.getByRole('button', { name: tag, exact: true })
  await category.click()
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(posts.filter((post) => post.tags.includes(tag)).length)
  expect(new URL(page.url()).searchParams.get('tag')).toBe(tag)
  expect(new URL(page.url()).pathname).toBe('/blog/')
  await page.reload()
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await expect(cards).toHaveCount(posts.length)
  await cards.first().click()
  await expect(page).toHaveURL('https://site.test' + posts[0].path + '/')
  await expect(page.locator('h1')).toContainText(posts[0].title)
})

test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([])
})
for (const [path, label] of [
  ['/project/?tag=前端切版', '前端切版'],
  ['/service/?service=backend', '後端開發']
]) {
  test('direct navigation to ' + path, async ({ page }) => {
    await page.goto('https://site.test' + path)
    await expect(page.locator('[aria-pressed="true"]').filter({ hasText: label })).toHaveCount(1)
  })
}
