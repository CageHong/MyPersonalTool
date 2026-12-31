import { and, asc, eq, gte, isNull, lte, notExists, or } from 'drizzle-orm'
import { db } from '../db'
import { task, taskList, taskSchedule } from '../db/schema'
import { addDays } from '../lib/date'
import { DAY_MINUTES, MAX_DURATION, minutesOf } from '../lib/schedule'
import { NotFoundError, ValidationError } from './errors'
import { DUE_TIME_PATTERN, isCalendarDate } from './validation'

// 排程(docs/tasks/decisions.md §6c)

export type Schedule = typeof taskSchedule.$inferSelect

export type CreateScheduleInput = {
  taskId: number
  date: string
  startTime: string
  durationMinutes: number
  note?: string | null
}

// key 不存在 = 不改;不能換任務
export type UpdateSchedulePatch = Partial<Omit<CreateScheduleInput, 'taskId'>>

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function now(): number {
  return Math.floor(Date.now() / 1000)
}

function collectErrors(input: UpdateSchedulePatch, isCreate: boolean): Record<string, string> {
  const fields: Record<string, string> = {}
  if ((isCreate || input.date !== undefined) && !isCalendarDate(input.date)) {
    fields.date = 'invalid_format'
  }
  if (
    (isCreate || input.startTime !== undefined) &&
    (typeof input.startTime !== 'string' || !DUE_TIME_PATTERN.test(input.startTime))
  ) {
    fields.startTime = 'invalid_format'
  }
  if (isCreate || input.durationMinutes !== undefined) {
    const minutes = input.durationMinutes
    if (!Number.isInteger(minutes) || minutes! < 1 || minutes! > MAX_DURATION) {
      fields.durationMinutes = 'invalid_value'
    }
  }
  if (input.note != null && typeof input.note !== 'string') {
    fields.note = 'invalid_value'
  }
  return fields
}

function normalizeNote(note: string | null): string | null {
  return note === null || note.trim() === '' ? null : note.trim()
}

function assertNoErrors(fields: Record<string, string>): void {
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }
}

// 垃圾桶裡的任務,它的排程留著但當作不存在;還原後會回來
function selectSchedule(tx: Tx, id: number): Schedule {
  const [found] = tx
    .select({ schedule: taskSchedule })
    .from(taskSchedule)
    .innerJoin(task, eq(task.id, taskSchedule.taskId))
    .where(and(eq(taskSchedule.id, id), isNull(task.deletedAt)))
    .limit(1)
    .all()
  if (!found) {
    throw new NotFoundError(id)
  }
  return found.schedule
}

function selectLive(where: Parameters<typeof and>[0]): Schedule[] {
  return db
    .select({ schedule: taskSchedule })
    .from(taskSchedule)
    .innerJoin(task, eq(task.id, taskSchedule.taskId))
    .where(and(isNull(task.deletedAt), where))
    .orderBy(asc(taskSchedule.date), asc(taskSchedule.startTime), asc(taskSchedule.id))
    .all()
    .map((row) => row.schedule)
}

// 碰到 from 到 to(兩端都含)的排程,包含前一天跨午夜延續進來的
export function listSchedulesBetween(from: string, to: string): Schedule[] {
  const fields: Record<string, string> = {}
  if (!isCalendarDate(from)) {
    fields.from = 'invalid_format'
  }
  if (!isCalendarDate(to)) {
    fields.to = 'invalid_format'
  } else if (fields.from === undefined && to < from) {
    fields.to = 'before_from'
  }
  assertNoErrors(fields)
  // 一段最長一天,往前看一天就夠
  return selectLive(and(gte(taskSchedule.date, addDays(from, -1)), lte(taskSchedule.date, to))).filter(
    (row) => row.date >= from || minutesOf(row.startTime) + row.durationMinutes > DAY_MINUTES,
  )
}

export function listTaskSchedules(taskId: number): Schedule[] {
  return selectLive(eq(taskSchedule.taskId, taskId))
}

// 可以排但一段都還沒排的未完成任務。重複實例這一輪不能排,歸檔清單裡的不提
export function listUnscheduledTaskIds(): number[] {
  return db
    .select({ id: task.id })
    .from(task)
    .leftJoin(taskList, eq(taskList.id, task.listId))
    .where(
      and(
        isNull(task.deletedAt),
        isNull(task.completedAt),
        isNull(task.recurrenceRuleId),
        or(isNull(task.listId), isNull(taskList.archivedAt)),
        notExists(
          db.select({ id: taskSchedule.id }).from(taskSchedule).where(eq(taskSchedule.taskId, task.id)),
        ),
      ),
    )
    .orderBy(asc(task.id))
    .all()
    .map((row) => row.id)
}

export function createSchedule(input: CreateScheduleInput): Schedule {
  const fields = collectErrors(input, true)
  if (!Number.isInteger(input.taskId)) {
    fields.taskId = 'invalid_value'
  }
  assertNoErrors(fields)
  return db.transaction((tx) => {
    const [owner] = tx
      .select({ recurrenceRuleId: task.recurrenceRuleId })
      .from(task)
      .where(and(eq(task.id, input.taskId), isNull(task.deletedAt)))
      .limit(1)
      .all()
    if (!owner) {
      throw new ValidationError({ taskId: 'invalid_value' })
    }
    if (owner.recurrenceRuleId !== null) {
      throw new ValidationError({ taskId: 'recurring' })
    }
    const timestamp = now()
    const [created] = tx
      .insert(taskSchedule)
      .values({
        taskId: input.taskId,
        date: input.date,
        startTime: input.startTime,
        durationMinutes: input.durationMinutes,
        note: normalizeNote(input.note ?? null),
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .returning()
      .all()
    return created
  })
}

export function updateSchedule(id: number, patch: UpdateSchedulePatch): Schedule {
  const fields = collectErrors(patch, false)
  if (Object.hasOwn(patch, 'taskId')) {
    fields.taskId = 'not_allowed'
  }
  assertNoErrors(fields)
  return db.transaction((tx) => {
    const existing = selectSchedule(tx, id)
    const updates: Partial<Schedule> = {}
    if (patch.date !== undefined) updates.date = patch.date
    if (patch.startTime !== undefined) updates.startTime = patch.startTime
    if (patch.durationMinutes !== undefined) updates.durationMinutes = patch.durationMinutes
    if (patch.note !== undefined) updates.note = normalizeNote(patch.note)
    if (Object.keys(updates).length === 0) {
      return existing
    }
    const [updated] = tx
      .update(taskSchedule)
      .set({ ...updates, updatedAt: now() })
      .where(eq(taskSchedule.id, id))
      .returning()
      .all()
    return updated
  })
}

export function deleteSchedule(id: number): void {
  db.transaction((tx) => {
    selectSchedule(tx, id)
    tx.delete(taskSchedule).where(eq(taskSchedule.id, id)).run()
  })
}

export function hasSchedules(tx: Tx, taskId: number): boolean {
  return (
    tx
      .select({ id: taskSchedule.id })
      .from(taskSchedule)
      .where(eq(taskSchedule.taskId, taskId))
      .limit(1)
      .all().length > 0
  )
}
