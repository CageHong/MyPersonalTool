// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, describe, test } from 'node:test'
import { asc, eq } from 'drizzle-orm'
import { applyMigrations, db } from '../db'
import { habitLog, habitSettingsHistory } from '../db/schema'
import { createHabit, listHabits, setLogCount, updateHabit } from './habits'
import { ValidationError } from './errors'

// 量與指定星期幾(docs/tasks/decisions.md §6j「量與指定星期幾」)

// 2026-09-16 是星期三
const TODAY = '2026-09-16'
const MON = 1 << 0
const WED = 1 << 2
const FRI = 1 << 4
const MWF = MON | WED | FRI

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

function amountsOf(habitId: number, date: string) {
  return db
    .select()
    .from(habitLog)
    .where(eq(habitLog.habitId, habitId))
    .orderBy(asc(habitLog.id))
    .all()
    .filter((log) => log.date === date)
    .map((log) => log.amount)
}

function assertRejects(fn: () => unknown, fields: Record<string, string>) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  })
}

describe('habit unit and step', () => {
  test('defaults: no unit, step 1', () => {
    const created = createHabit({ name: 'x', periodType: 'daily', target: 2 }, TODAY)
    assert.equal(created.unit, null)
    assert.equal(created.step, 1)
  })

  test('unit is trimmed, empty becomes null, at most 10 characters', () => {
    const created = createHabit({ name: 'x', periodType: 'daily', target: 2000, unit: ' ml ', step: 250 }, TODAY)
    assert.equal(created.unit, 'ml')
    assert.equal(updateHabit(created.id, { unit: '  ' }, TODAY).unit, null)
    assertRejects(() => updateHabit(created.id, { unit: 'abcdefghijk' }, TODAY), { unit: 'invalid_value' })
  })

  test('step must be a positive integer', () => {
    assertRejects(() => createHabit({ name: 'x', periodType: 'daily', target: 1, step: 0 }, TODAY), {
      step: 'invalid_value',
    })
    assertRejects(() => createHabit({ name: 'x', periodType: 'daily', target: 1, step: 2.5 }, TODAY), {
      step: 'invalid_value',
    })
  })

  test('unit and step changes do not write settings history', () => {
    const { id } = createHabit({ name: 'x', periodType: 'daily', target: 2000, unit: 'ml', step: 250 }, TODAY)
    updateHabit(id, { unit: 'cc', step: 300 }, TODAY)
    const history = db.select().from(habitSettingsHistory).where(eq(habitSettingsHistory.habitId, id)).all()
    assert.equal(history.length, 1)
  })
})

describe('setLogCount with amounts', () => {
  test('adds the difference as step-sized rows plus a remainder row', () => {
    const { id } = createHabit({ name: 'x', periodType: 'daily', target: 2000, unit: 'ml', step: 250 }, TODAY)
    assert.deepEqual(setLogCount(id, TODAY, 600, TODAY), { date: TODAY, count: 600 })
    assert.deepEqual(amountsOf(id, TODAY), [250, 250, 100])
  })

  test('lowers the total by removing newest rows, then tops up the shortfall', () => {
    const { id } = createHabit({ name: 'x', periodType: 'daily', target: 2000, unit: 'ml', step: 250 }, TODAY)
    setLogCount(id, TODAY, 750, TODAY)
    setLogCount(id, TODAY, 400, TODAY)
    // 刪掉最新的兩筆(250、250)後剩 250,再補 150
    assert.deepEqual(amountsOf(id, TODAY), [250, 150])
  })

  test('progress, periodCounts and totalLogs are sums of amounts', () => {
    const { id } = createHabit({ name: 'x', periodType: 'daily', target: 2000, unit: 'ml', step: 250 }, '2026-09-01')
    setLogCount(id, '2026-09-15', 2000, TODAY)
    setLogCount(id, TODAY, 500, TODAY)
    const summary = listHabits(TODAY).find((habit) => habit.id === id)
    assert.ok(summary)
    assert.deepEqual(summary.progress, { count: 500, target: 2000, achieved: false })
    assert.deepEqual(summary.periodCounts, [{ date: TODAY, count: 500 }])
    assert.equal(summary.totalLogs, 2500)
    assert.equal(summary.streak, 1)
  })
})

describe('weekdays habits', () => {
  test('weekdays is required for weekdays habits and forbidden otherwise', () => {
    assertRejects(() => createHabit({ name: 'x', periodType: 'weekdays', target: 1 }, TODAY), {
      weekdays: 'required',
    })
    assertRejects(() => createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: 0 }, TODAY), {
      weekdays: 'invalid_value',
    })
    assertRejects(() => createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: 128 }, TODAY), {
      weekdays: 'invalid_value',
    })
    assertRejects(() => createHabit({ name: 'x', periodType: 'weekly', target: 1, weekdays: MWF }, TODAY), {
      weekdays: 'invalid_value',
    })
  })

  test('switching away from weekdays clears the mask', () => {
    const { id } = createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: MWF }, TODAY)
    const updated = updateHabit(id, { periodType: 'daily' }, TODAY)
    assert.equal(updated.weekdays, null)
  })

  test('a mask change writes settings history with the mask', () => {
    const { id } = createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: MWF }, TODAY)
    updateHabit(id, { weekdays: MON | WED }, TODAY)
    const history = db
      .select()
      .from(habitSettingsHistory)
      .where(eq(habitSettingsHistory.habitId, id))
      .orderBy(asc(habitSettingsHistory.id))
      .all()
    assert.deepEqual(
      history.map((entry) => entry.weekdays),
      [MWF, MON | WED],
    )
  })

  test('logging on an unscheduled day is rejected, judged by the settings of that date', () => {
    const { id } = createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: MWF }, '2026-09-01')
    // 9/15 是星期二
    assertRejects(() => setLogCount(id, '2026-09-15', 1, TODAY), { date: 'not_scheduled' })
    assert.deepEqual(setLogCount(id, '2026-09-14', 1, TODAY), { date: '2026-09-14', count: 1 })
  })

  test('summary on an unscheduled day points at the last scheduled day', () => {
    const { id } = createHabit({ name: 'x', periodType: 'weekdays', target: 1, weekdays: MWF }, '2026-09-01')
    setLogCount(id, TODAY, 1, TODAY)
    // 9/17 是星期四
    const summary = listHabits('2026-09-17').find((habit) => habit.id === id)
    assert.ok(summary)
    assert.equal(summary.scheduledToday, false)
    assert.equal(summary.periodStart, TODAY)
    assert.deepEqual(summary.progress, { count: 1, target: 1, achieved: true })
  })
})
