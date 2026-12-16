<script setup lang="ts">
import { publicUploadNotice } from '#shared/upload-retention'

useHead(pageHead('/privacy', '개인정보처리방침', '공간 데이터 파일과 변환 결과가 언제 삭제 대상이 되는지, 주소 검색과 길찾기에 어떤 정보를 쓰는지, 열람과 삭제는 어디에 요청하는지 안내합니다.'))

const sections = [
  { id: 'files', label: '업로드 파일' },
  { id: 'location', label: '주소와 위치정보' },
  { id: 'visits', label: '방문 통계' },
  { id: 'rights', label: '열람·삭제 요청' },
]
</script>

<template>
  <GuidePage title="개인정보처리방침" :sections="sections">
    <template #intro>
      <p>geo-web-bridge는 가입 없이 이용할 수 있습니다. 아래는 공개 웹사이트에서 각 기능을 사용할 때 처리하는 정보입니다.</p>
      <p class="small">작성일 <time datetime="2026-12-16">2026년 12월 16일</time></p>
    </template>

    <section id="files">
      <h2>업로드 파일은 언제 지워지나요?</h2>
      <p><strong>{{ publicUploadNotice }}</strong></p>
      <p>파일의 이름과 내용, 선택한 옵션을 이용해 형식을 확인하고 결과 파일과 지도 미리보기를 만듭니다. 결과 링크를 아는 사람도 파일을 열 수 있으므로 민감한 자료는 올리지 마세요.</p>
      <p>변환을 시작하지 않은 임시 파일은 30분이 지나면 정리 대상이 됩니다. 실행 중인 작업은 건너뛰며, 서버가 재시작되면 기존 파일의 정리가 늦어질 수 있습니다.</p>
      <p>하루 업로드 한도를 확인하기 위해 접속 IP별 업로드 용량을 메모리에 기록합니다. UTC 기준 날짜가 바뀐 뒤 첫 업로드가 들어오거나 작업자가 재시작되면 집계를 초기화합니다.</p>
      <p><NuxtLink to="/help#delete">파일 삭제 요청 방법</NuxtLink></p>
    </section>

    <section id="location">
      <h2>주소와 위치정보는 어디에 쓰이나요?</h2>
      <p>내 위치를 선택하면 브라우저의 위치 권한을 사용합니다. 권한을 허용하지 않아도 장소나 주소를 직접 입력할 수 있습니다. 허용한 권한은 브라우저의 사이트 설정에서 취소할 수 있습니다.</p>
      <h3>지도 실험실</h3>
      <p>역과 정류장 이름 검색, 대중교통 경로 계산은 기기에서 처리합니다. 실시간 도착 정보를 표시할 때 서울대중교통에 정류소 번호나 지하철 노선을 보냅니다.</p>
      <p>주소 검색에는 검색어를 우편번호 검색 서비스(POESIS)에, 장소나 건물 위치를 찾을 때는 검색어 또는 도로명주소를 Photon에 보냅니다. 도보·자동차·자전거 경로나 산책 코스 계산에는 출발지와 목적지, 경유지 좌표를 OSRM 또는 BRouter에 보냅니다.</p>
      <p>지도를 보거나 노면·경사·교통 정보를 켜면 OpenStreetMap, OpenFreeMap, AWS 지형 타일, 서울 TOPIS 등 해당 제공처에 표시 영역의 지도 조각을 요청합니다.</p>
      <h3>주소·코드 변환</h3>
      <p>주소 검색 창은 카카오 우편번호 서비스를 사용합니다. 좌표·주소 또는 경계를 확인할 때 필요한 주소와 좌표, 필지 식별번호를 VWorld에 보낼 수 있습니다. 같은 조회가 반복되면 잠시 저장한 결과를 재사용합니다.</p>
      <p><NuxtLink to="/link/reference">주소·코드 기준자료와 갱신 정보</NuxtLink></p>
    </section>

    <section id="visits">
      <h2>방문 통계를 끄려면 어떻게 하나요?</h2>
      <p>화면 아래의 방문 통계 설정에서 거부를 선택하세요. 선택은 현재 브라우저에 저장됩니다. 추적 금지 또는 Global Privacy Control 신호가 켜져 있으면 통계를 보내지 않습니다.</p>
      <p>동의한 경우에만 자체 운영하는 Umami로 지정된 공개 페이지의 방문 경로를 보냅니다. 통계 요청에는 검색어, 지도 좌표, 업로드 파일과 작업 번호를 넣지 않습니다.</p>
    </section>

    <section id="rights">
      <h2>내 정보의 열람·삭제를 요청하려면</h2>
      <p>열람, 정정, 삭제 또는 처리 정지를 원하시면 운영자 Gi-Di-Zi에게 <SupportEmail subject="개인정보 요청" />로 문의해 주세요. 해당 기능과 이용 시각, 요청 내용을 알려 주시면 작업을 확인하는 방법을 안내합니다.</p>
      <p>문의하신 이메일 주소와 본문은 요청 확인 및 회신에 사용합니다. 첫 메일에는 원본 파일, 결과 링크, 정확한 집 주소나 위치를 첨부하지 마세요.</p>
    </section>
  </GuidePage>
</template>
