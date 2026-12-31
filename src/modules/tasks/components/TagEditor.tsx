import { useRef, useState, type FormEvent } from 'react'
import type { ApiError } from '@/modules/tasks/lib/errors'
import { normalizeTagName, sameTagName, sortTags, type Tag } from '@/modules/tasks/lib/tags'
import styles from './TagEditor.module.css'

const MAX_SUGGESTIONS = 8

type Props = {
  // 這個任務目前的標籤,依名稱
  value: Tag[]
  allTags: Tag[]
  labelId: string
  // 整份名稱送出;沒有的標籤由伺服器建立
  onSave: (names: string[]) => Promise<ApiError | null>
}

// 右欄的標籤:加、拿掉都立即存。改名與刪除標籤本身在左欄
export default function TagEditor({ value, allTags, labelId, onSave }: Props) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  // 寫入是整份取代:還有寫入沒回來時,下一次要接著上一次送出的內容改,
  // 不能拿畫面上的舊值組,否則連續加兩個會蓋掉前一個。只用來組請求,不拿來顯示
  const latestRef = useRef<string[] | null>(null)
  const pendingRef = useRef(0)

  async function save(change: (names: string[]) => string[]): Promise<ApiError | null> {
    const next = change(latestRef.current ?? value.map((tag) => tag.name))
    latestRef.current = next
    pendingRef.current += 1
    const failure = await onSave(next)
    pendingRef.current -= 1
    if (pendingRef.current === 0) {
      latestRef.current = null
    }
    return failure
  }

  async function add(raw: string) {
    const name = normalizeTagName(raw)
    if (name === '') {
      return
    }
    const failure = await save((names) =>
      names.some((item) => sameTagName(item, name)) ? names : [...names, name],
    )
    // 等待期間使用者已經開始打下一個的話,不要清掉
    if (failure === null) {
      setText((current) => (current === raw || current === text ? '' : current))
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void add(text)
  }

  const query = normalizeTagName(text).toLowerCase()
  const suggestions = sortTags(allTags)
    .filter((tag) => !value.some((item) => item.id === tag.id) && tag.name.toLowerCase().includes(query))
    .slice(0, MAX_SUGGESTIONS)

  return (
    <div className={styles.container}>
      {value.length > 0 && (
        <ul className={styles.tags} aria-labelledby={labelId}>
          {value.map((tag) => (
            <li key={tag.id} className={styles.tag}>
              <span className={styles.name}>#{tag.name}</span>
              <button
                type="button"
                className={styles.remove}
                aria-label={`拿掉標籤「${tag.name}」`}
                onClick={() => {
                  // 這顆按鈕會隨標籤消失,先把焦點移到輸入框
                  inputRef.current?.focus()
                  void save((names) => names.filter((name) => !sameTagName(name, tag.name)))
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className={styles.input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="加標籤"
          placeholder="加標籤"
        />
      </form>
      {/* 焦點在這一區時才顯示(CSS) */}
      {suggestions.length > 0 && (
        <div className={styles.suggestions} role="group" aria-label="已有的標籤">
          {suggestions.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className={styles.suggestion}
              // 焦點留在輸入框,可以接著加下一個
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                inputRef.current?.focus()
                void add(tag.name)
              }}
            >
              #{tag.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
