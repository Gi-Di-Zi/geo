export type Basemap = 'vworld' | 'satellite' | 'osm'

export const basemapLabels: Record<Basemap, string> = { vworld: 'VWorld', satellite: '위성', osm: 'OSM' }

function basemapTiles(kind: Basemap, available: boolean) {
  if (kind === 'osm' || !available) {
    return { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', vworld: false, minzoom: 0, maxzoom: 19, attribution: '© OpenStreetMap contributors' }
  }

  const url = `/api/jobs/capabilities?basemap=${kind}&z={z}&x={x}&y={y}`

  return { url, vworld: true, minzoom: 6, maxzoom: 19, attribution: '© VWorld' }
}

/** 공유 키는 작업자에만 둔다. 이전 서버나 설정 조회 실패 시에도 OSM은 사용할 수 있다. */
export function useBasemap() {
  const hasKey = useState('vworld-available', () => false)
  const basemap = useState<Basemap>('basemap', () => 'osm')
  const tiles = computed(() => basemapTiles(basemap.value, hasKey.value))

  function setAvailable(available: boolean) {
    hasKey.value = available

    if (!available) basemap.value = 'osm'
  }

  return { basemap, tiles, hasKey, setAvailable }
}
