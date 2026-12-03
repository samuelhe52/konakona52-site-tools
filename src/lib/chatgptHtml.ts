import type { Element, Root } from 'hast'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown, { type Components, type Options as MarkdownOptions } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import html2canvasScript from 'html2canvas/dist/html2canvas.min.js?raw'
import { INTERACTIVE_PLACEHOLDER } from './chatgptDilMarkdown'
import { FIGURE_CSS, FIGURE_SCRIPT } from './chatgptFigure'
import runtimeScript from './chatgptHtmlRuntime.js?raw'
import { EXPORT_PAGE_CSS, EXPORT_THEME_CSS, EXPORT_THEME_SCRIPT } from './chatgptHtmlStyles'
import { figureInsertions, markdownFor, type MarkdownFigure, type SharedConversation, type SharedMessage } from './chatgptShare'
import { collectConversationFigures, type CollectedFigure } from './chatgptVisualizations'
import { safeFilename } from './downloads'
import { normalizeMathDelimiters } from './markdown'
import zipScript from './zip.mjs?raw'

const ROOT = 'visualizations/'
const NONCE = 'exported-figures'
const MAX_FILE_BYTES = 12 * 1024 * 1024
const CSP = `default-src 'none'; script-src 'nonce-${NONCE}'; style-src 'unsafe-inline'; img-src data: blob:; frame-src about:; base-uri 'none'; form-action 'none'`

const markdownSchema = {
  ...defaultSchema,
  // Raw HTML never enters this tree; Markdown-generated IDs are scoped per turn.
  clobber: [],
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
} satisfies typeof defaultSchema

const markdownComponents: Components = {
  img: ({ alt, src }) => src
    ? h('a', { href: src, target: '_blank', rel: 'noopener noreferrer' }, alt ? `View image: ${alt}` : 'View image')
    : h('span', null, alt ? `Image: ${alt}` : 'Image not included'),
  table: ({ node: _node, ...props }) => h('div', { className: 'table-scroll' }, h('table', props)),
}

type FigureFile = {
  id: string
  title: string
  message: number
  kind: CollectedFigure['result']['kind']
  previewPath: string
  vectors: string[]
  charts: string[]
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

function inlineScript(source: string): string {
  return source
    .replace(/^\s*\/\/[#@]\s*sourceMappingURL=.*$/gm, '')
    .replace(/<\/script/gi, value => `<\\/${value.slice(2)}`)
    .replace(/<(?:!--|script(?=[\s/>]))/gi, value => `\\x3c${value.slice(1)}`)
}

function webUrl(url: string | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined
}

function figureSection(figure: CollectedFigure) {
  return h('section', { id: figure.id, className: 'export-figure' },
    h('h3', null, figure.title),
    h('div', { 'data-export-figure-body': '', dangerouslySetInnerHTML: { __html: figure.result.markup } }),
    h('button', { type: 'button', 'data-export-png': '' }, 'Download PNG'),
  )
}

function turnContent(text: string, figures: readonly CollectedFigure[], index: number, source?: string) {
  const normalized = normalizeMathDelimiters(text)
  const prefix = `turn-${index + 1}-`
  let widgetOmissions = 0
  const components: Components = {
    ...markdownComponents,
    a: ({ node: _node, href, 'aria-describedby': description, ...props }) => href
      ? h('a', {
        ...props, href,
        'aria-describedby': description === 'footnote-label' ? `${prefix}footnote-label` : description,
        ...(!href.startsWith('#') && { target: '_blank', rel: 'noopener noreferrer' }),
      })
      : h('span', null, props.children),
    blockquote: ({ node, ...props }) => {
      const start = node?.position?.start.offset
      const end = node?.position?.end.offset
      if (start === undefined || end !== start + INTERACTIVE_PLACEHOLDER.length ||
          !normalized.startsWith(INTERACTIVE_PLACEHOLDER, start)) return h('blockquote', props)
      return h('aside', { id: `widget-omission-${index + 1}-${++widgetOmissions}`, className: 'widget-omission', role: 'note' },
        props.children,
        source ? h('a', { href: source, target: '_blank', rel: 'noopener noreferrer' }, 'Open original chat') : null,
      )
    },
    h2: ({ node: _node, id, ...props }) => h('h2', { ...props, id: id === 'footnote-label' ? `${prefix}footnote-label` : id }),
  }
  const rehypePlugins: NonNullable<MarkdownOptions['rehypePlugins']> = [[rehypeSanitize, markdownSchema]]
  if (figures.length) {
    // Insert sibling nodes after parsed blocks, so malformed Markdown, code, and
    // lists cannot consume a figure or change the surrounding text's formatting.
    const { placed, unplaced } = figureInsertions(normalized.split('\n'), figures)
    const generated = new WeakMap<Element, CollectedFigure>()
    const addFigure = (figure: CollectedFigure): Element => {
      const node: Element = { type: 'element', tagName: 'section', properties: {}, children: [] }
      generated.set(node, figure)
      return node
    }
    rehypePlugins.push(() => (tree: Root) => {
      const anchors = [...placed].sort(([a], [b]) => a - b)
      let next = 0
      const children: Root['children'] = []
      for (const child of tree.children) {
        children.push(child)
        if (child.type !== 'element' || !child.position) continue
        const { start, end } = child.position
        while (next < anchors.length && anchors[next][0] < end.line) {
          const [line, atLine] = anchors[next++]
          if (line < start.line - 1) unplaced.push(...atLine)
          else children.push(...atLine.map(addFigure))
        }
      }
      while (next < anchors.length) unplaced.push(...anchors[next++][1])
      children.push(...unplaced.map(addFigure))
      tree.children = children
    })
    components.section = ({ node, ...props }) => {
      const figure = node && generated.get(node)
      return figure ? figureSection(figure) : h('section', props)
    }
  }
  rehypePlugins.push([rehypeKatex, { output: 'mathml', trust: false, strict: 'ignore' }])
  rehypePlugins.push(spaceFunctionNames)
  return h(Markdown, {
    components,
    skipHtml: true,
    remarkPlugins: [remarkGfm, remarkMath],
    remarkRehypeOptions: { clobberPrefix: prefix, footnoteLabelProperties: {} },
    rehypePlugins,
    urlTransform: (url, key) => key === 'href' && (url.startsWith('#') || /^mailto:/i.test(url)) ? url : webUrl(url),
  }, normalized)
}

const FUNCTION_APPLY = '\u2061'
const SCRIPT_ELEMENTS = new Set(['munder', 'mover', 'munderover', 'msub', 'msup', 'msubsup'])
const FIXED_OPERANDS = new Map([
  ['mfrac', 2], ['mroot', 2], ['munder', 2], ['mover', 2], ['msub', 2], ['msup', 2],
  ['munderover', 3], ['msubsup', 3],
])
const ROW_ELEMENTS = new Set(['mrow', 'mpadded', 'mphantom', 'msqrt', 'mstyle', 'mtd'])
const OPENING_FENCES = new Set(['(', '[', '{', '⟨', '⌈', '⌊'])

const elementText = (node: Element): string => node.children.map(child => child.type === 'text' ? child.value : '').join('')
const isFunctionApply = (node: Element) => node.tagName === 'mo' && elementText(node) === FUNCTION_APPLY

function groupFunctionOperands(node: Element) {
  const count = FIXED_OPERANDS.get(node.tagName)
  if (!count || node.children.length <= count) return
  // KaTeX can emit a bare identifier and function-application operator as
  // two children where a fraction, indexed root, or script expects one operand.
  for (let i = node.children.length - 1; i > 0; i--) {
    const operator = node.children[i]
    const name = node.children[i - 1]
    if (operator.type === 'element' && isFunctionApply(operator) && name.type === 'element' && name.tagName === 'mi') {
      node.children.splice(i - 1, 2, { type: 'element', tagName: 'mrow', properties: {}, children: [name, operator] })
    }
  }
}

type FollowingElement = { anchor: Element; container: Element; next: Element }

/** Follow a function name through grouping rows and any scripts attached to its base. */
function followingElement(node: Element, ancestors: Element[]): FollowingElement | undefined {
  let current = node
  for (let depth = ancestors.length - 1; depth >= 0; depth--) {
    const parent = ancestors[depth]
    if (ROW_ELEMENTS.has(parent.tagName)) {
      const index = parent.children.indexOf(current)
      const next = parent.children.slice(index + 1).find((child): child is Element => child.type === 'element')
      if (next) return { anchor: current, container: parent, next }
      // A root or table cell has its own row. Its contents end at that boundary.
      if (parent.tagName !== 'mrow') return undefined
    } else if (!SCRIPT_ELEMENTS.has(parent.tagName) || parent.children.find(child => child.type === 'element') !== current) {
      return undefined
    }
    current = parent
  }
}

/**
 * Browsers give the invisible function-application operator no width, so
 * \operatorname{argmax}_S J renders as "argmaxJ". TeX puts a thin space after a
 * function name unless a delimiter or operator follows, so add one after the
 * whole name, including any scripts attached to it.
 */
function spaceFunctionNames() {
  return (tree: Root) => {
    const spacers: FollowingElement[] = []
    const visit = (node: Root | Element, ancestors: Element[]) => {
      if (node.type === 'element') groupFunctionOperands(node)
      const trail = node.type === 'element' ? [...ancestors, node] : ancestors
      for (const child of node.children) {
        if (child.type !== 'element') continue
        if (isFunctionApply(child)) {
          const target = followingElement(child, trail)
          const first = target?.next.tagName === 'mrow' ? target.next.children.find((item): item is Element => item.type === 'element') : target?.next
          const opensGroup = first?.tagName === 'mo' && OPENING_FENCES.has(elementText(first))
          if (target && target.next.tagName !== 'mo' && target.next.tagName !== 'mspace' && !opensGroup) spacers.push(target)
        } else {
          visit(child, trail)
        }
      }
    }
    visit(tree, [])
    for (const { anchor, container } of spacers) {
      const spacer: Element = { type: 'element', tagName: 'mspace', properties: { width: '0.22em' }, children: [] }
      container.children.splice(container.children.indexOf(anchor) + 1, 0, spacer)
    }
  }
}

function attachmentsFor(message: SharedMessage) {
  if (!message.attachments.length) return null
  return h('aside', { className: 'attachments' },
    h('h3', null, 'Attachments'),
    h('ul', null, message.attachments.map((attachment, index) => {
      const type = attachment.mimeType ? ` (${attachment.mimeType})` : ''
      const note = attachment.availability === 'chatgpt-session-required'
        ? 'not included; requires a ChatGPT session'
        : attachment.availability === 'public-share-unavailable'
          ? 'not included; original file unavailable from the public share'
          : 'listed for reference; file not included'
      return h('li', { key: index }, `${attachment.name}${type} — ${note}`)
    })),
  )
}

/** Render the conversation and the resources needed to export it from a local HTML file. */
export function htmlFor(conversation: SharedConversation, signal?: AbortSignal): string {
  const { figures, omissions } = collectConversationFigures(conversation.messages, signal)
  const files: string[] = []
  const included: { figure: CollectedFigure; file: FigureFile }[] = []
  const byMessage = new Map<number, CollectedFigure[]>()
  const markdownLinks = new Map<number, MarkdownFigure[]>()
  const encoder = new TextEncoder()
  let fileBytes = 0
  let needsRasterizer = false

  const addFile = (path: string, text: string) => {
    const entry = scriptJson([path, text])
    const bytes = encoder.encode(entry).byteLength + 1
    if (fileBytes + bytes > MAX_FILE_BYTES) return false
    fileBytes += bytes
    files.push(entry)
    return true
  }
  // Keep the primary preview for each SVG figure before adding supplementary files.
  for (const figure of figures) {
    const { id, title, result, messageIndex, after } = figure
    const message = messageIndex + 1
    const previewPath = `${ROOT}${id}.${result.kind === 'svg' ? 'svg' : 'png'}`
    if (result.svg && !addFile(previewPath, result.svg)) {
      omissions.push({ message, reason: 'An SVG figure exceeded the export size limit.' })
      continue
    }
    if (result.kind !== 'svg') needsRasterizer = true
    included.push({ figure, file: { id, title, message, kind: result.kind, previewPath, vectors: result.svg ? [previewPath] : [], charts: [] } })

    const link = { title, after, preview: previewPath, html: `${ROOT}index.html#${id}` }
    const turnFigures = byMessage.get(messageIndex)
    const turnLinks = markdownLinks.get(messageIndex)
    if (turnFigures && turnLinks) {
      turnFigures.push(figure)
      turnLinks.push(link)
    } else {
      byMessage.set(messageIndex, [figure])
      markdownLinks.set(messageIndex, [link])
    }
  }
  for (const { figure: { id, result }, file } of included) {
    for (const [index, vector] of result.vectors.entries()) {
      const path = `${ROOT}${id}-vector-${index + 1}.svg`
      if (!addFile(path, vector)) {
        omissions.push({ message: file.message, reason: 'An SVG asset exceeded the export size limit.' })
        break
      }
      file.vectors.push(path)
    }
    for (const [index, chart] of result.charts.entries()) {
      const path = `${ROOT}${id}-chart-${index + 1}.json`
      if (!addFile(path, JSON.stringify(chart, null, 2))) {
        omissions.push({ message: file.message, reason: 'Chart data exceeded the export size limit.' })
        break
      }
      file.charts.push(path)
    }
  }

  const source = webUrl(conversation.sourceUrl)
  const messages = conversation.messages.length
  const content = renderToStaticMarkup(h('main', null,
    h('header', { className: 'page-header' },
      h('div', { className: 'page-top' },
        h('label', { className: 'theme-picker' }, 'Theme',
          h('select', { id: 'export-theme', disabled: true, defaultValue: 'system' },
            h('option', { value: 'system' }, 'System'),
            h('option', { value: 'light' }, 'Light'),
            h('option', { value: 'dark' }, 'Dark'),
          ),
        ),
      ),
      h('h1', null, conversation.title),
      h('p', { className: 'page-meta' },
        h('span', null, `${messages} ${messages === 1 ? 'message' : 'messages'}`),
        included.length ? h('span', null, `${included.length} ${included.length === 1 ? 'figure' : 'figures'}`) : null,
        source ? h('a', { href: source, target: '_blank', rel: 'noopener noreferrer' }, 'Original chat') : null,
        messages > 1 ? h('a', { href: `#turn-${messages}` }, 'Latest message') : null,
      ),
      h('p', { className: 'export-note' }, 'Works offline. Original attachments are listed, not embedded.'),
      h('div', { className: 'export-actions' },
        h('button', { type: 'button', className: 'primary', 'data-export-bundle': 'markdown' }, included.length ? 'Markdown + figures ZIP' : 'Download Markdown ZIP'),
        included.length ? h('button', { type: 'button', 'data-export-bundle': 'visualizations' }, 'Figures ZIP') : null,
      ),
      h('p', { id: 'export-status', role: 'status' }),
      omissions.length ? h('details', { className: 'omissions' },
        h('summary', null, `${omissions.length} visualization ${omissions.length === 1 ? 'omission' : 'omissions'}`),
        h('ul', null, omissions.map(({ message, reason }, index) => h('li', { key: index }, `Message ${message}: ${reason}`))),
      ) : null,
    ),
    conversation.messages.map((message, index) => h('article', { key: index, className: `turn turn-${message.role}`, id: `turn-${index + 1}` },
      h('h2', { className: 'turn-role' }, message.role === 'user' ? 'User' : 'Assistant'),
      h('div', { className: 'turn-content' }, turnContent(message.text, byMessage.get(index) ?? [], index, source)),
      attachmentsFor(message),
    )),
  ))
  const metadata = scriptJson({
    title: conversation.title,
    filename: safeFilename(conversation.title),
    markdown: markdownFor(conversation, markdownLinks, { attachments: 'references-only' }),
    figures: included.map(({ file }) => file),
    omissions,
  })
  const payload = `${metadata.slice(0, -1)},"files":[${files.join(',')}]}`
  const title = renderToStaticMarkup(h('title', null, conversation.title))
  const figureStyles = included.length ? FIGURE_CSS : ''
  const figureControls = included.length ? inlineScript(FIGURE_SCRIPT) : ''
  const rasterizer = needsRasterizer ? `<script nonce="${NONCE}">${inlineScript(html2canvasScript)}</script>\n` : ''
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="${CSP}">${title}
<script id="export-theme-script" nonce="${NONCE}">${EXPORT_THEME_SCRIPT}</script>
<style id="figure-styles">${figureStyles}</style><style id="export-theme-styles">${EXPORT_THEME_CSS}</style><style>${EXPORT_PAGE_CSS}</style></head>
<body>${content}
<script id="export-data" type="application/json">${payload}</script>
<script id="figure-controls" nonce="${NONCE}">${figureControls}</script>
${rasterizer}<script type="module" nonce="${NONCE}">${inlineScript(zipScript)}\n${inlineScript(runtimeScript)}</script>
</body></html>\n`
}
