import type { Task } from './tasks'

// 子任務的前後端共用規則與畫面計算(docs/tasks/decisions.md §6g)

// 只有「任務 → 子任務」一層。要開放更多層時改這裡與 UI 的縮排
export const MAX_SUBTASK_DEPTH = 1

// 右欄列出的順序:建立順序,完成與否不改變位置
export function subtasksOf(tasks: Task[], parentId: number): Task[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId)
    .sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)
}

export type SubtaskProgress = { done: number; total: number }

// 母任務 id → 子任務完成幾個、共幾個;沒有子任務的不放
export function subtaskProgress(tasks: Task[]): Map<number, SubtaskProgress> {
  const progress = new Map<number, SubtaskProgress>()
  for (const task of tasks) {
    if (task.parentTaskId === null) {
      continue
    }
    const current = progress.get(task.parentTaskId) ?? { done: 0, total: 0 }
    progress.set(task.parentTaskId, {
      done: current.done + (task.completedAt === null ? 0 : 1),
      total: current.total + 1,
    })
  }
  return progress
}

// 網址上的任務可以選取的範圍:目前檢視看得到的,加上它們的母任務與子任務。
// 今天只看得到子任務時,也要能從右欄點到母任務;反過來也一樣
export function findSelectable(
  tasks: Task[],
  visible: Task[],
  selectedId: number | null,
): Task | undefined {
  if (selectedId === null) {
    return undefined
  }
  const shown = visible.find((task) => task.id === selectedId)
  if (shown !== undefined) {
    return shown
  }
  const target = tasks.find((task) => task.id === selectedId)
  if (target === undefined) {
    return undefined
  }
  const related = visible.some(
    (task) => task.id === target.parentTaskId || task.parentTaskId === target.id,
  )
  return related ? target : undefined
}

// 垃圾桶:跟著母任務一起丟進來的不單獨成列,還原與刪除都跟著母任務
export function trashRows(trashed: Task[]): Task[] {
  return trashed.filter((task) => !task.deletedByParent)
}
