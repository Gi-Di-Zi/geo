import Feature from 'ol/Feature.js'
import MVT from 'ol/format/MVT.js'
import { LineString, MultiLineString } from 'ol/geom.js'
import { createXYZ } from 'ol/tilegrid.js'
import { getCenter } from 'ol/extent.js'
import { toLonLat } from 'ol/proj.js'
import VectorSource from 'ol/source/Vector.js'
import { Stroke, Style } from 'ol/style.js'
import type { Coordinate } from 'ol/coordinate.js'
import type { Extent } from 'ol/extent.js'
import { grades, ink, surface, type Elevation, type RoadLookup, type Surface, type WalkMode } from './walk-conditions.ts'

const grid = createXYZ({ tileSize: 256, maxZoom: 14 })
const roads = new MVT<Feature>({ featureClass: Feature, layers: ['transportation'] })

async function load(url: string, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]) })

  if (!response.ok) throw new Error('지도 자료 응답 오류')

  return response
}

async function roadUrl(signal: AbortSignal) {
  const metadata = await (await load('https://tiles.openfreemap.org/planet', signal)).json()
  const template = String(metadata.tiles?.[0])

  if (!/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(template)) throw new Error('도로 타일 주소 변경')

  return template.split('{z}')[0]!
}

async function terrain(key: string, signal: AbortSignal) {
  const response = await load('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + key + '.png', signal)
  const image = await createImageBitmap(await response.blob())
  const canvas = document.createElement('canvas')

  canvas.width = canvas.height = 256
  const context = canvas.getContext('2d')

  if (!context || image.width !== 256 || image.height !== 256) {
    image.close()
    throw new Error('지형 타일 형식 오류')
  }

  context.drawImage(image, 0, 0)
  image.close()

  return context.getImageData(0, 0, 256, 256).data
}

export function heightAt(data: Uint8ClampedArray, x: number, y: number) {
  const i = (y * 256 + x) * 4

  if (!data[i + 3]) return
  const meters = data[i]! * 256 + data[i + 1]! + data[i + 2]! / 256 - 32768

  if (meters > -500 && meters < 9000) return meters
}

// 픽셀 경계를 넘는 순간에만 높이가 변하는 계단 현상을 줄인다.
function interpolate(data: Uint8ClampedArray, x: number, y: number) {
  const column = Math.floor(x), row = Math.floor(y)
  const next = Math.min(column + 1, 255), below = Math.min(row + 1, 255)
  const a = heightAt(data, column, row), b = heightAt(data, next, row)
  const c = heightAt(data, column, below), d = heightAt(data, next, below)

  if (a === undefined || b === undefined || c === undefined || d === undefined) return
  const dx = x - column, dy = y - row

  return (a + (b - a) * dx) * (1 - dy) + (c + (d - c) * dx) * dy
}

// 지형 고도는 도로 구조물의 높이를 설명하지 못한다.
function roadLines(bytes: ArrayBuffer, extent: Extent) {
  const result: Feature<LineString>[] = []

  for (const feature of roads.readFeatures(bytes, { extent, featureProjection: 'EPSG:3857' })) {
    if (!['path', 'track', 'service', 'minor', 'tertiary', 'secondary', 'primary'].includes(feature.get('class'))) continue
    const geometry = feature.getGeometry()
    const paths = geometry instanceof MultiLineString ? geometry.getLineStrings() : geometry instanceof LineString ? [geometry] : []

    for (const path of paths) {
      const f = new Feature(path)

      f.set('surface', surface(feature.get('surface') ?? ''))
      f.set('structure', Boolean(feature.get('brunnel')))
      result.push(f)
    }
  }

  return result
}

function nearest(ways: VectorSource<Feature<LineString>>): RoadLookup {
  return (a, b) => {
    const middle = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2]
    const road = ways.getClosestFeatureToCoordinate(middle)
    const line = road?.getGeometry()

    if (!road || !line) return 'unknown'

    for (const point of [a, middle, b]) {
      const close = line.getClosestPoint(point)

      if (Math.hypot(close[0]! - point[0]!, close[1]! - point[1]!) > 6) return 'unknown'
    }

    return road.get('surface')
  }
}

// 긴 직선 도로도 지형 타일 한 픽셀 정도의 간격으로 나눠 중간의 언덕을 보존한다.
export function terrainSamples(path: Coordinate[], scale: number) {
  const points = path.slice(0, 1)

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!
    const count = Math.ceil(Math.hypot(dx, dy) * scale / 30)

    for (let j = 1; j < count; j++) points.push([a[0]! + dx * j / count, a[1]! + dy * j / count])
    points.push(b)
  }

  return points
}

function roadFeatures(ways: Feature<LineString>[], mode: WalkMode, elevation: Elevation, scale: number) {
  const groups = new Map<string, Coordinate[][]>()

  function add(color: string, path: Coordinate[]) {
    const lines = groups.get(color) ?? []

    lines.push(path)
    groups.set(color, lines)
  }

  for (const way of ways) {
    const path = way.getGeometry()!.getCoordinates()

    if (mode === 'surface') {
      const tag: Surface = way.get('surface')

      if (tag !== 'unknown') add(ink[tag], path)

      continue
    }

    if (way.get('structure')) continue
    const points = terrainSamples(path, scale)
    const values = grades(points, points.map(elevation), scale)

    for (const [i, tag] of values.entries()) {
      if (tag === 'unknown') continue
      const shade = tag === 'down' ? 'up' : tag === 'steepDown' ? 'steepUp' : tag

      add(ink[shade], [points[i]!, points[i + 1]!])
    }
  }

  return [...groups].map(([color, lines]) => {
    const feature = new Feature(new MultiLineString(lines))

    feature.setStyle(new Style({ stroke: new Stroke({ color, width: 3 }) }))

    return feature
  })
}

function visibleTiles(extent: Extent, z: number) {
  const range = grid.getTileRangeForExtentAndZ(extent, z)
  const list: number[][] = []

  if (range.getWidth() * range.getHeight() > 24) return list

  grid.forEachTileCoord(extent, z, tile => list.push(tile))

  return list
}

function remember<T>(cache: Map<string, T>, key: string, value: T) {
  cache.set(key, value)

  if (cache.size > 40) cache.delete(cache.keys().next().value!)
}

// 화면 범위만 읽고, 확대나 이동으로 취소된 요청은 레이어에 적용하지 않는다.
export function walkingTiles() {
  const paths = new Map<string, Feature<LineString>[]>()
  const pixels = new Map<string, Uint8ClampedArray>()
  let base = ''

  return async (extent: Extent, mode: WalkMode, signal: AbortSignal) => {
    const lines: Feature<LineString>[] = []
    const tiles = visibleTiles(extent, 14)
    const dem = mode === 'grade' ? visibleTiles(extent, 12) : []
    const scale = Math.cos(toLonLat(getCenter(extent))[1]! * Math.PI / 180)

    const requests = dem.map(async tile => {
      const key = tile.join('/')

      if (!pixels.has(key)) remember(pixels, key, await terrain(key, signal))
    })

    async function streets() {
      if (!tiles.length) return
      base ||= await roadUrl(signal)

      const pending = tiles.slice()

      async function worker() {
        while (pending.length) {
          const tile = pending.shift()!
          const key = tile.join('/')
          let features = paths.get(key)

          if (!features) {
            const bytes = await (await load(base + key + '.pbf', signal)).arrayBuffer()

            features = roadLines(bytes, grid.getTileCoordExtent(tile))
            remember(paths, key, features)
          }

          lines.push(...features)
        }
      }

      const done = await Promise.allSettled(Array.from({ length: Math.min(4, tiles.length) }, worker))

      if (done.some(item => item.status === 'rejected')) throw new Error('일부 도로 자료 누락')
    }

    const settled = await Promise.allSettled([...requests, streets()])

    signal.throwIfAborted()

    const elevation: Elevation = point => {
      const tile = grid.getTileCoordForCoordAndZ(point, 12)
      const data = pixels.get(tile.join('/'))

      if (!data) return
      const bounds = grid.getTileCoordExtent(tile)
      const resolution = grid.getResolution(12)
      const x = Math.max(0, (point[0]! - bounds[0]!) / resolution - .5)
      const y = Math.max(0, (bounds[3]! - point[1]!) / resolution - .5)

      return interpolate(data, x, y)
    }

    const source = new VectorSource({ features: mode === 'surface' ? lines : [] })
    const road = nearest(source)
    const features = roadFeatures(lines, mode, elevation, scale)

    return { features, road, elevation, release: () => source.clear(true), zoomIn: !tiles.length, failed: settled.some(item => item.status === 'rejected') }
  }
}
