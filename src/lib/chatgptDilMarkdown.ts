import type { Nodes, RootContent } from 'mdast'
import { readDil, type DilChild, type DilNode } from './chatgptDil'
import { parseMarkdown } from './markdown'

const UNAVAILABLE = 'Current selection unavailable.'

export const INTERACTIVE_PLACEHOLDER = '> **Interactive widget not included.**\n>\n> This widget is only available in the original ChatGPT conversation.'
type Replacement = { start: number; end: number; markdown: string }

function asNode(child: DilChild | undefined): DilNode | undefined {
  return typeof child === 'object' && 'tag' in child ? child : undefined
}

function dilText(child: DilChild): string {
  const node = asNode(child)
  return node ? node.children.map(dilText).join('') : typeof child === 'object' && 'value' in child ? String(child.value) : String(child)
}

function mdText(node: Nodes): string {
  if ('value' in node) return node.value
  if ('children' in node) return node.children.map(mdText).join('')
  return ''
}

const normalize = (text: string) => text.trim().replace(/\s+/g, ' ')
const label = (node: DilNode) => normalize(dilText(node))

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]<>|~$&]/g, '\\$&').replace(/^(?:[-+#]|\d+[.)](?=\s))/, marker => `${marker.slice(0, -1)}\\${marker.at(-1)}`)
}

function matches(block: RootContent | undefined, type: RootContent['type'], text: string) {
  return block?.type === type && normalize(mdText(block)) === text
}

function replaceBlocks(first: RootContent, last: RootContent, markdown: string): Replacement | undefined {
  const start = first.position?.start.offset
  const end = last.position?.end.offset
  return start !== undefined && end !== undefined ? { start, end, markdown } : undefined
}

function replaceUnavailableWidgets(blocks: RootContent[], replacements: Replacement[]) {
  for (const [index, block] of blocks.entries()) {
    const list = block.type === 'list' && !block.ordered && block.children.every(item =>
      item.checked == null && item.children.length === 1 && item.children[0].type === 'paragraph') ? block : undefined
    const last = list?.children.at(-1)?.children[0]
    const tail = last?.type === 'paragraph' ? last.children.at(-1) : undefined
    const standalone = block.type === 'paragraph' && block.children.length === 1 && block.children[0].type === 'text' &&
      block.children[0].value.trim() === UNAVAILABLE
    if (!standalone && !(tail?.type === 'text' && tail.value.endsWith(`\n${UNAVAILABLE}`))) continue

    // The share can serialize a failed widget as a header-only table and
    // a series of metric labels whose values are just bare units.
    let end = index
    const table = blocks[index + 1]
    const emptyTable = table?.type === 'table' && table.children.length === 1 && table.children[0].children.length === 1
    const divider = index + (emptyTable ? 2 : 1)
    if (blocks[divider]?.type === 'thematicBreak') {
      let cursor = divider
      while (blocks[cursor + 1]?.type === 'paragraph') {
        const value = blocks[cursor + 2]
        if (value?.type !== 'heading' || value.depth !== 1 || !/^(?:%|pp)$/.test(mdText(value).trim())) break
        cursor += 2
      }
      if (cursor > divider) end = cursor
    }
    const replacement = replaceBlocks(block, blocks[end], INTERACTIVE_PLACEHOLDER)
    if (replacement) replacements.push(replacement)
  }
}

function assessmentList(node: DilNode, blocks: RootContent[], heading: number): Replacement | undefined {
  const caption = asNode(node.children.at(-1))
  const fallback = blocks[heading + 1]
  if (caption?.tag !== 'caption' || !matches(fallback, 'paragraph', label(caption))) return

  const items = []
  for (let i = 0; i < node.children.length - 1; i++) {
    const item = asNode(node.children[i])
    if (item?.tag !== 'box' || item.children.length !== 3) return
    const [name, meter, status] = item.children.map(asNode)
    if (name?.tag !== 'text' || meter?.tag !== 'row' || !meter.children.length || status?.tag !== 'caption' ||
        !meter.children.every(child => {
          const segment = asNode(child)
          return segment?.tag === 'box' && !segment.children.length && segment.props.height != null && segment.props.background != null
        })) return
    const title = label(name)
    const description = label(status)
    if (!title || !description) return
    items.push(`- **${escapeMarkdown(title)}** — ${escapeMarkdown(description)}`)
  }
  if (!items.length) return
  const offset = fallback.position?.start.offset
  return offset === undefined ? undefined : { start: offset, end: offset, markdown: `${items.join('\n')}\n\n` }
}

/** Replace explicit widget failures and recover supported static assessment text. */
export function patchDilMarkdown(text: string, source: Record<string, unknown>): string {
  const replacements: Replacement[] = []
  let blocks = text.includes(UNAVAILABLE) ? parseMarkdown(text).children : undefined
  if (blocks) replaceUnavailableWidgets(blocks, replacements)
  const nodes = typeof source.code === 'string' && source.code.includes('Array.from') ? readDil(source).nodes : []
  let headings: Map<string, number | null> | undefined
  for (let i = 0; i < nodes.length; i++) {
    const node = asNode(nodes[i])
    if (node?.tag !== 'box' || asNode(node.children[0])?.tag !== 'box' || asNode(node.children.at(-1))?.tag !== 'caption') continue
    const title = asNode(nodes[i - 1])
    if (title?.tag !== 'title') continue
    if (!headings) {
      blocks ??= parseMarkdown(text).children
      headings = new Map()
      for (const [index, block] of blocks.entries()) {
        if (block.type !== 'heading') continue
        const name = normalize(mdText(block))
        headings.set(name, headings.has(name) ? null : index)
      }
    }
    const heading = headings?.get(label(title))
    if (!blocks || heading == null) continue
    const replacement = assessmentList(node, blocks, heading)
    if (replacement) replacements.push(replacement)
  }
  if (!replacements.length) return text
  const parts = []
  let offset = 0
  for (const replacement of replacements.sort((a, b) => a.start - b.start)) {
    if (replacement.start < offset) continue
    parts.push(text.slice(offset, replacement.start), replacement.markdown)
    offset = replacement.end
  }
  return parts.join('') + text.slice(offset)
}
