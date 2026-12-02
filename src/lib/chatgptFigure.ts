import type { DilBinding, DilChild, DilNode } from './chatgptDil'

const BACKGROUND = '#171717'
const FOREGROUND = '#f0f0f0'
const MUTED = '#bcbcbc'
const BORDER = '#444444'
const ACCENT = '#9ab3f5'
const FONT = 'Noto Sans SC, Microsoft YaHei, PingFang SC, system-ui, sans-serif'
const MAX_DEPTH = 48
const MAX_NODES = 1_500
const MAX_TEXT = 16_384
const MAX_COORD = 100_000
const MAX_DIMENSION = 4_096

export const FIGURE_CSS = `
.dil{color-scheme:dark;color:${FOREGROUND};background:${BACKGROUND};font-size:16px;line-height:1.45;overflow-wrap:anywhere}
.dil-card,.dil-box,.dil-col,.dil-grid-item{display:flex;flex-direction:column;min-width:0;align-items:stretch}
.dil-card{padding:16px;gap:12px;background:#212121;border:1px solid ${BORDER};border-radius:14px}
.dil-row{display:flex;align-items:center;min-width:0;gap:6px}
.dil-grid{display:grid;gap:12px}
.dil-title{font-size:18px;font-weight:650}
.dil-caption,.dil-label{color:${MUTED};font-size:14px}
.dil-badge{align-self:flex-start;border-radius:6px;padding:1px 7px;font-size:13px;background:#414141}
.dil-spacer{flex:1}
.dil-divider{width:100%;border:0;border-top:1px solid ${BORDER};margin:3px 0}
.dil-vector{display:block;width:100%;max-width:100%;height:auto}
.dil-code-block{overflow:auto;white-space:pre-wrap;background:${BACKGROUND};border:1px solid ${BORDER};border-radius:8px;margin:0;padding:10px}
.dil-code{font-family:monospace;font-size:0.88em}
.dil-math-block{font-family:serif;text-align:center;padding:4px}
.dil-quote{margin:0;padding-left:12px;border-left:3px solid ${BORDER}}
.dil-list{padding-left:24px;margin:0}
.dil-table{border-collapse:collapse;width:100%}
.dil-cell{border-bottom:1px solid ${BORDER};padding:4px 8px;text-align:left}
.dil-slider{margin:0;width:100%;accent-color:${ACCENT}}
.dil-track{height:8px;margin:5px 0;border-radius:4px;background:#414141}
.dil-track-fill{height:8px;border-radius:4px;background:${ACCENT}}
.dil-chart{margin:0;min-width:0}
.dil-legend{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 16px;font-size:13px}
.dil-legend-item{display:flex;align-items:center;gap:5px}
.dil-swatch{width:10px;height:10px;border-radius:5px}
.dil-point:focus,.dil-point:hover{stroke:${FOREGROUND};stroke-width:2;outline:none}
.dil-point-label{display:none;pointer-events:none}
.dil-point:focus + .dil-point-label{display:block}
`

// The only executable code in the gallery. Expressions are emitted by encodeBinding,
// and their results can only update text nodes within the current figure.
export const FIGURE_SCRIPT = `
(() => {
  const selector = 'input.dil-slider[data-dil-state]';
  const format = new Intl.NumberFormat('en-US');
  function evaluate(expr, state) {
    if (typeof expr === 'number') return expr;
    if (expr[0] === 'state') return state.get(expr[1]) ?? expr[2];
    const left = evaluate(expr[1], state);
    if (expr[0] === 'format') return Number.isFinite(left) ? format.format(left) : '—';
    const right = evaluate(expr[2], state);
    if (expr[0] === '+') return left + right;
    if (expr[0] === '-') return left - right;
    if (expr[0] === '*') return left * right;
    if (expr[0] === '/') return left / right;
  }
  document.addEventListener('input', event => {
    const source = event.target;
    if (!(source instanceof HTMLInputElement) || !source.matches(selector)) return;
    const figure = source.closest('.dil');
    if (!figure) return;
    const state = new Map();
    for (const input of figure.querySelectorAll(selector)) {
      if (input !== source && input.dataset.dilState === source.dataset.dilState) input.value = source.value;
      state.set(input.dataset.dilState, input.valueAsNumber);
    }
    state.set(source.dataset.dilState, source.valueAsNumber);
    for (const text of figure.querySelectorAll('[data-dil-bind]')) {
      const result = evaluate(JSON.parse(text.dataset.dilBind), state);
      text.textContent = typeof result === 'string' || Number.isFinite(result) ? result : '—';
    }
  });
})();
`

type Fragment = { markup: string; snapshot?: string }
type ViewBox = [number, number, number, number]
type Drawing = { viewBox: ViewBox; attributes: string; content: Fragment }
type PrimaryVector = { vector: DilNode; before: string[]; after: string[] }
type RenderContext = {
  scope: string
  title: string
  nodes: number
  vectorCount: number
  meaningful: boolean
  dynamic: boolean
  charts: unknown[]
  drawings: Drawing[]
  primary?: PrimaryVector
  drawing?: Drawing
}

const EMPTY: Fragment = { markup: '' }
const COLORS: Record<string, string> = {
  primary: FOREGROUND, secondary: MUTED, success: '#59c385', danger: '#ff8f8f', warning: '#edbf66',
  accent: ACCENT, surface: '#303030', 'surface-secondary': '#212121', 'surface-tertiary': '#414141',
}
const colorKey = (value: unknown) => typeof value === 'string' && value.length <= 64 ? value.trim().toLowerCase() : undefined
const NAMED_COLORS: Record<string, true> = {
  black: true, white: true, gray: true, grey: true, silver: true, red: true, green: true, blue: true, orange: true,
  yellow: true, purple: true, pink: true, brown: true, navy: true, teal: true, cyan: true, magenta: true, lime: true,
  gold: true, coral: true, indigo: true, violet: true, rebeccapurple: true, transparent: true, currentcolor: true,
}
const SIZE: Record<string, number> = { xs: 12, sm: 14, md: 16, lg: 20, xl: 24, '2xl': 30 }
const RADIUS: Record<string, number> = { none: 0, sm: 4, md: 8, lg: 12, xl: 16, full: 2048 }
const ICONS: Record<string, string> = {
  'arrow-down': '↓', 'arrow-up': '↑', 'arrow-left': '←', 'arrow-right': '→',
  'check-circle': '✓', 'minus-circle': '⊖', 'plus-circle': '⊕', 'file-code': '⌘', 'folder-open': '▱',
}
const HTML_TAGS: Record<string, string> = {
  box: 'div', card: 'div', col: 'div', row: 'div', grid: 'div', 'grid-item': 'div',
  caption: 'div', title: 'div', label: 'span', text: 'div', bold: 'strong', italic: 'em', badge: 'span',
  code: 'code', blockquote: 'blockquote', 'list-item': 'li', table: 'table', 'table-row': 'tr', 'table-cell': 'td',
}
const escapePattern = /[&<>"'\p{Cc}\p{Cs}\ufffe\uffff]/gu
const escapedCharacters: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\t': '\t', '\n': '\n', '\r': '\r',
}
const escape = (value: string) => value.replace(escapePattern, char => escapedCharacters[char] ?? '\uFFFD')
const attr = (name: string, value: string | number) => ` ${name}="${escape(String(value))}"`
const string = (value: unknown, limit = MAX_TEXT) => typeof value === 'string' ? value.slice(0, limit) : undefined
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const own = <T>(values: Record<string, T>, key: unknown) => typeof key === 'string' && Object.hasOwn(values, key) ? values[key] : undefined
const isNode = (child: DilChild): child is DilNode => typeof child === 'object' && 'tag' in child
const numeric = (value: unknown, min = -MAX_COORD, max = MAX_COORD) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
function number(value: unknown, min?: number, max?: number) {
  if (typeof value === 'string' && value.length <= 32 && NUMBER.test(value.trim())) value = Number(value)
  return numeric(value, min, max)
}

function numbers(value: unknown, maxCount: number) {
  if (typeof value !== 'string' || value.length > Math.min(8192, maxCount * 32)) return undefined
  const items = value.trim().split(/[\s,]+/)
  if (items.length > maxCount) return undefined
  const result: number[] = []
  for (const item of items) {
    const n = number(item)
    if (n === undefined) return undefined
    result.push(n)
  }
  return result
}

function color(value: unknown, allowNone = false): string | undefined {
  const key = colorKey(value)
  if (!key) return undefined
  const token = own(COLORS, key)
  if (token) return token
  if (Object.hasOwn(NAMED_COLORS, key) || (key === 'none' && allowNone) || /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(key)) return key
  const match = /^(rgba?|hsla?)\(([\d.,% +-]+)\)$/.exec(key)
  if (!match) return undefined
  const parts = match[2].split(',').map(part => part.trim())
  const alpha = match[1].endsWith('a')
  if (parts.length !== (alpha ? 4 : 3)) return undefined
  const rgb = match[1].startsWith('rgb')
  for (let i = 0; i < parts.length; i += 1) {
    const percent = parts[i].endsWith('%')
    if (!rgb && i > 0 && i < 3 && !percent) return undefined
    if (!rgb && i === 0 && percent) return undefined
    const n = number(percent ? parts[i].slice(0, -1) : parts[i], !rgb && i === 0 ? -360 : 0, percent ? 100 : i === 3 ? 1 : rgb ? 255 : 360)
    if (n === undefined) return undefined
  }
  return key
}

function dimension(value: unknown, limit = MAX_DIMENSION) {
  const n = number(value, 0, limit)
  if (n !== undefined) return `${n}px`
  if (typeof value !== 'string' || value.length > 32) return undefined
  const match = /^(\d+(?:\.\d+)?|\.\d+)(px|%|em|rem)$/.exec(value.trim())
  if (!match) return undefined
  const unit = match[2]
  const magnitude = Number(match[1])
  return magnitude <= (unit === '%' ? 100 : unit === 'px' ? limit : limit / 16) ? `${magnitude}${unit}` : undefined
}

function spacing(value: unknown) {
  const n = number(value, 0, 32)
  return n === undefined ? undefined : `${n * 4}px`
}

function styleFor(tag: string, p: Record<string, unknown>) {
  const css: string[] = []
  const set = (name: string, value: string | number | undefined) => { if (value !== undefined) css.push(`${name}:${value}`) }
  const sized = tag === 'text' || tag === 'title' || tag === 'caption' || tag === 'label' || tag === 'icon'
  if (sized) {
    set('color', color(p.color))
    const size = own(SIZE, p.size)
    set('font-size', size === undefined ? dimension(p.size, 72) : `${size}px`)
    if (p.tabularNums === true) set('font-variant-numeric', 'tabular-nums')
    if (p.weight === 'medium' || p.weight === 'semibold' || p.weight === 'bold') set('font-weight', p.weight === 'medium' ? 500 : p.weight === 'semibold' ? 600 : 700)
    const alignment = p.textAlign
    if (alignment === 'center' || alignment === 'start' || alignment === 'end') set('text-align', alignment === 'start' ? 'left' : alignment === 'end' ? 'right' : alignment)
  }
  const layout = tag === 'card' || tag === 'box' || tag === 'col' || tag === 'row' || tag === 'grid' || tag === 'grid-item'
  if (layout || tag === 'text') {
    set('width', dimension(p.width ?? (tag === 'box' ? p.size : undefined)))
    const flex = numeric(p.flex, 0, 16)
    if (flex !== undefined) set('flex', flex)
  }
  if (layout) {
    set('height', dimension(p.height ?? (tag === 'box' ? p.size : undefined)))
    set('gap', spacing(p.gap))
    set('background-color', color(p.background))
    set('color', color(p.color))
    const r = own(RADIUS, p.radius)
    set('border-radius', r === undefined ? dimension(p.radius) : `${r}px`)
    const padding = record(p.padding)
    if (padding) {
      for (const side of ['top', 'right', 'bottom', 'left']) set(`padding-${side}`, spacing(padding[side]))
    } else set('padding', spacing(p.padding))
    const border = record(p.border)
    if (p.border === true || border) {
      const thickness = border ? number(border.size, 0, 8) ?? 1 : 1
      set('border', `${thickness}px solid ${color(border?.color) ?? BORDER}`)
    }
    const align = p.align
    if (align === 'center' || align === 'stretch' || align === 'baseline') set('align-items', align)
    else if (align === 'start' || align === 'end') set('align-items', `flex-${align}`)
    const justify = p.justify
    if (justify === 'center' || justify === 'space-between' || justify === 'space-around' || justify === 'space-evenly') set('justify-content', justify)
    else if (justify === 'start' || justify === 'end') set('justify-content', `flex-${justify}`)
    if (tag === 'row' && p.wrap === 'wrap') set('flex-wrap', 'wrap')
    if (tag === 'grid') {
      const columns = number(p.columns, 1, 8) ?? 2
      set('grid-template-columns', `repeat(${Math.trunc(columns)},minmax(0,1fr))`)
    }
  }
  if (tag === 'table-cell' && (p.align === 'start' || p.align === 'center' || p.align === 'end')) set('text-align', p.align === 'start' ? 'left' : p.align === 'end' ? 'right' : p.align)
  return css.join(';')
}

// Mark semantic colors separately from the source's explicit diagram colors.
function themeAttributes(p: Record<string, unknown>) {
  let attributes = ''
  const background = typeof p.background === 'string' ? p.background.trim().toLowerCase() : undefined
  if (background === 'surface' || background === 'surface-secondary' || background === 'surface-tertiary') {
    attributes += attr('data-dil-background', background)
  }
  const ink = typeof p.color === 'string' ? p.color.trim().toLowerCase() : undefined
  if (ink && own(COLORS, ink)) attributes += attr('data-dil-ink', ink)
  const border = record(p.border)
  if (p.border === true || (border && !color(border.color))) attributes += ' data-dil-border=""'
  return attributes
}

function merge(parts: Fragment[]): Fragment {
  let markup = ''
  let snapshot: string | undefined
  for (const part of parts) {
    if (snapshot !== undefined) snapshot += part.snapshot ?? part.markup
    else if (part.snapshot !== undefined) snapshot = markup + part.snapshot
    markup += part.markup
  }
  return snapshot === undefined ? { markup } : { markup, snapshot }
}

function wrap(content: Fragment, open: string, close: string): Fragment {
  const markup = open + content.markup + close
  return content.snapshot === undefined ? { markup } : { markup, snapshot: open + content.snapshot + close }
}

function primitive(child: string | number | DilBinding): string {
  const value = typeof child === 'object' ? child.value : child
  return typeof value === 'number' ? Number.isFinite(value) ? String(value) : '' : string(value) ?? ''
}

function stateKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= 96 && !/[\p{Cc}\p{Cs}\ufffe\uffff]/u.test(key)
}

type NumericBinding = number | ['state', string, number] | ['+' | '-' | '*' | '/', NumericBinding, NumericBinding]
function encodeNumeric(input: unknown, budget: { remaining: number }, depth: number): NumericBinding | undefined {
  if (--budget.remaining < 0 || depth > 32) return undefined
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined
  const b = record(input)
  if (!b || typeof b.value !== 'number' || !Number.isFinite(b.value)) return undefined
  if (b.op === 'state') return stateKey(b.key) ? ['state', b.key, b.value] : undefined
  if (b.op === '+' || b.op === '-' || b.op === '*' || b.op === '/') {
    const left = encodeNumeric(b.left, budget, depth + 1)
    const right = encodeNumeric(b.right, budget, depth + 1)
    if (left !== undefined && right !== undefined) return [b.op, left, right]
  }
  return undefined
}

function encodeBinding(b: DilBinding): string | undefined {
  const budget = { remaining: 128 }
  if (b.op === 'format') {
    const input = encodeNumeric(b.input, budget, 0)
    return input === undefined ? undefined : JSON.stringify(['format', input])
  }
  const input = encodeNumeric(b, budget, 0)
  return input === undefined ? undefined : JSON.stringify(input)
}

function renderPrimitive(child: string | number | DilBinding, context?: RenderContext): Fragment {
  const text = primitive(child)
  if (context && text.trim()) context.meaningful = true
  const markup = escape(text)
  const expression = typeof child === 'object' ? encodeBinding(child) : undefined
  if (expression === undefined) return { markup }
  const tag = context ? 'span' : 'tspan'
  return { markup: `<${tag}${attr('data-dil-bind', expression)}>${markup}</${tag}>`, snapshot: markup }
}

function plainText(children: DilChild[], limit: number, depth = 0): string {
  if (depth > 12 || limit <= 0) return ''
  let text = ''
  for (let i = 0; i < Math.min(children.length, 128); i += 1) {
    const child = children[i]
    const remaining = limit - text.length
    if (remaining <= 0) break
    if (!isNode(child)) text += primitive(child).slice(0, remaining)
    else if (child.tag === 'fragment' || child.tag === 'text' || child.tag === 'bold' || child.tag === 'italic' || child.tag === 'label' || child.tag === 'code') {
      text += plainText(child.children, remaining, depth + 1)
    }
  }
  return text
}

function findPrimary(node: DilNode): PrimaryVector | undefined {
  if (node.tag === 'svg') return { vector: node, before: [], after: [] }
  if (node.tag !== 'card' && node.tag !== 'box' && node.tag !== 'fragment') return undefined
  const labels: string[][] = [[], []]
  let vector: DilNode | undefined
  let remaining = MAX_NODES
  function visit(children: DilChild[], depth: number): boolean {
    if (depth > MAX_DEPTH) return false
    for (const child of children) {
      if (--remaining < 0) return false
      if (!isNode(child)) { if (primitive(child).trim()) return false; continue }
      if (child.tag === 'fragment') { if (!visit(child.children, depth + 1)) return false; continue }
      if (child.tag === 'title' || child.tag === 'caption') {
        const lines = labels[vector ? 1 : 0]
        if (lines.length >= 8) return false
        const text = plainText(child.children, 512).trim()
        if (text) lines.push(text)
        continue
      }
      if (child.tag !== 'svg' || vector) return false
      vector = child
    }
    return true
  }
  return visit(node.children, 0) && vector ? { vector, before: labels[0], after: labels[1] } : undefined
}

type SvgElement = { children?: 'shapes' | 'definitions' | 'stops' | 'text' | 'description'; geometry?: true; definition?: true }
const SVG_ELEMENTS: Record<string, SvgElement> = {
  svg: { children: 'shapes' }, g: { children: 'shapes' }, defs: { children: 'definitions', definition: true },
  marker: { children: 'shapes', definition: true }, clipPath: { children: 'shapes', definition: true },
  linearGradient: { children: 'stops', definition: true }, radialGradient: { children: 'stops', definition: true }, stop: { definition: true },
  path: { geometry: true }, rect: { geometry: true }, circle: { geometry: true }, ellipse: { geometry: true },
  line: { geometry: true }, polyline: { geometry: true }, polygon: { geometry: true },
  text: { geometry: true, children: 'text' }, tspan: { children: 'text' },
  title: { children: 'description' }, desc: { children: 'description' },
}
const SVG_ID = /^[A-Za-z_][\w.-]{0,63}$/
const LOCAL_REF = /^url\(#([A-Za-z_][\w.-]{0,63})\)$/
type SvgScope = { ids: Map<string, { tag: string; id: string; node: DilNode }>; shapes: number }

function allowedSvgChild(parent: string, tag: string) {
  const element = own(SVG_ELEMENTS, tag)
  if (!element) return undefined
  const allows = SVG_ELEMENTS[parent].children
  if (allows === 'text' && tag === 'tspan') return element
  if (allows === 'stops' && tag === 'stop') return element
  if (allows === 'definitions' && element.definition && tag !== 'defs' && tag !== 'stop') return element
  if (allows === 'shapes' && (element.geometry || tag === 'g' || tag === 'title' || tag === 'desc' || (tag === 'defs' && (parent === 'svg' || parent === 'g')))) return element
  return undefined
}

function scopedIds(children: DilChild[], prefix: string) {
  const ids: SvgScope['ids'] = new Map()
  let remaining = MAX_NODES
  function visit(list: DilChild[], parent: string, depth: number) {
    if (depth > MAX_DEPTH) return
    for (const child of list) {
      if (--remaining < 0) break
      if (!isNode(child)) continue
      if (child.tag === 'fragment') { visit(child.children, parent, depth + 1); continue }
      const element = allowedSvgChild(parent, child.tag)
      if (!element) continue
      const id = child.props.id
      if (typeof id === 'string' && SVG_ID.test(id) && !ids.has(id)) ids.set(id, { tag: child.tag, id: `${prefix}-${ids.size}`, node: child })
      if (element.children) visit(child.children, child.tag, depth + 1)
    }
  }
  visit(children, 'svg', 0)
  return ids
}

function transform(value: unknown) {
  if (typeof value !== 'string' || value.length > 512) return undefined
  let remaining = value.trim()
  const operations: string[] = []
  while (remaining && operations.length < 12) {
    const match = /^(matrix|translate|scale|rotate|skewX|skewY)\(([^()]*)\)[\s,]*/.exec(remaining)
    if (!match) return undefined
    const n = numbers(match[2], 6)
    if (!n) return undefined
    const op = match[1]
    const count = n.length
    if (!(op === 'matrix' ? count === 6 : op === 'rotate' ? count === 1 || count === 3 : op === 'translate' || op === 'scale' ? count <= 2 : count === 1)) return undefined
    operations.push(`${op}(${n.join(' ')})`)
    remaining = remaining.slice(match[0].length)
  }
  return remaining || !operations.length ? undefined : operations.join(' ')
}

const COORDS: Record<string, string[]> = {
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'], text: ['x', 'y', 'dx', 'dy'], tspan: ['x', 'y', 'dx', 'dy'],
  marker: ['markerWidth', 'markerHeight', 'refX', 'refY'], linearGradient: ['x1', 'y1', 'x2', 'y2'],
  radialGradient: ['cx', 'cy', 'r', 'fx', 'fy', 'fr'], stop: ['offset'],
}
const NONNEGATIVE: Record<string, true> = { width: true, height: true, r: true, rx: true, ry: true, fr: true, markerWidth: true, markerHeight: true, offset: true }
const REQUIRED_DIMENSIONS: Record<string, readonly string[]> = { rect: ['width', 'height'], circle: ['r'], ellipse: ['rx', 'ry'] }
const PATH_CHARS = /^[Mm][MmLlHhVvCcSsQqTtAaZzEe\d+.,\s-]*$/
const PATH_NUMBERS = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi

function svgAttributes(node: DilNode, scope: SvgScope, inert: boolean, inheritedFill = false) {
  const tag = node.tag
  const p = node.props
  let attributes = ''
  const set = (name: string, value: string | number | undefined) => { if (value !== undefined) attributes += attr(name, value) }
  const local = (value: unknown, ...tags: string[]) => {
    // Definitions cannot use other definitions. In particular, prevent marker/clip cycles.
    if (inert) return undefined
    const match = typeof value === 'string' && value.length <= 72 ? LOCAL_REF.exec(value) : undefined
    const reference = match ? scope.ids.get(match[1]) : undefined
    return reference && tags.includes(reference.tag) ? `url(#${reference.id})` : undefined
  }
  const paint = (name: string, value: unknown, fallback?: string) => {
    const key = colorKey(value)
    if (key && own(COLORS, key)) set(`data-dil-${name}`, key)
    const resolved = color(value, name !== 'stop-color') ?? fallback
    set(name, resolved)
    return resolved !== undefined
  }
  const id = typeof p.id === 'string' ? scope.ids.get(p.id) : undefined
  if (id?.node === node) set('id', id.id)
  const required = own(REQUIRED_DIMENSIONS, tag)
  for (const name of own(COORDS, tag) ?? []) {
    const min = Object.hasOwn(NONNEGATIVE, name) ? 0 : -MAX_COORD
    const raw = p[name]
    const isPercent = typeof raw === 'string' && raw.endsWith('%')
    const coord = isPercent ? number(raw.slice(0, -1), min, 100) : number(raw, min, name === 'offset' ? 1 : MAX_COORD)
    if (required?.includes(name) && (coord === undefined || coord <= 0)) return undefined
    if (coord !== undefined) set(name, isPercent ? `${coord}%` : coord)
  }
  if (tag === 'path') {
    const path = typeof p.d === 'string' && p.d.length <= 8192 ? p.d.trim() : ''
    if (!PATH_CHARS.test(path)) return undefined
    const coords = path.match(PATH_NUMBERS)
    if (!coords || coords.length > 1024 || coords.some(coord => number(coord) === undefined)) return undefined
    set('d', path)
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const points = numbers(p.points, 1024)
    if (!points || points.length < (tag === 'polygon' ? 6 : 4) || points.length % 2) return undefined
    set('points', points.join(' '))
  }
  if (tag === 'marker') {
    const orient = p.orient
    set('orient', orient === 'auto' || orient === 'auto-start-reverse' ? orient : number(orient, -360, 360))
    if (p.markerUnits === 'strokeWidth' || p.markerUnits === 'userSpaceOnUse') set('markerUnits', p.markerUnits)
    set('viewBox', getViewBox(p)?.join(' '))
  }
  if (tag === 'linearGradient' || tag === 'radialGradient') {
    if (p.gradientUnits === 'objectBoundingBox' || p.gradientUnits === 'userSpaceOnUse') set('gradientUnits', p.gradientUnits)
    set('gradientTransform', transform(p.gradientTransform))
  }
  if (tag === 'clipPath' && (p.clipPathUnits === 'objectBoundingBox' || p.clipPathUnits === 'userSpaceOnUse')) set('clipPathUnits', p.clipPathUnits)
  if (tag === 'stop') {
    paint('stop-color', p.stopColor)
    set('stop-opacity', number(p.stopOpacity, 0, 1))
  }
  if (tag === 'svg' || tag === 'text' || tag === 'tspan') {
    set('font-size', number(p.fontSize, 1, 256))
    set('font-weight', p.fontWeight === 'bold' || p.fontWeight === 'normal' ? p.fontWeight : number(p.fontWeight, 100, 900))
    if (p.textAnchor === 'start' || p.textAnchor === 'middle' || p.textAnchor === 'end') set('text-anchor', p.textAnchor)
    if (p.dominantBaseline === 'middle' || p.dominantBaseline === 'central' || p.dominantBaseline === 'hanging' || p.dominantBaseline === 'alphabetic') set('dominant-baseline', p.dominantBaseline)
  }
  set('transform', transform(p.transform))
  const fill = paint('fill', p.fill, local(p.fill, 'linearGradient', 'radialGradient') ??
    (tag === 'text' && !inheritedFill ? 'currentColor' : undefined))
  paint('stroke', p.stroke, local(p.stroke, 'linearGradient', 'radialGradient'))
  set('opacity', number(p.opacity, 0, 1))
  set('fill-opacity', number(p.fillOpacity, 0, 1))
  set('stroke-opacity', number(p.strokeOpacity, 0, 1))
  set('stroke-width', number(p.strokeWidth, 0, 256))
  const dash = numbers(p.strokeDasharray, 32)
  if (dash?.every(n => n >= 0 && n <= 256)) set('stroke-dasharray', dash.join(' '))
  if (p.strokeLinecap === 'round' || p.strokeLinecap === 'square' || p.strokeLinecap === 'butt') set('stroke-linecap', p.strokeLinecap)
  if (p.strokeLinejoin === 'round' || p.strokeLinejoin === 'bevel' || p.strokeLinejoin === 'miter') set('stroke-linejoin', p.strokeLinejoin)
  if (p.fillRule === 'nonzero' || p.fillRule === 'evenodd') set('fill-rule', p.fillRule)
  set('clip-path', local(p.clipPath, 'clipPath'))
  // Markers must not inherit references into their own definitions.
  set('marker-start', tag === 'defs' ? 'none' : local(p.markerStart, 'marker'))
  set('marker-mid', tag === 'defs' ? 'none' : local(p.markerMid, 'marker'))
  set('marker-end', tag === 'defs' ? 'none' : local(p.markerEnd, 'marker'))
  return { attributes, hasFill: inheritedFill || fill }
}

function getViewBox(p: Record<string, unknown>): ViewBox | undefined {
  const values = numbers(p.viewBox, 4)
  if (values && values.length === 4 && values[2] >= 1 && values[3] >= 1 && values[2] <= MAX_DIMENSION && values[3] <= MAX_DIMENSION) return [values[0], values[1], values[2], values[3]]
  const w = number(p.width, 1, MAX_DIMENSION)
  const h = number(p.height, 1, MAX_DIMENSION)
  return w !== undefined && h !== undefined ? [0, 0, w, h] : undefined
}

function renderSvgChildren(children: DilChild[], context: RenderContext, scope: SvgScope, parent: string, depth: number, hidden: boolean, inheritedFill: boolean): Fragment {
  if (depth > MAX_DEPTH) return EMPTY
  const parts: Fragment[] = []
  const mode = SVG_ELEMENTS[parent].children
  for (const child of children) {
    if (--context.nodes < 0) break
    if (!isNode(child)) {
      if (mode === 'text') parts.push(renderPrimitive(child))
      else if (mode === 'description') parts.push({ markup: escape(primitive(child)) })
      continue
    }
    const tag = child.tag
    if (tag === 'fragment') { parts.push(renderSvgChildren(child.children, context, scope, parent, depth + 1, hidden, inheritedFill)); continue }
    const element = allowedSvgChild(parent, tag)
    if (!element) continue
    const inert = hidden || element.definition === true
    const presentation = svgAttributes(child, scope, inert, inheritedFill)
    if (!presentation) continue
    const inner = element.children ? renderSvgChildren(child.children, context, scope, tag, depth + 1, inert, presentation.hasFill) : EMPTY
    if (!inert && element.geometry && (tag !== 'text' || inner.markup)) scope.shapes += 1
    parts.push(wrap(inner, `<${tag}${presentation.attributes}>`, `</${tag}>`))
  }
  return merge(parts)
}

function renderSvg(node: DilNode, context: RenderContext, depth: number): Fragment {
  const viewBox = getViewBox(node.props)
  if (!viewBox) return EMPTY
  const scope = { ids: scopedIds(node.children, `${context.scope}-v${++context.vectorCount}`), shapes: 0 }
  const { attributes, hasFill } = svgAttributes(node, scope, false)!
  const content = renderSvgChildren(node.children, context, scope, 'svg', depth + 1, false, hasFill)
  if (!scope.shapes) return EMPTY
  context.meaningful = true
  const drawing = { viewBox, attributes, content }
  context.drawings.push(drawing)
  if (node === context.primary?.vector) context.drawing = drawing
  const width = dimension(node.props.width)
  const label = string(node.props['aria-label'], 240) ?? context.title
  return wrap(content, `<svg xmlns="http://www.w3.org/2000/svg" class="dil-vector" role="img"${attr('aria-label', label)}${attr('viewBox', viewBox.join(' '))}${attr('color', FOREGROUND)}${attr('font-family', FONT)}${attributes}${width ? attr('style', `width:${width}`) : ''}>`, '</svg>')
}

function labelLines(labels: string[], width: number, size: number) {
  const lines: string[] = []
  const limit = Math.max(4, Math.floor((width - 24) / size))
  for (const label of labels) {
    let line = ''
    let used = 0
    for (const char of label) {
      const advance = char.length === 1 && char.charCodeAt(0) < 128 ? 0.64 : 1
      if (char === '\n' || used + advance > limit) { lines.push(line.trim()); line = ''; used = 0 }
      if (char !== '\n') { line += char; used += advance }
    }
    if (line.trim()) lines.push(line.trim())
  }
  return lines
}

function standaloneSvg(drawing: Drawing, title: string, primary?: PrimaryVector) {
  const [x, y, width, height] = drawing.viewBox
  const body = drawing.content.snapshot ?? drawing.content.markup
  const viewBox = attr('viewBox', drawing.viewBox.join(' '))
  const drawingAt = (x: number, y: number) => `<svg x="${x}" y="${y}" width="${width}" height="${height}"${viewBox}${drawing.attributes}>${body}</svg>`
  const titleMarkup = `<title>${escape(title)}</title>`
  const common = ` xmlns="http://www.w3.org/2000/svg"${attr('color', FOREGROUND)}${attr('font-family', FONT)}`
  if (!primary || (!primary.before.length && !primary.after.length)) {
    return `<svg${common}${viewBox}${attr('width', width)}${attr('height', height)}>${titleMarkup}<rect class="dil-svg-paper" x="${x}" y="${y}" width="${width}" height="${height}" fill="${BACKGROUND}"/>${drawingAt(x, y)}</svg>`
  }
  const fullWidth = Math.max(width, 280)
  const size = Math.max(12, Math.min(20, Math.round(fullWidth / 30)))
  const before = labelLines(primary.before, fullWidth, size)
  const after = labelLines(primary.after, fullWidth, size)
  const lineHeight = size * 1.4
  const heightBefore = before.length ? before.length * lineHeight + 10 : 0
  const heightAfter = after.length ? after.length * lineHeight + 10 : 0
  const fullHeight = Math.ceil(heightBefore + height + heightAfter)
  const labels = (lines: string[], offset: number) => lines.map((line, i) => `<text class="dil-svg-caption" x="12" y="${(offset + size + 5 + i * lineHeight).toFixed(1)}" font-size="${size}" fill="${MUTED}">${escape(line)}</text>`).join('')
  return `<svg${common} viewBox="0 0 ${fullWidth} ${fullHeight}" width="${fullWidth}" height="${fullHeight}">${titleMarkup}<rect class="dil-svg-paper" width="${fullWidth}" height="${fullHeight}" fill="${BACKGROUND}"/>${labels(before, 0)}${drawingAt((fullWidth - width) / 2, heightBefore)}${labels(after, heightBefore + height)}</svg>`
}

const MAX_CHART_POINTS = 128
const MAX_CHART_SERIES = 8
const MAX_CHART_JSON = 128 * 1024
const CHART_COLORS = [ACCENT, '#66c6a1', '#f4b777', '#da9fea', '#fa9292', '#70cce7', '#d8cd6d', '#b0bacb']
const chartNumber = (value: unknown) => numeric(value, -1e12, 1e12)

type Series = { key: string; label: string; axisLabel?: string; suffix: string; color: string; theme: string }
type ChartPoint = { x: string | number; label: string; values: number[]; labels: string[] }

function chartJson(input: unknown) {
  let remaining = MAX_CHART_JSON
  let nodes = 12_000
  const visit = (value: unknown, depth: number): boolean => {
    if (--nodes < 0 || depth > 12 || --remaining < 0) return false
    if (typeof value === 'string') return (remaining -= value.length) >= 0
    if (typeof value === 'number') return Number.isFinite(value)
    if (value === null || typeof value === 'boolean') return true
    if (Array.isArray(value)) return value.length <= MAX_CHART_POINTS && value.every(item => visit(item, depth + 1))
    const obj = record(value)
    if (!obj) return false
    return Object.keys(obj).every(key => (remaining -= key.length) >= 0 && visit(obj[key], depth + 1))
  }
  let parsed: unknown = input
  if (typeof input === 'string') {
    if (input.length > MAX_CHART_JSON) return undefined
    try { parsed = JSON.parse(input) } catch { return undefined }
  }
  return visit(parsed, 0) ? record(parsed) : undefined
}

function formatChartValue(value: unknown) {
  return typeof value === 'string' ? value.slice(0, 160) : chartNumber(value)?.toString()
}

function renderChart(node: DilNode, context: RenderContext): Fragment {
  if (context.charts.length >= 8) return EMPTY
  const spec = chartJson(node.props.spec)
  if (!spec || spec.chartType !== 'line') return EMPTY
  const xKey = string(spec.xKey, 128)
  if (!xKey || xKey !== spec.xKey || !Array.isArray(spec.series) || !spec.series.length || spec.series.length > MAX_CHART_SERIES
    || !Array.isArray(spec.data) || !spec.data.length || spec.data.length > MAX_CHART_POINTS) return EMPTY
  const series: Series[] = []
  const keys = new Set<string>()
  let axis: string | undefined
  for (const input of spec.series) {
    const s = record(input)
    if (!s) return EMPTY
    const key = string(s.dataKey, 128)
    if (!key || key !== s.dataKey || keys.has(key)) return EMPTY
    const axisId = string(s.axisId, 128)
    if (axis !== undefined && axisId !== undefined && axis !== axisId) return EMPTY
    axis ??= axisId
    keys.add(key)
    const explicitColor = color(s.color)
    series.push({ key, label: string(s.label, 128) ?? key, axisLabel: string(s.axisLabel, 160), suffix: string(s.valueSuffix, 16) ?? '', color: explicitColor ?? CHART_COLORS[series.length], theme: explicitColor ? '' : attr('data-dil-series', series.length) })
  }
  const points: ChartPoint[] = []
  const formatted = Array.isArray(spec.formattedData) ? spec.formattedData : []
  let yMin = chartNumber(spec.yAxisMin) ?? Infinity
  let yMax = chartNumber(spec.yAxisMax) ?? -Infinity
  let xMin = Infinity
  let xMax = -Infinity
  let numericX = true
  for (const input of spec.data) {
    const row = record(input)
    const x = row && own(row, xKey)
    if (typeof x !== 'string' && (typeof x !== 'number' || chartNumber(x) === undefined)) return EMPTY
    const rowLabels = record(formatted[points.length])
    const label = formatChartValue(rowLabels && own(rowLabels, xKey)) ?? String(x).slice(0, 160)
    const values: number[] = []
    const labels: string[] = []
    for (const s of series) {
      const value = chartNumber(row && own(row, s.key))
      if (value === undefined) return EMPTY
      yMin = Math.min(yMin, value)
      yMax = Math.max(yMax, value)
      values.push(value)
      labels.push(formatChartValue(rowLabels && own(rowLabels, s.key)) ?? `${value}${s.suffix}`)
    }
    if (typeof x === 'number') { xMin = Math.min(xMin, x); xMax = Math.max(xMax, x) }
    else numericX = false
    points.push({ x, label, values, labels })
  }
  if (yMax === yMin) { yMax += 1; yMin -= 1 }
  const axisSpec = Array.isArray(spec.axes) ? spec.axes.map(record).find(input => input?.dimension === 'y' && (axis === undefined || input.id === axis)) : undefined
  const xLabel = string(spec.xAxisLabel, 160) ?? xKey
  const yLabel = string(spec.yAxisLabel, 160) ?? series.find(s => s.axisLabel)?.axisLabel
  const suffix = series.every(s => s.suffix === series[0].suffix) ? series[0].suffix : ''
  let ticks: { value: number; label: string }[] = []
  if (Array.isArray(axisSpec?.ticks) && axisSpec.ticks.length <= 12) {
    for (const raw of axisSpec.ticks) {
      const tick = record(raw)
      const value = chartNumber(tick?.value)
      if (value !== undefined && value >= yMin && value <= yMax) ticks.push({ value, label: formatChartValue(tick?.label) ?? `${value}${suffix}` })
    }
  }
  if (!ticks.length) ticks = Array.from({ length: 5 }, (_, i) => {
    const value = yMin + (yMax - yMin) * i / 4
    return { value, label: `${Number(value.toPrecision(5))}${suffix}` }
  })
  const left = yLabel ? 78 : 64
  const right = 580
  const top = 28
  const bottom = 222
  const posX = (point: ChartPoint, i: number) => {
    const fraction = numericX ? xMax === xMin ? 0.5 : (Number(point.x) - xMin) / (xMax - xMin) : points.length === 1 ? 0.5 : i / (points.length - 1)
    return (left + fraction * (right - left)).toFixed(2)
  }
  const posY = (value: number) => (bottom - ((value - yMin) / (yMax - yMin)) * (bottom - top)).toFixed(2)
  const title = string(spec.title, 160)
  const text = (x: string | number, y: string | number, label: string, anchor = 'middle') => `<text x="${x}" y="${y}" fill="${MUTED}" font-size="12" text-anchor="${anchor}">${escape(label)}</text>`
  let plot = ''
  for (const tick of ticks) {
    const y = posY(tick.value)
    plot += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${BORDER}"/>${text(left - 8, Number(y) + 4, tick.label, 'end')}`
  }
  plot += `<path d="M${left} ${top}V${bottom}H${right}" fill="none" stroke="#888888"/>`
  const tickCount = Math.min(7, points.length)
  for (let i = 0; i < tickCount; i += 1) {
    const index = tickCount === 1 ? 0 : Math.round(i * (points.length - 1) / (tickCount - 1))
    plot += text(posX(points[index], index), bottom + 19, points[index].label)
  }
  plot += text((left + right) / 2, bottom + 40, xLabel)
  if (yLabel) plot += `<g transform="rotate(-90 16 125)">${text(16, 125, yLabel)}</g>`
  for (let j = 0; j < series.length; j += 1) {
    const coords = points.map((point, i) => `${posX(point, i)},${posY(point.values[j])}`).join(' ')
    plot += `<polyline points="${coords}" fill="none"${attr('stroke', series[j].color)}${series[j].theme} stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
  }
  const dots: Fragment[] = []
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]
    for (let j = 0; j < series.length; j += 1) {
      const label = `${xLabel}: ${point.label} · ${series[j].label}: ${point.labels[j]}`
      const circle = `<circle cx="${posX(point, i)}" cy="${posY(point.values[j])}" r="4"${attr('fill', series[j].color)}${series[j].theme}`
      dots.push({ markup: `${circle} class="dil-point" tabindex="0" role="img"${attr('aria-label', label)}><title>${escape(label)}</title></circle><g class="dil-point-label">${text((left + right) / 2, 16, label.slice(0, 86))}</g>`, snapshot: `${circle}/>` })
    }
  }
  context.charts.push(spec)
  context.meaningful = true
  context.dynamic = true
  const legend = series.map(s => `<span class="dil-legend-item"><span class="dil-swatch"${attr('style', `background-color:${s.color}`)}${s.theme}></span>${escape(s.label)}</span>`).join('')
  const caption = title ? `<figcaption class="dil-title">${escape(title)}</figcaption>` : ''
  const svg = wrap(merge(dots), `<svg xmlns="http://www.w3.org/2000/svg" class="dil-vector" role="group"${attr('aria-label', title ?? context.title)} viewBox="0 0 620 270"${attr('font-family', FONT)}>${plot}`, '</svg>')
  return wrap(svg, `<figure class="dil-chart">${caption}`, `<div class="dil-legend">${legend}</div></figure>`)
}

function renderSlider(node: DilNode, context: RenderContext, previousLabel?: string): Fragment {
  const p = node.props
  const binding = record(p.value)
  const key = binding?.key
  const min = number(p.min)
  const max = number(p.max)
  const step = p.step === undefined ? 1 : number(p.step, Number.EPSILON, MAX_COORD)
  const value = numeric(binding?.value)
  if (binding?.op !== 'state' || !stateKey(key) || min === undefined || max === undefined || min >= max || step === undefined || value === undefined || value < min || value > max) return EMPTY
  const steps = (value - min) / step
  if (Math.abs(steps - Math.round(steps)) > 1e-7) return EMPTY
  const label = string(p.label, 160) ?? previousLabel ?? key
  const fill = ((value - min) / (max - min) * 100).toFixed(2)
  context.dynamic = true
  context.meaningful = true
  return {
    markup: `<input class="dil-slider" type="range"${attr('min', min)}${attr('max', max)}${attr('step', step)}${attr('value', value)}${attr('aria-label', label)}${attr('data-dil-state', key)}>`,
    snapshot: `<div class="dil-track"><div class="dil-track-fill" style="width:${fill}%"></div></div>`,
  }
}

function labelFor(node: DilNode): string | undefined {
  if (node.tag === 'label') return plainText(node.children, 160).trim() || undefined
  if (node.tag === 'row') {
    const label = node.children.find(child => isNode(child) && child.tag === 'label')
    if (label && isNode(label)) return plainText(label.children, 160).trim() || undefined
  }
}

function renderChildren(children: DilChild[], context: RenderContext, depth: number): Fragment {
  const parts: Fragment[] = []
  let previousLabel: string | undefined
  for (const child of children) {
    if (context.nodes <= 0) break
    parts.push(render(child, context, depth, previousLabel))
    previousLabel = isNode(child) ? labelFor(child) : undefined
  }
  return merge(parts)
}

function render(child: DilChild, context: RenderContext, depth: number, previousLabel?: string): Fragment {
  if (--context.nodes < 0 || depth > MAX_DEPTH) return EMPTY
  if (!isNode(child)) return renderPrimitive(child, context)
  const { tag, props, children } = child
  if (tag === 'fragment') return renderChildren(children, context, depth + 1)
  if (tag === 'svg') return renderSvg(child, context, depth)
  if (tag === 'chart') return renderChart(child, context)
  if (tag === 'slider') return renderSlider(child, context, previousLabel)
  if (tag === 'divider') return { markup: '<hr class="dil-divider">' }
  if (tag === 'spacer') return { markup: '<span class="dil-spacer" aria-hidden="true"></span>' }
  if (tag === 'icon') {
    const icon = own(ICONS, props.name)
    if (!icon) return EMPTY
    context.meaningful = true
    const style = styleFor(tag, props)
    return { markup: `<span aria-hidden="true"${style ? attr('style', style) : ''}${themeAttributes(props)}>${icon}</span>` }
  }
  if (tag === 'math') {
    const notation = string(props.value)
    if (!notation) return EMPTY
    context.meaningful = true
    return { markup: props.block === true ? `<div class="dil-math-block">${escape(notation)}</div>` : `<span>${escape(notation)}</span>` }
  }
  if (tag === 'code-block') {
    const code = plainText(children, MAX_TEXT)
    if (!code.trim()) return EMPTY
    context.meaningful = true
    return { markup: `<pre class="dil-code-block"><code class="dil-code">${escape(code)}</code></pre>` }
  }
  let html = own(HTML_TAGS, tag)
  if (tag === 'list') html = props.marker === 'number' ? 'ol' : 'ul'
  else if (tag === 'text' && props.inline === true) html = 'span'
  else if (tag === 'table-cell' && props.header === true) html = 'th'
  if (!html) return EMPTY
  const css = styleFor(tag, props)
  const className = tag === 'table-cell' ? 'cell' : tag === 'blockquote' ? 'quote' : tag
  const content = renderChildren(children, context, depth + 1)
  if (tag === 'box' && (content.markup || dimension(props.height) || dimension(props.size)) &&
      (color(props.background) || props.border === true || record(props.border))) context.meaningful = true
  return wrap(content, `<${html} class="dil-${className}"${css ? attr('style', css) : ''}${themeAttributes(props)}>${tag === 'table' ? '<tbody>' : ''}`, `${tag === 'table' ? '</tbody>' : ''}</${html}>`)
}

export type RenderedFigure = {
  kind: 'svg' | 'static-html' | 'dynamic-html'
  markup: string
  snapshot: string
  svg?: string
  vectors: string[]
  charts: unknown[]
}

export function renderFigure(node: DilNode, id: string, title: string): RenderedFigure | undefined {
  const context: RenderContext = {
    scope: `dil-${id.replace(/[^A-Za-z0-9-]/g, char => `_${char.charCodeAt(0).toString(16)}_`)}`,
    title: title.slice(0, 240), nodes: MAX_NODES, vectorCount: 0, meaningful: false, dynamic: false, charts: [], drawings: [], primary: findPrimary(node),
  }
  const content = wrap(render(node, context, 0), '<div class="dil">', '</div>')
  if (!context.meaningful) return undefined
  const svg = !context.dynamic && context.primary && context.drawing ? standaloneSvg(context.drawing, context.title, context.primary) : undefined
  const kind: 'svg' | 'static-html' | 'dynamic-html' = svg ? 'svg' : context.dynamic ? 'dynamic-html' : 'static-html'
  const vectors = svg ? [] : context.drawings.map(drawing => standaloneSvg(drawing, context.title))
  return { kind, markup: content.markup, snapshot: content.snapshot ?? content.markup, svg, vectors, charts: context.charts }
}
