// 前端不 import src/modules/tasks/server/,型別在這裡自行宣告;只列畫面用得到的欄位
export type Task = {
  id: number
  title: string
  notes: string | null
  dueDate: string | null
  priority: number
  completedAt: number | null
  // Unix 秒;排序的決勝鍵
  createdAt: number
  // 置頂:在任何清單都固定在最上方的獨立區塊
  pinned: boolean
  // 不進三則每日摘要
  excludeFromSummary?: boolean
  // 重複規則產生的實例才有;有值時右欄顯示規則摘要,不顯示「重複」按鈕
  recurrenceRuleId: number | null
  occurrenceDate: string | null
  // null = 收集箱;有值 = 所屬自訂清單的 id
  listId: number | null
  // Unix 秒;null 或未傳表示未在垃圾桶,有值表示在垃圾桶內
  deletedAt?: number | null
  // null = 不是子任務;有值 = 母任務的 id
  parentTaskId: number | null
  // 標籤的 id
  tagIds: number[]
  // 跟著母任務進垃圾桶的
  deletedByParent?: boolean
}

export type NewTask = {
  title: string
  dueDate: string | null
  priority: number
  listId?: number | null
  // 有值時清單由伺服器照母任務決定,不傳 listId
  parentTaskId?: number
  // 標籤的名稱
  tags?: string[]
}

export type PriorityLevel = { label: string; tone: 'low' | 'medium' | 'high' }

// priority 的整數值 → 標籤與樣式 token,同一張表;
// tone 對應 TaskItem.module.css(勾選框)與 FlagIcon.module.css 的 class 名,色碼在 globals.css 的 :root。
const PRIORITY_LEVELS: Record<number, PriorityLevel | undefined> = {
  1: { label: '低', tone: 'low' },
  3: { label: '中', tone: 'medium' },
  5: { label: '高', tone: 'high' },
}

// 0(與 null)查不到 = 無優先級,不標示
export function priorityLevel(priority: number | null): PriorityLevel | undefined {
  return priority === null ? undefined : PRIORITY_LEVELS[priority]
}

// 表單多一個「無」,其餘從同一張表長出來,標籤不重打第二次
export const PRIORITY_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: '無' },
  ...Object.entries(PRIORITY_LEVELS).flatMap(([value, level]) =>
    level === undefined ? [] : [{ value: Number(value), label: level.label }],
  ),
]

// 右欄每個欄位各自送一次 PATCH,body 只含那個欄位
export type TaskPatch = {
  title?: string
  notes?: string | null
  priority?: number
  dueDate?: string | null
  pinned?: boolean
  excludeFromSummary?: boolean
  listId?: number | null
  parentTaskId?: number | null
  tags?: string[]
}

// 截止日彈窗的草稿。之後要加 dueTime 與重複規則,所以是物件不是單一字串
export type DueDateDraft = {
  dueDate: string | null
}
