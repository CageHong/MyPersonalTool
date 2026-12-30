import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { diffDays, weekday } from './date'
import { dayText, GRID_WEEKS, gridColumns, gridRange, rateLabel } from './habitGrid'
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
    const at = (columns: ReturnType<typeof gridColumns>, date: string) =>
      columns.find((column) => column.days.some((day) => day.date === date))
    const settings = { id: 1, effectiveFrom: '2026-07-01', target: 1, weekdays: null }
    const weekly = gridColumns(historyOf({ ...base, settingsHistory: [{ ...settings, periodType: 'weekly' }] }), null)
    assert.equal(weekly.length, GRID_WEEKS)
    assert.equal(at(weekly, '2026-08-05')?.verdict, 'achieved')
    assert.equal(at(weekly, '2026-08-05')?.verdictText, '8/3 這一週:1/1 次,達標')
    assert.equal(at(weekly, '2026-08-12')?.verdict, 'missed')
    const monthly = gridColumns(historyOf({ ...base, settingsHistory: [{ ...settings, periodType: 'monthly' }] }), 'km')
    assert.equal(at(monthly, '2026-08-01')?.month, 8)
    assert.equal(at(monthly, '2026-08-01')?.verdictText, '8 月:1/1 km,達標')
    assert.equal(at(monthly, '2026-08-12')?.verdict, null)
  })

  test('texts', () => {
    const day = { date: TODAY, count: 250, target: 2000, status: 'open' as const, level: 1 }
    assert.equal(dayText(day, 'ml'), '2026/9/16 週三:250/2000 ml,進行中')
    assert.equal(dayText({ ...day, count: 0, target: null, status: 'unscheduled' }, null), '2026/9/16 週三:沒有排定')
    assert.equal(rateLabel(18, 25), '達成率 72%(18/25)')
    assert.equal(rateLabel(0, 0), '達成率:還沒有結果')
  })
})
