import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { WEEKDAY_LABELS, weekday } from '@/modules/tasks/lib/date'
import { generalMessage, habitMessage, NETWORK_ERROR, readApiError, type ApiError } from '@/modules/tasks/lib/errors'
import { dayText, GRID_WEEKS, gridColumns, gridRange, rateLabel } from '@/modules/tasks/lib/habitGrid'
import type { HabitHistory as History, HistoryDay } from '@/modules/tasks/lib/habitHistory'
import { streakLabel, type HabitItem } from '@/modules/tasks/lib/habitView'
import styles from './HabitHistory.module.css'

// 右欄的格子圖(docs/tasks/ui/habits.md「格子圖」)。唯讀:一格一天、一欄一週
type Props = {
  habit: HabitItem
  // 換了參照就重抓
  revision: unknown
  today: string
}

function errorText(failure: ApiError): string {
  return failure.kind === 'general' ? habitMessage(failure.code) : generalMessage('VALIDATION_FAILED')
}

function cellClass(day: HistoryDay, today: string): string {
  const classes = [styles.cell]
  if (day.status === 'future' || day.status === 'before') {
    classes.push(styles.blank)
  } else if (day.status === 'paused') {
    classes.push(styles.paused)
  } else if (day.status === 'unscheduled') {
    classes.push(styles.unscheduled)
  }
  // 停止中的日子不計,有紀錄也維持斜線,數量看說明
  if (day.level > 0 && day.status !== 'paused') {
    classes.push(styles[`level${day.level}`])
  }
  if (day.date === today) {
    classes.push(styles.today)
  }
  return classes.join(' ')
}

export default function HabitHistory({ habit, revision, today }: Props) {
  const [page, setPage] = useState(0)
  // 重抓與翻頁期間留著舊的畫面,不閃
  const [history, setHistory] = useState<History | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 鍵盤停在哪一格(整張圖一個 tab stop);null = 今天,不在範圍內時是最後一格
  const [cursor, setCursor] = useState<string | null>(null)
  // 滑鼠或鍵盤正在看的說明
  const [detail, setDetail] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  const habitId = habit.id
  const { from, to } = gridRange(today, page)

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const response = await fetch(`/api/tasks/habits/${habitId}/history?from=${from}&to=${to}`)
        const failure = response.ok ? null : await readApiError(response)
        const loaded = failure === null ? ((await response.json()) as History) : null
        if (ignore) return
        if (loaded !== null) {
          setHistory(loaded)
        }
        setError(failure === null ? null : errorText(failure))
      } catch {
        if (!ignore) {
          setError(errorText(NETWORK_ERROR))
        }
      }
    }
    void load()
    return () => {
      ignore = true
    }
  }, [habitId, from, to, revision])

  if (history === null) {
    return error === null ? null : (
      <p className={styles.error} role="alert">
        {error}
      </p>
    )
  }

  const columns = gridColumns(history, habit.unit)
  const dates = history.days.map((day) => day.date)
  const current =
    cursor !== null && dates.includes(cursor) ? cursor : dates.includes(today) ? today : dates[dates.length - 1]
  const hasEarlier = from > history.startedOn
  const dailyTarget = habit.target !== null && (habit.periodType === 'daily' || habit.periodType === 'weekdays')
  const hasVerdicts = columns.some((column) => column.verdict !== null)

  function turnPage(delta: 1 | -1) {
    setPage(page + delta)
    setCursor(null)
    setDetail(null)
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (step === undefined) {
      return
    }
    event.preventDefault()
    const next = dates[dates.indexOf(current) + step]
    if (next === undefined) {
      return
    }
    setCursor(next)
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus()
  }

  return (
    <section className={styles.history} aria-labelledby="habit-history-heading">
      <header className={styles.header}>
        <h3 id="habit-history-heading" className={styles.heading}>
          紀錄
        </h3>
        <div className={styles.pager}>
          {/* 用 aria-disabled:翻到底時焦點不會掉到 body */}
          <button
            type="button"
            className={styles.page}
            aria-label={`往前 ${GRID_WEEKS} 週`}
            aria-disabled={!hasEarlier || undefined}
            onClick={() => hasEarlier && turnPage(1)}
          >
            ‹
          </button>
          <button
            type="button"
            className={styles.page}
            aria-label={`往後 ${GRID_WEEKS} 週`}
            aria-disabled={page === 0 || undefined}
            onClick={() => page > 0 && turnPage(-1)}
          >
            ›
          </button>
        </div>
      </header>

      <div className={styles.scroller} onMouseLeave={() => setDetail(null)}>
        <div className={styles.months} aria-hidden="true">
          <span />
          {columns.map(({ month, days }) => (
            <span key={days[0].date} className={styles.month}>
              {month === null ? '' : `${month}月`}
            </span>
          ))}
        </div>

        {hasVerdicts && (
          <ul className={styles.months} aria-label="每個週期的結果">
            <li role="presentation" />
            {columns.map(({ verdict, verdictText, days }) =>
              verdict === null || verdictText === null ? (
                <li key={days[0].date} role="presentation" />
              ) : (
                <li
                  key={days[0].date}
                  className={styles.verdict}
                  aria-label={verdictText}
                  onMouseEnter={() => setDetail(verdictText)}
                >
                  {{ achieved: '✓', missed: '×', open: '…', skipped: '–', record: '' }[verdict]}
                </li>
              ),
            )}
          </ul>
        )}

        <div
          ref={gridRef}
          className={styles.grid}
          role="grid"
          aria-label={`${habit.name} 的每日紀錄`}
          aria-readonly="true"
          onKeyDown={handleKeyDown}
          onBlur={() => setDetail(null)}
        >
          {columns[0].days.map((first, rowIndex) => (
            <div key={first.date} role="row" className={styles.row}>
              <span role="rowheader" className={styles.weekday} aria-label={`週${WEEKDAY_LABELS[weekday(first.date)]}`}>
                {/* 每一列都標太擠,標一、三、五 */}
                {rowIndex % 2 === 0 && rowIndex < 6 ? WEEKDAY_LABELS[weekday(first.date)] : ''}
              </span>
              {columns.map((column) => {
                const day = column.days[rowIndex]
                const text = dayText(day, habit.unit)
                return (
                  <span
                    key={day.date}
                    role="gridcell"
                    tabIndex={day.date === current ? 0 : -1}
                    data-date={day.date}
                    className={cellClass(day, today)}
                    aria-label={text}
                    onFocus={() => {
                      setCursor(day.date)
                      setDetail(text)
                    }}
                    onMouseEnter={() => setDetail(text)}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {/* 固定佔一行,滑過時下面的內容不跳動;每一格已有 aria-label,這裡不重複報讀 */}
      <p className={styles.detail} aria-hidden="true">
        {detail ?? (dailyTarget ? '顏色越深做得越多,最深是達標' : '顏色越深做得越多')}
      </p>

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {history.longestStreak !== null && (
        <p className={styles.stats}>
          <span>
            {page === 0 ? `最近 ${GRID_WEEKS} 週` : '這段期間'}
            {rateLabel(history.achieved, history.counted)}
          </span>
          <span>最長{streakLabel(habit.periodType, history.longestStreak)}</span>
        </p>
      )}
    </section>
  )
}
