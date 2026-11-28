import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { fieldMessage, generalMessage, type ApiError } from '@/modules/tasks/lib/errors'
import styles from './ListNameDialog.module.css'

type Props = {
  open: boolean
  title: string
  initialName: string
  confirmLabel: string
  onSubmit: (name: string) => Promise<ApiError | null>
  onCancel: () => void
  triggerRef: RefObject<HTMLElement | null>
}

export default function ListNameDialog({
  open,
  title,
  initialName,
  confirmLabel,
  onSubmit,
  onCancel,
  triggerRef,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const inputId = useId()
  const errorId = useId()

  const [name, setName] = useState(initialName)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) {
      return
    }
    if (open) {
      // 開啟時重設為初始名稱與無錯誤;失敗時留在對話框裡,不會重跑這一段
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(initialName)
      setError(null)
      if (!dialog.open) {
        dialog.showModal()
      }
      inputRef.current?.focus()
      inputRef.current?.select()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [initialName, open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) {
      return
    }
    setPending(true)
    const failure = await onSubmit(name)
    setPending(false)

    if (failure === null) {
      ref.current?.close()
      return
    }

    // 失敗時保留輸入值並顯示中文錯誤訊息
    if (failure.kind === 'fields') {
      const code = failure.fields.name
      setError(code ? fieldMessage('name', code) : generalMessage('VALIDATION_FAILED'))
    } else {
      setError(generalMessage(failure.code))
    }
    inputRef.current?.focus()
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={styles.dialog}
      onClose={() => {
        if (open) {
          onCancel()
        }
        if (triggerRef.current?.isConnected) {
          triggerRef.current.focus()
        }
      }}
      onClick={(event) => {
        if (event.target === ref.current) {
          ref.current.close()
        }
      }}
    >
      <form className={styles.content} onSubmit={(event) => void handleSubmit(event)}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>

        <div className={styles.field}>
          <label htmlFor={inputId} className={styles.label}>
            名稱
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            className={error !== null ? `${styles.input} ${styles.inputError}` : styles.input}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              if (error !== null) {
                setError(null)
              }
            }}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? errorId : undefined}
          />
          {error !== null && (
            <p id={errorId} className={styles.error} role="alert">
              {error}
            </p>
          )}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.cancel}
            onClick={() => ref.current?.close()}
          >
            取消
          </button>
          <button type="submit" className={styles.confirm} disabled={pending}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
