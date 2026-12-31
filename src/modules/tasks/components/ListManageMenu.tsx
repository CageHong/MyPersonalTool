import { useEffect, useId, useRef } from 'react'
import type { ListFolder, TaskList } from '@/modules/tasks/lib/lists'
import type { Tag } from '@/modules/tasks/lib/tags'
import styles from './ListManageMenu.module.css'

export type ManageTarget =
  | { type: 'list'; list: TaskList }
  | { type: 'folder'; folder: ListFolder }
  | { type: 'tag'; tag: Tag }

type Props = {
  target: ManageTarget | null
  position: { top: number; left: number } | null
  folders: ListFolder[]
  onClose: () => void
  onRename: (target: ManageTarget) => void
  onMoveToFolder: (listId: number, folderId: number | null) => void
  onToggleArchive: (listId: number, archived: boolean) => void
  onDelete: (target: ManageTarget) => void
}

export default function ListManageMenu({
  target,
  position,
  folders,
  onClose,
  onRename,
  onMoveToFolder,
  onToggleArchive,
  onDelete,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null)
  const moveLabelId = useId()

  useEffect(() => {
    if (target === null) {
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose()
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, target])

  if (target === null || position === null) {
    return null
  }

  const style = {
    top: `${Math.min(position.top, typeof window !== 'undefined' ? window.innerHeight - 240 : position.top)}px`,
    left: `${Math.min(position.left, typeof window !== 'undefined' ? window.innerWidth - 180 : position.left)}px`,
  }

  if (target.type === 'folder' || target.type === 'tag') {
    const label =
      target.type === 'folder' ? `管理資料夾「${target.folder.name}」` : `管理標籤「${target.tag.name}」`
    return (
      <div
        ref={menuRef}
        className={styles.menu}
        style={style}
        role="menu"
        aria-label={label}
      >
        <button
          type="button"
          className={styles.option}
          role="menuitem"
          onClick={() => {
            onClose()
            onRename(target)
          }}
        >
          改名
        </button>
        <button
          type="button"
          className={`${styles.option} ${styles.destructive}`}
          role="menuitem"
          onClick={() => {
            onClose()
            onDelete(target)
          }}
        >
          刪除
        </button>
      </div>
    )
  }

  const { list } = target
  const isArchived = list.archivedAt !== null
  const moveTargets = folders.filter((folder) => folder.id !== list.folderId)

  if (isArchived) {
    return (
      <div
        ref={menuRef}
        className={styles.menu}
        style={style}
        role="menu"
        aria-label={`管理清單「${list.name}」`}
      >
        <button
          type="button"
          className={styles.option}
          role="menuitem"
          onClick={() => {
            onClose()
            onToggleArchive(list.id, false)
          }}
        >
          取消歸檔
        </button>
        <button
          type="button"
          className={`${styles.option} ${styles.destructive}`}
          role="menuitem"
          onClick={() => {
            onClose()
            onDelete(target)
          }}
        >
          刪除
        </button>
      </div>
    )
  }

  return (
    <div
      ref={menuRef}
      className={styles.menu}
      style={style}
      role="menu"
      aria-label={`管理清單「${list.name}」`}
    >
      <button
        type="button"
        className={styles.option}
        role="menuitem"
        onClick={() => {
          onClose()
          onRename(target)
        }}
      >
        改名
      </button>

      {(list.folderId !== null || moveTargets.length > 0) && (
        <div className={styles.group} role="group" aria-labelledby={moveLabelId}>
          <span id={moveLabelId} className={styles.heading}>
            移到資料夾
          </span>
          {list.folderId !== null && (
            <button
              type="button"
              className={styles.option}
              role="menuitem"
              onClick={() => {
                onClose()
                onMoveToFolder(list.id, null)
              }}
            >
              移出資料夾
            </button>
          )}
          {moveTargets.map((folder) => (
            <button
              key={folder.id}
              type="button"
              className={styles.option}
              role="menuitem"
              onClick={() => {
                onClose()
                onMoveToFolder(list.id, folder.id)
              }}
            >
              {folder.name}
            </button>
          ))}
        </div>
      )}

      <div className={styles.divider} role="separator" />

      <button
        type="button"
        className={styles.option}
        role="menuitem"
        onClick={() => {
          onClose()
          onToggleArchive(list.id, true)
        }}
      >
        歸檔
      </button>
      <button
        type="button"
        className={`${styles.option} ${styles.destructive}`}
        role="menuitem"
        onClick={() => {
          onClose()
          onDelete(target)
        }}
      >
        刪除
      </button>
    </div>
  )
}
