import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { diffDays, weekday } from './date'
import { backfillBlock, dayText, displayDays, editText, GRID_WEEKS, gridWeeks, gridRange, monthEdges, rateLabel } from './habitGrid'
import { historyOf } from './habitHistory'

const TODAY = '2026-09-16'

describe('habit grid', () => {
  test('pages are whole weeks, adjacent, and page 0 ends with this week', () => {
    const now = gridRange(TODAY, 0)
    const earlier = gridRange(TODAY, 1)
    assert.equal(now.to, '2026-09-20')
    assert.equal(weekday(now.from), 1)
    assert.equal(diffDays(now.from, now.to) + 1, GRID_WEEKS * 7)
    assert.equal(diffDays(earlier.to, now.from), 1)
  })

  test('weekly verdicts sit on their week, monthly on the week with the 1st', () => {
    const base = { logs: [{ date: '2026-08-05', amount: 1 }], pauses: [], today: TODAY, ...gridRange(TODAY, 0) }
    const at = (weeks: ReturnType<typeof gridWeeks>, date: string) =>
      weeks.find((week) => week.days.some((day) => day.date === date))
    const settings = { id: 1, effectiveFrom: '2026-07-01', target: 1, weekdays: null }
    const weekly = gridWeeks(historyOf({ ...base, settingsHistory: [{ ...settings, periodType: 'weekly' }] }), null)
    assert.equal(weekly.length, GRID_WEEKS)
    assert.equal(at(weekly, '2026-08-05')?.verdict, 'achieved')
    assert.equal(at(weekly, '2026-08-05')?.verdictText, '8/3 這一週:1/1 次,達標')
    assert.equal(at(weekly, '2026-08-12')?.verdict, 'missed')
    const monthly = gridWeeks(historyOf({ ...base, settingsHistory: [{ ...settings, periodType: 'monthly' }] }), 'km')
    assert.equal(at(monthly, '2026-08-01')?.month, 8)
    assert.equal(at(monthly, '2026-08-01')?.verdictText, '8 月:1/1 km,達標')
    assert.equal(at(monthly, '2026-08-12')?.verdict, null)
  })

  test('the first row and every week with a 1st name their month', () => {
    const range = gridRange(TODAY, 0)
    const settingsHistory = [{ id: 1, effectiveFrom: '2026-07-01', periodType: 'daily' as const, target: 1, weekdays: null }]
    const weeks = gridWeeks(historyOf({ logs: [], pauses: [], today: TODAY, ...range, settingsHistory }), null)
    // 第一列 5/18 起,沒有 1 號;6/1 是週一,8/1 是週六
    assert.deepEqual(weeks.map((week) => week.month).filter((month) => month !== null), [5, 6, 7, 8, 9])
    assert.equal(weeks[0].month, 5)
  })

  test('month edges: above the first seven days, before the 1st unless it is a Monday', () => {
    assert.deepEqual(monthEdges('2026-08-01'), { above: true, before: true })
    assert.deepEqual(monthEdges('2026-06-01'), { above: true, before: false })
    assert.deepEqual(monthEdges('2026-08-07'), { above: true, before: false })
    assert.deepEqual(monthEdges('2026-08-08'), { above: false, before: false })
  })

  test('texts', () => {
    const day = { date: TODAY, count: 250, target: 2000, status: 'open' as const, level: 1 }
    assert.equal(dayText(day, 'ml'), '2026/9/16 週三:250/2000 ml,進行中')
    assert.equal(dayText({ ...day, count: 0, target: null, status: 'unscheduled' }, null), '2026/9/16 週三:沒有排定')
    assert.equal(editText(day, 'ml'), '9/16 週三\n250/2000 ml')
    assert.equal(rateLabel(18, 25), '達成率 72%(18/25)')
    assert.equal(rateLabel(0, 0), '達成率:還沒有結果')
  })
})

describe('backfill', () => {
  const history = historyOf({
    logs: [{ date: '2026-09-14', amount: 1 }],
    settingsHistory: [{ id: 1, effectiveFrom: '2026-09-14', periodType: 'daily', target: 2, weekdays: null }],
    pauses: [],
    from: '2026-09-13',
    to: '2026-09-17',
    today: TODAY,
  })
  test('unsaved edits and the current period show on top of the history', () => {
    const current = { periodStart: TODAY, periodCounts: [{ date: TODAY, count: 2 }] }
    const days = displayDays(history.days, new Map([['2026-09-14', 2]]), current, TODAY)
    assert.deepEqual(days.map((d) => [d.count, d.status]), [
      [0, 'before'],
      [2, 'achieved'],
      [0, 'missed'],
      [2, 'achieved'],
      [0, 'future'],
    ])
    assert.deepEqual(displayDays(history.days, new Map(), { periodStart: TODAY, periodCounts: [] }, TODAY), history.days)
  })
  test('blocked days say why', () => {
    assert.deepEqual(history.days.map((d) => backfillBlock(d, false) === null), [false, true, true, true, false])
    assert.notEqual(backfillBlock(history.days[1], true), null)
  })
})
