import { useRef, useState, type ReactNode } from 'react'
import Checkbox from './Checkbox'
import ConfirmDialog from './ConfirmDialog'
import TaskListSkeleton from './TaskListSkeleton'
import { formatListDate, isOverdue } from '@/modules/tasks/lib/date'
import { projectTodoIssueMessage } from '@/modules/tasks/lib/errors'
import type {
  ProjectTodoGroup,
  ProjectTodoIssue,
  ProjectTodoSource,
  ProjectTodoSubtask,
} from '@/modules/tasks/lib/projectTodos'
import { priorityLevel } from '@/modules/tasks/lib/tasks'
import styles from './ProjectTodoList.module.css'

type Props = {
  project: ProjectTodoSource | undefined
  groups: ProjectTodoGroup[]
  issues: ProjectTodoIssue[]
  today: string
  loading: boolean
  syncing: boolean
  error: string | null
  selectedLine: number | null
  onSelectLine: (line: number) => void
  onToggle: (item: ProjectTodoSubtask) => void
  onSync: () => void
  onRemoveManual: (projectId: string) => Promise<void>
  leftToggle?: ReactNode
  rightToggle?: ReactNode
}

export default function ProjectTodoList({
  project,
  groups,
  issues,
  today,
  loading,
  syncing,
  error,
  selectedLine,
  onSelectLine,
  onToggle,
  onSync,
  onRemoveManual,
  leftToggle,
  rightToggle,
}: Props) {
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const removeButtonRef = useRef<HTMLButtonElement>(null)

  return (
    <div className={styles.container}>
      {project !== undefined && project.missing && project.origin === 'manual' && (
        <ConfirmDialog
          open={confirmingRemove}
          title={`移除「${project.name}」?`}
          description="會從專案待辦設定檔移除這個路徑，不會刪除磁碟上的任何檔案。"
          confirmLabel="移除"
          onConfirm={async () => {
            await onRemoveManual(project.id)
            setConfirmingRemove(false)
          }}
          onCancel={() => setConfirmingRemove(false)}
          triggerRef={removeButtonRef}
        />
      )}

      <header className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          {leftToggle}
          <h2 className={styles.viewTitle}>{project?.name ?? '專案'}</h2>
        </div>
        <div className={styles.toolbarRight}>
          <button
            type="button"
            className={styles.syncButton}
            onClick={onSync}
            disabled={syncing}
          >
            {syncing ? '同步中…' : '同步'}
          </button>
          {rightToggle}
        </div>
      </header>

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {loading && <TaskListSkeleton />}

      {!loading && project?.missing && (
        <div className={styles.missingBox}>
          <p className={styles.missingTitle}>找不到檔案</p>
          <p className={styles.missingPath}>{project.path}</p>
          {project.origin === 'manual' && (
            <button
              ref={removeButtonRef}
              type="button"
              className={styles.removeButton}
              onClick={() => setConfirmingRemove(true)}
            >
              移除
            </button>
          )}
        </div>
      )}

      {!loading && project !== undefined && !project.missing && issues.length > 0 && (
        <ul className={styles.issues} aria-label="格式與待辦提醒">
          {issues.map((issue, idx) => (
            <li
              key={`${issue.line}-${issue.reason}-${idx}`}
              className={issue.kind === 'error' ? styles.issueError : styles.issueWarning}
            >
              <span className={styles.issueKind}>
                {issue.kind === 'error' ? '錯誤' : '警告'}
              </span>
              <span>
                第 {issue.line} 行：{projectTodoIssueMessage(issue.reason)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {!loading &&
        project !== undefined &&
        !project.missing &&
        groups.length === 0 &&
        issues.length === 0 &&
        error === null && <p className={styles.status}>這個專案目前沒有待辦</p>}

      {!loading && project !== undefined && !project.missing && groups.length > 0 && (
        <div className={styles.sections}>
          {groups.map((group) => (
            <section key={`${group.line}-${group.name}`} className={styles.section}>
              <h3 className={styles.sectionTitle}>
                <span className={styles.sectionName}>{group.name}</span>
                <span>{group.tasks.length}</span>
              </h3>
              <ul className={styles.list}>
                {group.tasks.map((task) => {
                  const taskSelected = selectedLine === task.line
                  const taskOverdue =
                    !task.done && task.dueDate !== null && isOverdue(task.dueDate, today)
                  const taskClasses = [
                    styles.item,
                    task.done ? styles.completed : '',
                    taskSelected ? styles.selected : '',
                  ]
                    .filter(Boolean)
                    .join(' ')

                  return (
                    <li key={task.line} className={styles.taskBlock}>
                      <div
                        className={taskClasses}
                        onClick={() => onSelectLine(task.line)}
                        aria-current={taskSelected}
                        data-project-line={task.line}
                      >
                        <div className={styles.main}>
                          <Checkbox
                            checked={task.done}
                            tone={priorityLevel(task.priority ?? 0)?.tone}
                            onChange={() => onToggle(task)}
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`完成「${task.title}」`}
                          />
                          <button
                            type="button"
                            className={styles.title}
                            onClick={(event) => {
                              event.stopPropagation()
                              onSelectLine(task.line)
                            }}
                            data-task-control="row"
                          >
                            {task.title}
                          </button>
                        </div>
                        {task.dueDate !== null && (
                          <div className={styles.meta}>
                            <span
                              className={
                                taskOverdue ? `${styles.metaText} ${styles.overdue}` : styles.metaText
                              }
                            >
                              {formatListDate(task.dueDate, today)}
                            </span>
                          </div>
                        )}
                      </div>

                      {task.subtasks.length > 0 && (
                        <ul className={styles.subtaskList}>
                          {task.subtasks.map((subtask) => {
                            const subSelected = selectedLine === subtask.line
                            const subOverdue =
                              !subtask.done &&
                              subtask.dueDate !== null &&
                              isOverdue(subtask.dueDate, today)
                            const subClasses = [
                              styles.item,
                              styles.subtaskItem,
                              subtask.done ? styles.completed : '',
                              subSelected ? styles.selected : '',
                            ]
                              .filter(Boolean)
                              .join(' ')

                            return (
                              <li
                                key={subtask.line}
                                className={subClasses}
                                onClick={() => onSelectLine(subtask.line)}
                                aria-current={subSelected}
                                data-project-line={subtask.line}
                              >
                                <div className={styles.main}>
                                  <Checkbox
                                    checked={subtask.done}
                                    tone={priorityLevel(subtask.priority ?? 0)?.tone}
                                    onChange={() => onToggle(subtask)}
                                    onClick={(event) => event.stopPropagation()}
                                    aria-label={`完成「${subtask.title}」`}
                                  />
                                  <button
                                    type="button"
                                    className={styles.title}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      onSelectLine(subtask.line)
                                    }}
                                    data-task-control="row"
                                  >
                                    {subtask.title}
                                  </button>
                                </div>
                                {subtask.dueDate !== null && (
                                  <div className={styles.meta}>
                                    <span
                                      className={
                                        subOverdue
                                          ? `${styles.metaText} ${styles.overdue}`
                                          : styles.metaText
                                      }
                                    >
                                      {formatListDate(subtask.dueDate, today)}
                                    </span>
                                  </div>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
