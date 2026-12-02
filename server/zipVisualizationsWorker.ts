import { readFile } from 'node:fs/promises'
import { visualizationBundle, type VisualizationMessages } from '../src/lib/chatgptVisualizations'

process.once('message', (messages: VisualizationMessages) => {
  // Vite's root-relative asset paths resolve beside this worker in dist-ssr.
  void visualizationBundle(messages, url => readFile(new URL(`.${url}`, import.meta.url))).then(result => {
    process.send!(result, error => {
      if (error) process.exitCode = 1
      if (process.connected) process.disconnect!()
    })
  }).catch(() => {
    process.exitCode = 1
    if (process.connected) process.disconnect!()
  })
})
