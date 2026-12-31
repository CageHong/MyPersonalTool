import { asc, eq, sql } from 'drizzle-orm'
import { db } from '../db'
import { goal } from '../db/schema'
import { GOAL_STATUSES, GOAL_TYPES, type GoalStatus, type GoalType } from '../lib/goals'
import { NotFoundError, ValidationError } from './errors'
import { isCalendarDate } from './validation'

// 目標(docs/tasks/decisions.md §6e)。第一階段:新增、列出、編輯、改狀態、刪除

export type Goal = typeof goal.$inferSelect

// 不給類型 = project,不給狀態 = active
export type CreateGoalInput = {
  title: string
  description?: string | null
  goalType?: GoalType
  status?: GoalStatus
  targetDate?: string | null
}

// key 不存在 = 不改
export type UpdateGoalPatch = Partial<CreateGoalInput>

function assertValid(input: UpdateGoalPatch, isCreate: boolean): void {
  const fields: Record<string, string> = {}
  if (isCreate || input.title !== undefined) {
    if (typeof input.title !== 'string' || input.title.trim() === '') {
      fields.title = 'required'
    }
  }
  if (input.description != null && typeof input.description !== 'string') {
    fields.description = 'invalid_value'
  }
  if (input.goalType !== undefined && !GOAL_TYPES.includes(input.goalType)) {
    fields.goalType = 'invalid_value'
  }
  if (input.status !== undefined && !GOAL_STATUSES.includes(input.status)) {
    fields.status = 'invalid_value'
  }
  if (input.targetDate != null && !isCalendarDate(input.targetDate)) {
    fields.targetDate = 'invalid_format'
  }
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }
}

// 空白的描述存 null
function normalizeDescription(description: string | null): string | null {
  return description === null || description.trim() === '' ? null : description
}

// 有目標日的在前,近的先;其餘依建立先後
export function listGoals(): Goal[] {
  return db
    .select()
    .from(goal)
    .orderBy(sql`${goal.targetDate} IS NULL`, asc(goal.targetDate), asc(goal.id))
    .all()
}

export function createGoal(input: CreateGoalInput): Goal {
  assertValid(input, true)
  const [created] = db
    .insert(goal)
    .values({
      title: input.title.trim(),
      description: normalizeDescription(input.description ?? null),
      goalType: input.goalType ?? 'project',
      status: input.status ?? 'active',
      targetDate: input.targetDate ?? null,
      createdAt: Math.floor(Date.now() / 1000),
    })
    .returning()
    .all()
  return created
}

// 硬刪除,不進垃圾桶(同習慣)
export function deleteGoal(id: number): void {
  const { changes } = db.delete(goal).where(eq(goal.id, id)).run()
  if (changes === 0) {
    throw new NotFoundError(id)
  }
}

export function updateGoal(id: number, patch: UpdateGoalPatch): Goal {
  assertValid(patch, false)
  return db.transaction((tx) => {
    const [existing] = tx.select().from(goal).where(eq(goal.id, id)).limit(1).all()
    if (!existing) {
      throw new NotFoundError(id)
    }
    // 只收集認得的欄位,其他 key 不寫入
    const updates: Partial<Goal> = {}
    if (patch.title !== undefined) updates.title = patch.title.trim()
    if (patch.description !== undefined) updates.description = normalizeDescription(patch.description)
    if (patch.goalType !== undefined) updates.goalType = patch.goalType
    if (patch.status !== undefined) updates.status = patch.status
    if (patch.targetDate !== undefined) updates.targetDate = patch.targetDate
    if (Object.keys(updates).length === 0) {
      return existing
    }
    const [updated] = tx.update(goal).set(updates).where(eq(goal.id, id)).returning().all()
    return updated
  })
}
