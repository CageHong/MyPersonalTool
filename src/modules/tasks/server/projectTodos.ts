import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { toolDataPath } from '@/platform/dataDir'
import { localDate } from '@/platform/date'
import { addDays } from '../lib/date'
import {
  parseProjectTodos,
  summarizeProjectTodos,
  type ProjectTodoDueItem,
  type ProjectTodoGroup,
  type ProjectTodoIssue,
  type ProjectTodoPatch,
  type ProjectTodoRef,
  type ProjectTodoSource,
  type ProjectTodoSummary,
  type ProjectTodoWrite,
} from '../lib/projectTodos'
import { ProjectTodoNotFoundError, ProjectTodosConfigError, ValidationError } from './errors'
import { editProjectTodoText } from './projectTodoEdit'

export type ProjectTodosConfig = {
  roots: string[]
  files: string[]
}

export function defaultProjectTodosConfigPath(): string {
  return toolDataPath('tasks', 'project-todos.json')
}

function projectTodoId(normalizedPath: string): string {
  return createHash('sha256').update(normalizedPath).digest('base64url').slice(0, 12)
}

// 檔案版本:內容的雜湊,用來判斷讀到之後有沒有人改過
function textRevision(text: string): string {
  return createHash('sha256').update(text).digest('base64url').slice(0, 16)
}

function isErrnoCode(err: unknown, code: string): boolean {
  return Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === code)
}

function validatePathArray(value: unknown, field: string, configPath: string): string[] {
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value)) {
    throw new ProjectTodosConfigError(`"${field}" must be an array in ${configPath}`)
  }
  for (const entry of value) {
    if (typeof entry !== 'string' || !isAbsolute(entry)) {
      throw new ProjectTodosConfigError(`"${field}" entries must be absolute paths in ${configPath}`)
    }
  }
  return value
}

export function loadProjectTodosConfig(
  configPath: string = defaultProjectTodosConfigPath(),
): ProjectTodosConfig | null {
  let raw: string
  try {
    raw = readFileSync(configPath, 'utf8')
  } catch (err) {
    if (isErrnoCode(err, 'ENOENT')) {
      return null
    }
    throw new ProjectTodosConfigError(`Failed to read project-todos config: ${configPath}`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ProjectTodosConfigError(`Invalid JSON in project-todos config: ${configPath}`)
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ProjectTodosConfigError(`Project-todos config must be a JSON object: ${configPath}`)
  }

  const record = parsed as Record<string, unknown>
  return {
    roots: validatePathArray(record.roots, 'roots', configPath),
    files: validatePathArray(record.files, 'files', configPath),
  }
}

function isExistingFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function manualSourceName(todoPath: string): string {
  const parentDir = dirname(todoPath)
  const parentName = basename(parentDir)
  return parentName.startsWith('OB_') ? basename(dirname(parentDir)) : parentName
}

export function discoverProjectTodoSources(config: ProjectTodosConfig): ProjectTodoSource[] {
  const byPath = new Map<string, ProjectTodoSource>()

  for (const root of config.roots) {
    const resolvedRoot = resolve(root)
    let projectEntries
    try {
      projectEntries = readdirSync(resolvedRoot, { withFileTypes: true })
    } catch (err) {
      if (isErrnoCode(err, 'ENOENT') || isErrnoCode(err, 'ENOTDIR')) {
        continue
      }
      throw new ProjectTodosConfigError(`Failed to read root directory: ${resolvedRoot}`)
    }

    for (const projectEntry of projectEntries) {
      if (!projectEntry.isDirectory()) {
        continue
      }
      const projectDir = join(resolvedRoot, projectEntry.name)
      let subEntries
      try {
        subEntries = readdirSync(projectDir, { withFileTypes: true })
      } catch (err) {
        if (isErrnoCode(err, 'ENOENT') || isErrnoCode(err, 'ENOTDIR')) {
          continue
        }
        throw new ProjectTodosConfigError(`Failed to read project directory: ${projectDir}`)
      }

      for (const subEntry of subEntries) {
        if (!subEntry.isDirectory() || !subEntry.name.startsWith('OB_')) {
          continue
        }
        const todoPath = resolve(join(projectDir, subEntry.name, '待辦.md'))
        if (!isExistingFile(todoPath)) {
          continue
        }
        byPath.set(todoPath, {
          id: projectTodoId(todoPath),
          name: projectEntry.name,
          path: todoPath,
          origin: 'auto',
          missing: false,
        })
      }
    }
  }

  for (const file of config.files) {
    const todoPath = resolve(file)
    byPath.set(todoPath, {
      id: projectTodoId(todoPath),
      name: manualSourceName(todoPath),
      path: todoPath,
      origin: 'manual',
      missing: !isExistingFile(todoPath),
    })
  }

  return Array.from(byPath.values()).sort(
    (a, b) => compareStrings(a.name, b.name) || compareStrings(a.path, b.path),
  )
}

export function listProjectTodoSources(
  configPath: string = defaultProjectTodosConfigPath(),
): { configured: boolean; projects: ProjectTodoSummary[] } {
  const config = loadProjectTodosConfig(configPath)
  if (!config) {
    return { configured: false, projects: [] }
  }
  const projects = discoverProjectTodoSources(config).map((source): ProjectTodoSummary => {
    if (source.missing) {
      return { ...source, openCount: 0, issueCount: 0 }
    }
    const text = readFileSync(source.path, 'utf8')
    const { openCount, issueCount } = summarizeProjectTodos(parseProjectTodos(text))
    return { ...source, openCount, issueCount }
  })
  return { configured: true, projects }
}

export function getProjectTodoDetail(
  projectId: string,
  configPath: string = defaultProjectTodosConfigPath(),
): {
  project: ProjectTodoSource
  revision: string
  groups: ProjectTodoGroup[]
  issues: ProjectTodoIssue[]
} {
  const config = loadProjectTodosConfig(configPath)
  if (!config) {
    throw new ProjectTodoNotFoundError(projectId)
  }

  const source = discoverProjectTodoSources(config).find((s) => s.id === projectId)
  if (!source) {
    throw new ProjectTodoNotFoundError(projectId)
  }

  if (source.missing) {
    return { project: source, revision: '', groups: [], issues: [] }
  }

  const text = readFileSync(source.path, 'utf8')
  const { groups, issues } = parseProjectTodos(text)
  return { project: source, revision: textRevision(text), groups, issues }
}

export function listDatedProjectTodos(
  configPath: string = defaultProjectTodosConfigPath(),
): { configured: boolean; items: ProjectTodoDueItem[] } {
  const config = loadProjectTodosConfig(configPath)
  if (!config) {
    return { configured: false, items: [] }
  }

  const sources = discoverProjectTodoSources(config)
  const collected: Array<{ item: ProjectTodoDueItem; projectIndex: number }> = []

  for (let projectIndex = 0; projectIndex < sources.length; projectIndex += 1) {
    const source = sources[projectIndex]
    if (source.missing) {
      continue
    }

    const text = readFileSync(source.path, 'utf8')
    const revision = textRevision(text)
    const { groups } = parseProjectTodos(text)

    for (const group of groups) {
      for (const task of group.tasks) {
        if (!task.done && task.dueDate !== null) {
          collected.push({
            projectIndex,
            item: {
              projectId: source.id,
              projectName: source.name,
              revision,
              line: task.line,
              raw: task.raw,
              title: task.title,
              dueDate: task.dueDate,
              priority: task.priority,
              isSubtask: false,
              parentTitle: null,
            },
          })
        }

        for (const subtask of task.subtasks) {
          if (!subtask.done && subtask.dueDate !== null) {
            collected.push({
              projectIndex,
              item: {
                projectId: source.id,
                projectName: source.name,
                revision,
                line: subtask.line,
                raw: subtask.raw,
                title: subtask.title,
                dueDate: subtask.dueDate,
                priority: subtask.priority,
                isSubtask: true,
                parentTitle: task.title,
              },
            })
          }
        }
      }
    }
  }

  collected.sort(
    (a, b) =>
      compareStrings(a.item.dueDate, b.item.dueDate) ||
      a.projectIndex - b.projectIndex ||
      a.item.line - b.item.line,
  )

  return { configured: true, items: collected.map((entry) => entry.item) }
}

export function removeManualProjectTodoSource(
  projectId: string,
  configPath: string = defaultProjectTodosConfigPath(),
): void {
  const config = loadProjectTodosConfig(configPath)
  if (!config) {
    throw new ProjectTodoNotFoundError(projectId)
  }

  const source = discoverProjectTodoSources(config).find((s) => s.id === projectId)
  if (!source) {
    throw new ProjectTodoNotFoundError(projectId)
  }

  if (source.origin === 'auto') {
    throw new ValidationError({ id: 'cannot_remove_auto' })
  }

  const nextConfig: ProjectTodosConfig = {
    roots: config.roots,
    files: config.files.filter((entry) => resolve(entry) !== source.path),
  }

  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tmpPath, JSON.stringify(nextConfig, null, 2) + '\n', 'utf8')
    renameSync(tmpPath, configPath)
  } catch (err) {
    try {
      unlinkSync(tmpPath)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

const BACKUP_KEEP_DAYS = 30
const BACKUP_FOLDER = 'project-todos-backup'

// 先寫同一個資料夾裡的隱藏暫存檔再換上去;中途失敗時原檔不變
function replaceFile(target: string, content: Buffer | string, mode: number, beforeSwap?: () => void) {
  const tmpPath = join(dirname(target), `.${basename(target)}.${process.pid}.${Date.now()}.tmp`)
  try {
    writeFileSync(tmpPath, content, { flag: 'wx', mode, flush: true })
    // 建檔的權限會被 umask 削掉,補回原檔的權限
    chmodSync(tmpPath, mode)
    beforeSwap?.()
    renameSync(tmpPath, target)
  } catch (err) {
    rmSync(tmpPath, { force: true })
    throw err
  }
}

// 每個檔案每天第一次寫入前留一份原檔。備份失敗就丟錯,不寫入
function backupOncePerDay(backupRoot: string, source: ProjectTodoSource, content: Buffer, today: string) {
  const dayDir = join(backupRoot, today)
  const target = join(dayDir, `${source.name}-${source.id}.md`)
  if (existsSync(target)) {
    return
  }
  mkdirSync(dayDir, { recursive: true })
  replaceFile(target, content, 0o600)

  const oldest = addDays(today, -BACKUP_KEEP_DAYS)
  for (const entry of readdirSync(backupRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name) && entry.name < oldest) {
      rmSync(join(backupRoot, entry.name), { recursive: true, force: true })
    }
  }
}

/**
 * 修改專案待辦檔裡的一個任務或子任務,規則見 decisions §6l「寫回」。
 * 檔案跟 ref 對不上時丟 ValidationError(line: 'changed'),不寫入。
 */
export function updateProjectTodo(
  projectId: string,
  ref: ProjectTodoRef,
  patch: ProjectTodoPatch,
  configPath: string = defaultProjectTodosConfigPath(),
  today: string = localDate(new Date()),
): ProjectTodoWrite {
  const config = loadProjectTodosConfig(configPath)
  const source =
    config && discoverProjectTodoSources(config).find((entry) => entry.id === projectId)
  if (!source || source.missing) {
    throw new ProjectTodoNotFoundError(projectId)
  }

  // symlink 要改的是它指到的檔案,不是把連結換成一般檔案
  const target = realpathSync(source.path)
  const original = readFileSync(target)
  const text = original.toString('utf8')
  if (!Buffer.from(text, 'utf8').equals(original)) {
    // 不是合法的 UTF-8:寫回會改壞沒動到的字
    throw new ValidationError({ file: 'invalid_encoding' })
  }

  const previousRevision = textRevision(text)
  const edit = editProjectTodoText(text, { ...ref, exact: ref.revision === previousRevision }, patch)
  if (edit.lines.length > 0) {
    backupOncePerDay(join(dirname(configPath), BACKUP_FOLDER), source, original, today)
    replaceFile(target, edit.text, statSync(target).mode & 0o777, () => {
      // 換上去之前再比一次,縮短 Obsidian 或 Claude 同時存檔時互相蓋掉的空窗
      if (!readFileSync(target).equals(original)) {
        throw new ValidationError({ line: 'changed' })
      }
    })
  }

  return {
    line: edit.line,
    previousRevision,
    revision: textRevision(edit.text),
    lines: edit.lines,
  }
}
