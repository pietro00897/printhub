import { expect, test } from 'vitest'
import { MSG, defaultFolders, extensionsText, validateFolders, validatePath } from './watchFoldersValidation'

test.each([
  ['', MSG.empty],
  ['   ', MSG.empty],
  ['Fatiados\\x', MSG.relative],
  ['.\\x', MSG.relative],
  ['\\\\servidor\\pasta', MSG.network],
  ['//servidor/pasta', MSG.network],
  ['C:\\a\\..\\b', MSG.dotdot],
  ['%TEMP%/../x', MSG.dotdot],
  ['C:\\a\u0007b', MSG.control],
  [`C:\\${'a'.repeat(499)}`, MSG.tooLong],
])('recusa %j', (path, msg) => {
  expect(validatePath(path)).toBe(msg)
})

test.each(['C:\\Fatiados', 'c:/fatiados', '%TEMP%\\orca', '%APPDATA%', '~', '~/Downloads', `C:\\${'a'.repeat(497)}`])('aceita %j', (path) => {
  expect(validatePath(path)).toBeNull()
})

test('/ absoluto só vale fora do Windows', () => {
  expect(validatePath('/home/x')).toBe(MSG.relative)
  expect(validatePath('/home/x', 'linux')).toBeNull()
})

test('duplicado ignora caixa, / e \\, barra final e espaços', () => {
  const r = validateFolders([{ path: 'C:\\Fatiados' }, { path: 'c:/fatiados/' }, { path: ' C:\\FATIADOS ' }, { path: 'D:\\Outra' }])
  expect(r).toEqual([null, MSG.duplicate, MSG.duplicate, null])
})

test('erro próprio vem antes de duplicado', () => {
  expect(validateFolders([{ path: '' }, { path: '' }])).toEqual([MSG.empty, MSG.empty])
})

test('extensões e padrões', () => {
  expect(extensionsText(['.3mf'])).toBe('.3mf')
  expect(extensionsText(['.3mf', '.gcode', '.gx'])).toBe('.3mf, .gcode e .gx')
  expect(defaultFolders('win32')).toHaveLength(2)
  expect(defaultFolders('linux')).toEqual([])
})
