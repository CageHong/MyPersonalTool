import { useId, useRef, useState } from 'react'
import DueDateDialog from './DueDateDialog'
import DueDateTrigger from './DueDateTrigger'
import { ListPickerDropdown } from './ListPickerMenu'
import PriorityMenu from './PriorityMenu'
import RecurrenceSummary, { useRecurrenceRule } from './RecurrenceSummary'
import ReadOnlyChecklist from './ReadOnlyChecklist'
import ReminderEditor from './ReminderEditor'
import ScheduleEditor from './ScheduleEditor'
import TagEditor from './TagEditor'
import TaskChecklist from './TaskChecklist'
import TaskSubtasks from './TaskSubtasks'
import TaskNotesField from './TaskNotesField'
import TaskTitleField from './TaskTitleField'
import { formatListDate, formatListDay } from '@/modules/tasks/lib/date'
import { fieldMessage, type ApiError, type FieldErrors } from '@/modules/tasks/lib/errors'
import type { ListsResponse } from '@/modules/tasks/lib/lists'
import type { RecurrenceRequest } from '@/modules/tasks/lib/recurrenceDraft'
import { subtasksOf } from '@/modules/tasks/lib/subtasks'
import type { Schedule, ScheduleHandlers } from '@/modules/tasks/lib/schedule'
import { tagsOf, type Tag } from '@/modules/tasks/lib/tags'
import { priorityLevel, type NewTask, type Task, type TaskPatch } from '@/modules/tasks/lib/tasks'
import styles from './TaskDetail.module.css'

// 四個欄位都可編輯;各自儲存,各自送一次 PATCH。checklist 自己打自己的 API
type Props = {
  task: Task | undefined
  // 全部任務:找子任務與母任務
  allTasks: Task[]
  tags: Tag[]
  // 這個任務的排程;還沒載入是 undefined
  schedules: Schedule[] | undefined
  scheduleHandlers: ScheduleHandlers
  today: string
  lists: ListsResponse
  readOnly?: boolean
  onUpdate: (id: number, patch: TaskPatch) => Promise<ApiError | null>
  onDelete: (id: number) => Promise<ApiError | null>
  onSelect: (id: number) => void
  onToggle: (task: Task) => Promise<ApiError | null>
  onCreate: (input: NewTask) => Promise<ApiError | null>
  onCreateMany: (inputs: NewTask[]) => Promise<ApiError | null>
  // 日期選單按確定:截止日與重複規則一起存(先日期、再規則);undefined = 那一項沒有改
  onSaveDate: (
    id: number,
    dueDate: string | null | undefined,
    recurrence: RecurrenceRequest | undefined,
  ) => Promise<ApiError | null>
  // 任務清單的重抓次數;實例的規則跟著它重抓
  tasksVersion: number
  // checklist 的泛用錯誤顯示在中欄新增列下方,和任務的錯誤同一個位置
  onChecklistError: (message: string | null) => void
  onUpdateRule?: (
    ruleId: number,
    patch: { excludeFromSummary?: boolean; listId?: number | null; tags?: string[] },
  ) => Promise<ApiError | null>
  onReminderChanged?: () => void
}

export default function TaskDetail({
  task,
  allTasks,
  tags,
  schedules,
  scheduleHandlers,
  today,
  lists,
  readOnly = false,
  onUpdate,
  onDelete,
  onSelect,
  onToggle,
  onCreate,
  onCreateMany,
  onSaveDate,
  tasksVersion,
  onChecklistError,
  onUpdateRule,
  onReminderChanged,
}: Props) {
  // 欄位錯誤集中放這一層:訊息畫在欄位下方的 .field 裡,四個欄位共用同一套。
  // 生命週期綁在掛載上:ThreeColumnLayout 用 key={task.id} 渲染這個元件,
  // 換任務就重新掛載,狀態自動回到 {},這裡不必再分辨錯誤屬於哪一筆
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  // 訊息元素的 id 不寫死,同一頁出現兩個右欄也不會撞
  const errorIdPrefix = useId()
  // 寫入排隊期間不停用刪除鈕,用 ref 擋掉連點重複送出
  const deletePendingRef = useRef(false)
  // 日期選單有兩個觸發鈕:截止日(A)與實例的規則摘要(B)。記住是哪一個打開的,關閉時焦點回到它。
  // 兩個觸發鈕在送出後都還在(建立規則後摘要列才出現,但 A 一直都在),焦點不會掉到 body
  const [dateMenuOpener, setDateMenuOpener] = useState<'date' | 'summary' | null>(null)
  const dateTriggerRef = useRef<HTMLButtonElement>(null)
  const summaryTriggerRef = useRef<HTMLButtonElement>(null)
  // 寫入排隊期間觸發鈕還在,可以再開一次再送一次;不停用按鈕,用 ref 擋掉第二次送出。完成後一律重設
  const dateSavePendingRef = useRef(false)
  const ruleExcludePendingRef = useRef(false)
  // 同一件事的 state 版本,給畫面用:寫入進行中時規則資料還是舊的(重抓還沒發生、版本還沒變),
  // 這段期間日期選單不能拿它組請求
  const [savingDate, setSavingDate] = useState(false)
  const ruleListPendingRef = useRef(false)
  // 實例的規則:摘要與日期選單的初始草稿共用。一般任務是 null
  const ruleSnapshot = useRecurrenceRule(task?.recurrenceRuleId ?? null, tasksVersion, onChecklistError)
  // 摘要:重抓中照舊顯示上一份結果,避免每次寫入都閃一下「載入中」
  const ruleState = ruleSnapshot?.state ?? null
  // 日期選單:從送出到規則重抓回來的整段期間都當成載入中,選單的重複草稿等新資料到了才建立,
  // 不拿過期的規則組請求(例如停止之後馬上打開,舊資料還說規則進行中)
  const dialogRuleState =
    savingDate || ruleSnapshot?.stale ? ({ status: 'loading' } as const) : ruleState

  if (task === undefined) {
    return <p className={styles.empty}>未選取任務</p>
  }

  const subtasks = subtasksOf(allTasks, task.id)
  const parent =
    task.parentTaskId === null ? undefined : allTasks.find((item) => item.id === task.parentTaskId)
  const taskTags = tagsOf(task, tags)
  const tagText = taskTags.map((tag) => `#${tag.name}`).join(' ')
  const listName =
    task.listId === null
      ? '收集箱'
      : (lists.lists.find((l) => l.id === task.listId)?.name ??
        lists.archived.find((l) => l.id === task.listId)?.name ??
        '收集箱')

  // 已歸檔清單的右欄唯讀呈現(decisions §6i)
  if (readOnly) {
    const level = priorityLevel(task.priority)
    return (
      <article className={styles.detail} data-task-id={task.id}>
        <div className={styles.field}>
          <span className={styles.fieldLabel}>標題</span>
          <p className={styles.readonlyValue}>{task.title}</p>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>描述</span>
          <p className={task.notes ? styles.readonlyNotes : styles.readonlyMuted}>
            {task.notes || '沒有描述'}
          </p>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel} id={`${errorIdPrefix}-readonly-checklist-label`}>
            檢查項目
          </span>
          <ReadOnlyChecklist
            taskId={task.id}
            labelId={`${errorIdPrefix}-readonly-checklist-label`}
            onError={onChecklistError}
          />
        </div>

        {parent !== undefined && (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>母任務</span>
            <p className={styles.readonlyValue}>{parent.title}</p>
          </div>
        )}

        {subtasks.length > 0 && (
          <div className={styles.field}>
            <span className={styles.fieldLabel} id={`${errorIdPrefix}-subtasks-label`}>
              子任務
            </span>
            <TaskSubtasks
              readOnly
              subtasks={subtasks}
              today={today}
              labelId={`${errorIdPrefix}-subtasks-label`}
            />
          </div>
        )}

        <div className={styles.field}>
          <span className={styles.fieldLabel}>清單</span>
          <p className={styles.readonlyValue}>{listName}</p>
        </div>

        {taskTags.length > 0 && (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>標籤</span>
            <p className={styles.readonlyValue}>{tagText}</p>
          </div>
        )}

        <div className={styles.field}>
          <span className={styles.fieldLabel}>截止日</span>
          <p className={task.dueDate !== null ? styles.readonlyValue : styles.readonlyMuted}>
            {task.dueDate !== null ? formatListDate(task.dueDate, today) : '無'}
          </p>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>優先級</span>
          <p className={level !== undefined ? styles.readonlyValue : styles.readonlyMuted}>
            {level?.label ?? '無'}
          </p>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>置頂</span>
          <p className={task.pinned ? styles.readonlyValue : styles.readonlyMuted}>
            {task.pinned ? '已置頂' : '未置頂'}
          </p>
        </div>
      </article>
    )
  }

  // 早退之後 task 一定存在;閉包裡用這個區域常數,型別才不會退回 undefined
  const taskId = task.id
  // 實例被「只改這一次」移到別天:截止日與原定日不同
  const occurrenceDate = task.occurrenceDate
  const moved = task.dueDate !== null && occurrenceDate !== null && task.dueDate !== occurrenceDate
  // 子任務、有子任務的任務暫時不能重複;重複實例不能有子任務(decisions §6g)
  const isSubtask = task.parentTaskId !== null
  const canRepeat = !isSubtask && subtasks.length === 0
  const newSubtask = (title: string): NewTask => ({ title, dueDate: null, priority: 0, parentTaskId: taskId })
  // 標籤跟著進行中的規則走(同清單);停止之後的實例當一般任務改。規則還在載入時先當成進行中
  const tagRuleId =
    task.recurrenceRuleId !== null && !(ruleState?.status === 'loaded' && ruleState.rule.endedAt !== null)
      ? task.recurrenceRuleId
      : null
  const errorId = (field: string) => `${errorIdPrefix}-${field}`

  // 每個欄位各自送一次 PATCH:欄位錯誤留在這一層,成功或泛用錯誤就清掉這個欄位的訊息
  // ruleId 有值時改的是重複規則(目前只有標籤)
  async function saveField(
    field: string,
    patch: TaskPatch,
    ruleId: number | null = null,
  ): Promise<ApiError | null> {
    const failure =
      ruleId !== null && onUpdateRule
        ? await onUpdateRule(ruleId, { tags: patch.tags })
        : await onUpdate(taskId, patch)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[field]
      if (failure?.kind === 'fields') {
        Object.assign(next, failure.fields)
      }
      return next
    })
    return failure
  }

  // 日期選單:日期被拒時欄位錯誤畫在截止日下方;規則的錯誤是泛用錯誤,顯示在中欄新增列下方
  async function saveDate(
    dueDate: string | null | undefined,
    recurrence: RecurrenceRequest | undefined,
  ): Promise<ApiError | null> {
    const failure = await onSaveDate(taskId, dueDate, recurrence)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next.dueDate
      delete next.schedules
      if (failure?.kind === 'fields') {
        Object.assign(next, failure.fields)
      }
      return next
    })
    return failure
  }

  // 還原到原定日:經同一條寫入佇列,只改截止日。還原後這個按鈕會卸載,
  // 先把焦點移到截止日觸發鈕,送出時記錄的焦點位置才會是右欄
  function restoreDate() {
    if (!moved || occurrenceDate === null || dateSavePendingRef.current) {
      return
    }
    dateTriggerRef.current?.focus()
    dateSavePendingRef.current = true
    setSavingDate(true)
    void saveDate(occurrenceDate, undefined).finally(() => {
      dateSavePendingRef.current = false
      setSavingDate(false)
    })
  }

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

  // 有錯誤才畫訊息;沒有錯誤時連元素都不存在,aria-describedby 也不會指過來
  function fieldError(field: string) {
    const code = fieldErrors[field]
    if (code === undefined) {
      return null
    }
    return (
      <p id={errorId(field)} className={styles.fieldError} role="alert">
        {fieldMessage(field, code)}
      </p>
    )
  }

  return (
    // data-task-id:任務離開視圖時,ThreeColumnLayout 靠它認出焦點原本在右欄的哪個任務
    <article className={styles.detail} data-task-id={task.id}>
      {parent !== undefined && (
        <div className={`${styles.field} ${styles.menuField}`}>
          <span className={styles.fieldLabel}>母任務</span>
          <div className={styles.parent}>
            <button type="button" className={styles.parentLink} onClick={() => onSelect(parent.id)}>
              {parent.title}
            </button>
            <button
              type="button"
              className={styles.restore}
              onClick={() => void saveField('parentTaskId', { parentTaskId: null })}
            >
              變成獨立任務
            </button>
          </div>
        </div>
      )}

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="task-title">
          標題
        </label>
        <TaskTitleField
          id="task-title"
          task={task}
          onSave={(title) => saveField('title', { title })}
          errorId={errorId('title')}
          invalid={fieldErrors.title !== undefined}
          onClearError={() => clearFieldError('title')}
        />
        {fieldError('title')}
      </div>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="task-notes">
          描述
        </label>
        {/* 純文字,不做 Markdown 渲染 */}
        <TaskNotesField
          id="task-notes"
          value={task.notes}
          onSave={(notes) => saveField('notes', { notes })}
          errorId={errorId('notes')}
          invalid={fieldErrors.notes !== undefined}
          onClearError={() => clearFieldError('notes')}
        />
        {fieldError('notes')}
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel} id={`${errorIdPrefix}-checklist-label`}>
          檢查項目
        </span>
        <TaskChecklist
          taskId={task.id}
          onError={onChecklistError}
          labelId={`${errorIdPrefix}-checklist-label`}
        />
      </div>

      {!isSubtask && task.recurrenceRuleId === null && (
        <div className={styles.field}>
          <span className={styles.fieldLabel} id={`${errorIdPrefix}-subtasks-label`}>
            子任務
          </span>
          <TaskSubtasks
            subtasks={subtasks}
            today={today}
            labelId={`${errorIdPrefix}-subtasks-label`}
            onSelect={onSelect}
            onToggle={onToggle}
            onCreate={(title) => onCreate(newSubtask(title))}
            onCreateMany={(titles) => onCreateMany(titles.map(newSubtask))}
          />
        </div>
      )}

      {/* 觸發鈕的字級比輸入框小一階;觸發鈕是 font: inherit,跟著這層走。
          標籤只是視覺用,觸發鈕自己的 aria-label 已經帶欄位名與目前值 */}
      <div className={`${styles.field} ${styles.menuField}`}>
        <span className={styles.fieldLabel}>截止日</span>
        <DueDateTrigger
          ref={dateTriggerRef}
          value={task.dueDate}
          showEmpty
          onClick={() => setDateMenuOpener('date')}
        />
        {/* 移動過的實例(只改這一次):顯示原定日與還原 */}
        {moved && (
          <div className={styles.moved}>
            <span>原定 {formatListDay(occurrenceDate)}</span>
            <button
              type="button"
              className={styles.restore}
              onClick={restoreDate}
              aria-label={`還原到原定的 ${formatListDay(occurrenceDate)}`}
            >
              還原
            </button>
          </div>
        )}
        {fieldError('dueDate')}
        {fieldError('schedules')}
      </div>

      {/* 重複實例這一輪不能排程(decisions §6c) */}
      {task.recurrenceRuleId === null && (
        <div className={styles.field}>
          <span className={styles.fieldLabel}>排程</span>
          <ScheduleEditor
            taskId={task.id}
            schedules={schedules}
            today={today}
            dueDate={task.dueDate}
            handlers={scheduleHandlers}
          />
        </div>
      )}

      <div className={`${styles.field} ${styles.menuField}`}>
        <span className={styles.fieldLabel}>優先級</span>
        <PriorityMenu
          value={task.priority}
          onSelect={(priority) => void saveField('priority', { priority })}
          showValue
        />
        {fieldError('priority')}
      </div>

      {/* 已完成的重複實例不提供「移到清單」(主線確認) */}
      {!(task.recurrenceRuleId !== null && task.completedAt !== null) && (
        <div className={`${styles.field} ${styles.menuField}`}>
          <span className={styles.fieldLabel}>清單</span>
          {isSubtask ? (
            <p className={styles.readonlyValue}>{listName}（跟著母任務）</p>
          ) : task.recurrenceRuleId !== null ? (
            <>
              <ListPickerDropdown
                value={task.listId}
                lists={lists}
                onSelect={(listId) => {
                  if (ruleListPendingRef.current || !onUpdateRule || task.recurrenceRuleId === null) {
                    return
                  }
                  ruleListPendingRef.current = true
                  void onUpdateRule(task.recurrenceRuleId, { listId }).finally(() => {
                    ruleListPendingRef.current = false
                  })
                }}
              />
              <p className={styles.readonlyMuted}>會套用到這個重複任務的所有未完成實例</p>
            </>
          ) : (
            <ListPickerDropdown
              value={task.listId}
              lists={lists}
              onSelect={(listId) => void saveField('listId', { listId })}
            />
          )}
          {fieldError('listId')}
        </div>
      )}

      <div className={`${styles.field} ${styles.menuField}`}>
        <span className={styles.fieldLabel} id={`${errorIdPrefix}-tags-label`}>
          標籤
        </span>
        {tagRuleId !== null && task.completedAt !== null ? (
          <p className={taskTags.length > 0 ? styles.readonlyValue : styles.readonlyMuted}>
            {tagText || '無'}
          </p>
        ) : (
          <TagEditor
            value={taskTags}
            allTags={tags}
            labelId={`${errorIdPrefix}-tags-label`}
            onSave={(names) => saveField('tags', { tags: names }, tagRuleId)}
          />
        )}
        {tagRuleId !== null && task.completedAt === null && (
          <p className={styles.readonlyMuted}>會套用到這個重複任務的所有未完成實例</p>
        )}
        {fieldError('tags')}
      </div>

      {/* 點選即存(同優先級)。置頂是全域的:在任何清單都固定在最上方的「置頂」區塊。
          任務還在視圖裡、只是換區塊,右欄不重新掛載,焦點留在這顆按鈕上 */}
      <div className={`${styles.field} ${styles.menuField}`}>
        <span className={styles.fieldLabel}>置頂</span>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={task.pinned}
          aria-label="置頂"
          onClick={() => void saveField('pinned', { pinned: !task.pinned })}
        >
          {task.pinned ? '已置頂' : '未置頂'}
        </button>
      </div>

      {/* 實例才有這一列:目前的規則摘要,點它開啟日期選單(重複設定在那裡改) */}
      {ruleState !== null && (
        <div className={`${styles.field} ${styles.menuField}`}>
          <span className={styles.fieldLabel}>重複</span>
          <RecurrenceSummary
            ref={summaryTriggerRef}
            state={ruleState}
            onClick={() => setDateMenuOpener('summary')}
          />
        </div>
      )}

      <div className={styles.field}>
        <span className={styles.fieldLabel}>提醒</span>
        <ReminderEditor
          key={
            task.recurrenceRuleId !== null
              ? `rule-${task.recurrenceRuleId}`
              : `task-${task.id}`
          }
          owner={
            task.recurrenceRuleId !== null
              ? { ruleId: task.recurrenceRuleId }
              : { taskId: task.id }
          }
          today={today}
          onError={onChecklistError}
          onChanged={onReminderChanged}
        />
      </div>

      <div className={`${styles.field} ${styles.menuField}`}>
        <span className={styles.fieldLabel}>每日摘要</span>
        {(() => {
          const isRecurring = task.recurrenceRuleId !== null
          const excluded =
            isRecurring && ruleState?.status === 'loaded'
              ? Boolean(ruleState.rule.excludeFromSummary)
              : Boolean(task.excludeFromSummary)
          return (
            <button
              type="button"
              className={styles.toggle}
              aria-pressed={excluded}
              aria-label="不進摘要"
              onClick={() => {
                if (isRecurring && task.recurrenceRuleId !== null) {
                  if (ruleExcludePendingRef.current || !onUpdateRule) {
                    return
                  }
                  ruleExcludePendingRef.current = true
                  void onUpdateRule(task.recurrenceRuleId, {
                    excludeFromSummary: !excluded,
                  }).finally(() => {
                    ruleExcludePendingRef.current = false
                  })
                } else {
                  void saveField('excludeFromSummary', {
                    excludeFromSummary: !excluded,
                  })
                }
              }}
            >
              {excluded ? '不進摘要' : '進摘要'}
            </button>
          )
        })()}
      </div>

      {/* 只在開啟時掛載:關閉即卸載,草稿跟著消失。已完成、是子任務或有子任務的任務不傳 recurrence,選單只有日期 */}
      {dateMenuOpener !== null && (
        <DueDateDialog
          dueDate={task.dueDate}
          today={today}
          recurrence={
            task.completedAt === null && canRepeat
              ? { rule: dialogRuleState, occurrenceDate: task.occurrenceDate }
              : undefined
          }
          // 對話框已經 close(),背景不再 inert,觸發鈕才聚焦得到。先移焦點再存:
          // 儲存時記錄的焦點位置才會是右欄,任務因此離開視圖時才找得到遞補列
          onClose={(result) => {
            const opener = dateMenuOpener === 'summary' ? summaryTriggerRef : dateTriggerRef
            setDateMenuOpener(null)
            opener.current?.focus()
            if (result === null || dateSavePendingRef.current) {
              return
            }
            // 內容沒變不送請求
            const dueDate = result.dueDate !== task.dueDate ? result.dueDate : undefined
            const recurrence = result.recurrence ?? undefined
            if (dueDate === undefined && recurrence === undefined) {
              return
            }
            dateSavePendingRef.current = true
            setSavingDate(true)
            void saveDate(dueDate, recurrence).finally(() => {
              dateSavePendingRef.current = false
              setSavingDate(false)
            })
          }}
        />
      )}

      {/* 刪除放在最底部,和編輯欄位隔開 */}
      <div className={styles.footer}>
        {/* 軟刪除移進垃圾桶,不跳確認也不顯示復原提示(decisions §6h) */}
        <button
          type="button"
          className={styles.delete}
          onClick={() => {
            if (deletePendingRef.current) {
              return
            }
            deletePendingRef.current = true
            void onDelete(task.id).finally(() => {
              deletePendingRef.current = false
            })
          }}
          aria-label={`刪除「${task.title}」`}
        >
          刪除
        </button>
      </div>
    </article>
  )
}
