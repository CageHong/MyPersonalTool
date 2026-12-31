import { and, asc, desc, eq, isNotNull, isNull, max } from 'drizzle-orm'
import { db } from '../db'
import { task, taskList, taskListFolder, taskListView, taskRecurrenceRule } from '../db/schema'
import { NotFoundError, ValidationError } from './errors'
import { stopRuleInTx } from './recurrence'

export type TaskListFolder = typeof taskListFolder.$inferSelect
export type TaskList = typeof taskList.$inferSelect

export type ListsResponse = {
  folders: TaskListFolder[]
  lists: TaskList[]
  archived: TaskList[]
}

export type CreateListInput = {
  name: string
  folderId?: number | null
}

export type UpdateListPatch = {
  name?: string
  folderId?: number | null
  archived?: boolean
}

export type CreateFolderInput = {
  name: string
}

export type UpdateFolderPatch = {
  name?: string
}

export type ReorderListItem = {
  type: 'list' | 'folder'
  id: number
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function now(): number {
  return Math.floor(Date.now() / 1000)
}

function assertName(name: unknown): string {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new ValidationError({ name: 'required' })
  }
  return name.trim()
}

function assertFolderExistsAsField(tx: Tx, folderId: unknown): number {
  if (typeof folderId !== 'number' || !Number.isInteger(folderId)) {
    throw new ValidationError({ folderId: 'invalid_value' })
  }
  const [found] = tx
    .select({ id: taskListFolder.id })
    .from(taskListFolder)
    .where(eq(taskListFolder.id, folderId))
    .limit(1)
    .all()
  if (!found) {
    throw new ValidationError({ folderId: 'invalid_value' })
  }
  return found.id
}

function selectFolderOrThrow(tx: Tx, folderId: number): TaskListFolder {
  const [found] = tx
    .select()
    .from(taskListFolder)
    .where(eq(taskListFolder.id, folderId))
    .limit(1)
    .all()
  if (!found) {
    throw new NotFoundError(folderId)
  }
  return found
}

function nextPosition(tx: Tx, folderId: number | null): number {
  if (folderId === null) {
    const [folderRow] = tx.select({ value: max(taskListFolder.position) }).from(taskListFolder).all()
    const [listRow] = tx
      .select({ value: max(taskList.position) })
      .from(taskList)
      .where(and(isNull(taskList.folderId), isNull(taskList.archivedAt)))
      .all()
    return Math.max(-1, folderRow?.value ?? -1, listRow?.value ?? -1) + 1
  }

  const [listRow] = tx
    .select({ value: max(taskList.position) })
    .from(taskList)
    .where(and(eq(taskList.folderId, folderId), isNull(taskList.archivedAt)))
    .all()
  return Math.max(-1, listRow?.value ?? -1) + 1
}

export function listLists(): ListsResponse {
  const folders = db
    .select()
    .from(taskListFolder)
    .orderBy(asc(taskListFolder.position), asc(taskListFolder.id))
    .all()
  const lists = db
    .select()
    .from(taskList)
    .where(isNull(taskList.archivedAt))
    .orderBy(asc(taskList.position), asc(taskList.id))
    .all()
  const archived = db
    .select()
    .from(taskList)
    .where(isNotNull(taskList.archivedAt))
    .orderBy(desc(taskList.archivedAt), desc(taskList.id))
    .all()
  return { folders, lists, archived }
}

export function createList(input: CreateListInput): TaskList {
  const name = assertName(input?.name)
  const rawFolderId = input?.folderId ?? null

  return db.transaction((tx) => {
    const folderId = rawFolderId === null ? null : assertFolderExistsAsField(tx, rawFolderId)
    const timestamp = now()
    const [created] = tx
      .insert(taskList)
      .values({
        name,
        folderId,
        position: nextPosition(tx, folderId),
        archivedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .returning()
      .all()
    return created
  })
}

export function updateList(id: number, patch: UpdateListPatch): TaskList {
  const fields: Record<string, string> = {}
  if (patch.name !== undefined && (typeof patch.name !== 'string' || patch.name.trim() === '')) {
    fields.name = 'required'
  }
  if (patch.archived !== undefined && typeof patch.archived !== 'boolean') {
    fields.archived = 'invalid_value'
  }
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }

  return db.transaction((tx) => {
    const [existing] = tx.select().from(taskList).where(eq(taskList.id, id)).limit(1).all()
    if (!existing) {
      throw new NotFoundError(id)
    }

    const targetFolderId =
      patch.folderId === undefined
        ? existing.folderId
        : patch.folderId === null
          ? null
          : assertFolderExistsAsField(tx, patch.folderId)
    const folderChanged = targetFolderId !== existing.folderId
    const wasArchived = existing.archivedAt !== null
    const targetArchived = patch.archived !== undefined ? patch.archived : wasArchived

    const updates: Partial<typeof taskList.$inferInsert> = {}
    if (patch.name !== undefined && patch.name.trim() !== existing.name) {
      updates.name = patch.name.trim()
    }
    if (folderChanged) {
      updates.folderId = targetFolderId
    }
    if (patch.archived === true && !wasArchived) {
      updates.archivedAt = now()
    } else if (patch.archived === false && wasArchived) {
      updates.archivedAt = null
    }

    // 移入新層級或取消歸檔時排在該層最後;已歸檔清單不參與排序
    if ((!targetArchived && folderChanged) || (wasArchived && patch.archived === false)) {
      updates.position = nextPosition(tx, targetFolderId)
    }

    if (Object.keys(updates).length === 0) {
      return existing
    }

    updates.updatedAt = now()
    const [updated] = tx.update(taskList).set(updates).where(eq(taskList.id, id)).returning().all()
    return updated
  })
}

// 刪除清單(decisions §6i):
// 1. 停止該清單的進行中重複規則(補齊後設 endedAt 並硬刪明天起未完成實例)
// 2. 將清單內未進垃圾桶的任務軟刪除(已在垃圾桶的保留原本 deletedAt)
// 3. 刪除該清單的呈現設定(task_list_view)
// 4. 刪除清單列(外鍵 ON DELETE SET NULL 同步清掉任務與規則的 list_id)
export function deleteList(id: number, today: string): void {
  db.transaction((tx) => {
    const [existing] = tx
      .select({ id: taskList.id })
      .from(taskList)
      .where(eq(taskList.id, id))
      .limit(1)
      .all()
    if (!existing) {
      throw new NotFoundError(id)
    }

    const activeRules = tx
      .select({ id: taskRecurrenceRule.id })
      .from(taskRecurrenceRule)
      .where(and(eq(taskRecurrenceRule.listId, id), isNull(taskRecurrenceRule.endedAt)))
      .all()
    for (const rule of activeRules) {
      stopRuleInTx(tx, rule.id, today)
    }

    // 子任務跟母任務同清單,會一起進垃圾桶;記下它們是跟著母任務來的,還原時才會一起回來(decisions §6g)
    tx.update(task)
      .set({ deletedByParent: true })
      .where(and(eq(task.listId, id), isNull(task.deletedAt), isNotNull(task.parentTaskId)))
      .run()
    tx.update(task)
      .set({ deletedAt: now() })
      .where(and(eq(task.listId, id), isNull(task.deletedAt)))
      .run()

    // 外鍵已是 ON DELETE SET NULL;這裡仍明確清空,不依賴外鍵動作
    // (沙盒資料庫是在 0013 補上 SET NULL 之前套用的)
    tx.update(task).set({ listId: null }).where(eq(task.listId, id)).run()
    tx.update(taskRecurrenceRule)
      .set({ listId: null })
      .where(eq(taskRecurrenceRule.listId, id))
      .run()

    tx.delete(taskListView).where(eq(taskListView.listKey, `list:${id}`)).run()
    tx.delete(taskList).where(eq(taskList.id, id)).run()
  })
}

export function createFolder(input: CreateFolderInput): TaskListFolder {
  const name = assertName(input?.name)
  return db.transaction((tx) => {
    const timestamp = now()
    const [created] = tx
      .insert(taskListFolder)
      .values({
        name,
        position: nextPosition(tx, null),
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .returning()
      .all()
    return created
  })
}

export function updateFolder(id: number, patch: UpdateFolderPatch): TaskListFolder {
  if (patch.name !== undefined && (typeof patch.name !== 'string' || patch.name.trim() === '')) {
    throw new ValidationError({ name: 'required' })
  }

  return db.transaction((tx) => {
    const existing = selectFolderOrThrow(tx, id)
    if (patch.name === undefined || patch.name.trim() === existing.name) {
      return existing
    }
    const [updated] = tx
      .update(taskListFolder)
      .set({ name: patch.name.trim(), updatedAt: now() })
      .where(eq(taskListFolder.id, id))
      .returning()
      .all()
    return updated
  })
}

// 刪除資料夾時,裡面的清單(含已歸檔)移到最上層,未歸檔清單依原本順序接在最後(decisions §6i)
export function deleteFolder(id: number): void {
  db.transaction((tx) => {
    selectFolderOrThrow(tx, id)

    const members = tx
      .select()
      .from(taskList)
      .where(eq(taskList.folderId, id))
      .orderBy(asc(taskList.position), asc(taskList.id))
      .all()

    let nextPos = nextPosition(tx, null)
    for (const member of members) {
      if (member.archivedAt === null) {
        tx.update(taskList)
          .set({ folderId: null, position: nextPos++ })
          .where(eq(taskList.id, member.id))
          .run()
      } else {
        tx.update(taskList).set({ folderId: null }).where(eq(taskList.id, member.id)).run()
      }
    }

    tx.delete(taskListFolder).where(eq(taskListFolder.id, id)).run()
  })
}

export function reorderLists(folderId: number | null, items: ReorderListItem[]): void {
  if (folderId !== null && (typeof folderId !== 'number' || !Number.isInteger(folderId))) {
    throw new ValidationError({ folderId: 'invalid_value' })
  }

  db.transaction((tx) => {
    if (folderId !== null) {
      selectFolderOrThrow(tx, folderId)
    }

    const activeLists = tx
      .select({ id: taskList.id })
      .from(taskList)
      .where(
        and(
          folderId === null ? isNull(taskList.folderId) : eq(taskList.folderId, folderId),
          isNull(taskList.archivedAt),
        ),
      )
      .all()
    const activeFolders =
      folderId === null ? tx.select({ id: taskListFolder.id }).from(taskListFolder).all() : []

    const expectedKeys = new Set<string>([
      ...activeLists.map((row) => `list:${row.id}`),
      ...activeFolders.map((row) => `folder:${row.id}`),
    ])

    const validShape =
      Array.isArray(items) &&
      items.every(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item.type === 'list' || item.type === 'folder') &&
          Number.isInteger(item.id),
      )

    if (!validShape) {
      throw new ValidationError({ items: 'mismatch' })
    }

    const itemKeys = items.map((item) => `${item.type}:${item.id}`)
    const matches =
      itemKeys.length === expectedKeys.size &&
      new Set(itemKeys).size === itemKeys.length &&
      itemKeys.every((key) => expectedKeys.has(key))

    if (!matches) {
      throw new ValidationError({ items: 'mismatch' })
    }

    items.forEach((item, position) => {
      if (item.type === 'list') {
        tx.update(taskList).set({ position }).where(eq(taskList.id, item.id)).run()
      } else {
        tx.update(taskListFolder).set({ position }).where(eq(taskListFolder.id, item.id)).run()
      }
    })
  })
}
