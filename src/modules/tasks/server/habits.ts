import { and, asc, desc, eq, inArray, isNull, max } from 'drizzle-orm'
import { db } from '../db'
import { habit, habitLog, habitPause, habitSettingsHistory } from '../db/schema'
import {
  isScheduled,
  PERIOD_TYPES,
  periodStart,
  progressOf,
  settingsAt,
  streakOf,
  type HabitProgress,
  type PeriodType,
} from '../lib/habit'
import { addDays, diffDays } from '../lib/date'
import { historyOf, type HabitHistory, type HistoryDay } from '../lib/habitHistory'
import { NotFoundError, ValidationError } from './errors'
import { isCalendarDate } from './validation'

export type Habit = typeof habit.$inferSelect
export type HabitLog = typeof habitLog.$inferSelect
export type HabitPause = typeof habitPause.$inferSelect

// 所有用到「今天」的函式都由參數接收 today(YYYY-MM-DD),不在這裡讀時鐘;
// 絕對時刻(createdAt)照其他模組的慣例用 now()

export type CreateHabitInput = {
  name: string
  periodType: PeriodType
  // 不給或 null = 紀錄型
  target?: number | null
  // 單位(顯示用,最多 10 字);不給或空字串 = null(次數型)
  unit?: string | null
  // 每次 + / - 增減的量(整數 >= 1,預設 1)
  step?: number
  // bitmask,bit 0 = 星期一 … bit 6 = 星期日;只有 weekdays 週期使用
  weekdays?: number | null
  excludeFromSummary?: boolean
}

// key 不存在 = 不改。periodType、target、weekdays 有實際變動時追加一筆設定歷史;name、unit、step、excludeFromSummary 不進歷史
export type UpdateHabitPatch = {
  name?: string
  periodType?: PeriodType
  target?: number | null
  unit?: string | null
  step?: number
  weekdays?: number | null
  excludeFromSummary?: boolean
}

export type HabitSummary = Habit & {
  paused: boolean
  // 今天是否為排定日(非 weekdays 一律 true)
  scheduledToday: boolean
  // 當前週期的起始日
  periodStart: string
  progress: HabitProgress
  // 紀錄型為 null
  streak: number | null
  // 本週期(periodStart 到 today)內有紀錄的日期與量加總,日期新的在前。
  // 前端的「退回一次」作用在第一筆:本週期最近有紀錄的那天
  periodCounts: { date: string; count: number }[]
  // 全期的量加總
  totalLogs: number
  // 本週(週一到週日)每天的狀態,同格子圖的 days
  week: HistoryDay[]
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function now(): number {
  return Math.floor(Date.now() / 1000)
}

function normalizeUnit(unit: string | null | undefined): string | null | undefined {
  if (unit === undefined) {
    return undefined
  }
  if (unit === null) {
    return null
  }
  const trimmed = unit.trim()
  return trimmed === '' ? null : trimmed
}

function isValidWeekdaysMask(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 127
}

function collectErrors(input: CreateHabitInput | UpdateHabitPatch, isCreate: boolean): Record<string, string> {
  const fields: Record<string, string> = {}
  if (isCreate || input.name !== undefined) {
    if (typeof input.name !== 'string' || input.name.trim() === '') {
      fields.name = 'required'
    }
  }
  if (isCreate || input.periodType !== undefined) {
    if (!PERIOD_TYPES.includes(input.periodType as PeriodType)) {
      fields.periodType = 'invalid_value'
    }
  }
  // 在這裡擋掉,不讓資料庫的 CHECK 失敗變成 500
  if (input.target != null && (!Number.isInteger(input.target) || input.target < 1)) {
    fields.target = 'invalid_value'
  }
  if (input.unit !== undefined && input.unit !== null) {
    if (typeof input.unit !== 'string' || input.unit.trim().length > 10) {
      fields.unit = 'invalid_value'
    }
  }
  if (input.step !== undefined && (!Number.isInteger(input.step) || input.step < 1)) {
    fields.step = 'invalid_value'
  }
  if (input.weekdays !== undefined && input.weekdays !== null && !isValidWeekdaysMask(input.weekdays)) {
    fields.weekdays = 'invalid_value'
  }
  if (isCreate && fields.periodType === undefined && fields.weekdays === undefined) {
    if (input.periodType === 'weekdays') {
      if (input.weekdays == null) {
        fields.weekdays = 'required'
      }
    } else if (input.weekdays != null) {
      fields.weekdays = 'invalid_value'
    }
  }
  if (input.excludeFromSummary !== undefined && typeof input.excludeFromSummary !== 'boolean') {
    fields.excludeFromSummary = 'invalid_value'
  }
  return fields
}

function assertValid(input: CreateHabitInput | UpdateHabitPatch, isCreate: boolean): void {
  const fields = collectErrors(input, isCreate)
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }
}

function selectHabit(executor: typeof db | Tx, id: number): Habit {
  const [found] = executor.select().from(habit).where(eq(habit.id, id)).limit(1).all()
  if (!found) {
    throw new NotFoundError(id)
  }
  return found
}

function selectOpenPause(executor: typeof db | Tx, habitId: number): HabitPause | undefined {
  const [found] = executor
    .select()
    .from(habitPause)
    .where(and(eq(habitPause.habitId, habitId), isNull(habitPause.endDate)))
    .limit(1)
    .all()
  return found
}

export function createHabit(input: CreateHabitInput, today: string): Habit {
  assertValid(input, true)

  return db.transaction((tx) => {
    // 放在最後;不保證連號
    const [{ last }] = tx.select({ last: max(habit.sortOrder) }).from(habit).all()
    const [created] = tx
      .insert(habit)
      .values({
        name: input.name.trim(),
        periodType: input.periodType,
        target: input.target ?? null,
        unit: normalizeUnit(input.unit) ?? null,
        step: input.step ?? 1,
        weekdays: input.periodType === 'weekdays' ? (input.weekdays ?? null) : null,
        sortOrder: (last ?? -1) + 1,
        excludeFromSummary: input.excludeFromSummary ?? false,
        createdAt: now(),
      })
      .returning()
      .all()
    // 設定歷史的第一筆:建立日也是 streak 的下限
    tx.insert(habitSettingsHistory)
      .values({
        habitId: created.id,
        periodType: created.periodType,
        target: created.target,
        weekdays: created.weekdays,
        effectiveFrom: today,
      })
      .run()
    return created
  })
}

export function updateHabit(id: number, patch: UpdateHabitPatch, today: string): Habit {
  assertValid(patch, false)

  return db.transaction((tx) => {
    const existing = selectHabit(tx, id)

    const nextPeriodType = patch.periodType ?? existing.periodType
    let nextWeekdays: number | null
    if (nextPeriodType === 'weekdays') {
      nextWeekdays = patch.weekdays !== undefined ? patch.weekdays : existing.weekdays
      if (nextWeekdays === null) {
        throw new ValidationError({ weekdays: 'required' })
      }
    } else {
      if (patch.weekdays != null) {
        throw new ValidationError({ weekdays: 'invalid_value' })
      }
      // 從 weekdays 切換成其他週期時自動清除 bitmask
      nextWeekdays = null
    }

    // 只收白名單裡實際出現、且真的會改變的欄位;整個 patch 沒變就不寫入
    const updates: Partial<
      Pick<Habit, 'name' | 'periodType' | 'target' | 'unit' | 'step' | 'weekdays' | 'excludeFromSummary'>
    > = {}
    if (patch.name !== undefined && patch.name.trim() !== existing.name) {
      updates.name = patch.name.trim()
    }
    if (nextPeriodType !== existing.periodType) {
      updates.periodType = nextPeriodType
    }
    if (patch.target !== undefined && (patch.target ?? null) !== existing.target) {
      updates.target = patch.target ?? null
    }
    const normalizedUnit = normalizeUnit(patch.unit)
    if (normalizedUnit !== undefined && normalizedUnit !== existing.unit) {
      updates.unit = normalizedUnit
    }
    if (patch.step !== undefined && patch.step !== existing.step) {
      updates.step = patch.step
    }
    if (nextWeekdays !== existing.weekdays) {
      updates.weekdays = nextWeekdays
    }
    if (patch.excludeFromSummary !== undefined && patch.excludeFromSummary !== existing.excludeFromSummary) {
      updates.excludeFromSummary = patch.excludeFromSummary
    }
    if (Object.keys(updates).length === 0) {
      return existing
    }

    const [updated] = tx.update(habit).set(updates).where(eq(habit.id, id)).returning().all()
    // habit 上的是現在設定的快取;歷史追加完整的一筆,不只記變動的欄位(unit、step 不進歷史)
    if (updates.periodType !== undefined || updates.target !== undefined || updates.weekdays !== undefined) {
      tx.insert(habitSettingsHistory)
        .values({
          habitId: id,
          periodType: updated.periodType,
          target: updated.target,
          weekdays: updated.weekdays,
          effectiveFrom: today,
        })
        .run()
    }
    return updated
  })
}

// 硬刪除(同 task);log、設定歷史、停止區間由外鍵 cascade 一起刪。要保留紀錄請用停止
export function deleteHabit(id: number): void {
  const [deleted] = db.delete(habit).where(eq(habit.id, id)).returning({ id: habit.id }).all()
  if (!deleted) {
    throw new NotFoundError(id)
  }
}

// 日期早於建立日時 settingsAt 回 null,退回用 habit 目前的設定判斷是否為排定日
function assertScheduledOnDate(tx: Tx, existingHabit: Habit, date: string): void {
  const history = tx
    .select()
    .from(habitSettingsHistory)
    .where(eq(habitSettingsHistory.habitId, existingHabit.id))
    .all()
  const effective = settingsAt(history, date) ?? existingHabit
  if (effective.periodType === 'weekdays' && (!effective.weekdays || !isScheduled(date, effective.weekdays))) {
    throw new ValidationError({ date: 'not_scheduled' })
  }
}

export function addLog(habitId: number, date: string, today: string): HabitLog {
  if (!isCalendarDate(date)) {
    throw new ValidationError({ date: 'invalid_format' })
  }
  // 進度依日期分組計數,未來的 log 會算進當前週期。過去的日期允許(補登)
  if (date > today) {
    throw new ValidationError({ date: 'invalid_value' })
  }

  return db.transaction((tx) => {
    const existingHabit = selectHabit(tx, habitId)
    if (selectOpenPause(tx, habitId)) {
      throw new ValidationError({ state: 'paused' })
    }
    assertScheduledOnDate(tx, existingHabit, date)
    const [created] = tx.insert(habitLog).values({ habitId, date, amount: 1, createdAt: now() }).returning().all()
    return created
  })
}

// 刪除該日期最新的一列(撤銷最近一次)
export function removeLog(habitId: number, date: string): void {
  if (!isCalendarDate(date)) {
    throw new ValidationError({ date: 'invalid_format' })
  }

  db.transaction((tx) => {
    selectHabit(tx, habitId)
    const [latest] = tx
      .select({ id: habitLog.id })
      .from(habitLog)
      .where(and(eq(habitLog.habitId, habitId), eq(habitLog.date, date)))
      .orderBy(desc(habitLog.id))
      .limit(1)
      .all()
    if (!latest) {
      throw new ValidationError({ date: 'no_log' })
    }
    tx.delete(habitLog).where(eq(habitLog.id, latest.id)).run()
  })
}

// 把該日期的 log 總量設成 count(絕對值),回傳結果總量。UI 的計數一律走這裡:
// 新總量大於現有加總時,差額拆成每筆一個 step、最後一筆放餘數;小於時從最新的一筆開始刪,
// 刪到加總不超過新總量,不足的部分再照同樣方式補;count = 0 是清空,不是錯誤(decisions §6j)
export function setLogCount(
  habitId: number,
  date: string,
  count: number,
  today: string,
): { date: string; count: number } {
  const fields: Record<string, string> = {}
  if (!isCalendarDate(date)) {
    fields.date = 'invalid_format'
  } else if (date > today) {
    fields.date = 'invalid_value'
  }
  if (!Number.isInteger(count) || count < 0) {
    fields.count = 'invalid_value'
  }
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }

  return db.transaction((tx) => {
    const existingHabit = selectHabit(tx, habitId)
    if (selectOpenPause(tx, habitId)) {
      throw new ValidationError({ state: 'paused' })
    }
    assertScheduledOnDate(tx, existingHabit, date)
    const existing = tx
      .select({ id: habitLog.id, amount: habitLog.amount })
      .from(habitLog)
      .where(and(eq(habitLog.habitId, habitId), eq(habitLog.date, date)))
      .orderBy(desc(habitLog.id))
      .all()
    let total = existing.reduce((sum, row) => sum + row.amount, 0)
    if (total > count) {
      const removeIds: number[] = []
      for (const row of existing) {
        if (total <= count) {
          break
        }
        removeIds.push(row.id)
        total -= row.amount
      }
      if (removeIds.length > 0) {
        tx.delete(habitLog).where(inArray(habitLog.id, removeIds)).run()
      }
    }
    const diff = count - total
    if (diff > 0) {
      const createdAt = now()
      const fullRows = Math.floor(diff / existingHabit.step)
      const remainder = diff % existingHabit.step
      const rows = Array.from({ length: fullRows }, () => ({
        habitId,
        date,
        amount: existingHabit.step,
        createdAt,
      }))
      if (remainder > 0) {
        rows.push({ habitId, date, amount: remainder, createdAt })
      }
      tx.insert(habitLog).values(rows).run()
    }
    return { date, count }
  })
}

// 一次最多查這麼多天(53 週):畫面一次只顯示 18 週,上限只是擋掉不合理的範圍
const MAX_HISTORY_DAYS = 371

// 單一習慣在 from 到 to(兩端都含)的歷史(decisions §6m)。to 可以晚於今天:格子圖要畫完整的一週
export function getHabitHistory(id: number, from: string, to: string, today: string): HabitHistory {
  const fields: Record<string, string> = {}
  if (!isCalendarDate(from)) {
    fields.from = 'invalid_format'
  }
  if (!isCalendarDate(to)) {
    fields.to = 'invalid_format'
  }
  if (Object.keys(fields).length === 0 && (from > to || diffDays(from, to) >= MAX_HISTORY_DAYS)) {
    fields.to = 'invalid_value'
  }
  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }

  selectHabit(db, id)
  return historyOf({
    logs: db.select().from(habitLog).where(eq(habitLog.habitId, id)).all(),
    settingsHistory: db.select().from(habitSettingsHistory).where(eq(habitSettingsHistory.habitId, id)).all(),
    pauses: db.select().from(habitPause).where(eq(habitPause.habitId, id)).all(),
    from,
    to,
    today,
  })
}

// 停止不建新實體:寫一段 endDate 為 null 的區間。已停止時拒絕,不冪等:重複停止多半是畫面過期
export function pauseHabit(id: number, today: string): HabitPause {
  return db.transaction((tx) => {
    selectHabit(tx, id)
    if (selectOpenPause(tx, id)) {
      throw new ValidationError({ state: 'already_paused' })
    }
    const [created] = tx.insert(habitPause).values({ habitId: id, startDate: today, endDate: null }).returning().all()
    return created
  })
}

// endDate 含當天:恢復當天所屬的週期與停止區間有交集,照規則跳過
export function resumeHabit(id: number, today: string): HabitPause {
  return db.transaction((tx) => {
    selectHabit(tx, id)
    const open = selectOpenPause(tx, id)
    if (!open) {
      throw new ValidationError({ state: 'not_paused' })
    }
    const [updated] = tx
      .update(habitPause)
      .set({ endDate: today })
      .where(eq(habitPause.id, open.id))
      .returning()
      .all()
    return updated
  })
}

function groupByHabit<T extends { habitId: number }>(rows: T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>()
  for (const row of rows) {
    const group = groups.get(row.habitId)
    if (group) {
      group.push(row)
    } else {
      groups.set(row.habitId, [row])
    }
  }
  return groups
}

// 每次都從 log 與設定歷史重算;變慢時再物化週期結論(decisions §8)
export function listHabits(today: string): HabitSummary[] {
  const habits = db.select().from(habit).orderBy(asc(habit.sortOrder), asc(habit.id)).all()
  const logs = groupByHabit(db.select().from(habitLog).all())
  const history = groupByHabit(db.select().from(habitSettingsHistory).all())
  const pauses = groupByHabit(db.select().from(habitPause).all())

  const weekStart = periodStart(today, 'weekly')
  return habits.map((row) => {
    const habitLogs = logs.get(row.id) ?? []
    const habitPauses = pauses.get(row.id) ?? []
    const start = periodStart(today, row.periodType, row.weekdays)
    const scheduledToday = row.periodType !== 'weekdays' || (row.weekdays !== null && isScheduled(today, row.weekdays))
    const byDate = new Map<string, number>()
    let totalLogs = 0
    for (const log of habitLogs) {
      totalLogs += log.amount
      const inPeriod =
        row.periodType === 'weekdays'
          ? row.weekdays !== null && isScheduled(log.date, row.weekdays) && log.date === start
          : log.date >= start && log.date <= today
      if (inPeriod) {
        byDate.set(log.date, (byDate.get(log.date) ?? 0) + log.amount)
      }
    }
    // 字典序就是時間序;新的在前
    const periodCounts = [...byDate.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([date, count]) => ({ date, count }))
    return {
      ...row,
      paused: habitPauses.some((pause) => pause.endDate === null),
      scheduledToday,
      periodStart: start,
      progress: progressOf(habitLogs, row, start),
      streak: streakOf({
        logs: habitLogs,
        settingsHistory: history.get(row.id) ?? [],
        pauses: habitPauses,
        today,
        // 豁免(點數購買凍結)接積分系統時才有
        exempt: [],
      }),
      periodCounts,
      totalLogs,
      week: historyOf({
        logs: habitLogs,
        settingsHistory: history.get(row.id) ?? [],
        pauses: habitPauses,
        from: weekStart,
        to: addDays(weekStart, 6),
        today,
      }).days,
    }
  })
}
