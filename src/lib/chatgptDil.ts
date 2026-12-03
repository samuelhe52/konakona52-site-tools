import { parse } from 'acorn'
import type { ArrowFunctionExpression, BinaryExpression, CallExpression, Expression, FunctionDeclaration, Node, ObjectExpression, Program, Property, Super, VariableDeclarator } from 'acorn'

export type DilBinding =
  | { op: 'state'; key: string; value: number }
  | { op: '+' | '-' | '*' | '/'; left: number | DilBinding; right: number | DilBinding; value: number }
  | { op: 'format'; input: number | DilBinding; value: string }
export type DilChild = string | number | DilBinding | DilNode
export type DilNode = { tag: string; props: Record<string, unknown>; children: DilChild[] }

const LIMIT = {
  source: 96_000,
  tokens: 32_000,
  ast: 20_000,
  depth: 96,
  collection: 1_024,
  iterations: 128,
  work: 60_000,
  output: 30_000,
  string: 32_000,
  text: 512_000,
}
const skipped = Symbol('unsupported DIL value')
const omittedComponents = { Cite: true, FileCite: true, MemoryCite: true, Link: true, AsyncImageGroup: true }
const emptyRecord: RecordValue = new Map()

type State = Extract<DilBinding, { op: 'state' }>
type NumericBinding = Exclude<DilBinding, { op: 'format' }>
type Numeric = number | NumericBinding
type Scalar = string | number | boolean | null | undefined
type RecordValue = Map<string, Value>
type ElementValue = { tag: string; props: RecordValue; children: Value[] }
type Value = Scalar | typeof skipped | RecordValue | Value[] | DilBinding | { setter: State } | ElementValue
type Scope = { values: RecordValue; parent?: Scope }

function isBinding(value: Value): value is DilBinding {
  return typeof value === 'object' && value !== null && 'op' in value
}

function isNumeric(value: Value): value is Numeric {
  return typeof value === 'number' || (isBinding(value) && value.op !== 'format')
}

function numericValue(value: Numeric): number {
  return typeof value === 'number' ? value : value.value
}

function isScalar(value: Value): value is Scalar {
  return value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function safeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'prototype' && key !== 'constructor'
}

function owner(scope: Scope, name: string): Scope | undefined {
  for (let current: Scope | undefined = scope; current; current = current.parent) {
    if (current.values.has(name)) return current
  }
}

function memberName(node: Expression | Super, root: string, scope: Scope): string | undefined {
  if (node.type === 'MemberExpression' && !node.computed && !node.optional &&
      node.object.type === 'Identifier' && node.object.name === root && !owner(scope, root) &&
      node.property.type === 'Identifier') return node.property.name
}

function isCall(node: Expression, root: string, name: string, scope: Scope): node is CallExpression {
  return node.type === 'CallExpression' && !node.optional && memberName(node.callee, root, scope) === name
}

// Recognize the generated helper, not a function merely named __dilSafe.
function isSafeHelper(node: FunctionDeclaration): boolean {
  const [evaluate, fallback] = node.params
  const [body] = node.body.body
  if (node.id.name !== '__dilSafe' || node.async || node.generator || node.params.length !== 2 ||
      evaluate.type !== 'Identifier' || fallback.type !== 'Identifier' || evaluate.name === fallback.name ||
      node.body.body.length !== 1 || body.type !== 'TryStatement' || body.finalizer || !body.handler || body.handler.param ||
      body.block.body.length !== 1 || body.handler.body.body.length !== 1) return false
  const [success] = body.block.body
  const [failure] = body.handler.body.body
  const call = success.type === 'ReturnStatement' ? success.argument : undefined
  return call?.type === 'CallExpression' && !call.optional && call.arguments.length === 0 &&
    call.callee.type === 'Identifier' && call.callee.name === evaluate.name &&
    failure.type === 'ReturnStatement' && failure.argument?.type === 'Identifier' && failure.argument.name === fallback.name
}

function checkAst(root: Node): void {
  let count = 0
  function visit(node: object, depth: number): void {
    if (++count > LIMIT.ast || depth > LIMIT.depth) throw new RangeError('DIL AST limit')
    for (const field of Object.values(node)) {
      if (Array.isArray(field)) {
        for (const item of field) if (item && typeof item === 'object' && typeof item.type === 'string') visit(item, depth + 1)
      } else if (field && typeof field === 'object' && typeof field.type === 'string') {
        visit(field, depth + 1)
      }
    }
  }
  visit(root, 0)
}

class Interpreter {
  unsupported = false
  private work = 0
  private text = 0
  private output = 0
  private outputText = 0
  private helper = false
  private readonly stateKeys = new Set<string>()
  private readonly constants: Value

  constructor(constants: Record<string, unknown>) {
    this.constants = this.importData(constants, 0)
  }

  private fail(): typeof skipped {
    this.unsupported = true
    return skipped
  }

  private step(amount = 1): void {
    this.work += amount
    if (this.work > LIMIT.work) throw new RangeError('DIL work limit')
  }

  private checkedString(value: string): string {
    this.text += value.length
    if (value.length > LIMIT.string || this.text > LIMIT.text) throw new RangeError('DIL string limit')
    return value
  }

  // Constants are JSON data. Copy own data properties into interpreter-owned records.
  private importData(value: unknown, depth: number): Value {
    this.step()
    if (depth > LIMIT.depth) throw new RangeError('DIL constants depth limit')
    if (typeof value === 'string') return this.checkedString(value)
    if (value === null) return null
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return Number.isFinite(value) ? value : this.fail()
    if (!value || typeof value !== 'object') return this.fail()
    if (Array.isArray(value)) {
      if (value.length > LIMIT.collection) throw new RangeError('DIL array limit')
      const items: Value[] = []
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, i)
        items.push(descriptor && 'value' in descriptor ? this.importData(descriptor.value, depth + 1) : this.fail())
      }
      return items
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return this.fail()
    const record: RecordValue = new Map()
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue
      this.step()
      if (record.size >= LIMIT.collection) throw new RangeError('DIL object limit')
      if (!safeKey(key)) { this.fail(); continue }
      this.checkedString(key)
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      record.set(key, descriptor && 'value' in descriptor ? this.importData(descriptor.value, depth + 1) : this.fail())
    }
    return record
  }

  run(program: Program): DilChild[] {
    const scope: Scope = { values: new Map() }
    let render: CallExpression | undefined
    for (const statement of program.body) {
      if (statement.type === 'EmptyStatement') continue
      if (!this.helper && statement.type === 'FunctionDeclaration' && isSafeHelper(statement)) {
        this.helper = true
      } else if (!render && statement.type === 'ExpressionStatement' && isCall(statement.expression, 'DIL', 'render', scope)) {
        render = statement.expression
      } else {
        this.fail()
        return []
      }
    }
    const argument = render?.arguments[0]
    if (!argument || render?.arguments.length !== 1 || argument.type === 'SpreadElement') {
      this.fail()
      return []
    }
    const nodes: DilChild[] = []
    this.append(this.evaluate(argument, scope), nodes, 0, true)
    return nodes
  }

  private evaluate(node: Expression, scope: Scope): Value {
    this.step()
    switch (node.type) {
      case 'Literal': {
        const value = node.value
        if (typeof value === 'string') return this.checkedString(value)
        if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value
        return this.fail()
      }
      case 'Identifier': {
        const source = owner(scope, node.name)
        if (!source) return node.name === 'undefined' ? undefined : this.fail()
        const value = source.values.get(node.name)
        return value === skipped ? this.fail() : value
      }
      case 'ArrayExpression': {
        if (node.elements.length > LIMIT.collection) throw new RangeError('DIL array limit')
        const items: Value[] = []
        for (const element of node.elements) {
          if (!element) return this.fail()
          if (element.type === 'SpreadElement') {
            const values = this.evaluate(element.argument, scope)
            if (!Array.isArray(values)) return this.fail()
            if (items.length + values.length > LIMIT.collection) throw new RangeError('DIL array limit')
            this.step(values.length)
            items.push(...values)
          } else {
            if (items.length >= LIMIT.collection) throw new RangeError('DIL array limit')
            items.push(this.evaluate(element, scope))
          }
        }
        return items
      }
      case 'ObjectExpression': return this.object(node, scope)
      case 'MemberExpression': {
        if (node.object.type === 'Super' || node.property.type === 'PrivateIdentifier') return this.fail()
        const object = this.evaluate(node.object, scope)
        if (node.optional && object == null) return undefined
        const key = node.computed ? this.evaluate(node.property, scope) : node.property.type === 'Identifier' ? node.property.name : skipped
        if (typeof key !== 'string' && typeof key !== 'number') return this.fail()
        const name = String(key)
        if (node.computed) this.step(Math.ceil(name.length / 64))
        if (!safeKey(name)) return this.fail()
        if (object instanceof Map) return object.get(name)
        if (Array.isArray(object)) {
          if (name === 'length') return object.length
          if (name.length <= 10 && /^(?:0|[1-9]\d*)$/.test(name)) return object[Number(name)]
        }
        return this.fail()
      }
      case 'ChainExpression': return node.expression.type === 'MemberExpression' ? this.evaluate(node.expression, scope) : this.fail()
      case 'ConditionalExpression': {
        const test = this.evaluate(node.test, scope)
        return isScalar(test) ? this.evaluate(test ? node.consequent : node.alternate, scope) : this.fail()
      }
      case 'LogicalExpression': {
        const left = this.evaluate(node.left, scope)
        if (left === skipped) return skipped
        if (node.operator === '??') return left == null ? this.evaluate(node.right, scope) : left
        if (!isScalar(left)) return this.fail()
        return (node.operator === '&&' ? left : !left) ? this.evaluate(node.right, scope) : left
      }
      case 'UnaryExpression': {
        const value = this.evaluate(node.argument, scope)
        if (node.operator === '!' && isScalar(value)) return !value
        if (node.operator === '+' && isNumeric(value)) return value
        if (node.operator === '-' && isNumeric(value)) return this.arithmetic('*', -1, value)
        return this.fail()
      }
      case 'BinaryExpression': return this.binary(node, scope)
      case 'TemplateLiteral': {
        let text = node.quasis[0].value.cooked
        if (text == null) return this.fail()
        for (let i = 0; i < node.expressions.length; i++) {
          const value = this.evaluate(node.expressions[i], scope)
          const next = node.quasis[i + 1].value.cooked
          if (!isScalar(value) || next == null) return this.fail()
          text += String(value) + next
          if (text.length > LIMIT.string) throw new RangeError('DIL template limit')
        }
        return this.checkedString(text)
      }
      case 'CallExpression': return this.call(node, scope)
      default: return this.fail()
    }
  }

  private object(node: ObjectExpression, scope: Scope, tag?: string): RecordValue | typeof skipped {
    if (node.properties.length > LIMIT.collection) throw new RangeError('DIL object limit')
    const object: RecordValue = new Map()
    for (const property of node.properties) {
      this.step()
      if (property.type !== 'Property') return this.fail()
      const key = this.propertyKey(property, scope)
      if (key === undefined || object.has(key)) return this.fail()
      if (tag !== undefined && /^on/i.test(key) && !(tag === 'slider' && key === 'onChange')) continue
      if (property.method || property.kind !== 'init') return this.fail()
      object.set(key, this.evaluate(property.value, scope))
    }
    return object
  }

  private propertyKey(property: Property, scope: Scope): string | undefined {
    const value = !property.computed && property.key.type === 'Identifier'
      ? property.key.name
      : this.evaluate(property.key, scope)
    if (typeof value !== 'string' && typeof value !== 'number') return undefined
    const key = String(value)
    return safeKey(key) ? key : undefined
  }

  private binary(node: BinaryExpression, scope: Scope): Value {
    if (node.left.type === 'PrivateIdentifier') return this.fail()
    const left = this.evaluate(node.left, scope)
    const right = this.evaluate(node.right, scope)
    if (left === skipped || right === skipped) return skipped
    switch (node.operator) {
      case '+':
        if ((typeof left === 'string' || typeof right === 'string') && isScalar(left) && isScalar(right)) {
          return this.checkedString(String(left) + String(right))
        }
        if (isNumeric(left) && isNumeric(right)) return this.arithmetic('+', left, right)
        break
      case '-': case '*': case '/':
        if (isNumeric(left) && isNumeric(right)) return this.arithmetic(node.operator, left, right)
        break
      case '%': case '**': {
        if (typeof left !== 'number' || typeof right !== 'number') break
        const value = node.operator === '%' ? left % right : left ** right
        return Number.isFinite(value) ? value : this.fail()
      }
      case '===': case '!==': case '==': case '!=': {
        if (isBinding(left) || isBinding(right)) break
        const strict = node.operator === '===' || node.operator === '!=='
        if (!strict && left != null && right != null && typeof left !== typeof right) break
        if (typeof left === 'string' && typeof right === 'string') this.step(Math.ceil(Math.min(left.length, right.length) / 64))
        const equal = left === right || (!strict && left == null && right == null)
        return node.operator === '===' || node.operator === '==' ? equal : !equal
      }
      case '<': case '<=': case '>': case '>=':
        if ((typeof left === 'number' && typeof right === 'number') || (typeof left === 'string' && typeof right === 'string')) {
          if (typeof left === 'string' && typeof right === 'string') this.step(Math.ceil(Math.min(left.length, right.length) / 64))
          if (node.operator === '<') return left < right
          if (node.operator === '<=') return left <= right
          if (node.operator === '>') return left > right
          return left >= right
        }
        break
    }
    return this.fail()
  }

  private arithmetic(op: '+' | '-' | '*' | '/', left: Numeric, right: Numeric): Value {
    const a = numericValue(left)
    const b = numericValue(right)
    const value = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b
    if (!Number.isFinite(value)) return this.fail()
    return typeof left === 'number' && typeof right === 'number' ? value : { op, left, right, value }
  }

  private call(node: CallExpression, scope: Scope): Value {
    if (node.optional) return this.fail()
    const { callee, arguments: args } = node
    const [first, second] = args
    if (memberName(callee, '__dil', scope) === 'jsx') return this.jsx(args, scope)
    if (memberName(callee, 'DIL', scope) === 'useConstants' && args.length === 0) return this.constants
    if (memberName(callee, 'DIL', scope) === 'useAppData' && args.length === 1 && first.type === 'ArrowFunctionExpression') {
      return this.lambda(first, scope, [new Map()])
    }
    if (callee.type === 'Identifier' && callee.name === '__dilSafe' && this.helper && !owner(scope, callee.name) &&
        args.length === 2 && first.type === 'ArrowFunctionExpression' && second.type !== 'SpreadElement') {
      const result = this.lambda(first, scope, [])
      return result === skipped ? this.evaluate(second, scope) : result
    }
    if (callee.type !== 'MemberExpression' || callee.computed || callee.optional || callee.object.type === 'Super' ||
        callee.property.type !== 'Identifier') return this.fail()
    const method = callee.property.name
    if (method === 'from' && memberName(callee, 'Array', scope) === method && args.length === 1 && first.type !== 'SpreadElement') {
      const source = this.evaluate(first, scope)
      if (!(source instanceof Map)) return this.fail()
      const length = source.get('length')
      if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) return this.fail()
      if (length > LIMIT.iterations) throw new RangeError('DIL array iteration limit')
      this.step(length)
      return Array.from({ length }, (_, index) => source.get(String(index)))
    }
    if ((method === 'max' || method === 'min') && memberName(callee, 'Math', scope) === method) {
      let result = method === 'max' ? -Infinity : Infinity
      for (const arg of args) {
        if (arg.type === 'SpreadElement') {
          const values = this.evaluate(arg.argument, scope)
          if (!Array.isArray(values)) return this.fail()
          for (const n of values) {
            this.step()
            if (typeof n !== 'number') return this.fail()
            result = method === 'max' ? Math.max(result, n) : Math.min(result, n)
          }
        } else {
          const n = this.evaluate(arg, scope)
          if (typeof n !== 'number') return this.fail()
          result = method === 'max' ? Math.max(result, n) : Math.min(result, n)
        }
      }
      return Number.isFinite(result) ? result : this.fail()
    }
    if (method !== 'map' && method !== 'startsWith' && method !== 'toFixed' && method !== 'toLocaleString') return this.fail()
    const receiver = this.evaluate(callee.object, scope)
    if (method === 'map' && Array.isArray(receiver) && args.length === 1 && first.type === 'ArrowFunctionExpression') {
      if (receiver.length > LIMIT.iterations) throw new RangeError('DIL array iteration limit')
      if (!this.lambdaParameters(first, 3)) return this.fail()
      return receiver.map((value, index) => this.lambda(first, scope, [value, index, receiver]))
    }
    if (args.length !== 1 || first.type === 'SpreadElement') return this.fail()
    const option = this.evaluate(first, scope)
    if (method === 'startsWith' && typeof receiver === 'string' && typeof option === 'string') {
      this.step(Math.ceil(Math.min(receiver.length, option.length) / 64))
      return receiver.startsWith(option)
    }
    if (method === 'toFixed' && typeof receiver === 'number' && typeof option === 'number' &&
        Number.isInteger(option) && option >= 0 && option <= 12) return this.checkedString(receiver.toFixed(option))
    if (method === 'toLocaleString' && isNumeric(receiver) && option === 'en-US') {
      const value = this.checkedString(numericValue(receiver).toLocaleString('en-US'))
      return typeof receiver === 'number' ? value : { op: 'format', input: receiver, value }
    }
    return this.fail()
  }

  private lambdaParameters(lambda: ArrowFunctionExpression, max: number): boolean {
    if (lambda.async || lambda.generator || lambda.params.length > max) return false
    for (let i = 0; i < lambda.params.length; i++) {
      const param = lambda.params[i]
      if (param.type !== 'Identifier') return false
      for (let j = 0; j < i; j++) {
        const previous = lambda.params[j]
        if (previous.type === 'Identifier' && previous.name === param.name) return false
      }
    }
    return true
  }

  private lambda(lambda: ArrowFunctionExpression, parent: Scope, args: Value[]): Value {
    this.step()
    if (!this.lambdaParameters(lambda, args.length)) return this.fail()
    const scope: Scope = { values: new Map(), parent }
    for (const [index, param] of lambda.params.entries()) {
      if (param.type === 'Identifier') scope.values.set(param.name, args[index])
    }
    if (lambda.body.type !== 'BlockStatement') return this.evaluate(lambda.body, scope)
    const declarations: VariableDeclarator[] = []
    let result: Expression | undefined
    // Reserve locals before evaluating initializers so a shadowed intrinsic is never recognized.
    for (const statement of lambda.body.body) {
      this.step()
      if (statement.type === 'EmptyStatement') continue
      if (result !== undefined) return this.fail()
      if (statement.type === 'ReturnStatement' && statement.argument) {
        result = statement.argument
      } else if (statement.type === 'VariableDeclaration' && statement.kind === 'const') {
        for (const declaration of statement.declarations) {
          this.step()
          const pattern = declaration.id
          const ids = pattern.type === 'Identifier' ? [pattern] : pattern.type === 'ArrayPattern' && pattern.elements.length === 2 ? pattern.elements : []
          if (!declaration.init || ids.length === 0) return this.fail()
          for (const id of ids) {
            if (id?.type !== 'Identifier' || scope.values.has(id.name)) return this.fail()
            scope.values.set(id.name, skipped)
          }
          declarations.push(declaration)
        }
      } else return this.fail()
    }
    if (!result) return this.fail()
    for (const { id, init } of declarations) {
      if (!init) return this.fail()
      if (id.type === 'Identifier') scope.values.set(id.name, this.evaluate(init, scope))
      else if (id.type === 'ArrayPattern') this.state(id, init, scope)
    }
    return this.evaluate(result, scope)
  }

  private state(pattern: Extract<VariableDeclarator['id'], { type: 'ArrayPattern' }>, init: Expression, scope: Scope): void {
    const [current, setter] = pattern.elements
    if (current?.type !== 'Identifier' || setter?.type !== 'Identifier' || !isCall(init, 'DIL', 'useState', scope) || init.arguments.length !== 2) {
      this.fail()
      return
    }
    const [initial, options] = init.arguments
    const value = initial.type !== 'SpreadElement' && this.evaluate(initial, scope)
    const config = options.type !== 'SpreadElement' && this.evaluate(options, scope)
    const key = config instanceof Map ? config.get('key') : undefined
    if (typeof value !== 'number' || typeof key !== 'string' || !key || key.length > 64 || !safeKey(key) || this.stateKeys.has(key)) {
      this.fail()
      return
    }
    this.stateKeys.add(key)
    const state: State = { op: 'state', key, value }
    scope.values.set(current.name, state)
    scope.values.set(setter.name, { setter: state })
  }

  private jsx(args: CallExpression['arguments'], scope: Scope): Value {
    const [component, rawProps] = args
    if (!component || component.type === 'SpreadElement' || !rawProps || rawProps.type === 'SpreadElement') return this.fail()
    if (component.type === 'Identifier' && Object.hasOwn(omittedComponents, component.name) && !owner(scope, component.name)) return null
    if (component.type === 'ArrowFunctionExpression' && args.length === 2) {
      const props = this.evaluate(rawProps, scope)
      if (props !== null && (!(props instanceof Map) || (props.size !== 0 && (props.size !== 1 || !props.has('key') || !isScalar(props.get('key')))))) {
        return this.fail()
      }
      return this.lambda(component, scope, [])
    }
    const tag = memberName(component, '__dil', scope) === 'Fragment' ? 'fragment' : component.type === 'Literal' ? component.value : undefined
    if (typeof tag !== 'string' || !/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(tag)) return this.fail()
    const raw = rawProps.type === 'ObjectExpression' ? this.object(rawProps, scope, tag) : this.evaluate(rawProps, scope)
    const props = raw === null ? emptyRecord : raw
    if (!(props instanceof Map)) return this.fail()
    if (tag === 'slider') {
      const value = props.get('value')
      const setter = props.get('onChange')
      const min = props.get('min')
      const max = props.get('max')
      const step = props.get('step')
      if (!isBinding(value) || value.op !== 'state' || !setter || typeof setter !== 'object' || !('setter' in setter) ||
          setter.setter !== value || typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(max - min) ||
          value.value < min || value.value > max || (step !== undefined && (typeof step !== 'number' || step <= 0))) return this.fail()
    }
    const children: Value[] = []
    for (let i = 2; i < args.length; i++) {
      const arg = args[i]
      if (arg.type === 'SpreadElement') {
        const list = this.evaluate(arg.argument, scope)
        if (!Array.isArray(list)) { this.fail(); continue }
        children.push(list)
      } else {
        children.push(this.evaluate(arg, scope))
      }
    }
    return { tag, props, children }
  }

  private emit(depth: number, chars = 0): void {
    this.outputText += chars
    if (++this.output > LIMIT.output || depth > LIMIT.depth || this.outputText > LIMIT.text) throw new RangeError('DIL output limit')
  }

  // Count each occurrence, not just distinct values: aliases can otherwise expand exponentially downstream.
  private countBinding(binding: DilBinding, depth: number): void {
    this.emit(depth, binding.op === 'state' ? binding.key.length : binding.op === 'format' ? binding.value.length : 0)
    switch (binding.op) {
      case 'state': break
      case 'format':
        if (typeof binding.input !== 'number') this.countBinding(binding.input, depth + 1)
        break
      default:
        if (typeof binding.left !== 'number') this.countBinding(binding.left, depth + 1)
        if (typeof binding.right !== 'number') this.countBinding(binding.right, depth + 1)
    }
  }

  private exportProp(value: Value, depth: number): unknown {
    this.emit(depth, typeof value === 'string' ? value.length : 0)
    if (isScalar(value) || value === skipped) return value
    if (isBinding(value)) {
      this.countBinding(value, depth)
      return value
    }
    if (Array.isArray(value)) {
      const items: unknown[] = []
      for (const item of value) {
        const exported = this.exportProp(item, depth + 1)
        if (exported === skipped) return skipped
        items.push(exported)
      }
      return items
    }
    if (value instanceof Map) return this.exportRecord(value, depth)
    return this.fail()
  }

  private exportRecord(value: RecordValue, depth: number, stripHandlers = false): Record<string, unknown> | typeof skipped {
    const props: Record<string, unknown> = Object.create(null)
    for (const [key, item] of value) {
      if (stripHandlers && /^on/i.test(key)) continue
      this.emit(depth, key.length)
      const exported = this.exportProp(item, depth + 1)
      if (exported === skipped) return skipped
      if (exported !== undefined) props[key] = exported
    }
    return props
  }

  private append(value: Value, children: DilChild[], depth: number, flattenFragments = false): void {
    this.emit(depth, typeof value === 'string' ? value.length : 0)
    if (typeof value === 'string' || typeof value === 'number') {
      children.push(value)
    } else if (isBinding(value)) {
      this.countBinding(value, depth)
      children.push(value)
    } else if (Array.isArray(value)) {
      for (const item of value) this.append(item, children, depth + 1, flattenFragments)
    } else if (value && typeof value === 'object' && 'tag' in value) {
      if (flattenFragments && value.tag === 'fragment') {
        this.append(value.children, children, depth + 1, true)
        return
      }
      const props = this.exportRecord(value.props, depth + 1, true)
      if (props === skipped) return
      const node: DilNode = { tag: value.tag, props, children: [] }
      this.append(value.children, node.children, depth + 1)
      children.push(node)
    } else if (!isScalar(value) && value !== skipped) {
      this.fail()
    }
  }
}

type ParsedDil = { nodes: DilChild[]; unsupported: boolean }
const parsedSources = new WeakMap<object, ParsedDil>()

function parseDil(code: string, constants: Record<string, unknown>): ParsedDil {
  if (code.length > LIMIT.source) return { nodes: [], unsupported: true }
  try {
    let tokens = 0
    const program = parse(code, {
      ecmaVersion: 2023,
      onToken: () => { if (++tokens > LIMIT.tokens) throw new RangeError('DIL token limit') },
    })
    checkAst(program)
    const interpreter = new Interpreter(constants)
    const nodes = interpreter.run(program)
    return { nodes, unsupported: interpreter.unsupported }
  } catch {
    return { nodes: [], unsupported: true }
  }
}

export function readDil(source: Record<string, unknown>): ParsedDil {
  const cached = parsedSources.get(source)
  if (cached) return cached
  const { code, constants, renderer } = source
  const parsed = renderer === 'dil-v2' && typeof code === 'string'
    ? parseDil(code, constants && typeof constants === 'object' && !Array.isArray(constants) ? constants as Record<string, unknown> : {})
    : { nodes: [], unsupported: true }
  parsedSources.set(source, parsed)
  return parsed
}
