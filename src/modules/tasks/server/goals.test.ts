// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import { applyMigrations, db } from '../db'
import { goal } from '../db/schema'
import { groupGoals, targetDateLabel } from '../lib/goals'
import { NotFoundError, ValidationError } from './errors'
import { createGoal, deleteGoal, listGoals, updateGoal, type UpdateGoalPatch } from './goals'

// 規格:docs/tasks/decisions.md §6e

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

beforeEach(() => {
  db.delete(goal).run()
})

function assertFields(fn: () => unknown, fields: Record<string, string>) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  })
}

test('a new goal is an active project unless told otherwise', () => {
  const created = createGoal({ title: '  Write a zine ', description: '  ' })
  assert.deepEqual(
    [created.title, created.description, created.goalType, created.status, created.targetDate],
    ['Write a zine', null, 'project', 'active', null],
  )
  assert.equal(createGoal({ title: 'Learn piano', goalType: 'pursuit' }).goalType, 'pursuit')
})

test('goals with a target date come first, nearest first', () => {
  const a = createGoal({ title: 'a' })
  const b = createGoal({ title: 'b', targetDate: '2040-01-01' })
  const c = createGoal({ title: 'c', targetDate: '2030-06-01' })
  assert.deepEqual(listGoals().map((row) => row.id), [c.id, b.id, a.id])
})

test('patching changes only the given fields; null clears', () => {
  const { id } = createGoal({ title: 'a', description: 'why', targetDate: '2030-06-01' })
  const paused = updateGoal(id, { status: 'paused' })
  assert.deepEqual([paused.status, paused.description, paused.targetDate], ['paused', 'why', '2030-06-01'])
  const cleared = updateGoal(id, { targetDate: null, description: '' })
  assert.deepEqual([cleared.targetDate, cleared.description, cleared.status], [null, null, 'paused'])
  assert.deepEqual(updateGoal(id, { id: 99, createdAt: 1 } as unknown as UpdateGoalPatch), cleared)
})

test('invalid values are rejected', () => {
  assertFields(() => createGoal({ title: ' ' }), { title: 'required' })
  assertFields(
    () =>
      createGoal({ title: 'a', goalType: 'long', status: 'x', targetDate: '2030-02-30', description: 1 } as never),
    { goalType: 'invalid_value', status: 'invalid_value', targetDate: 'invalid_format', description: 'invalid_value' },
  )
  const { id } = createGoal({ title: 'a' })
  assertFields(() => updateGoal(id, { title: '' }), { title: 'required' })
  assertFields(() => updateGoal(id, { status: null } as never), { status: 'invalid_value' })
  assert.throws(() => updateGoal(id + 1, { title: 'b' }), NotFoundError)
})

test('deleting removes only that goal, for good', () => {
  const a = createGoal({ title: 'a' })
  const b = createGoal({ title: 'b' })
  deleteGoal(a.id)
  assert.deepEqual(listGoals().map((row) => row.id), [b.id])
  assert.throws(() => deleteGoal(a.id), NotFoundError)
})

test('grouped by status in a fixed order, empty groups left out', () => {
  createGoal({ title: 'gone', status: 'dropped' })
  createGoal({ title: 'now' })
  assert.deepEqual(groupGoals(listGoals()).map((g) => [g.label, g.goals.length]), [['進行中', 1], ['已放棄', 1]])
  assert.equal(targetDateLabel('2031-03-01', '2030-01-01'), '2031.3.1 前')
})
