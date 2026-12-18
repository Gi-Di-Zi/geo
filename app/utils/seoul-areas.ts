import { z } from 'zod'
import GeoJSON from 'ol/format/GeoJSON'
import Polygon from 'ol/geom/Polygon'
import Feature from 'ol/Feature'
import VectorSource from 'ol/source/Vector'
import { fromLonLat } from 'ol/proj'
import { coordinates, district, type Place } from '#shared/directions/network'
import { seoulFile } from '#shared/directions/regions'

const schema = z.object({
  districts: z.record(z.string(), district),
  boroughs: z.record(z.string(), z.object({ shops: z.int().positive(), visitors: z.int().positive(), border: z.array(coordinates).min(4) })),
  targets: z.record(z.string(), z.array(z.object({ name: z.string().min(1), detail: z.string(), point: coordinates })).min(1)),
})

async function readAreas(base: string) {
  const response = await fetch(base + seoulFile, { signal: AbortSignal.timeout(15000) })

  if (!response.ok) throw new Error('서울 행정동 자료 응답 오류')
  const data = await response.json()
  const { districts, boroughs, targets } = schema.parse(data)
  const features = new GeoJSON().readFeatures(data, { featureProjection: 'EPSG:3857' })
  const codes = new Map<string, string[]>()

  if (features.length !== 425 || new Set(features.map(f => f.getId())).size !== 425) throw new Error('행정동 경계 불일치')

  for (const feature of features) {
    const id = String(feature.getId())
    const area = districts[id]
    const polygon = feature.getGeometry()

    if (!area || !targets[id] || !boroughs[area.borough] || !(polygon instanceof Polygon)) throw new Error('서울 지표 불일치')
    const name = area.borough
    const members = codes.get(name) ?? []

    members.push(id)
    codes.set(name, members)
  }

  if (codes.size !== 25 || Object.keys(boroughs).length !== 25) throw new Error('자치구 경계 불일치')

  const boroughFeatures = Object.entries(boroughs).map(([name, { border }]) => {
    const feature = new Feature(new Polygon([border]).transform('EPSG:4326', 'EPSG:3857'))

    feature.setId(name)

    return feature
  })

  const source = new VectorSource({ features })

  function inside(place: Place) {
    return source.getFeaturesAtCoordinate(fromLonLat(place.point)).length > 0
  }

  return { districts, boroughs, targets, codes, features, boroughFeatures, inside }
}

export type SeoulAreas = Awaited<ReturnType<typeof readAreas>>

// 정적 경계만 공유한다. 실패한 요청은 다시 시도할 수 있게 비운다.
let pending: Promise<SeoulAreas> | undefined

export function seoulAreas() {
  if (!pending) pending = readAreas(useRuntimeConfig().app.baseURL).catch(() => {
    pending = undefined
    throw new Error('서울 지역 자료를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
  })

  return pending
}

export async function checkSeoul(places: Place[]) {
  const areas = await seoulAreas()
  const outside = places.find(place => !areas.inside(place))

  if (outside) throw new Error('‘' + outside.name + '’ 위치가 서울 밖입니다. 서울 안의 장소를 선택해 주세요.')

  return areas
}
