import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { addDays } from './date'
import { streakOf, type HabitSettingsEntry } from './habit'
import { applyCounts, historyOf, type HistoryInput } from './habitHistory'

// 規則見 docs/tasks/decisions.md §6m。2026-09-16 是星期三,該週從 09-14(一)開始
const TODAY = '2026-09-16'
const MON = 1 << 0
const WED = 1 << 2

let nextId = 1
function setting(
  effectiveFrom: string,
  periodType: HabitSettingsEntry['periodType'],
  target: number | null,
  weekdays: number | null = null,
): HabitSettingsEntry {
  return { id: nextId++, effectiveFrom, periodType, target, weekdays }
}
const log = (date: string, amount = 1) => ({ date, amount })

function run(input: Partial<HistoryInput> & Pick<HistoryInput, 'settingsHistory'>) {
  return historyOf({ logs: [], pauses: [], from: '2026-09-07', to: '2026-09-20', today: TODAY, ...input })
}
const statusOf = (result: ReturnType<typeof run>, date: string) => result.days.find((d) => d.date === date)?.status

describe('historyOf days', () => {
  test('daily: before, achieved, missed, open and future are distinct', () => {
    const result = run({
      settingsHistory: [setting('2026-09-13', 'daily', 2)],
      logs: [log('2026-09-14', 2), log('2026-09-15'), log(TODAY)],
    })
    assert.equal(result.days.length, 14)
    assert.equal(result.startedOn, '2026-09-13')
    assert.equal(statusOf(result, '2026-09-12'), 'before')
    assert.equal(statusOf(result, '2026-09-13'), 'missed')
    assert.equal(statusOf(result, '2026-09-14'), 'achieved')
    assert.equal(statusOf(result, '2026-09-15'), 'missed')
    assert.equal(statusOf(result, TODAY), 'open')
    assert.equal(statusOf(result, '2026-09-17'), 'future')
  })

  test('level: 0 for nothing, 1-3 below the target, 4 at or above it', () => {
    const result = run({
      settingsHistory: [setting('2026-09-01', 'daily', 2000)],
      logs: [log('2026-09-07', 1), log('2026-09-08', 1000), log('2026-09-09', 1999), log('2026-09-10', 2000), log('2026-09-11', 9000)],
    })
    assert.deepEqual(result.days.slice(0, 6).map((d) => d.level), [1, 2, 3, 4, 4, 0])
  })

  test('weekdays: unscheduled days are not missed', () => {
    const result = run({ settingsHistory: [setting('2026-09-01', 'weekdays', 1, MON | WED)], logs: [log('2026-09-09')] })
    assert.equal(statusOf(result, '2026-09-07'), 'missed')
    assert.equal(statusOf(result, '2026-09-08'), 'unscheduled')
    assert.equal(statusOf(result, '2026-09-09'), 'achieved')
  })

  test('weekly: days are only logged or empty, the week carries the verdict', () => {
    const result = run({
      settingsHistory: [setting('2026-09-01', 'weekly', 2)],
      logs: [log('2026-09-07'), log('2026-09-10'), log('2026-09-15')],
    })
    assert.equal(statusOf(result, '2026-09-07'), 'logged')
    assert.equal(statusOf(result, '2026-09-08'), 'empty')
    assert.deepEqual(result.periods.map((p) => [p.start, p.status]), [
      ['2026-09-07', 'achieved'],
      ['2026-09-14', 'open'],
    ])
  })

  test('record type: levels are relative to the largest day in range, no rate and no streak', () => {
    const result = run({
      settingsHistory: [setting('2026-09-01', 'daily', null)],
      logs: [log('2026-08-20', 999), log('2026-09-07', 10), log('2026-09-08', 3)],
    })
    assert.equal(result.days[0].level, 4)
    assert.equal(result.days[1].level, 1)
    assert.equal(result.counted, 0)
    assert.equal(result.longestStreak, null)
  })

  test('paused days are marked and their periods skipped', () => {
    const result = run({
      settingsHistory: [setting('2026-09-07', 'daily', 1)],
      logs: [log('2026-09-07'), log('2026-09-10')],
      pauses: [{ startDate: '2026-09-08', endDate: '2026-09-09' }],
      to: '2026-09-10',
    })
    assert.equal(statusOf(result, '2026-09-08'), 'paused')
    assert.deepEqual([result.achieved, result.counted], [2, 2])
    assert.equal(result.longestStreak, 2)
  })
})

describe('historyOf periods and stats', () => {
  test('past periods keep the target of their time', () => {
    const result = run({
      settingsHistory: [setting('2026-09-07', 'daily', 3), setting('2026-09-09', 'daily', 1)],
      logs: [log('2026-09-08'), log('2026-09-09')],
    })
    assert.equal(statusOf(result, '2026-09-08'), 'missed')
    assert.equal(statusOf(result, '2026-09-09'), 'achieved')
  })

  test('the rate leaves out the current period until it is achieved', () => {
    const settingsHistory = [setting('2026-09-14', 'daily', 1)]
    assert.deepEqual([run({ settingsHistory }).achieved, run({ settingsHistory }).counted], [0, 2])
    const done = run({ settingsHistory, logs: [log(TODAY)] })
    assert.deepEqual([done.achieved, done.counted], [1, 3])
  })

  test('longest streak covers the whole current setting, not only the range', () => {
    const logs = Array.from({ length: 10 }, (_, i) => log(addDays('2026-08-01', i)))
    const result = run({ settingsHistory: [setting('2026-08-01', 'daily', 1)], logs })
    assert.equal(result.longestStreak, 10)
  })

  test('changing the period restarts the longest streak; the unfinished old period has no verdict', () => {
    const result = run({
      settingsHistory: [setting('2026-09-01', 'weekly', 1), setting('2026-09-16', 'daily', 1)],
      logs: [log('2026-09-02'), log('2026-09-08'), log('2026-09-14'), log(TODAY)],
    })
    assert.equal(result.longestStreak, 1)
    assert.deepEqual(result.periods.map((p) => [p.periodType, p.start]), [
      ['weekly', '2026-09-07'],
      ['daily', TODAY],
    ])
  })

  test('two changes on the same day keep only the last', () => {
    const result = run({
      settingsHistory: [setting(TODAY, 'daily', 1), setting(TODAY, 'weekly', 1), setting(TODAY, 'monthly', 1)],
    })
    assert.deepEqual(result.periods.map((p) => [p.periodType, p.start, p.end]), [['monthly', '2026-09-01', '2026-09-30']])
  })

  // 判定只能有一套:往回數達成的週期,必須跟 streakOf 一樣
  test('the trailing run always equals streakOf', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const types = ['daily', 'weekly', 'monthly', 'weekdays'] as const
    for (let round = 0; round < 400; round += 1) {
      const settingsHistory = Array.from({ length: 1 + random(3) }, () => random(80))
        .sort((a, b) => b - a)
        .map((ago) => {
          const type = types[random(4)]
          const target = random(8) === 0 ? null : 1 + random(2)
          return setting(addDays(TODAY, -ago), type, target, type === 'weekdays' ? 1 + random(127) : null)
        })
      const logs = Array.from({ length: random(120) }, () => log(addDays(TODAY, -random(90)), 1 + random(2)))
      const pauseAgo = random(60)
      const pauses =
        random(2) === 0
          ? []
          : [{ startDate: addDays(TODAY, -pauseAgo), endDate: random(4) === 0 ? null : addDays(TODAY, -random(pauseAgo + 1)) }]
      const result = run({ settingsHistory, logs, pauses, from: '2026-01-01', to: TODAY })
      const expected = streakOf({ logs, settingsHistory, pauses, today: TODAY })
      if (expected === null) {
        assert.equal(result.longestStreak, null)
        continue
      }
      const current = settingsHistory.at(-1)!
      let lower = settingsHistory.length - 1
      while (
        lower > 0 &&
        settingsHistory[lower - 1].periodType === current.periodType &&
        settingsHistory[lower - 1].weekdays === current.weekdays
      ) {
        lower -= 1
      }
      let trailing = 0
      for (const period of result.periods.toReversed()) {
        if (period.periodType !== current.periodType || period.end < settingsHistory[lower].effectiveFrom) break
        if (period.status === 'missed' || period.status === 'record') break
        if (period.status === 'achieved') trailing += 1
      }
      assert.equal(trailing, expected, `round ${round}`)
      assert.ok(result.longestStreak! >= expected)
    }
  })
})

// 樂觀計數:只改計數再套用,必須跟重新計算的結果一樣
describe('applyCounts', () => {
  const week = { from: '2026-09-14', to: '2026-09-20' }
  for (const [name, settings, start, counts] of [
    ['daily', setting('2026-09-01', 'daily', 4), TODAY, [log(TODAY, 3)]],
    ['daily achieved', setting('2026-09-01', 'daily', 4), TODAY, [log(TODAY, 5)]],
    ['weekly', setting('2026-09-01', 'weekly', 4), '2026-09-14', [log(TODAY, 2), log('2026-09-14', 1)]],
    ['monthly', setting('2026-09-01', 'monthly', 4), '2026-09-01', [log(TODAY, 2)]],
    ['record', setting('2026-09-01', 'daily', null), TODAY, [log(TODAY, 9)]],
    ['weekdays on an unscheduled day', setting('2026-09-01', 'weekdays', 2, MON), '2026-09-14', [log('2026-09-14', 1)]],
  ] as const) {
    test(name, () => {
      const kept = [log('2026-09-15', 1)].filter((entry) => entry.date < start)
      const before = run({ settingsHistory: [settings], logs: [...kept, log('2026-09-14', 2)], ...week })
      const keptOld = start > '2026-09-14' ? [log('2026-09-14', 2)] : []
      const after = run({ settingsHistory: [settings], logs: [...kept, ...keptOld, ...counts], ...week })
      const applied = applyCounts(before.days, counts.map(({ date, amount }) => ({ date, count: amount })), start, TODAY)
      assert.deepEqual(applied, after.days)
    })
  }

  test('paused, unscheduled and future days stay as they are', () => {
    const { days } = run({
      settingsHistory: [setting('2026-09-01', 'daily', 1)],
      pauses: [{ startDate: '2026-09-15', endDate: null }],
      ...week,
    })
    assert.deepEqual(applyCounts(days, [], '2026-09-14', TODAY), days)
  })
})
