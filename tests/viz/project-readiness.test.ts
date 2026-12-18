import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import test from 'node:test'
import manifest from '../../.dkb/project-readiness.json' with { type: 'json' }

test('출시 점검용 웹 manifest는 후원과 수익화가 없는 상태를 명시한다', () => {
  assert.equal(manifest.schemaVersion, 1)
  assert.deepEqual(manifest.platforms, ['web'])
  assert.equal(manifest.monetization, 'none')
  assert.equal(manifest.donation, false)
})

test('출시 점검 목록의 각 화면은 실제 구현과 검증 파일을 연결한다', () => {
  const ids = manifest.requirements.map(item => item.id)

  assert.equal(new Set(ids).size, ids.length)

  for (const page of ['index', 'workbench', 'map', 'link', 'link-reference', 'notes', 'ai', 'qgis', 'viz/index', 'viz/upload']) {
    const file = `app/pages/${page}.vue`

    assert.ok(manifest.requirements.some(item => item.files.includes(file)), file)
  }

  for (const item of manifest.requirements) {
    assert.ok(manifest.platforms.includes(item.platform), item.id)
    assert.ok(manifest.documents.includes(item.documentId), item.id)
    assert.ok(item.criterion.trim(), item.id)
    assert.ok(item.files.some(file => file.startsWith('tests/')), item.id)

    for (const file of item.files) assert.ok(statSync(new URL('../../' + file, import.meta.url)).isFile(), file)
  }
})
