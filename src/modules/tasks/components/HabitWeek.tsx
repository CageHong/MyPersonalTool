import { WEEKDAY_LABELS, weekday } from '@/modules/tasks/lib/date'
import { dayText } from '@/modules/tasks/lib/habitGrid'
import type { HistoryDay } from '@/modules/tasks/lib/habitHistory'
import styles from './HabitWeek.module.css'

// 本週七天的圓點(docs/tasks/ui/habits.md「本週總覽」)。唯讀,整排當作一張圖
type Props = {
  name: string
  days: HistoryDay[]
  unit: string | null
  today: string
}

function dayClass(day: HistoryDay, today: string): string {
  const classes = [styles.day]
  if (day.status === 'future' || day.status === 'before' || day.status === 'unscheduled') {
    classes.push(styles.plain)
  } else if (day.status === 'paused') {
    classes.push(styles.paused)
  } else if (day.level > 0) {
    classes.push(styles[`level${day.level}`])
  }
  if (day.date === today) {
    classes.push(styles.today)
  }
  return classes.join(' ')
}

export default function HabitWeek({ name, days, unit, today }: Props) {
  return (
    <div
      className={styles.week}
      role="img"
      aria-label={`${name},本週:${days.map((day) => dayText(day, unit)).join(';')}`}
    >
      {days.map((day) => (
        <span key={day.date} className={dayClass(day, today)} title={dayText(day, unit)}>
          {WEEKDAY_LABELS[weekday(day.date)]}
        </span>
      ))}
    </div>
  )
}
