import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import ConfirmDialog from './ConfirmDialog'
import ListManageMenu, { type ManageTarget } from './ListManageMenu'
import ListNameDialog from './ListNameDialog'
import {
  DROP_INBOX_ID,
  DROP_TOP_LEVEL_END_ID,
  folderEndDropId,
  sidebarFolderId,
  sidebarListId,
  type ActiveDrag,
} from './sidebarDnd'
import { formatLongDate } from '@/modules/tasks/lib/date'
import type { ApiError } from '@/modules/tasks/lib/errors'
import {
  LISTS_COLLAPSE_STORAGE_KEY,
  parseStoredListsCollapse,
  sidebarTree,
  trashCountOnDeleteList,
  type ListFolder,
  type ListsResponse,
  type Selection,
  type TaskList,
} from '@/modules/tasks/lib/lists'
import { planTaskDrop } from '@/modules/tasks/lib/sidebarDrop'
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
  activeDrag: ActiveDrag | null
  overId: string | null
  tempExpandedFolderIds: ReadonlySet<number>
  expandFolderRef: MutableRefObject<((folderId: number) => void) | null>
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

function InboxDroppableButton({
  current,
  count,
  eligible,
  isHovered,
  onSelect,
}: {
  current: boolean
  count: number | undefined
  eligible: boolean
  isHovered: boolean
  onSelect: () => void
}) {
  const { setNodeRef } = useDroppable({
    id: DROP_INBOX_ID,
    data: { kind: 'inbox' },
  })
  const classes = [
    styles.view,
    current ? styles.current : '',
    eligible ? styles.dropEligible : '',
    eligible && isHovered ? styles.dropOver : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={classes}
      onClick={onSelect}
      aria-current={current}
    >
      <span className={styles.rowLabel}>收集箱</span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </button>
  )
}

function SortableListRow({
  list,
  indented,
  current,
  count,
  isDraggingTask,
  eligible,
  isHovered,
  onSelect,
  onContextMenu,
  onOpenManage,
}: {
  list: TaskList
  indented: boolean
  current: boolean
  count: number | undefined
  isDraggingTask: boolean
  eligible: boolean
  isHovered: boolean
  onSelect: () => void
  onContextMenu: (event: MouseEvent) => void
  onOpenManage: (button: HTMLButtonElement) => void
}) {
  const id = sidebarListId(list.id)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    data: { kind: 'sidebar-list', list },
  })

  const rowClasses = [
    styles.itemRow,
    styles.draggableRow,
    indented ? styles.indented : '',
    current ? styles.current : '',
    isDragging ? styles.dragging : '',
    eligible && !isDragging ? styles.dropEligible : '',
    eligible && isHovered && !isDragging ? styles.dropOver : '',
  ]
    .filter(Boolean)
    .join(' ')

  const style = isDraggingTask
    ? undefined
    : {
        transform: CSS.Translate.toString(transform),
        transition,
      }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={rowClasses}
      onContextMenu={onContextMenu}
      {...listeners}
    >
      <button type="button" className={styles.rowButton} onClick={onSelect} aria-current={current}>
        <span className={styles.rowLabel}>{list.name}</span>
        {count !== undefined && <span className={styles.count}>{count}</span>}
      </button>
      <button
        type="button"
        className={styles.moreButton}
        aria-label={`管理清單「${list.name}」`}
        onClick={(event) => onOpenManage(event.currentTarget)}
      >
        ⋯
      </button>
    </div>
  )
}

function FolderEndDropZone({ folderId, isHovered }: { folderId: number; isHovered: boolean }) {
  const { setNodeRef } = useDroppable({
    id: folderEndDropId(folderId),
    data: { kind: 'folder-end', folderId },
  })
  return (
    <div
      ref={setNodeRef}
      className={isHovered ? `${styles.dropSlot} ${styles.dropSlotOver}` : styles.dropSlot}
      aria-hidden="true"
    />
  )
}

function TopLevelEndDropZone({ isHovered }: { isHovered: boolean }) {
  const { setNodeRef } = useDroppable({
    id: DROP_TOP_LEVEL_END_ID,
    data: { kind: 'top-level-end' },
  })
  return (
    <div
      ref={setNodeRef}
      className={isHovered ? `${styles.dropSlot} ${styles.dropSlotOver}` : styles.dropSlot}
      aria-hidden="true"
    />
  )
}

function SortableFolderGroup({
  folder,
  collapsed,
  isDraggingTask,
  eligible,
  isHovered,
  onToggle,
  onContextMenu,
  onOpenManage,
  children,
}: {
  folder: ListFolder
  collapsed: boolean
  isDraggingTask: boolean
  eligible: boolean
  isHovered: boolean
  onToggle: () => void
  onContextMenu: (event: MouseEvent) => void
  onOpenManage: (button: HTMLButtonElement) => void
  children: ReactNode
}) {
  const id = sidebarFolderId(folder.id)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    data: { kind: 'sidebar-folder', folder },
  })

  const headerClasses = [
    styles.itemRow,
    styles.draggableRow,
    eligible && !isDragging ? styles.dropEligible : '',
    eligible && isHovered && !isDragging ? styles.dropOver : '',
  ]
    .filter(Boolean)
    .join(' ')

  const groupClasses = [styles.folderGroup, isDragging ? styles.dragging : '']
    .filter(Boolean)
    .join(' ')

  const style = isDraggingTask
    ? undefined
    : {
        transform: CSS.Translate.toString(transform),
        transition,
      }

  return (
    <div ref={setNodeRef} style={style} className={groupClasses}>
      <div className={headerClasses} onContextMenu={onContextMenu} {...listeners}>
        <button
          type="button"
          className={styles.rowButton}
          onClick={onToggle}
          aria-expanded={!collapsed}
        >
          <span className={styles.chevron} aria-hidden="true">
            {collapsed ? '▸' : '▾'}
          </span>
          <span className={styles.rowLabel}>{folder.name}</span>
        </button>
        <button
          type="button"
          className={styles.moreButton}
          aria-label={`管理資料夾「${folder.name}」`}
          onClick={(event) => onOpenManage(event.currentTarget)}
        >
          ⋯
        </button>
      </div>
      {children}
    </div>
  )
}

export default function CategoryColumn({
  selection,
  onSelect,
  lists,
  counts,
  tasks,
  activeRuleIds,
  today,
  activeDrag,
  overId,
  tempExpandedFolderIds,
  expandFolderRef,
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

  useEffect(() => {
    expandFolderRef.current = (folderId: number) => {
      setCollapsedFolderIds((prev) => {
        if (!prev.has(folderId)) {
          return prev
        }
        const next = new Set(prev)
        next.delete(folderId)
        persistCollapse(archivedCollapsed, next)
        return next
      })
    }
    return () => {
      expandFolderRef.current = null
    }
  }, [archivedCollapsed, expandFolderRef])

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
  const isDraggingTask = activeDrag?.kind === 'task'
  const topLevelIds = tree.map((node) =>
    node.type === 'folder' ? sidebarFolderId(node.folder.id) : sidebarListId(node.list.id),
  )

  function isListEligible(list: TaskList): boolean {
    if (activeDrag === null || list.archivedAt !== null) {
      return false
    }
    if (activeDrag.kind === 'task') {
      return planTaskDrop(activeDrag.task, { listId: list.id }, lists) !== null
    }
    if (activeDrag.kind === 'sidebar-list') {
      return activeDrag.list.id !== list.id
    }
    return list.folderId === null
  }

  const inboxEligible =
    activeDrag?.kind === 'task' && planTaskDrop(activeDrag.task, { listId: null }, lists) !== null

  const trashCount =
    deletingList === null
      ? 0
      : trashCountOnDeleteList(tasks, deletingList.id, today, activeRuleIds)

  function renderArchivedListRow(list: TaskList) {
    const current = isListCurrent(list.id)
    const rowClasses = [styles.itemRow, styles.indented, current ? styles.current : '']
      .filter(Boolean)
      .join(' ')

    return (
      <div
        key={sidebarListId(list.id)}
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
            if (item.id === 'inbox') {
              return (
                <InboxDroppableButton
                  key={item.id}
                  current={current}
                  count={count}
                  eligible={inboxEligible}
                  isHovered={overId === DROP_INBOX_ID}
                  onSelect={() => onSelect({ kind: 'view', view: item.id })}
                />
              )
            }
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

          <SortableContext
            items={isDraggingTask ? [] : topLevelIds}
            strategy={verticalListSortingStrategy}
          >
            {tree.map((node) => {
              if (node.type === 'list') {
                const list = node.list
                return (
                  <SortableListRow
                    key={sidebarListId(list.id)}
                    list={list}
                    indented={false}
                    current={isListCurrent(list.id)}
                    count={counts.get(`list:${list.id}`)}
                    isDraggingTask={isDraggingTask}
                    eligible={isListEligible(list)}
                    isHovered={overId === sidebarListId(list.id)}
                    onSelect={() => onSelect({ kind: 'list', listId: list.id })}
                    onContextMenu={(event) =>
                      openManageFromContextMenu({ type: 'list', list }, event)
                    }
                    onOpenManage={(button) => openManageFromButton({ type: 'list', list }, button)}
                  />
                )
              }
              const collapsed =
                collapsedFolderIds.has(node.folder.id) &&
                !tempExpandedFolderIds.has(node.folder.id)
              const folderListIds = node.lists.map((list) => sidebarListId(list.id))
              const folderEligible =
                activeDrag?.kind === 'sidebar-list' ||
                (activeDrag?.kind === 'sidebar-folder' && activeDrag.folder.id !== node.folder.id)

              return (
                <SortableFolderGroup
                  key={sidebarFolderId(node.folder.id)}
                  folder={node.folder}
                  collapsed={collapsed}
                  isDraggingTask={isDraggingTask}
                  eligible={folderEligible}
                  isHovered={overId === sidebarFolderId(node.folder.id)}
                  onToggle={() => toggleFolder(node.folder.id)}
                  onContextMenu={(event) =>
                    openManageFromContextMenu({ type: 'folder', folder: node.folder }, event)
                  }
                  onOpenManage={(button) =>
                    openManageFromButton({ type: 'folder', folder: node.folder }, button)
                  }
                >
                  {!collapsed && (
                    <SortableContext
                      items={isDraggingTask ? [] : folderListIds}
                      strategy={verticalListSortingStrategy}
                    >
                      {node.lists.map((list) => (
                        <SortableListRow
                          key={sidebarListId(list.id)}
                          list={list}
                          indented
                          current={isListCurrent(list.id)}
                          count={counts.get(`list:${list.id}`)}
                          isDraggingTask={isDraggingTask}
                          eligible={isListEligible(list)}
                          isHovered={overId === sidebarListId(list.id)}
                          onSelect={() => onSelect({ kind: 'list', listId: list.id })}
                          onContextMenu={(event) =>
                            openManageFromContextMenu({ type: 'list', list }, event)
                          }
                          onOpenManage={(button) =>
                            openManageFromButton({ type: 'list', list }, button)
                          }
                        />
                      ))}
                      {activeDrag?.kind === 'sidebar-list' && (
                        <FolderEndDropZone
                          folderId={node.folder.id}
                          isHovered={overId === folderEndDropId(node.folder.id)}
                        />
                      )}
                    </SortableContext>
                  )}
                </SortableFolderGroup>
              )
            })}
          </SortableContext>
          {(activeDrag?.kind === 'sidebar-list' || activeDrag?.kind === 'sidebar-folder') && (
            <TopLevelEndDropZone isHovered={overId === DROP_TOP_LEVEL_END_ID} />
          )}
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
              {!archivedCollapsed && lists.archived.map((list) => renderArchivedListRow(list))}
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
