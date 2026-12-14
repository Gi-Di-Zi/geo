import ImageLayer from 'ol/layer/Image'
import ImageWMS from 'ol/source/ImageWMS'
import { transformExtent } from 'ol/proj'

// 서울시 TOPIS 소통정보. 지도에 표시하는 속도 등급과 OSRM 소요 시간은 독립적이다.
export const trafficExtent = transformExtent([126.76, 37.41, 127.19, 37.71], 'EPSG:4326', 'EPSG:3857')

export function trafficLayer(status: (text: string) => void) {
  const source = new ImageWMS({
    url: 'https://topisgeo.eseoul.go.kr:8443/geoserver/wms',
    params: { VERSION: '1.1.1', LAYERS: 'utopis:VW_MAP_TRAFFIC4', TRANSPARENT: true },
    ratio: 1.1, hidpi: false,
    attributions: '<a href="https://topis.seoul.go.kr/map/openTrafficMap.do" target="_blank" rel="noopener">서울 TOPIS</a>',
  })

  source.on('imageloadstart', () => status('교통 상황 확인 중…'))
  source.on('imageloadend', () => status(''))
  source.on('imageloaderror', () => status('교통 정보를 불러오지 못했습니다.'))

  return new ImageLayer({ source, visible: false, opacity: .8, extent: trafficExtent })
}
