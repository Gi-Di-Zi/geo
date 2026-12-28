/** 공간 데이터 시각화 (/viz). 예시 화면 헤더의 프로젝트 이름·돌아가기 주소 */
export const vizProject = { id: 'viz', name: '공간 데이터 시각화', base: '/viz', summary: '공개 원본을 수집·전처리·웹 변환하고, 처리 방식과 지도·3D 결과를 비교' }

export const linkProject = { id: 'link', name: '국내 주소·코드 변환', base: '/link', summary: 'PNU·법정동·행정동코드·지번·도로명주소·좌표를 서로 변환. 주소·코드·위치·우편번호에 필지 경계·건물 유무·토지 속성까지' }

export const mapProject = { id: 'map', name: '분석 지도', base: '/map' }

export const notesProject = { id: 'notes', name: '개념 정리노트', base: '/notes', summary: '지도에 쓰이는 개념을 질문별로 풀었습니다. 그림과 비교표, 참고 자료를 함께 살펴보세요.' }

export const dataTools = [
  { id: 'upload', to: '/viz/upload', name: '공간 파일 시각화', description: '엑셀·CSV·GeoJSON 등을 지도에서 보거나 파일로 받습니다.' },
  { id: 'link', to: linkProject.base, name: '주소·코드 변환', description: '주소, 우편번호, 행정구역 코드와 좌표를 찾습니다.' },
  { id: 'compare', to: '/compare', name: '공간 파일 비교', description: '시점별로 추가·삭제된 항목과 위치·속성 변화를 살펴봅니다.' },
]

/** 기존 시각화 경로로 바로 가는 대표 예시. 새 페이지나 별도 데이터는 만들지 않는다. */
export const vizExamples = [
  { id: 'citygml', to: '/viz/model-3d/citygml/view', name: 'CityGML → 3D Tiles', summary: '도쿄역 건물: 좌표계·축 순서를 맞추고 변환 경로 3가지 비교', thumb: 'thumbs/model-3d-citygml.webp', alt: 'PLATEAU 도쿄역 일대 건물의 3D Tiles 결과' },
  { id: 'las', to: '/viz/pointcloud/las/view', name: 'LAS 점군 → 웹 시각화', summary: '치악산 둘레길: 좌표·높이·노이즈를 정리하고 타일 변환 도구 비교', thumb: 'thumbs/pointcloud-las.webp', alt: '치악산 둘레길 LAS를 변환한 점군 결과' },
  { id: 'csv', to: '/viz/attribute/csv/view', name: '같은 CSV, 파일과 서버로', summary: '서울BIS 버스정류장: GeoJSON·타일·공간 서버 방식 비교', thumb: 'thumbs/attribute-csv.webp', alt: 'CSV 좌표로 만든 서울BIS 버스정류장 점 지도' },
]
