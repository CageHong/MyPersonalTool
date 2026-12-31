import type { ApiError } from './errors'
import { formatListDay } from './date'

// 目標(docs/tasks/decisions.md §6e)。前後端共用的值域與純函式

// project 有終點、可拆成任務;milestone 有終點、不可拆;metric 進度是一個數字;pursuit 沒有終點
export const GOAL_TYPES = ['project', 'milestone', 'metric', 'pursuit'] as const
export type GoalType = (typeof GOAL_TYPES)[number]

export const GOAL_STATUSES = ['active', 'paused', 'achieved', 'dropped'] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

export type Goal = {
  id: number
  title: string
  description: string | null
  goalType: GoalType
  status: GoalStatus
  targetDate: string | null
  createdAt: number
}

export type GoalPatch = Partial<Omit<Goal, 'id' | 'createdAt'>>
export type SaveGoal = (id: number, patch: GoalPatch) => Promise<ApiError | null>

export const GOAL_TYPE_OPTIONS: { value: GoalType; label: string; hint: string }[] = [
  { value: 'project', label: '專案', hint: '有終點,可以拆成一件件任務' },
  { value: 'milestone', label: '里程碑', hint: '有終點,只有做到或還沒做到' },
  { value: 'metric', label: '數字', hint: '看一個數字,例如存款或體重' },
  { value: 'pursuit', label: '持續', hint: '沒有終點,在意的是最近有沒有在做' },
]

export const GOAL_STATUS_OPTIONS: { value: GoalStatus; label: string }[] = [
  { value: 'active', label: '進行中' },
  { value: 'paused', label: '暫停' },
  { value: 'achieved', label: '已達成' },
  { value: 'dropped', label: '已放棄' },
]

export function goalTypeLabel(type: GoalType): string {
  return GOAL_TYPE_OPTIONS.find((option) => option.value === type)!.label
}

// 目標日常常在好幾年後,年份的寫法同任務列:不是今年才補
export function targetDateLabel(targetDate: string, today: string): string {
  return `${formatListDay(targetDate, today)} 前`
}

// 依狀態分區,順序同 GOAL_STATUS_OPTIONS;空的區不回傳。區內維持 API 的順序
export function groupGoals(goals: Goal[]): { status: GoalStatus; label: string; goals: Goal[] }[] {
  return GOAL_STATUS_OPTIONS.map(({ value, label }) => ({
    status: value,
    label,
    goals: goals.filter((goal) => goal.status === value),
  })).filter((group) => group.goals.length > 0)
}
