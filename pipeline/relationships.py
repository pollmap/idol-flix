"""Curated 5-agency definitions and 55+ cross-group K-Pop lineage & relationship graph."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable

from pipeline.groups.base import GroupBundle
from pipeline.models import (
    GROUP_ORDER,
    AgencyId,
    AgencyMeta,
    BridgeVideoRef,
    GroupId,
    GroupRelationship,
    IdolVideo,
    RelationshipCatalog,
    RelationshipType,
    VideoCategory,
)

AGENCY_META_LIST: list[AgencyMeta] = [
    AgencyMeta(
        agency_id="starship",
        title_ko="STARSHIP 유니버스",
        short_title="STARSHIP",
        accent_color="#F43F5E",
        group_ids=["kiiikiii", "ive", "monsta_x"],
        meaning_ko=(
            "아이브의 나르시시즘 서사부터 키키의 젠지 감성, 몬스타엑스의 강렬한 퍼포먼스까지 "
            "이어지는 스타쉽 계보입니다."
        ),
        core_dna="선명한 콘셉트 장악력과 예능형 자체 콘텐츠 호흡이 강점입니다.",
        signature_traits=[
            "5세대 키키 대표",
            "4세대 퀸 아이브",
            "자체 예능 장인",
            "직관적 킬링파트",
        ],
    ),
    AgencyMeta(
        agency_id="hybe",
        title_ko="HYBE 레이블즈 유니버스",
        short_title="HYBE",
        accent_color="#F5C518",
        group_ids=[
            "illit",
            "seventeen",
            "bts",
            "txt",
            "enhypen",
            "newjeans",
            "boynextdoor",
            "tws",
        ],
        meaning_ko=(
            "방탄소년단·세븐틴에서 아일릿·투어스·보이넥스트도어까지 3~5세대를 관통하는 "
            "멀티 레이블 유니버스입니다."
        ),
        core_dna=(
            "고잉 세븐틴·달려라 방탄으로 정립된 자컨 문법과 글로벌 퍼포먼스 스케일이 공존합니다."
        ),
        signature_traits=[
            "자컨 세계관 원형",
            "멀티 레이블 시너지",
            "5세대 아일릿 대표",
            "초대형 스타디움 라이브",
        ],
    ),
    AgencyMeta(
        agency_id="sm",
        title_ko="SM 엔터테인먼트 유니버스",
        short_title="SM",
        accent_color="#F472B6",
        group_ids=[
            "shinee",
            "red_velvet",
            "nct_dream",
            "aespa",
            "riize",
            "hearts2hearts",
        ],
        meaning_ko=(
            "샤이니 2세대 보컬·퍼포먼스 원형부터 레드벨벳·NCT DREAM·에스파·라이즈·하츠투하츠로 "
            "이어지는 SMP·네오 계보입니다."
        ),
        core_dna="탄탄한 라이브 아카펠라·화음과 독창적인 세계관 아트워크가 세대를 넘어 계승됩니다.",
        signature_traits=[
            "2세대 레전드 샤이니",
            "라이브 보컬 명가",
            "SMP·쇠맛 세계관",
            "5세대 하츠투하츠",
        ],
    ),
    AgencyMeta(
        agency_id="jyp",
        title_ko="JYP 엔터테인먼트 유니버스",
        short_title="JYP",
        accent_color="#38BDF8",
        group_ids=["twice", "stray_kids", "itzy", "nmixx"],
        meaning_ko=(
            "트와이스·스트레이 키즈·있지·엔믹스까지 팀워크와 무대 에너지·라이브 실력이 "
            "빛나는 JYP 대표 라인업입니다."
        ),
        core_dna="완벽한 퍼포먼스 칼군무와 믹스팝·자체 프로듀싱, 멤버 간 가족 같은 케미가 돋보입니다.",
        signature_traits=[
            "글로벌 투어 강자",
            "칼군무 퍼포먼스",
            "무반주 앵콜 라이브",
            "유쾌한 팀워크",
        ],
    ),
    AgencyMeta(
        agency_id="yg_premier",
        title_ko="YG & 대표 레이블 유니버스",
        short_title="YG & 대표 레이블",
        accent_color="#A855F7",
        group_ids=["blackpink", "babymonster", "izone", "stayc", "idle", "zb1"],
        meaning_ko=(
            "블랙핑크·베이비몬스터의 YG 라이브 아우라와 아이즈원·스테이씨·(여자)아이들·"
            "제로베이스원을 묶은 프리미엄 레이블 축입니다."
        ),
        core_dna="무대 장악력과 독보적 음색, 프로젝트·중소 신화의 입덕 서사가 한데 모입니다.",
        signature_traits=[
            "아이즈원 12인 계보",
            "스테이씨 하이업 정석",
            "YG 핸드마이크 라이브",
            "5세대 ZB1·베몬",
        ],
    ),
]

AGENCY_META_MAP: dict[AgencyId, AgencyMeta] = {a.agency_id: a for a in AGENCY_META_LIST}

RELATIONSHIP_TYPE_LABELS: dict[RelationshipType, str] = {
    "agency_sibling": "소속사 자매·형제",
    "direct_lineage": "직계 계보",
    "gen_peer": "동시대 라이벌·동료",
    "variety_crossover": "예능·챌린지 교차",
    "concept_twin": "콘셉트·음악 결",
    "survival_alumni": "서바이벌 동문",
    "producer_creative": "제작·자컨 문법",
    "challenge_collab": "챌린지·합동 무대",
}


def _pick_verified_video(
    bundle: GroupBundle,
    *,
    preferred_categories: tuple[VideoCategory, ...] = (),
    keywords: tuple[str, ...] = (),
    exclude_ids: set[str] | None = None,
) -> IdolVideo:
    videos = bundle.catalog.videos
    if not videos:
        raise ValueError(f"Group {bundle.group_id} has 0 verified videos for bridge resolution")

    blocked = exclude_ids or set()
    kw_lower = tuple(k.lower() for k in keywords if k)

    def _score(v: IdolVideo) -> tuple[int, int, int, int]:
        title_hay = f"{v.title_ko} {v.summary_ko} {' '.join(v.tags)}".lower()
        kw_hits = sum(1 for k in kw_lower if k in title_hay) if kw_lower else 0
        cat_match = 1 if (preferred_categories and v.category in preferred_categories) else 0
        cat_rank = (
            len(preferred_categories) - preferred_categories.index(v.category)
            if v.category in preferred_categories
            else 0
        )
        rec = 1 if v.is_recommended_entry else 0
        not_blocked = 1 if v.video_id not in blocked else 0
        return (not_blocked, kw_hits, cat_match * 10 + cat_rank, rec)

    ranked = sorted(videos, key=_score, reverse=True)
    return ranked[0]


def _resolve_bridge(
    bundles: dict[GroupId, GroupBundle],
    group_id: GroupId,
    role_ko: str,
    *,
    preferred_categories: tuple[VideoCategory, ...] = (),
    keywords: tuple[str, ...] = (),
    used_ids: set[str] | None = None,
) -> BridgeVideoRef:
    bundle = bundles[group_id]
    chosen = _pick_verified_video(
        bundle,
        preferred_categories=preferred_categories,
        keywords=keywords,
        exclude_ids=used_ids,
    )
    if used_ids is not None:
        used_ids.add(chosen.video_id)
    return BridgeVideoRef(
        group_id=group_id,
        video_id=chosen.video_id,
        title_ko=chosen.title_ko,
        role_ko=role_ko,
    )


def _spec(
    rel_id: str,
    src: GroupId,
    dst: GroupId,
    rel_type: RelationshipType,
    strength: int,
    title_ko: str,
    meaning_ko: str,
    shared_context: list[str],
    bridges: list[tuple[GroupId, str, tuple[VideoCategory, ...], tuple[str, ...]]],
    *,
    bidirectional: bool = True,
) -> dict:
    return {
        "id": rel_id,
        "source_group_id": src,
        "target_group_id": dst,
        "relationship_type": rel_type,
        "bidirectional": bidirectional,
        "strength": strength,
        "title_ko": title_ko,
        "meaning_ko": meaning_ko,
        "shared_context": shared_context,
        "bridges": bridges,
    }


RELATIONSHIP_SPECS: list[dict] = [
    # --- 1. STARSHIP & IZ*ONE Direct / Agency Lineage ---
    _spec(
        "rel-izone-ive-direct",
        "izone",
        "ive",
        "direct_lineage",
        10,
        "안유진·장원영 '안녕즈'로 이어진 직계 계보",
        "아이즈원의 막내 라인이었던 안유진·장원영이 스타쉽으로 복귀해 아이브의 리더와 센터로 4세대 정점을 연 K-Pop 대표 직계 서사입니다.",
        ["안녕즈", "안유진", "장원영", "스타쉽", "직계 멤버"],
        [
            ("izone", "안녕즈가 함께한 아이즈원 대표 무대", ("mv_concept", "stage_perf"), ("피에스타", "라비앙로즈", "파노라마")),
            ("ive", "아이브로 개화한 안녕즈 대표작", ("mv_concept", "self_variety"), ("ELEVEN", "LOVE DIVE", "I AM")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-ive-kiiikiii-agency",
        "ive",
        "kiiikiii",
        "agency_sibling",
        10,
        "아이브의 아우라를 잇는 스타쉽 5세대 막내 키키",
        "아이브 이후 약 3년 반 만에 스타쉽이 선보인 신인 걸그룹 키키는 '젠지미'와 자유분방한 자체 예능으로 스타쉽 걸그룹 계보를 확장했습니다.",
        ["스타쉽", "자매 그룹", "I DO ME", "1,2,3 IVE", "키키팡팡"],
        [
            ("ive", "스타쉽 선배 아이브 입덕 관문", ("mv_concept", "self_variety"), ("I AM", "1,2,3 IVE", "해야")),
            ("kiiikiii", "5세대 스타쉽 루키 키키 데뷔작", ("mv_concept", "self_variety"), ("I DO ME", "키키팡팡", "BTG")),
        ],
    ),
    _spec(
        "rel-monsta_x-ive-agency",
        "monsta_x",
        "ive",
        "agency_sibling",
        9,
        "스타쉽 대선배 몬스타엑스 × 글로벌 퀸 아이브",
        "출장 십오야 스타쉽 특집에서 한 팀으로 호흡하며 직속 선후배의 끈끈한 예능 케미를 보여준 스타쉽 대표 남녀 아티스트 계보입니다.",
        ["스타쉽", "출장 십오야", "직속 선후배", "자컨 패밀리"],
        [
            ("monsta_x", "스타쉽 대선배 믿듣퍼 대표곡", ("mv_concept", "self_variety"), ("LOVE", "GAMBLER", "몬먹어도")),
            ("ive", "스타쉽을 이끄는 아이브 대표 활동", ("guest_variety", "self_variety"), ("십오야", "아이브", "BADDIE")),
        ],
    ),
    _spec(
        "rel-monsta_x-kiiikiii-agency",
        "monsta_x",
        "kiiikiii",
        "agency_sibling",
        8,
        "스타쉽 10주년 선배 몬스타엑스와 5세대 막내 키키",
        "2015년 데뷔해 10주년을 맞은 몬스타엑스의 탄탄한 팀워크 위에 2025년 데뷔한 막내 키키의 패기가 더해진 스타쉽 세대 연결입니다.",
        ["스타쉽 10년", "선후배", "몬베베·티키"],
        [
            ("monsta_x", "10년 내공 몬스타엑스 퍼포먼스", ("stage_perf", "live_vocal"), ("킬링보이스", "Beautiful", "Shoot Out")),
            ("kiiikiii", "키키 막내라인 입덕 퍼포먼스", ("stage_perf", "mv_concept"), ("I DO ME", "BTG", "404")),
        ],
        bidirectional=False,
    ),
    # --- 2. 5th Gen Crown Jewels & Peers (KiiiKiii, ILLIT, Hearts2Hearts, BABYMONSTER, RIIZE, TWS, BND, ZB1) ---
    _spec(
        "rel-kiiikiii-illit-peer",
        "kiiikiii",
        "illit",
        "gen_peer",
        10,
        "키키 ↔ 아일릿 · 5세대 걸그룹 입덕 양대 산맥",
        "유기적인 자체 예능(키키팡팡·SUPER ILLIT)과 중독성 강한 포인트 안무, 젠지 감성 쇼츠로 5세대 팬덤 유입을 양분하는 대표 동시대 그룹입니다.",
        ["5세대 양대 산맥", "키키팡팡", "SUPER ILLIT", "쇼츠 챌린지"],
        [
            ("kiiikiii", "키키 5세대 대표작 & 자컨 입덕", ("mv_concept", "self_variety"), ("I DO ME", "키키팡팡")),
            ("illit", "아일릿 Magnetic & 슈퍼 아일릿", ("mv_concept", "self_variety"), ("Magnetic", "SUPER ILLIT", "Cherish")),
        ],
    ),
    _spec(
        "rel-kiiikiii-illit-challenge",
        "kiiikiii",
        "illit",
        "challenge_collab",
        9,
        "동시대 5세대 챌린지 & 릴스 교차 매력",
        "2024~2026년 숏폼 챌린지 문법을 주도한 두 팀의 포인트 안무와 음방 무대 매력을 나란히 즐길 수 있는 조합입니다.",
        ["숏폼 챌린지", "포인트 안무", "5세대 여돌"],
        [
            ("kiiikiii", "키키 숏폼·댄스 챌린지 핵심", ("shorts_challenge", "stage_perf"), ("챌린지", "I DO ME", "404")),
            ("illit", "아일릿 손가락 포인트 챌린지", ("shorts_challenge", "stage_perf"), ("Magnetic", "Tick-Tack", "챌린지")),
        ],
    ),
    _spec(
        "rel-kiiikiii-hearts2hearts-peer",
        "kiiikiii",
        "hearts2hearts",
        "gen_peer",
        9,
        "2025년 상반기 동시 출격 · 키키 vs 하츠투하츠",
        "같은 2025년 봄 데뷔해 각자 스타쉽의 자유분방한 젠지 감성과 SM의 몽환적 다인원 칼군무로 선의의 라이벌 구도를 형성한 동기 그룹입니다.",
        ["2025 데뷔 동기", "스타쉽 vs SM", "5세대 신인"],
        [
            ("kiiikiii", "2025 데뷔작 UNCUT GEM", ("mv_concept", "stage_perf"), ("I DO ME", "BTG")),
            ("hearts2hearts", "2025 데뷔작 The Chase · FOCUS", ("mv_concept", "stage_perf"), ("The Chase", "FOCUS", "RUDE")),
        ],
    ),
    _spec(
        "rel-illit-hearts2hearts-concept",
        "illit",
        "hearts2hearts",
        "concept_twin",
        8,
        "소녀들의 몽환·설렘 미학을 잇는 5세대 드림코어",
        "아일릿의 키치한 드림코어와 하츠투하츠의 신비로운 청순 서사가 5세대 소녀 콘셉트의 양축을 이룹니다.",
        ["드림코어", "5세대 걸그룹", "음색·칼군무"],
        [
            ("illit", "드림코어 대표작 Magnetic·Cherish", ("mv_concept", "live_vocal"), ("Magnetic", "Cherish")),
            ("hearts2hearts", "몽환적 8인 군무 The Chase", ("mv_concept", "stage_perf"), ("The Chase", "RUDE")),
        ],
    ),
    _spec(
        "rel-illit-babymonster-peer",
        "illit",
        "babymonster",
        "gen_peer",
        9,
        "아일릿의 사랑스러움 vs 베몬의 라이브 괴물 퍼포먼스",
        "2024년 같은 시기에 본격 데뷔 활동을 펼치며 청량 드림코어(아일릿)와 압도적 핸드마이크 라이브(베이비몬스터)로 정반대 매력을 보여준 5세대 라이벌입니다.",
        ["2024 데뷔", "5세대 걸그룹", "드림코어 vs 힙합 라이브"],
        [
            ("illit", "아일릿 5세대 대표 퍼포먼스", ("stage_perf", "mv_concept"), ("Magnetic", "Jellyous", "Almond")),
            ("babymonster", "베이비몬스터 핸드마이크 라이브", ("live_vocal", "stage_perf"), ("SHEESH", "DRIP", "잇츠라이브")),
        ],
    ),
    _spec(
        "rel-kiiikiii-babymonster-peer",
        "kiiikiii",
        "babymonster",
        "gen_peer",
        8,
        "5세대 걸그룹 라이브·개성 양극단 페어",
        "독특한 보이스 톤과 Y2K·젠지 감성의 키키, 폭발적 성량과 YG 힙합 스웨그의 베이비몬스터가 5세대 스펙트럼을 넓혔습니다.",
        ["5세대 여돌", "보컬 개성", "무대 장악력"],
        [
            ("kiiikiii", "키키 개성파 보컬 & 무대", ("live_vocal", "stage_perf"), ("I DO ME", "BTG")),
            ("babymonster", "베이비몬스터 원테이크 라이브", ("live_vocal", "mv_concept"), ("BATTER UP", "DRIP", "FOREVER")),
        ],
    ),
    _spec(
        "rel-illit-tws-peer",
        "illit",
        "tws",
        "gen_peer",
        9,
        "2024년 상반기 청량 신드롬 · 아일릿 ↔ 투어스",
        "하이브 레이블즈 산하에서 2024년 나란히 신인상을 휩쓸며 '첫 만남은 계획대로 되지 않아'와 'Magnetic'으로 음원 차트를 점령한 하이브 5세대 대표 남녀 그룹입니다.",
        ["하이브 5세대", "2024 신인왕", "Magnetic · 첫만남"],
        [
            ("illit", "글로벌 히트 데뷔곡 Magnetic", ("mv_concept", "shorts_challenge"), ("Magnetic",)),
            ("tws", "보이후드 팝 신드롬 첫 만남", ("mv_concept", "stage_perf"), ("첫 만남", "OVERDRIVE")),
        ],
    ),
    _spec(
        "rel-illit-boynextdoor-agency",
        "illit",
        "boynextdoor",
        "agency_sibling",
        8,
        "하이브 5세대 동문 · 아일릿 & 보이넥스트도어",
        "독특한 생활 밀착형 가사와 위트 있는 표정 연기를 앞세운 보이넥스트도어와 엉뚱발랄한 아일릿의 하이브 5세대 예능·무대 시너지입니다.",
        ["하이브 레이블즈", "5세대 남녀 루키", "표정 연기"],
        [
            ("illit", "아일릿 표정 장인 직캠·자컨", ("stage_perf", "self_variety"), ("SUPER ILLIT", "모카", "원희")),
            ("boynextdoor", "보넥도 위트 폭발 무대·자컨", ("mv_concept", "self_variety"), ("Earth, Wind", "오늘만", "재미있어")),
        ],
    ),
    # --- 3. HYBE Multi-Label Universe (BTS, SEVENTEEN, TXT, ENHYPEN, NewJeans, ILLIT, BND, TWS) ---
    _spec(
        "rel-bts-txt-direct",
        "bts",
        "txt",
        "direct_lineage",
        10,
        "빅히트 직계 형제 · 방탄소년단 → 투모로우바이투게더",
        "방탄소년단 이후 빅히트 뮤직이 6년 만에 선보인 직계 후배 TXT는 서사형 세계관과 자체 예능 'TO DO', 스타디움 투어 계보를 정통으로 잇고 있습니다.",
        ["빅히트 뮤직", "달방 → TO DO", "세계관 스토리텔링"],
        [
            ("bts", "자컨 원형 달려라 방탄 & 대표 MV", ("self_variety", "mv_concept"), ("달려라 방탄", "Dynamite", "봄날")),
            ("txt", "빅히트 직계 TO DO & 대표 서사", ("self_variety", "mv_concept"), ("TO DO", "0X1=LOVESONG", "Sugar Rush")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-enhypen-illit-agency",
        "enhypen",
        "illit",
        "agency_sibling",
        10,
        "빌리프랩 직속 남매 · 엔하이픈 ↔ 아일릿",
        "같은 빌리프랩 소속으로 서바이벌(I-LAND / R U Next?)을 거쳐 데뷔해, 뱀파이어 다크 판타지(엔하이픈)와 마법소녀 드림코어(아일릿)로 대칭 세계관을 완성했습니다.",
        ["빌리프랩", "서바이벌 직속 남매", "EN-O'CLOCK · SUPER ILLIT"],
        [
            ("enhypen", "빌리프랩 선배 엔하이픈 대표작", ("mv_concept", "self_variety"), ("Bite Me", "EN-O'CLOCK", "XO")),
            ("illit", "빌리프랩 여동생 아일릿 대표작", ("mv_concept", "self_variety"), ("Magnetic", "SUPER ILLIT")),
        ],
    ),
    _spec(
        "rel-enhypen-illit-survival",
        "enhypen",
        "illit",
        "survival_alumni",
        9,
        "하이브·빌리프랩 서바이벌이 배출한 글로벌 퍼포먼스 남매",
        "《I-LAND》와 《R U Next?》라는 치열한 서바이벌 오디션에서 검증된 실력과 무대 흡입력을 바탕으로 데뷔 직후부터 완성형 퍼포먼스를 보여줍니다.",
        ["I-LAND", "R U Next?", "오디션 출신"],
        [
            ("enhypen", "엔하이픈 칼군무 퍼포먼스", ("stage_perf", "mv_concept"), ("Drunk-Dazed", "Sweet Venom")),
            ("illit", "알유넥스트 거쳐 완성된 아일릿", ("stage_perf", "behind_live"), ("Magnetic", "Cherish")),
        ],
    ),
    _spec(
        "rel-seventeen-tws-direct",
        "seventeen",
        "tws",
        "direct_lineage",
        10,
        "플레디스 9년 만의 직계 동생 · 세븐틴 → 투어스",
        "'자컨의 신' 세븐틴 이후 플레디스가 9년 만에 론칭한 보이그룹 투어스는 청량한 보이후드 팝과 칼군무, 선배들의 애정 어린 지원 속에 성장했습니다.",
        ["플레디스", "청량 칼군무", "9년 만의 직계"],
        [
            ("seventeen", "청량·자컨의 교과서 세븐틴", ("self_variety", "mv_concept"), ("고잉 세븐틴", "아낀다", "손오공")),
            ("tws", "플레디스 청량 계보 투어스", ("mv_concept", "self_variety"), ("첫 만남", "TWS")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-bts-seventeen-producer",
        "bts",
        "seventeen",
        "producer_creative",
        10,
        "K-Pop 자컨 문법을 정립한 양대 산맥 · 달방 & 고셉",
        "방탄소년단의 《달려라 방탄》과 세븐틴의 《고잉 세븐틴》은 아이돌 자체 예능을 독립적인 예능 장르로 끌어올려 후배 5세대 자컨의 교과서가 되었습니다.",
        ["달려라 방탄", "고잉 세븐틴", "아이돌 자컨 교과서"],
        [
            ("bts", "자컨 전설 달려라 방탄 레전드", ("self_variety", "meme_viral"), ("달려라 방탄", "Run BTS")),
            ("seventeen", "웹예능급 스케일 고잉 세븐틴", ("self_variety", "meme_viral"), ("고잉 세븐틴", "GOING SEVENTEEN")),
        ],
    ),
    _spec(
        "rel-seventeen-boynextdoor-variety",
        "seventeen",
        "boynextdoor",
        "variety_crossover",
        8,
        "하이브 예능 장인들의 계보 · 세븐틴 × 보이넥스트도어",
        "나나투어·출장 십오야에서 입증된 세븐틴의 토크·상황극 텐션과, 마이크로 다져진 보이넥스트도어의 생동감 넘치는 자컨 호흡이 이어집니다.",
        ["하이브 예능감", "자컨 퀄리티", "라이브 티키타카"],
        [
            ("seventeen", "세븐틴 레전드 자컨·예능", ("self_variety", "guest_variety"), ("고잉 세븐틴", "십오야")),
            ("boynextdoor", "보넥도 텐션 폭발 자컨", ("self_variety", "live_vocal"), ("재미있어", "오늘만", "킬링")),
        ],
    ),
    _spec(
        "rel-seventeen-illit-variety",
        "seventeen",
        "illit",
        "variety_crossover",
        8,
        "고잉 세븐틴 제작 문법을 잇는 SUPER ILLIT",
        "하이브 레이블즈 특유의 게임·추리·여행 자컨 포맷이 세븐틴에서 아일릿의 《SUPER ILLIT》으로 자연스럽게 계승되어 입덕 장벽을 낮춰줍니다.",
        ["하이브 자컨 DNA", "SUPER ILLIT", "고잉 세븐틴"],
        [
            ("seventeen", "고잉 세븐틴 입문 레전드 편", ("self_variety",), ("고잉 세븐틴", "술래잡기", "돈't Lie")),
            ("illit", "5세대 자컨 강자 SUPER ILLIT", ("self_variety",), ("SUPER ILLIT",)),
        ],
    ),
    _spec(
        "rel-newjeans-illit-concept",
        "newjeans",
        "illit",
        "concept_twin",
        9,
        "이지리스닝 숏폼 신드롬 · 뉴진스 & 아일릿",
        "강렬한 훅 대신 귀에 감기는 이지리스닝 사운드와 자연스러운 10대 스타일링으로 글로벌 차트와 숏폼을 동시에 점령한 하이브 4·5세대 대표 걸그룹입니다.",
        ["이지리스닝", "글로벌 숏폼", "하이브 걸그룹"],
        [
            ("newjeans", "4세대 이지리스닝 신드롬", ("mv_concept", "stage_perf"), ("Attention", "Hype Boy", "Ditto")),
            ("illit", "5세대 이지리스닝 Magnetic", ("mv_concept", "stage_perf"), ("Magnetic", "Lucky Girl")),
        ],
    ),
    _spec(
        "rel-bts-newjeans-agency",
        "bts",
        "newjeans",
        "agency_sibling",
        8,
        "글로벌 빌보드 차트를 수놓은 하이브 선후배",
        "방탄소년단이 개척한 글로벌 팝 시장의 문을 뉴진스가 신선한 Y2K 사운드로 이어받아 하이브 레이블즈의 스펙트럼을 넓혔습니다.",
        ["빌보드 핫100", "하이브 레이블즈", "글로벌 팝"],
        [
            ("bts", "글로벌 메가 히트곡 & 라이브", ("mv_concept", "live_vocal"), ("Dynamite", "Butter")),
            ("newjeans", "Y2K 감성 글로벌 히트곡", ("mv_concept", "stage_perf"), ("OMG", "Super Shy", "Ditto")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-txt-enhypen-peer",
        "txt",
        "enhypen",
        "gen_peer",
        9,
        "4세대 하이브 보이그룹 양대 축 · TXT ↔ 엔하이픈",
        "청춘의 성장통(TXT)과 뱀파이어 다크 판타지(엔하이픈)로 대비되는 세계관을 구축하고, 플레이그라운드 스페셜 방송 등에서도 호흡을 맞춘 4세대 형제 그룹입니다.",
        ["4세대 보이그룹", "하이브 형제", "세계관 양축"],
        [
            ("txt", "TXT 청춘 록 & 세계관", ("mv_concept", "stage_perf"), ("0X1", "Deja Vu")),
            ("enhypen", "엔하이픈 다크 판타지 군무", ("mv_concept", "stage_perf"), ("Bite Me", "Fatal Trouble")),
        ],
    ),
    _spec(
        "rel-boynextdoor-tws-peer",
        "boynextdoor",
        "tws",
        "gen_peer",
        9,
        "하이브 5세대 보이그룹 쌍두마차 · 보넥도 ↔ 투어스",
        "지코 프로듀싱의 생활 밀착 힙합·록(보이넥스트도어)과 플레디스표 청량 보이후드 팝(투어스)이 5세대 남자 아이돌 입덕의 두 가지 정석을 보여줍니다.",
        ["5세대 보이그룹", "하이브 루키", "청량 vs 위트"],
        [
            ("boynextdoor", "보넥도 에너지 넘치는 앵콜·무대", ("live_vocal", "stage_perf"), ("오늘만", "Nice Guy")),
            ("tws", "투어스 청량 끝판왕 무대", ("stage_perf", "mv_concept"), ("첫 만남", "만약에")),
        ],
    ),
    _spec(
        "rel-txt-boynextdoor-challenge",
        "txt",
        "boynextdoor",
        "challenge_collab",
        8,
        "하이브 직속 선후배 연말 합동 무대 · 댄스 챌린지",
        "연준·명재현 등 멤버들의 절친한 친분과 합동 챌린지, 음악방송 MC 인연으로 팬덤 간 교류가 활발한 조합입니다.",
        ["엠카 MC 인연", "합동 챌린지", "하이브 보이그룹"],
        [
            ("txt", "TXT 퍼포먼스 & 챌린지", ("shorts_challenge", "stage_perf"), ("Deja Vu", "GGUM", "챌린지")),
            ("boynextdoor", "보넥도 재치 있는 쇼츠 챌린지", ("shorts_challenge", "stage_perf"), ("챌린지", "Nice Guy")),
        ],
    ),
    # --- 4. SM Entertainment Lineage (SHINee -> Red Velvet -> NCT DREAM -> aespa -> RIIZE -> Hearts2Hearts) ---
    _spec(
        "rel-shinee-red_velvet-direct",
        "shinee",
        "red_velvet",
        "direct_lineage",
        10,
        "SM 보컬·컨셉 실험실 계보 · 샤이니 → 레드벨벳",
        "독창적 컨셉과 완벽한 라이브 화음, 다채로운 수록곡 스펙트럼이라는 SM의 황금 공식을 2세대에서 3세대로 정통 계승한 선후배입니다.",
        ["SM 보컬 명가", "컨셉 장인", "샤이니·레드벨벳"],
        [
            ("shinee", "2세대 라이브·퍼포먼스 원형", ("live_vocal", "mv_concept"), ("Sherlock", "Replay", "View")),
            ("red_velvet", "SM 컨셉 장인 레드벨벳 명곡", ("mv_concept", "live_vocal"), ("Psycho", "빨간 맛", "킬링보이스")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-shinee-nct_dream-agency",
        "shinee",
        "nct_dream",
        "agency_sibling",
        9,
        "SM 보이그룹 청량·성장 서사 · 샤이니 → NCT DREAM",
        "'누난 너무 예뻐'로 시작된 샤이니의 소년미와 킬링 퍼포먼스가 'Chewing Gum'에서 'ISTJ'·'Smoothie'로 성장한 NCT DREAM으로 이어집니다.",
        ["SM 소년미 계보", "칼군무·라이브", "키·태민 선배"],
        [
            ("shinee", "소년미에서 레전드로 성장한 샤이니", ("stage_perf", "mv_concept"), ("누난 너무 예뻐", "Lucifer", "HARD")),
            ("nct_dream", "7드림 성장 서사 & 무대", ("mv_concept", "stage_perf"), ("맛", "ISTJ", "Candy")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-red_velvet-aespa-direct",
        "red_velvet",
        "aespa",
        "direct_lineage",
        9,
        "벨벳의 기묘함에서 광야의 쇠맛으로 · 레드벨벳 → 에스파",
        "레드벨벳이 '피카부'·'Psycho'로 보여준 세련되고 오묘한 미학이 에스파의 메탈릭 '쇠맛' 사운드와 초현실적 세계관으로 진화했습니다.",
        ["SM 걸그룹 계보", "Beautiful Christmas", "컨셉 진화"],
        [
            ("red_velvet", "레드벨벳의 세련된 벨벳·레드 미학", ("mv_concept", "stage_perf"), ("Peek-A-Boo", "Cosmic", "Feel My Rhythm")),
            ("aespa", "SM 걸그룹 세계관 계승 쇠맛 에스파", ("mv_concept", "stage_perf"), ("Supernova", "Next Level", "Whiplash")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-nct_dream-riize-agency",
        "nct_dream",
        "riize",
        "agency_sibling",
        9,
        "SM 3세대 막내에서 5세대 이모셔널 팝으로 · 드림 ↔ 라이즈",
        "같은 SM 엔터테인먼트 소속으로, 7드림의 끈끈한 청춘 케미와 성찬·쇼타로의 인연이 맞닿아 있는 라이즈의 이모셔널 팝 계보입니다.",
        ["SM 형제 그룹", "청춘 퍼포먼스", "라이브 강자"],
        [
            ("nct_dream", "7드림 킬링보이스 & 대표곡", ("live_vocal", "self_variety"), ("킬링보이스", "Hello Future")),
            ("riize", "라이즈 이모셔널 팝 Get A Guitar", ("mv_concept", "stage_perf"), ("Get A Guitar", "Boom Boom Bass")),
        ],
    ),
    _spec(
        "rel-aespa-riize-agency",
        "aespa",
        "riize",
        "agency_sibling",
        9,
        "SM 4·5세대 대표 간판 · 에스파 ↔ 라이즈",
        "에스파의 'Supernova'와 라이즈의 'Boom Boom Bass'로 2024~2026년 SM타운의 음원·음반 쌍끌이 흥행을 주도한 남매 그룹입니다.",
        ["SMTOWN 4·5세대", "음원 차트 석권", "챌린지 교류"],
        [
            ("aespa", "메가 히트 쇠맛 트랙 Supernova", ("mv_concept", "shorts_challenge"), ("Supernova", "Armageddon")),
            ("riize", "라이즈 5세대 톱티어 사운드", ("mv_concept", "shorts_challenge"), ("Boom Boom Bass", "Love 119")),
        ],
    ),
    _spec(
        "rel-aespa-hearts2hearts-direct",
        "aespa",
        "hearts2hearts",
        "direct_lineage",
        10,
        "SM 직속 걸그룹 바통 터치 · 에스파 → 하츠투하츠",
        "에스파 이후 약 4년 3개월 만에 SM이 선보인 8인조 걸그룹 하츠투하츠는 SMTOWN 콘서트 선배들의 응원 속에 정통 다인원 SM 걸그룹 계보를 이었습니다.",
        ["SM 걸그룹 직계", "SMTOWN", "다인원 칼군무"],
        [
            ("aespa", "SM 4세대 톱 에스파 대표작", ("mv_concept", "live_vocal"), ("Supernova", "Whiplash")),
            ("hearts2hearts", "SM 5세대 신인 하츠투하츠", ("mv_concept", "stage_perf"), ("The Chase", "RUDE")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-riize-hearts2hearts-agency",
        "riize",
        "hearts2hearts",
        "agency_sibling",
        9,
        "SM 5세대 남매 · 라이즈 ↔ 하츠투하츠",
        "SM 센터 체제 이후 새롭게 탄생한 5세대 대표 남녀 그룹으로, 트렌디한 퍼포먼스와 풋풋한 신인 시절 자컨이 닮아 있습니다.",
        ["SM 5세대", "SMTOWN 남매", "신인 자컨"],
        [
            ("riize", "라이즈 데뷔·성장 자컨", ("self_variety", "mv_concept"), ("WE RIIZE", "Get A Guitar")),
            ("hearts2hearts", "하츠투하츠 8인 케미 자컨", ("self_variety", "behind_live"), ("The Chase", "RUDE")),
        ],
    ),
    _spec(
        "rel-shinee-riize-challenge",
        "shinee",
        "riize",
        "challenge_collab",
        8,
        "SM 퍼포먼스 전설 샤이니 × 5세대 에이스 라이즈",
        "샤이니 태민·키·민호와 라이즈 쇼타로·원빈 등이 SMTOWN 합동 무대와 댄스 챌린지를 통해 세대를 초월한 춤선을 교류했습니다.",
        ["SMTOWN 합동", "퍼포먼스 챌린지", "2세대×5세대"],
        [
            ("shinee", "샤이니 18년차 퍼포먼스 클래스", ("stage_perf", "shorts_challenge"), ("HARD", "Sherlock", "챌린지")),
            ("riize", "라이즈 퍼포먼스 & 챌린지", ("stage_perf", "shorts_challenge"), ("Siren", "Boom Boom Bass")),
        ],
    ),
    # --- 5. JYP Entertainment Lineage (TWICE -> Stray Kids -> ITZY -> NMIXX) ---
    _spec(
        "rel-twice-itzy-direct",
        "twice",
        "itzy",
        "direct_lineage",
        10,
        "JYP 걸그룹 직계 계보 · 트와이스 → ITZY",
        "트와이스의 밝고 건강한 에너지 위에 틴크러시 퍼포먼스와 '달라달라' 당당함을 더해 4세대 걸그룹 시대를 연 JYP 자매 계보입니다.",
        ["JYP 걸그룹", "틴크러시", "자매 챌린지"],
        [
            ("twice", "K-Pop 국민 걸그룹 트와이스 대표작", ("mv_concept", "live_vocal"), ("CHEER UP", "Feel Special", "킬링보이스")),
            ("itzy", "4세대 퍼포먼스 퀸 ITZY 데뷔작", ("mv_concept", "stage_perf"), ("달라달라", "WANNABE")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-itzy-nmixx-direct",
        "itzy",
        "nmixx",
        "direct_lineage",
        9,
        "JYP 4세대 걸그룹 진화 · ITZY → NMIXX",
        "ITZY가 4세대 초반 퍼포먼스 기준을 세웠다면, 후배 NMIXX는 JYP 본부 시스템을 바탕으로 MIXXPOP과 무반주 생라이브 보컬로 새로운 지평을 열었습니다.",
        ["JYP 4세대 자매", "라이브 실력파", "칼군무"],
        [
            ("itzy", "ITZY 칼군무·라이브 무대", ("stage_perf", "live_vocal"), ("WANNABE", "GOLD", "IMAGINARY")),
            ("nmixx", "NMIXX 전원 보컬 생라이브", ("live_vocal", "stage_perf"), ("DASH", "Blue Valentine", "잇츠라이브")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-stray_kids-nmixx-agency",
        "stray_kids",
        "nmixx",
        "agency_sibling",
        9,
        "JYP 사운드 실험실 · 스트레이 키즈 ↔ 엔믹스",
        "마라맛 자체 프로듀싱 '3RACHA' 사운드의 스트레이 키즈와 장르를 뒤섞는 MIXXPOP의 엔믹스가 JYP 음악적 실험정신을 공유합니다.",
        ["JYP 실험 사운드", "SKZ CODE · PICK NMIXX", "라이브 괴물"],
        [
            ("stray_kids", "자체 프로듀싱 마라맛 대표곡", ("mv_concept", "stage_perf"), ("神메뉴", "특", "Chk Chk Boom")),
            ("nmixx", "MIXXPOP & 생라이브 대표작", ("mv_concept", "live_vocal"), ("O.O", "DASH", "Blue Valentine")),
        ],
    ),
    _spec(
        "rel-stray_kids-itzy-agency",
        "stray_kids",
        "itzy",
        "agency_sibling",
        9,
        "JYP 4세대 글로벌 투어 남매 · 스키즈 ↔ 있지",
        "2018·2019년 연이어 데뷔해 전 세계 아레나·스타디움 투어를 돌며 JYP 4세대 글로벌 황금기를 합작한 대표 남매 그룹입니다.",
        ["JYP 4세대", "글로벌 투어", "출장 십오야 JYP"],
        [
            ("stray_kids", "스트레이 키즈 월드투어 스케일", ("stage_perf", "self_variety"), ("SKZ-CODE", "소리꾼", "Chk Chk Boom")),
            ("itzy", "ITZY 4세대 대표 퍼포먼스", ("stage_perf", "self_variety"), ("WANNABE", "UNTOUCHABLE")),
        ],
    ),
    _spec(
        "rel-twice-stray_kids-agency",
        "twice",
        "stray_kids",
        "agency_sibling",
        9,
        "JYP 글로벌 남매 · 트와이스 & 스트레이 키즈",
        "북미·일본 스타디움을 매진시키는 JYP 대표 남녀 그룹이자, 출장 십오야 JYP 편에서 유쾌한 소속사 케미를 뽐낸 선후배입니다.",
        ["JYP 패밀리", "스타디움 투어", "출장 십오야"],
        [
            ("twice", "트와이스 10주년 레전드 무대", ("stage_perf", "self_variety"), ("TIME TO TWICE", "Strategy")),
            ("stray_kids", "스트레이 키즈 빌보드 1위 행진", ("mv_concept", "guest_variety"), ("십오야", "LALALALA", "Chk Chk Boom")),
        ],
    ),
    _spec(
        "rel-twice-nmixx-variety",
        "twice",
        "nmixx",
        "variety_crossover",
        8,
        "해원·나연 예능 텐션이 통하는 JYP 자매 예능감",
        "《TIME TO TWICE》의 자연스러운 웃음과 해원·설윤·릴리의 밈 폭발 예능감, 심지어 출장 십오야 JYP 편까지 이어지는 유쾌한 소속사 분위기입니다.",
        ["TIME TO TWICE", "해원 워크돌", "JYP 예능감"],
        [
            ("twice", "트와이스 자체 예능 티투트", ("self_variety", "meme_viral"), ("TIME TO TWICE",)),
            ("nmixx", "엔믹스 예능·밈 폭발 모먼트", ("guest_variety", "meme_viral"), ("해원", "워크돌", "픽엔믹스")),
        ],
    ),
    # --- 6. YG & Premier Labels (BLACKPINK, BABYMONSTER, IZ*ONE, STAYC, i-dle, ZB1) ---
    _spec(
        "rel-blackpink-babymonster-direct",
        "blackpink",
        "babymonster",
        "direct_lineage",
        10,
        "YG 걸그룹 DNA 직계 · 블랙핑크 → 베이비몬스터",
        "블랙핑크 이후 YG가 7년 만에 선보인 7인조 걸그룹 베이비몬스터는 밴드 라이브, 강렬한 랩, 압도적인 무대 아우라로 YG 정통 계보를 잇고 있습니다.",
        ["YG 걸그룹 직계", "핸드마이크 라이브", "코첼라·월드투어"],
        [
            ("blackpink", "글로벌 아이콘 블랙핑크 코첼라·MV", ("mv_concept", "stage_perf"), ("뚜두뚜두", "Pink Venom", "Shut Down")),
            ("babymonster", "YG 5세대 라이브 괴물 베몬", ("mv_concept", "live_vocal"), ("SHEESH", "DRIP", "FOREVER")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-izone-zb1-survival",
        "izone",
        "zb1",
        "survival_alumni",
        9,
        "Mnet 서바이벌 12인·9인 신화 · 아이즈원 → 제로베이스원",
        "Mnet 대형 서바이벌에서 팬덤의 선택으로 결성되어, 데뷔 즉시 밀리언셀러를 기록하고 서정적 청춘 콘셉트('라비앙로즈'·'In Bloom')로 사랑받은 프로젝트 계보입니다.",
        ["Mnet 서바이벌 계보", "스톤뮤직", "청춘·꽃 서사"],
        [
            ("izone", "서바이벌 걸그룹 전설 아이즈원", ("mv_concept", "stage_perf"), ("라비앙로즈", "파노라마")),
            ("zb1", "5세대 서바이벌 보이그룹 ZB1", ("mv_concept", "stage_perf"), ("In Bloom", "GOOD SO BAD")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-izone-idle-peer",
        "izone",
        "idle",
        "gen_peer",
        9,
        "2018년 데뷔 동기 · 아이즈원 ↔ (여자)아이들",
        "같은 2018년 데뷔해 우아한 군무·서사(아이즈원)와 소연 중심의 독보적 자체 프로듀싱(아이들)으로 4세대 걸그룹 르네상스를 함께 열었습니다.",
        ["2018 데뷔 동기", "4세대 걸그룹 여명", "음원 강자"],
        [
            ("izone", "아이즈원 대표 타이틀 & 군무", ("mv_concept", "stage_perf"), ("비올레타", "피에스타")),
            ("idle", "자체 프로듀싱 걸그룹 아이들", ("mv_concept", "live_vocal"), ("TOMBOY", "Queencard", "나는 아픈 건")),
        ],
    ),
    _spec(
        "rel-twice-stayc-producer",
        "twice",
        "stayc",
        "producer_creative",
        10,
        "블랙아이드필승 사운드 계보 · 트와이스 ↔ 스테이씨",
        "트와이스의 'CHEER UP'·'TT'·'FANCY'를 작곡한 프로듀서 블랙아이드필승이 직접 설립한 하이업에서 빚어낸 직계 걸그룹이 바로 스테이씨입니다.",
        ["블랙아이드필승", "하이업 엔터", "틴프레시 사운드"],
        [
            ("twice", "블아필 명곡 CHEER UP·TT·FANCY", ("mv_concept", "stage_perf"), ("CHEER UP", "TT", "FANCY")),
            ("stayc", "블아필 자체 제작 1호 걸그룹 스테이씨", ("mv_concept", "live_vocal"), ("ASAP", "RUN2U", "Teddy Bear")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-ive-stayc-peer",
        "ive",
        "stayc",
        "gen_peer",
        9,
        "4세대 음원·라이브 쌍벽 · 아이브 ↔ 스테이씨",
        "2020년 중소의 기적을 쓴 스테이씨와 2021년 데뷔 신드롬을 일으킨 아이브는 중독적인 후렴과 시원한 생라이브 실력으로 4세대 걸그룹 전성기를 함께 이끌었습니다.",
        ["4세대 톱 걸그룹", "생라이브 앵콜", "중독적 포인트"],
        [
            ("ive", "4세대 대표 멜로디 아이브", ("mv_concept", "live_vocal"), ("LOVE DIVE", "After LIKE", "I AM")),
            ("stayc", "전원 센터·라이브 장인 스테이씨", ("mv_concept", "live_vocal"), ("ASAP", "STEREOTYPE", "Bubble")),
        ],
    ),
    _spec(
        "rel-stayc-izone-peer",
        "stayc",
        "izone",
        "concept_twin",
        8,
        "유려한 멜로디와 탄탄한 팀 케미 · 스테이씨 ↔ 아이즈원",
        "트랙 자체의 완성도와 멤버 간의 따뜻한 팀 케미로 팬덤 '스윗'과 '위즈원'의 높은 충성도를 이끈 4세대 대표 그룹들입니다.",
        ["4세대 걸그룹", "음색 케미", "팀워크"],
        [
            ("stayc", "스테이씨 대표 틴프레시 명곡", ("mv_concept", "self_variety"), ("ASAP", "STAY:SEE", "Cheeky Icy")),
            ("izone", "아이즈원 엔딩 레전드 아카이브", ("stage_perf", "self_variety"), ("ENOZI", "츄", "파노라마")),
        ],
    ),
    # --- 7. Cross-Agency Concept Twins, Variety Crossovers & Challenge Collabs ---
    _spec(
        "rel-ive-idle-concept",
        "ive",
        "idle",
        "concept_twin",
        9,
        "자기애·당당한 여성 서사 · 아이브 ↔ (여자)아이들",
        "나를 사랑하는 나르시시즘(아이브 'I AM'·'HEYA')과 스스로를 증명하는 주체성((여자)아이들 'TOMBOY'·'Super Lady')이 4세대 대표 메시지로 통합니다.",
        ["자기 확신 서사", "4세대 음원 퀸", "킬링보이스"],
        [
            ("ive", "주체적 나르시시즘 I AM·해야", ("mv_concept", "live_vocal"), ("I AM", "해야", "킬링보이스")),
            ("idle", "자체 프로듀싱 카리스마 TOMBOY·퀸카", ("mv_concept", "live_vocal"), ("TOMBOY", "Queencard", "킬링보이스")),
        ],
    ),
    _spec(
        "rel-blackpink-idle-concept",
        "blackpink",
        "idle",
        "concept_twin",
        8,
        "독보적 걸크러시 카리스마 · 블랙핑크 ↔ (여자)아이들",
        "강렬한 훅과 무대 위 아우라, 글로벌 팬덤을 사로잡는 독립적 매력으로 3·4세대를 대표하는 걸크러시 아이콘입니다.",
        ["걸크러시", "무대 카리스마", "글로벌 음원"],
        [
            ("blackpink", "글로벌 걸크러시 원조 블랙핑크", ("mv_concept", "stage_perf"), ("Kill This Love", "How You Like That")),
            ("idle", "독보적 컨셉 소화력 (여자)아이들", ("mv_concept", "stage_perf"), ("Nxde", "Super Lady")),
        ],
    ),
    _spec(
        "rel-seventeen-nct_dream-peer",
        "seventeen",
        "nct_dream",
        "gen_peer",
        9,
        "3세대 청춘 다인원 칼군무의 양축 · 세븐틴 ↔ NCT DREAM",
        "다인원(13인·7인)의 장점을 극대화한 입체적 동선 안무와 멤버들끼리의 거침없는 '찐친 예능 텐션'으로 K-Pop 보이그룹 입덕의 쌍벽을 이룹니다.",
        ["다인원 칼군무", "찐친 케미", "3세대 보이그룹"],
        [
            ("seventeen", "13인 합이 빛나는 칼군무·고셉", ("stage_perf", "self_variety"), ("손오공", "고잉 세븐틴")),
            ("nct_dream", "7드림 유쾌한 자컨 & 킬링 무대", ("stage_perf", "self_variety"), ("Hello Future", "Smoothie")),
        ],
    ),
    _spec(
        "rel-seventeen-monsta_x-peer",
        "seventeen",
        "monsta_x",
        "variety_crossover",
        9,
        "2015년 데뷔 절친 동기 · 세븐틴 ↔ 몬스타엑스",
        "같은 2015년 5월 데뷔한 대표 동기 그룹이자 멤버 간 돈독한 우정으로 유명해, 합동 챌린지와 예능 비하인드마다 찐친 티키타카가 터집니다.",
        ["2015년 5월 동기", "93·95라인 우정", "자컨 예능 강자"],
        [
            ("seventeen", "세븐틴 웃음 타율 100% 자컨", ("self_variety", "meme_viral"), ("고잉 세븐틴",)),
            ("monsta_x", "몬스타엑스 유쾌한 몬먹고 자컨", ("self_variety", "guest_variety"), ("몬 먹어도 고", "십오야")),
        ],
    ),
    _spec(
        "rel-bts-blackpink-peer",
        "bts",
        "blackpink",
        "gen_peer",
        10,
        "K-Pop 글로벌 시대를 연 3세대 남녀 정점 · BTS ↔ 블랙핑크",
        "3세대 한류를 전 세계 스타디움·코첼라·빌보드의 중심으로 확장시킨 K-Pop 역사상 가장 상징적인 두 글로벌 아이콘입니다.",
        ["글로벌 스타디움", "코첼라·그래미", "3세대 레전드"],
        [
            ("bts", "글로벌 K-Pop 신드롬의 중심 BTS", ("mv_concept", "stage_perf"), ("Dynamite", "Butter", "IDOL")),
            ("blackpink", "글로벌 여성 그룹 기록 경신 블랙핑크", ("mv_concept", "stage_perf"), ("뚜두뚜두", "Pink Venom")),
        ],
    ),
    _spec(
        "rel-twice-red_velvet-peer",
        "twice",
        "red_velvet",
        "gen_peer",
        9,
        "3세대 걸그룹 전성기를 연 SM·JYP 대표 동기",
        "2014~2015년 데뷔해 상큼한 팝과 독창적인 컨셉, 멤버 간 훈훈한 우정(예리·나연 등)으로 3세대 걸그룹 황금기를 함께 이끌었습니다.",
        ["3세대 여돌 3대장", "킬링보이스 명가", "우정 케미"],
        [
            ("twice", "트와이스 띵곡 메들리 킬링보이스", ("live_vocal", "mv_concept"), ("킬링보이스", "FANCY")),
            ("red_velvet", "레드벨벳 화음 레전드 킬링보이스", ("live_vocal", "mv_concept"), ("킬링보이스", "Red Flavor", "Psycho")),
        ],
    ),
    _spec(
        "rel-shinee-bts-variety",
        "shinee",
        "bts",
        "variety_crossover",
        8,
        "K-Pop 예능·무대 교과서 · 샤이니 × 방탄소년단",
        "2세대 라이브 퍼포먼스 기준을 세운 샤이니와 3세대 퍼포먼스 정점 방탄소년단, 그리고 핑계고·나혼산·달방을 아우르는 두 팀의 예능 내공이 빛납니다.",
        ["라이브 칼군무", "예능 입담", "세대 계승"],
        [
            ("shinee", "샤이니 만능열쇠 입담 & 무대", ("guest_variety", "live_vocal"), ("Sherlock", "HARD", "킬링보이스")),
            ("bts", "BTS 라이브·자컨 아카이브", ("live_vocal", "self_variety"), ("Tiny Desk", "달려라 방탄")),
        ],
        bidirectional=False,
    ),
    _spec(
        "rel-shinee-nmixx-vocal",
        "shinee",
        "nmixx",
        "concept_twin",
        9,
        "CD를 삼킨 화음 · 2세대 샤이니 & 4세대 엔믹스",
        "격렬한 안무를 추면서도 흔들리지 않는 생라이브와 아카펠라 화음 실력으로 '믿고 듣는 라이브' 계보를 잇는 SM·JYP 대표 실력파입니다.",
        ["CD 삼킨 라이브", "무반주 화음", "실력파 정점"],
        [
            ("shinee", "샤이니 레전드 아카펠라·라이브", ("live_vocal", "stage_perf"), ("킬링보이스", "Replay", "Sherlock")),
            ("nmixx", "엔믹스 6인 전원 보컬 라이브", ("live_vocal", "stage_perf"), ("잇츠라이브", "DASH", "앵콜")),
        ],
    ),
    _spec(
        "rel-aespa-itzy-peer",
        "aespa",
        "itzy",
        "challenge_collab",
        9,
        "4세대 대표 춤선·무대 장인 · 에스파 × ITZY",
        "에스파 카리나·윈터와 ITZY 류진·예지 등 멤버들의 탄탄한 친분과 합동 챌린지, 연말 무대 시너지로 유명한 4세대 대표 절친 페어입니다.",
        ["4세대 절친 케미", "연말 합동", "퍼포먼스 퀸"],
        [
            ("aespa", "에스파 칼각 퍼포먼스 & 챌린지", ("stage_perf", "shorts_challenge"), ("Supernova", "Drama")),
            ("itzy", "ITZY 파워풀 댄스 & 챌린지", ("stage_perf", "shorts_challenge"), ("WANNABE", "GOLD")),
        ],
    ),
    _spec(
        "rel-newjeans-ive-peer",
        "newjeans",
        "ive",
        "gen_peer",
        10,
        "4세대 차트를 양분한 두 메가 히트 걸그룹 · 아이브 ↔ 뉴진스",
        "2021~2022년 데뷔해 연이어 연간 차트 1위와 대상을 휩쓸며 각각 화려한 나르시시즘(아이브)과 미니멀 이지리스닝(뉴진스)으로 4세대 K-Pop을 대표했습니다.",
        ["4세대 대상 양대산맥", "음원 차트 올킬", "아이브·뉴진스"],
        [
            ("ive", "아이브 메가 히트 3연타 대표작", ("mv_concept", "live_vocal"), ("LOVE DIVE", "I AM")),
            ("newjeans", "뉴진스 데뷔 신드롬 Attention·Ditto", ("mv_concept", "stage_perf"), ("Attention", "Ditto", "Hype Boy")),
        ],
    ),
    _spec(
        "rel-newjeans-stayc-concept",
        "newjeans",
        "stayc",
        "concept_twin",
        8,
        "청량한 음색과 귀에 남는 팝 감각 · 뉴진스 ↔ 스테이씨",
        "전원 한국어 발음이 또렷하게 들리는 이지리스닝 팝 멜로디와 자연스러운 10~20대 감성 스타일링이 통하는 두 팀입니다.",
        ["이지리스닝 팝", "청량 음색", "4세대 걸그룹"],
        [
            ("newjeans", "뉴진스 청량 사운드", ("mv_concept", "live_vocal"), ("Hype Boy", "Ditto")),
            ("stayc", "스테이씨 틴프레시 팝", ("mv_concept", "live_vocal"), ("ASAP", "Teddy Bear")),
        ],
    ),
    _spec(
        "rel-zb1-tws-peer",
        "zb1",
        "tws",
        "gen_peer",
        9,
        "5세대 청량 보이그룹 양대 축 · 제로베이스원 ↔ 투어스",
        "'In Bloom'의 찬란한 꽃 청춘 서사와 '첫 만남'의 맑은 학원물 감성으로 5세대 보이그룹 입덕의 문을 활짝 연 대표 라이벌이자 동료입니다.",
        ["5세대 청량", "교복·청춘 콘셉트", "신인상 수상"],
        [
            ("zb1", "찬란한 청춘 데뷔곡 In Bloom", ("mv_concept", "stage_perf"), ("In Bloom", "GOOD SO BAD")),
            ("tws", "맑은 보이후드 팝 첫 만남", ("mv_concept", "stage_perf"), ("첫 만남", "내가 S면")),
        ],
    ),
    _spec(
        "rel-zb1-riize-peer",
        "zb1",
        "riize",
        "gen_peer",
        9,
        "2023년 하반기 5세대 신인왕 대전 · ZB1 ↔ 라이즈",
        "2023년 데뷔해 음반 밀리언셀러(ZB1)와 멜론 차트 롱런(라이즈)을 양분하며 5세대 보이그룹의 판도를 바꾼 대표 동기 그룹입니다.",
        ["2023 데뷔 동기", "5세대 보이그룹", "밀리언셀러"],
        [
            ("zb1", "ZB1 더블 밀리언셀러 행보", ("mv_concept", "self_variety"), ("In Bloom", "BLUE", "ZBTV")),
            ("riize", "라이즈 멜론 최상위권 롱런", ("mv_concept", "stage_perf"), ("Get A Guitar", "Love 119")),
        ],
    ),
    _spec(
        "rel-zb1-boynextdoor-challenge",
        "zb1",
        "boynextdoor",
        "challenge_collab",
        8,
        "한빈·재현 엠카 MC 케미와 5세대 챌린지 우정",
        "Mnet 《엠카운트다운》 MC 호흡('멍냥즈')을 맞춘 성한빈과 명재현을 중심으로, 서로의 컴백 챌린지에 빠지지 않고 등장하는 5세대 절친 그룹입니다.",
        ["엠카 MC 멍냥즈", "성한빈·명재현", "합동 챌린지"],
        [
            ("zb1", "ZB1 쇼츠 챌린지 & 무대", ("shorts_challenge", "stage_perf"), ("챌린지", "GOOD SO BAD")),
            ("boynextdoor", "보넥도 위트 만점 챌린지", ("shorts_challenge", "stage_perf"), ("챌린지", "Nice Guy")),
        ],
    ),
    _spec(
        "rel-stray_kids-enhypen-stage",
        "stray_kids",
        "enhypen",
        "challenge_collab",
        8,
        "4세대 강렬한 퍼포먼스 & 월드투어 쌍두마차",
        "압도적인 칼군무와 강렬한 비트, 글로벌 스타디움·돔 투어 장악력을 동시에 갖춘 JYP·HYBE 4세대 대표 퍼포먼스 그룹입니다.",
        ["4세대 퍼포먼스", "칼군무 챌린지", "글로벌 투어"],
        [
            ("stray_kids", "스트레이 키즈 강렬한 퍼포먼스", ("stage_perf", "mv_concept"), ("특", "LALALALA")),
            ("enhypen", "엔하이픈 칼각 퍼포먼스 무대", ("stage_perf", "mv_concept"), ("Bite Me", "Brought The Heat")),
        ],
    ),
    _spec(
        "rel-red_velvet-izone-concept",
        "red_velvet",
        "izone",
        "concept_twin",
        8,
        "우아한 꽃·벨벳 미학과 군무의 조화",
        "화려한 색감과 세련된 동선, 서정적인 마이너·메이저 멜로디의 조화로 여덕·남덕을 모두 사로잡은 3·4세대 대표 걸그룹 연결입니다.",
        ["우아한 비주얼", "화음과 군무", "컨셉 장인"],
        [
            ("red_velvet", "우아함의 정점 Psycho·Feel My Rhythm", ("mv_concept", "stage_perf"), ("Psycho", "Feel My Rhythm")),
            ("izone", "우아한 꽃 3부작 & 피에스타", ("mv_concept", "stage_perf"), ("피에스타", "비올레타")),
        ],
    ),
    _spec(
        "rel-kiiikiii-stayc-variety",
        "kiiikiii",
        "stayc",
        "variety_crossover",
        8,
        "자연스러운 예능 호흡과 건강한 틴·젠지 에너지",
        "꾸밈없는 멤버 간 토크와 자컨('키키팡팡'·'STAY:SEE')에서 드러나는 진정성 있는 팀워크로 빠르게 호감을 얻는 두 그룹입니다.",
        ["진정성 자컨", "건강한 팀워크", "생라이브·예능"],
        [
            ("kiiikiii", "키키의 자유분방한 자컨 키키팡팡", ("self_variety", "meme_viral"), ("키키팡팡",)),
            ("stayc", "스테이씨 매력 폭발 STAY:SEE", ("self_variety", "live_vocal"), ("STAY:SEE", "잇츠라이브")),
        ],
    ),
    _spec(
        "rel-hearts2hearts-zb1-peer",
        "hearts2hearts",
        "zb1",
        "gen_peer",
        8,
        "다인원(8인·9인) 대형 군무로 빛나는 5세대 퍼포먼스",
        "8~9명의 다인원 포메이션을 활용한 입체적인 대형 변화와 화려한 엔딩 포즈로 음악방송 무대를 꽉 채우는 5세대 대표 다인원 그룹입니다.",
        ["다인원 칼군무", "5세대 루키", "포메이션 장인"],
        [
            ("hearts2hearts", "8인 다인원 군무 The Chase·RUDE", ("stage_perf", "mv_concept"), ("The Chase", "RUDE")),
            ("zb1", "9인 다인원 대형 퍼포먼스", ("stage_perf", "mv_concept"), ("In Bloom", "ICONIK")),
        ],
    ),
    _spec(
        "rel-nct_dream-stray_kids-peer",
        "nct_dream",
        "stray_kids",
        "gen_peer",
        8,
        "글로벌 밀리언셀러 · SM 네오(7드림) vs JYP 마라맛(스키즈)",
        "강렬한 힙합·네오 사운드와 압도적인 음반 화력을 바탕으로 아시아·미주·유럽 투어를 누비는 대표 보이그룹 선후배·동기 축입니다.",
        ["글로벌 음반 화력", "강렬한 퍼포먼스", "자체 콘텐츠"],
        [
            ("nct_dream", "NCT DREAM 네오 사운드 대표곡", ("mv_concept", "stage_perf"), ("ISTJ", "Smoothie")),
            ("stray_kids", "스트레이 키즈 마라맛 대표곡", ("mv_concept", "stage_perf"), ("神메뉴", "Chk Chk Boom")),
        ],
    ),
    _spec(
        "rel-blackpink-aespa-concept",
        "blackpink",
        "aespa",
        "concept_twin",
        8,
        "블랙핑크의 하이패션 아우라 × 에스파의 쇠맛 사이버 펑크",
        "무대 위 압도적인 스타성과 글로벌 럭셔리 패션 아이콘으로서의 존재감, 중독적인 비트 드롭을 공유하는 3·4세대 대표 걸그룹입니다.",
        ["글로벌 패션 아이콘", "강렬한 비트 드롭", "무대 카리스마"],
        [
            ("blackpink", "블랙핑크 카리스마 무대 & MV", ("mv_concept", "stage_perf"), ("Pink Venom", "Shut Down")),
            ("aespa", "에스파 메탈릭 비주얼 & 퍼포먼스", ("mv_concept", "stage_perf"), ("Armageddon", "Whiplash")),
        ],
    ),
    _spec(
        "rel-monsta_x-stray_kids-concept",
        "monsta_x",
        "stray_kids",
        "concept_twin",
        8,
        "K-Pop 짐승돌·강렬한 퍼포먼스 힙합 사운드 계승",
        "무대를 부술 듯한 에너지와 묵직한 베이스, 폭발적인 랩 퍼포먼스로 '강렬한 남자 아이돌' 계보를 잇는 두 팀입니다.",
        ["파워 퍼포먼스", "강렬한 래핑", "자체 프로듀싱"],
        [
            ("monsta_x", "몬스타엑스 파워풀 무대", ("stage_perf", "mv_concept"), ("Shoot Out", "GAMBLER")),
            ("stray_kids", "스트레이 키즈 에너지 폭발 무대", ("stage_perf", "mv_concept"), ("특", "MANIAC")),
        ],
    ),
    _spec(
        "rel-babymonster-nmixx-vocal",
        "babymonster",
        "nmixx",
        "concept_twin",
        9,
        "4·5세대 '탈아이돌급' 라이브 괴물 양대 산맥",
        "전원 핸드마이크 생라이브로 음악방송 앵콜과 잇츠라이브를 콘서트장으로 만드는 JYP 4세대 엔믹스와 YG 5세대 베이비몬스터입니다.",
        ["핸드마이크 생라이브", "고음·화음 장인", "잇츠라이브 레전드"],
        [
            ("babymonster", "베몬 원테이크 밴드 라이브", ("live_vocal",), ("SHEESH", "DRIP", "잇츠라이브")),
            ("nmixx", "엔믹스 6인 전원 보컬 라이브", ("live_vocal",), ("DASH", "잇츠라이브", "킬링")),
        ],
    ),
    _spec(
        "rel-kiiikiii-newjeans-concept",
        "kiiikiii",
        "newjeans",
        "concept_twin",
        8,
        "틀을 깨는 젠지 비주얼 아트워크와 자연스러운 10대 무드",
        "기존 아이돌 티저 공식을 비튼 파격적인 웹사이트·필름 프로모션과, 꾸밈없는 생얼·일상 톤의 뮤직비디오 연출로 호평받은 두 팀입니다.",
        ["젠지 아트워크", "필름 감성", "파격 티저"],
        [
            ("kiiikiii", "키키 독창적 데뷔 필름·MV", ("mv_concept",), ("I DO ME", "BTG")),
            ("newjeans", "뉴진스 아날로그 필름 미학", ("mv_concept",), ("Ditto", "Attention")),
        ],
    ),
    _spec(
        "rel-ive-aespa-peer",
        "ive",
        "aespa",
        "gen_peer",
        10,
        "4세대 걸그룹 정점의 양대 산맥 · 아이브 ↔ 에스파",
        "2020년 데뷔 에스파와 2021년 데뷔 아이브는 매년 연말 대상과 음원 차트 정상을 다투며 4세대 걸그룹의 황금기를 이끈 라이벌이자 동료입니다.",
        ["4세대 대상 라이벌", "유지민·장원영 비주얼", "차트 올킬"],
        [
            ("ive", "아이브 I AM·해야 차트 석권", ("mv_concept", "stage_perf"), ("I AM", "해야")),
            ("aespa", "에스파 Supernova·Whiplash 석권", ("mv_concept", "stage_perf"), ("Supernova", "Whiplash")),
        ],
    ),
    _spec(
        "rel-seventeen-bts-challenge",
        "seventeen",
        "bts",
        "challenge_collab",
        9,
        "하이브 선배들의 교차 챌린지 · 손오공 × Run BTS",
        "세븐틴 '손오공' 챌린지에 참여한 슈가와 방탄소년단 'Run BTS'·'슈취타'로 교류한 우지·호시 등 K-Pop 3세대 두 정상의 따뜻한 우정입니다.",
        ["슈취타", "교차 댄스 챌린지", "3세대 정점"],
        [
            ("seventeen", "세븐틴 손오공 챌린지 & 무대", ("shorts_challenge", "stage_perf"), ("손오공", "MAESTRO")),
            ("bts", "Run BTS 퍼포먼스 & 챌린지", ("stage_perf", "shorts_challenge"), ("Run BTS", "Dynamite")),
        ],
    ),
]


def build_relationship_catalog(
    bundles: dict[GroupId, GroupBundle],
) -> RelationshipCatalog:
    """
    Build the full cross-agency RelationshipCatalog across all 27 groups,
    strictly resolving every BridgeVideoRef against verified videos in bundles.
    """
    missing_groups = [gid for gid in GROUP_ORDER if gid not in bundles]
    if missing_groups:
        raise ValueError(f"Missing group bundles for relationships: {missing_groups}")

    used_bridge_ids_by_group: dict[GroupId, set[str]] = {gid: set() for gid in GROUP_ORDER}
    relationships: list[GroupRelationship] = []

    for spec in RELATIONSHIP_SPECS:
        bridges: list[BridgeVideoRef] = []
        for gid, role_ko, pref_cats, kws in spec["bridges"]:
            bridges.append(
                _resolve_bridge(
                    bundles,
                    gid,
                    role_ko,
                    preferred_categories=pref_cats,
                    keywords=kws,
                    used_ids=used_bridge_ids_by_group[gid],
                )
            )
        rel_type: RelationshipType = spec["relationship_type"]
        relationships.append(
            GroupRelationship(
                id=spec["id"],
                source_group_id=spec["source_group_id"],
                target_group_id=spec["target_group_id"],
                relationship_type=rel_type,
                label_ko=RELATIONSHIP_TYPE_LABELS[rel_type],
                bidirectional=spec["bidirectional"],
                strength=spec["strength"],
                title_ko=spec["title_ko"],
                meaning_ko=spec["meaning_ko"],
                shared_context=spec["shared_context"],
                bridge_videos=bridges,
            )
        )

    return RelationshipCatalog(
        generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        agencies=AGENCY_META_LIST,
        relationships=relationships,
    )
