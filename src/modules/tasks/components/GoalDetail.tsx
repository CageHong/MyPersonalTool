import { useId, useRef, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import TaskNotesField from './TaskNotesField'
import { fieldMessage, type ApiError, type FieldErrors } from '@/modules/tasks/lib/errors'
import {
  GOAL_STATUS_OPTIONS,
  GOAL_TYPE_OPTIONS,
  type Goal,
  type GoalPatch,
  type SaveGoal,
} from '@/modules/tasks/lib/goals'
import { useDraft } from '@/modules/tasks/lib/useDraft'
import styles from './GoalDetail.module.css'

// 目標的編輯面板。欄位各自儲存,各自送一次 PATCH(同 HabitDetail)。
// ThreeColumnLayout 以 key={goal.id} 掛載:換目標時草稿與錯誤隨卸載清除
type Handlers = { onUpdate: SaveGoal; onDelete: (id: number) => Promise<ApiError | null> }
type Props = Handlers & { goal: Goal | undefined }

export default function GoalDetail({ goal, ...handlers }: Props) {
  if (goal === undefined) {
    return <p className={styles.empty}>未選取目標</p>
  }
  return <GoalEditor goal={goal} {...handlers} />
}

function GoalEditor({ goal, onUpdate, onDelete }: Handlers & { goal: Goal }) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [confirming, setConfirming] = useState(false)
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  const idPrefix = useId()
  const errorId = (field: string) => `${idPrefix}-${field}-error`

  function clearFieldError(field: string) {
    setFieldErrors((current) => {
      if (current[field] === undefined) {
        return current
      }
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function saveField(field: keyof GoalPatch, patch: GoalPatch) {
    const failure = await onUpdate(goal.id, patch)
    clearFieldError(field)
    if (failure?.kind === 'fields') {
      setFieldErrors((current) => ({ ...current, ...failure.fields }))
    }
    return failure
  }

  const title = useDraft(goal.title, (value) => saveField('title', { title: value }))
  const targetDate = useDraft(goal.targetDate ?? '', (value) =>
    saveField('targetDate', { targetDate: value === '' ? null : value }),
  )

  function fieldError(field: string) {
    const code = fieldErrors[field]
    return code === undefined ? null : (
      <p id={errorId(field)} className={styles.fieldError} role="alert">
        {fieldMessage(field, code)}
      </p>
    )
  }

  return (
    <article className={styles.detail}>
      <ConfirmDialog
        open={confirming}
        title="刪除目標?"
        description={`「${goal.title}」會直接刪除,不進垃圾桶,無法復原。要保留紀錄請改成已放棄。`}
        confirmLabel="刪除"
        onConfirm={async () => {
          await onDelete(goal.id)
          setConfirming(false)
        }}
        onCancel={() => setConfirming(false)}
        triggerRef={deleteButtonRef}
      />

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="goal-title">
          標題
        </label>
        <input
          id="goal-title"
          type="text"
          className={fieldErrors.title === undefined ? styles.input : `${styles.input} ${styles.invalid}`}
          value={title.value}
          onFocus={title.onFocus}
          onChange={(event) => {
            title.onChange(event.target.value)
            clearFieldError('title')
          }}
          onBlur={title.onBlur}
          aria-invalid={fieldErrors.title !== undefined || undefined}
          aria-describedby={fieldErrors.title !== undefined ? errorId('title') : undefined}
        />
        {fieldError('title')}
      </div>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="goal-description">
          描述
        </label>
        <TaskNotesField
          id="goal-description"
          value={goal.description}
          onSave={(description) => saveField('description', { description })}
          errorId={errorId('description')}
          invalid={fieldErrors.description !== undefined}
          onClearError={() => clearFieldError('description')}
        />
        {fieldError('description')}
      </div>

      {/* 點選即存;點目前的值不送 */}
      <div className={styles.field}>
        <span className={styles.fieldLabel} id={`${idPrefix}-status`}>
          狀態
        </span>
        <div className={styles.options} role="group" aria-labelledby={`${idPrefix}-status`}>
          {GOAL_STATUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={styles.option}
              aria-pressed={option.value === goal.status}
              onClick={() => {
                if (option.value !== goal.status) {
                  void saveField('status', { status: option.value })
                }
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        {fieldError('status')}
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel} id={`${idPrefix}-type`}>
          類型
        </span>
        <div className={styles.options} role="group" aria-labelledby={`${idPrefix}-type`}>
          {GOAL_TYPE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={styles.option}
              aria-pressed={option.value === goal.goalType}
              onClick={() => {
                if (option.value !== goal.goalType) {
                  void saveField('goalType', { goalType: option.value })
                }
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className={styles.hint}>
          {GOAL_TYPE_OPTIONS.find((option) => option.value === goal.goalType)?.hint}
        </p>
        {fieldError('goalType')}
      </div>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="goal-target-date">
          目標日
        </label>
        {/* 失焦才存:逐格輸入年份的途中也會是合法日期 */}
        <input
          id="goal-target-date"
          type="date"
          className={
            fieldErrors.targetDate === undefined ? styles.input : `${styles.input} ${styles.invalid}`
          }
          value={targetDate.value}
          onFocus={targetDate.onFocus}
          onChange={(event) => {
            targetDate.onChange(event.target.value)
            clearFieldError('targetDate')
          }}
          onBlur={targetDate.onBlur}
          aria-invalid={fieldErrors.targetDate !== undefined || undefined}
          aria-describedby={fieldErrors.targetDate !== undefined ? errorId('targetDate') : undefined}
        />
        {fieldError('targetDate')}
      </div>

      <div className={styles.footer}>
        <button
          ref={deleteButtonRef}
          type="button"
          className={styles.delete}
          onClick={() => setConfirming(true)}
          aria-label={`刪除「${goal.title}」`}
        >
          刪除
        </button>
      </div>
    </article>
  )
}
