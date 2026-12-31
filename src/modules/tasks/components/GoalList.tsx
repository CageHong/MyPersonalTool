import type { ReactNode } from 'react'
import NewNameForm from './NewNameForm'
import TaskListSkeleton from './TaskListSkeleton'
import type { ApiError } from '@/modules/tasks/lib/errors'
import { goalTypeLabel, groupGoals, targetDateLabel, type Goal } from '@/modules/tasks/lib/goals'
import styles from './GoalList.module.css'

// 目標視圖的中欄。資料與寫入都在 ThreeColumnLayout,這裡只負責畫
type Props = {
  goals: Goal[]
  loading: boolean
  error: string | null
  selectedId: number | null
  onSelect: (id: number) => void
  onCreate: (title: string) => Promise<ApiError | null>
  today: string
  leftToggle?: ReactNode
  rightToggle?: ReactNode
}

export default function GoalList({
  goals,
  loading,
  error,
  selectedId,
  onSelect,
  onCreate,
  today,
  leftToggle,
  rightToggle,
}: Props) {
  return (
    <div className={styles.container}>
      <header className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          {leftToggle}
          <h2 className={styles.viewTitle}>目標</h2>
        </div>
        <div className={styles.toolbarRight}>{rightToggle}</div>
      </header>

      <NewNameForm label="標題" placeholder="新增目標" onCreate={onCreate} />

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {loading && <TaskListSkeleton />}

      {!loading && error === null && goals.length === 0 && (
        <p className={styles.status}>還沒有目標,從上方新增一個</p>
      )}

      {groupGoals(goals).map((group) => (
        <section key={group.status} className={styles.section} aria-labelledby={`goals-${group.status}`}>
          <h3 id={`goals-${group.status}`} className={styles.heading}>
            {group.label} {group.goals.length}
          </h3>
          <ul className={styles.list}>
            {group.goals.map((goal) => {
              const selected = goal.id === selectedId
              return (
                // data-goal-id:關閉抽屜時 ThreeColumnLayout 靠它把焦點放回這一列
                <li
                  key={goal.id}
                  className={selected ? `${styles.item} ${styles.selected}` : styles.item}
                  onClick={() => onSelect(goal.id)}
                  aria-current={selected}
                  data-goal-id={goal.id}
                >
                  <button type="button" className={styles.name} onClick={() => onSelect(goal.id)}>
                    {goal.title}
                  </button>
                  <span className={styles.meta}>
                    <span>{goalTypeLabel(goal.goalType)}</span>
                    {goal.targetDate !== null && <span>{targetDateLabel(goal.targetDate, today)}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
