import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import ConfirmDialog from './ConfirmDialog'
import ListManageMenu, { type ManageTarget } from './ListManageMenu'
import ListNameDialog from './ListNameDialog'
import {
  DROP_INBOX_ID,
  sidebarFolderId,
  sidebarListId,
  type ActiveDrag,
} from './sidebarDnd'
import { formatLongDate } from '@/modules/tasks/lib/date'
import type { ApiError } from '@/modules/tasks/lib/errors'
import {
  trashCountOnDeleteList,
  type ListFolder,
  type ListsResponse,
  type Selection,
  type TaskList,
} from '@/modules/tasks/lib/lists'
import {
  planTaskDrop,
  type FlatSidebarItem,
  type SidebarProjection,
} from '@/modules/tasks/lib/sidebarDrop'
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
  flatSidebar: FlatSidebarItem[]
  projected: SidebarProjection | null
  collapsedFolderIds: ReadonlySet<number>
  archivedCollapsed: boolean
  onToggleFolder: (folderId: number) => void
  onToggleArchived: () => void
  counts: Map<string, number>
  tasks: Task[]
  activeRuleIds: ReadonlySet<number>
  today: string
  activeDrag: ActiveDrag | null
  overId: string | null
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
  isDropTarget,
  onSelect,
}: {
  current: boolean
  count: number | undefined
  isDropTarget: boolean
  onSelect: () => void
}) {
  const { setNodeRef } = useDroppable({
    id: DROP_INBOX_ID,
    data: { kind: 'inbox' },
  })
  const classes = [
    styles.view,
    current ? styles.current : '',
    isDropTarget ? styles.dropOver : '',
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
  inFolderBlock,
  isFolderEnd,
  isFolderDropTarget,
  hasTopLevelGap,
  current,
  count,
  isDraggingTask,
  isDropTarget,
  onSelect,
  onContextMenu,
  onOpenManage,
}: {
  list: TaskList
  indented: boolean
  inFolderBlock: boolean
  isFolderEnd: boolean
  isFolderDropTarget: boolean
  hasTopLevelGap: boolean
  current: boolean
  count: number | undefined
  isDraggingTask: boolean
  isDropTarget: boolean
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
    inFolderBlock && !isDragging ? styles.folderBlock : '',
    inFolderBlock && !isDragging && isFolderEnd ? styles.folderBlockEnd : '',
    inFolderBlock && !isDragging && isFolderDropTarget ? styles.folderDropOver : '',
    hasTopLevelGap ? styles.topLevelGap : '',
    current ? styles.current : '',
    isDragging ? styles.dragging : '',
    isDropTarget && !isDragging ? styles.dropOver : '',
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

function SortableFolderRow({
  folder,
  collapsed,
  isFolderEnd,
  isFolderDropTarget,
  hasTopLevelGap,
  isDraggingTask,
  onToggle,
  onContextMenu,
  onOpenManage,
}: {
  folder: ListFolder
  collapsed: boolean
  isFolderEnd: boolean
  isFolderDropTarget: boolean
  hasTopLevelGap: boolean
  isDraggingTask: boolean
  onToggle: () => void
  onContextMenu: (event: MouseEvent) => void
  onOpenManage: (button: HTMLButtonElement) => void
}) {
  const id = sidebarFolderId(folder.id)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    data: { kind: 'sidebar-folder', folder },
  })

  const rowClasses = [
    styles.itemRow,
    styles.draggableRow,
    styles.folderBlock,
    styles.folderBlockStart,
    isFolderEnd ? styles.folderBlockEnd : '',
    isFolderDropTarget && !isDragging ? styles.folderDropOver : '',
    hasTopLevelGap ? styles.topLevelGap : '',
    isDragging ? styles.dragging : '',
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
  )
}

export default function CategoryColumn({
  selection,
  onSelect,
  lists,
  flatSidebar,
  projected,
  collapsedFolderIds,
  archivedCollapsed,
  onToggleFolder,
  onToggleArchived,
  counts,
  tasks,
  activeRuleIds,
  today,
  activeDrag,
  overId,
  onCreateList,
  onUpdateList,
  onDeleteList,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
}: Props) {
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

  const isDraggingTask = activeDrag?.kind === 'task'
  const flatIds = flatSidebar.map((item) => item.key)
  const dropTargetFolderId =
    activeDrag?.kind === 'sidebar-list' && projected?.depth === 1
      ? projected.target.folderId
      : null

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
                  isDropTarget={inboxEligible && overId === DROP_INBOX_ID}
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
            items={isDraggingTask ? [] : flatIds}
            strategy={verticalListSortingStrategy}
          >
            {flatSidebar.map((item, index) => {
              if (item.type === 'folder') {
                const isFolderEnd = item.collapsed || item.childCount === 0
                const isFolderDropTarget = dropTargetFolderId === item.id
                const showHintHere = isFolderEnd && isFolderDropTarget
                return (
                  <Fragment key={item.key}>
                    <SortableFolderRow
                      folder={item.folder}
                      collapsed={collapsedFolderIds.has(item.id)}
                      isFolderEnd={isFolderEnd && !showHintHere}
                      isFolderDropTarget={isFolderDropTarget}
                      hasTopLevelGap={isFolderEnd && !showHintHere}
                      isDraggingTask={isDraggingTask}
                      onToggle={() => onToggleFolder(item.id)}
                      onContextMenu={(event) =>
                        openManageFromContextMenu({ type: 'folder', folder: item.folder }, event)
                      }
                      onOpenManage={(button) =>
                        openManageFromButton({ type: 'folder', folder: item.folder }, button)
                      }
                    />
                    {showHintHere && (
                      <div className={styles.folderDropHint}>放到「{item.folder.name}」</div>
                    )}
                  </Fragment>
                )
              }

              const list = item.list
              const isDraggingThis =
                activeDrag?.kind === 'sidebar-list' && activeDrag.list.id === list.id
              const indented =
                isDraggingThis && projected !== null ? projected.depth === 1 : item.depth === 1
              const inFolderBlock = item.folderId !== null
              const nextItem = index + 1 < flatSidebar.length ? flatSidebar[index + 1] : undefined
              const isFolderEnd =
                inFolderBlock && (nextItem === undefined || nextItem.folderId !== item.folderId)
              const isFolderDropTarget =
                inFolderBlock && dropTargetFolderId === item.folderId
              const showHintHere = isFolderEnd && isFolderDropTarget
              const targetFolderName = showHintHere
                ? (lists.folders.find((folder) => folder.id === item.folderId)?.name ?? '')
                : ''
              const hasTopLevelGap = !inFolderBlock || (isFolderEnd && !showHintHere)

              return (
                <Fragment key={item.key}>
                  <SortableListRow
                    list={list}
                    indented={indented}
                    inFolderBlock={inFolderBlock}
                    isFolderEnd={isFolderEnd && !showHintHere}
                    isFolderDropTarget={isFolderDropTarget}
                    hasTopLevelGap={hasTopLevelGap}
                    current={isListCurrent(list.id)}
                    count={counts.get(`list:${list.id}`)}
                    isDraggingTask={isDraggingTask}
                    isDropTarget={
                      isDraggingTask &&
                      isListEligible(list) &&
                      overId === sidebarListId(list.id)
                    }
                    onSelect={() => onSelect({ kind: 'list', listId: list.id })}
                    onContextMenu={(event) =>
                      openManageFromContextMenu({ type: 'list', list }, event)
                    }
                    onOpenManage={(button) => openManageFromButton({ type: 'list', list }, button)}
                  />
                  {showHintHere && (
                    <div className={styles.folderDropHint}>放到「{targetFolderName}」</div>
                  )}
                </Fragment>
              )
            })}
          </SortableContext>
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
                onClick={onToggleArchived}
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
