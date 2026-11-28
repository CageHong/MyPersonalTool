import { formatListDate, isOverdue } from '@/modules/tasks/lib/date'
import type { ProjectTodoSource, SelectedProjectTodo } from '@/modules/tasks/lib/projectTodos'
import { priorityLevel } from '@/modules/tasks/lib/tasks'
import styles from './ProjectTodoDetail.module.css'

type Props = {
  project: ProjectTodoSource | undefined
  selected: SelectedProjectTodo | null
  today: string
}

export default function ProjectTodoDetail({ project, selected, today }: Props) {
  if (project === undefined || selected === null) {
    return <p className={styles.empty}>未選取任務</p>
  }

  const item = selected.kind === 'task' ? selected.task : selected.subtask
  const level = priorityLevel(item.priority ?? 0)
  const overdue = !item.done && item.dueDate !== null && isOverdue(item.dueDate, today)

  return (
    <article className={styles.detail}>
      <div className={styles.field}>
        <span className={styles.fieldLabel}>標題</span>
        <p className={item.done ? `${styles.title} ${styles.completed}` : styles.title}>
          {item.title}
        </p>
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
        <p
          className={
            item.dueDate === null
              ? styles.muted
              : overdue
                ? `${styles.value} ${styles.overdue}`
                : styles.value
          }
        >
          {item.dueDate !== null ? formatListDate(item.dueDate, today) : '無'}
        </p>
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel}>優先級</span>
        <p className={level !== undefined ? styles.value : styles.muted}>{level?.label ?? '無'}</p>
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
