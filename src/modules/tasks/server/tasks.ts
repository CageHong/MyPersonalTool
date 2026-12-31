import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { localDate } from '@/platform/date'
import { db } from '../db'
import { task, taskRecurrenceRule } from '../db/schema'
import { BULK_MAX_LINES } from '../lib/bulk'
import { NotFoundError, ValidationError } from './errors'
import { assertActiveList, fillInstances } from './recurrence'
import {
  assertParent,
  completeSubtasks,
  descendantsOf,
  detachTrashedSubtasks,
  moveSubtasksToList,
  reopenAncestors,
  reopenSubtasks,
  type Tx,
} from './subtasks'
import { areTagNames, resolveTagNames, sameIds, setTaskTags, taskTagIds, withTags } from './tags'
import { DUE_TIME_PATTERN, isCalendarDate, PRIORITY_VALUES } from './validation'

// 錯誤類別搬到 errors.ts;保留從這裡 import 的既有路徑
export { NotFoundError, ValidationError } from './errors'

type TaskRow = typeof task.$inferSelect
// 標籤的 id 由小到大
export type Task = TaskRow & { tagIds: number[] }

// id / createdAt / completedAt 不開放傳入
export type CreateTaskInput = {
  title: string
  notes?: string | null
  dueDate?: string | null
  dueTime?: string | null
  scheduledAt?: number | null
  durationMinutes?: number | null
  priority?: number | null
  parentTaskId?: number | null
  pinned?: boolean
  excludeFromSummary?: boolean
  listId?: number | null
  // 標籤的名稱;沒有的會建立
  tags?: string[]
}

// key 不存在 = 不改;值為 null = 設成 null。
// 完成狀態對外是布林值,存成 completedAt 只在這個檔案裡轉換;完成時間由伺服器寫入,不收 completedAt
export type UpdateTaskPatch = {
  title?: string
  notes?: string | null
  dueDate?: string | null
  dueTime?: string | null
  scheduledAt?: number | null
  durationMinutes?: number | null
  priority?: number | null
  parentTaskId?: number | null
  pinned?: boolean
  excludeFromSummary?: boolean
  listId?: number | null
  // 整份取代
  tags?: string[]
  done?: boolean
}

const UPDATABLE_KEYS = [
  'title',
  'notes',
  'dueDate',
  'dueTime',
  'scheduledAt',
  'durationMinutes',
  'priority',
  'parentTaskId',
  'pinned',
  'excludeFromSummary',
  'listId',
] as const

function collectErrors(
  input: CreateTaskInput | UpdateTaskPatch,
  requireTitle: boolean,
): Record<string, string> {
  const fields: Record<string, string> = {}

  if (requireTitle || input.title !== undefined) {
    if (typeof input.title !== 'string' || input.title.trim() === '') {
      fields.title = 'required'
    }
  }

  if (input.dueDate != null) {
    if (!isCalendarDate(input.dueDate)) {
      fields.dueDate = 'invalid_format'
    }
  }

  if (input.dueTime != null) {
    if (typeof input.dueTime !== 'string' || !DUE_TIME_PATTERN.test(input.dueTime)) {
      fields.dueTime = 'invalid_format'
    }
  }

  // null 與 0 同義,寫入前才正規化
  if (input.priority != null && !PRIORITY_VALUES.includes(input.priority)) {
    fields.priority = 'invalid_value'
  }

  // 只收布林值;不接受 0 / 1,存進資料庫的形狀由這一層決定
  if (input.pinned !== undefined && typeof input.pinned !== 'boolean') {
    fields.pinned = 'invalid_value'
  }

  if (input.excludeFromSummary !== undefined && typeof input.excludeFromSummary !== 'boolean') {
    fields.excludeFromSummary = 'invalid_value'
  }

  if (input.tags !== undefined && !areTagNames(input.tags)) {
    fields.tags = 'invalid_value'
  }

  // 重複實例的歸屬只由 src/modules/tasks/server/recurrence.ts 設定;明確拒絕,不默默忽略
  for (const key of ['recurrenceRuleId', 'occurrenceDate'] as const) {
    if (Object.hasOwn(input, key)) {
      fields[key] = 'not_allowed'
    }
  }

  return fields
}

function assertValid(input: CreateTaskInput | UpdateTaskPatch, requireTitle: boolean): void {
  const fields = collectErrors(input, requireTitle)
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }
}

export type TaskSort = 'default'

export type ListTasksOptions = {
  sort?: TaskSort
  // 補齊重複實例用的「今天」;不傳時用伺服器本地時區的今天
  today?: string
}

// 白名單:欄位名只能從這裡來,不從呼叫端的字串拼進 ORDER BY
const SORT_ORDERS: Record<TaskSort, SQL[]> = {
  // 未完成(0)在前,已完成(1)在後;同組內 createdAt 升冪,再以 id 打破平手
  default: [asc(sql`(${task.completedAt} is not null)`), asc(task.createdAt), asc(task.id)],
}

export function listTasks(options: ListTasksOptions = {}): Task[] {
  // 讀取時補齊:實例在被看到之前產生(decisions §6)
  fillInstances(options.today ?? localDate(new Date()))
  const rows = db
    .select()
    .from(task)
    .where(isNull(task.deletedAt))
    .orderBy(...SORT_ORDERS[options.sort ?? 'default'])
    .all()
  return withTags(db, rows)
}

// 新任務的母任務與清單。子任務的清單由母任務決定,呼叫端不能另外指定(decisions §6g)
function resolvePlacement(
  tx: Tx,
  input: CreateTaskInput,
): { parentTaskId: number | null; listId: number | null } {
  if (input.parentTaskId == null) {
    return { parentTaskId: null, listId: input.listId != null ? assertActiveList(tx, input.listId) : null }
  }
  const parent = assertParent(tx, input.parentTaskId)
  if (input.listId !== undefined && input.listId !== parent.listId) {
    throw new ValidationError({ listId: 'not_allowed' })
  }
  return {
    parentTaskId: parent.id,
    listId: parent.listId !== null ? assertActiveList(tx, parent.listId) : null,
  }
}

export function createTask(input: CreateTaskInput): Task {
  assertValid(input, true)

  return db.transaction((tx) => {
    const { parentTaskId, listId } = resolvePlacement(tx, input)
    reopenAncestors(tx, parentTaskId)
    const [created] = tx
      .insert(task)
      .values({
        title: input.title.trim(),
        notes: input.notes ?? null,
        dueDate: input.dueDate ?? null,
        dueTime: input.dueTime ?? null,
        scheduledAt: input.scheduledAt ?? null,
        durationMinutes: input.durationMinutes ?? null,
        priority: input.priority ?? 0,
        completedAt: null,
        createdAt: Math.floor(Date.now() / 1000),
        parentTaskId,
        pinned: input.pinned ?? false,
        excludeFromSummary: input.excludeFromSummary ?? false,
        listId,
      })
      .returning()
      .all()

    const tagIds = resolveTagNames(tx, input.tags ?? [])
    setTaskTags(tx, created.id, tagIds)
    return { ...created, tagIds }
  })
}

// 批次貼上的上限,與 src/modules/tasks/lib/bulk.ts 的 BULK_MAX_LINES 同值:避免誤貼一整份文件
export const BATCH_MAX = BULK_MAX_LINES

// 整批包在一個 transaction:要麼全部建立,要麼全部不寫入(decisions §6f)。
// 驗證在寫入之前全部做完;錯誤的 key 是「索引.欄位」,例如 { '2.title': 'required' }
export function createTasks(inputs: CreateTaskInput[]): Task[] {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new ValidationError({ tasks: 'required' })
  }
  if (inputs.length > BATCH_MAX) {
    throw new ValidationError({ tasks: 'too_many' })
  }

  const fields: Record<string, string> = {}
  inputs.forEach((input, index) => {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      fields[`${index}`] = 'invalid_value'
      return
    }
    for (const [field, code] of Object.entries(collectErrors(input, true))) {
      fields[`${index}.${field}`] = code
    }
  })
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }

  // 同一批用同一個建立時間;順序靠 id 的遞增保住(排序的決勝鍵是 createdAt 再 id)
  const createdAt = Math.floor(Date.now() / 1000)
  return db.transaction((tx) => {
    const placementFields: Record<string, string> = {}
    const placements = inputs.map((input, index) => {
      try {
        return resolvePlacement(tx, input)
      } catch (error) {
        if (!(error instanceof ValidationError)) {
          throw error
        }
        for (const [field, code] of Object.entries(error.fields)) {
          placementFields[`${index}.${field}`] = code
        }
        return { parentTaskId: null, listId: null }
      }
    })
    if (Object.keys(placementFields).length > 0) {
      throw new ValidationError(placementFields)
    }

    return inputs.map((input, index) => {
      const { parentTaskId, listId } = placements[index]
      reopenAncestors(tx, parentTaskId)
      const [created] = tx
        .insert(task)
        .values({
          title: input.title.trim(),
          notes: input.notes ?? null,
          dueDate: input.dueDate ?? null,
          dueTime: input.dueTime ?? null,
          scheduledAt: input.scheduledAt ?? null,
          durationMinutes: input.durationMinutes ?? null,
          priority: input.priority ?? 0,
          completedAt: null,
          createdAt,
          parentTaskId,
          pinned: input.pinned ?? false,
          excludeFromSummary: input.excludeFromSummary ?? false,
          listId,
        })
        .returning()
        .all()
      const tagIds = resolveTagNames(tx, input.tags ?? [])
      setTaskTags(tx, created.id, tagIds)
      return { ...created, tagIds }
    })
  })
}

export function updateTask(id: number, patch: UpdateTaskPatch): Task {
  const fields = collectErrors(patch, false)
  // 明確拒絕而不是忽略:呼叫端以為自己設了完成時間,其實沒有
  if ('completedAt' in patch) {
    fields.completedAt = 'invalid_value'
  }
  if (patch.done !== undefined && typeof patch.done !== 'boolean') {
    fields.done = 'invalid_value'
  }
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }

  // 只挑白名單裡實際出現的 key,外來欄位不會漏進 SQL
  const normalized: Record<string, unknown> = {}
  for (const key of UPDATABLE_KEYS) {
    if (key in patch && patch[key] !== undefined) {
      normalized[key] = patch[key]
    }
  }
  if (typeof normalized.title === 'string') {
    normalized.title = normalized.title.trim()
  }
  // 欄位是 NOT NULL DEFAULT 0,null 在這裡正規化成 0
  if (normalized.priority === null) {
    normalized.priority = 0
  }

  return db.transaction((tx) => {
    const [existing] = tx
      .select()
      .from(task)
      .where(and(eq(task.id, id), isNull(task.deletedAt)))
      .limit(1)
      .all()
    if (!existing) {
      throw new NotFoundError(id)
    }
    if (existing.recurrenceRuleId !== null && patch.listId !== undefined) {
      throw new ValidationError({ listId: 'not_allowed' })
    }
    // 進行中規則的實例跟著規則的標籤(同 listId);停止之後就是一般任務,可以自己改
    if (patch.tags !== undefined && existing.recurrenceRuleId !== null) {
      const [rule] = tx
        .select({ endedAt: taskRecurrenceRule.endedAt })
        .from(taskRecurrenceRule)
        .where(eq(taskRecurrenceRule.id, existing.recurrenceRuleId))
        .limit(1)
        .all()
      if (rule && rule.endedAt === null) {
        throw new ValidationError({ tags: 'not_allowed' })
      }
    }
    if (patch.listId !== undefined && patch.listId !== null) {
      assertActiveList(tx, patch.listId)
    }

    // 換母任務:清單改成跟著新的母任務;移出來的留在原本的清單
    const parentTaskId = patch.parentTaskId === undefined ? existing.parentTaskId : patch.parentTaskId
    const parentChanged = parentTaskId !== existing.parentTaskId
    if (parentChanged && parentTaskId !== null) {
      if (existing.recurrenceRuleId !== null) {
        throw new ValidationError({ parentTaskId: 'recurring' })
      }
      normalized.listId = assertParent(tx, parentTaskId, id).listId
    }
    if (parentTaskId !== null) {
      const parentListId = parentChanged ? normalized.listId : existing.listId
      if (patch.listId !== undefined && patch.listId !== parentListId) {
        throw new ValidationError({ listId: 'not_allowed' })
      }
    }

    // 只收集真的會改變的欄位:重複勾完成保留原本的完成時間,整個 patch 沒變就不寫入
    const updates: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(normalized)) {
      if (value !== existing[key as keyof TaskRow]) {
        updates[key] = value
      }
    }
    if (patch.done === true && existing.completedAt === null) {
      updates.completedAt = Math.floor(Date.now() / 1000)
    }
    if (patch.done === false && existing.completedAt !== null) {
      updates.completedAt = null
    }
    // 「被母任務帶著完成」只對原本的母任務、那一次完成有意義
    if (existing.completedByParent && (parentChanged || updates.completedAt === null)) {
      updates.completedByParent = false
    }

    const currentTagIds = taskTagIds(tx, id)
    const tagIds = patch.tags === undefined ? currentTagIds : resolveTagNames(tx, patch.tags)
    const tagsChanged = !sameIds(tagIds, currentTagIds)

    if (Object.keys(updates).length === 0 && !tagsChanged) {
      return { ...existing, tagIds }
    }
    if (tagsChanged) {
      setTaskTags(tx, id, tagIds)
    }

    updates.editedAt = Math.floor(Date.now() / 1000)
    if (parentChanged && parentTaskId !== null) {
      detachTrashedSubtasks(tx, id)
    }
    const [updated] = tx.update(task).set(updates).where(eq(task.id, id)).returning().all()

    if ('listId' in updates) {
      moveSubtasksToList(tx, id, updated.listId)
    }
    if (typeof updates.completedAt === 'number') {
      completeSubtasks(tx, id, updates.completedAt)
    } else if (updates.completedAt === null) {
      reopenSubtasks(tx, id)
    }
    if (updated.completedAt === null && (updates.completedAt === null || parentChanged)) {
      reopenAncestors(tx, parentTaskId)
    }
    return { ...updated, tagIds }
  })
}

// 軟刪除:移至垃圾桶,不動其他欄位(含 editedAt),checklist 與提醒保留(decisions §6h)。
// 子任務一起進垃圾桶,並記下是跟著母任務來的;先前自己被丟進去的不動(decisions §6g)
export function deleteTask(id: number): void {
  db.transaction((tx) => {
    const deletedAt = Math.floor(Date.now() / 1000)
    const [deleted] = tx
      .update(task)
      .set({ deletedAt })
      .where(and(eq(task.id, id), isNull(task.deletedAt)))
      .returning({ id: task.id })
      .all()
    if (!deleted) {
      throw new NotFoundError(id)
    }
    const liveIds = descendantsOf(tx, id)
      .filter((row) => row.deletedAt === null)
      .map((row) => row.id)
    tx.update(task).set({ deletedAt, deletedByParent: true }).where(inArray(task.id, liveIds)).run()
  })
}
