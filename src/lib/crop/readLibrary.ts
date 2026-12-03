import type {AnyNode, ObjectExpression, Property} from 'acorn'
import type {RatioUnits} from './presets.ts'

import {libraryHeader} from './presetCode.ts'
import {PresetBook} from './presets.ts'

function numberValue(node: AnyNode): number {
  let value: number
  if (node.type === 'Literal' && typeof node.value === 'number') {
    value = node.value
  } else if (node.type === 'UnaryExpression' && (node.operator === '-' || node.operator === '+')) {
    const operand = numberValue(node.argument)
    value = node.operator === '-' ? -operand : operand
  } else if (node.type === 'BinaryExpression' && (node.operator === '/' || node.operator === '*')) {
    const left = numberValue(node.left)
    const right = numberValue(node.right)
    value = node.operator === '/' ? left / right : left * right
  } else {
    throw new Error('Expected a number or a fraction made from numeric literals.')
  }
  if (!Number.isFinite(value)) throw new Error('Preset numbers must be finite.')
  return value
}

function propertyName({key, computed}: Property) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  throw new Error('Expected a literal property name.')
}

function objectValue(node: ObjectExpression): Record<string, unknown> {
  return Object.fromEntries(node.properties.map(property => {
    if (property.type !== 'Property' || property.kind !== 'init' || property.method || property.shorthand) {
      throw new Error('Libraries may only contain ordinary data properties.')
    }
    const key = propertyName(property)
    if (key === '__proto__' && !property.computed) throw new Error('Use ["__proto__"] for a literal key named __proto__.')
    const value = property.value
    return [key, value.type === 'ObjectExpression' ? objectValue(value) : numberValue(value)]
  }))
}

/** Read the data in a downloaded module without importing or executing the selected file. */
export async function readLibrary(text: string, unitsForUnmarked?: () => Promise<RatioUnits>) {
  const source = text.trimStart()
  if (source.startsWith('{')) return PresetBook.parse(source, 'percent') // Crop desk only exported JSON before switching units.
  const {parse} = await import('acorn')
  const {body} = parse(source, {ecmaVersion: 'latest', sourceType: 'module'})
  const [statement] = body
  if (body.length !== 1 || statement?.type !== 'ExportDefaultDeclaration' || statement.declaration.type !== 'ObjectExpression') {
    throw new Error('Expected a preset library module with a single “export default {…}”.')
  }
  const data = objectValue(statement.declaration)
  const book = PresetBook.fromData(data)
  if (!unitsForUnmarked || source.split('\n', 1)[0].trimEnd() === libraryHeader) return book
  const hasRatio = book.keys().some(entry => book.names(entry).some(name => book.get(entry, name)?.ratio !== undefined))
  if (hasRatio && await unitsForUnmarked() === 'percent') return PresetBook.fromData(data, 'percent')
  return book
}
