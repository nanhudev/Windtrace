import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FrameBudget } from '../src/render/frame-budget'

test('dynamic resolution waits for fresh timings after stepping down and recovers gradually', () => {
  const budget = new FrameBudget()
  for (let i = 0; i < 28; i++) assert.equal(budget.sample(16.67, true), false)
  assert.equal(budget.sample(16.67, true), true)
  assert.equal(budget.scale, .9)

  for (let i = 0; i < 148; i++) assert.equal(budget.sample(8, true), false)
  assert.equal(budget.sample(8, true), true)
  assert.equal(budget.scale, .95)

  for (let i = 0; i < 149; i++) budget.sample(8, true)
  assert.equal(budget.scale, 1)
})

test('severe frame delays remain visible in the budget and can reduce resolution', () => {
  const budget = new FrameBudget()
  for (let i = 0; i < 29; i++) budget.sample(140, true)
  assert.equal(budget.p95, 140)
  assert.equal(budget.scale, .9)
})
