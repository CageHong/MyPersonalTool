import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { discoverProjectTodoSources, listProjectTodoSources, loadProjectTodosConfig } from './projectTodos'

// 規格:docs/tasks/decisions.md §6l(來源、設定檔、檔案消失)
// 名稱一律虛構;排序用 ASCII 名稱,避免依賴語系

let base: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'project-todos-'))
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

function touch(...parts: string[]): string {
  const file = join(base, ...parts)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, '## Week\n')
  return file
}

function pick(sources: ReturnType<typeof discoverProjectTodoSources>) {
  return sources.map((s) => ({ name: s.name, path: s.path, origin: s.origin, missing: s.missing }))
}

describe('discoverProjectTodoSources: 自動找(roots)', () => {
  test('<root>/*/OB_*/待辦.md,清單名取專案資料夾名,依名稱排序', () => {
    const beta = touch('dev', 'beta', 'OB_beta', '待辦.md')
    const alpha = touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    assert.deepEqual(pick(discoverProjectTodoSources({ roots: [join(base, 'dev')], files: [] })), [
      { name: 'alpha', path: alpha, origin: 'auto', missing: false },
      { name: 'beta', path: beta, origin: 'auto', missing: false },
    ])
  })

  test('只掃一層:更深的 OB_ 資料夾、根目錄本身的 OB_ 資料夾都不算', () => {
    touch('dev', 'alpha', 'sub', 'OB_deep', '待辦.md')
    touch('dev', 'alpha', 'node_modules', 'pkg', 'OB_x', '待辦.md')
    touch('dev', 'OB_root', '待辦.md')
    assert.deepEqual(discoverProjectTodoSources({ roots: [join(base, 'dev')], files: [] }), [])
  })

  test('沒有 待辦.md、或 OB_ 不是資料夾的不算;檔名不同的不算', () => {
    mkdirSync(join(base, 'dev', 'alpha', 'OB_alpha'), { recursive: true })
    touch('dev', 'beta', 'OB_beta')
    touch('dev', 'gamma', 'OB_gamma', 'todo.md')
    touch('dev', 'delta', 'notes', '待辦.md')
    assert.deepEqual(discoverProjectTodoSources({ roots: [join(base, 'dev')], files: [] }), [])
  })

  test('根目錄不存在時略過,不丟錯', () => {
    const alpha = touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    assert.deepEqual(
      pick(discoverProjectTodoSources({ roots: [join(base, 'nope'), join(base, 'dev')], files: [] })),
      [{ name: 'alpha', path: alpha, origin: 'auto', missing: false }],
    )
  })

  test('多個根目錄合併', () => {
    touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    touch('work', 'beta', 'OB_beta', '待辦.md')
    assert.deepEqual(
      discoverProjectTodoSources({ roots: [join(base, 'dev'), join(base, 'work')], files: [] }).map((s) => s.name),
      ['alpha', 'beta'],
    )
  })
})

describe('discoverProjectTodoSources: 手動列(files)', () => {
  test('所在資料夾是 OB_ 開頭時,清單名取上一層;否則取所在資料夾名', () => {
    const a = touch('docs', 'thesis', 'OB_thesis', '待辦.md')
    const b = touch('docs', 'notes', '待辦.md')
    assert.deepEqual(pick(discoverProjectTodoSources({ roots: [], files: [a, b] })), [
      { name: 'notes', path: b, origin: 'manual', missing: false },
      { name: 'thesis', path: a, origin: 'manual', missing: false },
    ])
  })

  test('手動列的檔案不存在:照樣列出,標 missing', () => {
    const gone = join(base, 'docs', 'gone', 'OB_gone', '待辦.md')
    assert.deepEqual(pick(discoverProjectTodoSources({ roots: [], files: [gone] })), [
      { name: 'gone', path: gone, origin: 'manual', missing: true },
    ])
  })

  test('同一個檔案自動找到又手動列:只出現一次,算 manual', () => {
    const alpha = touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    assert.deepEqual(
      pick(discoverProjectTodoSources({ roots: [join(base, 'dev')], files: [join(base, 'dev', 'alpha', '..', 'alpha', 'OB_alpha', '待辦.md')] })),
      [{ name: 'alpha', path: alpha, origin: 'manual', missing: false }],
    )
  })

  test('同名不同路徑:兩個都列,同名時依路徑排序', () => {
    const a = touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    const b = touch('docs', 'alpha', 'OB_alpha', '待辦.md')
    assert.deepEqual(
      pick(discoverProjectTodoSources({ roots: [join(base, 'dev')], files: [b] })).map((s) => s.path),
      [a, b].sort(),
    )
  })
})

describe('loadProjectTodosConfig', () => {
  test('設定檔不存在:回 null(左欄不出現「專案」區塊)', () => {
    assert.equal(loadProjectTodosConfig(join(base, 'missing.json')), null)
  })

  test('讀出 roots 與 files;少寫的鍵當空陣列', () => {
    const file = join(base, 'a.json')
    writeFileSync(file, JSON.stringify({ roots: ['/example/dev'] }))
    assert.deepEqual(loadProjectTodosConfig(file), { roots: ['/example/dev'], files: [] })
  })

  for (const [name, content] of [
    ['不是合法 JSON', '{ roots: '],
    ['不是物件', '[]'],
    ['roots 不是陣列', JSON.stringify({ roots: '/example/dev' })],
    ['陣列裡有非字串', JSON.stringify({ files: [1] })],
    ['相對路徑(含 ~)', JSON.stringify({ roots: ['~/dev'] })],
  ] as const) {
    test(`${name}:丟錯`, () => {
      const file = join(base, 'bad.json')
      writeFileSync(file, content)
      assert.throws(() => loadProjectTodosConfig(file))
    })
  }
})

describe('listProjectTodoSources', () => {
  test('設定檔不存在時回 configured: false 與空陣列', () => {
    assert.deepEqual(listProjectTodoSources(join(base, 'missing.json')), {
      configured: false,
      projects: [],
    })
  })

  test('計算 openCount（不含子任務與已完成）與 issueCount（錯誤 + 警告）；missing 時皆為 0', () => {
    const alpha = touch('dev', 'alpha', 'OB_alpha', '待辦.md')
    writeFileSync(
      alpha,
      [
        '## Week',
        '- [ ] 母任務一',
        '    - [ ] 子任務一',
        '- [x] 已完成母任務',
        '    - [ ] 未完成子任務（警告）',
        '- [ ] 母任務二',
        '非任務文字（錯誤）',
      ].join('\n'),
    )
    const gone = join(base, 'docs', 'gone', 'OB_gone', '待辦.md')
    const cfg = join(base, 'project-todos.json')
    writeFileSync(cfg, JSON.stringify({ roots: [join(base, 'dev')], files: [gone] }))

    const result = listProjectTodoSources(cfg)
    assert.equal(result.configured, true)
    assert.deepEqual(
      result.projects.map((p) => ({
        name: p.name,
        missing: p.missing,
        openCount: p.openCount,
        issueCount: p.issueCount,
      })),
      [
        { name: 'alpha', missing: false, openCount: 2, issueCount: 2 },
        { name: 'gone', missing: true, openCount: 0, issueCount: 0 },
      ],
    )
  })
})
