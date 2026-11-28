import { useEffect, useState } from 'react'
import TaskListSkeleton from './TaskListSkeleton'
import type { ChecklistItem } from '@/modules/tasks/lib/checklist'
import { generalMessage, readApiError } from '@/modules/tasks/lib/errors'
import styles from './ReadOnlyChecklist.module.css'

type Props = {
  taskId: number
  labelId: string
  onError: (message: string | null) => void
}

// 垃圾桶與已歸檔清單右欄共用的唯讀檢查項目
export default function ReadOnlyChecklist({ taskId, labelId, onError }: Props) {
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let ignore = false
    void (async () => {
      try {
        const response = await fetch(`/api/tasks/tasks/${taskId}/checklist-items`)
        if (ignore) {
          return
        }
        if (!response.ok) {
          const failure = await readApiError(response)
          if (!ignore) {
            setFailed(true)
            onError(failure.kind === 'general' ? generalMessage(failure.code) : null)
          }
          return
        }
        const loaded = (await response.json()) as ChecklistItem[]
        if (!ignore) {
          setItems(loaded)
          setFailed(false)
        }
      } catch {
        if (!ignore) {
          setFailed(true)
          onError(generalMessage('NETWORK'))
        }
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    })()
    return () => {
      ignore = true
    }
  }, [onError, taskId])

  if (loading) {
    return <TaskListSkeleton />
  }

  if (!failed && items.length === 0) {
    return <p className={styles.muted}>還沒有檢查項目</p>
  }

  if (items.length === 0) {
    return null
  }

  return (
    <ul className={styles.checklist} aria-labelledby={labelId}>
      {items.map((item) => {
        const done = item.completedAt !== null
        return (
          <li
            key={item.id}
            className={done ? `${styles.checklistItem} ${styles.checklistDone}` : styles.checklistItem}
          >
            <span
              className={done ? `${styles.checkBox} ${styles.checkBoxChecked}` : styles.checkBox}
              aria-hidden="true"
            />
            <span className={styles.checklistTitle}>{item.title}</span>
          </li>
        )
      })}
    </ul>
  )
}
