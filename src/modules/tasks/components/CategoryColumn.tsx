import { useEffect, useRef, useState, type MouseEvent } from 'react'
import ConfirmDialog from './ConfirmDialog'
import ListManageMenu, { type ManageTarget } from './ListManageMenu'
import ListNameDialog from './ListNameDialog'
import { formatLongDate } from '@/modules/tasks/lib/date'
import type { ApiError } from '@/modules/tasks/lib/errors'
import {
  LISTS_COLLAPSE_STORAGE_KEY,
  parseStoredListsCollapse,
  sidebarTree,
  trashCountOnDeleteList,
  type ListsResponse,
  type Selection,
  type TaskList,
} from '@/modules/tasks/lib/lists'
import type { Task } from '@/modules/tasks/lib/tasks'
import type { ViewId } from '@/modules/tasks/lib/views'
import styles from './CategoryColumn.module.css'

const TOP_VIEWS: { id: ViewId; label: string }[] = [
  { id: 'inbox', label: '收集箱' },
  { id: 'today', label: '今天' },
  { id: 'next7', label: '未來 7 天' },
  { id: 'open', label: '全部未完成' },
]

const BOTTOM_VIEWS: { id: ViewId; label: string }[] = [
  { id: 'done', label: '已完成' },
  { id: 'reminders', label: '提醒' },
  { id: 'trash', label: '垃圾桶' },
]

type NameDialogState =
  | { kind: 'create-list' }
  | { kind: 'create-folder' }
  | { kind: 'rename-list'; id: number; initialName: string }
  | { kind: 'rename-folder'; id: number; initialName: string }

type Props = {
  selection: Selection
  onSelect: (next: Selection) => void
  lists: ListsResponse
  counts: Map<string, number>
  tasks: Task[]
  activeRuleIds: ReadonlySet<number>
  today: string
  onCreateList: (name: string) => Promise<ApiError | null>
  onUpdateList: (
    id: number,
    patch: { name?: string; folderId?: number | null; archived?: boolean },
  ) => Promise<ApiError | null>
  onDeleteList: (id: number) => Promise<ApiError | null>
  onCreateFolder: (name: string) => Promise<ApiError | null>
  onUpdateFolder: (id: number, name: string) => Promise<ApiError | null>
  onDeleteFolder: (id: number) => Promise<ApiError | null>
}

export default function CategoryColumn({
  selection,
  onSelect,
  lists,
  counts,
  tasks,
  activeRuleIds,
  today,
  onCreateList,
  onUpdateList,
  onDeleteList,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
}: Props) {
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

  function persistCollapse(nextArchived: boolean, nextFolders: Set<number>) {
    try {
      window.localStorage.setItem(
        LISTS_COLLAPSE_STORAGE_KEY,
        JSON.stringify({ archived: nextArchived, folderIds: [...nextFolders] }),
      )
    } catch {
      // 存不了就只在這次瀏覽有效
    }
  }

  function toggleFolder(folderId: number) {
    const next = new Set(collapsedFolderIds)
    if (next.has(folderId)) {
      next.delete(folderId)
    } else {
      next.add(folderId)
    }
    setCollapsedFolderIds(next)
    persistCollapse(archivedCollapsed, next)
  }

  function toggleArchived() {
    const next = !archivedCollapsed
    setArchivedCollapsed(next)
    persistCollapse(next, collapsedFolderIds)
  }

  // 「＋」新增選單(新增清單 / 新增資料夾)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const addWrapperRef = useRef<HTMLDivElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!addMenuOpen) {
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!addWrapperRef.current?.contains(event.target as Node)) {
        setAddMenuOpen(false)
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setAddMenuOpen(false)
        addButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [addMenuOpen])

  // 管理選單(列尾 ⋯ 與右鍵共用)
  const [manageState, setManageState] = useState<{
    target: ManageTarget
    position: { top: number; left: number }
  } | null>(null)
  const dialogTriggerRef = useRef<HTMLElement | null>(null)

  const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null)
  const [deletingList, setDeletingList] = useState<TaskList | null>(null)

  function openManageFromButton(target: ManageTarget, button: HTMLButtonElement) {
    const rect = button.getBoundingClientRect()
    dialogTriggerRef.current = button
    setManageState({ target, position: { top: rect.bottom + 4, left: rect.left } })
  }

  function openManageFromContextMenu(target: ManageTarget, event: MouseEvent) {
    event.preventDefault()
    dialogTriggerRef.current = event.currentTarget as HTMLElement
    setManageState({ target, position: { top: event.clientY, left: event.clientX } })
  }

  function isViewCurrent(id: ViewId): boolean {
    return selection.kind === 'view' && selection.view === id
  }

  function isListCurrent(id: number): boolean {
    return selection.kind === 'list' && selection.listId === id
  }

  const tree = sidebarTree(lists)
  const trashCount =
    deletingList === null
      ? 0
      : trashCountOnDeleteList(tasks, deletingList.id, today, activeRuleIds)

  function renderListRow(list: TaskList, indented: boolean) {
    const current = isListCurrent(list.id)
    const count = list.archivedAt === null ? counts.get(`list:${list.id}`) : undefined
    const rowClasses = [
      styles.itemRow,
      indented ? styles.indented : '',
      current ? styles.current : '',
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div
        key={list.id}
        className={rowClasses}
        onContextMenu={(event) => openManageFromContextMenu({ type: 'list', list }, event)}
      >
        <button
          type="button"
          className={styles.rowButton}
          onClick={() => onSelect({ kind: 'list', listId: list.id })}
          aria-current={current}
        >
          <span className={styles.rowLabel}>{list.name}</span>
          {count !== undefined && <span className={styles.count}>{count}</span>}
        </button>
        <button
          type="button"
          className={styles.moreButton}
          aria-label={`管理清單「${list.name}」`}
          onClick={(event) => openManageFromButton({ type: 'list', list }, event.currentTarget)}
        >
          ⋯
        </button>
      </div>
    )
  }

  return (
    <div className={styles.column}>
      <ListNameDialog
        open={nameDialog !== null}
        title={
          nameDialog?.kind === 'create-list'
            ? '新增清單'
            : nameDialog?.kind === 'create-folder'
              ? '新增資料夾'
              : nameDialog?.kind === 'rename-list'
                ? '重新命名清單'
                : '重新命名資料夾'
        }
        initialName={
          nameDialog?.kind === 'rename-list' || nameDialog?.kind === 'rename-folder'
            ? nameDialog.initialName
            : ''
        }
        confirmLabel={
          nameDialog?.kind === 'create-list' || nameDialog?.kind === 'create-folder' ? '建立' : '儲存'
        }
        onSubmit={(name) => {
          if (nameDialog === null) {
            return Promise.resolve(null)
          }
          switch (nameDialog.kind) {
            case 'create-list':
              return onCreateList(name)
            case 'create-folder':
              return onCreateFolder(name)
            case 'rename-list':
              return onUpdateList(nameDialog.id, { name })
            case 'rename-folder':
              return onUpdateFolder(nameDialog.id, name)
          }
        }}
        onCancel={() => setNameDialog(null)}
        triggerRef={dialogTriggerRef}
      />

      <ConfirmDialog
        open={deletingList !== null}
        title={`刪除「${deletingList?.name ?? ''}」?`}
        description={
          trashCount > 0
            ? `裡面的 ${trashCount} 筆任務會移至垃圾桶，清單本身刪除後無法復原。`
            : '清單刪除後無法復原。'
        }
        confirmLabel="刪除"
        onConfirm={async () => {
          if (deletingList !== null) {
            await onDeleteList(deletingList.id)
          }
          setDeletingList(null)
        }}
        onCancel={() => setDeletingList(null)}
        triggerRef={dialogTriggerRef}
      />

      <ListManageMenu
        target={manageState?.target ?? null}
        position={manageState?.position ?? null}
        folders={lists.folders}
        onClose={() => setManageState(null)}
        onRename={(target) => {
          if (target.type === 'list') {
            setNameDialog({ kind: 'rename-list', id: target.list.id, initialName: target.list.name })
          } else {
            setNameDialog({
              kind: 'rename-folder',
              id: target.folder.id,
              initialName: target.folder.name,
            })
          }
        }}
        onMoveToFolder={(listId, folderId) => void onUpdateList(listId, { folderId })}
        onToggleArchive={(listId, archived) => void onUpdateList(listId, { archived })}
        onDelete={(target) => {
          if (target.type === 'list') {
            setDeletingList(target.list)
          } else {
            void onDeleteFolder(target.folder.id)
          }
        }}
      />

      <nav className={styles.views} aria-label="任務檢視與清單">
        <div className={styles.group}>
          {TOP_VIEWS.map((item) => {
            const current = isViewCurrent(item.id)
            const count = counts.get(item.id)
            return (
              <button
                key={item.id}
                type="button"
                className={current ? `${styles.view} ${styles.current}` : styles.view}
                onClick={() => onSelect({ kind: 'view', view: item.id })}
                aria-current={current}
              >
                <span className={styles.rowLabel}>{item.label}</span>
                {count !== undefined && <span className={styles.count}>{count}</span>}
              </button>
            )
          })}
        </div>

        <div className={styles.separator} role="separator" />

        <div className={styles.listsSection}>
          <div className={styles.sectionHeader} ref={addWrapperRef}>
            <span className={styles.sectionTitle}>清單</span>
            <button
              ref={addButtonRef}
              type="button"
              className={styles.addButton}
              aria-label="新增清單或資料夾"
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((open) => !open)}
            >
              ＋
            </button>
            {addMenuOpen && (
              <div className={styles.addMenu} role="menu" aria-label="新增">
                <button
                  type="button"
                  className={styles.addOption}
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false)
                    dialogTriggerRef.current = addButtonRef.current
                    setNameDialog({ kind: 'create-list' })
                  }}
                >
                  新增清單
                </button>
                <button
                  type="button"
                  className={styles.addOption}
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false)
                    dialogTriggerRef.current = addButtonRef.current
                    setNameDialog({ kind: 'create-folder' })
                  }}
                >
                  新增資料夾
                </button>
              </div>
            )}
          </div>

          {tree.map((node) => {
            if (node.type === 'list') {
              return renderListRow(node.list, false)
            }
            const collapsed = collapsedFolderIds.has(node.folder.id)
            return (
              <div key={node.folder.id} className={styles.folderGroup}>
                <div
                  className={styles.itemRow}
                  onContextMenu={(event) =>
                    openManageFromContextMenu({ type: 'folder', folder: node.folder }, event)
                  }
                >
                  <button
                    type="button"
                    className={styles.rowButton}
                    onClick={() => toggleFolder(node.folder.id)}
                    aria-expanded={!collapsed}
                  >
                    <span className={styles.chevron} aria-hidden="true">
                      {collapsed ? '▸' : '▾'}
                    </span>
                    <span className={styles.rowLabel}>{node.folder.name}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.moreButton}
                    aria-label={`管理資料夾「${node.folder.name}」`}
                    onClick={(event) =>
                      openManageFromButton({ type: 'folder', folder: node.folder }, event.currentTarget)
                    }
                  >
                    ⋯
                  </button>
                </div>

                {!collapsed && node.lists.map((list) => renderListRow(list, true))}
              </div>
            )
          })}
        </div>

        <div className={styles.separator} role="separator" />

        <div className={styles.group}>
          <button
            type="button"
            className={isViewCurrent('habits') ? `${styles.view} ${styles.current}` : styles.view}
            onClick={() => onSelect({ kind: 'view', view: 'habits' })}
            aria-current={isViewCurrent('habits')}
          >
            <span className={styles.rowLabel}>習慣</span>
          </button>
        </div>

        <div className={styles.bottomGroup}>
          {lists.archived.length > 0 && (
            <div className={styles.archivedSection}>
              <button
                type="button"
                className={styles.archivedToggle}
                onClick={toggleArchived}
                aria-expanded={!archivedCollapsed}
              >
                <span className={styles.chevron} aria-hidden="true">
                  {archivedCollapsed ? '▸' : '▾'}
                </span>
                <span className={styles.rowLabel}>已歸檔</span>
              </button>
              {!archivedCollapsed && lists.archived.map((list) => renderListRow(list, true))}
            </div>
          )}

          {BOTTOM_VIEWS.map((item) => {
            const current = isViewCurrent(item.id)
            return (
              <button
                key={item.id}
                type="button"
                className={current ? `${styles.view} ${styles.current}` : styles.view}
                onClick={() => onSelect({ kind: 'view', view: item.id })}
                aria-current={current}
              >
                <span className={styles.rowLabel}>{item.label}</span>
              </button>
            )
          })}
        </div>
      </nav>

      <p className={styles.today}>{formatLongDate(today)}</p>
    </div>
  )
}
