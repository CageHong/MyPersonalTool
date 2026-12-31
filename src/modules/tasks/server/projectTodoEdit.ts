import {
  parseProjectTodoFields,
  parseProjectTodos,
  PROJECT_TODO_MARKER_LENGTH,
  type ProjectTodoPatch,
  type ProjectTodoPriority,
  type ProjectTodoSubtask,
  type ProjectTodoTask,
} from '../lib/projectTodos'
import { ValidationError } from './errors'

// 專案待辦檔的文字修改,不碰檔案系統。規則見 docs/tasks/decisions.md §6l「寫回」

const PRIORITY_TOKENS: Record<ProjectTodoPriority, string> = { 5: '⏫', 3: '🔼', 1: '🔽' }

type Located = { item: ProjectTodoTask | ProjectTodoSubtask; parent: ProjectTodoTask | null }

export type ProjectTodoTextEdit = {
  text: string
  line: number
  lines: { line: number; raw: string }[]
}

function locateAll(text: string): Located[] {
  return parseProjectTodos(text).groups.flatMap((group) =>
    group.tasks.flatMap((task): Located[] => [
      { item: task, parent: null },
      ...task.subtasks.map((subtask) => ({ item: subtask, parent: task })),
    ]),
  )
}

// 檔案沒變時照行號;變了就要全檔只有一行原文相同,才能確定是同一行
function locate(text: string, target: { line: number; raw: string; exact: boolean }): Located {
  const same = locateAll(text).filter(({ item }) => item.raw === target.raw)
  const found = target.exact
    ? same.find(({ item }) => item.line === target.line)
    : same.length === 1
      ? same[0]
      : undefined
  if (found === undefined) {
    throw new ValidationError({ line: 'changed' })
  }
  return found
}

function fieldsOf(raw: string) {
  const indent = raw.length - raw.trimStart().length
  const fields = parseProjectTodoFields(raw, indent)
  if (!fields.ok) {
    throw new ValidationError({ line: 'changed' })
  }
  return { indent, spans: fields.spans }
}

function splice(raw: string, start: number, end: number, replacement: string): string {
  return raw.slice(0, start) + replacement + raw.slice(end)
}

// 拿掉一個欄位,連同它前面的空白
function removeField(raw: string, span: { start: number; end: number }): string {
  return raw.slice(0, span.start).trimEnd() + raw.slice(span.end)
}

function setDone(raw: string, done: boolean): string {
  const { indent, spans } = fieldsOf(raw)
  const base = !done && spans.doneDate !== null ? removeField(raw, spans.doneDate) : raw
  const mark = indent + PROJECT_TODO_MARKER_LENGTH - 2
  return splice(base, mark, mark + 1, done ? 'x' : ' ')
}

function setTitle(raw: string, title: string): string {
  const { spans } = fieldsOf(raw)
  return splice(raw, spans.title.start, spans.title.end, title)
}

// 新的優先級接在標題後面,新的截止日接在優先級(沒有就是標題)後面;✅ 與 ^ID 留在最後
function setPriority(raw: string, priority: ProjectTodoPriority | null): string {
  const { spans } = fieldsOf(raw)
  if (priority === null) {
    return spans.priority === null ? raw : removeField(raw, spans.priority)
  }
  const token = PRIORITY_TOKENS[priority]
  return spans.priority === null
    ? splice(raw, spans.title.end, spans.title.end, ` ${token}`)
    : splice(raw, spans.priority.start, spans.priority.end, token)
}

function setDueDate(raw: string, dueDate: string | null): string {
  const { spans } = fieldsOf(raw)
  if (dueDate === null) {
    return spans.dueDate === null ? raw : removeField(raw, spans.dueDate)
  }
  const token = `📅 ${dueDate}`
  const after = (spans.priority ?? spans.title).end
  return spans.dueDate === null
    ? splice(raw, after, after, ` ${token}`)
    : splice(raw, spans.dueDate.start, spans.dueDate.end, token)
}

function validatePatch(patch: ProjectTodoPatch): ProjectTodoPatch {
  const fields: Record<string, string> = {}
  const next: ProjectTodoPatch = {}

  if (patch.done !== undefined) {
    if (typeof patch.done !== 'boolean') {
      fields.done = 'invalid_value'
    }
    next.done = patch.done
  }
  if (patch.title !== undefined) {
    if (typeof patch.title !== 'string' || patch.title.trim() === '') {
      fields.title = 'required'
    } else {
      next.title = patch.title.trim()
      // 放進一行裡再讀一次,讀出來要跟寫進去的一樣;換行、欄位標記、行尾的 ^ID 都會在這裡被擋下
      const probe = parseProjectTodoFields(`- [ ] ${next.title}`, 0)
      if (
        /[\r\n]/.test(next.title) ||
        !probe.ok ||
        probe.title !== next.title
      ) {
        fields.title = 'reserved_marker'
      }
    }
  }
  if (patch.dueDate !== undefined) {
    if (patch.dueDate !== null) {
      const probe =
        typeof patch.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate)
          ? parseProjectTodoFields(`- [ ] x 📅 ${patch.dueDate}`, 0)
          : null
      if (!probe?.ok) {
        fields.dueDate = 'invalid_format'
      }
    }
    next.dueDate = patch.dueDate
  }
  if (patch.priority !== undefined) {
    if (patch.priority !== null && ![1, 3, 5].includes(patch.priority)) {
      fields.priority = 'invalid_value'
    }
    next.priority = patch.priority
  }

  if (Object.keys(fields).length > 0) {
    throw new ValidationError(fields)
  }
  return next
}

export function editProjectTodoText(
  text: string,
  target: { line: number; raw: string; exact: boolean },
  input: ProjectTodoPatch,
): ProjectTodoTextEdit {
  const patch = validatePatch(input)
  const { item, parent } = locate(text, target)

  // 只用 \n 切:CRLF 的 \r 留在那一行的最後,接回去時每一行的換行都不變
  const rows = text.split('\n')
  const changed = new Map<number, string>()
  const change = (line: number, from: string, to: string) => {
    if (from !== to) {
      const row = rows[line - 1]
      rows[line - 1] = to + row.slice(from.length)
      changed.set(line, to)
    }
  }

  let raw = item.raw
  if (patch.title !== undefined) {
    raw = setTitle(raw, patch.title)
  }
  if (patch.priority !== undefined) {
    raw = setPriority(raw, patch.priority)
  }
  if (patch.dueDate !== undefined) {
    raw = setDueDate(raw, patch.dueDate)
  }
  if (patch.done !== undefined && patch.done !== item.done) {
    raw = setDone(raw, patch.done)
  }
  change(item.line, item.raw, raw)

  // 勾完成帶著未完成的子任務;取消子任務時,已完成的母任務也回到未完成
  if (patch.done === true && 'subtasks' in item) {
    for (const subtask of item.subtasks) {
      if (!subtask.done) {
        change(subtask.line, subtask.raw, setDone(subtask.raw, true))
      }
    }
  }
  if (patch.done === false && parent?.done) {
    change(parent.line, parent.raw, setDone(parent.raw, false))
  }

  return {
    text: rows.join('\n'),
    line: item.line,
    lines: Array.from(changed, ([line, value]) => ({ line, raw: value })).sort(
      (a, b) => a.line - b.line,
    ),
  }
}
