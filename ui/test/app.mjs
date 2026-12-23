// Starts the real Kashkool.exe off-screen on a throwaway data folder and attaches to it.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
export const dir = mkdtempSync(join(tmpdir(), 'kashkool-'))
export const exe = join(import.meta.dirname, '../..', process.env.OUT ?? 'app', 'Kashkool.exe')
export const pages = () => readdirSync(join(dir, 'pages')).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(join(dir, 'pages', f), 'utf8')))
export async function start(port = +process.env.PORT || 9377) {
  const t0 = performance.now()
  const proc = spawn(exe, { env: { ...process.env, KASHKOOL_TEST: '1', KASHKOOL_DATA: dir, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --disable-features=CalculateNativeWinOcclusion` } })
  let browser
  for (let i = 0; !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`) } catch (e) { if (i > 150) throw e; await new Promise(r => setTimeout(r, 60)) } }
  const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page')
  const errors = []
  page.on('pageerror', e => errors.push(e.stack ?? e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.waitForFunction(() => performance.getEntriesByName('ready').length, null, { timeout: 15000 })
  return { proc, browser, page, errors, ms: Math.round(performance.now() - t0), stop: async () => { await browser.close().catch(() => {}); if (proc.exitCode === null && proc.signalCode === null) { const gone = new Promise(r => proc.once('exit', r)); proc.kill(); await gone } await new Promise(r => setTimeout(r, 1000)) } }
}
export const cleanup = () => { try { rmSync(dir, { recursive: true, force: true }) } catch {} }
