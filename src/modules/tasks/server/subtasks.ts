import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { db } from '../db'
import { task } from '../db/schema'
import { MAX_SUBTASK_DEPTH } from '../lib/subtasks'
import { ValidationError } from './errors'

// 母子任務的共用規則(docs/tasks/decisions.md §6g)。規則照任意層數寫,
// 層數只由 MAX_SUBTASK_DEPTH 限制。一律在呼叫端的 transaction 裡執行

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Task = typeof task.$inferSelect

function now(): number {
  return Math.floor(Date.now() / 1000)
}

// 全部後代(不含自己),由上層到下層。垃圾桶裡的也算,呼叫端自己篩
export function descendantsOf(tx: Tx, id: number): Task[] {
  const found: Task[] = []
  let parents = [id]
  while (parents.length > 0) {
    const children = tx.select().from(task).where(inArray(task.parentTaskId, parents)).all()
    found.push(...children)
    parents = children.map((child) => child.id)
  }
  return found
}

// 由近到遠的祖先
function ancestorsOf(tx: Tx, parentTaskId: number | null): Task[] {
  const found: Task[] = []
  let next = parentTaskId
  while (next !== null) {
    const [parent] = tx.select().from(task).where(eq(task.id, next)).limit(1).all()
    if (!parent) {
      break
    }
    found.push(parent)
    next = parent.parentTaskId
  }
  return found
}

// 以 id 為根的子樹有幾層(沒有子任務是 0);垃圾桶裡的不算
function heightOf(tx: Tx, id: number): number {
  let height = 0
  let parents = [id]
  for (;;) {
    parents = tx
      .select({ id: task.id })
      .from(task)
      .where(and(inArray(task.parentTaskId, parents), isNull(task.deletedAt)))
      .all()
      .map((row) => row.id)
    if (parents.length === 0) {
      return height
    }
    height += 1
  }
}

export function hasLiveSubtasks(tx: Tx, id: number): boolean {
  return heightOf(tx, id) > 0
}

// 驗證能不能放到這個母任務底下;childId 是既有任務(新建時不給)。回傳母任務
export function assertParent(tx: Tx, parentTaskId: unknown, childId?: number): Task {
  if (typeof parentTaskId !== 'number' || !Number.isInteger(parentTaskId)) {
    throw new ValidationError({ parentTaskId: 'invalid_value' })
  }
  const [parent] = tx
    .select()
    .from(task)
    .where(and(eq(task.id, parentTaskId), isNull(task.deletedAt)))
    .limit(1)
    .all()
  if (!parent) {
    throw new ValidationError({ parentTaskId: 'invalid_value' })
  }
  // 重複實例會被規則硬刪與重生,底下不能掛子任務
  if (parent.recurrenceRuleId !== null) {
    throw new ValidationError({ parentTaskId: 'recurring' })
  }
  const ancestors = ancestorsOf(tx, parent.parentTaskId)
  if (childId !== undefined && [parent, ...ancestors].some((row) => row.id === childId)) {
    throw new ValidationError({ parentTaskId: 'invalid_value' })
  }
  const height = childId === undefined ? 0 : heightOf(tx, childId)
  if (ancestors.length + 1 + height > MAX_SUBTASK_DEPTH) {
    throw new ValidationError({ parentTaskId: 'too_deep' })
  }
  return parent
}

// 完成母任務:底下未完成的一起完成,並記下是被帶著完成的
export function completeSubtasks(tx: Tx, id: number, completedAt: number): void {
  const ids = descendantsOf(tx, id)
    .filter((row) => row.deletedAt === null && row.completedAt === null)
    .map((row) => row.id)
  tx.update(task)
    .set({ completedAt, completedByParent: true, editedAt: completedAt })
    .where(inArray(task.id, ids))
    .run()
}

// 取消母任務的完成:只還原被帶著完成的。垃圾桶裡的唯讀,只清掉標記
export function reopenSubtasks(tx: Tx, id: number): void {
  const carried = descendantsOf(tx, id).filter((row) => row.completedByParent)
  tx.update(task)
    .set({ completedAt: null, editedAt: now() })
    .where(inArray(task.id, carried.filter((row) => row.deletedAt === null).map((row) => row.id)))
    .run()
  tx.update(task)
    .set({ completedByParent: false })
    .where(inArray(task.id, carried.map((row) => row.id)))
    .run()
}

// 已完成的母任務底下出現未完成的子任務時,母任務回到未完成;其他子任務維持已完成。
// 標記一起清掉:它們描述的是剛被取消的那次完成
export function reopenAncestors(tx: Tx, parentTaskId: number | null): void {
  for (const parent of ancestorsOf(tx, parentTaskId)) {
    if (parent.completedAt === null) {
      continue
    }
    tx.update(task)
      .set({ completedAt: null, completedByParent: false, editedAt: now() })
      .where(eq(task.id, parent.id))
      .run()
    tx.update(task)
      .set({ completedByParent: false })
      .where(inArray(task.id, descendantsOf(tx, parent.id).map((row) => row.id)))
      .run()
  }
}

// 子任務的清單永遠跟著母任務,垃圾桶裡的也跟
export function moveSubtasksToList(tx: Tx, id: number, listId: number | null): void {
  tx.update(task)
    .set({ listId })
    .where(inArray(task.id, descendantsOf(tx, id).map((row) => row.id)))
    .run()
}

// 垃圾桶裡的直屬子任務變成獨立任務。任務要變成重複實例或子任務之前呼叫:
// 之後它不能再有子任務,而實例被規則硬刪時,外鍵會擋住還指著它的列
export function detachTrashedSubtasks(tx: Tx, id: number): void {
  tx.update(task)
    .set({ parentTaskId: null, completedByParent: false, deletedByParent: false })
    .where(and(eq(task.parentTaskId, id), isNotNull(task.deletedAt)))
    .run()
}
