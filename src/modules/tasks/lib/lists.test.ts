import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  newTaskDefaults,
  parseSelection,
  resolveProjectSelection,
  resolveSelection,
  selectionListKey,
  sidebarCounts,
  sidebarTree,
  type ListFolder,
  type ListsResponse,
  type Selection,
  type TaskList,
} from './lists'
import type { Task } from './tasks'

// 規格:docs/tasks/decisions.md §6i 的「UI」表

const TODAY = '2026-09-18'

let nextId = 1

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: nextId++,
    title: 'task',
    notes: null,
    dueDate: null,
    priority: 0,
    completedAt: null,
    createdAt: 0,
    pinned: false,
    recurrenceRuleId: null,
    occurrenceDate: null,
    parentTaskId: null,
    tagIds: [],
    listId: null,
    ...overrides,
  }
}

function list(id: number, position: number, overrides: Partial<TaskList> = {}): TaskList {
  return {
    id,
    name: `L${id}`,
    folderId: null,
    position,
    archivedAt: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

function folder(id: number, position: number): ListFolder {
  return { id, name: `F${id}`, position, createdAt: 0, updatedAt: 0 }
}

function response(partial: Partial<ListsResponse>): ListsResponse {
  return { folders: [], lists: [], archived: [], ...partial }
}

function params(query: string): URLSearchParams {
  return new URLSearchParams(query)
}

describe('parseSelection', () => {
  test('a smart view, the inbox, or the default', () => {
    assert.deepEqual(parseSelection(params('view=today')), { kind: 'view', view: 'today' })
    assert.deepEqual(parseSelection(params('view=inbox')), { kind: 'view', view: 'inbox' })
    assert.deepEqual(parseSelection(params('')), { kind: 'view', view: 'open' })
    assert.deepEqual(parseSelection(params('view=nope')), { kind: 'view', view: 'open' })
  })

  test('view=list with a positive integer id is a custom list', () => {
    assert.deepEqual(parseSelection(params('view=list&list=12')), { kind: 'list', listId: 12 })
  })

  test('view=list without a valid id falls back to the default view', () => {
    for (const query of ['view=list', 'view=list&list=0', 'view=list&list=abc', 'view=list&list=1.5', 'view=list&list=-3']) {
      assert.deepEqual(parseSelection(params(query)), { kind: 'view', view: 'open' }, query)
    }
  })

  test('list is ignored unless view=list', () => {
    assert.deepEqual(parseSelection(params('view=today&list=12')), { kind: 'view', view: 'today' })
  })
})

describe('resolveSelection', () => {
  const lists = response({ lists: [list(1, 0)], archived: [list(2, 0, { archivedAt: 5 })] })

  test('active and archived lists resolve to themselves', () => {
    assert.deepEqual(resolveSelection({ kind: 'list', listId: 1 }, lists), { kind: 'list', listId: 1 })
    assert.deepEqual(resolveSelection({ kind: 'list', listId: 2 }, lists), { kind: 'list', listId: 2 })
  })

  test('a list that does not exist (deleted) falls back to the default view', () => {
    assert.deepEqual(resolveSelection({ kind: 'list', listId: 9 }, lists), { kind: 'view', view: 'open' })
  })

  test('views pass through', () => {
    assert.deepEqual(resolveSelection({ kind: 'view', view: 'trash' }, lists), { kind: 'view', view: 'trash' })
  })
})

describe('selectionListKey', () => {
  test('the key for view settings', () => {
    assert.equal(selectionListKey({ kind: 'view', view: 'today' }), 'today')
    assert.equal(selectionListKey({ kind: 'view', view: 'inbox' }), 'inbox')
    assert.equal(selectionListKey({ kind: 'list', listId: 12 }), 'list:12')
    // 沒有分組排序設定的視圖
    for (const view of ['schedule', 'habits', 'goals', 'reminders', 'trash'] as const) {
      assert.equal(selectionListKey({ kind: 'view', view }), null, view)
    }
  })
})

describe('newTaskDefaults', () => {
  test('today and next7: due today, in the inbox', () => {
    for (const view of ['today', 'next7'] as const) {
      assert.deepEqual(newTaskDefaults({ kind: 'view', view }, TODAY), { dueDate: TODAY, listId: null }, view)
    }
  })

  test('inbox and open: no date, in the inbox', () => {
    for (const view of ['inbox', 'open'] as const) {
      assert.deepEqual(newTaskDefaults({ kind: 'view', view }, TODAY), { dueDate: null, listId: null }, view)
    }
  })

  test('a custom list: no date, in that list', () => {
    assert.deepEqual(newTaskDefaults({ kind: 'list', listId: 7 }, TODAY), { dueDate: null, listId: 7 })
  })
})

describe('sidebarTree', () => {
  test('folders and top-level lists interleave by position; folder contents keep their order', () => {
    const tree = sidebarTree(
      response({
        folders: [folder(10, 1)],
        lists: [list(1, 0), list(2, 2), list(3, 0, { folderId: 10 }), list(4, 1, { folderId: 10 })],
      }),
    )
    assert.deepEqual(
      tree.map((node) => (node.type === 'folder' ? `f${node.folder.id}:[${node.lists.map((l) => l.id).join(',')}]` : `l${node.list.id}`)),
      ['l1', 'f10:[3,4]', 'l2'],
    )
  })

  test('an empty folder is still shown; archived lists are not in the tree', () => {
    const tree = sidebarTree(response({ folders: [folder(10, 0)], archived: [list(5, 0, { archivedAt: 1 })] }))
    assert.equal(tree.length, 1)
    assert.equal(tree[0].type, 'folder')
  })
})

describe('sidebarCounts', () => {
  test('incomplete counts per entry; a recurring rule counts once', () => {
    const tasks = [
      makeTask({ dueDate: TODAY }),
      makeTask(),
      makeTask({ completedAt: 1 }),
      makeTask({ listId: 1, recurrenceRuleId: 9, occurrenceDate: TODAY, dueDate: TODAY }),
      makeTask({ listId: 1, recurrenceRuleId: 9, occurrenceDate: '2026-09-19', dueDate: '2026-09-19' }),
      makeTask({ listId: 1, dueDate: '2026-10-30' }),
    ]
    const counts = sidebarCounts(tasks, response({ lists: [list(1, 0), list(2, 1)] }), TODAY)
    assert.equal(counts.get('inbox'), 2)
    assert.equal(counts.get('today'), 2)
    assert.equal(counts.get('next7'), 2)
    assert.equal(counts.get('open'), 4)
    assert.equal(counts.get('list:1'), 2)
    // 0 不放
    assert.equal(counts.has('list:2'), false)
  })

  test('archived lists have no count and do not add to the smart views', () => {
    const tasks = [makeTask({ listId: 5, dueDate: TODAY }), makeTask({ dueDate: TODAY })]
    const counts = sidebarCounts(tasks, response({ archived: [list(5, 0, { archivedAt: 1 })] }), TODAY)
    assert.equal(counts.get('today'), 1)
    assert.equal(counts.get('open'), 1)
    assert.equal(counts.has('list:5'), false)
  })

  test('only the counted entries appear', () => {
    const counts = sidebarCounts([makeTask({ completedAt: 1 })], response({}), TODAY)
    assert.deepEqual([...counts.keys()], [])
  })
})

// Selection 的型別本身也是規格的一部分:view、list 與 project 三種
const _typecheck: Selection[] = [
  { kind: 'view', view: 'today' },
  { kind: 'list', listId: 1 },
  { kind: 'project', projectId: 'AbcDef12345_' },
]
void _typecheck

describe('project selection', () => {
  const projectId = 'AbcDef12345_'
  const projects = [
    {
      id: projectId,
      name: 'alpha',
      path: '/example/alpha/OB_alpha/待辦.md',
      origin: 'auto' as const,
      missing: false,
      openCount: 2,
      issueCount: 0,
    },
  ]

  test('parseSelection parses valid view=project&project=<12-char id>', () => {
    assert.deepEqual(parseSelection(params(`view=project&project=${projectId}`)), {
      kind: 'project',
      projectId,
    })
  })

  test('parseSelection falls back to default view for missing or invalid project id', () => {
    for (const query of ['view=project', 'view=project&project=short', 'view=project&project=bad!char1234']) {
      assert.deepEqual(parseSelection(params(query)), { kind: 'view', view: 'open' }, query)
    }
  })

  test('resolveProjectSelection keeps existing project when configured, otherwise falls back to default view', () => {
    assert.deepEqual(resolveProjectSelection({ kind: 'project', projectId }, projects, true), {
      kind: 'project',
      projectId,
    })
    assert.deepEqual(resolveProjectSelection({ kind: 'project', projectId: 'UnknownId123' }, projects, true), {
      kind: 'view',
      view: 'open',
    })
    assert.deepEqual(resolveProjectSelection({ kind: 'project', projectId }, projects, false), {
      kind: 'view',
      view: 'open',
    })
    assert.deepEqual(resolveProjectSelection({ kind: 'view', view: 'today' }, projects, false), {
      kind: 'view',
      view: 'today',
    })
  })

  test('selectionListKey returns null for project selection', () => {
    assert.equal(selectionListKey({ kind: 'project', projectId }), null)
  })
})
