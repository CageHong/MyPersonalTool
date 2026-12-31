import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseProjectTodos, resolveProjectTodoRef, type ProjectTodoIssue } from './projectTodos'

// 規格:docs/tasks/project-todos-format.md、docs/tasks/decisions.md §6l
// 行號從 1 起算。priority:⏫ = 5、🔼 = 3、🔽 = 1,沒寫 = null(對照 lib/tasks.ts 的 PRIORITY_LEVELS)

function lines(...rows: string[]): string {
  return rows.join('\n')
}

function issues(text: string): ProjectTodoIssue[] {
  return parseProjectTodos(text).issues
}

describe('parseProjectTodos: 基本結構', () => {
  test('分組、任務、子任務、完成狀態', () => {
    const result = parseProjectTodos(
      lines(
        '## 這週',
        '- [ ] 寄出申請表',
        '- [ ] 整理範例資料夾',
        '    - [x] 搬舊檔',
        '    - [ ] 補說明',
        '## 已完成',
        '- [x] 設定備份',
      ),
    )
    assert.deepEqual(result.issues, [])
    assert.deepEqual(result.groups, [
      {
        name: '這週',
        line: 1,
        tasks: [
          { line: 2, raw: '- [ ] 寄出申請表', title: '寄出申請表', done: false, dueDate: null, priority: null, subtasks: [] },
          {
            line: 3,
            raw: '- [ ] 整理範例資料夾',
            title: '整理範例資料夾',
            done: false,
            dueDate: null,
            priority: null,
            subtasks: [
              { line: 4, raw: '    - [x] 搬舊檔', title: '搬舊檔', done: true, dueDate: null, priority: null },
              { line: 5, raw: '    - [ ] 補說明', title: '補說明', done: false, dueDate: null, priority: null },
            ],
          },
        ],
      },
      {
        name: '已完成',
        line: 6,
        tasks: [{ line: 7, raw: '- [x] 設定備份', title: '設定備份', done: true, dueDate: null, priority: null, subtasks: [] }],
      },
    ])
  })

  test('空檔案:沒有分組也沒有問題', () => {
    assert.deepEqual(parseProjectTodos(''), { groups: [], issues: [] })
  })

  test('沒有任務的分組照樣保留', () => {
    const result = parseProjectTodos(lines('## 這週', '', '## 之後', '- [ ] 範例'))
    assert.deepEqual(
      result.groups.map((g) => [g.name, g.tasks.length]),
      [
        ['這週', 0],
        ['之後', 1],
      ],
    )
  })

  test('第一個 ## 之前的說明文字與 # 標題略過', () => {
    const result = parseProjectTodos(
      lines('最後更新:2026-01-05', '', '# 待辦', '', '說明文字,含 `- [ ]` 這種行內程式碼', '- 一般項目', '## 這週', '- [ ] 範例'),
    )
    assert.deepEqual(result.issues, [])
    assert.equal(result.groups.length, 1)
    assert.equal(result.groups[0].line, 7)
  })

  test('空行哪裡都可以,包括任務與子任務之間', () => {
    const result = parseProjectTodos(lines('## 這週', '', '- [ ] 範例', '', '    - [ ] 子項', ''))
    assert.deepEqual(result.issues, [])
    assert.equal(result.groups[0].tasks[0].subtasks.length, 1)
  })

  test('只有空白字元的行算空行;行尾空白不影響', () => {
    const result = parseProjectTodos(lines('## 這週  ', '   ', '- [ ] 範例   '))
    assert.deepEqual(result.issues, [])
    assert.equal(result.groups[0].name, '這週')
    assert.equal(result.groups[0].tasks[0].title, '範例')
  })

  test('接受 CRLF 換行', () => {
    const result = parseProjectTodos('## 這週\r\n- [ ] 範例\r\n')
    assert.deepEqual(result.issues, [])
    assert.equal(result.groups[0].tasks[0].title, '範例')
  })
})

describe('parseProjectTodos: 欄位', () => {
  test('截止日與三種優先級', () => {
    const result = parseProjectTodos(
      lines('## 這週', '- [ ] 甲 📅 2026-01-09', '- [ ] 乙 ⏫', '- [ ] 丙 🔼', '- [ ] 丁 🔽'),
    )
    assert.deepEqual(result.issues, [])
    assert.deepEqual(
      result.groups[0].tasks.map((t) => [t.title, t.dueDate, t.priority]),
      [
        ['甲', '2026-01-09', null],
        ['乙', null, 5],
        ['丙', null, 3],
        ['丁', null, 1],
      ],
    )
  })

  test('欄位順序不限', () => {
    const result = parseProjectTodos(lines('## 這週', '- [ ] 甲 ⏫ 📅 2026-01-09', '- [ ] 乙 📅 2026-01-09 ⏫'))
    assert.deepEqual(result.issues, [])
    for (const task of result.groups[0].tasks) {
      assert.equal(task.dueDate, '2026-01-09')
      assert.equal(task.priority, 5)
    }
  })

  test('子任務也可以寫欄位', () => {
    const result = parseProjectTodos(lines('## 這週', '- [ ] 母', '    - [ ] 子 📅 2026-01-12 🔽'))
    assert.deepEqual(result.issues, [])
    assert.deepEqual(result.groups[0].tasks[0].subtasks[0], {
      line: 3,
      raw: '    - [ ] 子 📅 2026-01-12 🔽',
      title: '子',
      done: false,
      dueDate: '2026-01-12',
      priority: 1,
    })
  })

  test('標題裡的一般日期文字不是欄位', () => {
    const result = parseProjectTodos(lines('## 這週', '- [x] 確認做法(2026-01-03:不可行)'))
    assert.deepEqual(result.issues, [])
    assert.equal(result.groups[0].tasks[0].title, '確認做法(2026-01-03:不可行)')
    assert.equal(result.groups[0].tasks[0].dueDate, null)
  })
})

describe('parseProjectTodos: 不合格式的行(該行不讀,其他照讀)', () => {
  const cases: Array<[string, string[], ProjectTodoIssue[]]> = [
    [
      '第一個 ## 之後的非任務文字',
      ['## 這週', '說明', '- 一般項目', '# 標題', '- [ ] 範例'],
      [
        { line: 2, kind: 'error', reason: 'text_after_group' },
        { line: 3, kind: 'error', reason: 'text_after_group' },
        { line: 4, kind: 'error', reason: 'text_after_group' },
      ],
    ],
    ['### 標題', ['## 這週', '### 小節', '- [ ] 範例'], [{ line: 2, kind: 'error', reason: 'deep_heading' }]],
    [
      '縮排不是 0 或 4 個空格(含 tab、2 格、8 格)',
      ['## 這週', '- [ ] 母', '  - [ ] 二格', '\t- [ ] tab', '        - [ ] 八格'],
      [
        { line: 3, kind: 'error', reason: 'bad_indent' },
        { line: 4, kind: 'error', reason: 'bad_indent' },
        { line: 5, kind: 'error', reason: 'bad_indent' },
      ],
    ],
    [
      '[ ] / [x] 以外的狀態(含 [X]、[-])',
      ['## 這週', '- [-] 取消', '- [X] 大寫', '- [ ] 母', '    - [/] 子'],
      [
        { line: 2, kind: 'error', reason: 'bad_status' },
        { line: 3, kind: 'error', reason: 'bad_status' },
        { line: 5, kind: 'error', reason: 'bad_status' },
      ],
    ],
    [
      '不存在或格式錯的日期',
      ['## 這週', '- [ ] 甲 📅 2026-13-40', '- [ ] 乙 📅 2026-02-30', '- [ ] 丙 📅 2026-1-5'],
      [
        { line: 2, kind: 'error', reason: 'invalid_date' },
        { line: 3, kind: 'error', reason: 'invalid_date' },
        { line: 4, kind: 'error', reason: 'invalid_date' },
      ],
    ],
    [
      '在任何 ## 之前的任務與子任務',
      ['- [ ] 太早', '    - [ ] 也太早', '## 這週'],
      [
        { line: 1, kind: 'error', reason: 'task_before_group' },
        { line: 2, kind: 'error', reason: 'task_before_group' },
      ],
    ],
    [
      '欄位不在行尾',
      ['## 這週', '- [ ] 甲 📅 2026-01-09 寄出', '- [ ] 乙 ⏫ 寄出', '- [ ] 丙⏫'],
      [
        { line: 2, kind: 'error', reason: 'misplaced_field' },
        { line: 3, kind: 'error', reason: 'misplaced_field' },
        { line: 4, kind: 'error', reason: 'misplaced_field' },
      ],
    ],
    [
      '同一種欄位寫兩次',
      ['## 這週', '- [ ] 甲 📅 2026-01-09 📅 2026-01-10', '- [ ] 乙 ⏫ 🔽'],
      [
        { line: 2, kind: 'error', reason: 'duplicate_field' },
        { line: 3, kind: 'error', reason: 'duplicate_field' },
      ],
    ],
    [
      '標題是空的(含只有欄位)',
      ['## 這週', '- [ ] ', '- [ ] ⏫ 📅 2026-01-09'],
      [
        { line: 2, kind: 'error', reason: 'empty_title' },
        { line: 3, kind: 'error', reason: 'empty_title' },
      ],
    ],
    ['分組名稱是空的', ['## 這週', '## ', '## 之後'], [{ line: 2, kind: 'error', reason: 'empty_group_name' }]],
  ]

  for (const [name, rows, expected] of cases) {
    test(name, () => {
      assert.deepEqual(issues(lines(...rows)), expected)
    })
  }

  test('不合格式的行不讀,其他照讀', () => {
    const result = parseProjectTodos(lines('## 這週', '- [ ] 甲', '說明', '- [-] 乙', '- [ ] 丙'))
    assert.deepEqual(
      result.groups[0].tasks.map((t) => t.title),
      ['甲', '丙'],
    )
  })

  test('空分組名稱那一行不讀:底下的任務沒有所屬分組,算在 ## 之前', () => {
    const result = parseProjectTodos(lines('## ', '- [ ] 範例'))
    assert.deepEqual(result.groups, [])
    assert.deepEqual(result.issues, [
      { line: 1, kind: 'error', reason: 'empty_group_name' },
      { line: 2, kind: 'error', reason: 'task_before_group' },
    ])
  })

  test('母任務被跳過的子任務也不讀', () => {
    const result = parseProjectTodos(lines('## 這週', '- [-] 壞掉的母任務', '    - [ ] 子', '- [ ] 好的'))
    assert.deepEqual(result.issues, [
      { line: 2, kind: 'error', reason: 'bad_status' },
      { line: 3, kind: 'error', reason: 'orphan_subtask' },
    ])
    assert.deepEqual(
      result.groups[0].tasks.map((t) => [t.title, t.subtasks.length]),
      [['好的', 0]],
    )
  })

  test('分組標題後面直接接子任務', () => {
    assert.deepEqual(issues(lines('## 這週', '    - [ ] 子')), [{ line: 2, kind: 'error', reason: 'orphan_subtask' }])
  })

  test('子任務不會跨分組接到上一組的任務', () => {
    assert.deepEqual(issues(lines('## 這週', '- [ ] 母', '## 之後', '    - [ ] 子')), [
      { line: 4, kind: 'error', reason: 'orphan_subtask' },
    ])
  })

  test('子任務之間夾一行壞掉的子任務,後面的仍接在同一個母任務', () => {
    const result = parseProjectTodos(lines('## 這週', '- [ ] 母', '    - [ ] 一', '    - [-] 二', '    - [ ] 三'))
    assert.deepEqual(result.issues, [{ line: 4, kind: 'error', reason: 'bad_status' }])
    assert.deepEqual(
      result.groups[0].tasks[0].subtasks.map((s) => s.title),
      ['一', '三'],
    )
  })

  test('一行只回報一個問題;問題依行號排序', () => {
    const result = issues(lines('## 這週', '  - [-] 甲 📅 2026-13-40', '說明'))
    assert.equal(result.length, 2)
    assert.deepEqual(
      result.map((i) => i.line),
      [2, 3],
    )
  })
})

describe('parseProjectTodos: 警告(照檔案顯示)', () => {
  test('母任務 [x]、底下有 [ ] 子任務:照讀,母任務那一行列一則警告', () => {
    const result = parseProjectTodos(lines('## 這週', '- [x] 母', '    - [ ] 一', '    - [ ] 二', '    - [x] 三'))
    assert.deepEqual(result.issues, [{ line: 2, kind: 'warning', reason: 'done_parent_open_subtask' }])
    assert.equal(result.groups[0].tasks[0].done, true)
    assert.deepEqual(
      result.groups[0].tasks[0].subtasks.map((s) => s.done),
      [false, false, true],
    )
  })

  test('母任務 [x]、子任務全部 [x]:沒有警告', () => {
    assert.deepEqual(issues(lines('## 這週', '- [x] 母', '    - [x] 子')), [])
  })

  test('警告與錯誤一起依行號排序', () => {
    assert.deepEqual(issues(lines('## 這週', '說明', '- [x] 母', '    - [ ] 子')), [
      { line: 2, kind: 'error', reason: 'text_after_group' },
      { line: 3, kind: 'warning', reason: 'done_parent_open_subtask' },
    ])
  })
})

describe('parseProjectTodos: 完成日期與區塊 ID', () => {
  const first = (row: string) => parseProjectTodos(lines('## 這週', row))

  test('✅ 日期與行尾的 ^ID 不算標題,其他欄位照讀', () => {
    const result = first('- [x] 甲 ⏫ 📅 2026-01-09 ✅ 2026-01-08 ^ab-12')
    assert.deepEqual(result.issues, [])
    const task = result.groups[0].tasks[0]
    assert.deepEqual([task.title, task.dueDate, task.priority], ['甲', '2026-01-09', 5])
  })

  test('✅ 後面沒有日期、^ 前面沒有空白:都是標題的一部分', () => {
    assert.equal(first('- [ ] 打勾記號 ✅').groups[0].tasks[0].title, '打勾記號 ✅')
    assert.equal(first('- [ ] 算 x^2').groups[0].tasks[0].title, '算 x^2')
  })

  test('✅ 的日期不存在、或寫兩次:不合格式', () => {
    assert.equal(first('- [x] 甲 ✅ 2026-13-40').issues[0].reason, 'invalid_date')
    assert.equal(first('- [x] 甲 ✅ 2026-01-08 ✅ 2026-01-09').issues[0].reason, 'duplicate_field')
  })
})

describe('resolveProjectTodoRef', () => {
  const write = { line: 2, previousRevision: 'A', revision: 'B', lines: [{ line: 2, raw: '- [x] 甲' }] }
  const undo = { line: 2, previousRevision: 'B', revision: 'A', lines: [{ line: 2, raw: '- [ ] 甲' }] }

  test('前一個動作改過同一行:換成改完的原文與版本', () => {
    assert.deepEqual(resolveProjectTodoRef({ revision: 'A', line: 2, raw: '- [ ] 甲' }, [write]), {
      revision: 'B',
      line: 2,
      raw: '- [x] 甲',
    })
  })

  test('改的是別行:只換版本;版本接不上時不動', () => {
    const other = { revision: 'A', line: 3, raw: '- [ ] 乙' }
    assert.deepEqual(resolveProjectTodoRef(other, [write]), { ...other, revision: 'B' })
    const unrelated = { ...other, revision: 'Z' }
    assert.deepEqual(resolveProjectTodoRef(unrelated, [write]), unrelated)
  })

  test('勾選又取消,版本回到原本的:不會繞圈', () => {
    const ref = { revision: 'A', line: 2, raw: '- [ ] 甲' }
    assert.deepEqual(resolveProjectTodoRef(ref, [write, undo]), ref)
  })
})
