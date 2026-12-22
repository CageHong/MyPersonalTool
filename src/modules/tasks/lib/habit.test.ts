import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  isScheduled,
  periodEnd,
  periodStart,
  progressOf,
  settingsAt,
  streakOf,
  type HabitPauseEntry,
  type HabitSettingsEntry,
  type PeriodType,
} from './habit'

// 在有日光節約時間的時區跑,跨 DST 的週不能少一天。node --test 每個檔案一個 process,不影響其他檔
process.env.TZ = 'Europe/Berlin'

let nextId = 1
function setting(effectiveFrom: string, periodType: PeriodType, target: number | null): HabitSettingsEntry {
  return { id: nextId++, effectiveFrom, periodType, target, weekdays: null }
}

function logsOn(...dates: string[]) {
  return dates.map((date) => ({ date, amount: 1 }))
}

function streak(options: {
  logs: { date: string; amount: number }[]
  history: HabitSettingsEntry[]
  today: string
  pauses?: HabitPauseEntry[]
  exempt?: string[]
}) {
  return streakOf({
    logs: options.logs,
    settingsHistory: options.history,
    pauses: options.pauses ?? [],
    today: options.today,
    exempt: options.exempt,
  })
}

describe('periodStart', () => {
  test('daily is the date itself', () => {
    assert.equal(periodStart('2026-09-19', 'daily'), '2026-09-19')
  })

  test('weekly goes back to Monday', () => {
    // 2026-09-14 是星期一
    assert.equal(periodStart('2026-09-14', 'weekly'), '2026-09-14')
    assert.equal(periodStart('2026-09-20', 'weekly'), '2026-09-14')
    assert.equal(periodStart('2026-09-21', 'weekly'), '2026-09-21')
  })

  test('weekly across a month and a year boundary', () => {
    // 2026-03-01 是星期日
    assert.equal(periodStart('2026-03-01', 'weekly'), '2026-02-23')
    // 2026-01-01 是星期四
    assert.equal(periodStart('2026-01-01', 'weekly'), '2025-12-29')
  })

  test('weekly across a DST change', () => {
    // 2026-03-29 歐洲夏令時間開始,是星期日
    assert.equal(periodStart('2026-03-29', 'weekly'), '2026-03-23')
    assert.equal(periodStart('2026-03-30', 'weekly'), '2026-03-30')
  })

  test('monthly is the first of the month', () => {
    assert.equal(periodStart('2026-09-19', 'monthly'), '2026-09-01')
    assert.equal(periodStart('2026-12-31', 'monthly'), '2026-12-01')
    assert.equal(periodStart('2027-01-01', 'monthly'), '2027-01-01')
  })
})

describe('settingsAt', () => {
  const history = [setting('2026-09-01', 'weekly', 3), setting('2026-09-16', 'weekly', 2)]

  test('picks the latest entry on or before the date', () => {
    assert.equal(settingsAt(history, '2026-09-15')?.target, 3)
    assert.equal(settingsAt(history, '2026-09-16')?.target, 2)
    assert.equal(settingsAt(history, '2026-10-01')?.target, 2)
  })

  test('returns null before the first entry', () => {
    assert.equal(settingsAt(history, '2026-08-31'), null)
  })

  test('on the same day the later entry wins, regardless of array order', () => {
    const sameDay = [setting('2026-09-16', 'weekly', 5), setting('2026-09-16', 'weekly', 4)]
    assert.equal(settingsAt([...sameDay].reverse(), '2026-09-16')?.target, 4)
  })
})

describe('progressOf', () => {
  const logs = logsOn('2026-09-13', '2026-09-14', '2026-09-16', '2026-09-16', '2026-09-19')

  test('counts logs in the period only', () => {
    assert.deepEqual(progressOf(logs, { periodType: 'weekly', target: 3, weekdays: null }, '2026-09-14'), {
      count: 4,
      target: 3,
      achieved: true,
    })
  })

  test('over-achievement is not capped', () => {
    const progress = progressOf(logs, { periodType: 'weekly', target: 2, weekdays: null }, '2026-09-14')
    assert.ok(progress.count > (progress.target as number))
  })

  test('record-only habits have achieved null', () => {
    assert.deepEqual(progressOf(logs, { periodType: 'daily', target: null, weekdays: null }, '2026-09-16'), {
      count: 2,
      target: null,
      achieved: null,
    })
  })
})

describe('streakOf', () => {
  test('counts consecutive achieved periods', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19')
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 4)
  })

  test('stops at the first missed past period', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-14', '2026-09-15', '2026-09-17', '2026-09-18', '2026-09-19')
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 3)
  })

  test('the current period not yet achieved does not break the chain', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-17', '2026-09-18')
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 2)
  })

  test('paused periods are skipped and the chain continues', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-14', '2026-09-15', '2026-09-18', '2026-09-19')
    const pauses = [{ startDate: '2026-09-16', endDate: '2026-09-17' }]
    assert.equal(streak({ logs, history, pauses, today: '2026-09-19' }), 4)
  })

  test('a pause that only partly overlaps a week still skips the week', () => {
    const history = [setting('2026-08-01', 'weekly', 2)]
    // 9/7 那週只做一次,但 9/12(週六)起停止到 9/13
    const logs = logsOn('2026-08-31', '2026-09-01', '2026-09-08', '2026-09-15', '2026-09-16')
    const pauses = [{ startDate: '2026-09-12', endDate: '2026-09-13' }]
    assert.equal(streak({ logs, history, pauses, today: '2026-09-19' }), 2)
  })

  test('an ongoing pause skips the current period', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-17')
    const pauses = [{ startDate: '2026-09-18', endDate: null }]
    assert.equal(streak({ logs, history, pauses, today: '2026-09-19' }), 1)
  })

  test('exempt periods are skipped like pauses', () => {
    const history = [setting('2026-09-01', 'daily', 1)]
    const logs = logsOn('2026-09-17', '2026-09-19')
    assert.equal(streak({ logs, history, today: '2026-09-19', exempt: ['2026-09-18'] }), 2)
  })

  test('stops at the period the habit was created in', () => {
    const history = [setting('2026-09-17', 'daily', 1)]
    // 建立前的補登不算
    const logs = logsOn('2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19')
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 3)
  })

  test('record-only habits have no streak', () => {
    const history = [setting('2026-09-01', 'daily', null)]
    assert.equal(streak({ logs: logsOn('2026-09-19'), history, today: '2026-09-19' }), null)
  })

  test('changing the period type restarts the streak from the change', () => {
    // 每天做了兩週,9/16(週三)改成每週 1 次
    const history = [setting('2026-09-01', 'daily', 1), setting('2026-09-16', 'weekly', 1)]
    const logs = logsOn(...Array.from({ length: 19 }, (_, i) => `2026-09-${String(i + 1).padStart(2, '0')}`))
    // 只有 9/14 那週;9/7、8/31 那週的每日紀錄不參與
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 1)
  })

  test('changing only the target keeps the chain and judges history by the target then', () => {
    // 9/7 那週只做 2 次,當時目標 3 → 斷;9/16 降成 2 不會讓它接回來
    const history = [setting('2026-08-31', 'weekly', 3), setting('2026-09-16', 'weekly', 2)]
    const logs = logsOn(
      '2026-08-31', '2026-09-01', '2026-09-02',
      '2026-09-07', '2026-09-08',
      '2026-09-14', '2026-09-15',
    )
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 1)

    // 目標沒變時 8/31 那週照當時的 3 次判定,改目標不重算下限
    const unchanged = [setting('2026-08-31', 'weekly', 3), setting('2026-09-16', 'weekly', 2)]
    const allMet = logsOn(
      '2026-08-31', '2026-09-01', '2026-09-02',
      '2026-09-07', '2026-09-08', '2026-09-09',
      '2026-09-14', '2026-09-15',
    )
    assert.equal(streak({ logs: allMet, history: unchanged, today: '2026-09-19' }), 3)
  })

  test('a record-only habit given a target counts only periods after the change', () => {
    const history = [setting('2026-09-01', 'daily', null), setting('2026-09-17', 'daily', 1)]
    const logs = logsOn('2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19')
    assert.equal(streak({ logs, history, today: '2026-09-19' }), 3)
  })
})

// ---- 量與指定星期幾(decisions §6j「量與指定星期幾」) ----

// bit 0 = 星期一,同 task_recurrence_rule.weekdays
const MON = 1 << 0
const TUE = 1 << 1
const WED = 1 << 2
const THU = 1 << 3
const FRI = 1 << 4
const MWF = MON | WED | FRI

function weekdaysSetting(effectiveFrom: string, weekdays: number, target: number | null): HabitSettingsEntry {
  return { id: nextId++, effectiveFrom, periodType: 'weekdays', target, weekdays }
}

function amounts(...entries: [string, number][]) {
  return entries.map(([date, amount]) => ({ date, amount }))
}

describe('isScheduled', () => {
  test('checks the weekday bit, Monday is bit 0', () => {
    // 2026-09-14 是星期一
    assert.equal(isScheduled('2026-09-14', MWF), true)
    assert.equal(isScheduled('2026-09-15', MWF), false)
    assert.equal(isScheduled('2026-09-16', MWF), true)
    assert.equal(isScheduled('2026-09-20', MWF), false)
    assert.equal(isScheduled('2026-09-20', 1 << 6), true)
  })
})

describe('periodStart / periodEnd for weekdays', () => {
  test('a scheduled day is its own period', () => {
    assert.equal(periodStart('2026-09-16', 'weekdays', MWF), '2026-09-16')
    assert.equal(periodEnd('2026-09-16', 'weekdays'), '2026-09-16')
  })

  test('an unscheduled day maps to the latest scheduled day before it', () => {
    assert.equal(periodStart('2026-09-17', 'weekdays', MWF), '2026-09-16')
    // 星期日回到上週五
    assert.equal(periodStart('2026-09-13', 'weekdays', MWF), '2026-09-11')
  })
})

describe('progressOf with amounts', () => {
  test('sums amounts instead of counting rows', () => {
    const logs = amounts(['2026-09-14', 250], ['2026-09-16', 500])
    assert.deepEqual(progressOf(logs, { periodType: 'weekly', target: 1000, weekdays: null }, '2026-09-14'), {
      count: 750,
      target: 1000,
      achieved: false,
    })
    const more = [...logs, { date: '2026-09-18', amount: 250 }]
    assert.equal(progressOf(more, { periodType: 'weekly', target: 1000, weekdays: null }, '2026-09-14').achieved, true)
  })

  test('weekdays period counts only its own day, not unscheduled days after it', () => {
    const logs = amounts(['2026-09-16', 1], ['2026-09-17', 1])
    assert.deepEqual(progressOf(logs, { periodType: 'weekdays', target: 2, weekdays: MWF }, '2026-09-16'), {
      count: 1,
      target: 2,
      achieved: false,
    })
  })
})

describe('streakOf with amounts', () => {
  test('a day is achieved when the amounts add up to the target', () => {
    const history = [setting('2026-09-01', 'daily', 2000)]
    const logs = amounts(['2026-09-15', 1500], ['2026-09-15', 500], ['2026-09-16', 2000], ['2026-09-17', 1000])
    // 9/17 是今天、還沒達成,不算斷
    assert.equal(streak({ logs, history, today: '2026-09-17' }), 2)
  })
})

describe('streakOf for weekdays', () => {
  test('unscheduled days neither count nor break', () => {
    // 9/1 是星期二;排定日從 9/2 開始,9/4(五)沒做
    const history = [weekdaysSetting('2026-09-01', MWF, 1)]
    const logs = logsOn('2026-09-02', '2026-09-07', '2026-09-09', '2026-09-11', '2026-09-14', '2026-09-16')
    assert.equal(streak({ logs, history, today: '2026-09-17' }), 5)
  })

  test('on an unscheduled day the last scheduled day is already over: missing it breaks', () => {
    const history = [weekdaysSetting('2026-09-01', MWF, 1)]
    const logs = logsOn('2026-09-11', '2026-09-14')
    assert.equal(streak({ logs, history, today: '2026-09-17' }), 0)
  })

  test('today scheduled and not yet done does not break', () => {
    const history = [weekdaysSetting('2026-09-01', MWF, 1)]
    const logs = logsOn('2026-09-11', '2026-09-14')
    assert.equal(streak({ logs, history, today: '2026-09-16' }), 2)
  })

  test('a log on an unscheduled day is not attributed to the previous scheduled day', () => {
    const history = [weekdaysSetting('2026-09-01', MWF, 2)]
    const logs = logsOn('2026-09-14', '2026-09-15')
    assert.equal(streak({ logs, history, today: '2026-09-16' }), 0)
  })

  test('changing the weekday mask restarts the streak like a period change', () => {
    const history = [weekdaysSetting('2026-09-01', MWF, 1), weekdaysSetting('2026-09-15', TUE | THU, 1)]
    const logs = logsOn('2026-09-09', '2026-09-11', '2026-09-14', '2026-09-15', '2026-09-17')
    assert.equal(streak({ logs, history, today: '2026-09-17' }), 2)
  })

  test('changing only the target keeps the weekday streak', () => {
    const history = [weekdaysSetting('2026-09-01', MWF, 1), weekdaysSetting('2026-09-15', MWF, 2)]
    const logs = logsOn('2026-09-11', '2026-09-14', '2026-09-16', '2026-09-16')
    assert.equal(streak({ logs, history, today: '2026-09-16' }), 3)
  })
})

