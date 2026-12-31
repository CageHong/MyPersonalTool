import type { ProjectTodoIssueReason } from './projectTodos'

// API 錯誤的前端表示法與中文訊息。
// 分兩種:欄位錯誤(畫面上有欄位可以標示)與泛用錯誤(只能整段顯示)。
// 錯誤代碼一律在這裡轉成中文,元件不碰原始代碼,也不顯示 API 的英文訊息。

// 欄位名 → 錯誤代碼,例如 { title: 'required' }
export type FieldErrors = Record<string, string>

export type GeneralCode =
  // 來自 API 的 error.code
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'VALIDATION_FAILED'
  // fetch 本身失敗:網路中斷、伺服器沒起來
  | 'NETWORK'
  // 回應不是預期的形狀
  | 'BAD_RESPONSE'

export type ApiError = { kind: 'fields'; fields: FieldErrors } | { kind: 'general'; code: GeneralCode }

export const NETWORK_ERROR: ApiError = { kind: 'general', code: 'NETWORK' }

// 畫面上真的有欄位可以標示的 key。API 的 fields 還會出現 id、body 這種協定層的 key,
// 它們沒有對應的輸入框,歸類成泛用錯誤
const DISPLAY_FIELDS = [
  'title',
  'notes',
  'dueDate',
  'priority',
  'name',
  'target',
  'unit',
  'step',
  'weekdays',
  'times',
  'date',
  'reminders',
  'daysBefore',
  'kind',
  'time',
  'listId',
  'tags',
  'description',
  'goalType',
  'status',
  'targetDate',
  'startTime',
  'durationMinutes',
  'note',
  'schedules',
  'folderId',
  'items',
  'line',
  'file',
] as const

const GENERAL_CODES: readonly string[] = ['NOT_FOUND', 'INTERNAL_ERROR', 'VALIDATION_FAILED']

const FIELD_MESSAGES: Record<string, string> = {
  'title.required': '標題不能空白',
  'dueDate.invalid_format': '日期格式不正確,要像 2026-09-18',
  'priority.invalid_value': '優先級只能是無、低、中、高',
  'name.required': '名稱不能空白',
  'name.taken': '已經有同名的標籤',
  'name.too_long': '名稱最多 30 個字',
  'tags.invalid_value': '標籤名稱不能空白,最多 30 個字',
  'tags.not_allowed': '重複任務的標籤要改在規則上,請重新整理後再試',
  'targetDate.invalid_format': '日期格式不正確,要像 2026-09-18',
  'target.invalid_value': '目標次數要是 1 以上的整數;留空代表只記錄次數',
  'unit.invalid_value': '單位最多 10 個字',
  'step.invalid_value': '每次增減要是 1 以上的整數',
  'weekdays.required': '請至少選一天',
  'weekdays.invalid_value': '星期格式不正確',
  'times.out_of_order': '順序不對,必須是早上 < 下午 < 晚上',
  'date.invalid_format': '日期格式不正確,要像 2026-09-18',
  'startTime.invalid_format': '時刻格式不正確,要像 09:00',
  'durationMinutes.invalid_value': '時長要是 1 到 1440 的整數(分鐘)',
  'schedules.exists': '已經排進時間軸的任務不能重複,請先刪除它的排程',
  'date.in_past': '提醒時間已經過了,請選未來的時間',
  'date.not_scheduled': '今天沒有排定',
  'reminders.too_many': '最多只能設 5 則提醒',
  'daysBefore.invalid_value': '提前天數不正確',
  'kind.invalid_value': '提醒類型不正確',
  'time.invalid_value': '時刻格式不正確,要像 09:00',
  'listId.invalid_value': '指定的清單不存在或已歸檔',
  'listId.not_allowed': '重複實例不能單獨移動清單,請修改重複規則',
  'folderId.invalid_value': '指定的資料夾不存在',
  'title.reserved_marker': '標題不能換行,也不能包含 📅 ⏫ 🔼 🔽,或以完成日期、^代號結尾',
  'line.changed': '檔案已經變了,這次修改沒有寫入;畫面已重新載入,請再試一次',
  'file.invalid_encoding': '這個檔案不是 UTF-8 編碼,為了不弄壞內容,沒有寫入',
  'items.mismatch': '排序項目與目前清單不一致',
}

const GENERAL_MESSAGES: Record<GeneralCode, string> = {
  NOT_FOUND: '找不到這個任務,可能已經被刪除了',
  INTERNAL_ERROR: '伺服器發生錯誤,請稍後再試',
  VALIDATION_FAILED: '送出的內容不合法',
  NETWORK: '連線失敗,請檢查網路後再試一次',
  BAD_RESPONSE: '伺服器回應看不懂,請稍後再試',
}

// 對應不到的代碼給中文 fallback,不要把原始代碼漏到畫面上
export function fieldMessage(field: string, code: string): string {
  return FIELD_MESSAGES[`${field}.${code}`] ?? '這個欄位的值不正確'
}

export function generalMessage(code: GeneralCode): string {
  return GENERAL_MESSAGES[code] ?? '操作失敗,請再試一次'
}

// 修改或刪除 checklist 項目時的泛用錯誤。API 的 404 不分資源,
// 由前端依動作決定是「項目」不見了;其餘代碼和任務共用同一套訊息
export function checklistItemMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個項目,可能已被刪除' : generalMessage(code)
}

// 讀取重複規則時的泛用錯誤。404 是「規則」不見了,不是任務;其餘代碼和任務共用
export function recurrenceRuleMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個重複規則' : generalMessage(code)
}

// 習慣的一般寫入(新增、改欄位、停止、刪除)的泛用錯誤。404 是「習慣」不見了
export function habitMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個習慣,可能已經被刪除了' : generalMessage(code)
}

// 目標寫入的泛用錯誤。404 是「目標」不見了
export function goalMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個目標' : generalMessage(code)
}

// 排程寫入的泛用錯誤。404 是那一段時間不見了
export function scheduleMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這段排程,可能已經被刪除了' : generalMessage(code)
}

// 提醒與通知設定的泛用錯誤。404 是提醒或所屬項目不見了
export function reminderMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這則提醒,可能已經被刪除了' : generalMessage(code)
}

// 垃圾桶寫入(還原、永久刪除)的泛用錯誤。404 代表任務可能已被還原或永久刪除
export function trashMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個任務,可能已被還原或永久刪除' : generalMessage(code)
}

// 自訂清單寫入的泛用錯誤。404 代表清單可能已被刪除
export function listMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個清單,可能已經被刪除了' : generalMessage(code)
}

// 標籤寫入的泛用錯誤。404 代表標籤可能已被刪除
export function tagMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個標籤,可能已經被刪除了' : generalMessage(code)
}

// 清單資料夾寫入的泛用錯誤。404 代表資料夾可能已被刪除
export function folderMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個資料夾,可能已經被刪除了' : generalMessage(code)
}

// 專案待辦讀取或移除的泛用錯誤。404 代表專案待辦來源不存在
export function projectTodoMessage(code: GeneralCode): string {
  return code === 'NOT_FOUND' ? '找不到這個專案待辦' : generalMessage(code)
}

const PROJECT_TODO_ISSUE_MESSAGES: Record<ProjectTodoIssueReason, string> = {
  text_after_group: '分組標題後只能寫任務或空行',
  deep_heading: '不支援三層以上的標題（###）',
  bad_indent: '縮排必須是 0 或 4 個空格',
  bad_status: '任務狀態只能是 [ ] 或 [x]',
  invalid_date: '截止日格式不正確或日期不存在（應為 📅 YYYY-MM-DD）',
  task_before_group: '任務必須寫在 ## 分組標題底下',
  misplaced_field: '欄位標記（📅 / ⏫ / 🔼 / 🔽）必須放在行尾，並與標題以空白隔開',
  duplicate_field: '同一行重複出現相同的欄位標記',
  empty_title: '任務標題不能空白',
  empty_group_name: '## 分組名稱不能空白',
  orphan_subtask: '子任務前面沒有對應的母任務',
  done_parent_open_subtask: '母任務已勾選完成，但底下還有未完成的子任務',
}

export function projectTodoIssueMessage(reason: ProjectTodoIssueReason | string): string {
  return (PROJECT_TODO_ISSUE_MESSAGES as Record<string, string>)[reason] ?? '格式不符，請檢查這一行的寫法'
}

// 習慣計數失敗:畫面已經從樂觀值還原成伺服器上的次數,訊息要講明,不能靜靜還原。
// 400 多半是習慣剛被停止(停止中不能記錄)、未排定日或畫面不是最新的
export function habitCountMessage(failure: GeneralCode | ApiError): string {
  if (typeof failure !== 'string') {
    if (failure.kind === 'fields' && failure.fields.date === 'not_scheduled') {
      return '這次記錄沒有存進去(今天沒有排定),次數已還原成伺服器上的值'
    }
    return habitCountMessage(failure.kind === 'general' ? failure.code : 'VALIDATION_FAILED')
  }
  const reason =
    failure === 'VALIDATION_FAILED'
      ? '這次記錄沒有存進去(習慣可能已停止)'
      : failure === 'NOT_FOUND'
        ? '這次記錄沒有存進去(習慣可能已被刪除)'
        : `這次記錄沒有存進去:${generalMessage(failure)}`
  return `${reason},次數已還原成伺服器上的值`
}

function toGeneralCode(code: unknown): GeneralCode {
  return typeof code === 'string' && GENERAL_CODES.includes(code)
    ? (code as GeneralCode)
    : 'BAD_RESPONSE'
}

// 回應不 ok 時呼叫。fields 裡有畫面上的欄位就是欄位錯誤,其餘一律泛用
export async function readApiError(response: Response): Promise<ApiError> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    return { kind: 'general', code: 'BAD_RESPONSE' }
  }

  const error = (body as { error?: { code?: unknown; fields?: Record<string, unknown> } })?.error
  if (!error) {
    return { kind: 'general', code: 'BAD_RESPONSE' }
  }

  if (error.fields) {
    const fields: FieldErrors = {}
    for (const field of DISPLAY_FIELDS) {
      const code = error.fields[field]
      if (typeof code === 'string') {
        fields[field] = code
      }
    }
    if (Object.keys(fields).length > 0) {
      return { kind: 'fields', fields }
    }
  }

  return { kind: 'general', code: toGeneralCode(error.code) }
}
