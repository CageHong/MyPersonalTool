import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { filterProjectTodosByScope, type ProjectTodoDueItem } from './projectTodos'

function makeItem(dueDate: string, title = dueDate): ProjectTodoDueItem {
  return {
    projectId: 'proj12345678',
    projectName: 'alpha',
    revision: 'rev',
    line: 2,
    raw: `- [ ] ${title}`,
    title,
    dueDate,
    priority: null,
    isSubtask: false,
    parentTitle: null,
  }
}

describe('filterProjectTodosByScope', () => {
  const today = '2026-01-10'
  const items = [
    makeItem('2026-01-08', 'overdue'),
    makeItem('2026-01-10', 'today'),
    makeItem('2026-01-11', 'day1'),
    makeItem('2026-01-16', 'day6'),
    makeItem('2026-01-17', 'day7'),
  ]

  test('today: 包含逾期與今天，排除明天以後', () => {
    assert.deepEqual(
      filterProjectTodosByScope(items, 'today', today).map((item) => item.title),
      ['overdue', 'today'],
    )
  })

  test('next7: 包含逾期與今天起 7 天內（到第 6 天），排除第 7 天', () => {
    assert.deepEqual(
      filterProjectTodosByScope(items, 'next7', today).map((item) => item.title),
      ['overdue', 'today', 'day1', 'day6'],
    )
  })
})
