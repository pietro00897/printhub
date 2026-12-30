import { expect, test } from 'vitest'
import { phoneProblem, whatsappNumber } from './phone'

test('números brasileiros viram 55 + DDD + número', () => {
  expect(whatsappNumber('(32) 99999-1234')).toBe('5532999991234')
  expect(whatsappNumber('32 3333-4444')).toBe('553233334444')
  expect(whatsappNumber('+55 (32) 99999-1234')).toBe('5532999991234')
  expect(whatsappNumber('5532999991234')).toBe('5532999991234')
  expect(whatsappNumber('0 32 99999-1234')).toBe('5532999991234')
  expect(whatsappNumber('0055 32 99999 1234')).toBe('5532999991234')
})

test('internacional com + fica como está; incompleto ou vazio não serve', () => {
  expect(whatsappNumber('+351 912 345 678')).toBe('351912345678')
  expect(whatsappNumber('99999-1234')).toBeNull()
  expect(whatsappNumber('(32) 89999-1234')).toBeNull() // celular de 9 dígitos começa com 9
  expect(whatsappNumber('')).toBeNull()
  expect(whatsappNumber(undefined)).toBeNull()
})

test('aviso do campo só quando há algo digitado que não dá para usar', () => {
  expect(phoneProblem('')).toBeUndefined()
  expect(phoneProblem('(32) 99999-1234')).toBeUndefined()
  expect(phoneProblem('1234')).toMatch(/DDD/)
})
