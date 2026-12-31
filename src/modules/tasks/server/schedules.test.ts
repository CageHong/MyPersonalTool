// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import { applyMigrations, db } from '../db'
import { task, taskList, taskRecurrenceRule, taskSchedule } from '../db/schema'
import { NotFoundError, ValidationError } from './errors'
import { createList, updateList } from './lists'
import { createRuleFromTask } from './recurrence'
import {
  createSchedule,
  deleteSchedule,
  listSchedulesBetween,
  listTaskSchedules,
  listUnscheduledTaskIds,
  updateSchedule,
  type UpdateSchedulePatch,
} from './schedules'
import { createTask, deleteTask, listTasks, updateTask } from './tasks'
import { purgeTask, restoreTask } from './trash'

// 規格:docs/tasks/decisions.md §6c

const TODAY = '2026-09-18'

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

beforeEach(() => {
  db.delete(task).run()
  db.delete(taskRecurrenceRule).run()
  db.delete(taskList).run()
})

function assertFields(fn: () => unknown, fields: Record<string, string>) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  })
}

const add = (taskId: number, date: string, startTime = '09:00', durationMinutes = 60) =>
  createSchedule({ taskId, date, startTime, durationMinutes })

test('one task can have several blocks, and the task itself is untouched', () => {
  const t = createTask({ title: 't', dueDate: '2026-09-20' })
  add(t.id, '2026-09-21')
  add(t.id, '2026-09-19', '14:00', 90)
  assert.deepEqual(listTaskSchedules(t.id).map((s) => s.date), ['2026-09-19', '2026-09-21'])
  assert.deepEqual(listTasks({ today: TODAY })[0], t)
})

test('a range includes both ends and blocks running past midnight into it', () => {
  const t = createTask({ title: 't' })
  add(t.id, '2026-09-13', '22:00', 120)
  const late = add(t.id, '2026-09-13', '23:30', 60)
  const first = add(t.id, '2026-09-14')
  const last = add(t.id, '2026-09-20', '23:00')
  add(t.id, '2026-09-21', '00:00')
  assert.deepEqual(listSchedulesBetween('2026-09-14', '2026-09-20').map((s) => s.id), [late.id, first.id, last.id])
  assertFields(() => listSchedulesBetween('', '2026-02-30'), { from: 'invalid_format', to: 'invalid_format' })
  assertFields(() => listSchedulesBetween('2026-09-20', '2026-09-14'), { to: 'before_from' })
})

test('patching and deleting', () => {
  const t = createTask({ title: 't' })
  const s = add(t.id, TODAY)
  const moved = updateSchedule(s.id, { startTime: '10:15', note: '  first half ' })
  assert.deepEqual([moved.date, moved.startTime, moved.durationMinutes, moved.note], [TODAY, '10:15', 60, 'first half'])
  assert.equal(updateSchedule(s.id, { note: ' ' }).note, null)
  assertFields(() => updateSchedule(s.id, { taskId: 1 } as UpdateSchedulePatch), { taskId: 'not_allowed' })
  deleteSchedule(s.id)
  assert.throws(() => deleteSchedule(s.id), NotFoundError)
  assert.throws(() => updateSchedule(s.id, {}), NotFoundError)
})

test('invalid values are rejected', () => {
  const t = createTask({ title: 't' })
  assertFields(() => createSchedule({ taskId: t.id } as never), {
    date: 'invalid_format',
    startTime: 'invalid_format',
    durationMinutes: 'invalid_value',
  })
  for (const minutes of [0, 1441, 1.5]) {
    assertFields(() => add(t.id, TODAY, '09:00', minutes), { durationMinutes: 'invalid_value' })
  }
  assertFields(() => add(t.id, TODAY, '24:00'), { startTime: 'invalid_format' })
  assertFields(() => add(t.id + 1, TODAY), { taskId: 'invalid_value' })
})

test('recurring instances cannot be scheduled, and a scheduled task cannot start recurring', () => {
  const daily = { freq: 'daily', interval: 1, startDate: TODAY } as const
  const recurring = createTask({ title: 'r' })
  createRuleFromTask(recurring.id, daily, TODAY)
  assertFields(() => add(recurring.id, TODAY), { taskId: 'recurring' })
  const t = createTask({ title: 't' })
  add(t.id, TODAY)
  assertFields(() => createRuleFromTask(t.id, daily, TODAY), { schedules: 'exists' })
})

test('blocks are hidden with a trashed task, come back with it and go away with a purge', () => {
  const t = createTask({ title: 't' })
  const s = add(t.id, TODAY)
  deleteTask(t.id)
  assert.deepEqual(listSchedulesBetween(TODAY, TODAY), [])
  assert.throws(() => updateSchedule(s.id, { startTime: '10:00' }), NotFoundError)
  assertFields(() => add(t.id, TODAY), { taskId: 'invalid_value' })
  restoreTask(t.id)
  assert.deepEqual(listSchedulesBetween(TODAY, TODAY).map((row) => row.id), [s.id])
  deleteTask(t.id)
  purgeTask(t.id)
  assert.equal(db.select().from(taskSchedule).all().length, 0)
})

test('unscheduled means open, not recurring, not in an archived list and without any block', () => {
  const free = createTask({ title: 'free' })
  const child = createTask({ title: 'child', parentTaskId: free.id })
  add(createTask({ title: 'planned long ago' }).id, '2020-01-01')
  updateTask(createTask({ title: 'done' }).id, { done: true })
  createRuleFromTask(createTask({ title: 'r' }).id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
  const list = createList({ name: 'old' })
  createTask({ title: 'archived', listId: list.id })
  updateList(list.id, { archived: true })
  assert.deepEqual(listUnscheduledTaskIds(), [free.id, child.id])
})
