import Checkbox from './Checkbox'
import { formatListDate, isOverdue } from '@/modules/tasks/lib/date'
import type { ProjectTodoDueItem } from '@/modules/tasks/lib/projectTodos'
import { priorityLevel } from '@/modules/tasks/lib/tasks'
import styles from './ProjectDueSection.module.css'

type Props = {
  items: ProjectTodoDueItem[]
  today: string
  onSelectItem: (projectId: string, line: number) => void
  onToggle: (item: ProjectTodoDueItem) => void
}

export default function ProjectDueSection({ items, today, onSelectItem, onToggle }: Props) {
  if (items.length === 0) {
    return null
  }

  return (
    <section className={styles.section} aria-label="專案待辦">
      <h3 className={styles.sectionTitle}>
        <span className={styles.sectionName}>專案</span>
        <span>{items.length}</span>
      </h3>
      <ul className={styles.list}>
        {items.map((item) => {
          const level = priorityLevel(item.priority ?? 0)
          const overdue = isOverdue(item.dueDate, today)

          return (
            <li
              key={`${item.projectId}:${item.line}`}
              className={styles.item}
              onClick={() => onSelectItem(item.projectId, item.line)}
            >
              <div className={styles.main}>
                <Checkbox
                  checked={false}
                  tone={level?.tone}
                  onChange={() => onToggle(item)}
                  onClick={(event) => event.stopPropagation()}
                  aria-label={`完成「${item.title}」`}
                />
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectItem(item.projectId, item.line)
                  }}
                >
                  <span className={styles.title}>{item.title}</span>
                  {item.isSubtask && item.parentTitle !== null && (
                    <span className={styles.parentTitle}>{item.parentTitle}</span>
                  )}
                </button>
              </div>
              <div className={styles.meta}>
                <span className={styles.projectName}>{item.projectName}</span>
                <span className={overdue ? `${styles.metaText} ${styles.overdue}` : styles.metaText}>
                  {formatListDate(item.dueDate, today)}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
