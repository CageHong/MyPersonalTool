import { arrayMove } from '@dnd-kit/sortable'
import type { ListFolder, ListsResponse, SidebarNode, TaskList } from './lists'
import type { Task } from './tasks'

export type SidebarItemRef = { type: 'list' | 'folder'; id: number }

export type SidebarDropTarget = { folderId: number | null; index: number }

export type SidebarDropPlan = {
  folderChange: { listId: number; folderId: number | null } | null
  order: {
    folderId: number | null
    items: SidebarItemRef[]
  }
}

export type TaskDropTarget = { listId: number | null }

export type TaskDropPlan =
  | { kind: 'task'; taskId: number; listId: number | null }
  | { kind: 'rule'; ruleId: number; listId: number | null }

function locateActive(
  tree: SidebarNode[],
  active: SidebarItemRef,
): { sourceFolderId: number | null } | null {
  if (active.type === 'folder') {
    const exists = tree.some((node) => node.type === 'folder' && node.folder.id === active.id)
    return exists ? { sourceFolderId: null } : null
  }
  for (const node of tree) {
    if (node.type === 'list' && node.list.id === active.id) {
      return { sourceFolderId: null }
    }
    if (node.type === 'folder' && node.lists.some((list) => list.id === active.id)) {
      return { sourceFolderId: node.folder.id }
    }
  }
  return null
}

function itemsInLayer(tree: SidebarNode[], folderId: number | null): SidebarItemRef[] | null {
  if (folderId === null) {
    return tree.map((node) =>
      node.type === 'folder'
        ? { type: 'folder', id: node.folder.id }
        : { type: 'list', id: node.list.id },
    )
  }
  const folderNode = tree.find((node) => node.type === 'folder' && node.folder.id === folderId)
  if (folderNode === undefined || folderNode.type !== 'folder') {
    return null
  }
  return folderNode.lists.map((list) => ({ type: 'list', id: list.id }))
}

function sameOrder(a: SidebarItemRef[], b: SidebarItemRef[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  return a.every((item, index) => item.type === b[index].type && item.id === b[index].id)
}

/**
 * 計算左欄清單／資料夾拖放後的寫入計畫。
 * target.index 為拿掉被拖項目後，在目標層的插入位置；超出範圍時會夾在層內。
 */
export function planSidebarDrop(
  tree: SidebarNode[],
  active: SidebarItemRef,
  target: SidebarDropTarget,
): SidebarDropPlan | null {
  const located = locateActive(tree, active)
  if (located === null) {
    return null
  }
  if (active.type === 'folder' && target.folderId !== null) {
    return null
  }

  const currentItems = itemsInLayer(tree, target.folderId)
  if (currentItems === null) {
    return null
  }

  const remaining = currentItems.filter(
    (item) => !(item.type === active.type && item.id === active.id),
  )
  const clampedIndex = Math.max(0, Math.min(target.index, remaining.length))
  const nextItems = [
    ...remaining.slice(0, clampedIndex),
    active,
    ...remaining.slice(clampedIndex),
  ]

  const folderChanged = active.type === 'list' && located.sourceFolderId !== target.folderId
  if (!folderChanged && sameOrder(currentItems, nextItems)) {
    return null
  }

  return {
    folderChange: folderChanged ? { listId: active.id, folderId: target.folderId } : null,
    order: {
      folderId: target.folderId,
      items: nextItems,
    },
  }
}

export type FlatSidebarItem =
  | {
      key: string
      type: 'list'
      id: number
      depth: 0 | 1
      folderId: number | null
      collapsed: false
      childCount: 0
      list: TaskList
    }
  | {
      key: string
      type: 'folder'
      id: number
      depth: 0
      folderId: null
      collapsed: boolean
      childCount: number
      folder: ListFolder
    }

export type SidebarProjection = {
  depth: 0 | 1
  target: SidebarDropTarget
}

/**
 * 把左欄樹狀結構攤平成單一可排序清單（含收合狀態與子清單數）。
 */
export function flattenSidebar(
  tree: SidebarNode[],
  collapsedFolderIds: ReadonlySet<number>,
): FlatSidebarItem[] {
  const result: FlatSidebarItem[] = []
  for (const node of tree) {
    if (node.type === 'list') {
      result.push({
        key: `list:${node.list.id}`,
        type: 'list',
        id: node.list.id,
        depth: 0,
        folderId: null,
        collapsed: false,
        childCount: 0,
        list: node.list,
      })
    } else {
      const collapsed = collapsedFolderIds.has(node.folder.id)
      result.push({
        key: `folder:${node.folder.id}`,
        type: 'folder',
        id: node.folder.id,
        depth: 0,
        folderId: null,
        collapsed,
        childCount: node.lists.length,
        folder: node.folder,
      })
      if (!collapsed) {
        for (const list of node.lists) {
          result.push({
            key: `list:${list.id}`,
            type: 'list',
            id: list.id,
            depth: 1,
            folderId: node.folder.id,
            collapsed: false,
            childCount: 0,
            list,
          })
        }
      }
    }
  }
  return result
}

/**
 * 依扁平清單、被拖項、游標所在項與水平位移推算放下後的縮排深度與 planSidebarDrop 目標。
 */
export function projectSidebarDrop(
  flat: FlatSidebarItem[],
  activeKey: string,
  overKey: string,
  offsetX: number,
  indentWidth: number,
): SidebarProjection | null {
  const activeIndex = flat.findIndex((item) => item.key === activeKey)
  const overIndex = flat.findIndex((item) => item.key === overKey)
  if (activeIndex === -1 || overIndex === -1) {
    return null
  }

  const activeItem = flat[activeIndex]
  if (activeItem.type === 'folder') {
    const newItems = arrayMove(flat, activeIndex, overIndex)
    let topLevelIndex = 0
    for (let i = 0; i < overIndex; i += 1) {
      if (newItems[i].depth === 0 && newItems[i].key !== activeItem.key) {
        topLevelIndex += 1
      }
    }
    return { depth: 0, target: { folderId: null, index: topLevelIndex } }
  }

  const newItems = arrayMove(flat, activeIndex, overIndex)
  const previousItem = overIndex > 0 ? newItems[overIndex - 1] : undefined
  const nextItem = overIndex + 1 < newItems.length ? newItems[overIndex + 1] : undefined

  const maxDepth: 0 | 1 =
    previousItem !== undefined && (previousItem.type === 'folder' || previousItem.depth === 1)
      ? 1
      : 0
  const minDepth: 0 | 1 = nextItem !== undefined && nextItem.depth === 1 ? 1 : 0

  const dragDepth = indentWidth > 0 ? Math.round(offsetX / indentWidth) : 0
  const rawDepth = activeItem.depth + dragDepth
  const depth: 0 | 1 = Math.max(minDepth, Math.min(rawDepth, maxDepth)) === 1 ? 1 : 0

  if (depth === 0) {
    let topLevelIndex = 0
    for (let i = 0; i < overIndex; i += 1) {
      if (newItems[i].depth === 0 && newItems[i].key !== activeItem.key) {
        topLevelIndex += 1
      }
    }
    return { depth: 0, target: { folderId: null, index: topLevelIndex } }
  }

  for (let i = overIndex - 1; i >= 0; i -= 1) {
    const candidate = newItems[i]
    if (candidate.type === 'folder') {
      if (candidate.collapsed) {
        return { depth: 1, target: { folderId: candidate.id, index: candidate.childCount } }
      }
      let folderIndex = 0
      for (let j = i + 1; j < overIndex; j += 1) {
        if (newItems[j].depth === 1 && newItems[j].key !== activeItem.key) {
          folderIndex += 1
        }
      }
      return { depth: 1, target: { folderId: candidate.id, index: folderIndex } }
    }
  }

  return null
}

/**
 * 計算中欄任務拖到左欄收集箱或未歸檔清單的寫入計畫。
 */
export function planTaskDrop(
  task: Task,
  target: TaskDropTarget,
  lists: ListsResponse,
): TaskDropPlan | null {
  if (task.recurrenceRuleId !== null && task.completedAt !== null) {
    return null
  }
  if (task.listId === target.listId) {
    return null
  }
  if (target.listId !== null && !lists.lists.some((list) => list.id === target.listId)) {
    return null
  }
  if (task.recurrenceRuleId !== null) {
    return { kind: 'rule', ruleId: task.recurrenceRuleId, listId: target.listId }
  }
  return { kind: 'task', taskId: task.id, listId: target.listId }
}
