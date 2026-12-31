'use client'

import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import CategoryColumn from './CategoryColumn'
import GoalDetail from './GoalDetail'
import GoalList from './GoalList'
import HabitBlock from './HabitBlock'
import HabitDetail from './HabitDetail'
import HabitList from './HabitList'
import ProjectDueSection from './ProjectDueSection'
import ProjectTodoDetail from './ProjectTodoDetail'
import ProjectTodoList from './ProjectTodoList'
import RemindersView from './RemindersView'
import ResizeHandle from './ResizeHandle'
import {
  GuardedPointerSensor,
  GuardedTouchSensor,
  sidebarFolderId,
  sidebarListId,
  type ActiveDrag,
  type SidebarDropTargetData,
} from './sidebarDnd'
import TaskDetail from './TaskDetail'
import TaskList from './TaskList'
import TrashDetail from './TrashDetail'
import TrashList from './TrashList'
import WeekView from './WeekView'
import styles from './ThreeColumnLayout.module.css'
import {
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  MIN_MIDDLE_WIDTH,
  applyDragWidth,
  clampDragWidth,
  parseStoredLayout,
  resolveLayout,
  type StoredLayout,
} from '@/modules/tasks/lib/layout'
import { useToday } from '@/modules/tasks/lib/useToday'
import {
  fieldMessage,
  folderMessage,
  generalMessage,
  goalMessage,
  habitCountMessage,
  habitMessage,
  listMessage,
  NETWORK_ERROR,
  projectTodoMessage,
  readApiError,
  scheduleMessage,
  tagMessage,
  trashMessage,
  type ApiError,
} from '@/modules/tasks/lib/errors'
import {
  LISTS_COLLAPSE_STORAGE_KEY,
  newTaskDefaults,
  parseSelection,
  parseStoredListsCollapse,
  resolveProjectSelection,
  resolveSelection,
  resolveTagSelection,
  selectionListKey,
  sidebarCounts,
  sidebarTree,
  type ListsResponse,
  type Selection,
} from '@/modules/tasks/lib/lists'
import {
  filterProjectTodosByScope,
  findProjectTodoByLine,
  resolveProjectTodoRef,
  type ProjectTodoDatedResponse,
  type ProjectTodoDetailResponse,
  type ProjectTodoDueItem,
  type ProjectTodoPatch,
  type ProjectTodoRef,
  type ProjectTodoSummary,
  type ProjectTodoWrite,
  type ProjectTodosListResponse,
} from '@/modules/tasks/lib/projectTodos'
import {
  flattenSidebar,
  planSidebarDrop,
  planTaskDrop,
  resolveSidebarHover,
  type SidebarDropPlan,
  type SidebarHover,
  type SidebarItemRef,
} from '@/modules/tasks/lib/sidebarDrop'
import type { Goal, GoalPatch } from '@/modules/tasks/lib/goals'
import { applyCounts } from '@/modules/tasks/lib/habitHistory'
import { countOf, stepCounts, stepDayCounts, type HabitItem, type HabitPatch, type PeriodCount } from '@/modules/tasks/lib/habitView'
import {
  arrangeTasks,
  settingsFor,
  type StoredViewSettings,
  type ViewSettings,
} from '@/modules/tasks/lib/listView'
import type { RecurrenceRequest } from '@/modules/tasks/lib/recurrenceDraft'
import type { RecurrenceRuleView } from '@/modules/tasks/lib/recurrence'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type UpcomingNotificationItem,
} from '@/modules/tasks/lib/reminders'
import { DEFAULT_VIEW, earliestIncomplete, filterTasks, VIEWS, type ViewId } from '@/modules/tasks/lib/views'
import { findSelectable } from '@/modules/tasks/lib/subtasks'
import { addDays } from '@/modules/tasks/lib/date'
import { parseWeek, type Schedule, type ScheduleHandlers } from '@/modules/tasks/lib/schedule'
import type { Tag } from '@/modules/tasks/lib/tags'
import type { NewTask, Task, TaskPatch } from '@/modules/tasks/lib/tasks'

// 泛用錯誤才有整段訊息可顯示;欄位錯誤由出錯的欄位自己畫在下面
function toGeneralMessage(failure: ApiError): string | null {
  return failure.kind === 'general' ? generalMessage(failure.code) : null
}

// 習慣的一般寫入失敗;欄位錯誤由右欄的欄位自己畫
function toScheduleMessage(failure: ApiError): string | null {
  return failure.kind === 'general' ? scheduleMessage(failure.code) : null
}

function toGoalMessage(failure: ApiError): string | null {
  return failure.kind === 'general' ? goalMessage(failure.code) : null
}

function toHabitMessage(failure: ApiError): string | null {
  return failure.kind === 'general' ? habitMessage(failure.code) : null
}

// 垃圾桶寫入失敗(還原、永久刪除、清空)
function toTrashMessage(failure: ApiError): string | null {
  return failure.kind === 'general' ? trashMessage(failure.code) : null
}

// 網址上的值(task、habit)是使用者可以亂打的字串;不是正整數就當作沒選取
function parseSelectedId(raw: string | null): number | null {
  if (raw === null) {
    return null
  }
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

// 規則的三個端點:新建、修改、停止
function recurrenceRequest(taskId: number, request: RecurrenceRequest): Promise<Response> {
  switch (request.kind) {
    case 'create':
      return fetch(`/api/tasks/tasks/${taskId}/recurrence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.spec),
      })
    case 'update':
      return fetch(`/api/tasks/recurrence-rules/${request.ruleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.changes),
      })
    case 'stop':
      return fetch(`/api/tasks/recurrence-rules/${request.ruleId}/stop`, { method: 'POST' })
  }
}

// 寫入時焦點所在的任務。control:焦點在中欄勾選框、中欄的列(勾選框以外),或右欄(含確認彈窗)
type FocusSnapshot = { id: number; index: number; control: 'checkbox' | 'row' | 'detail' }

// 中欄目前畫出來的列,依畫面順序;DOM 就是「目前視圖的清單」,不必另外重算篩選
function taskRows(column: HTMLElement): HTMLElement[] {
  return Array.from(column.querySelectorAll<HTMLElement>('li[data-task-id]'))
}

// 任務列(li)與右欄(article)都標了 data-task-id;焦點不在任何任務底下就不記
function captureFocus(column: HTMLElement | null): FocusSnapshot | null {
  const active = document.activeElement
  if (column === null || !(active instanceof HTMLElement)) {
    return null
  }
  const owner = active.closest<HTMLElement>('[data-task-id]')
  if (owner === null) {
    return null
  }
  const id = Number(owner.dataset.taskId)
  const index = taskRows(column).findIndex((row) => row.dataset.taskId === String(id))
  if (index === -1) {
    return null
  }
  let control: FocusSnapshot['control'] = 'detail'
  if (column.contains(active)) {
    control = active.closest('[data-task-control="checkbox"]') === null ? 'row' : 'checkbox'
  }
  return { id, index, control }
}

// 任務從目前視圖消失(刪除、勾完成、改欄位被篩掉)時,焦點移到遞補上來的那一列:
// 下一列,沒有就上一列;清單空了落中欄容器。原本在勾選框就落到遞補列的勾選框,鍵盤可以連續勾。
// 只在焦點已經掉到 body 時才動:排隊期間使用者把焦點移到別處的話不搶(同 TaskChecklist)。
// 記索引不記「下一筆的 id」:同一個索引就是消失後遞補到同一個位置的那一筆
function restoreFocus(column: HTMLElement, snapshot: FocusSnapshot) {
  const rows = taskRows(column)
  if (rows.some((row) => row.dataset.taskId === String(snapshot.id))) {
    return
  }
  const active = document.activeElement
  if (active !== null && active !== document.body) {
    return
  }
  if (rows.length === 0) {
    column.focus()
    return
  }
  const row = rows[Math.min(snapshot.index, rows.length - 1)]
  const control = snapshot.control === 'checkbox' ? 'checkbox' : 'row'
  const target = row.querySelector<HTMLElement>(`[data-task-control="${control}"]`)
  ;(target ?? column).focus()
}

// 習慣視圖中欄的列,依畫面順序(進行中在前、已停止在後)
function habitRows(column: HTMLElement): HTMLElement[] {
  return Array.from(column.querySelectorAll<HTMLElement>('li[data-habit-id]'))
}

function goalRows(column: HTMLElement): HTMLElement[] {
  return Array.from(column.querySelectorAll<HTMLElement>('li[data-goal-id]'))
}

// 刪除習慣或目標後焦點落到遞補的列:同一個索引(下一列),沒有就上一列,清單空了落中欄容器。
// 同任務的規則(decisions §5);只在焦點已經掉到 body 時才動
function restoreRowFocus(column: HTMLElement, rows: HTMLElement[], index: number) {
  const active = document.activeElement
  if (active !== null && active !== document.body) {
    return
  }
  if (rows.length === 0) {
    column.focus()
    return
  }
  const row = rows[Math.min(index, rows.length - 1)]
  ;(row.querySelector<HTMLElement>('button') ?? column).focus()
}

// 樂觀覆寫值套到習慣上:本週期的筆數與由它推出的進度。streak 等伺服器重算,不在這裡猜
function withOverride(habit: HabitItem, override: PeriodCount[] | undefined, today: string): HabitItem {
  if (override === undefined) {
    return habit
  }
  const count = countOf(override)
  return {
    ...habit,
    periodCounts: override,
    week: applyCounts(habit.week, override, habit.periodStart, today),
    progress: { ...habit.progress, count, achieved: habit.target === null ? null : count >= habit.target },
  }
}

export default function ThreeColumnLayout() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [tasks, setTasks] = useState<Task[]>([])
  // 跟著任務一起重抓:右欄加標籤時伺服器可能順便建立新標籤
  const [tags, setTags] = useState<Tag[]>([])
  // 每次重抓任務清單就加一。右欄的規則跟著它重抓:停止、修改規則時任務本身的欄位不變,
  // 只靠 tasks 的內容看不出規則變了
  const [tasksVersion, setTasksVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  // 各清單存過的分組與排序(伺服器的資料整份替換);沒存過的清單用預設值。
  // 載入完成前不畫清單:先用預設順序畫、設定到了再重排,列會跳一次
  const [viewSettings, setViewSettings] = useState<StoredViewSettings[]>([])
  const [viewSettingsLoading, setViewSettingsLoading] = useState(true)
  const [lists, setLists] = useState<ListsResponse>({ folders: [], lists: [], archived: [] })
  const [listsLoading, setListsLoading] = useState(true)
  const deletedListRedirectRef = useRef<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 寫入排隊:每個動作等前一個(含重抓)結束才開始,所以不必停用任何控制項。
  // 有焦點的元素被停用時瀏覽器會把焦點移到 body;停用也會吞掉寫入期間的點擊。
  // 例:標題編輯中直接點中欄勾選框,失焦觸發的儲存先排進去,勾選排在它後面,兩個都會執行
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const pendingWritesRef = useRef(0)
  // 任務消失後要把焦點放回來的容器(清單空了的落點);tabIndex={-1} 見下方
  const tasksColumnRef = useRef<HTMLElement>(null)
  // 規則寫入(修改、停止)會刪掉今天之後未完成的實例並重生成新 id(R1 的邊界),
  // 選中的正是其中之一時它會消失。寫入期間先不判斷選取;結束後第一次判斷時,
  // 不見的若是剛才寫入規則的那個任務,改選這條規則最早的未完成實例
  const [ruleWritePending, setRuleWritePending] = useState(false)
  const lastRuleWriteRef = useRef<{ taskId: number; ruleId: number } | null>(null)

  // 習慣:伺服器的資料整份替換(同任務)。habitsRef 是同一份的同步複本,計數在事件處理中讀它
  const [habits, setHabits] = useState<HabitItem[]>([])
  const habitsRef = useRef<HabitItem[]>([])
  const [habitsLoading, setHabitsLoading] = useState(true)
  // 習慣計數的樂觀覆寫值(全 app 第二個樂觀更新,decisions §4):習慣 id → 本週期的筆數。
  // ref 同步更新,連按時每一下都讀到上一下的結果;state 是給畫面用的複本。
  // 這個習慣排隊中的 PUT 全部送完、重抓回來後才清掉,中途的重抓不會讓數字倒退
  const countOverridesRef = useRef(new Map<number, PeriodCount[]>())
  const [countOverrides, setCountOverrides] = useState<ReadonlyMap<number, PeriodCount[]>>(new Map())
  const pendingCountsRef = useRef(new Map<number, number>())

  // 目標:伺服器的資料整份替換(同任務)。進入目標視圖才抓
  const [goals, setGoals] = useState<Goal[]>([])
  const [goalsLoading, setGoalsLoading] = useState(true)

  // 排程:分別記住是哪一週、哪個任務的資料,切換後對不上就當成還沒載入
  const [weekSchedules, setWeekSchedules] = useState<{ weekStart: string; items: Schedule[] } | null>(null)
  const [unscheduledIds, setUnscheduledIds] = useState<number[]>([])
  const [taskSchedules, setTaskSchedules] = useState<{ taskId: number; items: Schedule[] } | null>(null)

  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(
    DEFAULT_NOTIFICATION_SETTINGS,
  )
  const [upcomingNotifications, setUpcomingNotifications] = useState<UpcomingNotificationItem[]>([])
  const [recurrenceRules, setRecurrenceRules] = useState<RecurrenceRuleView[]>([])
  const [remindersLoading, setRemindersLoading] = useState(true)

  const [projectTodosConfigured, setProjectTodosConfigured] = useState(false)
  const [projectTodos, setProjectTodos] = useState<ProjectTodoSummary[]>([])
  const [projectTodosLoading, setProjectTodosLoading] = useState(true)
  const [projectDetail, setProjectDetail] = useState<ProjectTodoDetailResponse | null>(null)
  const [projectSyncing, setProjectSyncing] = useState(false)
  const [datedProjectTodos, setDatedProjectTodos] = useState<ProjectTodoDueItem[]>([])
  // 佇列裡還沒送完時,先完成的寫回結果;後面的動作靠它換成最新的行內容
  const projectWritesRef = useRef<{ projectId: string; write: ProjectTodoWrite }[]>([])
  const removedProjectRedirectRef = useRef<string | null>(null)

  const today = useToday()
  const rawSelection = parseSelection(searchParams)
  const listResolvedSelection = listsLoading ? rawSelection : resolveSelection(rawSelection, lists)
  const tagResolvedSelection = loading
    ? listResolvedSelection
    : resolveTagSelection(listResolvedSelection, tags)
  const selection = projectTodosLoading
    ? tagResolvedSelection
    : resolveProjectSelection(tagResolvedSelection, projectTodos, projectTodosConfigured)
  const view = selection.kind === 'view' ? selection.view : null
  const activeProjectId = selection.kind === 'project' ? selection.projectId : null

  const [projectDetailLoading, setProjectDetailLoading] = useState(activeProjectId !== null)
  const [lastProjectId, setLastProjectId] = useState<string | null>(activeProjectId)
  if (activeProjectId !== lastProjectId) {
    setLastProjectId(activeProjectId)
    setProjectDetailLoading(activeProjectId !== null)
  }

  const selectedList =
    selection.kind === 'list'
      ? (lists.lists.find((l) => l.id === selection.listId) ??
        lists.archived.find((l) => l.id === selection.listId))
      : undefined
  const selectedTag =
    selection.kind === 'tag' ? tags.find((tag) => tag.id === selection.tagId) : undefined
  const isArchivedList = selectedList?.archivedAt != null
  const archivedListIds = new Set(lists.archived.map((l) => l.id))
  const selectionKey =
    selection.kind === 'list'
      ? `list:${selection.listId}`
      : selection.kind === 'project'
        ? `project:${selection.projectId}`
        : selection.kind === 'tag'
          ? `tag:${selection.tagId}`
          : selection.view
  const taskListTitle =
    selection.kind === 'list'
      ? (selectedList?.name ?? '')
      : selection.kind === 'project'
        ? ''
        : selection.kind === 'tag'
          ? `#${selectedTag?.name ?? ''}`
          : (VIEWS.find((item) => item.id === selection.view)?.label ?? '')
  // 在標籤視圖新增的任務帶著這個標籤
  const newTaskDefaultValues = {
    ...newTaskDefaults(selection, today),
    tags: selectedTag === undefined ? undefined : [selectedTag.name],
  }
  const sidebarCountMap = sidebarCounts(tasks, lists, today, tags)
  if (projectTodosConfigured) {
    for (const scope of ['today', 'next7'] as const) {
      const count = filterProjectTodosByScope(datedProjectTodos, scope, today).length
      if (count > 0) {
        sidebarCountMap.set(scope, (sidebarCountMap.get(scope) ?? 0) + count)
      }
    }
  }
  const activeRuleIds = new Set(recurrenceRules.map((rule) => rule.id))

  // 垃圾桶清單:進入 trash 視圖才抓取,不與一般任務混在同一個 state。
  // inTrashView 記上一次渲染是否在垃圾桶視圖:只在跨進或離開 trash 那一次同步更新 trashLoading,
  // 同一視圖內重繪不會觸發額外 render;切進 trash 當下立即設 true,避免載入前網址清理 effect 誤清 ?task=
  const [trashedTasks, setTrashedTasks] = useState<Task[]>([])
  const [trashLoading, setTrashLoading] = useState(view === 'trash')
  const [inTrashView, setInTrashView] = useState(view === 'trash')
  if (view === 'trash' && !inTrashView) {
    setInTrashView(true)
    setTrashLoading(true)
  } else if (view !== 'trash' && inTrashView) {
    setInTrashView(false)
    setTrashLoading(false)
  }

  // 篩選在前端做,GET /api/tasks/tasks 照舊拿全部。重複實例每條規則只剩一個代表,
  // 非代表的實例不在 visibleTasks 裡,所以也選不到(網址上的 task 會被下面的 effect 清掉)
  const scope =
    selection.kind === 'list'
      ? { listId: selection.listId }
      : selection.kind === 'project'
        ? 'open'
        : selection.kind === 'tag'
          ? { tagId: selection.tagId }
          : selection.view
  const { tasks: visibleTasks, overdueCounts } = filterTasks(tasks, scope, today, archivedListIds)

  // 分組、排序、置頂只決定畫面上的區塊與順序,不改變「看得到哪些任務」;選取仍從 visibleTasks 找
  const listKey = selectionListKey(selection)
  const settings = listKey === null ? null : settingsFor(viewSettings, listKey)
  // 設定還沒載入時先不排:TaskList 這時畫骨架,設定到了才第一次畫出清單(首次出現不播過場)
  const sections =
    settings === null || viewSettingsLoading || listsLoading
      ? []
      : arrangeTasks(visibleTasks, settings, today)

  const selectedId = parseSelectedId(searchParams.get('task'))
  // 從看得到的那些(與它們的母任務、子任務)裡面找:選取的任務被檢視濾掉時,下面的 effect 會清掉 task 參數
  const selectedTask =
    view === 'trash'
      ? trashedTasks.find((task) => task.id === selectedId)
      : view === 'schedule'
        ? // 時間軸上有已完成的任務與重複實例,都要能選
          tasks.find((task) => task.id === selectedId)
        : findSelectable(tasks, visibleTasks, selectedId)

  // 排程視圖的週:?week=YYYY-MM-DD(那一週的任何一天);沒有就是這一週
  const weekStart = parseWeek(searchParams.get('week'), today)
  const scheduleTaskId =
    view !== 'trash' && selectedTask?.recurrenceRuleId === null ? selectedTask.id : null

  const displayHabits = habits.map((habit) => withOverride(habit, countOverrides.get(habit.id), today))
  // 習慣視圖的選取:?view=habits&habit=ID。其他視圖不讀這個參數
  const selectedHabitId = parseSelectedId(searchParams.get('habit'))
  const selectedHabit =
    view === 'habits' ? displayHabits.find((habit) => habit.id === selectedHabitId) : undefined

  // 目標視圖的選取:?view=goals&goal=ID,規則同習慣
  const selectedGoalId = parseSelectedId(searchParams.get('goal'))
  const selectedGoal =
    view === 'goals' ? goals.find((goal) => goal.id === selectedGoalId) : undefined

  // 專案待辦的選取:?view=project&project=<id>&line=<line>
  const selectedProjectLine =
    selection.kind === 'project' ? parseSelectedId(searchParams.get('line')) : null
  const activeProjectDetail =
    selection.kind === 'project' && projectDetail?.project.id === selection.projectId
      ? projectDetail
      : null
  const selectedProjectItem =
    activeProjectDetail !== null && selectedProjectLine !== null
      ? findProjectTodoByLine(activeProjectDetail.groups, selectedProjectLine)
      : null

  // 選取狀態只存在網址裡,不放元件 state;複製既有參數,之後加的 view 才不會被洗掉
  const replaceParams = useCallback(
    (mutateParams: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams)
      mutateParams(params)
      const query = params.toString()
      router.replace(query === '' ? pathname : `${pathname}?${query}`, { scroll: false })
    },
    [pathname, router, searchParams],
  )

  const handleSelect = useCallback(
    (id: number) => replaceParams((params) => params.set('task', String(id))),
    [replaceParams],
  )

  const handleSelectHabit = useCallback(
    (id: number) => replaceParams((params) => params.set('habit', String(id))),
    [replaceParams],
  )

  const handleSelectWeek = useCallback(
    (next: string | null) =>
      replaceParams((params) => {
        if (next === null) {
          params.delete('week')
        } else {
          params.set('week', next)
        }
      }),
    [replaceParams],
  )

  const handleSelectGoal = useCallback(
    (id: number) => replaceParams((params) => params.set('goal', String(id))),
    [replaceParams],
  )

  const handleSelectProjectLine = useCallback(
    (line: number) => replaceParams((params) => params.set('line', String(line))),
    [replaceParams],
  )

  const handleOpenProjectDueItem = useCallback(
    (projectId: string, line: number) =>
      replaceParams((params) => {
        params.set('view', 'project')
        params.set('project', projectId)
        params.set('line', String(line))
        params.delete('list')
        params.delete('tag')
        params.delete('task')
        params.delete('habit')
      }),
    [replaceParams],
  )

  const handleSelectSelection = useCallback(
    (next: Selection) =>
      replaceParams((params) => {
        params.delete('tag')
        params.delete('week')
        if (next.kind === 'tag') {
          params.set('view', 'tag')
          params.set('tag', String(next.tagId))
          params.delete('list')
          params.delete('project')
          params.delete('line')
        } else if (next.kind === 'list') {
          params.set('view', 'list')
          params.set('list', String(next.listId))
          params.delete('project')
          params.delete('line')
        } else if (next.kind === 'project') {
          params.set('view', 'project')
          params.set('project', next.projectId)
          params.delete('list')
          params.delete('task')
          params.delete('habit')
          params.delete('line')
        } else {
          params.set('view', next.view)
          params.delete('list')
          params.delete('project')
          params.delete('line')
        }
      }),
    [replaceParams],
  )

  // 版面欄寬與收合：第一次 render 一律用預設展開，避免 SSR 與 localStorage 不一致
  const layoutRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const [storedLayout, setStoredLayout] = useState<StoredLayout>(DEFAULT_LAYOUT)
  const dragRef = useRef<{
    side: 'left' | 'right'
    startX: number
    startWidth: number
    currentWidth: number
  } | null>(null)

  useEffect(() => {
    try {
      // 外部儲存在掛載後同步一次，之後由使用者切換。刻意在 effect 裡讀：伺服器端沒有這個值，
      // render 時讀會 hydration 不一致；這裡多一次 render 是預期的
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStoredLayout(parseStoredLayout(window.localStorage.getItem(LAYOUT_STORAGE_KEY)))
    } catch {
      // 無痕模式或封鎖網站資料時讀不到：維持預設
    }
  }, [])

  useEffect(() => {
    const el = layoutRef.current
    if (el === null) {
      return
    }
    const updateWidth = () => {
      setContainerWidth(el.clientWidth)
    }
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [])

  const effective = resolveLayout(containerWidth, storedLayout)

  const persistLayout = useCallback((next: StoredLayout) => {
    setStoredLayout(next)
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 存不了就只在這次瀏覽有效
    }
  }, [])

  const handleToggleLeft = useCallback(() => {
    if (effective.autoLeftCollapsed) {
      return
    }
    persistLayout({ ...storedLayout, leftCollapsed: !effective.leftCollapsed })
  }, [effective.autoLeftCollapsed, effective.leftCollapsed, persistLayout, storedLayout])

  const handleToggleRight = useCallback(() => {
    if (effective.autoRightCollapsed) {
      return
    }
    persistLayout({ ...storedLayout, rightCollapsed: !effective.rightCollapsed })
  }, [effective.autoRightCollapsed, effective.rightCollapsed, persistLayout, storedLayout])

  const handleResizeStart = useCallback(
    (side: 'left' | 'right', clientX: number) => {
      const startWidth = side === 'left' ? effective.leftWidth : effective.rightWidth
      dragRef.current = { side, startX: clientX, startWidth, currentWidth: startWidth }
      layoutRef.current?.setAttribute('data-resizing', 'true')
    },
    [effective.leftWidth, effective.rightWidth],
  )

  const handleResizeMove = useCallback(
    (side: 'left' | 'right', clientX: number) => {
      const drag = dragRef.current
      const el = layoutRef.current
      if (drag === null || el === null) {
        return
      }
      const delta = clientX - drag.startX
      const raw = side === 'left' ? drag.startWidth + delta : drag.startWidth - delta
      const total = containerWidth ?? el.clientWidth
      const otherWidth = side === 'left' ? effective.rightWidth : effective.leftWidth
      const otherCollapsed = side === 'left' ? effective.rightCollapsed : effective.leftCollapsed
      const clamped = clampDragWidth(side, raw, total, otherWidth, otherCollapsed)
      drag.currentWidth = clamped
      // 拖拉中只寫 --*-width-drag:--*-width 歸 React 的 style prop 管,直接改它的話,
      // 放開後算出的值跟上次 render 相同時 React 不會更新 DOM,畫面會停在拖拉中的值
      el.style.setProperty(side === 'left' ? '--left-width-drag' : '--right-width-drag', `${clamped}px`)
    },
    [containerWidth, effective.leftCollapsed, effective.leftWidth, effective.rightCollapsed, effective.rightWidth],
  )

  const handleResizeEnd = useCallback(
    (side: 'left' | 'right', clientX: number) => {
      const drag = dragRef.current
      const el = layoutRef.current
      if (drag === null) {
        return
      }
      if (el !== null) {
        const delta = clientX - drag.startX
        const raw = side === 'left' ? drag.startWidth + delta : drag.startWidth - delta
        const total = containerWidth ?? el.clientWidth
        const otherWidth = side === 'left' ? effective.rightWidth : effective.leftWidth
        const otherCollapsed = side === 'left' ? effective.rightCollapsed : effective.leftCollapsed
        drag.currentWidth = clampDragWidth(side, raw, total, otherWidth, otherCollapsed)
        el.removeAttribute('data-resizing')
        el.style.removeProperty(side === 'left' ? '--left-width-drag' : '--right-width-drag')
      }
      const finalWidth = drag.currentWidth
      dragRef.current = null
      persistLayout(applyDragWidth(storedLayout, effective, side, finalWidth))
    },
    [containerWidth, effective, persistLayout, storedLayout],
  )

  const handleCloseDrawer = useCallback(() => {
    if (selection.kind === 'project') {
      const targetLine = selectedProjectLine
      replaceParams((params) => params.delete('line'))
      if (targetLine !== null) {
        tasksColumnRef.current
          ?.querySelector<HTMLElement>(
            `[data-project-line="${targetLine}"] [data-task-control="row"]`,
          )
          ?.focus()
      }
      return
    }
    if (view === 'habits') {
      const targetId = selectedHabitId
      replaceParams((params) => params.delete('habit'))
      if (targetId !== null) {
        tasksColumnRef.current
          ?.querySelector<HTMLElement>(`li[data-habit-id="${targetId}"] [data-habit-control="row"]`)
          ?.focus()
      }
      return
    }
    if (view === 'goals') {
      replaceParams((params) => params.delete('goal'))
      if (selectedGoalId !== null) {
        tasksColumnRef.current
          ?.querySelector<HTMLElement>(`li[data-goal-id="${selectedGoalId}"] button`)
          ?.focus()
      }
      return
    }
    const targetId = selectedId
    replaceParams((params) => params.delete('task'))
    if (view === 'schedule') {
      tasksColumnRef.current?.focus()
      return
    }
    if (targetId !== null) {
      tasksColumnRef.current
        ?.querySelector<HTMLElement>(`li[data-task-id="${targetId}"] [data-task-control="row"]`)
        ?.focus()
    }
  }, [replaceParams, selectedGoalId, selectedHabitId, selectedId, selectedProjectLine, selection.kind, view])

  const refetchRules = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/recurrence-rules')
    if (!response.ok) {
      return await readApiError(response)
    }
    setRecurrenceRules((await response.json()) as RecurrenceRuleView[])
    return null
  }, [])

  const refetchNotificationSettings = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/notification-settings')
    if (!response.ok) {
      return await readApiError(response)
    }
    setNotificationSettings((await response.json()) as NotificationSettings)
    return null
  }, [])

  const refetchUpcomingNotifications = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/upcoming-notifications')
    if (!response.ok) {
      return await readApiError(response)
    }
    setUpcomingNotifications((await response.json()) as UpcomingNotificationItem[])
    return null
  }, [])

  // 回傳 null 代表成功;失敗的形狀和寫入共用同一個 ApiError。
  // flushSync:回傳時新清單已經 commit 到 DOM,呼叫端接著就能依畫面上的列移焦點。
  // 這時右欄若已換成空狀態,確認彈窗連同 <dialog> 一起卸載、背景 inert 已解除,focus() 才有效
  const refetch = useCallback(async (): Promise<ApiError | null> => {
    const [response, tagsResponse] = await Promise.all([
      fetch('/api/tasks/tasks'),
      fetch('/api/tasks/tags'),
    ])
    if (!response.ok || !tagsResponse.ok) {
      return await readApiError(response.ok ? tagsResponse : response)
    }
    const next = (await response.json()) as Task[]
    const nextTags = (await tagsResponse.json()) as Tag[]
    flushSync(() => {
      setTags(nextTags)
      setTasks(next)
      setTasksVersion((version) => version + 1)
    })
    void refetchRules()
    void refetchUpcomingNotifications()
    return null
  }, [refetchRules, refetchUpcomingNotifications])

  const refetchTrash = useCallback(
    async (signal?: AbortSignal): Promise<ApiError | null> => {
      const response = await fetch('/api/tasks/trash', { signal })
      if (!response.ok) {
        return await readApiError(response)
      }
      const next = (await response.json()) as Task[]
      flushSync(() => {
        setTrashedTasks(next)
      })
      return null
    },
    [setTrashedTasks],
  )

  const refetchLists = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/lists')
    if (!response.ok) {
      return await readApiError(response)
    }
    const next = (await response.json()) as ListsResponse
    flushSync(() => {
      setLists(next)
    })
    return null
  }, [])

  const refetchProjectTodos = useCallback(
    async (signal?: AbortSignal): Promise<ApiError | null> => {
      const response = await fetch('/api/tasks/project-todos', { signal })
      if (!response.ok) {
        return await readApiError(response)
      }
      const next = (await response.json()) as ProjectTodosListResponse
      setProjectTodosConfigured(next.configured)
      setProjectTodos(next.projects)
      return null
    },
    [],
  )

  const refetchProjectDetail = useCallback(
    async (projectId: string, signal?: AbortSignal): Promise<ApiError | null> => {
      const response = await fetch(`/api/tasks/project-todos/${projectId}`, { signal })
      if (!response.ok) {
        return await readApiError(response)
      }
      const next = (await response.json()) as ProjectTodoDetailResponse
      setProjectDetail(next)
      return null
    },
    [],
  )

  const refetchDatedProjectTodos = useCallback(
    async (signal?: AbortSignal): Promise<ApiError | null> => {
      const response = await fetch('/api/tasks/project-todos/dated', { signal })
      if (!response.ok) {
        return await readApiError(response)
      }
      const next = (await response.json()) as ProjectTodoDatedResponse
      setDatedProjectTodos(next.items)
      return null
    },
    [],
  )

  useEffect(() => {
    void (async () => {
      try {
        const failure = await refetchProjectTodos()
        if (failure !== null) {
          setError(
            failure.kind === 'general'
              ? projectTodoMessage(failure.code)
              : generalMessage('VALIDATION_FAILED'),
          )
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setProjectTodosLoading(false)
      }
    })()
  }, [refetchProjectTodos])

  // 網址指到不存在的專案或未設定專案待辦時回到預設視圖
  useEffect(() => {
    if (rawSelection.kind !== 'project') {
      removedProjectRedirectRef.current = null
      return
    }
    if (projectTodosLoading || selection.kind !== 'view') {
      return
    }
    if (removedProjectRedirectRef.current === rawSelection.projectId) {
      return
    }
    replaceParams((params) => {
      params.set('view', selection.view)
      params.delete('project')
      params.delete('line')
    })
  }, [projectTodosLoading, rawSelection, replaceParams, selection])

  // 進入或切換專案清單時抓單一專案詳情，並一併重抓左欄計數與警告狀態
  useEffect(() => {
    if (activeProjectId === null) {
      return
    }
    const controller = new AbortController()
    void (async () => {
      try {
        const [detailFailure, listFailure] = await Promise.all([
          refetchProjectDetail(activeProjectId, controller.signal),
          refetchProjectTodos(controller.signal),
        ])
        if (!controller.signal.aborted) {
          const failure = detailFailure ?? listFailure
          setError(
            failure === null
              ? null
              : failure.kind === 'general'
                ? projectTodoMessage(failure.code)
                : generalMessage('VALIDATION_FAILED'),
          )
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(generalMessage('NETWORK'))
        }
      } finally {
        if (!controller.signal.aborted) {
          setProjectDetailLoading(false)
        }
      }
    })()
    return () => {
      controller.abort()
    }
  }, [activeProjectId, refetchProjectDetail, refetchProjectTodos])

  // 同步後若行號找不到對應項目，從網址移除 line 讓右欄回到空狀態
  useEffect(() => {
    if (
      activeProjectId === null ||
      projectDetailLoading ||
      activeProjectDetail === null ||
      selectedProjectLine === null ||
      selectedProjectItem !== null
    ) {
      return
    }
    replaceParams((params) => params.delete('line'))
  }, [
    activeProjectDetail,
    activeProjectId,
    projectDetailLoading,
    replaceParams,
    selectedProjectItem,
    selectedProjectLine,
  ])

  // 已設定專案待辦時抓取有截止日的專案項目(今天 / 未來 7 天的「專案」組與左欄筆數);切換視圖時重抓
  useEffect(() => {
    if (!projectTodosConfigured) {
      return
    }
    const controller = new AbortController()
    void (async () => {
      try {
        const failure = await refetchDatedProjectTodos(controller.signal)
        if (!controller.signal.aborted && failure !== null) {
          setError(
            failure.kind === 'general'
              ? projectTodoMessage(failure.code)
              : generalMessage('VALIDATION_FAILED'),
          )
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(generalMessage('NETWORK'))
        }
      }
    })()
    return () => {
      controller.abort()
    }
  }, [projectTodosConfigured, refetchDatedProjectTodos, view])

  useEffect(() => {
    void (async () => {
      try {
        const failure = await refetchLists()
        if (failure !== null) {
          setError(toGeneralMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setListsLoading(false)
      }
    })()
  }, [refetchLists])

  // 網址指到不存在的自訂清單時回到預設視圖(decisions §6i);刪除目前清單時已切往收集箱,不重複覆寫
  useEffect(() => {
    if (rawSelection.kind !== 'list') {
      deletedListRedirectRef.current = null
      return
    }
    if (listsLoading || selection.kind !== 'view') {
      return
    }
    if (deletedListRedirectRef.current === rawSelection.listId) {
      return
    }
    replaceParams((params) => {
      params.set('view', selection.view)
      params.delete('list')
      params.delete('task')
    })
  }, [listsLoading, rawSelection, replaceParams, selection])

  // 網址指到不存在的標籤(剛刪除、手打的 id)時,網址跟著回到預設視圖
  useEffect(() => {
    if (rawSelection.kind !== 'tag' || loading || error !== null || selection.kind !== 'view') {
      return
    }
    replaceParams((params) => {
      params.set('view', selection.view)
      params.delete('tag')
      params.delete('task')
    })
  }, [error, loading, rawSelection, replaceParams, selection])

  const refetchViewSettings = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/list-views')
    if (!response.ok) {
      return await readApiError(response)
    }
    setViewSettings((await response.json()) as StoredViewSettings[])
    return null
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const failure = await refetchViewSettings()
        if (failure !== null) {
          setError(toGeneralMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        // 失敗也放行:清單照預設的分組與排序畫,不因為設定讀不到就整欄空白
        setViewSettingsLoading(false)
      }
    })()
  }, [refetchViewSettings])

  const refetchHabits = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/habits')
    if (!response.ok) {
      return await readApiError(response)
    }
    const next = (await response.json()) as HabitItem[]
    habitsRef.current = next
    flushSync(() => setHabits(next))
    void refetchUpcomingNotifications()
    return null
  }, [refetchUpcomingNotifications])

  useEffect(() => {
    void (async () => {
      try {
        const [settingsFailure, upcomingFailure, rulesFailure] = await Promise.all([
          refetchNotificationSettings(),
          refetchUpcomingNotifications(),
          refetchRules(),
        ])
        const failure = settingsFailure ?? upcomingFailure ?? rulesFailure
        if (failure !== null) {
          setError(toGeneralMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setRemindersLoading(false)
      }
    })()
  }, [refetchNotificationSettings, refetchRules, refetchUpcomingNotifications])

  useEffect(() => {
    void (async () => {
      try {
        const failure = await refetchHabits()
        if (failure !== null) {
          setError(toHabitMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setHabitsLoading(false)
      }
    })()
  }, [refetchHabits])

  // 讀 ref 不讀閉包:寫入排在佇列裡,輪到它重抓時使用者可能已經換週或換任務
  const scheduleQueryRef = useRef<{ weekStart: string | null; taskId: number | null }>({
    weekStart: null,
    taskId: null,
  })
  const refetchSchedules = useCallback(async (): Promise<ApiError | null> => {
    const query = scheduleQueryRef.current
    const urls: string[] = []
    if (query.weekStart !== null) {
      urls.push(
        `/api/tasks/schedules?from=${query.weekStart}&to=${addDays(query.weekStart, 6)}`,
        '/api/tasks/schedules/unscheduled',
      )
    }
    if (query.taskId !== null) {
      urls.push(`/api/tasks/schedules?taskId=${query.taskId}`)
    }
    const responses = await Promise.all(urls.map((url) => fetch(url)))
    const failed = responses.find((response) => !response.ok)
    if (failed !== undefined) {
      return await readApiError(failed)
    }
    const results = (await Promise.all(responses.map((response) => response.json()))) as unknown[]
    // 等待期間換過週或任務:這份是舊的,換的時候已經另外抓了
    if (scheduleQueryRef.current !== query) {
      return null
    }
    flushSync(() => {
      if (query.weekStart !== null) {
        setWeekSchedules({ weekStart: query.weekStart, items: results.shift() as Schedule[] })
        setUnscheduledIds(results.shift() as number[])
      }
      if (query.taskId !== null) {
        setTaskSchedules({ taskId: query.taskId, items: results.shift() as Schedule[] })
      }
    })
    return null
  }, [])

  // 任務重抓後也要跟著:完成、刪除、改清單都會影響未排程的名單
  useEffect(() => {
    scheduleQueryRef.current = {
      weekStart: view === 'schedule' ? weekStart : null,
      taskId: scheduleTaskId,
    }
    void (async () => {
      try {
        const failure = await refetchSchedules()
        if (failure !== null) {
          setError(toScheduleMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      }
    })()
  }, [refetchSchedules, scheduleTaskId, tasksVersion, view, weekStart])

  const refetchGoals = useCallback(async (): Promise<ApiError | null> => {
    const response = await fetch('/api/tasks/goals')
    if (!response.ok) {
      return await readApiError(response)
    }
    const next = (await response.json()) as Goal[]
    flushSync(() => setGoals(next))
    return null
  }, [])

  useEffect(() => {
    if (view !== 'goals') {
      return
    }
    void (async () => {
      try {
        const failure = await refetchGoals()
        if (failure !== null) {
          setError(toGoalMessage(failure))
        }
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setGoalsLoading(false)
      }
    })()
  }, [refetchGoals, view])

  // 網址指到不存在的目標就清掉參數,右欄回空狀態(同習慣)
  useEffect(() => {
    if (view !== 'goals' || goalsLoading || selectedGoalId === null) {
      return
    }
    if (!goals.some((goal) => goal.id === selectedGoalId)) {
      replaceParams((params) => params.delete('goal'))
    }
  }, [goals, goalsLoading, replaceParams, selectedGoalId, view])

  // 習慣視圖的網址指到不存在的習慣(被刪掉、手打的 id)就清掉參數,右欄回空狀態。
  // 其他視圖不管這個參數:切回習慣視圖時選取還在
  useEffect(() => {
    if (view !== 'habits' || habitsLoading || selectedHabitId === null) {
      return
    }
    if (!habits.some((habit) => habit.id === selectedHabitId)) {
      replaceParams((params) => params.delete('habit'))
    }
  }, [habits, habitsLoading, replaceParams, selectedHabitId, view])

  useEffect(() => {
    void (async () => {
      try {
        const failure = await refetch()
        setError(failure === null ? null : toGeneralMessage(failure))
      } catch {
        // fetch 直接 reject:網路中斷、伺服器沒起來
        setError(generalMessage('NETWORK'))
      } finally {
        setLoading(false)
      }
    })()
  }, [refetch])

  useEffect(() => {
    if (view !== 'trash') {
      return
    }
    const controller = new AbortController()
    void (async () => {
      try {
        const failure = await refetchTrash(controller.signal)
        if (!controller.signal.aborted) {
          setError(failure === null ? null : toTrashMessage(failure))
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(generalMessage('NETWORK'))
        }
      } finally {
        if (!controller.signal.aborted) {
          setTrashLoading(false)
        }
      }
    })()
    return () => {
      controller.abort()
    }
  }, [refetchTrash, view])

  // 網址指到看不到的任務(被刪掉、手打的 id、被檢視濾掉)就把參數清掉,右欄回空狀態。
  // 要等 loading 結束才判斷,否則首次載入時 tasks 還是空的,合法的 ?task= 會被誤刪。
  // 從右欄刪除時由 handleDelete 在成功後直接清,不靠這個 effect;兩邊都清也是同一個結果。
  // 規則寫入的例外:不見的是剛寫入規則的那個任務時,改選這條規則最早的未完成實例;
  // 沒有任何未完成實例才清掉。改選的實例被目前檢視濾掉的話,下一輪照常清掉
  useEffect(() => {
    if (ruleWritePending) {
      return
    }
    // 寫入結束後只用一次:之後任務因為別的原因(刪除)消失,照原本的規則清掉
    const ruleWrite = lastRuleWriteRef.current
    lastRuleWriteRef.current = null
    const selectionLoading = view === 'trash' ? trashLoading : loading
    if (selectionLoading || selectedId === null || selectedTask !== undefined) {
      return
    }
    if (
      view !== 'trash' &&
      ruleWrite !== null &&
      ruleWrite.taskId === selectedId &&
      !tasks.some((task) => task.id === selectedId)
    ) {
      const next = earliestIncomplete(tasks, ruleWrite.ruleId)
      if (next !== undefined) {
        replaceParams((params) => params.set('task', String(next.id)))
        return
      }
    }
    replaceParams((params) => params.delete('task'))
  }, [loading, replaceParams, ruleWritePending, selectedId, selectedTask, tasks, trashLoading, view])

  const enqueue = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    pendingWritesRef.current += 1
    const next = queueRef.current.then(job).finally(() => {
      pendingWritesRef.current -= 1
    })
    // 佇列本身不能因為某個動作失敗就斷掉
    queueRef.current = next.catch(() => undefined)
    return next
  }, [])

  // 寫入成功後整份重抓,不拿回應的物件更新 state,也不做樂觀更新。
  // 回傳 null 代表成功;欄位錯誤原樣回傳給呼叫端,不進中欄的錯誤區
  // 多個請求時放進同一個佇列工作、依序送出:例如日期選單先改截止日、再改規則(規則的錨點是那個日期)。
  // 遇到第一個失敗就停,不拿被拒的日期去改規則;前面已經成功的仍然重抓一次,畫面要跟上伺服器
  const mutate = useCallback(
    (
      requests: (() => Promise<Response>) | (() => Promise<Response>)[],
      options?: {
        includeTrash?: boolean
        includeLists?: boolean
        errorMessage?: (failure: ApiError) => string | null
      },
    ): Promise<ApiError | null> => {
      const list = Array.isArray(requests) ? requests : [requests]
      const formatError = options?.errorMessage ?? toGeneralMessage
      const includeTrash = options?.includeTrash ?? false
      const includeLists = options?.includeLists ?? false
      // 在呼叫當下(事件處理中)同步記錄焦點,不等 job 開始才讀:
      // 例如確認刪除時確認鈕進入 pending 而 disabled,那次提交早於 job,焦點已經掉到 body
      const focus = captureFocus(tasksColumnRef.current)
      return enqueue(async () => {
        try {
          for (const [index, request] of list.entries()) {
            const response = await request()
            if (!response.ok) {
              const failure = await readApiError(response)
              if (index > 0) {
                await Promise.all([
                  refetch(),
                  includeTrash ? refetchTrash() : Promise.resolve(null),
                  includeLists ? refetchLists() : Promise.resolve(null),
                ])
              }
              setError(formatError(failure))
              return failure
            }
          }

          const [refetchFailure, trashFailure, listsFailure] = await Promise.all([
            refetch(),
            includeTrash ? refetchTrash() : Promise.resolve(null),
            includeLists ? refetchLists() : Promise.resolve(null),
          ])
          const failure = refetchFailure ?? trashFailure ?? listsFailure
          setError(failure === null ? null : formatError(failure))
          // 失敗時任務與焦點都不動
          if (failure === null && focus !== null && tasksColumnRef.current !== null) {
            restoreFocus(tasksColumnRef.current, focus)
          }
          return failure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      })
    },
    [enqueue, refetch, refetchLists, refetchTrash],
  )

  const handleCreate = useCallback(
    (input: NewTask) =>
      mutate(() =>
        fetch('/api/tasks/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }),
      ),
    [mutate],
  )

  // 批次貼上:一個請求、一個 transaction,整批成功才出現在清單裡
  const handleCreateMany = useCallback(
    (inputs: NewTask[]) =>
      mutate(() =>
        fetch('/api/tasks/tasks/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tasks: inputs }),
        }),
      ),
    [mutate],
  )

  // 目前清單的分組與排序:整份 PUT,成功後重抓設定(同任務:不拿回應更新 state,不做樂觀更新)。
  // 排進同一條佇列;任務本身沒變,不重抓任務
  const handleChangeSettings = useCallback(
    (next: ViewSettings) => {
      if (listKey === null) {
        return
      }
      void enqueue(async () => {
        try {
          const response = await fetch(`/api/tasks/list-views/${listKey}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(next),
          })
          if (!response.ok) {
            setError(toGeneralMessage(await readApiError(response)))
            return
          }
          const refetchFailure = await refetchViewSettings()
          setError(refetchFailure === null ? null : toGeneralMessage(refetchFailure))
        } catch {
          setError(generalMessage('NETWORK'))
        }
      })
    },
    [enqueue, listKey, refetchViewSettings],
  )

  // 完成狀態只由 completedAt 表示,沒有布林欄位;
  // API 收 done,完成時間由伺服器寫入(重複送完成不會改寫原本的時間)
  const handleToggle = useCallback(
    (task: Task) =>
      mutate(() =>
        fetch(`/api/tasks/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ done: task.completedAt === null }),
        }),
      ),
    [mutate],
  )

  // 右欄的欄位各自送一次 PATCH,body 只含那個欄位
  const handleUpdate = useCallback(
    (id: number, patch: TaskPatch) =>
      mutate(() =>
        fetch(`/api/tasks/tasks/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }),
      ),
    [mutate],
  )

  // 日期選單按確定:截止日與重複規則。兩者都有改時先送日期、再送規則(規則的錨點是任務的日期),
  // 放在同一個佇列工作裡。undefined = 那一項沒有改。
  // 截止日可能因此改變、任務離開目前檢視,焦點照 mutate 的離開視圖規則處理
  const handleSaveDate = useCallback(
    (id: number, dueDate: string | null | undefined, recurrence: RecurrenceRequest | undefined) => {
      const requests: (() => Promise<Response>)[] = []
      if (dueDate !== undefined) {
        requests.push(() =>
          fetch(`/api/tasks/tasks/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dueDate }),
          }),
        )
      }
      if (recurrence !== undefined) {
        requests.push(() => recurrenceRequest(id, recurrence))
      }
      if (requests.length === 0) {
        return Promise.resolve(null)
      }
      // 新建不刪實例(任務本身成為第一個實例),只有修改與停止會讓選中的任務消失
      if (recurrence === undefined || recurrence.kind === 'create') {
        return mutate(requests)
      }
      lastRuleWriteRef.current = { taskId: id, ruleId: recurrence.ruleId }
      setRuleWritePending(true)
      return mutate(requests).finally(() => setRuleWritePending(false))
    },
    [mutate],
  )

  // 軟刪除(移進垃圾桶,不跳確認)。刪除鈕在右欄,刪的一定是選取中那筆:成功後清掉 task、保留 view;
  // 失敗時 mutate 已經 setError,任務與選取都不動。焦點由 mutate 統一處理(離開視圖的規則)
  const handleDelete = useCallback(
    async (id: number) => {
      const failure = await mutate(() => fetch(`/api/tasks/tasks/${id}`, { method: 'DELETE' }))
      if (failure === null) {
        replaceParams((params) => params.delete('task'))
      }
      return failure
    },
    [mutate, replaceParams],
  )

  // 從垃圾桶還原:重抓一般清單與垃圾桶清單,成功後清掉 task,焦點由 mutate 遞補
  const handleRestore = useCallback(
    async (id: number) => {
      const failure = await mutate(
        () => fetch(`/api/tasks/trash/${id}/restore`, { method: 'POST' }),
        { includeTrash: true, errorMessage: toTrashMessage },
      )
      if (failure === null) {
        replaceParams((params) => params.delete('task'))
      }
      return failure
    },
    [mutate, replaceParams],
  )

  // 永久刪除單筆垃圾桶任務:重抓一般清單與垃圾桶清單,成功後清掉 task,焦點由 mutate 遞補
  const handlePurge = useCallback(
    async (id: number) => {
      const failure = await mutate(
        () => fetch(`/api/tasks/trash/${id}`, { method: 'DELETE' }),
        { includeTrash: true, errorMessage: toTrashMessage },
      )
      if (failure === null) {
        replaceParams((params) => params.delete('task'))
      }
      return failure
    },
    [mutate, replaceParams],
  )

  // 清空垃圾桶:重抓一般清單與垃圾桶清單,成功後清掉 task;清空鈕卸載使焦點掉到 body 時移回中欄容器
  const handleEmptyTrash = useCallback(async () => {
    const failure = await mutate(() => fetch('/api/tasks/trash', { method: 'DELETE' }), {
      includeTrash: true,
      errorMessage: toTrashMessage,
    })
    if (failure === null) {
      replaceParams((params) => params.delete('task'))
      const active = document.activeElement
      if (active === null || active === document.body) {
        tasksColumnRef.current?.focus()
      }
    }
    return failure
  }, [mutate, replaceParams])

  // 習慣的一般寫入(新增以外):排進同一條佇列,成功後整份重抓習慣,不做樂觀更新。
  // 回傳 null 代表成功;欄位錯誤原樣回傳給右欄,不進中欄的錯誤區
  const mutateHabit = useCallback(
    (
      request: () => Promise<Response>,
      message: (failure: ApiError) => string | null = toHabitMessage,
    ): Promise<ApiError | null> =>
      enqueue(async () => {
        try {
          const response = await request()
          if (!response.ok) {
            const failure = await readApiError(response)
            setError(message(failure))
            return failure
          }
          const refetchFailure = await refetchHabits()
          setError(refetchFailure === null ? null : toHabitMessage(refetchFailure))
          return refetchFailure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      }),
    [enqueue, refetchHabits],
  )

  const clearCountOverride = useCallback((id: number) => {
    if (countOverridesRef.current.delete(id)) {
      setCountOverrides(new Map(countOverridesRef.current))
    }
  }, [])

  // 圈圈的一步(+1 / -1)。新值由覆寫值(沒有就用伺服器值)經 stepCounts 算出,
  // 同一個結果同時拿來顯示與送出,不拿伺服器回來的舊值另外算,連按時兩者才不會分岔。
  // PUT 送絕對值:最後一筆決定結果,中途的請求順序不影響最終狀態(decisions §6b)
  const stepHabit = useCallback(
    // date:格子圖指定本週期內的某一天;不給 = 圈圈,由 stepCounts 決定動哪一天
    (habit: HabitItem, delta: 1 | -1, date?: string) => {
      if (date === undefined && !habit.scheduledToday) {
        return
      }
      const id = habit.id
      const currentHabit = habitsRef.current.find((item) => item.id === id)
      const base = countOverridesRef.current.get(id) ?? currentHabit?.periodCounts ?? []
      const size = currentHabit?.step ?? habit.step
      const step = date === undefined ? stepCounts(base, today, delta, size) : stepDayCounts(base, date, delta, size)
      // 本週期沒有紀錄可退
      if (step.writes.length === 0) {
        return
      }
      countOverridesRef.current.set(id, step.periodCounts)
      setCountOverrides(new Map(countOverridesRef.current))
      pendingCountsRef.current.set(id, (pendingCountsRef.current.get(id) ?? 0) + 1)

      void enqueue(async () => {
        let failure: ApiError | null = null
        try {
          for (const write of step.writes) {
            const response = await fetch(`/api/tasks/habits/${id}/logs?date=${write.date}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ count: write.count }),
            })
            if (!response.ok) {
              failure = await readApiError(response)
              break
            }
          }
        } catch {
          failure = NETWORK_ERROR
        }

        const remaining = (pendingCountsRef.current.get(id) ?? 1) - 1
        if (remaining === 0) {
          pendingCountsRef.current.delete(id)
        } else {
          pendingCountsRef.current.set(id, remaining)
        }

        // 失敗:清掉覆寫值並重抓,畫面回到伺服器的真實值;訊息講明次數已還原,不靜靜還原
        if (failure !== null) {
          clearCountOverride(id)
          setError(habitCountMessage(failure))
        }
        try {
          const refetchFailure = await refetchHabits()
          if (failure === null) {
            setError(refetchFailure === null ? null : toHabitMessage(refetchFailure))
          }
        } catch {
          if (failure === null) {
            setError(generalMessage('NETWORK'))
          }
        }
        // 這個習慣排隊中的 PUT 都送完了:伺服器的值已經追上,覆寫值功成身退
        if (remaining === 0) {
          clearCountOverride(id)
        }
      })
    },
    [clearCountOverride, enqueue, refetchHabits, today],
  )

  // 補登本週期以前的日子:不影響本週期的計數,不經過覆寫值;連按的暫存值在 HabitHistory。
  // 錯誤訊息同計數(次數已還原)
  const handleSetPastCount = useCallback(
    (id: number, date: string, count: number) =>
      mutateHabit(
        () =>
          fetch(`/api/tasks/habits/${id}/logs?date=${date}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ count }),
          }),
        habitCountMessage,
      ),
    [mutateHabit],
  )

  // 新增習慣:預設每天 1 次,頻率與目標到右欄再改。成功後選取它、打開右欄;
  // 焦點不動,留在新增列的輸入框,可以連續新增
  const handleCreateHabit = useCallback(
    (name: string) =>
      enqueue(async (): Promise<ApiError | null> => {
        try {
          const response = await fetch('/api/tasks/habits', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, periodType: 'daily', target: 1 }),
          })
          if (!response.ok) {
            const failure = await readApiError(response)
            setError(toHabitMessage(failure))
            return failure
          }
          const created = (await response.json()) as { id: number }
          const refetchFailure = await refetchHabits()
          setError(refetchFailure === null ? null : toHabitMessage(refetchFailure))
          replaceParams((params) => params.set('habit', String(created.id)))
          return refetchFailure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      }),
    [enqueue, refetchHabits, replaceParams],
  )

  // 排程的寫入:排進同一條佇列,成功後重抓這一週與選取的任務,不做樂觀更新
  const scheduleHandlers = useMemo<ScheduleHandlers>(() => {
    const write = (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object) =>
      enqueue(async (): Promise<ApiError | null> => {
        try {
          const response = await fetch(`/api/tasks/schedules${path}`, {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          const failure = response.ok ? await refetchSchedules() : await readApiError(response)
          setError(failure === null ? null : toScheduleMessage(failure))
          return failure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      })
    return {
      onCreate: (input) => write('', 'POST', input),
      onUpdate: (id, patch) => write(`/${id}`, 'PATCH', patch),
      onDelete: (id) => write(`/${id}`, 'DELETE'),
    }
  }, [enqueue, refetchSchedules])

  // 目標的寫入:排進同一條佇列,成功後整份重抓,不做樂觀更新
  const writeGoal = useCallback(
    (
      path: string,
      method: 'POST' | 'PATCH' | 'DELETE',
      body?: GoalPatch,
      onSaved?: (saved: Goal) => void,
    ): Promise<ApiError | null> =>
      enqueue(async () => {
        try {
          const response = await fetch(`/api/tasks/goals${path}`, {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          if (!response.ok) {
            const failure = await readApiError(response)
            setError(toGoalMessage(failure))
            return failure
          }
          const saved = method === 'DELETE' ? null : ((await response.json()) as Goal)
          const refetchFailure = await refetchGoals()
          setError(refetchFailure === null ? null : toGoalMessage(refetchFailure))
          if (saved !== null) {
            onSaved?.(saved)
          }
          return refetchFailure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      }),
    [enqueue, refetchGoals],
  )

  // 新增後選取它、打開右欄;焦點留在新增列(同習慣)
  const handleCreateGoal = useCallback(
    (title: string) =>
      writeGoal('', 'POST', { title }, (created) =>
        replaceParams((params) => params.set('goal', String(created.id))),
      ),
    [replaceParams, writeGoal],
  )

  const handleUpdateGoal = useCallback(
    (id: number, patch: GoalPatch) => writeGoal(`/${id}`, 'PATCH', patch),
    [writeGoal],
  )

  // 成功後清掉 goal,焦點落到遞補的列(同習慣)
  const handleDeleteGoal = useCallback(
    async (id: number) => {
      const column = tasksColumnRef.current
      const index =
        column === null ? -1 : goalRows(column).findIndex((row) => row.dataset.goalId === String(id))
      const failure = await writeGoal(`/${id}`, 'DELETE')
      if (failure === null) {
        replaceParams((params) => params.delete('goal'))
        if (column !== null && index !== -1) {
          restoreRowFocus(column, goalRows(column), index)
        }
      }
      return failure
    },
    [replaceParams, writeGoal],
  )

  const handleUpdateHabit = useCallback(
    (id: number, patch: HabitPatch) =>
      mutateHabit(() =>
        fetch(`/api/tasks/habits/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }),
      ),
    [mutateHabit],
  )

  // 停止與重新開始是動作,不是欄位;選取不變,習慣在中欄移到「已停止」或移回來
  const handleTogglePause = useCallback(
    (habit: HabitItem) =>
      mutateHabit(() =>
        fetch(`/api/tasks/habits/${habit.id}/${habit.paused ? 'resume' : 'pause'}`, { method: 'POST' }),
      ),
    [mutateHabit],
  )

  // 硬刪除,連同所有紀錄(確認彈窗寫明筆數)。成功後清掉 habit,焦點落到遞補的列
  const handleDeleteHabit = useCallback(
    async (id: number) => {
      const column = tasksColumnRef.current
      const index =
        column === null ? -1 : habitRows(column).findIndex((row) => row.dataset.habitId === String(id))
      const failure = await mutateHabit(() => fetch(`/api/tasks/habits/${id}`, { method: 'DELETE' }))
      if (failure === null) {
        replaceParams((params) => params.delete('habit'))
        if (column !== null && index !== -1) {
          restoreRowFocus(column, habitRows(column), index)
        }
      }
      return failure
    },
    [mutateHabit, replaceParams],
  )

  const handleUpdateRule = useCallback(
    (ruleId: number, patch: { excludeFromSummary?: boolean; listId?: number | null; tags?: string[] }) =>
      mutate(() =>
        fetch(`/api/tasks/recurrence-rules/${ruleId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }),
      ),
    [mutate],
  )

  const handleMoveTask = useCallback(
    (target: Task, listId: number | null) =>
      target.recurrenceRuleId !== null
        ? mutate(
            () =>
              fetch(`/api/tasks/recurrence-rules/${target.recurrenceRuleId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ listId }),
              }),
            { includeLists: true },
          )
        : mutate(
            () =>
              fetch(`/api/tasks/tasks/${target.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ listId }),
              }),
            { includeLists: true },
          ),
    [mutate],
  )

  const handleReorderSidebar = useCallback(
    (plan: SidebarDropPlan): Promise<ApiError | null> =>
      enqueue(async () => {
        try {
          if (plan.folderChange !== null) {
            const patchRes = await fetch(`/api/tasks/lists/${plan.folderChange.listId}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ folderId: plan.folderChange.folderId }),
            })
            if (!patchRes.ok) {
              const failure = await readApiError(patchRes)
              await refetchLists()
              setError(failure.kind === 'general' ? listMessage(failure.code) : null)
              return failure
            }
          }

          const orderRes = await fetch('/api/tasks/lists/order', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(plan.order),
          })
          if (!orderRes.ok) {
            const failure = await readApiError(orderRes)
            await refetchLists()
            setError(failure.kind === 'general' ? listMessage(failure.code) : null)
            return failure
          }

          const refetchFailure = await refetchLists()
          setError(
            refetchFailure === null
              ? null
              : refetchFailure.kind === 'general'
                ? listMessage(refetchFailure.code)
                : null,
          )
          return refetchFailure
        } catch {
          await refetchLists().catch(() => undefined)
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      }),
    [enqueue, refetchLists],
  )

  const mutateLists = useCallback(
    (
      request: () => Promise<Response>,
      options?: {
        errorMessage?: (failure: ApiError) => string | null
        refetchAll?: boolean
        onBeforeRefetch?: () => void
      },
    ): Promise<ApiError | null> => {
      const formatError = options?.errorMessage ?? ((f: ApiError) => (f.kind === 'general' ? listMessage(f.code) : null))
      return enqueue(async () => {
        try {
          const response = await request()
          if (!response.ok) {
            const failure = await readApiError(response)
            const msg = formatError(failure)
            if (msg !== null) {
              setError(msg)
            }
            return failure
          }
          options?.onBeforeRefetch?.()
          const failure = options?.refetchAll
            ? ((await Promise.all([refetch(), refetchLists(), refetchViewSettings()])).find(
                (item) => item !== null,
              ) ?? null)
            : await refetchLists()
          if (failure === null) {
            void refetchUpcomingNotifications()
          }
          setError(failure === null ? null : formatError(failure))
          return failure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      })
    },
    [enqueue, refetch, refetchLists, refetchUpcomingNotifications, refetchViewSettings],
  )

  const handleCreateList = useCallback(
    (name: string) =>
      mutateLists(() =>
        fetch('/api/tasks/lists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        }),
      ),
    [mutateLists],
  )

  const handleUpdateList = useCallback(
    (id: number, patch: { name?: string; folderId?: number | null; archived?: boolean }) =>
      mutateLists(() =>
        fetch(`/api/tasks/lists/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }),
      ),
    [mutateLists],
  )

  const handleDeleteList = useCallback(
    (id: number) =>
      mutateLists(() => fetch(`/api/tasks/lists/${id}`, { method: 'DELETE' }), {
        refetchAll: true,
        onBeforeRefetch: () => {
          if (selection.kind === 'list' && selection.listId === id) {
            deletedListRedirectRef.current = id
            replaceParams((params) => {
              params.set('view', 'inbox')
              params.delete('list')
              params.delete('task')
            })
          }
        },
      }),
    [mutateLists, replaceParams, selection],
  )

  // 標籤本身的寫入:走任務的佇列與重抓(refetch 含標籤)
  const mutateTag = useCallback(
    (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: { name: string }) =>
      mutate(
        () =>
          fetch(`/api/tasks/tags${path}`, {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        { errorMessage: (f) => (f.kind === 'general' ? tagMessage(f.code) : null) },
      ),
    [mutate],
  )

  const handleCreateFolder = useCallback(
    (name: string) =>
      mutateLists(
        () =>
          fetch('/api/tasks/list-folders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
          }),
        { errorMessage: (f) => (f.kind === 'general' ? folderMessage(f.code) : null) },
      ),
    [mutateLists],
  )

  const handleUpdateFolder = useCallback(
    (id: number, name: string) =>
      mutateLists(
        () =>
          fetch(`/api/tasks/list-folders/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
          }),
        { errorMessage: (f) => (f.kind === 'general' ? folderMessage(f.code) : null) },
      ),
    [mutateLists],
  )

  const handleDeleteFolder = useCallback(
    (id: number) =>
      mutateLists(() => fetch(`/api/tasks/list-folders/${id}`, { method: 'DELETE' }), {
        errorMessage: (f) => (f.kind === 'general' ? folderMessage(f.code) : null),
      }),
    [mutateLists],
  )

  const handleSyncProjectTodo = useCallback(() => {
    if (activeProjectId === null) {
      return
    }
    setProjectSyncing(true)
    void (async () => {
      try {
        const [detailFailure, listFailure, datedFailure] = await Promise.all([
          refetchProjectDetail(activeProjectId),
          refetchProjectTodos(),
          refetchDatedProjectTodos(),
        ])
        const failure = detailFailure ?? listFailure ?? datedFailure
        setError(
          failure === null
            ? null
            : failure.kind === 'general'
              ? projectTodoMessage(failure.code)
              : generalMessage('VALIDATION_FAILED'),
        )
      } catch {
        setError(generalMessage('NETWORK'))
      } finally {
        setProjectSyncing(false)
      }
    })()
  }, [activeProjectId, refetchDatedProjectTodos, refetchProjectDetail, refetchProjectTodos])

  // 專案待辦寫回檔案。成功或「檔案已經變了」都重抓,畫面跟上檔案;其他欄位錯誤交給右欄顯示
  const updateProjectTodo = useCallback(
    (projectId: string, ref: ProjectTodoRef, patch: ProjectTodoPatch): Promise<ApiError | null> => {
      const column = tasksColumnRef.current
      const focusInColumn = column !== null && column.contains(document.activeElement)
      return enqueue(async () => {
        try {
          const target = resolveProjectTodoRef(
            ref,
            projectWritesRef.current
              .filter((entry) => entry.projectId === projectId)
              .map((entry) => entry.write),
          )
          const response = await fetch(`/api/tasks/project-todos/${projectId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...target, ...patch }),
          })
          const failure = response.ok ? null : await readApiError(response)
          const changed = failure?.kind === 'fields' && failure.fields.line !== undefined
          let write: ProjectTodoWrite | null = null
          if (failure === null) {
            write = (await response.json()) as ProjectTodoWrite
            projectWritesRef.current.push({ projectId, write })
          }
          let refetchFailure: ApiError | null = null
          if (failure === null || changed) {
            const failures = await Promise.all([
              activeProjectId === null ? null : refetchProjectDetail(activeProjectId),
              refetchProjectTodos(),
              refetchDatedProjectTodos(),
            ])
            refetchFailure = failures.find((entry) => entry !== null) ?? null
          }
          // 檔案上方加了或刪了行:選取跟著那個任務走
          if (write !== null && write.line !== target.line && selectedProjectLine === target.line) {
            const { line } = write
            replaceParams((params) => params.set('line', String(line)))
          }
          const shown = failure ?? refetchFailure
          if (shown === null) {
            setError(null)
          } else if (shown.kind === 'general') {
            setError(projectTodoMessage(shown.code))
          } else if (shown.fields.line !== undefined) {
            setError(fieldMessage('line', shown.fields.line))
          } else if (shown.fields.file !== undefined) {
            setError(fieldMessage('file', shown.fields.file))
          }
          // 勾掉的項目離開「專案」組時,焦點不要掉到 body
          if (focusInColumn && document.activeElement === document.body) {
            tasksColumnRef.current?.focus()
          }
          return failure ?? refetchFailure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        } finally {
          // 這是佇列裡最後一個動作:畫面已經重抓過,舊的對照不再需要
          if (pendingWritesRef.current <= 1) {
            projectWritesRef.current = []
          }
        }
      })
    },
    [
      activeProjectId,
      enqueue,
      refetchDatedProjectTodos,
      refetchProjectDetail,
      refetchProjectTodos,
      replaceParams,
      selectedProjectLine,
    ],
  )

  const handleRemoveProjectTodo = useCallback(
    async (projectId: string) => {
      await enqueue(async () => {
        try {
          const response = await fetch(`/api/tasks/project-todos/${projectId}`, {
            method: 'DELETE',
          })
          if (!response.ok) {
            const failure = await readApiError(response)
            setError(
              failure.kind === 'general'
                ? projectTodoMessage(failure.code)
                : generalMessage('VALIDATION_FAILED'),
            )
            return
          }
          removedProjectRedirectRef.current = projectId
          const listFailure = await refetchProjectTodos()
          if (listFailure !== null) {
            setError(
              listFailure.kind === 'general'
                ? projectTodoMessage(listFailure.code)
                : generalMessage('VALIDATION_FAILED'),
            )
            return
          }
          setError(null)
          replaceParams((params) => {
            params.set('view', DEFAULT_VIEW)
            params.delete('project')
            params.delete('line')
          })
        } catch {
          setError(generalMessage('NETWORK'))
        }
      })
    },
    [enqueue, refetchProjectTodos, replaceParams],
  )

  const handleSaveNotificationSettings = useCallback(
    (next: NotificationSettings): Promise<ApiError | null> =>
      enqueue(async () => {
        try {
          const response = await fetch('/api/tasks/notification-settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(next),
          })
          if (!response.ok) {
            const failure = await readApiError(response)
            setError(toGeneralMessage(failure))
            return failure
          }
          const [settingsFailure, upcomingFailure] = await Promise.all([
            refetchNotificationSettings(),
            refetchUpcomingNotifications(),
          ])
          const refetchFailure = settingsFailure ?? upcomingFailure
          setError(refetchFailure === null ? null : toGeneralMessage(refetchFailure))
          return refetchFailure
        } catch {
          setError(generalMessage('NETWORK'))
          return NETWORK_ERROR
        }
      }),
    [enqueue, refetchNotificationSettings, refetchUpcomingNotifications],
  )

  const handleReminderChanged = useCallback(() => {
    void refetchUpcomingNotifications()
  }, [refetchUpcomingNotifications])

  const handleOpenTaskFromReminders = useCallback(
    (taskId: number, targetView: ViewId = 'open') => {
      replaceParams((params) => {
        params.set('view', targetView)
        params.delete('habit')
        params.set('task', String(taskId))
      })
    },
    [replaceParams],
  )

  const handleOpenHabitFromReminders = useCallback(
    (habitId: number) => {
      replaceParams((params) => {
        params.set('view', 'habits')
        params.delete('task')
        params.set('habit', String(habitId))
      })
    },
    [replaceParams],
  )

  // 中欄小區塊只在今天與全部未完成出現;習慣還在載入時不畫,免得先閃一下空狀態
  const habitBlock =
    (view === 'today' || view === 'open') && !habitsLoading ? (
      <HabitBlock habits={displayHabits} onStep={stepHabit} />
    ) : undefined

  const visibleDatedProjectTodos =
    projectTodosConfigured && (view === 'today' || view === 'next7')
      ? filterProjectTodosByScope(datedProjectTodos, view, today)
      : []

  const projectSection =
    visibleDatedProjectTodos.length > 0 ? (
      <ProjectDueSection
        items={visibleDatedProjectTodos}
        today={today}
        onSelectItem={handleOpenProjectDueItem}
        onToggle={(item) =>
          void updateProjectTodo(
            item.projectId,
            { revision: item.revision, line: item.line, raw: item.raw },
            { done: true },
          )
        }
      />
    ) : undefined

  const hasSelection =
    selection.kind === 'project'
      ? selectedProjectItem !== null
      : view === 'habits'
        ? selectedHabit !== undefined
        : view === 'goals'
          ? selectedGoal !== undefined
          : view === 'reminders'
            ? false
            : selectedTask !== undefined
  const drawerOpen = effective.rightCollapsed && hasSelection
  const showDetailColumn = view !== 'reminders' && (!effective.rightCollapsed || drawerOpen)

  const leftToggle = (
    <button
      type="button"
      className={styles.toggleButton}
      aria-label={effective.leftCollapsed ? '展開左欄' : '收合左欄'}
      aria-expanded={!effective.leftCollapsed}
      aria-disabled={effective.autoLeftCollapsed || undefined}
      title={effective.autoLeftCollapsed ? '視窗太窄' : effective.leftCollapsed ? '展開左欄' : '收合左欄'}
      onClick={handleToggleLeft}
    >
      {effective.leftCollapsed ? '▸' : '◂'}
    </button>
  )

  const rightToggle = (
    <button
      type="button"
      className={styles.toggleButton}
      aria-label={effective.rightCollapsed ? '展開右欄' : '收合右欄'}
      aria-expanded={!effective.rightCollapsed}
      aria-disabled={effective.autoRightCollapsed || undefined}
      title={effective.autoRightCollapsed ? '視窗太窄' : effective.rightCollapsed ? '展開右欄' : '收合右欄'}
      onClick={handleToggleRight}
    >
      {effective.rightCollapsed ? '◂' : '▸'}
    </button>
  )

  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [hoverRatio, setHoverRatio] = useState(0.5)
  const dragStartYRef = useRef(0)
  const lastDeltaYRef = useRef(0)
  const [autoExpandedFolderIds, setAutoExpandedFolderIds] = useState<ReadonlySet<number>>(new Set())
  const autoExpandTimerRef = useRef<{ folderId: number; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  )
  // 第一次 render 一律展開;掛載後才讀 localStorage,避免 hydration 不一致(decisions §6i)
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<number>>(new Set())
  const [archivedCollapsed, setArchivedCollapsed] = useState(false)

  useEffect(() => {
    try {
      const stored = parseStoredListsCollapse(window.localStorage.getItem(LISTS_COLLAPSE_STORAGE_KEY))
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCollapsedFolderIds(new Set(stored.folderIds))
      setArchivedCollapsed(stored.archived)
    } catch {
      // 無痕模式或封鎖網站資料時維持展開
    }
  }, [])

  const persistCollapse = useCallback((nextArchived: boolean, nextFolders: Set<number>) => {
    try {
      window.localStorage.setItem(
        LISTS_COLLAPSE_STORAGE_KEY,
        JSON.stringify({ archived: nextArchived, folderIds: [...nextFolders] }),
      )
    } catch {
      // 存不了就只在這次瀏覽有效
    }
  }, [])

  const toggleFolder = useCallback(
    (folderId: number) => {
      setCollapsedFolderIds((prev) => {
        const next = new Set(prev)
        if (next.has(folderId)) {
          next.delete(folderId)
        } else {
          next.add(folderId)
        }
        persistCollapse(archivedCollapsed, next)
        return next
      })
    },
    [archivedCollapsed, persistCollapse],
  )

  const expandFolder = useCallback(
    (folderId: number) => {
      setCollapsedFolderIds((prev) => {
        if (!prev.has(folderId)) {
          return prev
        }
        const next = new Set(prev)
        next.delete(folderId)
        persistCollapse(archivedCollapsed, next)
        return next
      })
    },
    [archivedCollapsed, persistCollapse],
  )

  const toggleArchived = useCallback(() => {
    setArchivedCollapsed((prev) => {
      const next = !prev
      persistCollapse(next, collapsedFolderIds)
      return next
    })
  }, [collapsedFolderIds, persistCollapse])

  const sensors = useSensors(
    useSensor(GuardedPointerSensor, {
      activationConstraint: { distance: 5 },
      isBlocked: () => pendingWritesRef.current > 0,
    }),
    useSensor(GuardedTouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
      isBlocked: () => pendingWritesRef.current > 0,
    }),
  )

  const clearAutoExpandTimer = useCallback(() => {
    if (autoExpandTimerRef.current !== null) {
      clearTimeout(autoExpandTimerRef.current.timer)
      autoExpandTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearAutoExpandTimer(), [clearAutoExpandTimer])

  const resetDragState = useCallback(() => {
    clearAutoExpandTimer()
    setActiveDrag(null)
    setOverId(null)
    setHoverRatio(0.5)
    setAutoExpandedFolderIds(new Set())
    dragStartYRef.current = 0
    lastDeltaYRef.current = 0
  }, [clearAutoExpandTimer])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current as ActiveDrag | undefined
    if (data !== undefined) {
      const activator = event.activatorEvent
      let startY = 0
      if ('clientY' in activator && typeof activator.clientY === 'number') {
        startY = activator.clientY
      } else if ('touches' in activator) {
        const touchList = activator.touches as { length: number; [index: number]: { clientY: number } }
        if (touchList.length > 0) {
          startY = touchList[0].clientY
        }
      }
      dragStartYRef.current = startY
      lastDeltaYRef.current = 0
      setActiveDrag(data)
      setOverId(String(event.active.id))
      setHoverRatio(0.5)
    }
  }, [])

  const updateOverFromPointer = useCallback(
    (over: DragOverEvent['over'], deltaY: number) => {
      if (over === null) {
        setOverId(null)
        return
      }
      setOverId(String(over.id))
      if (over.rect.height > 0) {
        const pointerY = dragStartYRef.current + deltaY
        const ratio = Math.max(0, Math.min(1, (pointerY - over.rect.top) / over.rect.height))
        setHoverRatio(ratio)
      } else {
        setHoverRatio(0.5)
      }
    },
    [],
  )

  const handleDragMove = useCallback(
    (event: DragMoveEvent) => {
      lastDeltaYRef.current = event.delta.y
      updateOverFromPointer(event.over, event.delta.y)
    },
    [updateOverFromPointer],
  )

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      updateOverFromPointer(event.over, lastDeltaYRef.current)
    },
    [updateOverFromPointer],
  )

  const handleDragCancel = useCallback(() => {
    resetDragState()
  }, [resetDragState])

  // 拖資料夾時暫時把它當成收合;自動展開的資料夾在拖曳期間暫時移除收合集合,放下或取消後恢復
  const effectiveCollapsedFolderIds = new Set(collapsedFolderIds)
  for (const id of autoExpandedFolderIds) {
    effectiveCollapsedFolderIds.delete(id)
  }
  if (activeDrag?.kind === 'sidebar-folder') {
    effectiveCollapsedFolderIds.add(activeDrag.folder.id)
  }

  const flatSidebar = flattenSidebar(sidebarTree(lists), effectiveCollapsedFolderIds)
  let sidebarHover: SidebarHover | null = null
  if (
    (activeDrag?.kind === 'sidebar-list' || activeDrag?.kind === 'sidebar-folder') &&
    overId !== null
  ) {
    const activeKey =
      activeDrag.kind === 'sidebar-list'
        ? sidebarListId(activeDrag.list.id)
        : sidebarFolderId(activeDrag.folder.id)
    sidebarHover = resolveSidebarHover(flatSidebar, activeKey, overId, hoverRatio)
  }

  // 收合資料夾中間停 1 秒自動展開;游標離開該資料夾範圍(標題與子清單)時收回
  useEffect(() => {
    if (activeDrag?.kind !== 'sidebar-list') {
      clearAutoExpandTimer()
      return
    }

    let hoveredFolderRangeId: number | null = null
    if (sidebarHover?.kind === 'folder') {
      hoveredFolderRangeId = sidebarHover.folderId
    } else if (overId !== null) {
      const overItem = flatSidebar.find((item) => item.key === overId)
      if (overItem !== undefined) {
        hoveredFolderRangeId = overItem.type === 'folder' ? overItem.id : overItem.folderId
      }
    }

    if (autoExpandedFolderIds.size > 0) {
      const shouldCollapseSome = [...autoExpandedFolderIds].some(
        (id) => id !== hoveredFolderRangeId,
      )
      if (shouldCollapseSome) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setAutoExpandedFolderIds((prev) => {
          const next = new Set<number>()
          for (const id of prev) {
            if (id === hoveredFolderRangeId) {
              next.add(id)
            }
          }
          return next.size === prev.size ? prev : next
        })
      }
    }

    if (
      sidebarHover?.kind === 'folder' &&
      collapsedFolderIds.has(sidebarHover.folderId) &&
      !autoExpandedFolderIds.has(sidebarHover.folderId)
    ) {
      const targetFolderId = sidebarHover.folderId
      if (autoExpandTimerRef.current?.folderId !== targetFolderId) {
        clearAutoExpandTimer()
        const timer = setTimeout(() => {
          setAutoExpandedFolderIds((prev) => {
            if (prev.has(targetFolderId)) {
              return prev
            }
            const next = new Set(prev)
            next.add(targetFolderId)
            return next
          })
        }, 1000)
        autoExpandTimerRef.current = { folderId: targetFolderId, timer }
      }
    } else {
      clearAutoExpandTimer()
    }
  }, [
    activeDrag,
    autoExpandedFolderIds,
    clearAutoExpandTimer,
    collapsedFolderIds,
    flatSidebar,
    overId,
    sidebarHover,
  ])

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const currentDrag = activeDrag
      const { over } = event
      const endDeltaY = event.delta.y
      resetDragState()

      if (currentDrag === null || over === null) {
        return
      }

      if (currentDrag.kind === 'task') {
        const overData = over.data.current as SidebarDropTargetData | undefined
        if (overData === undefined) {
          return
        }
        const target =
          overData.kind === 'inbox'
            ? { listId: null }
            : overData.kind === 'sidebar-list'
              ? { listId: overData.list.id }
              : null
        if (target === null) {
          return
        }
        const plan = planTaskDrop(currentDrag.task, target, lists)
        if (plan !== null) {
          void handleMoveTask(currentDrag.task, plan.listId)
        }
        return
      }

      const tree = sidebarTree(lists)
      const activeKey =
        currentDrag.kind === 'sidebar-list'
          ? sidebarListId(currentDrag.list.id)
          : sidebarFolderId(currentDrag.folder.id)
      const ratio =
        over.rect.height > 0
          ? Math.max(
              0,
              Math.min(1, (dragStartYRef.current + endDeltaY - over.rect.top) / over.rect.height),
            )
          : 0.5
      const endHover = resolveSidebarHover(flatSidebar, activeKey, String(over.id), ratio)
      if (endHover === null) {
        return
      }

      const activeRef: SidebarItemRef =
        currentDrag.kind === 'sidebar-list'
          ? { type: 'list', id: currentDrag.list.id }
          : { type: 'folder', id: currentDrag.folder.id }
      const plan = planSidebarDrop(tree, activeRef, endHover.target)
      if (plan !== null) {
        if (currentDrag.kind === 'sidebar-list' && plan.order.folderId !== null) {
          expandFolder(plan.order.folderId)
        }
        void handleReorderSidebar(plan)
      }
    },
    [activeDrag, expandFolder, flatSidebar, handleMoveTask, handleReorderSidebar, lists, resetDragState],
  )

  const layoutStyle = {
    '--left-width': `${effective.leftWidth}px`,
    '--right-width': `${effective.rightWidth}px`,
    '--middle-min-width': `${MIN_MIDDLE_WIDTH}px`,
  } as CSSProperties

  return (
    <div ref={layoutRef} className={styles.layout} style={layoutStyle}>
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {!effective.leftCollapsed && (
          <>
            <section className={`${styles.column} ${styles.categories}`}>
              <CategoryColumn
                selection={selection}
                onSelect={handleSelectSelection}
                lists={lists}
                flatSidebar={flatSidebar}
                sidebarHover={sidebarHover}
                collapsedFolderIds={effectiveCollapsedFolderIds}
                archivedCollapsed={archivedCollapsed}
                onToggleFolder={toggleFolder}
                onToggleArchived={toggleArchived}
                counts={sidebarCountMap}
                tasks={tasks}
                activeRuleIds={activeRuleIds}
                today={today}
                activeDrag={activeDrag}
                overId={overId}
                onCreateList={handleCreateList}
                onUpdateList={handleUpdateList}
                onDeleteList={handleDeleteList}
                onCreateFolder={handleCreateFolder}
                onUpdateFolder={handleUpdateFolder}
                onDeleteFolder={handleDeleteFolder}
                tags={tags}
                onCreateTag={(name) => mutateTag('', 'POST', { name })}
                onUpdateTag={(id, name) => mutateTag(`/${id}`, 'PATCH', { name })}
                onDeleteTag={(id) => mutateTag(`/${id}`, 'DELETE')}
                projectTodosConfigured={projectTodosConfigured}
                projectTodos={projectTodos}
              />
            </section>
            <div className={styles.handleAnchor}>
              <ResizeHandle
                side="left"
                ariaLabel="調整左欄寬度"
                onResizeStart={handleResizeStart}
                onResizeMove={handleResizeMove}
                onResizeEnd={handleResizeEnd}
              />
            </div>
          </>
        )}

        {/* tabIndex={-1}:不進 Tab 順序,只讓程式在任務消失、清單空了時把焦點放過來 */}
        <section
          ref={tasksColumnRef}
          tabIndex={-1}
          aria-label={
            selection.kind === 'project'
              ? '專案待辦'
              : view === 'schedule'
                ? '排程'
                : view === 'habits'
                  ? '習慣清單'
                  : view === 'goals'
                    ? '目標清單'
                    : view === 'reminders'
                      ? '提醒'
                      : view === 'trash'
                        ? '垃圾桶'
                        : '任務清單'
          }
          className={
            effective.rightCollapsed || view === 'reminders'
              ? `${styles.column} ${styles.tasks} ${styles.tasksNoRightBorder}`
              : `${styles.column} ${styles.tasks}`
          }
        >
        {selection.kind === 'project' ? (
          <ProjectTodoList
            project={activeProjectDetail?.project}
            groups={activeProjectDetail?.groups ?? []}
            issues={activeProjectDetail?.issues ?? []}
            today={today}
            loading={projectDetailLoading}
            syncing={projectSyncing}
            error={error}
            selectedLine={selectedProjectLine}
            onSelectLine={handleSelectProjectLine}
            onToggle={(item) => {
              if (activeProjectDetail !== null) {
                void updateProjectTodo(
                  activeProjectDetail.project.id,
                  { revision: activeProjectDetail.revision, line: item.line, raw: item.raw },
                  { done: !item.done },
                )
              }
            }}
            onSync={handleSyncProjectTodo}
            onRemoveManual={handleRemoveProjectTodo}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        ) : view === 'reminders' ? (
          <RemindersView
            settings={notificationSettings}
            upcoming={upcomingNotifications}
            tasks={tasks}
            rules={recurrenceRules}
            habits={displayHabits}
            today={today}
            loading={loading || habitsLoading || remindersLoading}
            error={error}
            onSaveSettings={handleSaveNotificationSettings}
            onOpenTask={handleOpenTaskFromReminders}
            onOpenHabit={handleOpenHabitFromReminders}
            leftToggle={leftToggle}
          />
        ) : view === 'schedule' ? (
          <WeekView
            weekStart={weekStart}
            today={today}
            tasks={tasks}
            schedules={weekSchedules?.weekStart === weekStart ? weekSchedules.items : []}
            unscheduledIds={unscheduledIds}
            loading={loading || weekSchedules === null}
            error={error}
            selectedId={selectedId}
            onSelect={handleSelect}
            onWeek={handleSelectWeek}
            handlers={scheduleHandlers}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        ) : view === 'habits' ? (
          <HabitList
              today={today}
            habits={displayHabits}
            loading={habitsLoading}
            error={error}
            selectedId={selectedHabitId}
            onSelect={handleSelectHabit}
            onCreate={handleCreateHabit}
            onStep={stepHabit}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        ) : view === 'goals' ? (
          <GoalList
            goals={goals}
            loading={goalsLoading}
            error={error}
            selectedId={selectedGoalId}
            onSelect={handleSelectGoal}
            onCreate={handleCreateGoal}
            today={today}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        ) : view === 'trash' ? (
          <TrashList
            tasks={trashedTasks}
            today={today}
            loading={trashLoading}
            error={error}
            selectedId={selectedId}
            onSelect={handleSelect}
            onEmpty={handleEmptyTrash}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        ) : (
          <TaskList
            sections={sections}
            // 走到這裡 selection 一定是任務的清單,settings 不會是 null;型別上補一個預設
            settings={settings ?? settingsFor([], 'open')}
            onChangeSettings={handleChangeSettings}
            overdueCounts={overdueCounts}
            allTasks={tasks}
            selectionKey={selectionKey}
            title={taskListTitle}
            view={view}
            defaults={newTaskDefaultValues}
            tags={tags}
            currentTagId={selectedTag?.id ?? null}
            archived={isArchivedList}
            onUnarchive={
              selectedList !== undefined
                ? () => void handleUpdateList(selectedList.id, { archived: false })
                : undefined
            }
            lists={lists}
            today={today}
            loading={loading || viewSettingsLoading || listsLoading}
            error={error}
            selectedId={selectedId}
            onSelect={handleSelect}
            onCreate={handleCreate}
            onCreateMany={handleCreateMany}
            onToggle={handleToggle}
            onMoveTask={handleMoveTask}
            habitBlock={habitBlock}
            projectSection={projectSection}
            leftToggle={leftToggle}
            rightToggle={drawerOpen ? undefined : rightToggle}
          />
        )}
      </section>

      <DragOverlay>
        {activeDrag !== null && (
          <div
            className={
              sidebarHover?.kind === 'folder'
                ? `${styles.dragOverlay} ${styles.dragOverlayDimmed}`
                : styles.dragOverlay
            }
          >
            {activeDrag.kind === 'task'
              ? activeDrag.task.title
              : activeDrag.kind === 'sidebar-list'
                ? activeDrag.list.name
                : activeDrag.folder.name}
          </div>
        )}
      </DragOverlay>
      </DndContext>

      {!effective.rightCollapsed && view !== 'reminders' && (
        <div className={styles.handleAnchor}>
          <ResizeHandle
            side="right"
            ariaLabel="調整右欄寬度"
            onResizeStart={handleResizeStart}
            onResizeMove={handleResizeMove}
            onResizeEnd={handleResizeEnd}
          />
        </div>
      )}

      {showDetailColumn && (
        <section
          aria-label={drawerOpen ? '詳細內容抽屜' : undefined}
          className={
            drawerOpen ? `${styles.column} ${styles.detail} ${styles.detailDrawer}` : `${styles.column} ${styles.detail}`
          }
        >
          {drawerOpen && (
            <div className={styles.drawerHeader}>
              <button type="button" className={styles.drawerClose} onClick={handleCloseDrawer}>
                關閉
              </button>
              {rightToggle}
            </div>
          )}
          {/* key 換掉 = 換任務就重新掛載:欄位錯誤與確認彈窗的狀態自動回到初始值,
              不必用 effect 偵測 task.id 變化 */}
          {selection.kind === 'project' ? (
            <ProjectTodoDetail
              key={
                selectedProjectItem !== null && activeProjectDetail !== null
                  ? `${activeProjectDetail.project.id}:${selectedProjectLine}`
                  : 'empty'
              }
              project={activeProjectDetail?.project}
              revision={activeProjectDetail?.revision ?? ''}
              selected={selectedProjectItem}
              today={today}
              onUpdate={updateProjectTodo}
            />
          ) : view === 'habits' ? (
            // 同一個理由:換習慣就重新掛載,草稿、欄位錯誤、確認彈窗隨卸載清除
            <HabitDetail
              key={selectedHabit?.id ?? 'empty'}
              habit={selectedHabit}
              revision={habits}
              today={today}
              onStepDay={stepHabit}
              onSetPastCount={handleSetPastCount}
              onUpdate={handleUpdateHabit}
              onTogglePause={handleTogglePause}
              onDelete={handleDeleteHabit}
              onError={setError}
              onReminderChanged={handleReminderChanged}
            />
          ) : view === 'goals' ? (
            <GoalDetail
              key={selectedGoal?.id ?? 'empty'}
              goal={selectedGoal}
              onUpdate={handleUpdateGoal}
              onDelete={handleDeleteGoal}
            />
          ) : view === 'trash' ? (
            <TrashDetail
              key={selectedTask?.id ?? 'empty'}
              task={selectedTask}
              trashedTasks={trashedTasks}
              tags={tags}
              today={today}
              tasksVersion={tasksVersion}
              onRestore={handleRestore}
              onPurge={handlePurge}
              onError={setError}
            />
          ) : (
            <TaskDetail
              key={selectedTask?.id ?? 'empty'}
              task={selectedTask}
              allTasks={tasks}
              tags={tags}
              schedules={
                taskSchedules !== null && taskSchedules.taskId === selectedTask?.id
                  ? taskSchedules.items
                  : undefined
              }
              scheduleHandlers={scheduleHandlers}
              onSelect={handleSelect}
              onToggle={handleToggle}
              onCreate={handleCreate}
              onCreateMany={handleCreateMany}
              today={today}
              lists={lists}
              readOnly={isArchivedList}
              onUpdate={handleUpdate}
              onDelete={handleDelete}
              onSaveDate={handleSaveDate}
              tasksVersion={tasksVersion}
              // setError 是穩定的參考,TaskChecklist 的載入 effect 不會因此重跑
              onChecklistError={setError}
              onUpdateRule={handleUpdateRule}
              onReminderChanged={handleReminderChanged}
            />
          )}
        </section>
      )}
    </div>
  )
}
