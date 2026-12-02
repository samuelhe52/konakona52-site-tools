export function downloadBlob(blob: Blob, filename: string) {
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function safeFilename(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, '-').replace(/\s+/g, ' ').trim()
  let name = ''
  let bytes = 0
  const encoder = new TextEncoder()
  for (const character of cleaned) {
    bytes += encoder.encode(character).byteLength
    if (bytes > 180) break
    name += character
  }
  return name.replace(/^[. ]+|[. ]+$/g, '') || 'ChatGPT export'
}
