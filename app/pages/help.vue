<script setup lang="ts">
useHead(pageHead('/help', '도움말', '지도 경로가 나오지 않을 때 확인할 점, 공간 데이터 변환 결과를 내려받는 방법, 업로드 파일을 삭제하는 방법을 안내합니다.'))

const sections = [
  { id: 'visualize', label: '공간 파일 시각화' },
  { id: 'map-help', label: '길찾기와 산책' },
  { id: 'download', label: '변환 결과 받기' },
  { id: 'delete', label: '파일 삭제 요청' },
]
</script>

<template>
  <GuidePage title="도움말" :sections="sections">
    <template #intro>
      <p>공간 파일 시각화, 길찾기, 변환 결과 다운로드와 파일 삭제 방법을 확인하세요.</p>
    </template>

    <section id="visualize">
      <h2>내 파일을 지도에서 보고 싶어요</h2>
      <p><NuxtLink to="/viz/upload">공간 파일 시각화</NuxtLink>에서 확장자와 도구, 지도를 고르세요. 파일을 먼저 넣으면 가능한 형식을 찾아 줍니다. SHP는 관련 파일을 함께 ZIP으로 압축하고, CSV는 경도와 위도 열을 준비하세요.</p>
      <p>위경도 CSV와 2D GeoJSON은 ‘원본 미리보기’로 서버에 보내지 않고 선택한 지도에서 도형을 확인할 수 있습니다. 최대 1MiB, 1만 개까지 지원합니다.</p>
      <p>좌표계를 묻는 경우 원본에 맞는 EPSG 코드를 입력하세요. ‘지도에서 보기’를 누르면 파일이 서버로 전송됩니다. 처리가 끝나면 지도에서 뷰어와 배경지도를 바꿔 볼 수 있습니다.</p>
      <p>서버 변환은 파일 20MiB, ZIP 해제 후 200MiB 이내입니다. 큰 자료는 QGIS에서 필요한 영역을 선택해 ‘선택한 객체를 다른 이름으로 저장’으로 내보내거나, PC에서 GDAL 등으로 처리하세요. QGIS의 Geo 변환 플러그인도 서버로 파일을 보냅니다.</p>
    </section>

    <section id="map-help">
      <h2>경로가 나오지 않아요</h2>
      <p>출발지와 도착지에 이름을 입력한 뒤 검색 결과에서 한 곳을 선택하세요. 지도에서는 표시된 장소나 정류장을 눌러 지정할 수 있습니다.</p>
      <p>대중교통은 서울 버스와 수도권 전철을 기준으로 합니다. 경로가 없으면 환승을 허용하고 교통수단을 전체로 바꿔 보세요. 출발지와 도착지는 서울 안에서 선택하세요. 분석 주제를 고른 뒤 경로 탐색을 누르세요. 실시간 도로 혼잡도에서는 자동차로 시작하며 혼잡도는 예상 시간에 반영되지 않습니다.</p>
      <p>경로 탐색을 열면 주거 만족도와 월세에서는 동네 추천이, 상권 인기에서는 모임 장소가, 산책로 노면과 경사에서는 산책 코스가 표시됩니다. 후보를 누르면 바로 경로를 볼 수 있습니다.</p>
      <p>산책 코스는 연결된 보행로가 필요합니다. 강변이나 큰 도로 근처에서 코스가 부족하면 시간을 늘리거나 진입로와 가까운 반환점을 직접 선택해 보세요.</p>
      <p><NuxtLink :to="mapProject.base">{{ mapProject.name }} 열기</NuxtLink></p>
    </section>

    <section id="download">
      <h2>변환 결과를 다시 받고 싶어요</h2>
      <p>기존 결과 화면이나 저장한 링크를 열고 파일을 내려받으세요. 정리가 끝난 파일은 원본을 다시 올려 변환해야 합니다. 업로드 화면에서 파일 보관 안내를 확인할 수 있습니다.</p>
      <p><NuxtLink to="/viz/upload">공간 파일 시각화</NuxtLink></p>
    </section>

    <section id="delete">
      <h2>업로드한 파일을 지우고 싶어요</h2>
      <p>서버에 올린 파일을 보관 기간이 끝나기 전에 삭제하려면 <NuxtLink to="/privacy#rights">개인정보 열람·삭제 절차</NuxtLink>를 확인하세요. 사용한 기능과 대략적인 업로드 시각, 파일 형식만 알려 주세요.</p>
      <p>원본 파일, 결과 링크와 좌표는 보내지 마세요.</p>
      <p><NuxtLink to="/privacy#files">파일 보관 기간과 개인정보처리방침</NuxtLink></p>
    </section>
  </GuidePage>
</template>
