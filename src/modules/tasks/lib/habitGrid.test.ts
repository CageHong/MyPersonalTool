import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { backfillBlock, dayText, displayDays, editText, gridRange, gridWeeks, monthVerdict, rateLabel } from './habitGrid'
import { historyOf } from './habitHistory'

const TODAY = '2026-09-16'

describe('habit grid', () => {
  test('a page is exactly one month, across the year boundary', () => {
    assert.deepEqual(gridRange(TODAY, 0), { year: 2026, month: 9, from: '2026-09-01', to: '2026-09-30' })
    assert.deepEqual(gridRange('2027-01-31', 1), { year: 2026, month: 12, from: '2026-12-01', to: '2026-12-31' })
    assert.equal(gridRange('2027-03-31', 1).to, '2027-02-28')
  })

  const base = { logs: [{ date: '2026-08-05', amount: 1 }], pauses: [], today: TODAY }
  const settings = { id: 1, effectiveFrom: '2026-07-01', target: 1, weekdays: null }

  test('weeks run Monday to Sunday, padded outside the month', () => {
    const history = historyOf({ ...base, ...gridRange(TODAY, 0), settingsHistory: [{ ...settings, periodType: 'daily' }] })
    const weeks = gridWeeks(history, null)
    // 2026-09-01 是週二,09-30 是週三
    assert.equal(weeks.length, 5)
    assert.ok(weeks.every((week) => week.days.length === 7 && week.verdict === null))
    assert.deepEqual(weeks[0].days.map((day) => day?.date.slice(-2) ?? null), [null, '01', '02', '03', '04', '05', '06'])
    assert.deepEqual(weeks[4].days.map((day) => day?.date.slice(-2) ?? null), ['28', '29', '30', null, null, null, null])
  })

  test('weekly verdicts sit on their row, also in weeks shared by two months; monthly has one', () => {
    const august = { ...base, ...gridRange(TODAY, 1) }
    const weekly = historyOf({ ...august, settingsHistory: [{ ...settings, periodType: 'weekly' }] })
    const verdicts = gridWeeks(weekly, null).map((week) => week.verdict)
    // 8/1 是週六:第一列是 7/27 那一週,最後一列是 8/31 那一週
    assert.equal(verdicts[0]?.text, '7/27 這一週:0/1 次,未達標')
    assert.deepEqual(verdicts[1], { status: 'achieved', text: '8/3 這一週:1/1 次,達標' })
    assert.equal(verdicts[5]?.text, '8/31 這一週:0/1 次,未達標')
    assert.equal(monthVerdict(weekly.periods, null), null)
    const monthly = historyOf({ ...august, settingsHistory: [{ ...settings, periodType: 'monthly' }] })
    assert.equal(monthVerdict(monthly.periods, 'km')?.text, '8 月:1/1 km,達標')
    assert.ok(gridWeeks(monthly, 'km').every((week) => week.verdict === null))
  })

  test('texts', () => {
    const day = { date: TODAY, count: 250, target: 2000, status: 'open' as const, level: 1 }
    assert.equal(dayText(day, 'ml'), '2026/9/16 週三:250/2000 ml,進行中')
    assert.equal(dayText({ ...day, count: 0, target: null, status: 'unscheduled' }, null), '2026/9/16 週三:沒有排定')
    assert.equal(editText(day, 'ml'), '9/16 週三 250/2000 ml')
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
