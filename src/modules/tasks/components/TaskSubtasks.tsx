import { useId, useRef } from 'react'
import Checkbox, { CheckboxMark } from './Checkbox'
import NewChecklistItemForm from './NewChecklistItemForm'
import { formatListDate, isOverdue } from '@/modules/tasks/lib/date'
import type { ApiError } from '@/modules/tasks/lib/errors'
import { priorityLevel, type Task } from '@/modules/tasks/lib/tasks'
import styles from './TaskSubtasks.module.css'

// 右欄的子任務區。子任務是一般任務:資料來自任務清單,寫入走 ThreeColumnLayout 的佇列,
// 這裡沒有自己的 state。不標 data-task-id:焦點屬於右欄的母任務,不是中欄的那一列
type Props = {
  subtasks: Task[]
  today: string
  labelId: string
} & (
  | { readOnly: true }
  | {
      readOnly?: false
      onSelect: (id: number) => void
      onToggle: (task: Task) => Promise<ApiError | null>
      onCreate: (title: string) => Promise<ApiError | null>
      onCreateMany: (titles: string[]) => Promise<ApiError | null>
    }
)

export default function TaskSubtasks(props: Props) {
  const { subtasks, today, labelId } = props
  const inputRef = useRef<HTMLInputElement>(null)
  const errorId = useId()

  return (
    <div className={styles.container}>
      {subtasks.length > 0 && (
        <ul className={styles.list} aria-labelledby={labelId}>
          {subtasks.map((subtask) => {
            const done = subtask.completedAt !== null
            const tone = priorityLevel(subtask.priority)?.tone
            return (
              <li key={subtask.id} className={done ? `${styles.item} ${styles.done}` : styles.item}>
                {props.readOnly ? (
                  <>
                    <CheckboxMark checked={done} tone={tone} />
                    <span className={styles.title}>{subtask.title}</span>
                  </>
                ) : (
                  <>
                    <Checkbox
                      tone={tone}
                      checked={done}
                      onChange={() => void props.onToggle(subtask)}
                      aria-label={`完成子任務「${subtask.title}」`}
                    />
                    <button
                      type="button"
                      className={`${styles.title} ${styles.open}`}
                      onClick={() => props.onSelect(subtask.id)}
                    >
                      {subtask.title}
                    </button>
                  </>
                )}
                {subtask.dueDate !== null && (
                  <span
                    className={
                      !done && isOverdue(subtask.dueDate, today)
                        ? `${styles.dueDate} ${styles.overdue}`
                        : styles.dueDate
                    }
                  >
                    {formatListDate(subtask.dueDate, today)}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!props.readOnly && (
        <NewChecklistItemForm
          noun="子任務"
          onCreate={props.onCreate}
          onCreateMany={props.onCreateMany}
          inputRef={inputRef}
          errorId={errorId}
        />
      )}
    </div>
  )
}
