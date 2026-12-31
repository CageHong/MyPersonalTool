import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newTaskDefaults, parseSelection, resolveTagSelection, selectionListKey } from './lists'
import { isListKey } from './listView'
import { normalizeTagName, sortTags } from './tags'
import type { Task } from './tasks'
import { filterTasks } from './views'

const TODAY = '2026-09-18'

function make(id: number, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `task ${id}`,
    notes: null,
    dueDate: null,
    priority: 0,
    completedAt: null,
    createdAt: id,
    pinned: false,
    recurrenceRuleId: null,
    occurrenceDate: null,
    listId: null,
    parentTaskId: null,
    tagIds: [],
    ...overrides,
  }
}

test('normalizeTagName and sortTags', () => {
  assert.equal(normalizeTagName(' ＃旅行  計畫 '), '旅行 計畫')
  assert.deepEqual(sortTags([{ id: 1, name: 'b' }, { id: 2, name: 'A' }]).map((t) => t.id), [2, 1])
})

test('a tag view lists open tasks with the tag, leaving out archived lists', () => {
  const tasks = [
    make(1, { tagIds: [5] }),
    make(2, { tagIds: [6] }),
    make(3, { tagIds: [5, 6], completedAt: 1 }),
    make(4, { tagIds: [5], listId: 9 }),
  ]
  assert.deepEqual(filterTasks(tasks, { tagId: 5 }, TODAY, new Set([9])).tasks.map((t) => t.id), [1])
})

test('the tag selection in the URL', () => {
  const selection = parseSelection(new URLSearchParams('view=tag&tag=5'))
  assert.deepEqual(selection, { kind: 'tag', tagId: 5 })
  assert.deepEqual(parseSelection(new URLSearchParams('view=tag&tag=x')), { kind: 'view', view: 'open' })
  assert.equal(resolveTagSelection(selection, [{ id: 5, name: 'a' }]), selection)
  assert.deepEqual(resolveTagSelection(selection, []), { kind: 'view', view: 'open' })
  assert.equal(selectionListKey(selection), 'tag:5')
  assert.ok(isListKey('tag:5') && !isListKey('tag:0'))
  assert.deepEqual(newTaskDefaults(selection, TODAY), { dueDate: null, listId: null })
})
