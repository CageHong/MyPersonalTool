import { addDays, diffDays, WEEK_START, weekday } from './date'
import type { ApiError } from './errors'

// 排程(docs/tasks/decisions.md §6c)。前後端共用的型別與純函式

export type Schedule = {
  id: number
  taskId: number
  // 本地的日期與時刻:YYYY-MM-DD、HH:MM
  date: string
  startTime: string
  durationMinutes: number
  note: string | null
}

export type SchedulePatch = Partial<Omit<Schedule, 'id' | 'taskId'>>
export type NewSchedule = Pick<Schedule, 'taskId' | 'date' | 'startTime' | 'durationMinutes'>

export type ScheduleHandlers = {
  onCreate: (input: NewSchedule) => Promise<ApiError | null>
  onUpdate: (id: number, patch: SchedulePatch) => Promise<ApiError | null>
  onDelete: (id: number) => Promise<ApiError | null>
}

export const DAY_MINUTES = 1440
// 一段最長一天
export const MAX_DURATION = DAY_MINUTES
// 拖曳時對齊的格子,也是拖曳能拉到的最短長度
export const SNAP_MINUTES = 15
export const DEFAULT_DURATION = 60

export function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function timeOf(minutes: number): string {
  const inDay = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
  return `${String(Math.floor(inDay / 60)).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`
}

export function timeRangeLabel(schedule: Pick<Schedule, 'startTime' | 'durationMinutes'>): string {
  return `${schedule.startTime}–${timeOf(minutesOf(schedule.startTime) + schedule.durationMinutes)}`
}

export function weekStartOf(iso: string): string {
  return addDays(iso, -((weekday(iso) - WEEK_START + 7) % 7))
}

// 網址上的 week 是使用者可以亂打的字串:認得就回那一週的第一天,認不得回這一週
export function parseWeek(raw: string | null, today: string): string {
  const valid = raw !== null && /^\d{4}-\d{2}-\d{2}$/.test(raw) && addDays(raw, 0) === raw
  return weekStartOf(valid ? raw : today)
}

// 開始時刻離 weekStart 零點幾分鐘;跨週拖曳與跨午夜都在這條線上算
export function offsetOf(schedule: Pick<Schedule, 'date' | 'startTime'>, weekStart: string): number {
  return diffDays(weekStart, schedule.date) * DAY_MINUTES + minutesOf(schedule.startTime)
}

export function atOffset(offset: number, weekStart: string): { date: string; startTime: string } {
  return { date: addDays(weekStart, Math.floor(offset / DAY_MINUTES)), startTime: timeOf(offset) }
}

export function snap(minutes: number): number {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES
}

export type Segment = {
  schedule: Schedule
  // 這一天裡的分鐘數,已截在 0 到 1440
  start: number
  end: number
  // 是不是從前一天延續過來、會不會延續到後一天
  continued: boolean
  continues: boolean
  // 重疊的並排:第幾欄、共幾欄
  column: number
  columns: number
}

// 一天的方塊:跨午夜的切成兩段,重疊的並排。一串互相重疊的方塊共用同一個欄數
export function layoutDay(schedules: Schedule[], date: string): Segment[] {
  const segments: Segment[] = []
  for (const schedule of schedules) {
    const start = offsetOf(schedule, date)
    const end = start + schedule.durationMinutes
    if (end > 0 && start < DAY_MINUTES) {
      segments.push({
        schedule,
        start: Math.max(start, 0),
        end: Math.min(end, DAY_MINUTES),
        continued: start < 0,
        continues: end > DAY_MINUTES,
        column: 0,
        columns: 1,
      })
    }
  }
  segments.sort((a, b) => a.start - b.start || b.end - a.end || a.schedule.id - b.schedule.id)

  let cluster: Segment[] = []
  // 每一欄目前排到幾分
  let columnEnds: number[] = []
  const closeCluster = () => {
    for (const segment of cluster) {
      segment.columns = columnEnds.length
    }
    cluster = []
    columnEnds = []
  }
  for (const segment of segments) {
    if (columnEnds.length > 0 && columnEnds.every((end) => end <= segment.start)) {
      closeCluster()
    }
    const free = columnEnds.findIndex((end) => end <= segment.start)
    segment.column = free === -1 ? columnEnds.length : free
    columnEnds[segment.column] = segment.end
    cluster.push(segment)
  }
  closeCluster()
  return segments
}
