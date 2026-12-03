import { readDil, type DilChild, type DilNode } from './chatgptDil'
import { FIGURE_CSS, FIGURE_SCRIPT, renderFigure, type RenderedFigure } from './chatgptFigure'
import { createFigureSnapshots, type FigureSnapshots, type LoadSnapshotAsset } from './chatgptSnapshot'
import type { MarkdownFigure, SharedMessage } from './chatgptShare'
import type { ZipEntry } from './zip.mjs'

const ROOT = 'visualizations/'
const GALLERY = `${ROOT}index.html`
const MAX_FIGURES = 48
const MAX_SOURCE = 1024 * 1024
const MAX_FIGURE = 160 * 1024
const MAX_BYTES = 12 * 1024 * 1024

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function isNode(child: DilChild): child is DilNode {
  return typeof child === 'object' && 'tag' in child
}

function textOf(child: DilChild): string {
  if (!isNode(child)) return String(typeof child === 'object' ? child.value : child)
  return child.tag === 'svg' || child.tag === 'chart' || child.tag === 'code-block' ? '' : child.children.map(textOf).join('')
}

function caption(node: DilNode): string | undefined {
  for (const child of node.children) {
    if (!isNode(child) || (child.tag !== 'caption' && child.tag !== 'title')) continue
    const text = textOf(child).trim().replace(/\s+/g, ' ')
    if (text && text.length <= 160) return text
  }
}

function signals(node: DilNode) {
  const found = { svg: 0, chart: 0, slider: 0, bars: 0, arrows: 0, boxes: 0, files: 0, badges: 0 }
  function visit(n: DilNode) {
    if (n.tag === 'svg' || n.tag === 'chart' || n.tag === 'slider') {
      found[n.tag]++
      return
    }
    if (n.tag === 'badge') found.badges++
    if (n.tag === 'box') {
      if (typeof n.props.width === 'string' && n.props.width.endsWith('%') && n.props.height != null && n.props.background != null) found.bars++
      if (n.children.some(isNode)) found.boxes++
    }
    if (n.tag === 'icon') {
      if (n.props.name === 'arrow-down' || n.props.name === 'arrow-right') found.arrows++
      if (n.props.name === 'file-code' || n.props.name === 'folder-open') found.files++
    }
    for (const child of n.children) if (isNode(child)) visit(child)
  }
  visit(node)
  return found
}

function extract(source: Record<string, unknown>) {
  const dil = record(source.dil)
  const references: unknown[] = Array.isArray(source.references) ? source.references.slice(0, 128) : []
  const widgets = record(dil?.clientDefinedWidgets)
  const seen = new Set<number>()
  const parsed = dil && readDil(dil)
  let unsupported = parsed?.unsupported ?? false
  function widget(index: number): DilNode | undefined {
    const ref = record(record(references[index])?.data)
    if (ref?.type !== 'client_defined_widget') return
    const data = record(ref.data)
    if (ref.category === 'visualization') {
      seen.add(index)
      return { tag: 'chart', props: { spec: data?.content }, children: [] }
    }
    if (ref.category === 'code_block' && typeof data?.content === 'string') {
      return { tag: 'code-block', props: {}, children: [data.content] }
    }
  }
  function resolve(node: DilNode): DilNode {
    if (node.tag === '__chatgptClientDefinedWidget') {
      const id = node.props.invocationId
      const state = typeof id === 'string' && widgets && Object.hasOwn(widgets, id) ? record(widgets[id]) : undefined
      if (typeof state?.refIndex === 'number' && Number.isInteger(state.refIndex) && state.refIndex >= 0) {
        const result = widget(state.refIndex)
        if (result) return result
      }
      unsupported = true
      return { tag: 'fragment', props: {}, children: [] }
    }
    // Parsed nodes are shared with the Markdown recovery pass.
    let children: DilChild[] | undefined
    for (const [index, child] of node.children.entries()) {
      if (!isNode(child)) continue
      const resolved = resolve(child)
      if (resolved !== child) (children ??= node.children.slice())[index] = resolved
    }
    return children ? { ...node, children } : node
  }
  const groups = []
  let previous: string | undefined
  let heading: string | undefined
  for (const child of parsed?.nodes ?? []) {
    if (!isNode(child)) continue
    const node = resolve(child)
    const found = signals(node)
    if (found.svg + found.chart + found.slider > 0 || found.bars >= 2 ||
        (found.arrows >= 1 && found.boxes >= 2) || found.files >= 2 || (found.badges >= 3 && found.boxes >= 3)) {
      const label = caption(node)
      groups.push({ node, title: label ?? heading, after: label ?? previous, charts: found.chart })
    } else if (node.tag === 'text' || node.tag === 'title') {
      const text = textOf(node).trim()
      if (text && text.length <= 160 && !text.includes('\n')) {
        previous = text
        if (node.tag === 'title') heading = text
      }
    }
  }
  for (let i = 0; i < references.length; i += 1) {
    if (seen.has(i) || record(record(references[i])?.data)?.category !== 'visualization') continue
    const chart = widget(i)
    if (chart) groups.push({ node: chart, title: undefined, after: undefined, charts: 1 })
  }
  return { groups, unsupported }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

function gallery(sections: string[]): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-exported-figures'; base-uri 'none'; form-action 'none'"><title>Conversation visualizations</title><style>${FIGURE_CSS}\nhtml{color-scheme:dark}body{margin:0;background:#101010;color:#f0f0f0;font:16px/1.45 system-ui,sans-serif}main{max-width:810px;margin:auto;padding:24px 16px}section{margin:30px 0;scroll-margin-top:12px}h2{font-size:1.1em}a{color:#a6baf8}</style><main><h1>Conversation visualizations</h1>${sections.join('')}</main><script nonce="exported-figures">${FIGURE_SCRIPT}</script></html>`
}

export type VisualizationMessages = Pick<SharedMessage, 'visualizationSource'>[]
export type VisualizationBundle = Awaited<ReturnType<typeof visualizationBundle>>

export type CollectedFigure = {
  id: string
  messageIndex: number
  title: string
  after?: string
  result: RenderedFigure
  section: string
  sectionBytes: number
}

/** Shared bounded extraction for both offline HTML and ZIP. No assets are fetched here. */
export function collectConversationFigures(messages: VisualizationMessages, signal?: AbortSignal) {
  const encoder = new TextEncoder()
  const figures: CollectedFigure[] = []
  const omissions: { message: number; reason: string }[] = []
  let bytes = 0
  let sourceUnits = 0
  const omit = (message: number, reason: string) => omissions.push({ message, reason })

  messagesLoop: for (const [messageIndex, message] of messages.entries()) {
    if (!message.visualizationSource) continue
    const number = messageIndex + 1
    if (signal?.aborted) break
    const code = record(message.visualizationSource.dil)?.code
    if (typeof code === 'string') sourceUnits += code.length
    if (sourceUnits > MAX_SOURCE || figures.length >= MAX_FIGURES) {
      omit(number, 'The visualization processing limit was reached.')
      break
    }
    const { groups, unsupported } = extract(message.visualizationSource)
    if (unsupported) omit(number, 'Some rich content used unsupported widget syntax or references.')
    for (const [index, group] of groups.entries()) {
      if (signal?.aborted) break messagesLoop
      if (figures.length >= MAX_FIGURES) {
        omit(number, 'The visualization count limit was reached.')
        break messagesLoop
      }
      const id = `message-${number}-figure-${index + 1}`
      const title = group.title ?? `Message ${number} · Figure ${index + 1}`
      const result = renderFigure(group.node, id, title)
      if (!result) {
        omit(number, 'A visualization used an unsupported format.')
        continue
      }
      if (result.charts.length < group.charts) omit(number, 'An embedded chart used an unsupported format.')
      const section = `<section id="${id}"><h2>${escapeHtml(title)}</h2><div class="figure">${result.markup}</div></section>`
      const sectionBytes = encoder.encode(section).byteLength
      if (sectionBytes > MAX_FIGURE || bytes + sectionBytes > MAX_BYTES) {
        omit(number, 'A visualization exceeded the export size limit.')
        continue
      }
      bytes += sectionBytes
      figures.push({ id, messageIndex, title, after: group.after, result, section, sectionBytes })
    }
  }
  return { figures, omissions }
}

/** Generate only local, bounded assets. A missing figure never blocks the text or file export. */
export async function visualizationBundle(messages: VisualizationMessages, load: LoadSnapshotAsset, signal?: AbortSignal) {
  const { figures, omissions } = collectConversationFigures(messages, signal)
  const encoder = new TextEncoder()
  const entries: ZipEntry[] = []
  const links = new Map<number, MarkdownFigure[]>()
  const sections: string[] = []
  const included: { message: number; title: string; kind: string; preview: string | null; html: string; charts: string[]; vectors: string[] }[] = []
  let bytes = 0
  let snapshotSession: FigureSnapshots | undefined
  let snapshotUnavailable = false
  const omit = (message: number, reason: string) => omissions.push({ message, reason })
  const add = (name: string, data: Uint8Array) => {
    bytes += data.byteLength
    entries.push({ name, data })
  }

  try {
    for (const { id, messageIndex, title, after, result, section, sectionBytes } of figures) {
      if (signal?.aborted) break
      const number = messageIndex + 1
      if (bytes + sectionBytes > MAX_BYTES) {
        omit(number, 'A visualization exceeded the export size limit.')
        continue
      }
      bytes += sectionBytes
      sections.push(section)
      const html = `${GALLERY}#${id}`
      let preview: string | null = null
      if (result.svg) {
        const data = encoder.encode(result.svg)
        if (bytes + data.byteLength <= MAX_BYTES) {
          preview = `${ROOT}${id}.svg`
          add(preview, data)
        }
      } else {
        if (!snapshotSession && !snapshotUnavailable) {
          try {
            snapshotSession = await createFigureSnapshots(load)
          } catch {
            snapshotUnavailable = true
          }
        }
        if (snapshotSession && result.snapshot.length <= MAX_FIGURE && !signal?.aborted) {
          try {
            const png = await snapshotSession.render(result.snapshot)
            if (bytes + png.byteLength <= MAX_BYTES) {
              preview = `${ROOT}${id}.png`
              add(preview, png)
            }
          } catch {
            // The offline HTML remains available if this figure cannot be rasterized.
          }
        }
      }
      if (!preview) omit(number, 'An inline preview was unavailable; the HTML figure is included.')
      const vectors = result.svg && preview ? [preview] : []
      for (const [vectorIndex, vector] of result.vectors.entries()) {
        const data = encoder.encode(vector)
        if (bytes + data.byteLength > MAX_BYTES) {
          omit(number, 'An SVG exceeded the export size limit.')
          break
        }
        const path = `${ROOT}${id}-vector-${vectorIndex + 1}.svg`
        add(path, data)
        vectors.push(path)
      }
      const charts = []
      for (const [chartIndex, chart] of result.charts.entries()) {
        const data = encoder.encode(JSON.stringify(chart, null, 2))
        if (bytes + data.byteLength > MAX_BYTES) {
          omit(number, 'Chart data exceeded the export size limit.')
          break
        }
        const path = `${ROOT}${id}-chart-${chartIndex + 1}.json`
        add(path, data)
        charts.push(path)
      }
      if (!links.has(messageIndex)) links.set(messageIndex, [])
      links.get(messageIndex)!.push({ title, after, preview, html })
      included.push({ message: number, title, kind: result.kind, preview, html, charts, vectors })
    }
  } finally {
    snapshotSession?.close()
  }
  if (sections.length) entries.unshift({ name: GALLERY, data: encoder.encode(gallery(sections)) })
  if (sections.length || omissions.length) {
    entries.push({ name: `${ROOT}manifest.json`, data: encoder.encode(JSON.stringify({ figures: included, omissions }, null, 2)) })
  }
  return { entries, links, omitted: omissions.length }
}
