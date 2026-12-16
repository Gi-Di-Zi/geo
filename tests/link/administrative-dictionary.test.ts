import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveAdministrativeRows } from '../../server/services/link/administrative.ts'
import { getReference } from '../../server/services/link/reference.ts'
import { getAdministrativeReference } from '../../server/services/link/administrative-reference.ts'

test('실제 확보한 공식 사전에서 청운동↔청운효자동의 코드 체계를 구분', async () => {
  const row = (value: string) => ({ id: '1', value, original: { 원문: value } })
  const pnu = '1111010100100010000'
  const legal = await getReference()
  const actual = await getAdministrativeReference()

  assert.equal(legal.available, true)
  assert.equal(actual.available, true)
  const toAdministrative = resolveAdministrativeRows([row(pnu)], { inputType: 'pnu_legal', target: 'administrative_region', output: 'code' }, legal, actual).rows[0]!

  assert.equal(toAdministrative.output.code, '1111051500')
  const toName = resolveAdministrativeRows([row('1111051500')], { inputType: 'administrative', target: 'address', output: 'name' }, legal, actual).rows[0]!

  assert.equal(toName.output.name, '서울특별시 종로구 청운효자동')
  assert.equal(toName.parcel, 'not_checked')
})
