import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { weekdayHeaders } from '@/modules/tasks/lib/date'
import { generalMessage, habitMessage, NETWORK_ERROR, readApiError, type ApiError } from '@/modules/tasks/lib/errors'
import { backfillBlock, dayText, displayDays, editText, GRID_WEEKS, gridRange, gridWeeks, monthEdges, rateLabel } from '@/modules/tasks/lib/habitGrid'
import type { HabitHistory as History, HistoryDay } from '@/modules/tasks/lib/habitHistory'
import { streakLabel, type HabitItem } from '@/modules/tasks/lib/habitView'
import styles from './HabitHistory.module.css'

// 右欄的格子圖(docs/tasks/ui/habits.md「格子圖」)。一格一天、一列一週,由左到右、由上到下;點一格可以補登那天
type Props = {
  habit: HabitItem
  // 換了參照就重抓
  revision: unknown
  today: string
  onStepDay: (habit: HabitItem, delta: 1 | -1, date: string) => void
  onSetPastCount: (id: number, date: string, count: number) => Promise<ApiError | null>
}

const VERDICT_MARK = { achieved: '✓', missed: '×', open: '…', skipped: '–', record: '' }

function errorText(failure: ApiError): string {
  return failure.kind === 'general' ? habitMessage(failure.code) : generalMessage('VALIDATION_FAILED')
}

function cellClass(day: HistoryDay, today: string, selected: boolean, firstRow: boolean): string {
  const classes = [styles.cell]
  if (selected) {
    classes.push(styles.selected)
  }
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
  const { above, before } = monthEdges(day.date)
  if (above && !firstRow) {
    classes.push(styles.monthAbove)
  }
  if (before) {
    classes.push(styles.monthBefore)
  }
  if (day.date === today) {
    classes.push(styles.today)
  }
  return classes.join(' ')
}

export default function HabitHistory({ habit, revision, today, onStepDay, onSetPastCount }: Props) {
  const [page, setPage] = useState(0)
  // 重抓與翻頁期間留著舊的畫面,不閃
  const [history, setHistory] = useState<History | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 鍵盤停在哪一格(整張圖一個 tab stop);null = 今天,不在範圍內時是最後一格
  const [cursor, setCursor] = useState<string | null>(null)
  // 滑鼠或鍵盤正在看的說明
  const [detail, setDetail] = useState<string | null>(null)
  // 正在補登哪一天
  const [selected, setSelected] = useState<string | null>(null)
  // 本週期以前的補登:連按時以上一次按完的值為準,不用伺服器還沒回來的舊值。
  // 全部存完、歷史也重抓回來之後才清掉
  const editsRef = useRef<ReadonlyMap<string, number>>(new Map())
  const [edits, setEdits] = useState<ReadonlyMap<string, number>>(() => new Map())
  const pendingEditsRef = useRef(0)
  const [settled, setSettled] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)

  const habitId = habit.id
  const { from, to } = gridRange(today, page)

  useEffect(() => {
    let ignore = false
    const idle = pendingEditsRef.current === 0
    async function load() {
      try {
        const response = await fetch(`/api/tasks/habits/${habitId}/history?from=${from}&to=${to}`)
        const failure = response.ok ? null : await readApiError(response)
        const loaded = failure === null ? ((await response.json()) as History) : null
        if (ignore) return
        if (loaded !== null) {
          setHistory(loaded)
          // 開始抓的時候沒有寫入在路上,現在也沒有:伺服器的值已經包含所有補登
          if (idle && pendingEditsRef.current === 0) {
            editsRef.current = new Map()
            setEdits(editsRef.current)
          }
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
  }, [habitId, from, to, revision, settled])

  if (history === null) {
    return error === null ? null : (
      <p className={styles.error} role="alert">
        {error}
      </p>
    )
  }

  const days = displayDays(history.days, edits, habit, today)
  const weeks = gridWeeks({ ...history, days }, habit.unit)
  const selectedDay = days.find((day) => day.date === selected)
  const block = selectedDay === undefined ? null : backfillBlock(selectedDay, habit.paused)
  const dates = days.map((day) => day.date)
  const current =
    cursor !== null && dates.includes(cursor) ? cursor : dates.includes(today) ? today : dates[dates.length - 1]
  const hasEarlier = from > history.startedOn
  const dailyTarget = habit.target !== null && (habit.periodType === 'daily' || habit.periodType === 'weekdays')

  function turnPage(delta: 1 | -1) {
    setPage(page + delta)
    setCursor(null)
    setDetail(null)
    setSelected(null)
  }

  function step(day: HistoryDay, delta: 1 | -1) {
    if (day.date >= habit.periodStart) {
      onStepDay(habit, delta, day.date)
      return
    }
    const current = editsRef.current.get(day.date) ?? day.count
    const count = Math.max(0, current + delta * habit.step)
    if (count === current) {
      return
    }
    editsRef.current = new Map(editsRef.current).set(day.date, count)
    setEdits(editsRef.current)
    pendingEditsRef.current += 1
    void onSetPastCount(habitId, day.date, count).then((failure) => {
      pendingEditsRef.current -= 1
      if (failure !== null) {
        const next = new Map(editsRef.current)
        next.delete(day.date)
        editsRef.current = next
        setEdits(next)
      }
      if (pendingEditsRef.current === 0) {
        setSettled((value) => value + 1)
      }
    })
  }

  function toggle(date: string) {
    setSelected(selected === date ? null : date)
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggle(current)
      return
    }
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (offset === undefined) {
      return
    }
    event.preventDefault()
    const next = dates[dates.indexOf(current) + offset]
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

      <div className={styles.body}>
        <div
          ref={gridRef}
          className={styles.grid}
          role="grid"
          aria-label={`${habit.name} 的每日紀錄`}
          onKeyDown={handleKeyDown}
          onMouseLeave={() => setDetail(null)}
          onBlur={() => setDetail(null)}
        >
          <div role="row" className={styles.row}>
            <span role="presentation" />
            {weekdayHeaders().map((label) => (
              <span key={label} role="columnheader" className={styles.weekday} aria-label={`週${label}`}>
                {label}
              </span>
            ))}
          </div>
          {weeks.map(({ days: week, month, verdict, verdictText }, rowIndex) => (
            <div key={week[0].date} role="row" className={styles.row}>
              <span className={styles.month} aria-hidden="true">
                {month === null ? '' : `${month}月`}
              </span>
              {week.map((day) => {
                const text = dayText(day, habit.unit)
                return (
                  <span
                    key={day.date}
                    role="gridcell"
                    tabIndex={day.date === current ? 0 : -1}
                    data-date={day.date}
                    className={cellClass(day, today, day.date === selected, rowIndex === 0)}
                    aria-label={text}
                    aria-selected={day.date === selected}
                    onClick={() => toggle(day.date)}
                    onFocus={() => {
                      setCursor(day.date)
                      setDetail(text)
                    }}
                    onMouseEnter={() => setDetail(text)}
                  />
                )
              })}
              {verdict !== null && verdictText !== null && (
                <span
                  role="gridcell"
                  className={styles.verdict}
                  aria-label={verdictText}
                  onMouseEnter={() => setDetail(verdictText)}
                >
                  {VERDICT_MARK[verdict]}
                </span>
              )}
            </div>
          ))}
        </div>

        <div className={styles.side}>
          {/* 選了日子才有內容,沒選時是提示 */}
          <div className={styles.editor}>
            {selectedDay === undefined ? (
              <span>點一天可以補登</span>
            ) : (
              <>
                <span role="status">{block === null ? editText(selectedDay, habit.unit) : block}</span>
                {block === null && (
                  <span className={styles.steps}>
                    <button
                      type="button"
                      className={styles.page}
                      aria-label="這天減一次"
                      aria-disabled={selectedDay.count === 0 || undefined}
                      onClick={() => step(selectedDay, -1)}
                    >
                      −
                    </button>
                    <button type="button" className={styles.page} aria-label="這天加一次" onClick={() => step(selectedDay, 1)}>
                      +
                    </button>
                  </span>
                )}
              </>
            )}
          </div>

          {history.longestStreak !== null && (
            <p className={styles.stats}>
              <span>
                {page === 0 ? `最近 ${GRID_WEEKS} 週` : '這段期間'}
                {rateLabel(history.achieved, history.counted)}
              </span>
              <span>最長{streakLabel(habit.periodType, history.longestStreak)}</span>
            </p>
          )}

          {/* 說明一定放最後:滑過時行數會變,放在 −/+ 上面的話按鈕會跳開,第一下按不到。每一格已有 aria-label,這裡不重複報讀 */}
          <p className={styles.detail} aria-hidden="true">
            {detail ?? (dailyTarget ? '顏色越深做得越多,最深是達標' : '顏色越深做得越多')}
          </p>
        </div>
      </div>

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
