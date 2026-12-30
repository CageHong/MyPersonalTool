// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, describe, test } from 'node:test'
import { applyMigrations, db } from '../db'
import { NotFoundError, ValidationError } from './errors'
import { createHabit, getHabitHistory, setLogCount, updateHabit } from './habits'

const TODAY = '2026-09-16'

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

function assertRejects(from: string, to: string, fields: Record<string, string>) {
  const { id } = createHabit({ name: 'x', periodType: 'daily', target: 1 }, TODAY)
  assert.throws(
    () => getHabitHistory(id, from, to, TODAY),
    (error) => error instanceof ValidationError && (assert.deepEqual(error.fields, fields), true),
  )
}

describe('getHabitHistory', () => {
  test('reads only this habit, with the settings of the time', () => {
    const { id } = createHabit({ name: 'x', periodType: 'daily', target: 500, unit: 'ml', step: 250 }, '2026-09-14')
    const other = createHabit({ name: 'y', periodType: 'daily', target: 1 }, '2026-09-14')
    setLogCount(id, '2026-09-14', 250, TODAY)
    setLogCount(id, TODAY, 250, TODAY)
    setLogCount(other.id, '2026-09-15', 1, TODAY)
    updateHabit(id, { target: 250 }, TODAY)
    const result = getHabitHistory(id, '2026-09-14', '2026-09-20', TODAY)
    assert.deepEqual(result.days.map((d) => d.status), ['missed', 'missed', 'achieved', 'future', 'future', 'future', 'future'])
    assert.deepEqual([result.achieved, result.counted, result.longestStreak], [1, 3, 1])
  })

  test('rejects bad ranges and unknown habits', () => {
    assertRejects('2026-02-30', TODAY, { from: 'invalid_format' })
    assertRejects(null as unknown as string, null as unknown as string, { from: 'invalid_format', to: 'invalid_format' })
    assertRejects(TODAY, '2026-09-15', { to: 'invalid_value' })
    assertRejects('2025-09-10', TODAY, { to: 'invalid_value' })
    assert.throws(() => getHabitHistory(999999, TODAY, TODAY, TODAY), NotFoundError)
  })
})
