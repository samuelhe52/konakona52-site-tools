import { fork, type Serializable } from 'node:child_process'

export function runExportWorker<Input extends Serializable, Result>(entry: URL, input: Input, signal: AbortSignal): Promise<Result | undefined> {
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise(resolve => {
    const child = fork(entry, {
      execArgv: ['--max-old-space-size=128'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    let result: Result | undefined
    const stop = () => { child.kill('SIGKILL') }
    signal.addEventListener('abort', stop, { once: true })
    child.once('message', (message: Result) => { result = message })
    child.on('error', stop)
    child.once('close', code => {
      signal.removeEventListener('abort', stop)
      resolve(code === 0 ? result : undefined)
    })
    try { child.send(input, error => { if (error) stop() }) }
    catch { stop() }
  })
}
