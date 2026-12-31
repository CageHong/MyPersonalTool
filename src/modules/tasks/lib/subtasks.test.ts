import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { arrangeTasks, nestedIds, type ViewSettings } from './listView'
import { findSelectable, subtaskProgress, subtasksOf, trashRows } from './subtasks'
import type { Task } from './tasks'

const TODAY = '2026-09-18'
const BASE: ViewSettings = { groupBy: 'none', sortBy: 'created', sortDirection: 'asc' }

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

const shape = (tasks: Task[], settings: ViewSettings) =>
  arrangeTasks(tasks, settings, TODAY).map((section) => [section.label, section.tasks.map((t) => t.id)])

describe('arrangeTasks with subtasks', () => {
  test('subtasks sit under their parent in created order, whatever the sort', () => {
    const tasks = [make(1), make(2), make(3, { parentTaskId: 1 }), make(4, { parentTaskId: 1 })]
    assert.deepEqual(shape(tasks, { ...BASE, sortDirection: 'desc' }), [[null, [2, 1, 3, 4]]])
  })

  test('they stay in the group of the parent', () => {
    const tasks = [make(1, { dueDate: TODAY }), make(2, { parentTaskId: 1, dueDate: '2026-09-19' })]
    assert.deepEqual(shape(tasks, { ...BASE, groupBy: 'date' }), [['今天', [1, 2]]])
  })

  test('a subtask whose parent is not in the view is a row of its own', () => {
    const sections = arrangeTasks([make(2, { parentTaskId: 1 })], BASE, TODAY)
    assert.deepEqual(sections[0].tasks.map((t) => t.id), [2])
    assert.equal(nestedIds(sections).size, 0)
  })

  test('a pinned parent brings its subtasks; a pinned subtask goes up alone', () => {
    const child = make(2, { parentTaskId: 1 })
    assert.deepEqual(shape([make(1, { pinned: true }), child, make(3)], BASE), [
      ['置頂', [1, 2]],
      ['其他', [3]],
    ])
    const sections = arrangeTasks([make(1), { ...child, pinned: true }, make(3, { parentTaskId: 1 })], BASE, TODAY)
    assert.deepEqual(sections.map((s) => s.tasks.map((t) => t.id)), [[2], [1, 3]])
    assert.deepEqual([...nestedIds(sections)], [3])
  })
})

test('subtaskProgress and subtasksOf', () => {
  const tasks = [make(1), make(3, { parentTaskId: 1 }), make(2, { parentTaskId: 1, completedAt: 9 })]
  assert.deepEqual([...subtaskProgress(tasks)], [[1, { done: 1, total: 2 }]])
  assert.deepEqual(subtasksOf(tasks, 1).map((t) => t.id), [2, 3])
})

test('findSelectable reaches the parent and subtasks of visible tasks, nothing else', () => {
  const parent = make(1)
  const child = make(2, { parentTaskId: 1 })
  const other = make(3)
  const all = [parent, child, other]
  assert.equal(findSelectable(all, [child], 1), parent)
  assert.equal(findSelectable(all, [parent], 2), child)
  assert.equal(findSelectable(all, [parent], 3), undefined)
  assert.equal(findSelectable(all, [parent], null), undefined)
})

test('trashRows folds subtasks that came with their parent', () => {
  const rows = trashRows([make(1), make(2, { parentTaskId: 1, deletedByParent: true }), make(3, { parentTaskId: 1 })])
  assert.deepEqual(rows.map((t) => t.id), [1, 3])
})
