// 格子圖的畫面模型:範圍、週欄、月份標頭、每一格的說明文字。純函式,不碰 DOM 與網路
import { addDays, parseIso, WEEK_START, WEEKDAY_LABELS, weekday } from './date'
import { applyCounts, type HabitHistory, type HistoryDay, type HistoryPeriod, type PeriodStatus } from './habitHistory'
import type { PeriodCount } from './habitView'

export const GRID_WEEKS = 18

// page 0 = 最近 18 週(最後一欄是本週),往前翻一頁 +1
export function gridRange(today: string, page: number): { from: string; to: string } {
  const thisWeek = addDays(today, -((weekday(today) - WEEK_START + 7) % 7))
  const lastWeek = addDays(thisWeek, -page * GRID_WEEKS * 7)
  return { from: addDays(lastWeek, -(GRID_WEEKS - 1) * 7), to: addDays(lastWeek, 6) }
}

export type GridColumn = {
  days: HistoryDay[]
  // 這一週有某個月的 1 號時是那個月份
  month: number | null
  // 每週、每月型:結論標在該週、該月 1 號那一週的標頭
  verdict: PeriodStatus | null
  // 結論的文字說明
  verdictText: string | null
}

const VERDICT_TEXT: Partial<Record<PeriodStatus, string>> = {
  achieved: '達標',
  missed: '未達標',
  open: '進行中',
  skipped: '停止過,不計',
}

function amountText(count: number, target: number | null, unit: string | null): string {
  const amount = target === null ? String(count) : `${count}/${target}`
  return `${amount} ${unit ?? '次'}`
}

function periodText(period: HistoryPeriod, unit: string | null): string | null {
  const verdict = VERDICT_TEXT[period.status]
  if (verdict === undefined) {
    return null
  }
  const { month, day } = parseIso(period.start)
  const name = period.periodType === 'monthly' ? `${month} 月` : `${month}/${day} 這一週`
  return `${name}:${amountText(period.count, period.target, unit)},${verdict}`
}

export function gridColumns({ days, periods }: HabitHistory, unit: string | null): GridColumn[] {
  const columns: GridColumn[] = []
  for (let index = 0; index < days.length; index += 7) {
    const week = days.slice(index, index + 7)
    const first = week.find((day) => parseIso(day.date).day === 1)
    const period = periods.find(
      (item) =>
        (item.periodType === 'weekly' || item.periodType === 'monthly') &&
        item.start >= week[0].date &&
        item.start <= week[6].date,
    )
    const text = period ? periodText(period, unit) : null
    columns.push({
      days: week,
      month: first ? parseIso(first.date).month : null,
      verdict: period && text !== null ? period.status : null,
      verdictText: text,
    })
  }
  return columns
}

// 每一格的文字說明,滑鼠、鍵盤與螢幕報讀都用這一份
export function dayText(day: HistoryDay, unit: string | null): string {
  const { year, month, day: date } = parseIso(day.date)
  const prefix = `${year}/${month}/${date} 週${WEEKDAY_LABELS[weekday(day.date)]}`
  const amount = amountText(day.count, day.target, unit)
  switch (day.status) {
    case 'future':
      return `${prefix}:還沒到`
    case 'before':
      return day.count > 0 ? `${prefix}:${amount},建立之前` : `${prefix}:建立之前`
    case 'paused':
      return day.count > 0 ? `${prefix}:${amount},停止中` : `${prefix}:停止中`
    case 'unscheduled':
      return day.count > 0 ? `${prefix}:${amount},沒有排定` : `${prefix}:沒有排定`
    case 'achieved':
      return `${prefix}:${amount},達標`
    case 'missed':
      return `${prefix}:${amount},未達標`
    case 'open':
      return `${prefix}:${amount},進行中`
    case 'logged':
    case 'empty':
      return `${prefix}:${amount}`
  }
}

// 補登列的文字:旁邊有 −/+,要放得進一行,所以不寫年份與結論(格子的說明有)
export function editText(day: HistoryDay, unit: string | null): string {
  const { month, day: date } = parseIso(day.date)
  return `${month}/${date} 週${WEEKDAY_LABELS[weekday(day.date)]} ${amountText(day.count, day.target, unit)}`
}

// 畫面上的每一天:伺服器的歷史,加上還沒存完的補登(edits)與本週期的計數(可能是樂觀值)
export function displayDays(
  days: HistoryDay[],
  edits: ReadonlyMap<string, number>,
  current: { periodCounts: PeriodCount[]; periodStart: string },
  today: string,
): HistoryDay[] {
  const inPeriod = new Map(current.periodCounts.map(({ date, count }) => [date, count]))
  const counts = days.map(({ date, count }) => ({
    date,
    count: date >= current.periodStart && date <= today ? (inPeriod.get(date) ?? 0) : (edits.get(date) ?? count),
  }))
  return applyCounts(days, counts, days[0]?.date ?? today, today)
}

// 不能補登的原因;null = 可以。停止中的習慣伺服器一律不收紀錄
export function backfillBlock(day: HistoryDay, habitPaused: boolean): string | null {
  if (habitPaused) {
    return '習慣停止中,不能補登'
  }
  switch (day.status) {
    case 'future':
      return '還沒到,不能記錄'
    case 'before':
      return '建立之前,不能補登'
    case 'paused':
      return '那天停止中,不能補登'
    case 'unscheduled':
      return '那天沒有排定,不能補登'
    default:
      return null
  }
}

// 「達成率 72%(18/25)」;還沒有已結束的週期時講明,不寫 0%
export function rateLabel(achieved: number, counted: number): string {
  return counted === 0 ? '達成率:還沒有結果' : `達成率 ${Math.round((achieved / counted) * 100)}%(${achieved}/${counted})`
}
