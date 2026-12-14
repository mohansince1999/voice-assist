import { describe, expect, it } from 'vitest'
import { cleanTitle } from '../src/lib/chat/title'
import { dateBucket, groupByDate } from '../src/lib/utils/format'

describe('cleanTitle', () => {
  it('strips quotes, labels and trailing punctuation', () => {
    expect(cleanTitle('"React Basics Explained."')).toBe('React Basics Explained')
    expect(cleanTitle('Title: **Weekend Plans**\nextra')).toBe('Weekend Plans')
    expect(cleanTitle('  \n')).toBeNull()
    expect(cleanTitle('x'.repeat(80))).toHaveLength(60)
  })
})

describe('date grouping', () => {
  const now = new Date('2026-12-14T12:00:00').getTime()
  const day = 86_400_000
  it('buckets timestamps', () => {
    expect(dateBucket(now - 1000, now)).toBe('Today')
    expect(dateBucket(now - day, now)).toBe('Yesterday')
    expect(dateBucket(now - 3 * day, now)).toBe('Previous 7 days')
    expect(dateBucket(now - 20 * day, now)).toBe('Previous 30 days')
    expect(dateBucket(now - 90 * day, now)).toBe('Older')
  })
  it('groups in order', () => {
    const g = groupByDate([now, now - 1, now - day, now - 90 * day], (t) => t, now)
    expect(g.map((x) => [x.label, x.items.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      ['Older', 1],
    ])
  })
})
