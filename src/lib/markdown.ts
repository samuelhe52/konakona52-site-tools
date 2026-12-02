import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

const BRACKETED_DISPLAY_MATH = /\\\[\s*([\s\S]*?)\s*\\\]/g
const PARENTHESIZED_INLINE_MATH = /\\\(\s*([\s\S]*?)\s*\\\)/g
const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkMath).freeze()

export function parseMarkdown(source: string) {
  return markdown.parse(source)
}

function normalizeProse(source: string) {
  return source
    .replace(BRACKETED_DISPLAY_MATH, (_match, expression: string) => `\n$$\n${expression.trim()}\n$$\n`)
    .replace(PARENTHESIZED_INLINE_MATH, (_match, expression: string) => `$${expression.trim()}$`)
}

/**
 * Use Markdown source positions to preserve code spans and blocks, including
 * indented code and fences nested in lists or block quotes.
 */
export function normalizeMathDelimiters(source: string) {
  if (!source.includes('\\(') && !source.includes('\\[')) return source
  const pending: Nodes[] = [parseMarkdown(source)]
  const parts: string[] = []
  let offset = 0
  while (pending.length) {
    const node = pending.pop()!
    if (node.type === 'code' || node.type === 'inlineCode' || node.type === 'math' || node.type === 'inlineMath') {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start === undefined || end === undefined) continue
      parts.push(normalizeProse(source.slice(offset, start)), source.slice(start, end))
      offset = end
    } else if ('children' in node) {
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i])
    }
  }
  parts.push(normalizeProse(source.slice(offset)))
  return parts.join('')
}
