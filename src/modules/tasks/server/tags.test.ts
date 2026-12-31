// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, beforeEach, describe, test } from 'node:test'
import { applyMigrations, db } from '../db'
import { task, taskListView, taskRecurrenceRule, taskTag, taskTagLink } from '../db/schema'
import { NotFoundError, ValidationError } from './errors'
import { saveViewSettings } from './listViews'
import { createRuleFromTask, stopRule, updateRule } from './recurrence'
import { createTag, deleteTag, listTags, updateTag } from './tags'
import { createTask, createTasks, deleteTask, listTasks, updateTask } from './tasks'
import { listTrash, purgeTask, restoreTask } from './trash'

// 規格:docs/tasks/decisions.md §6n

const TODAY = '2026-09-18'
const DAILY = { freq: 'daily', interval: 1, startDate: TODAY } as const

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

beforeEach(() => {
  db.delete(task).run()
  db.delete(taskRecurrenceRule).run()
  db.delete(taskTag).run()
  db.delete(taskListView).run()
})

function assertFields(fn: () => unknown, fields: Record<string, string>) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  })
}

const names = (tagIds: number[]) =>
  tagIds.map((id) => listTags().find((tag) => tag.id === id)!.name)
const all = () => listTasks({ today: TODAY })

describe('tags themselves', () => {
  test('names are trimmed, lose a leading # and are unique ignoring case', () => {
    assert.equal(createTag({ name: '  #Home  office ' }).name, 'Home office')
    assertFields(() => createTag({ name: 'HOME OFFICE' }), { name: 'taken' })
    assertFields(() => createTag({ name: ' # ' }), { name: 'required' })
    assertFields(() => createTag({ name: 'x'.repeat(31) }), { name: 'too_long' })
  })

  test('renaming keeps the tasks; changing only the case is allowed', () => {
    const t = createTask({ title: 't', tags: ['trip'] })
    const other = createTag({ name: 'other' })
    assert.equal(updateTag(t.tagIds[0], { name: 'Trip' }).name, 'Trip')
    assert.deepEqual(names(all()[0].tagIds), ['Trip'])
    assertFields(() => updateTag(other.id, { name: 'trip' }), { name: 'taken' })
    assert.throws(() => updateTag(999, { name: 'x' }), NotFoundError)
  })

  test('deleting a tag leaves the tasks and drops its view settings', () => {
    const t = createTask({ title: 't', tags: ['trip', 'home'] })
    const id = listTags().find((tag) => tag.name === 'trip')!.id
    saveViewSettings(`tag:${id}`, { groupBy: 'date', sortBy: 'created', sortDirection: 'asc' })
    deleteTag(id)
    assert.deepEqual(names(all().find((row) => row.id === t.id)!.tagIds), ['home'])
    assert.equal(db.select().from(taskListView).all().length, 0)
    assert.throws(() => deleteTag(id), NotFoundError)
  })
})

describe('tags on tasks', () => {
  test('unknown names are created, known ones reused, duplicates count once', () => {
    createTag({ name: 'Trip' })
    const t = createTask({ title: 't', tags: ['trip', '#TRIP', 'home'] })
    assert.deepEqual(names(t.tagIds), ['Trip', 'home'])
    assert.equal(listTags().length, 2)
  })

  test('patching replaces the whole set and counts as an edit; the same set writes nothing', () => {
    const t = createTask({ title: 't', tags: ['a', 'b'] })
    assert.equal(updateTask(t.id, { tags: ['b', 'a'] }).editedAt, null)
    const updated = updateTask(t.id, { tags: ['b', 'c'] })
    assert.deepEqual(names(updated.tagIds), ['b', 'c'])
    assert.notEqual(updated.editedAt, null)
    assert.deepEqual(updateTask(t.id, { title: 'new' }).tagIds, updated.tagIds)
    assert.deepEqual(updateTask(t.id, { tags: [] }).tagIds, [])
  })

  test('invalid names are rejected before anything is written', () => {
    for (const tags of ['x', [''], [1], ['y'.repeat(31)]] as unknown as string[][]) {
      assertFields(() => createTask({ title: 't', tags }), { tags: 'invalid_value' })
    }
    assertFields(() => createTasks([{ title: 'a', tags: ['ok'] }, { title: 'b', tags: [''] }]), {
      '1.tags': 'invalid_value',
    })
    assert.deepEqual([all().length, listTags().length], [0, 0])
  })

  test('a subtask has its own tags', () => {
    const parent = createTask({ title: 'p', tags: ['trip'] })
    assert.deepEqual(createTask({ title: 'c', parentTaskId: parent.id }).tagIds, [])
  })

  test('tags survive the trash and go away with a purge', () => {
    const t = createTask({ title: 't', tags: ['trip'] })
    deleteTask(t.id)
    assert.deepEqual(listTrash()[0].tagIds, t.tagIds)
    assert.deepEqual(restoreTask(t.id).tagIds, t.tagIds)
    deleteTask(t.id)
    purgeTask(t.id)
    assert.equal(db.select().from(taskTagLink).all().length, 0)
    assert.equal(listTags().length, 1)
  })
})

describe('tags on recurring tasks', () => {
  function recurring() {
    const source = createTask({ title: 'daily', tags: ['health'] })
    return { id: source.id, rule: createRuleFromTask(source.id, DAILY, TODAY) }
  }

  test('every instance gets the tags of the task the rule came from', () => {
    recurring()
    assert.equal(all().length, 7)
    assert.ok(all().every((row) => names(row.tagIds).join() === 'health'))
  })

  test('changing the rule reaches open instances, today included, but not completed ones', () => {
    const { id, rule } = recurring()
    updateTask(id, { done: true })
    updateRule(rule.id, { tags: ['sport'] }, TODAY)
    for (const row of all()) {
      assert.deepEqual(names(row.tagIds), [row.id === id ? 'health' : 'sport'])
    }
    // 之後產生的也是新的標籤
    assert.ok(listTasks({ today: '2026-09-20' }).some((row) => row.occurrenceDate === '2026-09-26' && names(row.tagIds).join() === 'sport'))
  })

  test('tags and schedule can change together', () => {
    const { rule } = recurring()
    updateRule(rule.id, { interval: 2, tags: ['sport'] }, TODAY)
    assert.ok(all().every((row) => names(row.tagIds).join() === 'sport'))
  })

  test('one instance cannot differ from its running rule; after stopping it can', () => {
    const { id, rule } = recurring()
    assertFields(() => updateTask(id, { tags: [] }), { tags: 'not_allowed' })
    stopRule(rule.id, TODAY)
    assert.deepEqual(updateTask(id, { tags: [] }).tagIds, [])
  })
})
