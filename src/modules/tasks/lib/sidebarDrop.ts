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

export type SidebarHover =
  | {
      kind: 'line'
      anchorKey: string
      position: 'before' | 'after'
      depth: 0 | 1
      target: SidebarDropTarget
    }
  | {
      kind: 'folder'
      folderId: number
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
 * 依扁平清單、被拖項、游標所在項與垂直比例（0 頂、1 底）決定白線或放進資料夾的落點與目標。
 */
export function resolveSidebarHover(
  flat: FlatSidebarItem[],
  activeKey: string,
  overKey: string,
  ratio: number,
): SidebarHover | null {
  if (activeKey === overKey) {
    return null
  }
  const activeItem = flat.find((item) => item.key === activeKey)
  const overIndex = flat.findIndex((item) => item.key === overKey)
  if (activeItem === undefined || overIndex === -1) {
    return null
  }
  const overItem = flat[overIndex]

  const topLevelIndexOf = (anchorKey: string, position: 'before' | 'after'): number => {
    let count = 0
    for (const item of flat) {
      if (item.key === anchorKey) {
        if (position === 'after' && item.depth === 0 && item.key !== activeKey) {
          count += 1
        }
        break
      }
      if (item.depth === 0 && item.key !== activeKey) {
        count += 1
      }
    }
    return count
  }

  const folderIndexOf = (
    folderId: number,
    anchorKey: string,
    position: 'before' | 'after',
  ): number => {
    let count = 0
    for (const item of flat) {
      if (item.key === anchorKey) {
        if (position === 'after' && item.folderId === folderId && item.key !== activeKey) {
          count += 1
        }
        break
      }
      if (item.folderId === folderId && item.key !== activeKey) {
        count += 1
      }
    }
    return count
  }

  if (activeItem.type === 'folder') {
    if (overItem.type === 'list' && overItem.folderId !== null) {
      const anchorKey = `folder:${overItem.folderId}`
      return {
        kind: 'line',
        anchorKey,
        position: 'after',
        depth: 0,
        target: { folderId: null, index: topLevelIndexOf(anchorKey, 'after') },
      }
    }
    const position: 'before' | 'after' = ratio < 0.5 ? 'before' : 'after'
    return {
      kind: 'line',
      anchorKey: overItem.key,
      position,
      depth: 0,
      target: { folderId: null, index: topLevelIndexOf(overItem.key, position) },
    }
  }

  if (overItem.type === 'list') {
    const position: 'before' | 'after' = ratio < 0.5 ? 'before' : 'after'
    if (overItem.folderId === null) {
      return {
        kind: 'line',
        anchorKey: overItem.key,
        position,
        depth: 0,
        target: { folderId: null, index: topLevelIndexOf(overItem.key, position) },
      }
    }
    return {
      kind: 'line',
      anchorKey: overItem.key,
      position,
      depth: 1,
      target: {
        folderId: overItem.folderId,
        index: folderIndexOf(overItem.folderId, overItem.key, position),
      },
    }
  }

  if (ratio < 0.25) {
    return {
      kind: 'line',
      anchorKey: overItem.key,
      position: 'before',
      depth: 0,
      target: { folderId: null, index: topLevelIndexOf(overItem.key, 'before') },
    }
  }

  if (ratio > 0.75) {
    if (!overItem.collapsed && overItem.childCount > 0) {
      const firstChild = flat[overIndex + 1]
      if (firstChild !== undefined) {
        return {
          kind: 'line',
          anchorKey: firstChild.key,
          position: 'before',
          depth: 1,
          target: {
            folderId: overItem.id,
            index: folderIndexOf(overItem.id, firstChild.key, 'before'),
          },
        }
      }
    }
    return {
      kind: 'line',
      anchorKey: overItem.key,
      position: 'after',
      depth: 0,
      target: { folderId: null, index: topLevelIndexOf(overItem.key, 'after') },
    }
  }

  return {
    kind: 'folder',
    folderId: overItem.id,
    target: { folderId: overItem.id, index: overItem.childCount },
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
  // 子任務的清單跟著母任務,不能單獨移動(decisions §6g)
  if (task.parentTaskId !== null) {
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
