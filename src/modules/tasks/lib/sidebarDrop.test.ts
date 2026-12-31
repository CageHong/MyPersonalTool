import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sidebarTree, type ListFolder, type ListsResponse, type TaskList } from './lists'
import { flattenSidebar, planSidebarDrop, planTaskDrop, resolveSidebarHover } from './sidebarDrop'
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
    parentTaskId: null,
    tagIds: [],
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

// ---- 整個左欄攤平成一條清單 ----
// flattenSidebar 把樹攤平成一條清單。key:'list:<id>'、'folder:<id>'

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

// ---- 二次重做:懸浮方塊+白線(decisions §6i「拖曳」表「二次重做」那幾列)----
// resolveSidebarHover(flat, activeKey, overKey, ratio):ratio 是游標在 over 那一列的垂直位置(0 = 頂、1 = 底)。
// 清單列:上半 = 線在它前面,下半 = 線在它後面,線跟那一列同一層。
// 資料夾列(被拖的是清單):上 1/4 = 線在資料夾前;中間 = 放進資料夾、排最後;下 1/4 = 收合時線在資料夾後、展開時線在它第一個清單前。
// 被拖的是資料夾:只會是最上層的線,不會放進資料夾。

describe('resolveSidebarHover', () => {
  const expanded = flattenSidebar(TREE, new Set())
  const collapsed = flattenSidebar(TREE, new Set([10]))

  test('dragging a list out of a folder to the very top', () => {
    assert.deepEqual(resolveSidebarHover(expanded, 'list:3', 'list:1', 0.2), {
      kind: 'line',
      anchorKey: 'list:1',
      position: 'before',
      depth: 0,
      target: { folderId: null, index: 0 },
    })
  })

  test('the middle of a folder row means into the folder, last', () => {
    for (const flat of [expanded, collapsed]) {
      assert.deepEqual(resolveSidebarHover(flat, 'list:1', 'folder:10', 0.5), {
        kind: 'folder',
        folderId: 10,
        target: { folderId: 10, index: 2 },
      })
    }
  })

  test('the top edge of a folder row is a top-level line before the folder', () => {
    assert.deepEqual(resolveSidebarHover(expanded, 'list:2', 'folder:10', 0.1), {
      kind: 'line',
      anchorKey: 'folder:10',
      position: 'before',
      depth: 0,
      target: { folderId: null, index: 1 },
    })
  })

  test('the bottom edge of a folder row: after it when collapsed, before its first list when expanded', () => {
    assert.deepEqual(resolveSidebarHover(collapsed, 'list:1', 'folder:10', 0.9), {
      kind: 'line',
      anchorKey: 'folder:10',
      position: 'after',
      depth: 0,
      target: { folderId: null, index: 1 },
    })
    assert.deepEqual(resolveSidebarHover(expanded, 'list:2', 'folder:10', 0.9), {
      kind: 'line',
      anchorKey: 'list:3',
      position: 'before',
      depth: 1,
      target: { folderId: 10, index: 0 },
    })
  })

  test('lines on lists inside a folder stay inside, including after the last one', () => {
    assert.deepEqual(resolveSidebarHover(expanded, 'list:1', 'list:3', 0.3), {
      kind: 'line',
      anchorKey: 'list:3',
      position: 'before',
      depth: 1,
      target: { folderId: 10, index: 0 },
    })
    assert.deepEqual(resolveSidebarHover(expanded, 'list:1', 'list:4', 0.8), {
      kind: 'line',
      anchorKey: 'list:4',
      position: 'after',
      depth: 1,
      target: { folderId: 10, index: 2 },
    })
  })

  test('lines on top-level lists are top-level; the index ignores the dragged list', () => {
    assert.deepEqual(resolveSidebarHover(expanded, 'list:3', 'list:2', 0.3), {
      kind: 'line',
      anchorKey: 'list:2',
      position: 'before',
      depth: 0,
      target: { folderId: null, index: 2 },
    })
    assert.deepEqual(resolveSidebarHover(expanded, 'list:1', 'list:2', 0.7), {
      kind: 'line',
      anchorKey: 'list:2',
      position: 'after',
      depth: 0,
      target: { folderId: null, index: 2 },
    })
  })

  test('a dragged folder only gets top-level lines, never into a folder', () => {
    // 被拖的資料夾以收合狀態攤平
    assert.deepEqual(resolveSidebarHover(collapsed, 'folder:10', 'list:1', 0.2), {
      kind: 'line',
      anchorKey: 'list:1',
      position: 'before',
      depth: 0,
      target: { folderId: null, index: 0 },
    })
    assert.deepEqual(resolveSidebarHover(collapsed, 'folder:10', 'list:2', 0.8), {
      kind: 'line',
      anchorKey: 'list:2',
      position: 'after',
      depth: 0,
      target: { folderId: null, index: 2 },
    })
  })

  test('a folder dragged over another folder: halves decide before or after, never into', () => {
    const two = sidebarTree({ folders: [folder(10, 0), folder(20, 1)], lists: [list(3, 0, { folderId: 20 })], archived: [] })
    const flat = flattenSidebar(two, new Set([10]))
    assert.deepEqual(resolveSidebarHover(flat, 'folder:10', 'folder:20', 0.5), {
      kind: 'line',
      anchorKey: 'folder:20',
      position: 'after',
      depth: 0,
      target: { folderId: null, index: 1 },
    })
    // 被拖的是資料夾時,經過別的資料夾裡的清單 = 線在那個資料夾後面
    assert.deepEqual(resolveSidebarHover(flat, 'folder:10', 'list:3', 0.2), {
      kind: 'line',
      anchorKey: 'folder:20',
      position: 'after',
      depth: 0,
      target: { folderId: null, index: 1 },
    })
  })

  test('over itself, or unknown keys, gives null', () => {
    assert.equal(resolveSidebarHover(expanded, 'list:1', 'list:1', 0.5), null)
    assert.equal(resolveSidebarHover(expanded, 'list:99', 'list:1', 0.5), null)
    assert.equal(resolveSidebarHover(expanded, 'list:1', 'list:99', 0.5), null)
  })

  test('the target feeds planSidebarDrop', () => {
    const hover = resolveSidebarHover(expanded, 'list:3', 'list:1', 0.2)
    assert.ok(hover)
    assert.deepEqual(planSidebarDrop(TREE, { type: 'list', id: 3 }, hover.target), {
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
