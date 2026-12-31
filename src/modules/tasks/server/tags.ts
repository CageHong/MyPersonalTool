import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../db'
import { task, taskListView, taskRecurrenceRuleTag, taskTag, taskTagLink } from '../db/schema'
import { normalizeTagName, sameTagName, TAG_NAME_MAX } from '../lib/tags'
import { NotFoundError, ValidationError } from './errors'

// 標籤(docs/tasks/decisions.md §6n)

export type Tag = typeof taskTag.$inferSelect
export type TagInput = { name: string }

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Executor = typeof db | Tx

function now(): number {
  return Math.floor(Date.now() / 1000)
}

// null = 不合法
function parseName(name: unknown): string | null {
  if (typeof name !== 'string') {
    return null
  }
  const normalized = normalizeTagName(name)
  return normalized === '' || normalized.length > TAG_NAME_MAX ? null : normalized
}

function assertName(name: unknown): string {
  if (typeof name !== 'string' || normalizeTagName(name) === '') {
    throw new ValidationError({ name: 'required' })
  }
  const parsed = parseName(name)
  if (parsed === null) {
    throw new ValidationError({ name: 'too_long' })
  }
  return parsed
}

function insertTag(tx: Tx, name: string): Tag {
  const timestamp = now()
  const [created] = tx
    .insert(taskTag)
    .values({ name, createdAt: timestamp, updatedAt: timestamp })
    .returning()
    .all()
  return created
}

export function listTags(): Tag[] {
  return db.select().from(taskTag).orderBy(asc(taskTag.id)).all()
}

export function createTag(input: TagInput): Tag {
  const name = assertName(input?.name)
  return db.transaction((tx) => {
    if (tx.select().from(taskTag).all().some((tag) => sameTagName(tag.name, name))) {
      throw new ValidationError({ name: 'taken' })
    }
    return insertTag(tx, name)
  })
}

export function updateTag(id: number, patch: Partial<TagInput>): Tag {
  const name = patch.name === undefined ? undefined : assertName(patch.name)
  return db.transaction((tx) => {
    const tags = tx.select().from(taskTag).all()
    const existing = tags.find((tag) => tag.id === id)
    if (existing === undefined) {
      throw new NotFoundError(id)
    }
    if (name === undefined || name === existing.name) {
      return existing
    }
    // 只改大小寫是改名,不算撞名
    if (tags.some((tag) => tag.id !== id && sameTagName(tag.name, name))) {
      throw new ValidationError({ name: 'taken' })
    }
    const [updated] = tx
      .update(taskTag)
      .set({ name, updatedAt: now() })
      .where(eq(taskTag.id, id))
      .returning()
      .all()
    return updated
  })
}

// 只拿掉標籤,任務與規則不動(關聯依外鍵 cascade);這個標籤的呈現設定一起刪
export function deleteTag(id: number): void {
  db.transaction((tx) => {
    const [deleted] = tx.delete(taskTag).where(eq(taskTag.id, id)).returning({ id: taskTag.id }).all()
    if (!deleted) {
      throw new NotFoundError(id)
    }
    tx.delete(taskListView).where(eq(taskListView.listKey, `tag:${id}`)).run()
  })
}

// 只驗證形狀,不碰資料庫;批次建立要在寫入前驗完
export function areTagNames(names: unknown): names is string[] {
  return Array.isArray(names) && names.every((name) => parseName(name) !== null)
}

// 名稱 → id,由小到大;沒有的就建立。重複的(含只差大小寫)算一個
export function resolveTagNames(tx: Tx, names: unknown): number[] {
  if (!areTagNames(names)) {
    throw new ValidationError({ tags: 'invalid_value' })
  }
  const known = tx.select().from(taskTag).all()
  const ids = new Set<number>()
  for (const raw of names) {
    const name = normalizeTagName(raw)
    let tag = known.find((item) => sameTagName(item.name, name))
    if (tag === undefined) {
      tag = insertTag(tx, name)
      known.push(tag)
    }
    ids.add(tag.id)
  }
  return [...ids].sort((a, b) => a - b)
}

export function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

export function taskTagIds(executor: Executor, taskId: number): number[] {
  return executor
    .select({ tagId: taskTagLink.tagId })
    .from(taskTagLink)
    .where(eq(taskTagLink.taskId, taskId))
    .orderBy(asc(taskTagLink.tagId))
    .all()
    .map((row) => row.tagId)
}

export function setTaskTags(tx: Tx, taskId: number, tagIds: number[]): void {
  tx.delete(taskTagLink).where(eq(taskTagLink.taskId, taskId)).run()
  for (const tagId of tagIds) {
    tx.insert(taskTagLink).values({ taskId, tagId }).run()
  }
}

export function ruleTagIds(executor: Executor, ruleId: number): number[] {
  return executor
    .select({ tagId: taskRecurrenceRuleTag.tagId })
    .from(taskRecurrenceRuleTag)
    .where(eq(taskRecurrenceRuleTag.ruleId, ruleId))
    .orderBy(asc(taskRecurrenceRuleTag.tagId))
    .all()
    .map((row) => row.tagId)
}

export function setRuleTags(tx: Tx, ruleId: number, tagIds: number[]): void {
  tx.delete(taskRecurrenceRuleTag).where(eq(taskRecurrenceRuleTag.ruleId, ruleId)).run()
  for (const tagId of tagIds) {
    tx.insert(taskRecurrenceRuleTag).values({ ruleId, tagId }).run()
  }
}

// 規則的標籤改了:所有未完成、不在垃圾桶的實例跟著改(含今天與逾期),同規則的 listId
export function applyRuleTagsToInstances(tx: Tx, ruleId: number, tagIds: number[]): void {
  const instances = tx
    .select({ id: task.id })
    .from(task)
    .where(and(eq(task.recurrenceRuleId, ruleId), isNull(task.completedAt), isNull(task.deletedAt)))
    .all()
  for (const instance of instances) {
    setTaskTags(tx, instance.id, tagIds)
  }
}

// 任務列附上 tagIds(由小到大)。整張關聯表讀一次再分組,不逐筆查
export function withTags<T extends { id: number }>(
  executor: Executor,
  rows: T[],
): (T & { tagIds: number[] })[] {
  const only = rows.length === 1 ? inArray(taskTagLink.taskId, [rows[0].id]) : undefined
  const byTask = new Map<number, number[]>()
  for (const link of executor.select().from(taskTagLink).where(only).orderBy(asc(taskTagLink.tagId)).all()) {
    byTask.set(link.taskId, [...(byTask.get(link.taskId) ?? []), link.tagId])
  }
  return rows.map((row) => ({ ...row, tagIds: byTask.get(row.id) ?? [] }))
}
