import { listKeyOf, type ListKey } from './listView'
import { PROJECT_TODO_ID_PATTERN, type ProjectTodoSummary } from './projectTodos'
import type { Tag } from './tags'
import type { Task } from './tasks'
import { DEFAULT_VIEW, filterTasks, parseView, type ViewId } from './views'

export type ListFolder = {
  id: number
  name: string
  position: number
  createdAt: number
  updatedAt: number
}

export type TaskList = {
  id: number
  name: string
  folderId: number | null
  position: number
  archivedAt: number | null
  createdAt: number
  updatedAt: number
}

export type ListsResponse = {
  folders: ListFolder[]
  lists: TaskList[]
  archived: TaskList[]
}

export type Selection =
  | { kind: 'view'; view: ViewId }
  | { kind: 'list'; listId: number }
  | { kind: 'tag'; tagId: number }
  | { kind: 'project'; projectId: string }

export type SidebarNode =
  | { type: 'folder'; folder: ListFolder; lists: TaskList[] }
  | { type: 'list'; list: TaskList }

export const LISTS_COLLAPSE_STORAGE_KEY = 'tasks:lists-collapse'

export type StoredListsCollapse = {
  archived: boolean
  folderIds: number[]
}

export function parseStoredListsCollapse(raw: string | null): StoredListsCollapse {
  if (raw === null) {
    return { archived: false, folderIds: [] }
  }
  try {
    const parsed = JSON.parse(raw) as { archived?: unknown; folderIds?: unknown }
    const archived = typeof parsed?.archived === 'boolean' ? parsed.archived : false
    const folderIds = Array.isArray(parsed?.folderIds)
      ? parsed.folderIds.filter((id): id is number => typeof id === 'number' && Number.isInteger(id))
      : []
    return { archived, folderIds }
  } catch {
    return { archived: false, folderIds: [] }
  }
}

function parsePositiveInt(raw: string | null): number | null {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) {
    return null
  }
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

// 網址解析:view=list&list=<正整數> 為自訂清單;view=project&project=<id> 為專案清單;無效時回到預設視圖(decisions §6i, §6l)
export function parseSelection(params: URLSearchParams): Selection {
  const rawView = params.get('view')
  if (rawView === 'list') {
    const listId = parsePositiveInt(params.get('list'))
    return listId !== null ? { kind: 'list', listId } : { kind: 'view', view: DEFAULT_VIEW }
  }
  if (rawView === 'tag') {
    const tagId = parsePositiveInt(params.get('tag'))
    return tagId !== null ? { kind: 'tag', tagId } : { kind: 'view', view: DEFAULT_VIEW }
  }
  if (rawView === 'project') {
    const projectId = params.get('project')
    return projectId !== null && PROJECT_TODO_ID_PATTERN.test(projectId)
      ? { kind: 'project', projectId }
      : { kind: 'view', view: DEFAULT_VIEW }
  }
  return { kind: 'view', view: parseView(rawView) }
}

// 確認選取的清單存在(未歸檔或已歸檔皆可);已被刪除時回到預設視圖
export function resolveSelection(selection: Selection, lists: ListsResponse): Selection {
  if (selection.kind !== 'list') {
    return selection
  }
  const exists =
    lists.lists.some((list) => list.id === selection.listId) ||
    lists.archived.some((list) => list.id === selection.listId)
  return exists ? selection : { kind: 'view', view: DEFAULT_VIEW }
}

// 確認選取的標籤存在;已被刪除時回到預設視圖
export function resolveTagSelection(selection: Selection, tags: Tag[]): Selection {
  return selection.kind !== 'tag' || tags.some((tag) => tag.id === selection.tagId)
    ? selection
    : { kind: 'view', view: DEFAULT_VIEW }
}

// 確認選取的專案存在且已設定專案待辦;否則回到預設視圖
export function resolveProjectSelection(
  selection: Selection,
  projects: ProjectTodoSummary[],
  configured: boolean,
): Selection {
  if (selection.kind !== 'project') {
    return selection
  }
  if (!configured) {
    return { kind: 'view', view: DEFAULT_VIEW }
  }
  return projects.some((p) => p.id === selection.projectId)
    ? selection
    : { kind: 'view', view: DEFAULT_VIEW }
}

export function selectionListKey(selection: Selection): ListKey | null {
  if (selection.kind === 'list') {
    return `list:${selection.listId}`
  }
  if (selection.kind === 'tag') {
    return `tag:${selection.tagId}`
  }
  if (selection.kind === 'project') {
    return null
  }
  return listKeyOf(selection.view)
}

// 新增任務的預設:今天 / 未來 7 天 → 日期今天、進收集箱;自訂清單 → 無日期、進該清單;收集箱 / 全部未完成 / 專案 → 無日期、進收集箱
export function newTaskDefaults(
  selection: Selection,
  today: string,
): { dueDate: string | null; listId: number | null } {
  if (selection.kind === 'list') {
    return { dueDate: null, listId: selection.listId }
  }
  if (selection.kind === 'project' || selection.kind === 'tag') {
    return { dueDate: null, listId: null }
  }
  if (selection.view === 'today' || selection.view === 'next7') {
    return { dueDate: today, listId: null }
  }
  return { dueDate: null, listId: null }
}

// 左欄「清單」區的樹狀結構:最上層資料夾與未歸檔清單依 position 交錯排列;資料夾內只排未歸檔清單
export function sidebarTree(response: ListsResponse): SidebarNode[] {
  const listsByFolder = new Map<number, TaskList[]>()
  const topLists: TaskList[] = []

  for (const list of response.lists) {
    if (list.folderId === null) {
      topLists.push(list)
    } else {
      const bucket = listsByFolder.get(list.folderId)
      if (bucket === undefined) {
        listsByFolder.set(list.folderId, [list])
      } else {
        bucket.push(list)
      }
    }
  }

  for (const bucket of listsByFolder.values()) {
    bucket.sort((a, b) => a.position - b.position || a.id - b.id)
  }

  const nodes: { position: number; order: number; node: SidebarNode }[] = [
    ...response.folders.map((folder) => ({
      position: folder.position,
      order: folder.id,
      node: {
        type: 'folder' as const,
        folder,
        lists: listsByFolder.get(folder.id) ?? [],
      },
    })),
    ...topLists.map((list) => ({
      position: list.position,
      order: list.id,
      node: { type: 'list' as const, list },
    })),
  ]

  nodes.sort((a, b) => a.position - b.position || a.order - b.order)
  return nodes.map((item) => item.node)
}

// 左欄右側的未完成筆數:重複規則收合後算一筆;0 不放入;已歸檔清單不計入智慧檢視也不顯示筆數
export function sidebarCounts(
  tasks: Task[],
  response: ListsResponse,
  today: string,
  tags: Tag[] = [],
): Map<string, number> {
  const archivedListIds = new Set(response.archived.map((list) => list.id))
  const counts = new Map<string, number>()

  for (const view of ['inbox', 'today', 'next7', 'open'] as const) {
    const count = filterTasks(tasks, view, today, archivedListIds).tasks.length
    if (count > 0) {
      counts.set(view, count)
    }
  }

  for (const list of response.lists) {
    const count = filterTasks(tasks, { listId: list.id }, today, archivedListIds).tasks.length
    if (count > 0) {
      counts.set(`list:${list.id}`, count)
    }
  }

  for (const tag of tags) {
    const count = filterTasks(tasks, { tagId: tag.id }, today, archivedListIds).tasks.length
    if (count > 0) {
      counts.set(`tag:${tag.id}`, count)
    }
  }

  return counts
}

// 刪除清單時實際會進垃圾桶的筆數:清單內的任務,扣掉進行中規則在今天之後、未完成的實例(會被停止規則硬刪)
export function trashCountOnDeleteList(
  tasks: Task[],
  listId: number,
  today: string,
  activeRuleIds: ReadonlySet<number>,
): number {
  return tasks.filter((task) => {
    if (task.listId !== listId) {
      return false
    }
    const willHardDelete =
      task.recurrenceRuleId !== null &&
      activeRuleIds.has(task.recurrenceRuleId) &&
      task.completedAt === null &&
      task.occurrenceDate !== null &&
      task.occurrenceDate > today
    return !willHardDelete
  }).length
}
