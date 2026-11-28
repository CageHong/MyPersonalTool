import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { sidebarTree, type ListsResponse } from '@/modules/tasks/lib/lists'
import styles from './ListPickerMenu.module.css'

type OptionsProps = {
  lists: ListsResponse
  currentListId: number | null
  onSelect: (listId: number | null) => void
}

// 右欄「清單」下拉選單與中欄任務列右鍵選單共用這份選項列表:只列收集箱與未歸檔清單
export function ListPickerOptions({ lists, currentListId, onSelect }: OptionsProps) {
  const tree = sidebarTree(lists)

  return (
    <>
      <button
        type="button"
        className={styles.option}
        role="menuitemradio"
        aria-checked={currentListId === null}
        onClick={() => onSelect(null)}
      >
        收集箱
      </button>

      {tree.map((node) => {
        if (node.type === 'list') {
          return (
            <button
              key={node.list.id}
              type="button"
              className={styles.option}
              role="menuitemradio"
              aria-checked={currentListId === node.list.id}
              onClick={() => onSelect(node.list.id)}
            >
              {node.list.name}
            </button>
          )
        }

        if (node.lists.length === 0) {
          return null
        }

        return (
          <div key={node.folder.id} className={styles.group} role="group" aria-label={node.folder.name}>
            <span className={styles.heading}>{node.folder.name}</span>
            {node.lists.map((list) => (
              <button
                key={list.id}
                type="button"
                className={`${styles.option} ${styles.indented}`}
                role="menuitemradio"
                aria-checked={currentListId === list.id}
                onClick={() => onSelect(list.id)}
              >
                {list.name}
              </button>
            ))}
          </div>
        )
      })}
    </>
  )
}

type DropdownProps = {
  value: number | null
  lists: ListsResponse
  onSelect: (listId: number | null) => void
}

// 右欄的「清單」選單:點觸發鈕展開,選取後關閉
export function ListPickerDropdown({ value, lists, onSelect }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  const currentName =
    value === null
      ? '收集箱'
      : (lists.lists.find((l) => l.id === value)?.name ??
        lists.archived.find((l) => l.id === value)?.name ??
        '收集箱')

  return (
    <div className={styles.wrapper} ref={wrapperRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`清單:${currentName}`}
      >
        {currentName}
      </button>

      {open && (
        <div className={styles.menu} role="menu" aria-label="選擇清單">
          <ListPickerOptions
            lists={lists}
            currentListId={value}
            onSelect={(nextListId) => {
              setOpen(false)
              if (nextListId !== value) {
                onSelect(nextListId)
              }
            }}
          />
        </div>
      )}
    </div>
  )
}

type ContextMenuProps = {
  open: boolean
  position: { top: number; left: number } | null
  currentListId: number | null
  lists: ListsResponse
  onClose: () => void
  onSelect: (listId: number | null) => void
}

// 中欄任務列的右鍵選單:在游標座標開啟「移到清單」
export function TaskContextMenu({
  open,
  position,
  currentListId,
  lists,
  onClose,
  onSelect,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose()
      }
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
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
  }, [onClose, open])

  if (!open || position === null) {
    return null
  }

  const style = {
    top: `${Math.min(position.top, typeof window !== 'undefined' ? window.innerHeight - 260 : position.top)}px`,
    left: `${Math.min(position.left, typeof window !== 'undefined' ? window.innerWidth - 180 : position.left)}px`,
  }

  return (
    <div
      ref={menuRef}
      className={styles.contextMenu}
      style={style}
      role="menu"
      aria-label="移到清單"
    >
      <span className={styles.heading}>移到清單</span>
      <ListPickerOptions
        lists={lists}
        currentListId={currentListId}
        onSelect={(nextListId) => {
          onClose()
          if (nextListId !== currentListId) {
            onSelect(nextListId)
          }
        }}
      />
    </div>
  )
}
