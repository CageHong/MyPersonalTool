import type { ListsResponse, SidebarNode } from './lists'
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
