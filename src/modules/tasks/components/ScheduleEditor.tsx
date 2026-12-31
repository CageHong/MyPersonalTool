import { useId, useState } from 'react'
import CrossIcon from './CrossIcon'
import { fieldMessage, type ApiError, type FieldErrors } from '@/modules/tasks/lib/errors'
import {
  DEFAULT_DURATION,
  timeRangeLabel,
  type Schedule,
  type ScheduleHandlers,
  type SchedulePatch,
} from '@/modules/tasks/lib/schedule'
import { useDraft } from '@/modules/tasks/lib/useDraft'
import styles from './ScheduleEditor.module.css'

// 右欄的排程:列出這個任務的每一段,逐欄修改。資料與寫入都在 ThreeColumnLayout
type Props = {
  taskId: number
  // undefined = 還沒載入
  schedules: Schedule[] | undefined
  today: string
  dueDate: string | null
  handlers: ScheduleHandlers
}

export default function ScheduleEditor({ taskId, schedules, today, dueDate, handlers }: Props) {
  if (schedules === undefined) {
    return null
  }
  // 新的一段先放今天早上九點,再改成要的時間
  return (
    <div className={styles.editor}>
      {schedules.length > 0 && (
        <ul className={styles.list}>
          {schedules.map((schedule) => (
            <ScheduleRow key={schedule.id} schedule={schedule} dueDate={dueDate} handlers={handlers} />
          ))}
        </ul>
      )}
      <div>
        <button
          type="button"
          className={styles.add}
          onClick={() =>
            void handlers.onCreate({
              taskId,
              date: today,
              startTime: '09:00',
              durationMinutes: DEFAULT_DURATION,
            })
          }
        >
          加一段時間
        </button>
      </div>
    </div>
  )
}

// 時長的輸入框是字串;不是數字的原樣送出,由伺服器回欄位錯誤(同習慣的目標次數)
function parseDuration(value: string): number {
  const number = Number(value)
  return (value.trim() !== '' && Number.isFinite(number) ? number : value) as number
}

function ScheduleRow({
  schedule,
  dueDate,
  handlers,
}: {
  schedule: Schedule
  dueDate: string | null
  handlers: ScheduleHandlers
}) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const errorId = useId()
  const label = `${schedule.date} ${timeRangeLabel(schedule)}`

  async function save(patch: SchedulePatch): Promise<ApiError | null> {
    const failure = await handlers.onUpdate(schedule.id, patch)
    setFieldErrors(failure?.kind === 'fields' ? failure.fields : {})
    return failure
  }

  const date = useDraft(schedule.date, (value) => save({ date: value }))
  const startTime = useDraft(schedule.startTime, (value) => save({ startTime: value }))
  const duration = useDraft(String(schedule.durationMinutes), (value) =>
    save({ durationMinutes: parseDuration(value) }),
  )
  const note = useDraft(schedule.note ?? '', (value) => save({ note: value }))

  const inputProps = (draft: typeof date, field: string) => ({
    value: draft.value,
    onFocus: draft.onFocus,
    onChange: (event: { target: { value: string } }) => draft.onChange(event.target.value),
    onBlur: draft.onBlur,
    'aria-invalid': fieldErrors[field] !== undefined || undefined,
    'aria-describedby': fieldErrors[field] !== undefined ? errorId : undefined,
  })

  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <input type="date" className={styles.input} aria-label="日期" {...inputProps(date, 'date')} />
        <input
          type="time"
          className={styles.input}
          aria-label="開始時刻"
          {...inputProps(startTime, 'startTime')}
        />
        <button
          type="button"
          className={styles.delete}
          onClick={() => void handlers.onDelete(schedule.id)}
          aria-label={`刪除排程 ${label}`}
        >
          <CrossIcon />
        </button>
      </div>
      <div className={styles.row}>
        <label className={styles.duration}>
          <input
            type="number"
            min={1}
            className={styles.number}
            aria-label="時長(分鐘)"
            {...inputProps(duration, 'durationMinutes')}
          />
          分鐘
        </label>
        <input
          type="text"
          className={styles.note}
          aria-label="這一段要做什麼"
          placeholder="這一段要做什麼"
          {...inputProps(note, 'note')}
        />
      </div>
      {dueDate !== null && schedule.date > dueDate && (
        <p className={styles.warning}>排在截止日之後</p>
      )}
      {Object.entries(fieldErrors).map(([field, code]) => (
        <p key={field} id={errorId} className={styles.fieldError} role="alert">
          {fieldMessage(field, code)}
        </p>
      ))}
    </li>
  )
}
