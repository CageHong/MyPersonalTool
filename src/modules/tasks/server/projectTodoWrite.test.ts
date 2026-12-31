import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import type { ProjectTodoPatch } from '../lib/projectTodos'
import { ProjectTodoNotFoundError, ValidationError } from './errors'
import { getProjectTodoDetail, listProjectTodoSources, updateProjectTodo } from './projectTodos'

// 規格:docs/tasks/decisions.md §6l「寫回」。名稱一律虛構

const TODAY = '2026-01-10'
let base: string
let cfg: string
let file: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'project-todos-write-'))
  cfg = join(base, 'data', 'project-todos.json')
  file = join(base, 'dev', 'alpha', 'OB_alpha', '待辦.md')
  mkdirSync(dirname(cfg), { recursive: true })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(cfg, JSON.stringify({ roots: [join(base, 'dev')] }))
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

const read = () => readFileSync(file, 'utf8')
const projectId = () => listProjectTodoSources(cfg).projects[0].id

// 照畫面上看到的樣子取得某一行的 ref
function refAt(line: number) {
  const { revision } = getProjectTodoDetail(projectId(), cfg)
  return { revision, line, raw: read().split(/\r?\n/)[line - 1] }
}

function update(ref: ReturnType<typeof refAt>, patch: ProjectTodoPatch, today = TODAY) {
  return updateProjectTodo(projectId(), ref, patch, cfg, today)
}

// 把一行放在檔案裡改一次,回傳改完的那一行
function editRow(row: string, patch: ProjectTodoPatch): string {
  writeFileSync(file, `## 這週\n${row}\n`)
  update(refAt(2), patch)
  return read().split('\n')[1]
}

function failsWith(fields: Record<string, string>) {
  return (error: unknown) => {
    assert.ok(error instanceof ValidationError)
    assert.deepEqual(error.fields, fields)
    return true
  }
}

describe('updateProjectTodo: 改一行', () => {
  for (const [name, row, patch, expected] of [
    ['勾完成不加完成日期', '- [ ] 甲 📅 2026-01-09', { done: true }, '- [x] 甲 📅 2026-01-09'],
    ['取消完成拿掉 ✅ 日期,^ID 留著', '- [x] 甲 ✅ 2026-01-08 ^ab12', { done: false }, '- [ ] 甲 ^ab12'],
    ['改標題,欄位與空白照舊', '- [ ]  甲  ⏫ 📅 2026-01-09  ', { title: ' 乙 ' }, '- [ ]  乙  ⏫ 📅 2026-01-09  '],
    ['改截止日,位置不變', '- [ ] 甲 📅 2026-01-09 ⏫', { dueDate: '2026-02-01' }, '- [ ] 甲 📅 2026-02-01 ⏫'],
    ['加截止日,接在優先級後面', '- [x] 甲 ⏫ ✅ 2026-01-08 ^ab12', { dueDate: '2026-02-01' }, '- [x] 甲 ⏫ 📅 2026-02-01 ✅ 2026-01-08 ^ab12'],
    ['拿掉截止日', '- [ ] 甲 📅 2026-01-09 ⏫', { dueDate: null }, '- [ ] 甲 ⏫'],
    ['加優先級,接在標題後面', '- [ ] 甲 📅 2026-01-09', { priority: 3 }, '- [ ] 甲 🔼 📅 2026-01-09'],
    ['改優先級', '- [ ] 甲 ⏫', { priority: 1 }, '- [ ] 甲 🔽'],
    ['拿掉優先級', '- [ ] 甲 ⏫ 📅 2026-01-09', { priority: null }, '- [ ] 甲 📅 2026-01-09'],
    ['一次改多個', '- [ ] 甲', { title: '乙', priority: 5, dueDate: '2026-02-01', done: true }, '- [x] 乙 ⏫ 📅 2026-02-01'],
    ['標題裡的 $& 照字面寫', '- [ ] 甲', { title: '$& 乙' }, '- [ ] $& 乙'],
  ] as [string, string, ProjectTodoPatch, string][]) {
    test(name, () => assert.equal(editRow(row, patch), expected))
  }

  test('其他內容、CRLF、混用的換行、沒有檔尾換行、BOM 都不變', () => {
    writeFileSync(file, '\uFEFF說明\r\n\r\n## 這週\r\n- [ ] 甲\r\n###壞行\n- [ ] 乙  \r\n\n- [x] 丙')
    update(refAt(4), { done: true })
    assert.equal(read(), '\uFEFF說明\r\n\r\n## 這週\r\n- [x] 甲\r\n###壞行\n- [ ] 乙  \r\n\n- [x] 丙')
    update(refAt(8), { title: '丁' })
    assert.ok(read().endsWith('\n- [x] 丁'))
  })
})

describe('updateProjectTodo: 母任務與子任務', () => {
  const start = '## 這週\n- [ ] 母\n    - [x] 一 ✅ 2026-01-01\n    - [ ] 二\n- [ ] 別的\n'

  test('勾母任務:未完成的子任務一起勾,已完成的與別的任務不動;回傳改到的行', () => {
    writeFileSync(file, start)
    const result = update(refAt(2), { done: true })
    assert.equal(read(), '## 這週\n- [x] 母\n    - [x] 一 ✅ 2026-01-01\n    - [x] 二\n- [ ] 別的\n')
    assert.deepEqual(result.lines, [
      { line: 2, raw: '- [x] 母' },
      { line: 4, raw: '    - [x] 二' },
    ])
    assert.equal(result.revision, getProjectTodoDetail(projectId(), cfg).revision)
  })

  test('取消母任務:子任務維持原樣', () => {
    writeFileSync(file, '## 這週\n- [x] 母\n    - [x] 一\n')
    update(refAt(2), { done: false })
    assert.equal(read(), '## 這週\n- [ ] 母\n    - [x] 一\n')
  })

  test('取消子任務:已完成的母任務一起取消,其他子任務不動', () => {
    writeFileSync(file, '## 這週\n- [x] 母 ✅ 2026-01-08\n    - [x] 一\n    - [x] 二\n')
    update(refAt(4), { done: false })
    assert.equal(read(), '## 這週\n- [ ] 母\n    - [x] 一\n    - [ ] 二\n')
  })

  test('勾完所有子任務不影響母任務', () => {
    writeFileSync(file, start)
    update(refAt(4), { done: true })
    assert.match(read(), /- \[ \] 母/)
  })
})

describe('updateProjectTodo: 檔案在這期間變了', () => {
  test('行號移動、原文只有一行相同:改那一行,回傳新的行號', () => {
    writeFileSync(file, '## 這週\n- [ ] 甲\n- [ ] 乙\n')
    const ref = refAt(2)
    writeFileSync(file, '## 這週\n- [ ] 新的\n- [ ] 甲\n- [ ] 乙\n')
    assert.equal(update(ref, { done: true }).line, 3)
    assert.equal(read(), '## 這週\n- [ ] 新的\n- [x] 甲\n- [ ] 乙\n')
  })

  for (const [name, next] of [
    ['那一行被改過', '## 這週\n- [ ] 甲改\n- [ ] 乙\n'],
    ['那一行不見了', '## 這週\n- [ ] 乙\n'],
    ['變成兩行相同(原行號也相同)', '## 這週\n- [ ] 甲\n- [ ] 甲\n'],
    ['移到第一個 ## 之前,不再是任務', '- [ ] 甲\n## 這週\n'],
  ] as const) {
    test(`${name}:不寫入,也不留備份`, () => {
      writeFileSync(file, '## 這週\n- [ ] 甲\n- [ ] 乙\n')
      const ref = refAt(2)
      writeFileSync(file, next)
      assert.throws(() => update(ref, { done: true }), failsWith({ line: 'changed' }))
      assert.equal(read(), next)
      assert.equal(existsSync(join(base, 'data', 'project-todos-backup')), false)
    })
  }

  test('檔案沒變時,兩行相同也照行號改', () => {
    writeFileSync(file, '## 這週\n- [ ] 甲\n- [ ] 甲\n')
    update(refAt(3), { done: true })
    assert.equal(read(), '## 這週\n- [ ] 甲\n- [x] 甲\n')
  })

  test('專案不存在或檔案不見:NotFound', () => {
    writeFileSync(file, '## 這週\n- [ ] 甲\n')
    const ref = refAt(2)
    const id = projectId()
    rmSync(file)
    assert.throws(() => updateProjectTodo(id, ref, { done: true }, cfg, TODAY), ProjectTodoNotFoundError)
  })
})

describe('updateProjectTodo: 驗證', () => {
  for (const [name, patch, fields] of [
    ['空標題', { title: '  ' }, { title: 'required' }],
    ['標題有換行', { title: '甲\n- [ ] 乙' }, { title: 'reserved_marker' }],
    ['標題有欄位標記', { title: '甲 ⏫ 乙' }, { title: 'reserved_marker' }],
    ['標題結尾像截止日', { title: '甲 📅 2026-01-09' }, { title: 'reserved_marker' }],
    ['標題結尾像完成日期', { title: '甲 ✅ 2026-01-09' }, { title: 'reserved_marker' }],
    ['標題結尾像 ^ID', { title: '甲 ^ab12' }, { title: 'reserved_marker' }],
    ['不存在的日期', { dueDate: '2026-02-30' }, { dueDate: 'invalid_format' }],
    ['優先級', { priority: 2 }, { priority: 'invalid_value' }],
    ['done 不是布林', { done: 'yes' }, { done: 'invalid_value' }],
  ] as [string, ProjectTodoPatch, Record<string, string>][]) {
    test(`${name}:不寫入`, () => {
      writeFileSync(file, '## 這週\n- [ ] 甲\n')
      assert.throws(() => update(refAt(2), patch), failsWith(fields))
      assert.equal(read(), '## 這週\n- [ ] 甲\n')
    })
  }

  test('不是合法 UTF-8 的檔案不寫入', () => {
    const content = Buffer.concat([Buffer.from('## 這週\n- [ ] 甲\n'), Buffer.from([0xff, 0x0a])])
    writeFileSync(file, content)
    assert.throws(() => update(refAt(2), { done: true }), failsWith({ file: 'invalid_encoding' }))
    assert.ok(readFileSync(file).equals(content))
  })
})

describe('updateProjectTodo: 檔案與備份', () => {
  const backupRoot = () => join(base, 'data', 'project-todos-backup')

  test('保留權限,不留暫存檔;內容沒變時不寫也不備份', () => {
    writeFileSync(file, '## 這週\n- [x] 甲\n')
    chmodSync(file, 0o600)
    update(refAt(2), { done: true })
    assert.equal(existsSync(backupRoot()), false)
    update(refAt(2), { done: false })
    assert.equal(statSync(file).mode & 0o777, 0o600)
    chmodSync(file, 0o664)
    update(refAt(2), { done: true })
    assert.equal(statSync(file).mode & 0o777, 0o664)
    assert.deepEqual(readdirSync(dirname(file)), ['待辦.md'])
  })

  test('symlink 仍是 symlink,改的是指到的檔案', () => {
    const real = join(base, 'real.md')
    writeFileSync(real, '## 這週\n- [ ] 甲\n')
    symlinkSync(real, file)
    update(refAt(2), { done: true })
    assert.ok(lstatSync(file).isSymbolicLink())
    assert.equal(readFileSync(real, 'utf8'), '## 這週\n- [x] 甲\n')
  })

  test('每天第一次寫入前備份原檔,同一天不重複;超過 30 天的刪掉,其他東西不動', () => {
    writeFileSync(file, '## 這週\n- [ ] 甲\n')
    mkdirSync(join(backupRoot(), '2025-12-10'), { recursive: true })
    mkdirSync(join(backupRoot(), '2025-12-11'))
    mkdirSync(join(backupRoot(), 'keep'))
    update(refAt(2), { title: '乙' })
    update(refAt(2), { title: '丙' })
    const day = join(backupRoot(), TODAY)
    assert.deepEqual(readdirSync(day), [`alpha-${projectId()}.md`])
    assert.equal(readFileSync(join(day, readdirSync(day)[0]), 'utf8'), '## 這週\n- [ ] 甲\n')
    assert.deepEqual(readdirSync(backupRoot()).sort(), ['2025-12-11', TODAY, 'keep'])
    update(refAt(2), { title: '丁' }, '2026-01-11')
    assert.match(readFileSync(join(backupRoot(), '2026-01-11', `alpha-${projectId()}.md`), 'utf8'), /丙/)
  })

  test('備份失敗就不寫入', () => {
    writeFileSync(file, '## 這週\n- [ ] 甲\n')
    writeFileSync(backupRoot(), '擋住資料夾')
    assert.throws(() => update(refAt(2), { done: true }))
    assert.equal(read(), '## 這週\n- [ ] 甲\n')
  })
})
