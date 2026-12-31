import type { Task } from './tasks'

// GET /api/tasks/tags 的一筆
export type Tag = { id: number; name: string }

export const TAG_NAME_MAX = 30

// 習慣打的「#旅行」等同「旅行」;連續空白算一個
export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/^[#＃]+/, '').trim().replace(/\s+/g, ' ')
}

export function sameTagName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' })

export function sortTags(tags: Tag[]): Tag[] {
  return [...tags].sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id)
}

// 這個任務的標籤,依名稱
export function tagsOf(task: Task, tags: Tag[]): Tag[] {
  return sortTags(tags.filter((tag) => task.tagIds.includes(tag.id)))
}
