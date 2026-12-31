import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { db } from '../db'
import { task } from '../db/schema'
import { NotFoundError } from './errors'
import { descendantsOf, reopenAncestors, type Tx } from './subtasks'
import { withTags } from './tags'
import type { Task } from './tasks'

// 垃圾桶清單:只列已軟刪除的任務,最近刪除的在前,同秒以 id 降冪打破平手(decisions §6h)
export function listTrash(): Task[] {
  const rows = db
    .select()
    .from(task)
    .where(isNotNull(task.deletedAt))
    .orderBy(desc(task.deletedAt), desc(task.id))
    .all()
  return withTags(db, rows)
}

function selectTrashed(tx: Tx, id: number): typeof task.$inferSelect {
  const [found] = tx
    .select()
    .from(task)
    .where(and(eq(task.id, id), isNotNull(task.deletedAt)))
    .limit(1)
    .all()
  if (!found) {
    throw new NotFoundError(id)
  }
  return found
}

// 還原母任務時,跟著它進垃圾桶的子任務一起回來;先前自己被丟進去的留在垃圾桶。
// 單獨還原子任務、而母任務還在垃圾桶時,它變成獨立任務(decisions §6g)
export function restoreTask(id: number): Task {
  return db.transaction((tx) => {
    const trashed = selectTrashed(tx, id)

    let parentTaskId = trashed.parentTaskId
    if (parentTaskId !== null) {
      const [parent] = tx
        .select({ deletedAt: task.deletedAt })
        .from(task)
        .where(eq(task.id, parentTaskId))
        .limit(1)
        .all()
      if (!parent || parent.deletedAt !== null) {
        parentTaskId = null
      }
    }

    const [restored] = tx
      .update(task)
      .set({
        deletedAt: null,
        deletedByParent: false,
        parentTaskId,
        completedByParent: parentTaskId === null ? false : trashed.completedByParent,
      })
      .where(eq(task.id, id))
      .returning()
      .all()

    const carriedIds = descendantsOf(tx, id)
      .filter((row) => row.deletedByParent)
      .map((row) => row.id)
    tx.update(task)
      .set({ deletedAt: null, deletedByParent: false })
      .where(inArray(task.id, carriedIds))
      .run()

    if (restored.completedAt === null) {
      reopenAncestors(tx, restored.parentTaskId)
    }
    return withTags(tx, [restored])[0]
  })
}

// 永久刪除:只作用在垃圾桶內的任務;checklist 與提醒依外鍵 cascade 一起刪。
// 垃圾桶裡的子任務一起刪。放在同一個 DELETE:parentTaskId 的外鍵在整句結束時才檢查
export function purgeTask(id: number): void {
  db.transaction((tx) => {
    selectTrashed(tx, id)
    const ids = [id, ...descendantsOf(tx, id).map((row) => row.id)]
    tx.delete(task).where(inArray(task.id, ids)).run()
  })
}

export function emptyTrash(): number {
  // 母任務在垃圾桶時子任務一定也在(deleteTask),整批一句刪完不會違反外鍵
  const purged = db
    .delete(task)
    .where(isNotNull(task.deletedAt))
    .returning({ id: task.id })
    .all()
  return purged.length
}
