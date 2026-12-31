import { useDraggable, useDroppable } from '@dnd-kit/core'
import {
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
  type SidebarHover,
} from '@/modules/tasks/lib/sidebarDrop'
import type { ProjectTodoSummary } from '@/modules/tasks/lib/projectTodos'
import { sortTags, type Tag } from '@/modules/tasks/lib/tags'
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
  | { kind: 'create-tag' }
  | { kind: 'rename-tag'; id: number; initialName: string }

const NAME_DIALOG_TITLES: Record<NameDialogState['kind'], string> = {
  'create-list': '新增清單',
  'create-folder': '新增資料夾',
  'create-tag': '新增標籤',
  'rename-list': '重新命名清單',
  'rename-folder': '重新命名資料夾',
  'rename-tag': '重新命名標籤',
}

type Props = {
  selection: Selection
  onSelect: (next: Selection) => void
  lists: ListsResponse
  flatSidebar: FlatSidebarItem[]
  sidebarHover: SidebarHover | null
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
  tags: Tag[]
  onCreateTag: (name: string) => Promise<ApiError | null>
  onUpdateTag: (id: number, name: string) => Promise<ApiError | null>
  onDeleteTag: (id: number) => Promise<ApiError | null>
  projectTodosConfigured: boolean
  projectTodos: ProjectTodoSummary[]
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

type DropLineSpec = { position: 'before' | 'after'; depth: 0 | 1 }

function DropLine({ line }: { line: DropLineSpec | null }) {
  if (line === null) {
    return null
  }
  const classes = [
    styles.dropLine,
    line.position === 'before' ? styles.dropLineBefore : styles.dropLineAfter,
    line.depth === 1 ? styles.dropLineIndented : '',
  ]
    .filter(Boolean)
    .join(' ')
  return <div className={classes} aria-hidden="true" />
}

function SidebarListRow({
  list,
  indented,
  inFolderBlock,
  isFolderEnd,
  hasTopLevelGap,
  current,
  count,
  isTaskDropTarget,
  dropLine,
  onSelect,
  onContextMenu,
  onOpenManage,
}: {
  list: TaskList
  indented: boolean
  inFolderBlock: boolean
  isFolderEnd: boolean
  hasTopLevelGap: boolean
  current: boolean
  count: number | undefined
  isTaskDropTarget: boolean
  dropLine: DropLineSpec | null
  onSelect: () => void
  onContextMenu: (event: MouseEvent) => void
  onOpenManage: (button: HTMLButtonElement) => void
}) {
  const id = sidebarListId(list.id)
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({
    id,
    data: { kind: 'sidebar-list', list },
  })
  const { setNodeRef: setDropRef } = useDroppable({
    id,
    data: { kind: 'sidebar-list', list },
  })

  const rowClasses = [
    styles.itemRow,
    styles.draggableRow,
    indented ? styles.indented : '',
    inFolderBlock ? styles.folderBlock : '',
    inFolderBlock && isFolderEnd ? styles.folderBlockEnd : '',
    hasTopLevelGap ? styles.topLevelGap : '',
    current ? styles.current : '',
    isDragging ? styles.dragging : '',
    isTaskDropTarget && !isDragging ? styles.dropOver : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={(node) => {
        setDragRef(node)
        setDropRef(node)
      }}
      className={rowClasses}
      onContextMenu={onContextMenu}
      {...listeners}
    >
      <DropLine line={dropLine} />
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

function SidebarFolderRow({
  folder,
  collapsed,
  isFolderEnd,
  isFolderTarget,
  hasTopLevelGap,
  dropLine,
  onToggle,
  onContextMenu,
  onOpenManage,
}: {
  folder: ListFolder
  collapsed: boolean
  isFolderEnd: boolean
  isFolderTarget: boolean
  hasTopLevelGap: boolean
  dropLine: DropLineSpec | null
  onToggle: () => void
  onContextMenu: (event: MouseEvent) => void
  onOpenManage: (button: HTMLButtonElement) => void
}) {
  const id = sidebarFolderId(folder.id)
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({
    id,
    data: { kind: 'sidebar-folder', folder },
  })
  const { setNodeRef: setDropRef } = useDroppable({
    id,
    data: { kind: 'sidebar-folder', folder },
  })

  const rowClasses = [
    styles.itemRow,
    styles.draggableRow,
    styles.folderBlock,
    styles.folderBlockStart,
    isFolderEnd ? styles.folderBlockEnd : '',
    isFolderTarget && !isDragging ? styles.folderTarget : '',
    hasTopLevelGap ? styles.topLevelGap : '',
    isDragging ? styles.dragging : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={(node) => {
        setDragRef(node)
        setDropRef(node)
      }}
      className={rowClasses}
      onContextMenu={onContextMenu}
      {...listeners}
    >
      <DropLine line={dropLine} />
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
  sidebarHover,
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
  tags,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  projectTodosConfigured,
  projectTodos,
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
  const [deletingTag, setDeletingTag] = useState<Tag | null>(null)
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

  function isProjectCurrent(id: string): boolean {
    return selection.kind === 'project' && selection.projectId === id
  }

  const isDraggingTask = activeDrag?.kind === 'task'

  function isListEligible(list: TaskList): boolean {
    if (activeDrag === null || list.archivedAt !== null) {
      return false
    }
    if (activeDrag.kind === 'task') {
      return planTaskDrop(activeDrag.task, { listId: list.id }, lists) !== null
    }
    return false
  }

  const inboxEligible =
    activeDrag?.kind === 'task' && planTaskDrop(activeDrag.task, { listId: null }, lists) !== null

  const trashCount =
    deletingList === null
      ? 0
      : trashCountOnDeleteList(tasks, deletingList.id, today, activeRuleIds)

  const taggedCount =
    deletingTag === null ? 0 : tasks.filter((task) => task.tagIds.includes(deletingTag.id)).length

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
        title={nameDialog === null ? '' : NAME_DIALOG_TITLES[nameDialog.kind]}
        initialName={nameDialog !== null && 'initialName' in nameDialog ? nameDialog.initialName : ''}
        confirmLabel={nameDialog !== null && 'initialName' in nameDialog ? '儲存' : '建立'}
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
            case 'create-tag':
              return onCreateTag(name)
            case 'rename-tag':
              return onUpdateTag(nameDialog.id, name)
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

      <ConfirmDialog
        open={deletingTag !== null}
        title={`刪除標籤「${deletingTag?.name ?? ''}」?`}
        description={
          taggedCount > 0
            ? `會從 ${taggedCount} 筆任務上拿掉,任務本身不受影響。標籤刪除後無法復原。`
            : '標籤刪除後無法復原。'
        }
        confirmLabel="刪除"
        onConfirm={async () => {
          if (deletingTag !== null) {
            await onDeleteTag(deletingTag.id)
          }
          setDeletingTag(null)
        }}
        onCancel={() => setDeletingTag(null)}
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
          } else if (target.type === 'tag') {
            setNameDialog({ kind: 'rename-tag', id: target.tag.id, initialName: target.tag.name })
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
          } else if (target.type === 'tag') {
            setDeletingTag(target.tag)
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

          {flatSidebar.map((item, index) => {
            const dropLine: DropLineSpec | null =
              sidebarHover?.kind === 'line' && sidebarHover.anchorKey === item.key
                ? { position: sidebarHover.position, depth: sidebarHover.depth }
                : null

            if (item.type === 'folder') {
              const isFolderEnd = item.collapsed || item.childCount === 0
              const isFolderTarget =
                sidebarHover?.kind === 'folder' && sidebarHover.folderId === item.id
              return (
                <SidebarFolderRow
                  key={item.key}
                  folder={item.folder}
                  collapsed={collapsedFolderIds.has(item.id)}
                  isFolderEnd={isFolderEnd}
                  isFolderTarget={isFolderTarget}
                  hasTopLevelGap={isFolderEnd}
                  dropLine={dropLine}
                  onToggle={() => onToggleFolder(item.id)}
                  onContextMenu={(event) =>
                    openManageFromContextMenu({ type: 'folder', folder: item.folder }, event)
                  }
                  onOpenManage={(button) =>
                    openManageFromButton({ type: 'folder', folder: item.folder }, button)
                  }
                />
              )
            }

            const list = item.list
            const inFolderBlock = item.folderId !== null
            const nextItem = index + 1 < flatSidebar.length ? flatSidebar[index + 1] : undefined
            const isFolderEnd =
              inFolderBlock && (nextItem === undefined || nextItem.folderId !== item.folderId)
            const hasTopLevelGap = !inFolderBlock || isFolderEnd

            return (
              <SidebarListRow
                key={item.key}
                list={list}
                indented={item.depth === 1}
                inFolderBlock={inFolderBlock}
                isFolderEnd={isFolderEnd}
                hasTopLevelGap={hasTopLevelGap}
                current={isListCurrent(list.id)}
                count={counts.get(`list:${list.id}`)}
                isTaskDropTarget={
                  isDraggingTask && isListEligible(list) && overId === sidebarListId(list.id)
                }
                dropLine={dropLine}
                onSelect={() => onSelect({ kind: 'list', listId: list.id })}
                onContextMenu={(event) =>
                  openManageFromContextMenu({ type: 'list', list }, event)
                }
                onOpenManage={(button) => openManageFromButton({ type: 'list', list }, button)}
              />
            )
          })}
        </div>

        {projectTodosConfigured && (
          <>
            <div className={styles.separator} role="separator" />

            <div className={styles.projectsSection}>
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitle}>專案</span>
              </div>
              {projectTodos.length === 0 ? (
                <p className={styles.projectsEmpty}>沒有找到專案待辦</p>
              ) : (
                projectTodos.map((project) => {
                  const current = isProjectCurrent(project.id)
                  return (
                    <button
                      key={project.id}
                      type="button"
                      className={current ? `${styles.view} ${styles.current}` : styles.view}
                      onClick={() => onSelect({ kind: 'project', projectId: project.id })}
                      aria-current={current}
                    >
                      <span className={styles.rowLabel}>{project.name}</span>
                      {project.missing ? (
                        <span className={styles.projectMissing}>找不到檔案</span>
                      ) : (
                        <>
                          {project.issueCount > 0 && (
                            <span
                              className={styles.projectWarning}
                              title={`${project.issueCount} 個格式或待辦提醒`}
                              aria-label={`${project.issueCount} 個問題`}
                            >
                              !
                            </span>
                          )}
                          {project.openCount > 0 && (
                            <span className={styles.count}>{project.openCount}</span>
                          )}
                        </>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </>
        )}

        <div className={styles.separator} role="separator" />

        <div className={styles.listsSection}>
          <div className={styles.sectionHeader}>
            <span className={styles.sectionTitle}>標籤</span>
            <button
              type="button"
              className={styles.addButton}
              aria-label="新增標籤"
              onClick={(event) => {
                dialogTriggerRef.current = event.currentTarget
                setNameDialog({ kind: 'create-tag' })
              }}
            >
              ＋
            </button>
          </div>
          {sortTags(tags).map((tag) => {
            const current = selection.kind === 'tag' && selection.tagId === tag.id
            const count = counts.get(`tag:${tag.id}`)
            return (
              <div
                key={tag.id}
                className={
                  current
                    ? `${styles.itemRow} ${styles.topLevelGap} ${styles.current}`
                    : `${styles.itemRow} ${styles.topLevelGap}`
                }
                onContextMenu={(event) => openManageFromContextMenu({ type: 'tag', tag }, event)}
              >
                <button
                  type="button"
                  className={styles.rowButton}
                  onClick={() => onSelect({ kind: 'tag', tagId: tag.id })}
                  aria-current={current}
                >
                  <span className={styles.rowLabel}>#{tag.name}</span>
                  {count !== undefined && <span className={styles.count}>{count}</span>}
                </button>
                <button
                  type="button"
                  className={styles.moreButton}
                  aria-label={`管理標籤「${tag.name}」`}
                  onClick={(event) => openManageFromButton({ type: 'tag', tag }, event.currentTarget)}
                >
                  ⋯
                </button>
              </div>
            )
          })}
        </div>

        <div className={styles.separator} role="separator" />

        <div className={styles.group}>
          <button
            type="button"
            className={isViewCurrent('schedule') ? `${styles.view} ${styles.current}` : styles.view}
            onClick={() => onSelect({ kind: 'view', view: 'schedule' })}
            aria-current={isViewCurrent('schedule')}
          >
            <span className={styles.rowLabel}>排程</span>
          </button>
          <button
            type="button"
            className={isViewCurrent('habits') ? `${styles.view} ${styles.current}` : styles.view}
            onClick={() => onSelect({ kind: 'view', view: 'habits' })}
            aria-current={isViewCurrent('habits')}
          >
            <span className={styles.rowLabel}>習慣</span>
          </button>
          <button
            type="button"
            className={isViewCurrent('goals') ? `${styles.view} ${styles.current}` : styles.view}
            onClick={() => onSelect({ kind: 'view', view: 'goals' })}
            aria-current={isViewCurrent('goals')}
          >
            <span className={styles.rowLabel}>目標</span>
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
