import {
  PointerSensor,
  TouchSensor,
  type PointerSensorOptions,
  type TouchSensorOptions,
} from '@dnd-kit/core'
import type { ListFolder, TaskList } from '@/modules/tasks/lib/lists'
import type { Task } from '@/modules/tasks/lib/tasks'

// 寫入排隊中不能開始拖曳:感應器在按下的當下問一次 isBlocked(),是 true 就不啟動。
// 這是 dnd-kit 的啟動判斷,不是 DOM 的 disabled 屬性,列照常可以聚焦、可以點。
type Guard = { isBlocked?: () => boolean }

// 滑鼠／觸控筆用 GuardedPointerSensor(移動超過 5px 啟動);遇到 touch 事件不啟動,交給 GuardedTouchSensor
export class GuardedPointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: (event: React.PointerEvent, options: PointerSensorOptions & Guard) => {
        if (event.pointerType === 'touch') {
          return false
        }
        return options.isBlocked?.() === true
          ? false
          : PointerSensor.activators[0].handler(event, options)
      },
    },
  ]
}

// 觸控長按 250ms 啟動,避免與頁面捲動衝突
export class GuardedTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: 'onTouchStart' as const,
      handler: (event: React.TouchEvent, options: TouchSensorOptions & Guard) =>
        options.isBlocked?.() === true
          ? false
          : TouchSensor.activators[0].handler(event, options),
    },
  ]
}

export const DROP_INBOX_ID = 'drop:inbox'
export const DROP_TOP_LEVEL_END_ID = 'drop:top-level-end'

export function sidebarListId(id: number): string {
  return `sidebar:list:${id}`
}

export function sidebarFolderId(id: number): string {
  return `sidebar:folder:${id}`
}

export function folderEndDropId(folderId: number): string {
  return `drop:folder-end:${folderId}`
}

export function taskDragId(id: number): string {
  return `task:${id}`
}

export type ActiveDrag =
  | { kind: 'sidebar-list'; list: TaskList }
  | { kind: 'sidebar-folder'; folder: ListFolder }
  | { kind: 'task'; task: Task }

export type SidebarDropTargetData =
  | { kind: 'inbox' }
  | { kind: 'top-level-end' }
  | { kind: 'folder-end'; folderId: number }
  | { kind: 'sidebar-list'; list: TaskList }
  | { kind: 'sidebar-folder'; folder: ListFolder }
