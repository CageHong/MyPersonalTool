import { useDraggable } from '@dnd-kit/core'
import type { MouseEvent, TransitionEvent } from 'react'
import Checkbox from './Checkbox'
import RepeatIcon from './RepeatIcon'
import { taskDragId } from './sidebarDnd'
import { formatListDate, formatListDay, isOverdue } from '@/modules/tasks/lib/date'
import { priorityLevel, type Task } from '@/modules/tasks/lib/tasks'
import type { SubtaskProgress } from '@/modules/tasks/lib/subtasks'
import type { ApiError } from '@/modules/tasks/lib/errors'
import styles from './TaskItem.module.css'

type Props = {
  task: Task
  // 重複實例的代表才可能大於 0:同規則中代表以外的逾期實例數
  overdueCount: number
  selected: boolean
  // 子任務:縮排在母任務正下方
  nested?: boolean
  // 子任務自己一列(母任務不在這份清單裡)時,標出它屬於誰
  parentTitle?: string
  // 母任務的子任務完成數;沒有子任務時不傳
  progress?: SubtaskProgress
  // 要顯示的標籤名稱,已排好
  tagNames?: string[]
  readOnly?: boolean
  onSelect: (id: number) => void
  onToggle: (task: Task) => Promise<ApiError | null>
  onContextMenu?: (task: Task, event: MouseEvent<HTMLLIElement>) => void
  // 進出中欄的過場。exiting 的列已經不在清單裡,只是畫面上的殘影
  motion?: 'entering' | 'exiting'
  // 退場的高度收完後呼叫,由 TaskList 移除這一列
  onExited?: () => void
}

export default function TaskItem({
  task,
  overdueCount,
  selected,
  nested = false,
  parentTitle,
  progress,
  tagNames = [],
  readOnly = false,
  onSelect,
  onToggle,
  onContextMenu,
  motion,
  onExited,
}: Props) {
  const exiting = motion === 'exiting'
  const completed = task.completedAt !== null
  const level = priorityLevel(task.priority)
  const canDrag =
    !exiting &&
    !readOnly &&
    task.parentTaskId === null &&
    !(task.recurrenceRuleId !== null && task.completedAt !== null)
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: taskDragId(task.id),
    disabled: !canDrag,
    data: { kind: 'task', task },
  })

  function handleSelect() {
    onSelect(task.id)
  }

  function handleToggle() {
    void onToggle(task)
  }

  // 勾完成有自己的意思,不順便把這一列選起來
  function stopSelect(event: MouseEvent) {
    event.stopPropagation()
  }

  const classNames = [styles.item]
  if (nested) {
    classNames.push(styles.nested)
  }
  if (completed) {
    classNames.push(styles.completed)
  }
  if (selected) {
    classNames.push(styles.selected)
  }
  if (motion !== undefined) {
    classNames.push(styles[motion])
  }
  if (canDrag) {
    classNames.push(styles.draggable)
  }
  if (isDragging) {
    classNames.push(styles.dragging)
  }

  // 高度收到 0 才算退場結束;其他屬性與子元素的 transition 不算
  function handleTransitionEnd(event: TransitionEvent<HTMLLIElement>) {
    if (event.target === event.currentTarget && event.propertyName === 'height') {
      onExited?.()
    }
  }

  return (
    // 整列可點選;標題另外是按鈕,鍵盤才走得到。
    // data-task-id / data-task-control:任務離開視圖時,ThreeColumnLayout 靠這兩個找焦點的來源與遞補的落點。
    // 退場列不帶 data-task-id:遞補的計算看不到它,焦點不會被移到它身上;
    // inert 讓它整列不可聚焦、不可點,原本在它裡面的焦點會掉到 body,再由遞補規則接手
    <li
      ref={canDrag ? setNodeRef : undefined}
      className={classNames.join(' ')}
      onClick={handleSelect}
      aria-current={selected}
      data-task-id={exiting ? undefined : task.id}
      data-exiting={exiting ? '' : undefined}
      inert={exiting}
      aria-hidden={exiting || undefined}
      onTransitionEnd={exiting ? handleTransitionEnd : undefined}
      onContextMenu={!exiting && onContextMenu ? (event) => onContextMenu(task, event) : undefined}
      {...(canDrag ? listeners : undefined)}
    >
      <div className={styles.main}>
        {/* 任務列的優先級只靠顏色:未勾選時的框線色。文字標籤在右欄與新增列,
            螢幕閱讀器靠 aria-label。勾選後不分優先級一律同色 */}
        {!readOnly && (
          <Checkbox
            tone={level?.tone}
            checked={completed}
            onChange={handleToggle}
            onClick={stopSelect}
            data-task-control="checkbox"
            aria-label={
              level === undefined
                ? `完成「${task.title}」`
                : `完成「${task.title}」,優先級${level.label}`
            }
          />
        )}
        <button
          type="button"
          className={styles.title}
          onClick={handleSelect}
          data-task-control="row"
        >
          {task.title}
        </button>
        {parentTitle !== undefined && <span className={styles.parentTitle}>{parentTitle}</span>}
        {tagNames.length > 0 && (
          <span className={styles.tags}>{tagNames.map((name) => `#${name}`).join(' ')}</span>
        )}
      </div>

      {/* 圖示、逾期數、日期都在 .meta 裡,不縮;空間不足時只截標題 */}
      <div className={styles.meta}>
        {progress !== undefined && (
          <span
            className={styles.progress}
            role="img"
            aria-label={`子任務完成 ${progress.done} 個,共 ${progress.total} 個`}
          >
            {progress.done}/{progress.total}
          </span>
        )}
        {/* 圖示是裝飾,外層帶文字給螢幕閱讀器 */}
        {task.recurrenceRuleId !== null && (
          <span className={styles.repeat} role="img" aria-label="重複">
            <RepeatIcon />
          </span>
        )}
        {/* 收合掉的同規則逾期實例;看得到代表以外還欠幾次 */}
        {overdueCount > 0 && <span className={styles.overdueCount}>+{overdueCount} 逾期</span>}
        {/* dueDate 是日曆日,顯示 M.D 加近期的相對說法;逾期上警示色 */}
        {task.dueDate !== null && (
          <span
            className={
              isOverdue(task.dueDate) ? `${styles.dueDate} ${styles.overdue}` : styles.dueDate
            }
          >
            {formatListDate(task.dueDate)}
          </span>
        )}
        {/* 被「只改這一次」移動過的實例:原本規則排的那天 */}
        {task.dueDate !== null &&
          task.occurrenceDate !== null &&
          task.dueDate !== task.occurrenceDate && (
            <span className={styles.movedFrom}>（原定 {formatListDay(task.occurrenceDate)}）</span>
          )}
      </div>
    </li>
  )
}
