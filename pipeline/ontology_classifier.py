from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any, Optional

from pydantic import BaseModel, Field

from pipeline.models import (
    BroadcastShow,
    FancamType,
    GroupMeta,
    IdolEra,
    MemberProfile,
    ProgramTag,
    VideoCategory,
)

# ---------------------------------------------------------------------------
# Classification Output Model
# ---------------------------------------------------------------------------


class OntologyClassification(BaseModel):
    category: VideoCategory
    program_tag: ProgramTag
    era_id: Optional[str] = None
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    is_short: bool = False


# ---------------------------------------------------------------------------
# Keyword & Channel Rules (Korean + English Bilingual)
# ---------------------------------------------------------------------------

VARIETY_CHANNEL_KEYWORDS = (
    "15ya",
    "channel fullmoon",
    "채널십오야",
    "teo",
    "테오",
    "차린건 쥐뿔도 없지만",
    "뜬뜬",
    "ddeunddeun",
    "디글",
    "diggle",
    "jtbc voyage",
    "jtbc entertainment",
    "mbcentertainment",
    "kbs entertain",
    "sbs entertainment",
    "tvn",
    "동네스타k",
    "mmtg",
    "문명특급",
    "dingo story",
    "딩고 스토리",
)

STAGE_CHANNEL_KEYWORDS = (
    "kbs kpop",
    "sbskpop",
    "inkigayo",
    "m2",
    "mnet k-pop",
    "mbckpop",
    "studio choom",
    "스튜디오 춤",
)

VOCAL_CHANNEL_KEYWORDS = (
    "dingo music",
    "딩고 뮤직",
    "it's live",
    "itslive",
)

RE_CHALLENGE = re.compile(
    r"챌린지|challenge|#shorts|쇼츠|tiktok|틱톡|reels|릴스",
    re.IGNORECASE,
)
RE_VOCAL = re.compile(
    r"킬링보이스|killing\s*voice|it'?s\s*live|잇츠라이브|리무진서비스|leemujin|"
    r"tiny\s*desk|first\s*take|앵콜|encore|live\s*clip|라이브\s*클립|아카펠라|acappella|"
    r"band\s*live|밴드\s*라이브|보컬\s*라이브|vocal\s*cover|노래\s*커버|노래방|singing\s*live|"
    r"live\s*ver\.?|라이브\s*ver|acoustic|어쿠스틱|sketchbook|스케치북|불후의\s*명곡|복면가왕",
    re.IGNORECASE,
)
RE_BEHIND = re.compile(
    r"behind|비하인드|making|메이킹|vlog|브이로그|sketch|스케치|recording|녹음|"
    r"jacket|자켓|reaction|리액션|unboxing|언박싱|commentary|코멘터리|"
    r"weverse\s*live|위버스\s*라이브|v\s*live|vlive|브이라이브|라방|라이브\s*방송|"
    r"birthday|생일|diary|다이어리|cheering\s*guide|응원법|fanchant|greeting|인사|"
    r"listening\s*party|after\s*party|log\b|로그\b|talk\s*to|어떻게\s*만들어졌",
    re.IGNORECASE,
)
RE_MV = re.compile(
    r"official\s*m/?v|\bm/?v\b|music\s*video|뮤직비디오|뮤비|teaser|티저|"
    r"trailer|트레일러|concept\s*film|컨셉\s*필름|brand\s*film|브랜드\s*필름|"
    r"mood\s*sampler|무드\s*샘플러|highlight\s*medley|하이라이트\s*메들리|"
    r"track\s*video|트랙\s*비디오|visual\s*film|prologue|프롤로그|epilogue|"
    r"coming\s*soon|mood\s*film|story\s*film|special\s*clip|스페셜\s*클립|lyric\s*video",
    re.IGNORECASE,
)
RE_GUEST_VARIETY = re.compile(
    r"출장\s*십오야|살롱드립|차쥐뿔|차린건\s*쥐뿔|핑계고|아는\s*형님|놀라운\s*토요일|놀토|"
    r"런닝맨|문명특급|동네스타k|아이돌\s*인간극장|워크맨|할명수|유\s*퀴즈|라디오스타|"
    r"전지적\s*참견\s*시점|전참시|1박\s*2일|지구오락실|재친구|집대성|감별사|"
    r"냉터뷰|목요일\s*밤|시즌비시즌|돌들의\s*침묵|셀폰코드|주간아이돌|weekly\s*idol|"
    r"idol\s*room|아이돌룸|나영석|미미미누|조나단|카더가든|피식대학|노포기|냉장고를\s*부탁해|데스게임",
    re.IGNORECASE,
)
RE_MEME = re.compile(
    r"레전드\s*모먼트|레전드\s*웃음|웃긴|폭소|모음집|몰아보기|compilation|"
    r"대참사|어록|현웃|밸런스\s*게임|balance\s*game|거짓말\s*탐지기|"
    r"mbti|tmi|mafia|마피아|funny|hilarious|chaos|chaotic|meme|밈|짤|"
    r"ng\s*모음|실수\s*모음|퀴즈\s*대참사|웃음\s*지뢰",
    re.IGNORECASE,
)
RE_STAGE = re.compile(
    r"인기가요|inkigayo|뮤직뱅크|music\s*bank|음악중심|music\s*core|엠카운트다운|m\s*countdown|"
    r"더쇼|the\s*show|쇼챔피언|show\s*champion|studio\s*choom|스튜디오\s*춤|"
    r"릴레이댄스|relay\s*dance|입덕직캠|페이스캠|facecam|직캠|fancam|fullcam|풀캠|원테이크|one\s*take|"
    r"안무\s*연습|dance\s*practice|choreography|퍼포먼스|performance|stage\s*mix|무대|"
    r"mama\b|mma\b|가요대전|가요대축제|가요대제전|골든디스크|gda\b|kcon\b|"
    r"lollapalooza|coachella|콘서트|concert|world\s*tour|월드투어|showcase|쇼케이스",
    re.IGNORECASE,
)
RE_SELF_VARIETY = re.compile(
    r"키키팡팡|kikipangpang|whykiiikiii\s*house|와이키키\s*하우스|키미클|mystery\s*club|"
    r"super\s*(?:real\s*)?illit|슈퍼\s*아일릿|i['’]?ll\s*like\s*it|night\s*of\s*illit|"
    r"1\s*,\s*2\s*,\s*3\s*ive|앜아이브|arch[·\s]*ive|"
    r"enozi\s*cam|에너지\s*캠|에노지캠|iz\*?one\s*arcade|아케이드|iz\*?one\s*chu|아이즈원츄|케미룸|"
    r"자체\s*콘텐츠|자컨|"
    r"\bep\.?\s*\d+|\b\d+화\b|운동회|체육대회|여행|캠핑|추리|탐정|숙소|기숙사|mt\b|"
    r"밸런스|토론|게임|퀴즈|요리|예능|하우스|house|club|클럽|일일\s*체험",
    re.IGNORECASE,
)

# Ordered Program Tag regexes (SPEC.md §4.1)
RE_PROG_LEEMUJIN = re.compile(r"리무진서비스|leemujin", re.IGNORECASE)
RE_PROG_DINGO = re.compile(r"킬링보이스|killing\s*voice|딩고|dingo", re.IGNORECASE)
RE_PROG_ITSLIVE = re.compile(r"it'?s\s*live|잇츠라이브", re.IGNORECASE)
RE_PROG_CHOOM = re.compile(r"studio\s*choom|스튜디오\s*춤", re.IGNORECASE)
RE_PROG_SELF_VAR = re.compile(
    r"키키팡팡|kikipangpang|whykiiikiii\s*house|와이키키\s*하우스|키미클|mystery\s*club|"
    r"super\s*(?:real\s*)?illit|슈퍼\s*아일릿|i['’]?ll\s*like\s*it|night\s*of\s*illit|"
    r"1\s*,\s*2\s*,\s*3\s*ive|앜아이브|arch[·\s]*ive|"
    r"enozi\s*cam|에너지\s*캠|에노지캠|iz\*?one\s*arcade|아케이드|iz\*?one\s*chu|아이즈원츄|케미룸",
    re.IGNORECASE,
)
RE_PROG_INKI = re.compile(r"인기가요|inkigayo", re.IGNORECASE)
RE_PROG_MUBANK = re.compile(r"뮤직뱅크|music\s*bank", re.IGNORECASE)
RE_PROG_MUCORE = re.compile(r"음악중심|music\s*core|예능연구소", re.IGNORECASE)
RE_PROG_MCD = re.compile(r"엠카운트다운|m\s*countdown|\bmpd\b|입덕직캠", re.IGNORECASE)

RE_FANCAM_TITLE = re.compile(
    r"직캠|페이스캠|입덕직캠|원테이크|풀캠|fancam|facecam|fullcam|one\s*take|unfiltered\s*cam|안방1열",
    re.IGNORECASE,
)

# Tag detectors
TAG_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("자컨", RE_SELF_VARIETY),
    ("MV", re.compile(r"official\s*m/?v|\bm/?v\b|music\s*video|뮤직비디오|뮤비", re.IGNORECASE)),
    ("티저", re.compile(r"teaser|티저|trailer|트레일러|concept\s*film|컨셉\s*필름", re.IGNORECASE)),
    ("직캠", RE_FANCAM_TITLE),
    ("안무연습", re.compile(r"dance\s*practice|안무\s*연습|choreography", re.IGNORECASE)),
    ("스튜디오춤", RE_PROG_CHOOM),
    ("릴레이댄스", re.compile(r"릴레이댄스|relay\s*dance", re.IGNORECASE)),
    ("연말무대", re.compile(r"mama\b|mma\b|가요대전|가요대축제|가요대제전|골든디스크", re.IGNORECASE)),
    ("킬링보이스", re.compile(r"킬링보이스|killing\s*voice", re.IGNORECASE)),
    ("잇츠라이브", RE_PROG_ITSLIVE),
    ("리무진서비스", RE_PROG_LEEMUJIN),
    ("앵콜", re.compile(r"앵콜|encore", re.IGNORECASE)),
    ("라이브", re.compile(r"라이브|live\s*clip|band\s*live|보컬", re.IGNORECASE)),
    ("비하인드", re.compile(r"behind|비하인드|making|메이킹", re.IGNORECASE)),
    ("브이로그", re.compile(r"vlog|브이로그|diary|다이어리", re.IGNORECASE)),
    ("라방", re.compile(r"weverse\s*live|위버스\s*라이브|v\s*live|vlive|브이라이브|라방", re.IGNORECASE)),
    ("예능", RE_GUEST_VARIETY),
    ("화제클립", RE_MEME),
    ("챌린지", re.compile(r"챌린지|challenge", re.IGNORECASE)),
    ("쇼츠", re.compile(r"#shorts|쇼츠", re.IGNORECASE)),
)

CATEGORY_DEFAULT_TAG: dict[VideoCategory, str] = {
    "self_variety": "자컨",
    "mv_concept": "MV",
    "stage_perf": "무대",
    "live_vocal": "라이브",
    "guest_variety": "예능",
    "behind_live": "비하인드",
    "meme_viral": "화제클립",
    "shorts_challenge": "쇼츠",
}

RE_YEAR_IN_TITLE = re.compile(r"(?:^|\D)(20(?:1[89]|2[0-9]))(?:\D|$)")
RE_MBC_DATE_IN_TITLE = re.compile(r"(?:MBC|KBS|SBS)(\d{2})(\d{2})(\d{2})방송")

_GENERIC_BSIDE_ENGLISH_WORDS = frozenset(
    {
        "wow",
        "ott",
        "mine",
        "lips",
        "odd",
        "force",
        "reset",
        "flu",
        "island",
        "daydream",
        "sequence",
        "spaceship",
        "ayayaya",
        "colors",
        "memory",
        "curious",
        "destiny",
        "someday",
    }
)

_EXTRA_CHEMI_UNIT_PATTERNS: dict[str, tuple[tuple[re.Pattern[str], tuple[str, ...]], ...]] = {
    "kiiikiii": (
        (re.compile(r"따롱즈|달홍즈", re.IGNORECASE), ("jiyu", "sui")),
        (re.compile(r"콩비즈|룸메즈", re.IGNORECASE), ("jiyu", "leesol")),
        (re.compile(r"포틴즈|뽀틴즈|fourteenz", re.IGNORECASE), ("jiyu", "haum")),
        (re.compile(r"06즈|공육즈", re.IGNORECASE), ("jiyu", "sui", "haum")),
        (re.compile(r"수솔즈|suisol", re.IGNORECASE), ("leesol", "sui")),
        (re.compile(r"지야즈", re.IGNORECASE), ("jiyu", "kya")),
        (re.compile(r"하야즈", re.IGNORECASE), ("haum", "kya")),
    ),
    "illit": (
        (re.compile(r"히치즈", re.IGNORECASE), ("yunah", "wonhee")),
        (re.compile(r"미모즈", re.IGNORECASE), ("minju", "moka")),
        (re.compile(r"희어로즈|heeroz", re.IGNORECASE), ("wonhee", "iroha")),
        (re.compile(r"치토스|윤민즈", re.IGNORECASE), ("yunah", "minju")),
        (re.compile(r"모희또즈", re.IGNORECASE), ("moka", "wonhee")),
        (re.compile(r"아카즈", re.IGNORECASE), ("yunah", "moka")),
        (re.compile(r"츄로스", re.IGNORECASE), ("yunah", "iroha")),
        (re.compile(r"슈크림즈", re.IGNORECASE), ("minju", "iroha")),
        (re.compile(r"모카롱|모카로하|모로즈", re.IGNORECASE), ("moka", "iroha")),
        (re.compile(r"민원즈", re.IGNORECASE), ("minju", "wonhee")),
        (re.compile(r"04즈|공사즈|맏언니즈", re.IGNORECASE), ("yunah", "minju", "moka")),
    ),
    "ive": (
        (re.compile(r"안녕즈", re.IGNORECASE), ("yujin", "wonyoung")),
        (re.compile(r"람랑즈", re.IGNORECASE), ("gaeul", "leeseo")),
        (re.compile(r"가리비즈", re.IGNORECASE), ("gaeul", "liz")),
        (re.compile(r"두콩즈", re.IGNORECASE), ("yujin", "rei")),
        (re.compile(r"커플즈|콩순이즈", re.IGNORECASE), ("rei", "liz")),
        (re.compile(r"장신즈", re.IGNORECASE), ("yujin", "wonyoung", "liz")),
        (re.compile(r"가좍", re.IGNORECASE), ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo")),
    ),
    "izone": (
        (re.compile(r"안녕즈", re.IGNORECASE), ("izone_yujin", "izone_wonyoung")),
        (re.compile(r"조유리즈", re.IGNORECASE), ("izone_yuri", "izone_yena", "izone_chaewon")),
        (re.compile(r"샄낰히", re.IGNORECASE), ("izone_sakura", "izone_nako", "izone_hitomi")),
        (re.compile(r"울림즈", re.IGNORECASE), ("izone_eunbi", "izone_chaewon")),
        (re.compile(r"쌈꾸|샄채", re.IGNORECASE), ("izone_chaewon", "izone_sakura")),
    ),
}


def _format_upload_date_maybe(raw_date: Any) -> Optional[str]:
    if not raw_date:
        return None
    s = str(raw_date).strip()
    if re.match(r"^\d{8}$", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    return None


def classify_program_tag(
    title: str,
    channel_name: str,
    category: VideoCategory,
    *,
    is_short: bool = False,
) -> ProgramTag:
    """
    Deterministic program_tag classifier matching SPEC.md §4.1 exactly.
    Checks sub-shows like '리무진서비스' BEFORE channel-level rules like 'KBS Kpop' -> '뮤직뱅크'.
    """
    ch_low = channel_name.lower()

    if RE_PROG_LEEMUJIN.search(title):
        return "리무진서비스"
    if RE_PROG_DINGO.search(title) or "dingo music" in ch_low or "dingo story" in ch_low or "딩고" in ch_low:
        return "딩고"
    if RE_PROG_ITSLIVE.search(title) or "it's live" in ch_low or "itslive" in ch_low:
        return "잇츠라이브"
    if RE_PROG_CHOOM.search(title) or "studio choom" in ch_low or "스튜디오 춤" in ch_low:
        return "STUDIO CHOOM"
    if RE_PROG_SELF_VAR.search(title):
        return "자체 예능"
    if RE_PROG_INKI.search(title) or "sbs kpop" in ch_low or "sbskpop" in ch_low:
        return "인기가요"
    if RE_PROG_MUBANK.search(title) or "kbs kpop" in ch_low:
        return "뮤직뱅크"
    if RE_PROG_MUCORE.search(title) or "mbckpop" in ch_low:
        return "쇼! 음악중심"
    if RE_PROG_MCD.search(title) or ch_low == "m2" or "mnet k-pop" in ch_low:
        return "엠카운트다운"
    if is_short or category == "shorts_challenge":
        return "쇼츠"
    if category in ("guest_variety", "behind_live", "meme_viral"):
        return "예능 · 비하인드"
    return "공식 채널"


def is_fancam_title(title: str) -> bool:
    return bool(RE_FANCAM_TITLE.search(title))


def detect_fancam_type(title: str) -> FancamType:
    low = title.lower()
    if "입덕직캠" in title:
        return "입덕직캠"
    if "페이스캠" in title or "facecam" in low:
        return "페이스캠"
    if "원테이크" in title or "one take" in low or "onetake" in low:
        return "원테이크"
    if "풀캠" in title or "fullcam" in low or "full cam" in low or "단체" in title:
        return "풀캠"
    return "직캠"


def detect_broadcast_show(title: str, channel_name: str, program_tag: ProgramTag) -> BroadcastShow:
    if program_tag in ("인기가요", "뮤직뱅크", "쇼! 음악중심", "엠카운트다운", "STUDIO CHOOM"):
        return program_tag  # type: ignore[return-value]
    ch_low = channel_name.lower()
    if "sbs" in ch_low or RE_PROG_INKI.search(title):
        return "인기가요"
    if "kbs" in ch_low or RE_PROG_MUBANK.search(title):
        return "뮤직뱅크"
    if "mbc" in ch_low or RE_PROG_MUCORE.search(title):
        return "쇼! 음악중심"
    if ch_low == "m2" or "mnet" in ch_low or RE_PROG_MCD.search(title):
        return "엠카운트다운"
    if "choom" in ch_low or RE_PROG_CHOOM.search(title):
        return "STUDIO CHOOM"
    return "기타"


def extract_song_title_hint(title: str, eras: list[IdolEra], era_id: Optional[str]) -> str:
    # 1. Try double-quoted or outer single/curly-quoted track names while preserving internal
    # English apostrophes and O' My! spaces (e.g. 'It's Me', 'You're Under Arrest', "I'LL LIKE YOU", 'O' My!').
    for pattern in (
        r'"([^"\n]{2,64})"',
        r"(?:^|[\s\]\)|])['‘]([^'’\n]{1,64}?(?:(?<=[A-Za-z])['’](?=[A-Za-z]|\s*My\b)[^'’\n]{1,48}?)?)['’](?=$|[\s(\[|@.,!?])",
        r"['‘]((?:[^'’\n]|(?<=[A-Za-z])['’](?=[A-Za-z]|\s*My\b)){2,64})['’]",
    ):
        for m in re.finditer(pattern, title):
            candidate = re.sub(r"\s+", " ", m.group(1).replace("’", "'").replace("‘", "'")).strip()
            if candidate and not re.match(
                r"^(?:4K|8K|직캠|예능연구소|MPD직캠|입덕직캠|페이스캠|풀캠|원테이크|FanCam|FaceCam)$",
                candidate,
                re.IGNORECASE,
            ):
                return candidate

    # 2. Match `- <Track> Fancam` / `직캠 <Track> @` patterns when unquoted (e.g. 1theK / MBCkpop)
    m_dash = re.search(
        r"-\s*([A-Za-z0-9가-힣'’\s()!?.*\-]{2,48}?)\s+(?:Fan\s*Cam|Face\s*Cam|Full\s*Cam|직캠|페이스캠)",
        title,
        re.IGNORECASE,
    )
    if m_dash:
        cand = re.sub(r"\s+", " ", m_dash.group(1).replace("’", "'")).strip()
        if cand:
            return cand

    # 3. Match known era title_track or track title inside video title
    norm_title = title.replace("’", "'").replace("‘", "'")
    best_track: Optional[str] = None
    best_len = 0
    for era in eras:
        raw_tracks = [era.title_track, *era.tracks]
        for tr in raw_tracks:
            tr_str = tr.get("title", "") if isinstance(tr, dict) else str(tr)
            for part in [p.strip() for p in tr_str.split("/") if p.strip()]:
                base_part = re.sub(r"\s*\([^)]*Solo\)\s*$", "", part, flags=re.IGNORECASE).strip()
                if len(base_part) < 2:
                    continue
                if base_part.lower() in norm_title.lower() and len(base_part) > best_len:
                    best_len = len(base_part)
                    best_track = base_part
    if best_track:
        return best_track

    if era_id:
        for era in eras:
            if era.era_id == era_id:
                return era.title_track.split("/")[0].strip()
    return title[:40].strip()


def _build_member_pattern(token: str) -> Optional[re.Pattern[str]]:
    clean = token.strip()
    if not clean:
        return None
    has_hangul = bool(re.search(r"[가-힣]", clean))
    if has_hangul:
        hangul_len = len(re.findall(r"[가-힣]", clean))
        if hangul_len <= 1:
            return re.compile(rf"#\s*{re.escape(clean)}(?![가-힣A-Za-z0-9])")
        return re.compile(rf"(?<![가-힣]){re.escape(clean)}")
    alnum_only = re.sub(r"[^A-Za-z0-9]", "", clean)
    if len(alnum_only) <= 1:
        return re.compile(
            rf"(?:^|[\s#\[(/|,]){re.escape(clean)}(?:$|[\s\])/|,.:!?])",
            re.IGNORECASE,
        )
    return re.compile(rf"(?<![A-Za-z0-9]){re.escape(clean)}(?![A-Za-z0-9])", re.IGNORECASE)


def extract_featured_members(
    title: str,
    members: list[MemberProfile],
    description: str = "",
    *,
    group_id: Optional[str] = None,
) -> list[str]:
    """Detect group members mentioned in title/description via strict taxonomy + unit aliases."""
    haystack = f"{title}\n{description}".strip()
    if not haystack:
        return []

    id_to_name_ko = {m.member_id: m.name_ko for m in members}
    matched_ids: list[str] = []

    resolved_gid = group_id
    if resolved_gid is None and members:
        first_mid = members[0].member_id
        if first_mid.startswith("izone_"):
            resolved_gid = "izone"
        elif first_mid in ("jiyu", "leesol", "sui", "haum", "kya"):
            resolved_gid = "kiiikiii"
        elif first_mid in ("yunah", "minju", "moka", "wonhee", "iroha"):
            resolved_gid = "illit"
        elif first_mid in ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"):
            resolved_gid = "ive"

    # 1. Strict regex patterns from photo_taxonomy (handles hyphen/space romanization & short stage names)
    if resolved_gid:
        from pipeline.photo_taxonomy import MEMBER_PATTERNS

        pats = MEMBER_PATTERNS.get(resolved_gid, {})
        for m in members:
            pat = pats.get(m.member_id)
            if pat is not None and pat.search(haystack):
                if m.member_id == "gaeul" and "가을야유회" in haystack and not re.search(r"김가을|gaeul|가을\s*직캠", haystack, re.IGNORECASE):
                    continue
                if m.member_id not in matched_ids:
                    matched_ids.append(m.member_id)

        for upat, umids in _EXTRA_CHEMI_UNIT_PATTERNS.get(resolved_gid, ()):
            if upat.search(haystack):
                for umid in umids:
                    if umid in id_to_name_ko and umid not in matched_ids:
                        matched_ids.append(umid)

    # 2. MemberProfile nicknames & name_ko/name_en fallback
    for member in members:
        if member.member_id in matched_ids:
            continue
        candidates = [member.name_ko, member.name_en, *member.nicknames]
        for token in candidates:
            pat = _build_member_pattern(token)
            if pat is not None and pat.search(haystack):
                matched_ids.append(member.member_id)
                break

    return [id_to_name_ko[mid] for mid in matched_ids if mid in id_to_name_ko]


def _clean_album_keyword(raw: str) -> str:
    s = re.sub(
        r"\b(?:The\s+\d+(?:st|nd|rd|th)\s+(?:EP|Mini\s+Album|Single\s+Album|Album)|"
        r"\d+(?:st|nd|rd|th)\s+Mini\s+Album|Mini\s+Album|Single\s+Album|Full\s+Album)\b",
        "",
        raw,
        flags=re.IGNORECASE,
    )
    s = re.sub(r"(?:데뷔\s*싱글|싱글\s*\d+집|미니\s*\d+집|정규\s*\d+집|일본\s*(?:데뷔\s*)?(?:싱글|정규)\s*\d*집?)", "", s)
    s = s.replace("《", " ").replace("》", " ")
    return s.strip()


def _match_era_keyword(title: str, era: IdolEra) -> int:
    """Return match score (>0) if era title/track appears cleanly in video title."""
    norm_title = title.replace("’", "'").replace("‘", "'")
    score = 0

    candidates: list[tuple[str, int, bool]] = [
        (era.title_track, 14, False),
        (_clean_album_keyword(era.title_ko), 10, False),
    ]
    for tr in era.tracks:
        tr_str = tr.get("title", "") if isinstance(tr, dict) else str(tr)
        tr_clean = re.sub(r"\s*\([^)]*Solo\)\s*$", "", tr_str, flags=re.IGNORECASE).strip()
        if tr_clean:
            candidates.append((tr_clean, 4, True))

    for cand, weight, is_bside in candidates:
        clean = cand.strip().replace("’", "'").replace("‘", "'")
        if not clean:
            continue
        parts = [p.strip() for p in re.split(r"[/|·,()]", clean) if p.strip()]
        for part in parts:
            if len(part) < 2:
                continue
            if is_bside and part.lower() in _GENERIC_BSIDE_ENGLISH_WORDS:
                continue
            has_hangul = bool(re.search(r"[가-힣]", part))
            if has_hangul:
                if re.search(rf"(?<![가-힣]){re.escape(part)}", norm_title):
                    score = max(score, weight + min(12, len(part)))
            else:
                alnum = re.sub(r"[^A-Za-z0-9]", "", part)
                if len(alnum) < 2:
                    continue
                if len(alnum) <= 3:
                    pat = re.compile(
                        rf"(?:^|[\s'\"\[(#]){re.escape(part)}(?:$|[\s'\"\])!?.,])",
                        re.IGNORECASE,
                    )
                else:
                    pat = re.compile(
                        rf"(?<![A-Za-z0-9]){re.escape(part)}(?![A-Za-z0-9])",
                        re.IGNORECASE,
                    )
                if pat.search(norm_title):
                    score = max(score, weight + min(12, len(part)))
    return score


def resolve_era_id(
    title: str,
    eras: list[IdolEra],
    published_at: Optional[str] = None,
) -> Optional[str]:
    """Match an entry to an IdolEra via title keywords, real published_at bracketing, or year clue."""
    if not eras:
        return None

    best_era: Optional[IdolEra] = None
    best_score = 0
    for era in eras:
        sc = _match_era_keyword(title, era)
        if sc > best_score:
            best_score = sc
            best_era = era
    if best_era is not None and best_score >= 8:
        return best_era.era_id

    sorted_eras = sorted(eras, key=lambda e: e.release_date)
    # Prefer main Korean/global eras for pure date bracketing so general Korean variety/vlogs
    # don't accidentally bracket into Japanese single windows unless title matched a JP track above.
    primary_eras = [
        e
        for e in sorted_eras
        if getattr(e, "region", "kr") != "jp" and getattr(e, "era_type", "") != "japan_release"
    ] or sorted_eras

    if published_at:
        try:
            pub_date = date.fromisoformat(published_at)
            if best_era is not None:
                # B-side track match accepted if within plausible date window of release
                rel_b = date.fromisoformat(best_era.release_date)
                if rel_b - timedelta(days=30) <= pub_date <= rel_b + timedelta(days=400):
                    return best_era.era_id
            chosen = primary_eras[0]
            for era in primary_eras:
                rel = date.fromisoformat(era.release_date)
                if rel - timedelta(days=18) <= pub_date:
                    chosen = era
            return chosen.era_id
        except ValueError:
            pass

    if best_era is not None:
        return best_era.era_id

    year_hint: Optional[int] = None
    m_bc = RE_MBC_DATE_IN_TITLE.search(title)
    if m_bc:
        yy = int(m_bc.group(1))
        year_hint = 2000 + yy
    else:
        m_yr = RE_YEAR_IN_TITLE.search(title)
        if m_yr:
            year_hint = int(m_yr.group(1))

    if year_hint is not None:
        same_year = [e for e in primary_eras if e.release_date.startswith(f"{year_hint}-")]
        if same_year:
            return same_year[0].era_id
        prior = [e for e in primary_eras if int(e.release_date[:4]) <= year_hint]
        if prior:
            return prior[-1].era_id

    return primary_eras[0].era_id


def classify_category(
    title: str,
    channel_name: str,
    duration_sec: int,
    *,
    is_short: bool,
) -> VideoCategory:
    ch_low = channel_name.lower()

    if any(k in ch_low for k in VARIETY_CHANNEL_KEYWORDS) or RE_GUEST_VARIETY.search(title):
        if is_short and RE_CHALLENGE.search(title):
            return "shorts_challenge"
        return "guest_variety"

    if any(k in ch_low for k in VOCAL_CHANNEL_KEYWORDS) or RE_VOCAL.search(title):
        if is_short and RE_CHALLENGE.search(title):
            return "shorts_challenge"
        return "live_vocal"

    if is_short:
        if RE_CHALLENGE.search(title):
            return "shorts_challenge"
        if RE_MEME.search(title):
            return "meme_viral"
        if RE_STAGE.search(title):
            return "stage_perf"
        return "shorts_challenge"

    if duration_sec <= 120 and re.search(r"챌린지|challenge", title, re.IGNORECASE):
        return "shorts_challenge"

    if RE_BEHIND.search(title):
        return "behind_live"

    if RE_MV.search(title):
        return "mv_concept"

    if RE_MEME.search(title):
        return "meme_viral"

    if any(k in ch_low for k in STAGE_CHANNEL_KEYWORDS) or RE_STAGE.search(title):
        return "stage_perf"

    if RE_SELF_VARIETY.search(title):
        return "self_variety"

    if duration_sec >= 480:
        return "self_variety"
    return "behind_live"


def extract_tags(
    title: str,
    category: VideoCategory,
    *,
    is_short: bool,
) -> list[str]:
    tags: list[str] = []
    base = CATEGORY_DEFAULT_TAG[category]
    tags.append(base)

    for tag_label, pat in TAG_PATTERNS:
        if pat.search(title) and tag_label not in tags:
            tags.append(tag_label)

    if is_short and "쇼츠" not in tags:
        tags.append("쇼츠")

    return tags[:8]


def classify_archive_entry(
    raw_entry: dict[str, Any],
    group_meta: GroupMeta,
    eras: list[IdolEra],
    *,
    is_short_tab: bool = False,
) -> OntologyClassification:
    """
    Deterministic bilingual K-Pop entity & ontology classifier for raw yt-dlp entries.
    Never fabricates published_at; uses real upload_date when present.
    """
    title = str(raw_entry.get("title") or "").strip()
    channel_name = str(
        raw_entry.get("channel_name")
        or raw_entry.get("channel")
        or group_meta.title_en
    ).strip()
    description = str(raw_entry.get("description") or "")

    raw_dur = raw_entry.get("duration_sec")
    if raw_dur is None:
        raw_dur = raw_entry.get("duration")
    try:
        duration_sec = max(0, int(raw_dur)) if raw_dur is not None else 0
    except (TypeError, ValueError):
        duration_sec = 0

    url_str = str(raw_entry.get("url") or raw_entry.get("webpage_url") or "")
    is_short = bool(
        is_short_tab
        or raw_entry.get("is_short")
        or "/shorts/" in url_str
        or (0 < duration_sec <= 65)
        or re.search(r"#\s*shorts\b", title, re.IGNORECASE)
    )

    published_at = _format_upload_date_maybe(
        raw_entry.get("published_at") or raw_entry.get("upload_date")
    )

    category = classify_category(
        title,
        channel_name,
        duration_sec,
        is_short=is_short,
    )
    program_tag = classify_program_tag(
        title,
        channel_name,
        category,
        is_short=is_short,
    )
    era_id = resolve_era_id(title, eras, published_at=published_at)
    featured_members = extract_featured_members(
        title,
        group_meta.members,
        description=description,
        group_id=group_meta.group_id,
    )
    tags = extract_tags(title, category, is_short=is_short)

    return OntologyClassification(
        category=category,
        program_tag=program_tag,
        era_id=era_id,
        featured_members=featured_members,
        tags=tags,
        is_short=is_short,
    )
