<script setup lang="ts">
useHead(pageHead('/help', '도움말·문의', '지도 경로가 나오지 않을 때 확인할 점, 공간 데이터 변환 결과를 내려받는 방법, 파일 삭제와 오류 신고를 위한 문의처를 안내합니다.'))

const sections = [
  { id: 'workbench-help', label: '내 표와 지도' },
  { id: 'map-help', label: '길찾기와 산책' },
  { id: 'download', label: '변환 결과 받기' },
  { id: 'delete', label: '파일 삭제 요청' },
  { id: 'contact', label: '오류 신고·문의' },
]
</script>

<template>
  <GuidePage title="도움말·문의" :sections="sections">
    <template #intro>
      <p>이용 중 막힌 부분을 아래에서 확인하거나 <SupportEmail subject="이용 문의" />로 문의해 주세요.</p>
    </template>

    <section id="workbench-help">
      <h2>내 표를 계속 사용하고 싶어요</h2>
      <p><NuxtLink to="/workbench">지도 만들기</NuxtLink>에서 원본 표와 검사 결과는 ‘전체 결과 CSV’로, 지도에 표시한 점은 ‘지도 GeoJSON’으로 저장하세요. 엑셀 수식은 값으로 붙여넣고 PNU는 텍스트 열로 준비하세요.</p>
      <p>웹 미리보기는 같은 탭에서 처음 연 뒤 최대 24시간 유지합니다. 탭을 닫거나 ‘지우기’를 누르면 다시 열 수 없으니 먼저 저장하세요. <a href="/geo-workbench.html" download>오프라인 도구</a>는 브라우저에서 파일을 열어 반복해서 쓸 수 있습니다. 도로 배경과 주소 조회는 웹에서만 제공합니다.</p>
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
      <p><NuxtLink to="/viz/upload">내 파일로 변환하기</NuxtLink></p>
    </section>

    <section id="delete">
      <h2>업로드한 파일을 지우고 싶어요</h2>
      <ol>
        <li><SupportEmail subject="업로드 파일 삭제 요청" />로 삭제 요청을 보내세요.</li>
        <li>사용한 기능, 대략적인 업로드 시각과 파일 형식을 적어 주세요. 원본 파일과 결과 링크는 보내지 마세요.</li>
        <li>운영자가 해당 작업을 확인할 수 있도록 회신으로 안내하는 절차를 따라 주세요.</li>
      </ol>
      <p><NuxtLink to="/privacy#files">파일 보관 기간과 개인정보처리방침</NuxtLink></p>
    </section>

    <section id="contact">
      <h2>오류를 발견했어요</h2>
      <p>사용한 기기와 브라우저, 문제가 생긴 단계와 오류 문구를 알려 주세요. 지도 문제는 실제 집 주소 대신 가까운 역이나 공원 이름으로 설명해 주세요.</p>
      <p>일반 오류는 <a href="https://github.com/Gi-Di-Zi/geo/issues">GitHub 공개 이슈</a>에도 남길 수 있습니다. 공개 글에 연락처나 파일, 좌표를 올리지 마세요. 비공개 문의는 <SupportEmail subject="이용 문의" />로 보내 주세요.</p>
    </section>
  </GuidePage>
</template>
