import { htmlFor } from '../src/lib/chatgptHtml'
import { parseSharedConversation } from '../src/lib/chatgptShare'

export type HtmlExportInput = { html: Buffer; sourceUrl: string }
export type HtmlExportResult = { title: string; document: string } | { error: 'unreadable_conversation' }

function render({ html, sourceUrl }: HtmlExportInput): HtmlExportResult {
  let conversation
  try { conversation = parseSharedConversation(html.toString('utf8'), sourceUrl) }
  catch { return { error: 'unreadable_conversation' } }
  return { title: conversation.title, document: htmlFor(conversation) }
}

process.once('message', (input: HtmlExportInput) => {
  process.send!(render(input), error => {
    if (error) process.exitCode = 1
    if (process.connected) process.disconnect!()
  })
})
