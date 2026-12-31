// 習慣的歷史:每天的狀態、每個週期的結論、達成率與最長連續。純函式,前後端共用,不碰資料庫。
// 判定規則與 streakOf 相同(decisions §6b、§6j、§6m);用到「今天」的函式都以參數接收 today
import { addDays, diffDays } from './date'
import {
  isScheduled,
  periodEnd,
  periodStart,
  settingsAt,
  type HabitLogEntry,
  type HabitPauseEntry,
  type HabitSettingsEntry,
  type PeriodType,
} from './habit'

// open = 還沒結束也還沒達成;skipped = 與停止區間有交集;record = 當時是紀錄型
export type PeriodStatus = 'achieved' | 'missed' | 'open' | 'skipped' | 'record'

export type HistoryPeriod = {
  periodType: PeriodType
  start: string
  end: string
  count: number
  target: number | null
  status: PeriodStatus
}

// logged / empty:那一天本身沒有達成可言(每週、每月、紀錄型),只有做了或沒做
export type DayStatus =
  | 'achieved'
  | 'missed'
  | 'open'
  | 'paused'
  | 'unscheduled'
  | 'before'
  | 'future'
  | 'logged'
  | 'empty'

export type HistoryDay = {
  date: string
  count: number
  // 只有每天型與指定星期幾有;其他是 null
  target: number | null
  status: DayStatus
  // 深淺 0–4;0 = 沒做
  level: number
}

export type HabitHistory = {
  // 第一筆設定的生效日(建立日);再往前沒有資料
  startedOn: string
  days: HistoryDay[]
  // 與範圍有交集的週期,舊的在前
  periods: HistoryPeriod[]
  // 範圍內的達成率:counted = 達成 + 沒達成,不含跳過、進行中與紀錄型
  achieved: number
  counted: number
  // 目前這段週期設定的最長連續;目前是紀錄型時為 null
  longestStreak: number | null
}

export type HistoryInput = {
  logs: HabitLogEntry[]
  settingsHistory: HabitSettingsEntry[]
  pauses: HabitPauseEntry[]
  from: string
  to: string
  today: string
}

// 週期類型與排定日都相同的一段;end 是下一段開始的前一天,最後一段是 null
type Segment = { periodType: PeriodType; weekdays: number | null; start: string; end: string | null }

function segmentsOf(history: HabitSettingsEntry[]): Segment[] {
  const sorted = [...history].sort((a, b) =>
    a.effectiveFrom === b.effectiveFrom ? a.id - b.id : a.effectiveFrom < b.effectiveFrom ? -1 : 1,
  )
  const segments: Segment[] = []
  for (const { periodType, weekdays, effectiveFrom } of sorted) {
    const last = segments.at(-1)
    if (last && last.periodType === periodType && last.weekdays === weekdays) {
      continue
    }
    // 變更日所屬的整個週期算新設定的(同 streakOf 的下限);weekdays 從變更日當天起
    const start = periodType === 'weekdays' ? effectiveFrom : periodStart(effectiveFrom, periodType)
    // 被新的一段完全蓋過的舊段(例如同一天改了兩次)不留
    while (segments.length > 0 && segments[segments.length - 1].start >= start) {
      segments.pop()
    }
    const previous = segments.at(-1)
    if (previous) {
      previous.end = addDays(start, -1)
    }
    segments.push({ periodType, weekdays, start, end: null })
  }
  return segments
}

function isPaused(pauses: HabitPauseEntry[], start: string, end: string): boolean {
  return pauses.some((pause) => pause.startDate <= end && (pause.endDate === null || pause.endDate >= start))
}

function periodsOf(
  segment: Segment,
  counts: Map<string, number>,
  { settingsHistory, pauses, today }: HistoryInput,
): HistoryPeriod[] {
  const { periodType, weekdays } = segment
  const periods: HistoryPeriod[] = []
  let start = segment.start
  while (start <= today) {
    const end = periodEnd(start, periodType)
    // 舊的一段最後不完整的週期沒有結論,不列
    if (segment.end !== null && end > segment.end) {
      break
    }
    if (periodType !== 'weekdays' || (weekdays !== null && isScheduled(start, weekdays))) {
      let count = 0
      for (let date = start; date <= end && date <= today; date = addDays(date, 1)) {
        count += counts.get(date) ?? 0
      }
      const target = settingsAt(settingsHistory, end < today ? end : today)?.target ?? null
      const status: PeriodStatus = isPaused(pauses, start, end)
        ? 'skipped'
        : target === null
          ? 'record'
          : count >= target
            ? 'achieved'
            : end < today
              ? 'missed'
              : 'open'
      periods.push({ periodType, start, end, count, target, status })
    }
    start = addDays(end, 1)
  }
  return periods
}

function longestRun(periods: HistoryPeriod[]): number {
  let longest = 0
  let run = 0
  for (const { status } of periods) {
    if (status === 'achieved') {
      run += 1
      longest = Math.max(longest, run)
    } else if (status === 'missed' || status === 'record') {
      run = 0
    }
  }
  return longest
}

// 沒到上限時 1–3 級,到了是第 4 級
function levelOf(count: number, full: number): number {
  if (count <= 0) {
    return 0
  }
  return count >= full ? 4 : 1 + Math.floor((count / full) * 3)
}

// 沒有當日目標的日子,深淺以範圍內的最大值為準
function withLevels(days: HistoryDay[]): HistoryDay[] {
  const max = Math.max(0, ...days.filter((day) => day.target === null).map((day) => day.count))
  return days.map((day) => ({ ...day, level: levelOf(day.count, day.target ?? max) }))
}

export function historyOf(input: HistoryInput): HabitHistory {
  const { logs, settingsHistory, pauses, from, to, today } = input
  const counts = new Map<string, number>()
  for (const log of logs) {
    counts.set(log.date, (counts.get(log.date) ?? 0) + log.amount)
  }

  const segments = segmentsOf(settingsHistory)
  const startedOn = settingsHistory.reduce(
    (first, entry) => (entry.effectiveFrom < first ? entry.effectiveFrom : first),
    settingsHistory[0].effectiveFrom,
  )
  const periodsBySegment = segments.map((segment) => periodsOf(segment, counts, input))
  const periods = periodsBySegment.flat().filter((period) => period.end >= from && period.start <= to)
  // 一天就是一個週期的(每天、指定星期幾),日期的狀態直接用週期的結論
  const byDay = new Map(periods.filter((p) => p.start === p.end).map((p) => [p.start, p]))

  const days: HistoryDay[] = Array.from({ length: diffDays(from, to) + 1 }, (_, index) => {
    const date = addDays(from, index)
    const count = counts.get(date) ?? 0
    const period = byDay.get(date)
    const segment = segments.findLast((item) => item.start <= date)
    let status: DayStatus
    if (date > today) {
      status = 'future'
    } else if (date < startedOn || segment === undefined) {
      status = 'before'
    } else if (isPaused(pauses, date, date)) {
      status = 'paused'
    } else if (segment.periodType === 'weekdays' && (segment.weekdays === null || !isScheduled(date, segment.weekdays))) {
      status = 'unscheduled'
    } else if (period && (period.status === 'achieved' || period.status === 'missed' || period.status === 'open')) {
      status = period.status
    } else {
      status = count > 0 ? 'logged' : 'empty'
    }
    return { date, count, target: period?.target ?? null, status, level: 0 }
  })

  const achieved = periods.filter((period) => period.status === 'achieved').length
  const missed = periods.filter((period) => period.status === 'missed').length
  const currentTarget = settingsAt(settingsHistory, today)?.target ?? null
  return {
    startedOn,
    days: withLevels(days),
    periods,
    achieved,
    counted: achieved + missed,
    longestStreak: currentTarget === null ? null : longestRun(periodsBySegment.at(-1) ?? []),
  }
}

// 把樂觀計數套到本週的圓點:counts 是本週期(periodStartDate 到 today)各日的量,不在裡面的日子是 0。
// 只重算那一天自己的狀態,規則同 historyOf;停止中與未排定的日子不能記錄,不會變
export function applyCounts(
  days: HistoryDay[],
  counts: { date: string; count: number }[],
  periodStartDate: string,
  today: string,
): HistoryDay[] {
  const byDate = new Map(counts.map(({ date, count }) => [date, count]))
  const next = days.map((day): HistoryDay => {
    const fixed = day.status === 'future' || day.status === 'before' || day.status === 'paused' || day.status === 'unscheduled'
    if (fixed || day.date < periodStartDate) {
      return day
    }
    const count = byDate.get(day.date) ?? 0
    if (day.target === null) {
      return { ...day, count, status: count > 0 ? 'logged' : 'empty' }
    }
    return { ...day, count, status: count >= day.target ? 'achieved' : day.date < today ? 'missed' : 'open' }
  })
  return withLevels(next)
}
