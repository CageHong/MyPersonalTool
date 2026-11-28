import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sidebarTree, type ListFolder, type ListsResponse, type TaskList } from './lists'
import { flattenSidebar, planSidebarDrop, planTaskDrop, projectSidebarDrop } from './sidebarDrop'
import type { Task } from './tasks'

// 規格:docs/tasks/decisions.md §6i 的「拖曳」表

function list(id: number, position: number, overrides: Partial<TaskList> = {}): TaskList {
  return { id, name: `L${id}`, folderId: null, position, archivedAt: null, createdAt: 0, updatedAt: 0, ...overrides }
}

function folder(id: number, position: number): ListFolder {
  return { id, name: `F${id}`, position, createdAt: 0, updatedAt: 0 }
}

// 最上層:L1、F10[L3, L4]、L2;已歸檔 L5
const RESPONSE: ListsResponse = {
  folders: [folder(10, 1)],
  lists: [list(1, 0), list(2, 2), list(3, 0, { folderId: 10 }), list(4, 1, { folderId: 10 })],
  archived: [list(5, 0, { archivedAt: 1 })],
}
const TREE = sidebarTree(RESPONSE)

describe('planSidebarDrop', () => {
  // target.index = 拿掉被拖的那一項之後,在目標層的插入位置
  test('reorder within the top level: one order request, no folder change', () => {
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 2 }, { folderId: null, index: 0 }), {
      folderChange: null,
      order: {
        folderId: null,
        items: [
          { type: 'list', id: 2 },
          { type: 'list', id: 1 },
          { type: 'folder', id: 10 },
        ],
      },
    })
  })

  test('folders move at the top level', () => {
    assert.deepEqual(planSidebarDrop(TREE, { type: 'folder', id: 10 }, { folderId: null, index: 0 }), {
      folderChange: null,
      order: {
        folderId: null,
        items: [
          { type: 'folder', id: 10 },
          { type: 'list', id: 1 },
          { type: 'list', id: 2 },
        ],
      },
    })
  })

  test('dropping where it already is changes nothing', () => {
    assert.equal(planSidebarDrop(TREE, { type: 'list', id: 1 }, { folderId: null, index: 0 }), null)
    assert.equal(planSidebarDrop(TREE, { type: 'list', id: 4 }, { folderId: 10, index: 1 }), null)
  })

  test('a list dropped between two lists of a folder: folder change, then order of that folder', () => {
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 1 }, { folderId: 10, index: 1 }), {
      folderChange: { listId: 1, folderId: 10 },
      order: {
        folderId: 10,
        items: [
          { type: 'list', id: 3 },
          { type: 'list', id: 1 },
          { type: 'list', id: 4 },
        ],
      },
    })
  })

  test('a list dropped on a folder title goes last in it (index past the end is clamped)', () => {
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 2 }, { folderId: 10, index: 99 }), {
      folderChange: { listId: 2, folderId: 10 },
      order: {
        folderId: 10,
        items: [
          { type: 'list', id: 3 },
          { type: 'list', id: 4 },
          { type: 'list', id: 2 },
        ],
      },
    })
  })

  test('a list dragged out of a folder to the top level', () => {
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 3 }, { folderId: null, index: 1 }), {
      folderChange: { listId: 3, folderId: null },
      order: {
        folderId: null,
        items: [
          { type: 'list', id: 1 },
          { type: 'list', id: 3 },
          { type: 'folder', id: 10 },
          { type: 'list', id: 2 },
        ],
      },
    })
  })

  test('a folder cannot go into a folder; unknown or archived items cannot be dragged', () => {
    assert.equal(planSidebarDrop(TREE, { type: 'folder', id: 10 }, { folderId: 10, index: 0 }), null)
    assert.equal(planSidebarDrop(TREE, { type: 'list', id: 5 }, { folderId: null, index: 0 }), null)
    assert.equal(planSidebarDrop(TREE, { type: 'list', id: 99 }, { folderId: null, index: 0 }), null)
    assert.equal(planSidebarDrop(TREE, { type: 'list', id: 1 }, { folderId: 99, index: 0 }), null)
  })

  test('a list can go into an empty folder', () => {
    const tree = sidebarTree({ folders: [folder(20, 1)], lists: [list(1, 0)], archived: [] })
    assert.deepEqual(planSidebarDrop(tree, { type: 'list', id: 1 }, { folderId: 20, index: 0 }), {
      folderChange: { listId: 1, folderId: 20 },
      order: { folderId: 20, items: [{ type: 'list', id: 1 }] },
    })
  })
})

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
    listId: null,
    ...overrides,
  }
}

describe('planTaskDrop', () => {
  test('a task moves to a list or to the inbox', () => {
    const t = makeTask({ listId: 1 })
    assert.deepEqual(planTaskDrop(t, { listId: 2 }, RESPONSE), { kind: 'task', taskId: t.id, listId: 2 })
    assert.deepEqual(planTaskDrop(t, { listId: null }, RESPONSE), { kind: 'task', taskId: t.id, listId: null })
  })

  test('dropping on its own list changes nothing', () => {
    assert.equal(planTaskDrop(makeTask({ listId: 1 }), { listId: 1 }, RESPONSE), null)
    assert.equal(planTaskDrop(makeTask(), { listId: null }, RESPONSE), null)
  })

  test('archived or unknown lists do not accept tasks', () => {
    assert.equal(planTaskDrop(makeTask(), { listId: 5 }, RESPONSE), null)
    assert.equal(planTaskDrop(makeTask(), { listId: 99 }, RESPONSE), null)
  })

  test('a recurring instance moves its rule; a completed one is not moved', () => {
    const open = makeTask({ recurrenceRuleId: 7, occurrenceDate: '2026-09-18' })
    assert.deepEqual(planTaskDrop(open, { listId: 2 }, RESPONSE), { kind: 'rule', ruleId: 7, listId: 2 })
    const done = makeTask({ recurrenceRuleId: 7, occurrenceDate: '2026-09-17', completedAt: 1 })
    assert.equal(planTaskDrop(done, { listId: 2 }, RESPONSE), null)
  })

  test('a completed normal task can still be moved', () => {
    const t = makeTask({ completedAt: 1 })
    assert.deepEqual(planTaskDrop(t, { listId: 2 }, RESPONSE), { kind: 'task', taskId: t.id, listId: 2 })
  })
})

// ---- 重做:整個左欄是一條清單(decisions §6i「拖曳」表「重做」那幾列)----
// flattenSidebar 把樹攤平成一條清單;projectSidebarDrop 由「被拖的項、目前游標下的項、左右位移」
// 算出放下後的縮排(depth)與 planSidebarDrop 要的 target。key:'list:<id>'、'folder:<id>'

const INDENT = 20

function keys(flat: ReturnType<typeof flattenSidebar>): string[] {
  return flat.map((item) => `${item.key}@${item.depth}`)
}

describe('flattenSidebar', () => {
  test('folders are followed by their lists at depth 1', () => {
    assert.deepEqual(keys(flattenSidebar(TREE, new Set())), [
      'list:1@0',
      'folder:10@0',
      'list:3@1',
      'list:4@1',
      'list:2@0',
    ])
  })

  test('a collapsed folder is one row and remembers how many lists it holds', () => {
    const flat = flattenSidebar(TREE, new Set([10]))
    assert.deepEqual(keys(flat), ['list:1@0', 'folder:10@0', 'list:2@0'])
    const folderRow = flat.find((item) => item.key === 'folder:10')
    assert.equal(folderRow?.collapsed, true)
    assert.equal(folderRow?.childCount, 2)
  })
})

describe('projectSidebarDrop', () => {
  const expanded = flattenSidebar(TREE, new Set())
  const collapsed = flattenSidebar(TREE, new Set([10]))

  test('a list dragged out of a folder to the very top (the case that could not be done)', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:3', 'list:1', 0, INDENT), {
      depth: 0,
      target: { folderId: null, index: 0 },
    })
  })

  test('the last list of a folder, moved left in place, leaves the folder right after it', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:4', 'list:4', -INDENT, INDENT), {
      depth: 0,
      target: { folderId: null, index: 2 },
    })
  })

  test('between a folder title and its lists is always inside, whatever the offset', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:2', 'list:3', -INDENT, INDENT), {
      depth: 1,
      target: { folderId: 10, index: 0 },
    })
  })

  test('a list in the middle of a folder cannot be outdented', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:3', 'list:3', -INDENT, INDENT), {
      depth: 1,
      target: { folderId: 10, index: 0 },
    })
  })

  test('below the last list of a folder: right = inside at the end, left or none = outside', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:1', 'list:4', INDENT, INDENT), {
      depth: 1,
      target: { folderId: 10, index: 2 },
    })
    assert.deepEqual(projectSidebarDrop(expanded, 'list:1', 'list:4', 0, INDENT), {
      depth: 0,
      target: { folderId: null, index: 1 },
    })
  })

  test('below a collapsed folder: right = into it, last; otherwise outside', () => {
    assert.deepEqual(projectSidebarDrop(collapsed, 'list:1', 'folder:10', INDENT, INDENT), {
      depth: 1,
      target: { folderId: 10, index: 2 },
    })
    assert.deepEqual(projectSidebarDrop(collapsed, 'list:1', 'folder:10', 0, INDENT), {
      depth: 0,
      target: { folderId: null, index: 1 },
    })
  })

  test('a top-level list cannot be indented without a folder above it', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:2', 'list:1', INDENT, INDENT), {
      depth: 0,
      target: { folderId: null, index: 0 },
    })
  })

  test('folders always stay at depth 0; the dragged folder is passed in collapsed', () => {
    assert.deepEqual(projectSidebarDrop(collapsed, 'folder:10', 'list:1', INDENT, INDENT), {
      depth: 0,
      target: { folderId: null, index: 0 },
    })
  })

  test('a large offset counts as one level; unknown keys give null', () => {
    assert.deepEqual(projectSidebarDrop(expanded, 'list:1', 'list:4', 5 * INDENT, INDENT), {
      depth: 1,
      target: { folderId: 10, index: 2 },
    })
    assert.equal(projectSidebarDrop(expanded, 'list:99', 'list:1', 0, INDENT), null)
    assert.equal(projectSidebarDrop(expanded, 'list:1', 'list:99', 0, INDENT), null)
  })

  test('the projected target feeds planSidebarDrop', () => {
    const projected = projectSidebarDrop(expanded, 'list:3', 'list:1', 0, INDENT)
    assert.ok(projected)
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 3 }, projected.target), {
      folderChange: { listId: 3, folderId: null },
      order: {
        folderId: null,
        items: [
          { type: 'list', id: 3 },
          { type: 'list', id: 1 },
          { type: 'folder', id: 10 },
          { type: 'list', id: 2 },
        ],
      },
    })
  })
})
