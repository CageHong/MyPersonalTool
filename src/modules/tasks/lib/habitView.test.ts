import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  circleModel,
  countOf,
  PERIOD_OPTIONS,
  progressLabel,
  scheduleLabel,
  stepCounts,
  stepDayCounts,
  streakLabel,
  type CircleModel,
} from './habitView'

const TODAY = '2026-09-19'

function circlesOf(model: CircleModel) {
  assert.equal(model.mode, 'circles')
  return model.mode === 'circles' ? model.circles : []
}

function fullOf(model: CircleModel) {
  assert.equal(model.mode, 'full')
  if (model.mode !== 'full') {
    throw new Error('not full')
  }
  return model
}

describe('circleModel', () => {
  test('done / next / pending by count, not by position', () => {
    assert.deepEqual(
      circlesOf(circleModel(2, 4)).map((circle) => circle.state),
      ['done', 'done', 'next', 'pending'],
    )
    assert.deepEqual(
      circlesOf(circleModel(0, 4)).map((circle) => circle.state),
      ['next', 'pending', 'pending', 'pending'],
    )
  })

  test('only the count+1-th (+1) and count-th (-1) circles are clickable', () => {
    assert.deepEqual(
      circlesOf(circleModel(2, 4)).map((circle) => circle.delta),
      [null, -1, 1, null],
    )
    // count 0:沒有可以退的
    assert.deepEqual(
      circlesOf(circleModel(0, 3)).map((circle) => circle.delta),
      [1, null, null],
    )
  })

  test('reaching the target collapses into the big check, which steps back once', () => {
    const full = fullOf(circleModel(4, 4))
    assert.equal(full.checkDelta, -1)
    assert.equal(full.overflow, 0)
    assert.equal(full.ratio, null)
  })

  test('with overflow the big check is not clickable', () => {
    for (const count of [5, 8]) {
      const full = fullOf(circleModel(count, 4))
      assert.equal(full.checkDelta, null, `count ${count}`)
    }
  })

  test('up to three overflow circles, then +N; ratio shown only with overflow', () => {
    assert.deepEqual(
      [5, 6, 7].map((count) => fullOf(circleModel(count, 4)).overflowAs),
      ['circles', 'circles', 'circles'],
    )
    const many = fullOf(circleModel(8, 4))
    assert.equal(many.overflowAs, 'number')
    assert.equal(many.overflow, 4)
    assert.equal(fullOf(circleModel(6, 4)).ratio, '6/4')
  })

  test('targets above six fall back to numbers', () => {
    assert.deepEqual(circleModel(3, 10), { mode: 'number', count: 3, target: 10 })
    assert.equal(circleModel(0, 6).mode, 'circles')
  })

  test('record-only habits have just a count', () => {
    assert.deepEqual(circleModel(5, null), { mode: 'record', count: 5 })
  })
})

describe('stepCounts', () => {
  test('+1 always lands on today', () => {
    const empty = stepCounts([], TODAY, 1)
    assert.deepEqual(empty.periodCounts, [{ date: TODAY, count: 1 }])
    assert.deepEqual(empty.writes, [{ date: TODAY, count: 1 }])

    // 本週稍早有紀錄,+1 仍記在今天,放在最前面
    const earlier = stepCounts([{ date: '2026-09-14', count: 2 }], TODAY, 1)
    assert.deepEqual(earlier.periodCounts, [
      { date: TODAY, count: 1 },
      { date: '2026-09-14', count: 2 },
    ])
    assert.deepEqual(earlier.writes, [{ date: TODAY, count: 1 }])

    const again = stepCounts(earlier.periodCounts, TODAY, 1)
    assert.deepEqual(again.writes, [{ date: TODAY, count: 2 }])
  })

  test('-1 works on the most recent date; a date that reaches zero disappears', () => {
    let counts = [
      { date: '2026-09-16', count: 1 },
      { date: '2026-09-14', count: 2 },
    ]

    let step = stepCounts(counts, TODAY, -1)
    assert.deepEqual(step.writes, [{ date: '2026-09-16', count: 0 }])
    assert.deepEqual(step.periodCounts, [{ date: '2026-09-14', count: 2 }])
    counts = step.periodCounts

    step = stepCounts(counts, TODAY, -1)
    assert.deepEqual(step.writes, [{ date: '2026-09-14', count: 1 }])
    counts = step.periodCounts

    step = stepCounts(counts, TODAY, -1)
    assert.deepEqual(step.writes, [{ date: '2026-09-14', count: 0 }])
    assert.deepEqual(step.periodCounts, [])

    // 沒有紀錄可退:什麼都不送
    assert.deepEqual(stepCounts([], TODAY, -1), { periodCounts: [], writes: [] })
  })

  test('multiple steps across dates send one final value per date', () => {
    const step = stepCounts(
      [
        { date: '2026-09-16', count: 1 },
        { date: '2026-09-14', count: 3 },
      ],
      TODAY,
      -3,
    )
    assert.deepEqual(step.writes, [
      { date: '2026-09-16', count: 0 },
      { date: '2026-09-14', count: 1 },
    ])
    assert.equal(countOf(step.periodCounts), 1)
  })

  test('does not mutate its input', () => {
    const counts = [{ date: TODAY, count: 1 }]
    stepCounts(counts, TODAY, 1)
    assert.deepEqual(counts, [{ date: TODAY, count: 1 }])
  })
})

// ---- 量與指定星期幾(decisions §6j「量與指定星期幾」) ----

describe('stepCounts with a step', () => {
  test('+ adds one step to today', () => {
    const result = stepCounts([{ date: TODAY, count: 250 }], TODAY, 1, 250)
    assert.deepEqual(result.periodCounts, [{ date: TODAY, count: 500 }])
    assert.deepEqual(result.writes, [{ date: TODAY, count: 500 }])
  })

  test('− removes one step from the latest day, floored at zero, without spilling into the day before', () => {
    const counts = [
      { date: TODAY, count: 100 },
      { date: '2026-09-18', count: 500 },
    ]
    const once = stepCounts(counts, TODAY, -1, 250)
    assert.deepEqual(once.periodCounts, [{ date: '2026-09-18', count: 500 }])
    assert.deepEqual(once.writes, [{ date: TODAY, count: 0 }])
    const twice = stepCounts(counts, TODAY, -2, 250)
    assert.deepEqual(twice.periodCounts, [{ date: '2026-09-18', count: 250 }])
  })

  test('step defaults to 1', () => {
    assert.deepEqual(stepCounts([], TODAY, 2).periodCounts, [{ date: TODAY, count: 2 }])
  })
})

describe('circleModel with unit and step', () => {
  test('circles only for plain counts: no unit and step 1', () => {
    assert.equal(circleModel(1, 4, 1, null).mode, 'circles')
    assert.deepEqual(circleModel(500, 2000, 250, 'ml'), { mode: 'number', count: 500, target: 2000 })
    assert.deepEqual(circleModel(1, 4, 1, 'km'), { mode: 'number', count: 1, target: 4 })
    assert.deepEqual(circleModel(2, 4, 2, null), { mode: 'number', count: 2, target: 4 })
  })

  test('record habits stay record', () => {
    assert.deepEqual(circleModel(300, null, 100, 'ml'), { mode: 'record', count: 300 })
  })
})

describe('progressLabel with a unit', () => {
  test('appends the unit', () => {
    assert.equal(progressLabel('daily', 1250, 2000, 'ml'), '今天 1250/2000 ml')
    assert.equal(progressLabel('daily', 300, null, 'ml'), '今天 300 ml')
  })

  test('without a unit it is unchanged', () => {
    assert.equal(progressLabel('weekly', 2, 4), '本週 2/4')
    assert.equal(progressLabel('daily', 3, null, null), '今天 3 次')
  })
})

describe('scheduleLabel', () => {
  test('lists the days Monday first', () => {
    // bit 0 = 星期一
    assert.equal(scheduleLabel((1 << 0) | (1 << 2) | (1 << 4)), '一、三、五')
    assert.equal(scheduleLabel(1 << 6), '日')
    assert.equal(scheduleLabel(127), '每天')
  })
})

describe('PERIOD_OPTIONS', () => {
  test('offers weekdays', () => {
    assert.deepEqual(
      PERIOD_OPTIONS.map((option) => option.value),
      ['daily', 'weekly', 'monthly', 'weekdays'],
    )
    assert.equal(PERIOD_OPTIONS[3].label, '指定星期幾')
  })
})

describe('streakLabel for weekdays', () => {
  test('counts scheduled days as times, not days', () => {
    assert.equal(streakLabel('weekdays', 3), '連續 3 次')
    assert.equal(streakLabel('daily', 3), '連續 3 天')
  })
})

describe('stepDayCounts', () => {
  const counts = [
    { date: '2026-09-16', count: 1 },
    { date: '2026-09-14', count: 300 },
  ]
  test('steps the given day and keeps newest first', () => {
    assert.deepEqual(stepDayCounts(counts, '2026-09-15', 1, 250), {
      periodCounts: [counts[0], { date: '2026-09-15', count: 250 }, counts[1]],
      writes: [{ date: '2026-09-15', count: 250 }],
    })
  })
  test('stops at zero, drops the empty day, and does nothing below zero', () => {
    const once = stepDayCounts(counts, '2026-09-14', -1, 500)
    assert.deepEqual(once, { periodCounts: [counts[0]], writes: [{ date: '2026-09-14', count: 0 }] })
    assert.deepEqual(stepDayCounts(once.periodCounts, '2026-09-14', -1, 500).writes, [])
  })
})
