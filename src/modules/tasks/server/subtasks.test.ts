// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, beforeEach, describe, test } from 'node:test'
import { eq } from 'drizzle-orm'
import { applyMigrations, db } from '../db'
import { task, taskList, taskRecurrenceRule } from '../db/schema'
import { ValidationError } from './errors'
import { createList, deleteList } from './lists'
import { createRuleFromTask } from './recurrence'
import { createTask, createTasks, deleteTask, listTasks, updateTask } from './tasks'
import { emptyTrash, listTrash, purgeTask, restoreTask } from './trash'

// 規格:docs/tasks/decisions.md §6g

const TODAY = '2026-09-18'
const DAILY = { freq: 'daily', interval: 1, startDate: TODAY } as const

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

beforeEach(() => {
  db.delete(task).run()
  db.delete(taskRecurrenceRule).run()
  db.delete(taskList).run()
})

function row(id: number) {
  return db.select().from(task).where(eq(task.id, id)).all()[0]
}
const isDone = (id: number) => row(id).completedAt !== null
const inTrash = (id: number) => row(id).deletedAt !== null

function assertFields(fn: () => unknown, fields: Record<string, string>) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  })
}

function family() {
  const parent = createTask({ title: 'parent' })
  const a = createTask({ title: 'a', parentTaskId: parent.id })
  const b = createTask({ title: 'b', parentTaskId: parent.id })
  return { p: parent.id, a: a.id, b: b.id }
}

describe('placing a subtask', () => {
  test('takes the list of its parent; a different list is rejected', () => {
    const list = createList({ name: 'Trip' })
    const parent = createTask({ title: 'parent', listId: list.id })
    assert.equal(createTask({ title: 'a', parentTaskId: parent.id }).listId, list.id)
    assertFields(() => createTask({ title: 'b', parentTaskId: parent.id, listId: null }), { listId: 'not_allowed' })
  })

  test('unknown, trashed and non-integer parents are rejected', () => {
    const { p } = family()
    deleteTask(p)
    for (const parentTaskId of [p, 999_999, 'x' as unknown as number]) {
      assertFields(() => createTask({ title: 'c', parentTaskId }), { parentTaskId: 'invalid_value' })
    }
  })

  test('only one level: no grandchildren, and a task with subtasks cannot become one', () => {
    const { p, a } = family()
    const other = createTask({ title: 'other' })
    assertFields(() => createTask({ title: 'c', parentTaskId: a }), { parentTaskId: 'too_deep' })
    assertFields(() => updateTask(p, { parentTaskId: other.id }), { parentTaskId: 'too_deep' })
    assertFields(() => updateTask(p, { parentTaskId: p }), { parentTaskId: 'invalid_value' })
    assertFields(() => updateTask(p, { parentTaskId: a }), { parentTaskId: 'invalid_value' })
  })

  test('a batch reports the failing row and writes nothing', () => {
    const { p, a } = family()
    const count = listTasks({ today: TODAY }).length
    assertFields(
      () => createTasks([{ title: 'x', parentTaskId: p }, { title: 'y', parentTaskId: a }]),
      { '1.parentTaskId': 'too_deep' },
    )
    assert.equal(listTasks({ today: TODAY }).length, count)
  })

  test('moving out keeps the list; moving under a parent takes its list', () => {
    const list = createList({ name: 'Trip' })
    const parent = createTask({ title: 'parent', listId: list.id })
    const single = createTask({ title: 'single' })
    assert.equal(updateTask(single.id, { parentTaskId: parent.id }).listId, list.id)
    const out = updateTask(single.id, { parentTaskId: null })
    assert.deepEqual([out.parentTaskId, out.listId], [null, list.id])
  })
})

describe('list follows the parent', () => {
  test('moving the parent moves every subtask, including trashed ones', () => {
    const list = createList({ name: 'Trip' })
    const { p, a, b } = family()
    deleteTask(b)
    updateTask(p, { listId: list.id })
    assert.deepEqual([row(a).listId, row(b).listId], [list.id, list.id])
  })

  test('a subtask cannot move on its own', () => {
    const list = createList({ name: 'Trip' })
    const { a } = family()
    assertFields(() => updateTask(a, { listId: list.id }), { listId: 'not_allowed' })
  })
})

describe('completing', () => {
  test('completing the parent completes open subtasks; undoing restores only those', () => {
    const { p, a, b } = family()
    updateTask(a, { done: true })
    updateTask(p, { done: true })
    assert.deepEqual([isDone(a), isDone(b)], [true, true])
    assert.deepEqual([row(a).completedByParent, row(b).completedByParent], [false, true])

    updateTask(p, { done: false })
    assert.deepEqual([isDone(a), isDone(b)], [true, false])
    assert.equal(row(b).completedByParent, false)
  })

  test('completing every subtask leaves the parent open', () => {
    const { p, a, b } = family()
    updateTask(a, { done: true })
    updateTask(b, { done: true })
    assert.equal(isDone(p), false)
  })

  test('reopening one subtask reopens the parent only; the marks do not leak into the next round', () => {
    const { p, a, b } = family()
    updateTask(p, { done: true })
    updateTask(a, { done: false })
    assert.deepEqual([isDone(p), isDone(a), isDone(b)], [false, false, true])

    // b 在上一輪留下來了,這一輪只有 a 是被帶著完成的
    updateTask(p, { done: true })
    updateTask(p, { done: false })
    assert.deepEqual([isDone(a), isDone(b)], [false, true])
  })

  test('an open subtask appearing under a completed parent reopens it', () => {
    const { p } = family()
    updateTask(p, { done: true })
    createTask({ title: 'late', parentTaskId: p })
    assert.equal(isDone(p), false)

    updateTask(p, { done: true })
    const moved = createTask({ title: 'moved' })
    updateTask(moved.id, { parentTaskId: p })
    assert.equal(isDone(p), false)
  })

  test('trashed subtasks are left alone', () => {
    const { p, a } = family()
    deleteTask(a)
    updateTask(p, { done: true })
    assert.equal(isDone(a), false)
    // 還原一個未完成的子任務,同樣讓母任務回到未完成
    restoreTask(a)
    assert.equal(isDone(p), false)
  })
})

describe('trash', () => {
  test('subtasks go with the parent and come back with it, except ones trashed earlier', () => {
    const { p, a, b } = family()
    deleteTask(a)
    deleteTask(p)
    assert.deepEqual([row(a).deletedByParent, row(b).deletedByParent], [false, true])

    restoreTask(p)
    assert.deepEqual([inTrash(p), inTrash(a), inTrash(b)], [false, true, false])
    assert.equal(row(b).deletedByParent, false)
    assert.equal(row(b).parentTaskId, p)
  })

  test('deleting a subtask leaves the parent', () => {
    const { p, a, b } = family()
    deleteTask(a)
    assert.deepEqual([inTrash(p), inTrash(b)], [false, false])
    assert.equal(restoreTask(a).parentTaskId, p)
  })

  test('restoring a subtask while its parent is trashed makes it a task of its own', () => {
    const { p, a, b } = family()
    deleteTask(p)
    assert.equal(restoreTask(a).parentTaskId, null)
    restoreTask(p)
    assert.deepEqual([row(a).parentTaskId, row(b).parentTaskId], [null, p])
  })

  test('purging a parent with subtasks works and takes them along', () => {
    const { p, a, b } = family()
    deleteTask(a)
    deleteTask(p)
    purgeTask(p)
    assert.deepEqual([row(p), row(a), row(b)], [undefined, undefined, undefined])
  })

  test('purging a subtask keeps the parent; emptying the trash clears whole families', () => {
    const { p, a } = family()
    deleteTask(a)
    purgeTask(a)
    assert.equal(inTrash(p), false)
    deleteTask(p)
    assert.equal(emptyTrash(), 2)
    assert.deepEqual(listTrash(), [])
  })

  test('deleting a list trashes families together; restoring the parent brings the subtasks back', () => {
    const list = createList({ name: 'Trip' })
    const parent = createTask({ title: 'parent', listId: list.id })
    const child = createTask({ title: 'child', parentTaskId: parent.id })
    deleteList(list.id, TODAY)
    assert.ok(inTrash(child.id))
    restoreTask(parent.id)
    assert.equal(inTrash(child.id), false)
    assert.equal(row(child.id).listId, null)
  })
})

describe('recurrence', () => {
  test('a subtask, and a task with subtasks, cannot repeat', () => {
    const { p, a } = family()
    assertFields(() => createRuleFromTask(a, DAILY, TODAY), { parentTaskId: 'set' })
    assertFields(() => createRuleFromTask(p, DAILY, TODAY), { subtasks: 'exists' })
  })

  test('a recurring instance cannot get subtasks or become one', () => {
    const { p } = family()
    const source = createTask({ title: 'daily' })
    createRuleFromTask(source.id, DAILY, TODAY)
    assertFields(() => createTask({ title: 'x', parentTaskId: source.id }), { parentTaskId: 'recurring' })
    assertFields(() => updateTask(source.id, { parentTaskId: p }), { parentTaskId: 'recurring' })
  })

  test('a trashed subtask is detached when the task starts repeating', () => {
    const parent = createTask({ title: 'parent' })
    const child = createTask({ title: 'child', parentTaskId: parent.id })
    deleteTask(child.id)
    createRuleFromTask(parent.id, DAILY, TODAY)
    assert.equal(row(child.id).parentTaskId, null)
  })
})
