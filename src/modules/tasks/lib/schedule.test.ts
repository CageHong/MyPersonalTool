import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atOffset, layoutDay, offsetOf, parseWeek, timeRangeLabel, type Schedule } from './schedule'

const make = (id: number, startTime: string, durationMinutes: number, date = '2026-09-16'): Schedule => ({
  id,
  taskId: id,
  date,
  startTime,
  durationMinutes,
  note: null,
})
const shape = (schedules: Schedule[], date = '2026-09-16') =>
  layoutDay(schedules, date).map((s) => [s.schedule.id, s.start, s.end, s.column, s.columns])

test('weeks start on Monday; an unreadable week falls back to this one', () => {
  assert.equal(parseWeek('2026-09-20', '2026-01-01'), '2026-09-14')
  for (const bad of [null, 'x', '2026-02-30', '2026-9-1']) {
    assert.equal(parseWeek(bad, '2026-09-16'), '2026-09-14')
  }
})

test('offsets and dates convert both ways, also across midnight', () => {
  const s = make(1, '10:15', 30)
  assert.equal(offsetOf(s, '2026-09-14'), 2 * 1440 + 615)
  assert.deepEqual(atOffset(2 * 1440 + 615, '2026-09-14'), { date: s.date, startTime: '10:15' })
  assert.deepEqual(atOffset(-30, '2026-09-14'), { date: '2026-09-13', startTime: '23:30' })
  assert.equal(timeRangeLabel(make(1, '23:30', 60)), '23:30–00:30')
})

test('overlapping blocks sit side by side; touching ones do not', () => {
  assert.deepEqual(shape([make(1, '09:00', 60), make(2, '10:00', 60)]), [
    [1, 540, 600, 0, 1],
    [2, 600, 660, 0, 1],
  ])
  // 3 接在 2 後面用回第二欄;整串共用兩欄。4 另成一串
  assert.deepEqual(shape([make(4, '13:00', 30), make(3, '10:00', 60), make(2, '09:30', 30), make(1, '09:00', 120)]), [
    [1, 540, 660, 0, 2],
    [2, 570, 600, 1, 2],
    [3, 600, 660, 1, 2],
    [4, 780, 810, 0, 1],
  ])
})

test('a block past midnight shows on both days', () => {
  const s = make(1, '23:00', 120)
  const [today] = layoutDay([s], '2026-09-16')
  const [next] = layoutDay([s], '2026-09-17')
  assert.deepEqual([today.start, today.end, today.continues], [1380, 1440, true])
  assert.deepEqual([next.start, next.end, next.continued], [0, 60, true])
  assert.deepEqual(layoutDay([s], '2026-09-18'), [])
})
