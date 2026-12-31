/* ==========================================================================
   한잔 셈 — 카페 원가계산기 (1잔 원가 · 마진 · 목표 판매가 · 손익분기)
   --------------------------------------------------------------------------
   이 파일만 수정하면 사이트에 바로 반영됩니다. (빌드 과정 없음)

   1) siteUrl — 배포 주소 (canonical · og:url · og:image)
      확정 경로: https://koreansumilim.github.io/cafe-cost-calc/
   2) paidKit — 결과 하단 유료 상품(전자책·키트) 연결 배너 슬롯
      · 2026-12-31 현재 유료 상품 담당 회신 대기 → enabled:false, url:'' (꺼 둠)
      · 회신이 오면 아래를 채우고 enabled:true 로 바꾸면 app.js 가 결과 카드 아래에
        같은 모양(.promo-card.promo-kit)으로 그려 줍니다.
   3) coupangMidBanner — 계산 결과 아래 '추천 팁' 카드 슬롯 (쿠팡 파트너스 링크 회신 대기)
      · 2026-12-31 현재 enabled:false, url:'' (꺼 둠)
      · 회신이 오면 kicker·title·description·ctaLabel·url 을 넣고 enabled:true.
        url 에는 파트너스 단축 링크(?subid=webtool)를 그대로 넣습니다.
        카드 전체가 링크가 되고 대가성 문구는 카드 하단 회색 캡션에 나옵니다.
   4) coupangBanner — 페이지 하단 배너 슬롯 (쿠팡 파트너스 링크 회신 대기)
      · 2026-12-31 현재 enabled:false, url:'' (꺼 둠)
   5) 계산 규칙·최저임금 근거는 app.js 상단 POLICY 객체와 index.html '기준·출처' 섹션 참고
      (2027년 최저임금 10,700원 · 월 환산 2,236,300원 — 고용노동부 고시 제2026-60호, 2026-12-31 확인)

   ※ 2026-12-31 11:00 — 유료 상품(2팀)·쿠팡 파트너스 1팀 링크 반영 완료
      · paidKit: 무인카페·무인매장 키트 (크티 #145707 · 39,000원 · LIVE)
      · coupang: 1팀 발급 링크 4건 중 카페 분 2건 (?subid=webtool, 302 검증 완료)
   ========================================================================== */

window.CAFE_COST_CONFIG = {
  siteName: '카페 원가계산기 — 한 잔 원가·마진·권장 판매가 계산 · 한잔 셈',
  publisherName: '한잔 셈',
  updated: '2026-12-31',

  /* 배포 주소 (확정 경로 /cafe-cost-calc/) */
  siteUrl: 'https://koreansumilim.github.io/cafe-cost-calc/',

  /* 유료 상품 연결 배너 슬롯 (결과 카드 아래 · 2026-12-31 2팀 확정값 반영)
     무인카페·무인매장 키트 (크티 #145707 · 39,000원 · 판매 중) */
  paidKit: {
    enabled: true,
    badge: '원가표를 내 매장 숫자로',
    title: '오늘 계산한 원가를 상품 22종·로스·재고·월간 손익까지 — 무인카페·무인매장 운영 키트',
    description: '상품 22종 원가·마진·재고와 로스·민원·월간 손익을 자동으로 관리하는 엑셀 5시트와, 창업 30일 체크리스트·부착 안내문 8종·문자 20종이 담긴 A4 27쪽 가이드를 한 번에 받아요.',
    bullets: [
      '자동계산 엑셀 5시트(상품 원가·마진·재고, 로스 4단계, 월간 손익·차트)',
      'A4 27쪽 가이드(창업 30일 체크리스트·입지/BEP·부착 안내문 8종·문자 20종)'
    ],
    priceLabel: '39,000원',
    priceNote: '크티 디지털 다운로드 · 판매 중',
    ctaLabel: '키트 살펴보기',
    url: 'https://ctee.kr/item/store/145707',
    note: '무인카페·무인매장 기준 키트예요. 일반 카페도 원가·재고·로스 관리에 그대로 쓸 수 있어요.',
    rel: 'noopener'
  },

  /* 쿠팡 파트너스 중간 추천 카드 (결과 아래 · 2026-12-31 1팀 발급 · ?subid=webtool)
     미르코리아 내열유리 핸들 비커 계량컵 1000ml (6,900원 · 상품평 2,991 · 로켓배송, 2026-12-31 관측) */
  coupangMidBanner: {
    enabled: true,
    kicker: '원가 계산에 같이 쓰면 좋은 것',
    title: '한 잔 양을 mL 단위로 재면 원가도 정확해져요',
    description: '미르코리아 내열유리 핸들 비커 계량컵, 1000ml, 1개 · 6,900원 · 상품평 2,991 · 로켓배송',
    ctaLabel: '살펴보기',
    url: 'https://link.coupang.com/a/jU3HzqZNsa?subid=webtool',
    disclosure: '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
  },

  /* 쿠팡 파트너스 하단 배너 슬롯 (FAQ 아래 · 2026-12-31 1팀 발급 · ?subid=webtool)
     탐사 고평량 종이컵 무인쇄 380ml 100개입 (6,790원 · 상품평 79,501 · 로켓배송, 2026-12-31 관측) */
  coupangBanner: {
    enabled: true,
    badge: '쿠팡 파트너스',
    title: '한 잔당 컵 단가 68원 — 원가표에 꼭 적어 두면 좋은 종이컵',
    description: '탐사 고평량 종이컵 무인쇄 380ml, 100개입, 1개 · 6,790원 · 상품평 79,501 · 로켓배송',
    imageUrl: '',
    ctaLabel: '쿠팡에서 보기',
    url: 'https://link.coupang.com/a/jU3I0oHXS8?subid=webtool',
    disclosure: '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
  }
};
