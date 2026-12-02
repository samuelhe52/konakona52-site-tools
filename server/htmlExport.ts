import { fork } from 'node:child_process'
import type { HtmlExportInput, HtmlExportResult } from './htmlExportWorker'

export function renderHtml(html: Buffer, sourceUrl: string, signal: AbortSignal): Promise<HtmlExportResult | undefined> {
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise(resolve => {
    const child = fork(new URL('./html-export.mjs', import.meta.url), {
      execArgv: ['--max-old-space-size=128'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    let result: HtmlExportResult | undefined
    const stop = () => { child.kill('SIGKILL') }
    signal.addEventListener('abort', stop, { once: true })
    child.once('message', (message: HtmlExportResult) => { result = message })
    child.on('error', stop)
    child.once('close', code => {
      signal.removeEventListener('abort', stop)
      resolve(code === 0 ? result : undefined)
    })
    const input: HtmlExportInput = { html, sourceUrl }
    child.send(input, error => { if (error) stop() })
  })
}
