# IDOL ARCHIVE · KiiiKiii · ILLIT · IVE · IZ*ONE

공식 뮤직비디오, 4K 직캠, 컨셉별 통합 멤버 프로필, 디스코그래피, 고화질 포토를 한곳에 모은 4개 걸그룹 통합 아카이브입니다.

- **라이브 사이트**: https://pollmap.github.io/idol-flix/
- **수록 그룹 (4개 그룹 · 28명)**:
  - **KiiiKiii (키키)** — 지유, 이솔, 수이, 하음, 키야 (STARSHIP · 5세대)
  - **ILLIT (아일릿)** — 윤아, 민주, 모카, 원희, 이로하 (BELIFT LAB · 5세대)
  - **IVE (아이브)** — 안유진, 가을, 레이, 장원영, 리즈, 이서 (STARSHIP · 4세대)
  - **IZ*ONE (아이즈원)** — 권은비, 미야와키 사쿠라, 강혜원, 최예나, 이채연, 김채원, 김민주, 야부키 나코, 혼다 히토미, 조유리, 안유진, 장원영 (직계 레거시)

## 주요 기능

- **공식 완전체 허브 커버 & 컨셉별 통합 멤버 프로필**: 그룹별 4개 공식 스튜디오 콘셉트 세트(총 16세트 · 112종 4:5 포트레이트)를 전환해 모든 멤버를 동일한 콘셉트로 감상할 수 있습니다.
- **멤버별 300+ 고화질 포토 아카이브 & 원클릭 다운로드**: 10,800장 이상의 검증된 고화질 포토(공식 콘셉트, 화보·포토콜, 무대·직캠 스틸, 비하인드, 앨범·응원봉)와 라이트박스 원본 다운로드를 제공합니다.
- **전 뷰 일관 정렬 (`최신순` · `인기순` · `오래된순`)**: 피드, 활동기, 무대·프로그램, 직캠, 포토, 멤버 상세 페이지, 검색에서 실제 조회수·인기도 기반 정렬을 지원합니다.
- **전용 멤버 페이지 (28명)**: 멤버별 상세 프로필, 솔로 하이라이트, 직캠, 출연 영상, 전용 포토 갤러리를 제공합니다.
- **2-Tier 지연 로딩 & Zero-SVG 정책**: 초기 허브 번들(`groups.json` + `sync_meta.json` + `hub_index.json`)을 가볍게 유지하고, 그룹별 아카이브·직캠·포토 갤러리를 필요 시 지연 로드합니다.

## 데이터 파이프라인 & 자동 최신화

- **6시간 주기 자동 갱신**: `.github/workflows/refresh-content.yml`이 6시간마다(`0 */6 * * *`) 공식 유튜브 최신 업로드, 4K 직캠, 실시간 조회수를 갱신하고 검증 후 GitHub Pages에 자동 배포합니다.
- **로컬 실행 명령**:
  ```bash
  # 브랜드 로고 · OG 썸네일 · 파비콘 재생성
  python -X utf8 pipeline/build_brand_assets.py

  # 공식 완전체 허브 커버 & 컨셉별 통합 멤버 프로필 세트 빌드
  python -X utf8 pipeline/harvest_official_concepts.py

  # 최신 유튜브 업로드 · 직캠 · 조회수 동기화
  python -X utf8 pipeline/refresh_latest.py

  # 카탈로그 오프라인 무결성 검증 & 파이프라인 테스트
  python -X utf8 pipeline/build_idol_catalog.py --validate-only
  python -X utf8 -m pytest pipeline/tests -v

  # 프론트엔드 검증 & 프로덕션 빌드
  cd web
  npm run typecheck
  npm test -- --run
  VITE_BASE_PATH="/idol-flix/" npm run build
  ```
