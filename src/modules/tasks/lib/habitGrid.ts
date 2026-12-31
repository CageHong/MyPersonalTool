// 格子圖的畫面模型:月份範圍、每週一列、結論、每一格的說明文字。純函式,不碰 DOM 與網路
import { addMonths, monthDays, parseIso, WEEK_START, WEEKDAY_LABELS, weekday } from './date'
import { applyCounts, type HabitHistory, type HistoryDay, type HistoryPeriod, type PeriodStatus } from './habitHistory'
import type { PeriodCount } from './habitView'

// page 0 = 本月,往前翻一頁 +1。範圍剛好是一個月,不含前後月的日子
export function gridRange(today: string, page: number): { year: number; month: number; from: string; to: string } {
  const { year, month } = addMonths(parseIso(today), -page)
  const dates = monthDays(year, month).filter((date) => date !== null)
  return { year, month, from: dates[0], to: dates[dates.length - 1] }
}

export type Verdict = { status: PeriodStatus; text: string }

export type GridWeek = {
  // 固定七格,從週一到週日;不屬於這個月的是 null
  days: (HistoryDay | null)[]
  // 每週型:這一週的結論(跨月的週在兩個月都列,次數是整週的)
  verdict: Verdict | null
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

function verdictOf(period: HistoryPeriod | undefined, unit: string | null): Verdict | null {
  const text = period ? periodText(period, unit) : null
  return period && text !== null ? { status: period.status, text } : null
}

export function gridWeeks({ days, periods }: Pick<HabitHistory, 'days' | 'periods'>, unit: string | null): GridWeek[] {
  const lead = (weekday(days[0].date) - WEEK_START + 7) % 7
  const cells: (HistoryDay | null)[] = [...Array.from({ length: lead }, () => null), ...days]
  while (cells.length % 7 !== 0) {
    cells.push(null)
  }
  return Array.from({ length: cells.length / 7 }, (_, index) => {
    const week = cells.slice(index * 7, index * 7 + 7)
    const period = periods.find(
      (item) =>
        item.periodType === 'weekly' && week.some((day) => day !== null && day.date >= item.start && day.date <= item.end),
    )
    return { days: week, verdict: verdictOf(period, unit) }
  })
}

// 每月型:這個月的結論,寫在月曆上方
export function monthVerdict(periods: HistoryPeriod[], unit: string | null): Verdict | null {
  return verdictOf(
    periods.find((item) => item.periodType === 'monthly'),
    unit,
  )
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
