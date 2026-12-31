import { addDays } from './date'

export type ProjectTodoPriority = 1 | 3 | 5

export type ProjectTodoSubtask = {
  line: number
  // 檔案裡那一行的原文(不含換行);寫回時用它確認改的是同一行
  raw: string
  title: string
  done: boolean
  dueDate: string | null
  priority: ProjectTodoPriority | null
}

export type ProjectTodoTask = {
  line: number
  raw: string
  title: string
  done: boolean
  dueDate: string | null
  priority: ProjectTodoPriority | null
  subtasks: ProjectTodoSubtask[]
}

export type ProjectTodoGroup = {
  name: string
  line: number
  tasks: ProjectTodoTask[]
}

export type ProjectTodoIssueKind = 'error' | 'warning'

export type ProjectTodoIssueReason =
  | 'text_after_group'
  | 'deep_heading'
  | 'bad_indent'
  | 'bad_status'
  | 'invalid_date'
  | 'task_before_group'
  | 'misplaced_field'
  | 'duplicate_field'
  | 'empty_title'
  | 'empty_group_name'
  | 'orphan_subtask'
  | 'done_parent_open_subtask'

export type ProjectTodoIssue = {
  line: number
  kind: ProjectTodoIssueKind
  reason: ProjectTodoIssueReason
}

export type ProjectTodosParseResult = {
  groups: ProjectTodoGroup[]
  issues: ProjectTodoIssue[]
}

export type ProjectTodoOrigin = 'auto' | 'manual'

export type ProjectTodoSource = {
  id: string
  name: string
  path: string
  origin: ProjectTodoOrigin
  missing: boolean
}

export type ProjectTodoDueItem = {
  projectId: string
  projectName: string
  // 讀到的檔案版本(內容的雜湊)
  revision: string
  line: number
  raw: string
  title: string
  dueDate: string
  priority: ProjectTodoPriority | null
  isSubtask: boolean
  parentTitle: string | null
}

export const PROJECT_TODO_ID_PATTERN = /^[A-Za-z0-9_-]{12}$/

export type ProjectTodoSummary = ProjectTodoSource & {
  openCount: number
  issueCount: number
}

export type ProjectTodosListResponse = {
  configured: boolean
  projects: ProjectTodoSummary[]
}

export type ProjectTodoDetailResponse = {
  project: ProjectTodoSource
  revision: string
  groups: ProjectTodoGroup[]
  issues: ProjectTodoIssue[]
}

export type ProjectTodoDatedResponse = {
  configured: boolean
  items: ProjectTodoDueItem[]
}

// 寫回時指出要改哪一行:讀到的檔案版本、行號、那一行的原文
export type ProjectTodoRef = {
  revision: string
  line: number
  raw: string
}

export type ProjectTodoPatch = {
  done?: boolean
  title?: string
  dueDate?: string | null
  priority?: ProjectTodoPriority | null
}

// 一次寫回的結果。lines 是有改到的行(寫回不會增減行數,行號不變)
export type ProjectTodoWrite = {
  line: number
  previousRevision: string
  revision: string
  lines: { line: number; raw: string }[]
}

/**
 * 排隊中的動作拿的是送出當下的版本;前面的動作改過檔案後,換成改完的版本與原文。
 * writes 依完成順序排列
 */
export function resolveProjectTodoRef(
  ref: ProjectTodoRef,
  writes: readonly ProjectTodoWrite[],
): ProjectTodoRef {
  let current = ref
  for (const write of writes) {
    if (write.previousRevision === current.revision) {
      current = {
        revision: write.revision,
        line: current.line,
        raw: write.lines.find((entry) => entry.line === current.line)?.raw ?? current.raw,
      }
    }
  }
  return current
}

export type SelectedProjectTodo =
  | {
      kind: 'task'
      task: ProjectTodoTask
      groupName: string
    }
  | {
      kind: 'subtask'
      subtask: ProjectTodoSubtask
      parentTitle: string
      groupName: string
    }

const PRIORITY_BY_TOKEN: Record<string, ProjectTodoPriority> = {
  '⏫': 5,
  '🔼': 3,
  '🔽': 1,
}

function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return false
  }
  const [y, m, d] = iso.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false
  }
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

// 欄位記號在行內的位置(start 含、end 不含),寫回時只替換那一段
export type ProjectTodoSpan = { start: number; end: number }

type FieldSpans = {
  title: ProjectTodoSpan
  dueDate: ProjectTodoSpan | null
  priority: ProjectTodoSpan | null
  doneDate: ProjectTodoSpan | null
}

type ParsedFieldsResult =
  | {
      ok: true
      title: string
      dueDate: string | null
      priority: ProjectTodoPriority | null
      spans: FieldSpans
    }
  | { ok: false; reason: ProjectTodoIssueReason }

// `- [x]` 的長度;勾選字元在縮排之後的第 4 個字
export const PROJECT_TODO_MARKER_LENGTH = 5

/**
 * 拆出一行任務的標題與欄位。raw 必須是已確認過的任務行,indent 是縮排長度。
 */
export function parseProjectTodoFields(raw: string, indent: number): ParsedFieldsResult {
  const offset = indent + PROJECT_TODO_MARKER_LENGTH
  let text = raw.slice(offset).trimEnd()
  let dueDate: string | null = null
  let priority: ProjectTodoPriority | null = null
  const spans = {
    dueDate: null as ProjectTodoSpan | null,
    priority: null as ProjectTodoSpan | null,
    doneDate: null as ProjectTodoSpan | null,
  }

  // Obsidian 區塊 ID(` ^xxxx`)只能在整行的最後面;不是欄位,只略過
  const blockId = text.match(/\s\^[A-Za-z0-9-]+$/)
  if (blockId) {
    text = text.slice(0, blockId.index).trimEnd()
  }

  // 從行尾往回拆解欄位，確保欄位之間與標題之間都有空白隔開
  while (text.length > 0) {
    const prioMatch = text.match(/([⏫🔼🔽])$/u)
    if (prioMatch) {
      const token = prioMatch[1]
      const beforeIdx = text.length - token.length
      if (beforeIdx > 0 && !/\s/.test(text[beforeIdx - 1])) {
        return { ok: false, reason: 'misplaced_field' }
      }
      if (priority !== null) {
        return { ok: false, reason: 'duplicate_field' }
      }
      priority = PRIORITY_BY_TOKEN[token]
      spans.priority = { start: offset + beforeIdx, end: offset + text.length }
      text = text.slice(0, beforeIdx).trimEnd()
      continue
    }

    // 完成日期:只認 `✅` 後面接日期的寫法,單獨的 ✅ 是標題的一部分
    const doneMatch = text.match(/✅\s+(\d{4}-\d{2}-\d{2})$/u)
    if (doneMatch) {
      const beforeIdx = text.length - doneMatch[0].length
      if (beforeIdx > 0 && !/\s/.test(text[beforeIdx - 1])) {
        return { ok: false, reason: 'misplaced_field' }
      }
      if (spans.doneDate !== null) {
        return { ok: false, reason: 'duplicate_field' }
      }
      if (!isValidIsoDate(doneMatch[1])) {
        return { ok: false, reason: 'invalid_date' }
      }
      spans.doneDate = { start: offset + beforeIdx, end: offset + text.length }
      text = text.slice(0, beforeIdx).trimEnd()
      continue
    }

    const dateMatch = text.match(/📅(?:\s+(\S+))?$/u)
    if (dateMatch) {
      const beforeIdx = text.length - dateMatch[0].length
      if (beforeIdx > 0 && !/\s/.test(text[beforeIdx - 1])) {
        return { ok: false, reason: 'misplaced_field' }
      }
      if (dueDate !== null) {
        return { ok: false, reason: 'duplicate_field' }
      }
      const dateStr = dateMatch[1] ?? ''
      if (!isValidIsoDate(dateStr)) {
        return { ok: false, reason: 'invalid_date' }
      }
      dueDate = dateStr
      spans.dueDate = { start: offset + beforeIdx, end: offset + text.length }
      text = text.slice(0, beforeIdx).trimEnd()
      continue
    }

    break
  }

  // 檢查標題中是否還殘留未拆出的欄位標記
  if (/[⏫🔼🔽]/u.test(text)) {
    return { ok: false, reason: priority !== null ? 'duplicate_field' : 'misplaced_field' }
  }
  if (text.includes('📅')) {
    return { ok: false, reason: dueDate !== null ? 'duplicate_field' : 'misplaced_field' }
  }

  const title = text.trim()
  if (!title) {
    return { ok: false, reason: 'empty_title' }
  }
  const titleStart = offset + (text.length - text.trimStart().length)

  return {
    ok: true,
    title,
    dueDate,
    priority,
    spans: { ...spans, title: { start: titleStart, end: titleStart + title.length } },
  }
}

/**
 * 解析專案 `OB_* / 待辦.md` 的純函式，規格見 `docs/tasks/project-todos-format.md`。
 */
export function parseProjectTodos(text: string): ProjectTodosParseResult {
  const rows = text.split(/\r?\n/)
  const groups: ProjectTodoGroup[] = []
  const issues: ProjectTodoIssue[] = []

  let currentGroup: ProjectTodoGroup | null = null
  let currentParent: ProjectTodoTask | null = null
  let parentWarned = false

  for (let i = 0; i < rows.length; i += 1) {
    const lineNum = i + 1
    const raw = rows[i]

    if (raw.trim() === '') {
      continue
    }

    // ### 或更深的標題（任何位置皆算格式錯誤）
    if (/^#{3,}/.test(raw)) {
      issues.push({ line: lineNum, kind: 'error', reason: 'deep_heading' })
      continue
    }

    // ## 分組標題
    if (/^##(?:\s|$)/.test(raw)) {
      const name = raw.slice(2).trim()
      if (!name) {
        issues.push({ line: lineNum, kind: 'error', reason: 'empty_group_name' })
        continue
      }
      currentGroup = { name, line: lineNum, tasks: [] }
      groups.push(currentGroup)
      currentParent = null
      parentWarned = false
      continue
    }

    // 任務 / 子任務行（以縮排後 `- [` 開頭辨識）
    const taskLike = raw.match(/^([ \t]*)- \[(.*)$/)
    if (taskLike) {
      if (currentGroup === null) {
        issues.push({ line: lineNum, kind: 'error', reason: 'task_before_group' })
        continue
      }

      const indent = taskLike[1]
      if (indent !== '' && indent !== '    ') {
        issues.push({ line: lineNum, kind: 'error', reason: 'bad_indent' })
        continue
      }

      const isSubtask = indent === '    '
      const afterOpenBracket = taskLike[2]
      const bracketMatch = afterOpenBracket.match(/^([^\]]*)\](.*)$/)
      if (!bracketMatch || (bracketMatch[1] !== ' ' && bracketMatch[1] !== 'x')) {
        issues.push({ line: lineNum, kind: 'error', reason: 'bad_status' })
        if (!isSubtask) {
          currentParent = null
          parentWarned = false
        }
        continue
      }

      const done = bracketMatch[1] === 'x'
      const body = bracketMatch[2]
      // 若 `]` 後面緊接非空白字元，視為標題與狀態沒有空白分隔或格式不符
      if (body.length > 0 && !/^\s/.test(body)) {
        issues.push({ line: lineNum, kind: 'error', reason: 'bad_status' })
        if (!isSubtask) {
          currentParent = null
          parentWarned = false
        }
        continue
      }

      if (isSubtask && currentParent === null) {
        issues.push({ line: lineNum, kind: 'error', reason: 'orphan_subtask' })
        continue
      }

      const parsed = parseProjectTodoFields(raw, indent.length)
      if (!parsed.ok) {
        issues.push({ line: lineNum, kind: 'error', reason: parsed.reason })
        if (!isSubtask) {
          currentParent = null
          parentWarned = false
        }
        continue
      }

      if (!isSubtask) {
        const task: ProjectTodoTask = {
          line: lineNum,
          raw,
          title: parsed.title,
          done,
          dueDate: parsed.dueDate,
          priority: parsed.priority,
          subtasks: [],
        }
        currentGroup.tasks.push(task)
        currentParent = task
        parentWarned = false
      } else {
        const subtask: ProjectTodoSubtask = {
          line: lineNum,
          raw,
          title: parsed.title,
          done,
          dueDate: parsed.dueDate,
          priority: parsed.priority,
        }
        currentParent!.subtasks.push(subtask)
        if (currentParent!.done && !done && !parentWarned) {
          issues.push({ line: currentParent!.line, kind: 'warning', reason: 'done_parent_open_subtask' })
          parentWarned = true
        }
      }
      continue
    }

    // 非任務、非空行、非 ## 的其他文字
    if (currentGroup !== null) {
      issues.push({ line: lineNum, kind: 'error', reason: 'text_after_group' })
    }
  }

  issues.sort((a, b) => a.line - b.line)
  return { groups, issues }
}

/**
 * 依「今天」或「未來 7 天」篩選有截止日的未完成專案待辦（含逾期），條件與 `filterByScope` 一致。
 */
export function filterProjectTodosByScope(
  items: ProjectTodoDueItem[],
  scope: 'today' | 'next7',
  today: string,
): ProjectTodoDueItem[] {
  const until = scope === 'today' ? today : addDays(today, 6)
  return items.filter((item) => item.dueDate <= until)
}

/**
 * 計算專案待辦解析結果的未完成最外層任務數與問題總數（錯誤 + 警告）。
 */
export function summarizeProjectTodos(parsed: ProjectTodosParseResult): {
  openCount: number
  issueCount: number
} {
  let openCount = 0
  for (const group of parsed.groups) {
    for (const task of group.tasks) {
      if (!task.done) {
        openCount += 1
      }
    }
  }
  return { openCount, issueCount: parsed.issues.length }
}

/**
 * 依 1-based 行號從分組清單中尋找對應的任務或子任務。
 */
export function findProjectTodoByLine(
  groups: ProjectTodoGroup[],
  line: number,
): SelectedProjectTodo | null {
  for (const group of groups) {
    for (const task of group.tasks) {
      if (task.line === line) {
        return { kind: 'task', task, groupName: group.name }
      }
      for (const subtask of task.subtasks) {
        if (subtask.line === line) {
          return { kind: 'subtask', subtask, parentTitle: task.title, groupName: group.name }
        }
      }
    }
  }
  return null
}
