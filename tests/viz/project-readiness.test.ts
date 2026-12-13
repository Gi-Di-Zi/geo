import assert from 'node:assert/strict'
import test from 'node:test'
import manifest from '../../.dkb/project-readiness.json' with { type: 'json' }

test('출시 점검용 웹 manifest는 후원과 수익화가 없는 상태를 명시한다', () => {
  assert.equal(manifest.schemaVersion, 1)
  assert.deepEqual(manifest.platforms, ['web'])
  assert.equal(manifest.monetization, 'none')
  assert.equal(manifest.donation, false)
})
