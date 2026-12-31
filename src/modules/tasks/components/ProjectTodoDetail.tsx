import { useId, useRef, useState } from 'react'
import DueDateMenu from './DueDateMenu'
import PriorityMenu from './PriorityMenu'
import { fieldMessage, type ApiError, type FieldErrors } from '@/modules/tasks/lib/errors'
import { formatListDate } from '@/modules/tasks/lib/date'
import type {
  ProjectTodoPatch,
  ProjectTodoPriority,
  ProjectTodoRef,
  ProjectTodoSource,
  SelectedProjectTodo,
} from '@/modules/tasks/lib/projectTodos'
import { useDraft } from '@/modules/tasks/lib/useDraft'
import styles from './ProjectTodoDetail.module.css'

type Props = {
  project: ProjectTodoSource | undefined
  revision: string
  selected: SelectedProjectTodo | null
  today: string
  onUpdate: (
    projectId: string,
    ref: ProjectTodoRef,
    patch: ProjectTodoPatch,
  ) => Promise<ApiError | null>
}

export default function ProjectTodoDetail({ project, selected, ...props }: Props) {
  if (project === undefined || selected === null) {
    return <p className={styles.empty}>未選取任務</p>
  }
  return <ProjectTodoEditor project={project} selected={selected} {...props} />
}

// 欄位各自儲存,各自送一次 PATCH;分組、母任務、子任務列表與來源只顯示
function ProjectTodoEditor({
  project,
  revision,
  selected,
  today,
  onUpdate,
}: Props & { project: ProjectTodoSource; selected: SelectedProjectTodo }) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const idPrefix = useId()
  const item = selected.kind === 'task' ? selected.task : selected.subtask
  const currentRef: ProjectTodoRef = { revision, line: item.line, raw: item.raw }
  // 標題開始編輯時記住是哪一行:編輯途中按同步、行號底下換成別的任務時,不會把標題存到別的任務上
  const editingRef = useRef<ProjectTodoRef | null>(null)

  async function save(field: keyof ProjectTodoPatch, patch: ProjectTodoPatch, ref = currentRef) {
    const failure = await onUpdate(project.id, ref, patch)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[field]
      const code = failure?.kind === 'fields' ? failure.fields[field] : undefined
      return code === undefined ? next : { ...next, [field]: code }
    })
    return failure
  }

  const title = useDraft(item.title, async (value) => {
    const failure = await save('title', { title: value }, editingRef.current ?? currentRef)
    const changed = failure?.kind === 'fields' && failure.fields.line !== undefined
    if (failure === null || changed) {
      editingRef.current = null
    }
    // 檔案變了就放掉草稿:這個行號底下可能已經是別的任務。其他失敗留著草稿與記住的那一行,修正後再存
    return changed ? null : failure
  })

  function clearTitleError() {
    if (fieldErrors.title !== undefined) {
      const next = { ...fieldErrors }
      delete next.title
      setFieldErrors(next)
    }
  }

  function fieldError(field: string) {
    const code = fieldErrors[field]
    return code === undefined ? null : (
      <p id={`${idPrefix}-${field}-error`} className={styles.fieldError} role="alert">
        {fieldMessage(field, code)}
      </p>
    )
  }

  return (
    <article className={styles.detail}>
      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor={`${idPrefix}-title`}>
          標題
        </label>
        <input
          id={`${idPrefix}-title`}
          type="text"
          className={
            fieldErrors.title === undefined ? styles.input : `${styles.input} ${styles.invalid}`
          }
          value={title.value}
          onFocus={() => {
            editingRef.current ??= currentRef
            title.onFocus()
          }}
          onChange={(event) => {
            title.onChange(event.target.value)
            clearTitleError()
          }}
          onBlur={() => {
            if (title.value === item.title) {
              editingRef.current = null
            }
            title.onBlur()
          }}
          aria-invalid={fieldErrors.title !== undefined || undefined}
          aria-describedby={fieldErrors.title !== undefined ? `${idPrefix}-title-error` : undefined}
        />
        {fieldError('title')}
      </div>

      {selected.kind === 'subtask' && (
        <div className={styles.field}>
          <span className={styles.fieldLabel}>母任務</span>
          <p className={styles.value}>{selected.parentTitle}</p>
        </div>
      )}

      <div className={styles.field}>
        <span className={styles.fieldLabel}>分組</span>
        <p className={styles.value}>{selected.groupName}</p>
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel}>截止日</span>
        <DueDateMenu
          value={item.dueDate}
          today={today}
          showEmpty
          onSelect={(dueDate) => void save('dueDate', { dueDate })}
        />
        {fieldError('dueDate')}
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel}>優先級</span>
        <PriorityMenu
          value={item.priority ?? 0}
          showValue
          onSelect={(priority) =>
            void save('priority', {
              priority: priority === 0 ? null : (priority as ProjectTodoPriority),
            })
          }
        />
        {fieldError('priority')}
      </div>

      {selected.kind === 'task' && selected.task.subtasks.length > 0 && (
        <div className={styles.field}>
          <span className={styles.fieldLabel}>子任務</span>
          <ul className={styles.subtaskList}>
            {selected.task.subtasks.map((sub) => (
              <li key={sub.line} className={styles.subtaskItem}>
                <span
                  className={
                    sub.done ? `${styles.subtaskStatus} ${styles.completed}` : styles.subtaskStatus
                  }
                >
                  {sub.done ? '已完成' : '未完成'}
                </span>
                <span className={sub.done ? `${styles.subtaskTitle} ${styles.completed}` : styles.subtaskTitle}>
                  {sub.title}
                </span>
                {sub.dueDate !== null && (
                  <span className={styles.muted}>{formatListDate(sub.dueDate, today)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={styles.field}>
        <span className={styles.fieldLabel}>來源檔案</span>
        <p className={styles.path}>
          {project.path}:{item.line}
        </p>
      </div>
    </article>
  )
}
