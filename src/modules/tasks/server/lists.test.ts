// 必須是第一個 import:在 db 連線建立前切到記憶體資料庫
import '../test/setup'
import assert from 'node:assert/strict'
import { before, beforeEach, describe, test } from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { applyMigrations, db } from '../db'
import { task, taskList, taskListFolder, taskListView, taskRecurrenceRule } from '../db/schema'
import { NotFoundError, ValidationError } from './errors'
import {
  createFolder,
  createList,
  deleteFolder,
  deleteList,
  listLists,
  reorderLists,
  updateFolder,
  updateList,
} from './lists'
import { saveViewSettings, listViewSettings } from './listViews'
import { createRuleFromTask, getRule, updateRule } from './recurrence'
import { createTask, createTasks, deleteTask, listTasks, updateTask } from './tasks'
import { listTrash, restoreTask } from './trash'

// 規格:docs/tasks/decisions.md §6i(含「實作前補定」那張表)

const TODAY = '2026-09-18'
const TOMORROW = '2026-09-19'

before(() => {
  assert.equal(process.env.TASKS_DB_PATH, ':memory:')
  applyMigrations(db)
})

beforeEach(() => {
  db.delete(task).run()
  db.delete(taskRecurrenceRule).run()
  db.delete(taskList).run()
  db.delete(taskListFolder).run()
  db.delete(taskListView).run()
})

function fieldsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof ValidationError, `expected ValidationError, got ${String(error)}`)
    return error.fields
  }
  assert.fail('expected ValidationError')
}

// 左欄最上層的樣子:'f:名稱' 是資料夾,'l:名稱' 是清單
function topLevel(): string[] {
  const { folders, lists } = listLists()
  const items = [
    ...folders.map((folder) => ({ position: folder.position, label: `f:${folder.name}` })),
    ...lists
      .filter((list) => list.folderId === null)
      .map((list) => ({ position: list.position, label: `l:${list.name}` })),
  ]
  return items.sort((a, b) => a.position - b.position).map((item) => item.label)
}

function namesIn(folderId: number): string[] {
  return listLists()
    .lists.filter((list) => list.folderId === folderId)
    .map((list) => list.name)
}

function archivedNames(): string[] {
  return listLists().archived.map((list) => list.name)
}

function live(id: number) {
  return listTasks({ today: TODAY }).find((row) => row.id === id)
}

function instancesOf(ruleId: number) {
  return listTasks({ today: TODAY }).filter((row) => row.recurrenceRuleId === ruleId)
}

// 用 SQL 讀,跟 schema 的欄位名綁在一起
function listIdOf(taskId: number): number | null {
  return db.get<{ list_id: number | null }>(sql`select list_id from task where id = ${taskId}`).list_id
}

function setArchivedAt(listId: number, value: number) {
  db.run(sql`update task_list set archived_at = ${value} where id = ${listId}`)
}

describe('lists and folders', () => {
  test('a new list is appended to the end of its level; names are trimmed', () => {
    createList({ name: '  工作  ' })
    const folder = createFolder({ name: '生活' })
    createList({ name: '旅行' })
    createList({ name: '採買', folderId: folder.id })
    createList({ name: '健身', folderId: folder.id })

    assert.deepEqual(topLevel(), ['l:工作', 'f:生活', 'l:旅行'])
    assert.deepEqual(namesIn(folder.id), ['採買', '健身'])
  })

  test('names are required; duplicates are allowed', () => {
    assert.deepEqual(fieldsOf(() => createList({ name: '   ' })), { name: 'required' })
    assert.deepEqual(fieldsOf(() => createFolder({ name: '' })), { name: 'required' })
    createList({ name: '工作' })
    createList({ name: '工作' })
    assert.equal(listLists().lists.length, 2)
  })

  test('a list cannot be created in a folder that does not exist', () => {
    assert.deepEqual(fieldsOf(() => createList({ name: '工作', folderId: 999 })), {
      folderId: 'invalid_value',
    })
  })

  test('rename a list and a folder', () => {
    const list = createList({ name: '工作' })
    const folder = createFolder({ name: '生活' })
    updateList(list.id, { name: ' 公司 ' })
    updateFolder(folder.id, { name: '家' })
    assert.deepEqual(topLevel(), ['l:公司', 'f:家'])
    assert.deepEqual(fieldsOf(() => updateList(list.id, { name: '' })), { name: 'required' })
  })

  test('unknown ids throw NotFoundError', () => {
    assert.throws(() => updateList(999, { name: 'x' }), NotFoundError)
    assert.throws(() => deleteList(999, TODAY), NotFoundError)
    assert.throws(() => updateFolder(999, { name: 'x' }), NotFoundError)
    assert.throws(() => deleteFolder(999), NotFoundError)
  })

  test('moving a list into or out of a folder puts it last in the new level', () => {
    const folder = createFolder({ name: '生活' })
    const work = createList({ name: '工作' })
    createList({ name: '採買', folderId: folder.id })
    createList({ name: '旅行' })

    updateList(work.id, { folderId: folder.id })
    assert.deepEqual(topLevel(), ['f:生活', 'l:旅行'])
    assert.deepEqual(namesIn(folder.id), ['採買', '工作'])

    updateList(work.id, { folderId: null })
    assert.deepEqual(topLevel(), ['f:生活', 'l:旅行', 'l:工作'])

    assert.deepEqual(fieldsOf(() => updateList(work.id, { folderId: 999 })), { folderId: 'invalid_value' })
  })
})

describe('reorderLists', () => {
  test('folders and lists interleave at the top level; positions are renumbered from 0', () => {
    const a = createList({ name: 'A' })
    const f = createFolder({ name: 'F' })
    const b = createList({ name: 'B' })

    reorderLists(null, [
      { type: 'list', id: b.id },
      { type: 'list', id: a.id },
      { type: 'folder', id: f.id },
    ])
    assert.deepEqual(topLevel(), ['l:B', 'l:A', 'f:F'])

    const { folders, lists } = listLists()
    const positions = [...folders.map((x) => x.position), ...lists.map((x) => x.position)].sort()
    assert.deepEqual(positions, [0, 1, 2])
  })

  test('inside a folder, only its lists', () => {
    const f = createFolder({ name: 'F' })
    const a = createList({ name: 'A', folderId: f.id })
    const b = createList({ name: 'B', folderId: f.id })
    reorderLists(f.id, [
      { type: 'list', id: b.id },
      { type: 'list', id: a.id },
    ])
    assert.deepEqual(namesIn(f.id), ['B', 'A'])
  })

  test('the items must be exactly the active members of that level', () => {
    const f = createFolder({ name: 'F' })
    const a = createList({ name: 'A' })
    const b = createList({ name: 'B' })
    const inFolder = createList({ name: 'C', folderId: f.id })
    const archived = createList({ name: 'Z' })
    updateList(archived.id, { archived: true })

    const full = [
      { type: 'folder' as const, id: f.id },
      { type: 'list' as const, id: a.id },
      { type: 'list' as const, id: b.id },
    ]
    // 少一個
    assert.deepEqual(fieldsOf(() => reorderLists(null, full.slice(0, 2))), { items: 'mismatch' })
    // 別層的清單
    assert.deepEqual(fieldsOf(() => reorderLists(null, [...full, { type: 'list', id: inFolder.id }])), {
      items: 'mismatch',
    })
    // 已歸檔的不參與排序
    assert.deepEqual(fieldsOf(() => reorderLists(null, [...full, { type: 'list', id: archived.id }])), {
      items: 'mismatch',
    })
    // 重複
    assert.deepEqual(fieldsOf(() => reorderLists(null, [...full.slice(0, 2), full[1]])), { items: 'mismatch' })
    // 資料夾裡不能放資料夾
    assert.deepEqual(
      fieldsOf(() => reorderLists(f.id, [{ type: 'list', id: inFolder.id }, { type: 'folder', id: f.id }])),
      { items: 'mismatch' },
    )
    // 失敗時不寫入
    assert.deepEqual(topLevel(), ['f:F', 'l:A', 'l:B'])

    assert.throws(() => reorderLists(999, []), NotFoundError)
  })
})

describe('archive', () => {
  test('archived lists leave their level and are listed newest first', () => {
    const a = createList({ name: 'A' })
    const b = createList({ name: 'B' })
    createList({ name: 'C' })
    updateList(a.id, { archived: true })
    updateList(b.id, { archived: true })
    setArchivedAt(a.id, 100)
    setArchivedAt(b.id, 200)

    assert.deepEqual(topLevel(), ['l:C'])
    assert.deepEqual(archivedNames(), ['B', 'A'])
    assert.ok(listLists().archived.every((list) => list.archivedAt !== null))
  })

  test('unarchiving returns the list to its folder, last', () => {
    const f = createFolder({ name: 'F' })
    const a = createList({ name: 'A', folderId: f.id })
    createList({ name: 'B', folderId: f.id })
    updateList(a.id, { archived: true })
    assert.deepEqual(namesIn(f.id), ['B'])

    updateList(a.id, { archived: false })
    assert.deepEqual(namesIn(f.id), ['B', 'A'])
    assert.deepEqual(archivedNames(), [])
  })

  test('archiving twice keeps the first archivedAt', () => {
    const a = createList({ name: 'A' })
    updateList(a.id, { archived: true })
    setArchivedAt(a.id, 100)
    updateList(a.id, { archived: true })
    assert.equal(listLists().archived[0].archivedAt, 100)
  })

  test('archived must be a boolean', () => {
    const a = createList({ name: 'A' })
    assert.deepEqual(fieldsOf(() => updateList(a.id, { archived: 1 as unknown as boolean })), {
      archived: 'invalid_value',
    })
  })
})

describe('deleteFolder', () => {
  test('its lists, archived ones included, move to the end of the top level in their order', () => {
    createList({ name: 'A' })
    const f = createFolder({ name: 'F' })
    createList({ name: 'B' })
    const x = createList({ name: 'X', folderId: f.id })
    createList({ name: 'Y', folderId: f.id })
    const z = createList({ name: 'Z', folderId: f.id })
    updateList(z.id, { archived: true })
    const t = createTask({ title: '任務', listId: x.id })

    deleteFolder(f.id)

    assert.deepEqual(topLevel(), ['l:A', 'l:B', 'l:X', 'l:Y'])
    assert.equal(listLists().folders.length, 0)
    assert.equal(listLists().archived[0].folderId, null)
    // 任務不動
    assert.equal(live(t.id)?.listId, x.id)

    // 取消歸檔的回到最上層
    updateList(z.id, { archived: false })
    assert.deepEqual(topLevel(), ['l:A', 'l:B', 'l:X', 'l:Y', 'l:Z'])
  })
})

describe('tasks in lists', () => {
  test('listId null is the inbox; existing and new tasks without a list are in it', () => {
    const t = createTask({ title: '收集箱的事' })
    assert.equal(t.listId, null)
  })

  test('create in a list, and move between lists and back to the inbox', () => {
    const work = createList({ name: '工作' })
    const home = createList({ name: '家' })
    const t = createTask({ title: '寫報告', listId: work.id })
    assert.equal(t.listId, work.id)

    assert.equal(updateTask(t.id, { listId: home.id }).listId, home.id)
    assert.equal(updateTask(t.id, { listId: null }).listId, null)
  })

  test('batch create takes listId', () => {
    const work = createList({ name: '工作' })
    const created = createTasks([
      { title: 'a', listId: work.id },
      { title: 'b', listId: work.id },
    ])
    assert.deepEqual(
      created.map((row) => row.listId),
      [work.id, work.id],
    )
  })

  test('unknown or archived lists are rejected', () => {
    const archived = createList({ name: '舊' })
    updateList(archived.id, { archived: true })
    const t = createTask({ title: 't' })

    assert.deepEqual(fieldsOf(() => createTask({ title: 't', listId: 999 })), { listId: 'invalid_value' })
    assert.deepEqual(fieldsOf(() => createTask({ title: 't', listId: archived.id })), {
      listId: 'invalid_value',
    })
    assert.deepEqual(fieldsOf(() => updateTask(t.id, { listId: archived.id })), { listId: 'invalid_value' })
    assert.equal(live(t.id)?.listId, null)
  })

  test('tasks in an archived list are still returned by listTasks and stay editable', () => {
    const list = createList({ name: '舊' })
    const t = createTask({ title: 't', listId: list.id })
    updateList(list.id, { archived: true })
    assert.equal(live(t.id)?.listId, list.id)
    assert.equal(updateTask(t.id, { title: 't2' }).title, 't2')
  })
})

describe('deleteList', () => {
  test('its tasks go to the trash and the list row is deleted', () => {
    const list = createList({ name: '工作' })
    const open = createTask({ title: '未完成', listId: list.id })
    const done = createTask({ title: '已完成', listId: list.id })
    updateTask(done.id, { done: true })
    const other = createTask({ title: '收集箱' })

    deleteList(list.id, TODAY)

    assert.deepEqual(
      listTasks({ today: TODAY }).map((row) => row.id),
      [other.id],
    )
    assert.deepEqual(
      listTrash()
        .map((row) => row.id)
        .sort(),
      [open.id, done.id].sort(),
    )
    assert.equal(db.select().from(taskList).where(eq(taskList.id, list.id)).all().length, 0)
  })

  test('a task restored after its list is gone goes to the inbox', () => {
    const list = createList({ name: '工作' })
    const t = createTask({ title: 't', listId: list.id })
    deleteList(list.id, TODAY)
    restoreTask(t.id)
    assert.equal(live(t.id)?.listId, null)
  })

  test('a task already in the trash also loses its listId', () => {
    const list = createList({ name: '工作' })
    const t = createTask({ title: 't', listId: list.id })
    deleteTask(t.id)
    deleteList(list.id, TODAY)
    assert.equal(listIdOf(t.id), null)
  })

  test('its view settings are deleted', () => {
    const list = createList({ name: '工作' })
    const keep = createList({ name: '家' })
    const settings = { groupBy: 'priority', sortBy: 'title', sortDirection: 'asc' } as const
    saveViewSettings(`list:${list.id}`, settings)
    saveViewSettings(`list:${keep.id}`, settings)
    saveViewSettings('inbox', settings)

    deleteList(list.id, TODAY)
    assert.deepEqual(
      listViewSettings()
        .map((row) => row.listKey)
        .sort(),
      ['inbox', `list:${keep.id}`].sort(),
    )
  })

  test('its recurrence rules are stopped, and no instance appears in the inbox', () => {
    const list = createList({ name: '工作' })
    const source = createTask({ title: '週會', dueDate: TODAY, listId: list.id })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
    assert.ok(instancesOf(rule.id).length > 1)

    deleteList(list.id, TODAY)

    const stopped = getRule(rule.id)
    assert.notEqual(stopped.endedAt, null)
    assert.equal(stopped.listId, null)
    // 今天之後未完成的實例照「停止重複」硬刪;今天的進垃圾桶
    assert.deepEqual(instancesOf(rule.id), [])
    const trashed = listTrash().filter((row) => row.recurrenceRuleId === rule.id)
    assert.deepEqual(
      trashed.map((row) => row.occurrenceDate),
      [TODAY],
    )
    // 隔天讀取也不會再長出來
    assert.deepEqual(
      listTasks({ today: TOMORROW }).filter((row) => row.recurrenceRuleId === rule.id),
      [],
    )
  })
})

describe('recurrence rules and lists', () => {
  test('a rule takes the list of the task it was made from, and every instance follows', () => {
    const list = createList({ name: '家' })
    const source = createTask({ title: '倒垃圾', dueDate: TODAY, listId: list.id })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)

    assert.equal(getRule(rule.id).listId, list.id)
    const instances = instancesOf(rule.id)
    assert.ok(instances.length > 1)
    assert.ok(instances.every((row) => row.listId === list.id))
  })

  test('an instance cannot change list on its own', () => {
    const list = createList({ name: '家' })
    const source = createTask({ title: '倒垃圾', dueDate: TODAY })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
    const first = instancesOf(rule.id)[0]
    assert.deepEqual(fieldsOf(() => updateTask(first.id, { listId: list.id })), { listId: 'not_allowed' })
  })

  test('changing the rule list moves every incomplete instance, overdue included; completed ones stay', () => {
    const home = createList({ name: '家' })
    const work = createList({ name: '工作' })
    const YESTERDAY = '2026-09-17'
    const source = createTask({ title: '倒垃圾', dueDate: YESTERDAY, listId: home.id })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: YESTERDAY }, YESTERDAY)
    // 昨天的實例要編輯過,否則今天讀取時會被「錯過就跳過」刪掉(§6a)
    const atYesterday = listTasks({ today: YESTERDAY }).find(
      (row) => row.recurrenceRuleId === rule.id && row.occurrenceDate === YESTERDAY,
    )
    assert.ok(atYesterday)
    updateTask(atYesterday.id, { notes: '還沒倒' })
    const [yesterday, today] = instancesOf(rule.id).sort((a, b) =>
      (a.occurrenceDate ?? '') < (b.occurrenceDate ?? '') ? -1 : 1,
    )
    assert.equal(yesterday.occurrenceDate, YESTERDAY)
    assert.equal(today.occurrenceDate, TODAY)
    updateTask(today.id, { done: true })

    const updated = updateRule(rule.id, { listId: work.id }, TODAY)
    assert.equal(updated.listId, work.id)

    const after = instancesOf(rule.id)
    assert.equal(after.find((row) => row.id === yesterday.id)?.listId, work.id)
    assert.equal(after.find((row) => row.id === today.id)?.listId, home.id)
    const future = after.filter((row) => (row.occurrenceDate ?? '') > TODAY)
    assert.ok(future.length > 0)
    assert.ok(future.every((row) => row.listId === work.id))
  })

  test('changing only the list does not regenerate instances', () => {
    const work = createList({ name: '工作' })
    const source = createTask({ title: '倒垃圾', dueDate: TODAY })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
    const before = instancesOf(rule.id)
      .map((row) => row.id)
      .sort()
    updateRule(rule.id, { listId: work.id }, TODAY)
    const after = instancesOf(rule.id)
      .map((row) => row.id)
      .sort()
    assert.deepEqual(after, before)
  })

  test('rule listId is validated like a task listId', () => {
    const archived = createList({ name: '舊' })
    updateList(archived.id, { archived: true })
    const source = createTask({ title: '倒垃圾', dueDate: TODAY })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
    assert.deepEqual(fieldsOf(() => updateRule(rule.id, { listId: 999 }, TODAY)), { listId: 'invalid_value' })
    assert.deepEqual(fieldsOf(() => updateRule(rule.id, { listId: archived.id }, TODAY)), {
      listId: 'invalid_value',
    })
  })

  test('a rule in an archived list keeps generating instances into that list', () => {
    const list = createList({ name: '家' })
    const source = createTask({ title: '倒垃圾', dueDate: TODAY, listId: list.id })
    const rule = createRuleFromTask(source.id, { freq: 'daily', interval: 1, startDate: TODAY }, TODAY)
    updateList(list.id, { archived: true })

    const later = '2026-10-30'
    const instances = listTasks({ today: later }).filter((row) => row.recurrenceRuleId === rule.id)
    assert.ok(instances.some((row) => (row.occurrenceDate ?? '') > '2026-10-20'))
    assert.ok(instances.every((row) => row.listId === list.id))
  })
})

// 0013 的 SQL 曾少了 ON DELETE SET NULL(drizzle-kit 加欄位時沒帶出);資料庫層的外鍵要跟 schema 一致
describe('list_id foreign keys', () => {
  test('task and task_recurrence_rule set list_id to null when a list row is deleted', () => {
    for (const table of ['task', 'task_recurrence_rule']) {
      const keys = db.all<{ table: string; from: string; on_delete: string }>(
        sql.raw(`PRAGMA foreign_key_list(${table})`),
      )
      const listKey = keys.find((key) => key.from === 'list_id')
      assert.equal(listKey?.table, 'task_list', table)
      assert.equal(listKey?.on_delete, 'SET NULL', table)
    }
  })
})
