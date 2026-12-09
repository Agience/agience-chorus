import { describe, expect, it } from 'vitest'
import { countOf } from '../countOf'

describe('countOf', () => {
  it('uses the singular for one and the plural otherwise', () => {
    expect(countOf(0, 'artifact')).toBe('0 artifacts')
    expect(countOf(1, 'artifact')).toBe('1 artifact')
    expect(countOf(2, 'artifact')).toBe('2 artifacts')
  })

  it('takes a plural that is not the noun plus s', () => {
    expect(countOf(1, 'child', 'children')).toBe('1 child')
    expect(countOf(3, 'child', 'children')).toBe('3 children')
  })
})
