import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { addDays, formatListDay, parseIso, WEEKDAY_LABELS, weekday } from '@/modules/tasks/lib/date'
import {
  atOffset,
  DAY_MINUTES,
  DEFAULT_DURATION,
  layoutDay,
  MAX_DURATION,
  offsetOf,
  snap,
  SNAP_MINUTES,
  timeOf,
  timeRangeLabel,
  type Schedule,
  type ScheduleHandlers,
  type Segment,
} from '@/modules/tasks/lib/schedule'
import type { Task } from '@/modules/tasks/lib/tasks'
import styles from './WeekView.module.css'

// 排程視圖的中欄:一週的時間軸。資料與寫入都在 ThreeColumnLayout
type Props = {
  weekStart: string
  today: string
  tasks: Task[]
  // 這一週的排程(含前一天跨午夜延續進來的)
  schedules: Schedule[]
  unscheduledIds: number[]
  loading: boolean
  error: string | null
  selectedId: number | null
  onSelect: (taskId: number) => void
  // null = 回到這一週
  onWeek: (weekStart: string | null) => void
  handlers: ScheduleHandlers
  leftToggle?: ReactNode
  rightToggle?: ReactNode
}

// 拖曳中或寫入還沒回來的位置。scheduleId 是 NEW_ID 時是從未排程拖進來的
type Drag = {
  mode: 'move' | 'resize' | 'new'
  scheduleId: number
  taskId: number
  // 離 weekStart 的分鐘數
  offset: number
  duration: number
  // 放開會不會寫入:指標在時間軸外時不會
  inside: boolean
}

const NEW_ID = 0
const DAYS = 7
// 移動超過這麼多像素才算拖曳,之前都當成點選
const DRAG_THRESHOLD = 5
// 指標離時間軸上下邊緣這麼近時跟著捲
const EDGE_SIZE = 32
const EDGE_STEP = 16
// 打開時先看到幾點
const FIRST_VISIBLE_HOUR = 7

const percent = (value: number) => `${value * 100}%`

export default function WeekView({
  weekStart,
  today,
  tasks,
  schedules,
  unscheduledIds,
  loading,
  error,
  selectedId,
  onSelect,
  onWeek,
  handlers,
  leftToggle,
  rightToggle,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const daysRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [poolOpen, setPoolOpen] = useState(true)
  // 拖曳放開後瀏覽器還會送一次 click,不能當成點選
  const suppressClickRef = useRef(false)
  // 卸載或換週時中止進行中的拖曳
  const cancelRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (scroll !== null) {
      scroll.scrollTop = ((daysRef.current?.offsetHeight ?? 0) * FIRST_VISIBLE_HOUR) / 24
    }
  }, [])

  useEffect(() => () => cancelRef.current?.(), [weekStart])

  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const dates = Array.from({ length: DAYS }, (_, index) => addDays(weekStart, index))
  const thisWeek = dates.includes(today)

  // 拖曳中的那一段用暫時的位置畫;寫入與重抓都結束才放掉,成功時不會閃回舊位置
  const dragged: Schedule | null =
    drag === null || !drag.inside
      ? null
      : {
          id: drag.scheduleId,
          taskId: drag.taskId,
          ...atOffset(drag.offset, weekStart),
          durationMinutes: drag.duration,
          note: schedules.find((schedule) => schedule.id === drag.scheduleId)?.note ?? null,
        }
  const shown =
    dragged === null
      ? schedules
      : [...schedules.filter((schedule) => schedule.id !== dragged.id), dragged]

  const pool = unscheduledIds
    .flatMap((id) => taskById.get(id) ?? [])
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.id - b.id)

  // 指標在這一週的第幾分鐘
  function pointerOffset(event: PointerEvent | ReactPointerEvent): number {
    const rect = daysRef.current!.getBoundingClientRect()
    const day = Math.min(DAYS - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * DAYS)))
    const minute = ((event.clientY - rect.top) / rect.height) * DAY_MINUTES
    return day * DAY_MINUTES + Math.min(DAY_MINUTES, Math.max(0, minute))
  }

  function isInside(event: PointerEvent): boolean {
    const scroll = scrollRef.current!.getBoundingClientRect()
    const days = daysRef.current!.getBoundingClientRect()
    return (
      event.clientX >= days.left &&
      event.clientX <= days.right &&
      event.clientY >= scroll.top &&
      event.clientY <= scroll.bottom
    )
  }

  function startDrag(event: ReactPointerEvent, mode: Drag['mode'], taskId: number, schedule?: Schedule) {
    if (event.button !== 0 || !event.isPrimary) {
      return
    }
    event.stopPropagation()
    cancelRef.current?.()
    suppressClickRef.current = false

    const startX = event.clientX
    const startY = event.clientY
    const pointerId = event.pointerId
    const origin = schedule === undefined ? 0 : offsetOf(schedule, weekStart)
    // 抓在方塊的哪裡,移動時就維持在那裡
    const grab = mode === 'move' ? pointerOffset(event) - origin : 0
    let current: Drag | null = null

    function place(moved: PointerEvent): Drag {
      const pointer = pointerOffset(moved)
      const base = { mode, scheduleId: schedule?.id ?? NEW_ID, taskId }
      if (mode === 'resize') {
        const duration = Math.min(MAX_DURATION, Math.max(SNAP_MINUTES, snap(pointer - origin)))
        return { ...base, offset: origin, duration, inside: true }
      }
      const last = DAYS * DAY_MINUTES - SNAP_MINUTES
      return {
        ...base,
        offset: Math.min(last, Math.max(0, snap(pointer - grab))),
        duration: schedule?.durationMinutes ?? DEFAULT_DURATION,
        inside: isInside(moved),
      }
    }

    function handleMove(moved: PointerEvent) {
      if (moved.pointerId !== pointerId) {
        return
      }
      if (
        current === null &&
        Math.hypot(moved.clientX - startX, moved.clientY - startY) < DRAG_THRESHOLD
      ) {
        return
      }
      const scroll = scrollRef.current!
      const rect = scroll.getBoundingClientRect()
      if (isInside(moved)) {
        if (moved.clientY < rect.top + EDGE_SIZE) {
          scroll.scrollTop -= EDGE_STEP
        } else if (moved.clientY > rect.bottom - EDGE_SIZE) {
          scroll.scrollTop += EDGE_STEP
        }
      }
      current = place(moved)
      setDrag(current)
    }

    function stop() {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', handleKeyDown)
      cancelRef.current = null
    }

    function cancel() {
      stop()
      suppressClickRef.current = current !== null
      setDrag(null)
    }

    function handleKeyDown(pressed: KeyboardEvent) {
      if (pressed.key === 'Escape') {
        cancel()
      }
    }

    function handleUp(released: PointerEvent) {
      if (released.pointerId !== pointerId) {
        return
      }
      stop()
      const final = current
      if (final === null) {
        return
      }
      suppressClickRef.current = true
      const position = atOffset(final.offset, weekStart)
      const unchanged =
        schedule !== undefined &&
        final.offset === origin &&
        final.duration === schedule.durationMinutes
      if (!final.inside || unchanged) {
        setDrag(null)
        return
      }
      const write =
        schedule === undefined
          ? handlers.onCreate({ taskId, ...position, durationMinutes: final.duration })
          : handlers.onUpdate(
              schedule.id,
              mode === 'resize' ? { durationMinutes: final.duration } : position,
            )
      // 等待期間已經開始拖下一個的話,不要動到它
      void write.finally(() => setDrag((now) => (now === final ? null : now)))
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', handleKeyDown)
    cancelRef.current = cancel
  }

  function select(taskId: number) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    onSelect(taskId)
  }

  function block(segment: Segment) {
    const { schedule } = segment
    const task = taskById.get(schedule.taskId)
    if (task === undefined) {
      return null
    }
    const late = task.completedAt === null && task.dueDate !== null && schedule.date > task.dueDate
    const className = [
      styles.block,
      schedule.taskId === selectedId && styles.selected,
      task.completedAt !== null && styles.done,
      late && styles.late,
      drag?.scheduleId === schedule.id && styles.dragging,
    ]
      .filter(Boolean)
      .join(' ')
    const range = timeRangeLabel(schedule)
    const style: CSSProperties = {
      top: percent(segment.start / DAY_MINUTES),
      height: percent((segment.end - segment.start) / DAY_MINUTES),
      left: percent(segment.column / segment.columns),
      width: percent(1 / segment.columns),
    }
    return (
      <div key={schedule.id} className={className} style={style}>
        <button
          type="button"
          className={styles.blockButton}
          onPointerDown={(event) => startDrag(event, 'move', schedule.taskId, schedule)}
          onClick={() => select(schedule.taskId)}
          aria-label={`${task.title},${formatListDay(schedule.date, today)} ${range}${late ? ',排在截止日之後' : ''}`}
          title={`${range} ${task.title}`}
        >
          <span className={styles.blockTitle}>{task.title}</span>
          <span className={styles.blockTime}>{range}</span>
          {schedule.note !== null && <span className={styles.blockNote}>{schedule.note}</span>}
        </button>
        {/* 鍵盤改長度在右欄 */}
        {!segment.continues && (
          <span
            className={styles.resize}
            aria-hidden="true"
            onPointerDown={(event) => startDrag(event, 'resize', schedule.taskId, schedule)}
          />
        )}
      </div>
    )
  }

  const lastDate = dates[DAYS - 1]

  return (
    <div className={styles.container} data-dragging={drag !== null || undefined}>
      <header className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          {leftToggle}
          <h2 className={styles.viewTitle}>排程</h2>
          <span className={styles.range}>
            {formatListDay(weekStart, today)} – {formatListDay(lastDate, today)}
          </span>
        </div>
        <div className={styles.toolbarGroup}>
          <button
            type="button"
            className={styles.nav}
            onClick={() => onWeek(addDays(weekStart, -DAYS))}
            aria-label="上一週"
          >
            ‹
          </button>
          <button
            type="button"
            className={styles.nav}
            onClick={() => onWeek(null)}
            aria-current={thisWeek || undefined}
          >
            本週
          </button>
          <button
            type="button"
            className={styles.nav}
            onClick={() => onWeek(addDays(weekStart, DAYS))}
            aria-label="下一週"
          >
            ›
          </button>
          {rightToggle}
        </div>
      </header>

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <section className={styles.pool} aria-label="未排程">
        <button
          type="button"
          className={styles.poolToggle}
          onClick={() => setPoolOpen((open) => !open)}
          aria-expanded={poolOpen}
        >
          <span aria-hidden="true">{poolOpen ? '▾' : '▸'}</span> 未排程 {loading ? '' : pool.length}
        </button>
        {poolOpen && pool.length > 0 && (
          <ul className={styles.poolList}>
            {pool.map((task) => (
              <li key={task.id} className={styles.poolItem}>
                <button
                  type="button"
                  className={task.id === selectedId ? `${styles.chip} ${styles.selected}` : styles.chip}
                  onPointerDown={(event) => startDrag(event, 'new', task.id)}
                  onClick={() => select(task.id)}
                >
                  <span className={styles.chipTitle}>{task.title}</span>
                  {task.dueDate !== null && (
                    <span className={task.dueDate < today ? styles.overdue : styles.chipDate}>
                      {formatListDay(task.dueDate, today)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div ref={scrollRef} className={styles.scroll}>
        <div className={styles.head}>
          <span className={styles.corner} />
          {dates.map((date) => (
            <div key={date} className={date === today ? `${styles.day} ${styles.today}` : styles.day}>
              <span className={styles.dayLabel}>
                {WEEKDAY_LABELS[weekday(date)]} {parseIso(date).day}
              </span>
              {/* 重複任務這一輪不能排,只標在那一天 */}
              {tasks
                .filter((task) => task.recurrenceRuleId !== null && task.dueDate === date)
                .map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    className={task.completedAt === null ? styles.marker : `${styles.marker} ${styles.done}`}
                    onClick={() => onSelect(task.id)}
                    title={task.title}
                  >
                    {task.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className={styles.body}>
          <div className={styles.hours} aria-hidden="true">
            {Array.from({ length: 23 }, (_, index) => (
              <span key={index} className={styles.hour} style={{ top: percent((index + 1) / 24) }}>
                {timeOf((index + 1) * 60)}
              </span>
            ))}
          </div>
          <div ref={daysRef} className={styles.days}>
            {dates.map((date) => (
              <div key={date} className={date === today ? `${styles.column} ${styles.todayColumn}` : styles.column}>
                {layoutDay(shown, date).map(block)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
