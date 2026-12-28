from __future__ import annotations

import re
from datetime import date
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

GroupId = Literal[
    # STARSHIP (3)
    "kiiikiii",
    "ive",
    "monsta_x",
    # HYBE (8)
    "illit",
    "seventeen",
    "bts",
    "txt",
    "enhypen",
    "newjeans",
    "boynextdoor",
    "tws",
    # SM (6)
    "shinee",
    "red_velvet",
    "nct_dream",
    "aespa",
    "riize",
    "hearts2hearts",
    # JYP (4)
    "twice",
    "stray_kids",
    "itzy",
    "nmixx",
    # YG & Premier (6)
    "blackpink",
    "babymonster",
    "izone",
    "stayc",
    "idle",
    "zb1",
]

GROUP_ORDER: tuple[GroupId, ...] = (
    # STARSHIP
    "kiiikiii",
    "ive",
    "monsta_x",
    # HYBE
    "illit",
    "seventeen",
    "bts",
    "txt",
    "enhypen",
    "newjeans",
    "boynextdoor",
    "tws",
    # SM
    "shinee",
    "red_velvet",
    "nct_dream",
    "aespa",
    "riize",
    "hearts2hearts",
    # JYP
    "twice",
    "stray_kids",
    "itzy",
    "nmixx",
    # YG & Premier
    "blackpink",
    "babymonster",
    "izone",
    "stayc",
    "idle",
    "zb1",
)

ANCHOR_GROUPS: tuple[GroupId, ...] = (
    "kiiikiii",
    "illit",
    "ive",
    "seventeen",
    "shinee",
    "izone",
    "stayc",
)
ANCHOR_GROUP_SET: frozenset[GroupId] = frozenset(ANCHOR_GROUPS)

AgencyId = Literal["starship", "hybe", "sm", "jyp", "yg_premier"]

AGENCY_ORDER: tuple[AgencyId, ...] = (
    "starship",
    "hybe",
    "sm",
    "jyp",
    "yg_premier",
)

GROUP_AGENCY_MAP: dict[GroupId, AgencyId] = {
    "kiiikiii": "starship",
    "ive": "starship",
    "monsta_x": "starship",
    "illit": "hybe",
    "seventeen": "hybe",
    "bts": "hybe",
    "txt": "hybe",
    "enhypen": "hybe",
    "newjeans": "hybe",
    "boynextdoor": "hybe",
    "tws": "hybe",
    "shinee": "sm",
    "red_velvet": "sm",
    "nct_dream": "sm",
    "aespa": "sm",
    "riize": "sm",
    "hearts2hearts": "sm",
    "twice": "jyp",
    "stray_kids": "jyp",
    "itzy": "jyp",
    "nmixx": "jyp",
    "blackpink": "yg_premier",
    "babymonster": "yg_premier",
    "izone": "yg_premier",
    "stayc": "yg_premier",
    "idle": "yg_premier",
    "zb1": "yg_premier",
}

GenerationId = Literal["2nd", "3rd", "4th", "5th"]

GROUP_GENERATION_MAP: dict[GroupId, GenerationId] = {
    "shinee": "2nd",
    "monsta_x": "3rd",
    "seventeen": "3rd",
    "bts": "3rd",
    "red_velvet": "3rd",
    "nct_dream": "3rd",
    "twice": "3rd",
    "blackpink": "3rd",
    "izone": "4th",
    "stray_kids": "4th",
    "idle": "4th",
    "itzy": "4th",
    "txt": "4th",
    "stayc": "4th",
    "enhypen": "4th",
    "aespa": "4th",
    "ive": "4th",
    "nmixx": "4th",
    "newjeans": "4th",
    "boynextdoor": "5th",
    "zb1": "5th",
    "riize": "5th",
    "tws": "5th",
    "illit": "5th",
    "babymonster": "5th",
    "kiiikiii": "5th",
    "hearts2hearts": "5th",
}

VideoCategory = Literal[
    "self_variety",
    "mv_concept",
    "stage_perf",
    "live_vocal",
    "guest_variety",
    "behind_live",
    "meme_viral",
    "shorts_challenge",
]

VIDEO_CATEGORY_ORDER: tuple[VideoCategory, ...] = (
    "self_variety",
    "mv_concept",
    "stage_perf",
    "live_vocal",
    "guest_variety",
    "behind_live",
    "meme_viral",
    "shorts_challenge",
)

VideoAvailability = Literal[
    "official_full",
    "official_live_archive",
    "official_performance",
    "official_clip",
]

GlossaryCategory = Literal[
    "fandom_term",
    "legend_meme",
    "member_quote",
    "nickname_chemi",
    "platform_culture",
]

RelationshipType = Literal[
    "agency_sibling",
    "direct_lineage",
    "gen_peer",
    "variety_crossover",
    "concept_twin",
    "survival_alumni",
    "producer_creative",
    "challenge_collab",
]

PlatformType = Literal[
    "weverse",
    "bubble",
    "fromm",
    "youtube",
    "instagram",
    "tiktok",
    "x",
]

EraType = Literal[
    "debut",
    "single",
    "mini_album",
    "full_album",
    "special",
    "unit",
]

RoadmapStepKey = Literal[
    "open_door",
    "self_variety",
    "live_stage",
    "deep_dive",
]

YOUTUBE_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BANNED_GROUP_RE = re.compile(r"rescene|리센느", re.IGNORECASE)


def assert_no_banned_group(value: Any, context: str = "") -> Any:
    """Reject any occurrence of excluded group names (RESCENE / 리센느) recursively."""
    if isinstance(value, str):
        if BANNED_GROUP_RE.search(value):
            where = f" in {context}" if context else ""
            raise ValueError(f"Forbidden excluded group reference (rescene/리센느){where}: {value!r}")
        return value
    if isinstance(value, BaseModel):
        for field_name in type(value).model_fields:
            assert_no_banned_group(getattr(value, field_name), f"{context}.{field_name}" if context else field_name)
        return value
    if isinstance(value, dict):
        for k, v in value.items():
            assert_no_banned_group(k, f"{context}[key]")
            assert_no_banned_group(v, f"{context}[{k!r}]")
        return value
    if isinstance(value, (list, tuple, set)):
        for idx, item in enumerate(value):
            assert_no_banned_group(item, f"{context}[{idx}]")
        return value
    return value


def validate_video_id(video_id: str, context: str = "video_id") -> str:
    if not isinstance(video_id, str) or not YOUTUBE_VIDEO_ID_RE.match(video_id):
        raise ValueError(f"{context} must match ^[A-Za-z0-9_-]{{11}}$, got {video_id!r}")
    return video_id


def validate_iso_date(value: str, context: str = "date") -> str:
    if not isinstance(value, str) or not DATE_RE.match(value):
        raise ValueError(f"{context} must be YYYY-MM-DD, got {value!r}")
    date.fromisoformat(value)
    return value


def reject_mqdefault_url(url: Optional[str], context: str = "thumbnail_url") -> Optional[str]:
    if url is not None and "mqdefault.jpg" in url:
        raise ValueError(f"mqdefault.jpg is strictly forbidden in {context}: {url!r}")
    return url


# ---------------------------------------------------------------------------
# Category Definitions (8 K-Pop Content Categories)
# ---------------------------------------------------------------------------


class CategoryMeta(BaseModel):
    id: VideoCategory
    label_ko: str
    short_ko: str
    color: str
    description_ko: str

    @model_validator(mode="after")
    def _check_clean(self) -> "CategoryMeta":
        assert_no_banned_group(self, f"CategoryMeta({self.id})")
        return self


CATEGORY_META_LIST: list[CategoryMeta] = [
    CategoryMeta(
        id="self_variety",
        label_ko="자체 콘텐츠 · 자컨",
        short_ko="자컨",
        color="#E50914",
        description_ko="고잉 세븐틴, 1,2,3 IVE, SUPER ILLIT, 달방 등 팬덤 유입 1순위 그룹 자체 예능 시리즈.",
    ),
    CategoryMeta(
        id="mv_concept",
        label_ko="MV · 트레일러 · 세계관",
        short_ko="MV·세계관",
        color="#C9A227",
        description_ko="타이틀곡 공식 뮤직비디오와 컴백 브랜드 필름·세계관 티저.",
    ),
    CategoryMeta(
        id="stage_perf",
        label_ko="레전드 무대 · 직캠 · 퍼포먼스",
        short_ko="무대·퍼포",
        color="#2E86AB",
        description_ko="음악방송 풀캠, STUDIO CHOOM, 연말 시상식 스페셜 무대, 안무 연습 영상.",
    ),
    CategoryMeta(
        id="live_vocal",
        label_ko="라이브 보컬 · 킬링보이스 · 앵콜",
        short_ko="라이브·보컬",
        color="#3D7A8A",
        description_ko="딩고 킬링보이스, it's Live 밴드 라이브, 리무진서비스, 음방 1위 앵콜 라이브.",
    ),
    CategoryMeta(
        id="guest_variety",
        label_ko="예능 · 웹예능 출격",
        short_ko="예능 출격",
        color="#4B8B3B",
        description_ko="출장 십오야, 살롱드립, 차쥐뿔, 핑계고, 아는 형님 등 대표 게스트 출연분.",
    ),
    CategoryMeta(
        id="behind_live",
        label_ko="라이브 · 비하인드 · 브이로그",
        short_ko="비하인드",
        color="#8C99A6",
        description_ko="녹음실·뮤비·음방 비하인드, 멤버 브이로그, 공식 라이브 아카이브.",
    ),
    CategoryMeta(
        id="meme_viral",
        label_ko="입덕 밈 · 레전드 모먼트",
        short_ko="입덕 밈",
        color="#A663CC",
        description_ko="팬덤 사이에서 전설로 회자되는 웃음 포인트·어록·입덕 계기 공식 클립.",
    ),
    CategoryMeta(
        id="shorts_challenge",
        label_ko="쇼츠 · 챌린지",
        short_ko="쇼츠·챌린지",
        color="#D94F70",
        description_ko="컴백 포인트 안무 챌린지, 멤버 케미 숏폼, 타 그룹 합동 댄스 챌린지.",
    ),
]


# ---------------------------------------------------------------------------
# Verified Official YouTube Channel Registry (100% live-checked via yt-dlp)
# ---------------------------------------------------------------------------


class OfficialChannelEntry(BaseModel):
    key: str
    channel_id: str
    handle: str
    channel_name: str
    scope: Literal["group", "agency", "broadcast"]
    group_ids: tuple[GroupId, ...] = ()


OFFICIAL_CHANNEL_REGISTRY: dict[str, OfficialChannelEntry] = {
    # --- 27 Group Official Channels ---
    "kiiikiii": OfficialChannelEntry(
        key="kiiikiii",
        channel_id="UCaHwGJXFb28TekZMf7iFg5Q",
        handle="@KiiiKiii_starship",
        channel_name="KiiiKiii",
        scope="group",
        group_ids=("kiiikiii",),
    ),
    "ive": OfficialChannelEntry(
        key="ive",
        channel_id="UC-Fnix71vRP64WXeo0ikd0Q",
        handle="@IVEstarship",
        channel_name="IVE",
        scope="group",
        group_ids=("ive",),
    ),
    "monsta_x": OfficialChannelEntry(
        key="monsta_x",
        channel_id="UCZvCP6sWj75MwpUP4LVtpNw",
        handle="@MONSTAX",
        channel_name="MONSTA X",
        scope="group",
        group_ids=("monsta_x",),
    ),
    "illit": OfficialChannelEntry(
        key="illit",
        channel_id="UCEpFoWeCMCo5z3EvWaz6hQQ",
        handle="@ILLIT_official",
        channel_name="ILLIT",
        scope="group",
        group_ids=("illit",),
    ),
    "seventeen": OfficialChannelEntry(
        key="seventeen",
        channel_id="UCfkXDY7vwkcJ8ddFGz8KusA",
        handle="@pledis17",
        channel_name="SEVENTEEN",
        scope="group",
        group_ids=("seventeen",),
    ),
    "bts": OfficialChannelEntry(
        key="bts",
        channel_id="UCLkAepWjdylmXSltofFvsYQ",
        handle="@BTS",
        channel_name="BANGTANTV",
        scope="group",
        group_ids=("bts",),
    ),
    "txt": OfficialChannelEntry(
        key="txt",
        channel_id="UCtiObj3CsEAdNU6ZPWDsddQ",
        handle="@TXT_bighit",
        channel_name="TOMORROW X TOGETHER OFFICIAL",
        scope="group",
        group_ids=("txt",),
    ),
    "enhypen": OfficialChannelEntry(
        key="enhypen",
        channel_id="UCArLZtok93cO5R9RI4_Y5Jw",
        handle="@ENHYPENOFFICIAL",
        channel_name="ENHYPEN",
        scope="group",
        group_ids=("enhypen",),
    ),
    "newjeans": OfficialChannelEntry(
        key="newjeans",
        channel_id="UCMki_UkHb4qSc0qyEcOHHJw",
        handle="@NewJeans_official",
        channel_name="NewJeans",
        scope="group",
        group_ids=("newjeans",),
    ),
    "boynextdoor": OfficialChannelEntry(
        key="boynextdoor",
        channel_id="UChhKBlh_wvspTh5n4mL0b5g",
        handle="@boynextdoor_official",
        channel_name="BOYNEXTDOOR",
        scope="group",
        group_ids=("boynextdoor",),
    ),
    "tws": OfficialChannelEntry(
        key="tws",
        channel_id="UC8C6QOPDVYwmuaSBZksefdg",
        handle="@TWS_PLEDIS",
        channel_name="TWS",
        scope="group",
        group_ids=("tws",),
    ),
    "shinee": OfficialChannelEntry(
        key="shinee",
        channel_id="UCyPwRgc3gQGqhk6RoGS50Ug",
        handle="@SHINee",
        channel_name="SHINee",
        scope="group",
        group_ids=("shinee",),
    ),
    "red_velvet": OfficialChannelEntry(
        key="red_velvet",
        channel_id="UCk9GmdlDTBfgGRb7vXeRMoQ",
        handle="@redvelvet",
        channel_name="Red Velvet",
        scope="group",
        group_ids=("red_velvet",),
    ),
    "nct_dream": OfficialChannelEntry(
        key="nct_dream",
        channel_id="UCXURHJRGr4-EB3l87kcbElw",
        handle="@NCTDREAM",
        channel_name="NCT DREAM",
        scope="group",
        group_ids=("nct_dream",),
    ),
    "aespa": OfficialChannelEntry(
        key="aespa",
        channel_id="UC9GtSLeksfK4yuJ_g1lgQbg",
        handle="@aespa",
        channel_name="aespa",
        scope="group",
        group_ids=("aespa",),
    ),
    "riize": OfficialChannelEntry(
        key="riize",
        channel_id="UCdVD0MsYecQaIE5Ru-pOIQQ",
        handle="@RIIZE_official",
        channel_name="RIIZE",
        scope="group",
        group_ids=("riize",),
    ),
    "hearts2hearts": OfficialChannelEntry(
        key="hearts2hearts",
        channel_id="UC7Q3HUnJA3nvjZR2JeMn2Cw",
        handle="@hearts2hearts.official",
        channel_name="Hearts2Hearts",
        scope="group",
        group_ids=("hearts2hearts",),
    ),
    "twice": OfficialChannelEntry(
        key="twice",
        channel_id="UCzgxx_DM2Dcb9Y1spb9mUJA",
        handle="@TWICE",
        channel_name="TWICE",
        scope="group",
        group_ids=("twice",),
    ),
    "stray_kids": OfficialChannelEntry(
        key="stray_kids",
        channel_id="UC9rMiEjNaCSsebs31MRDCRA",
        handle="@StrayKids",
        channel_name="Stray Kids",
        scope="group",
        group_ids=("stray_kids",),
    ),
    "itzy": OfficialChannelEntry(
        key="itzy",
        channel_id="UCDhM2k2Cua-JdobAh5moMFg",
        handle="@ITZY",
        channel_name="ITZY",
        scope="group",
        group_ids=("itzy",),
    ),
    "nmixx": OfficialChannelEntry(
        key="nmixx",
        channel_id="UCnUAyD4t2LkvW68YrDh7fDg",
        handle="@NMIXXOfficial",
        channel_name="NMIXX",
        scope="group",
        group_ids=("nmixx",),
    ),
    "blackpink": OfficialChannelEntry(
        key="blackpink",
        channel_id="UCOmHUn--16B90oW2L6FRR3A",
        handle="@BLACKPINK",
        channel_name="BLACKPINK",
        scope="group",
        group_ids=("blackpink",),
    ),
    "babymonster": OfficialChannelEntry(
        key="babymonster",
        channel_id="UCqwUnggBBct-AY2lAdI88jQ",
        handle="@BABYMONSTER",
        channel_name="BABYMONSTER",
        scope="group",
        group_ids=("babymonster",),
    ),
    "izone": OfficialChannelEntry(
        key="izone",
        channel_id="UCe_oTYByLWQYCUmgmOMU_xw",
        handle="@officialIZONE",
        channel_name="official IZ*ONE",
        scope="group",
        group_ids=("izone",),
    ),
    "stayc": OfficialChannelEntry(
        key="stayc",
        channel_id="UCod5V2dpnpJLklGvVOv5FcQ",
        handle="@STAYC",
        channel_name="STAYC",
        scope="group",
        group_ids=("stayc",),
    ),
    "idle": OfficialChannelEntry(
        key="idle",
        channel_id="UCritGVo7pLJLUS8wEu32vow",
        handle="@official_i_dle",
        channel_name="i-dle (아이들)",
        scope="group",
        group_ids=("idle",),
    ),
    "zb1": OfficialChannelEntry(
        key="zb1",
        channel_id="UCSAp0Yl9S0Zq5uDqE6im_XQ",
        handle="@ZB1_official",
        channel_name="ZEROBASEONE",
        scope="group",
        group_ids=("zb1",),
    ),
    # --- Agency & Label Official Channels ---
    "starship": OfficialChannelEntry(
        key="starship",
        channel_id="UCYDmx2Sfpnaxg488yBpZIGg",
        handle="@STARSHIP_official",
        channel_name="STARSHIP",
        scope="agency",
        group_ids=("kiiikiii", "ive", "monsta_x"),
    ),
    "hybe_labels": OfficialChannelEntry(
        key="hybe_labels",
        channel_id="UC3IZKseVpdzPSBaWxBxundA",
        handle="@HYBELABELS",
        channel_name="HYBE LABELS",
        scope="agency",
        group_ids=(
            "illit",
            "seventeen",
            "bts",
            "txt",
            "enhypen",
            "newjeans",
            "boynextdoor",
            "tws",
        ),
    ),
    "smtown": OfficialChannelEntry(
        key="smtown",
        channel_id="UCEf_Bc-KVd7onSeifS3py9g",
        handle="@SMTOWN",
        channel_name="SMTOWN",
        scope="agency",
        group_ids=(
            "shinee",
            "red_velvet",
            "nct_dream",
            "aespa",
            "riize",
            "hearts2hearts",
        ),
    ),
    "jyp_ent": OfficialChannelEntry(
        key="jyp_ent",
        channel_id="UCaO6TYtlC8U5ttz62hTrZgg",
        handle="@JYPEntertainment",
        channel_name="JYP Entertainment",
        scope="agency",
        group_ids=("twice", "stray_kids", "itzy", "nmixx"),
    ),
    "yg_ent": OfficialChannelEntry(
        key="yg_ent",
        channel_id="UCQi67q4kGdmnJaRzX81uK5g",
        handle="@YGEntertainment",
        channel_name="YG ENTERTAINMENT",
        scope="agency",
        group_ids=("blackpink", "babymonster"),
    ),
    "stone_music": OfficialChannelEntry(
        key="stone_music",
        channel_id="UC_pwIXKXNm5KGhdEVzmY60A",
        handle="@officialstonemusic",
        channel_name="STONE MUSIC",
        scope="agency",
        group_ids=("izone", "zb1"),
    ),
    "highup_ent": OfficialChannelEntry(
        key="highup_ent",
        channel_id="UCMp4b-gKqi9BDGJQ-c0B7Vw",
        handle="@HighUp_Ent",
        channel_name="High Up Entertainment",
        scope="agency",
        group_ids=("stayc",),
    ),
    "cube_ent": OfficialChannelEntry(
        key="cube_ent",
        channel_id="UC3lz95UPhKJW1aS3_za6SuQ",
        handle="@theunitedcube",
        channel_name="United CUBE",
        scope="agency",
        group_ids=("idle",),
    ),
    # --- Approved Official Broadcast / Music / Variety Channels ---
    "kbs_kpop": OfficialChannelEntry(
        key="kbs_kpop",
        channel_id="UCeLPm9yH_a_QH8n6445G-Ow",
        handle="@KBSKpop",
        channel_name="KBS Kpop",
        scope="broadcast",
    ),
    "sbs_kpop": OfficialChannelEntry(
        key="sbs_kpop",
        channel_id="UCS_hnpJLQTvBkqALgapi_4g",
        handle="@SBSKPOP",
        channel_name="SBSKPOP X INKIGAYO",
        scope="broadcast",
    ),
    "m2": OfficialChannelEntry(
        key="m2",
        channel_id="UCTQVIXvcHrR9jYoJ6qaBAow",
        handle="@MnetM2",
        channel_name="M2",
        scope="broadcast",
    ),
    "mnet_kpop": OfficialChannelEntry(
        key="mnet_kpop",
        channel_id="UCbD8EppRX3ZwJSou-TVo90A",
        handle="@Mnet",
        channel_name="Mnet K-POP",
        scope="broadcast",
    ),
    "mbc_kpop": OfficialChannelEntry(
        key="mbc_kpop",
        channel_id="UCe52oeb7Xv_KaJsEzcKXJJg",
        handle="@MBCkpop",
        channel_name="MBCkpop",
        scope="broadcast",
    ),
    "studio_choom": OfficialChannelEntry(
        key="studio_choom",
        channel_id="UCEIi7zFR_wE23jFncVtd6-A",
        handle="@STUDIOCHOOM",
        channel_name="STUDIO CHOOM [스튜디오 춤]",
        scope="broadcast",
    ),
    "1thek": OfficialChannelEntry(
        key="1thek",
        channel_id="UCweOkPb1wVVH0Q0Tlj4a5Pw",
        handle="@1theK",
        channel_name="1theK (원더케이)",
        scope="broadcast",
    ),
    "1thek_originals": OfficialChannelEntry(
        key="1thek_originals",
        channel_id="UCqq-ovGE01ErlXakPihhKDA",
        handle="@1theKOriginals",
        channel_name="1theK Originals - 원더케이 오리지널",
        scope="broadcast",
    ),
    "dingo_music": OfficialChannelEntry(
        key="dingo_music",
        channel_id="UCtCiO5t2voB14CmZKTkIzPQ",
        handle="@DingoMusic",
        channel_name="딩고 뮤직 / dingo music",
        scope="broadcast",
    ),
    "dingo_story": OfficialChannelEntry(
        key="dingo_story",
        channel_id="UCv0XxWH9xVxZ8pNyRkEQg8Q",
        handle="@dingostory",
        channel_name="딩고 스토리 / dingo story",
        scope="broadcast",
    ),
    "its_live": OfficialChannelEntry(
        key="its_live",
        channel_id="UCB9e3pof1o83aa0kkaoeJGA",
        handle="@itsLiveOfficial",
        channel_name="it's Live",
        scope="broadcast",
    ),
    "channel_15ya": OfficialChannelEntry(
        key="channel_15ya",
        channel_id="UCQ2O-iftmnlfrBuNsUUTofQ",
        handle="@15ya_egg",
        channel_name="channel fullmoon",
        scope="broadcast",
    ),
    "teo": OfficialChannelEntry(
        key="teo",
        channel_id="UC-uIpGINZDL-VIHQQzJW8jw",
        handle="@TEO_universe",
        channel_name="TEO 테오",
        scope="broadcast",
    ),
    "chajwippul": OfficialChannelEntry(
        key="chajwippul",
        channel_id="UChdqwmHLPoL3UJmm9Fw-LsA",
        handle="@youngji_boxmedia",
        channel_name="차린건 쥐뿔도 없지만",
        scope="broadcast",
    ),
    "ddeunddeun": OfficialChannelEntry(
        key="ddeunddeun",
        channel_id="UCDNvRZRgvkBTUkQzFoT_8rA",
        handle="@ddeunddeun",
        channel_name="뜬뜬 DdeunDdeun",
        scope="broadcast",
    ),
    "diggle": OfficialChannelEntry(
        key="diggle",
        channel_id="UCWYzc_p0GgfCepIWDHGFmEg",
        handle="@Diggle",
        channel_name="디글 :Diggle",
        scope="broadcast",
    ),
    "jtbc_voyage": OfficialChannelEntry(
        key="jtbc_voyage",
        channel_id="UCF3UEVPt5zZTlBVJwDG317g",
        handle="@JTBCvoyage",
        channel_name="JTBC Voyage",
        scope="broadcast",
    ),
    "jtbc_entertainment": OfficialChannelEntry(
        key="jtbc_entertainment",
        channel_id="UCFL1sCAksD6_7JIZwwHcwjQ",
        handle="@JTBCentertainment",
        channel_name="JTBC Entertainment",
        scope="broadcast",
    ),
    "kbs_entertain": OfficialChannelEntry(
        key="kbs_entertain",
        channel_id="UCK1sVuXaDvJeNwl9noN5nOA",
        handle="@KBSEnt",
        channel_name="KBS Entertain",
        scope="broadcast",
    ),
    "kbs_world": OfficialChannelEntry(
        key="kbs_world",
        channel_id="UC5BMQOsAB8hKUyHu9KI6yig",
        handle="@kbsworldtv",
        channel_name="KBS WORLD TV",
        scope="broadcast",
    ),
    "mbc_entertainment": OfficialChannelEntry(
        key="mbc_entertainment",
        channel_id="UCiBr0bK06imaMbLc8sAEz0A",
        handle="@MBCentertainment",
        channel_name="MBCentertainment",
        scope="broadcast",
    ),
    "sbs_entertainment": OfficialChannelEntry(
        key="sbs_entertainment",
        channel_id="UCKGhUAK76DX5-596jfPwOpQ",
        handle="@SBSEntertainment",
        channel_name="SBS Entertainment",
        scope="broadcast",
    ),
    "tvn_d_ent": OfficialChannelEntry(
        key="tvn_d_ent",
        channel_id="UCsRIHt5FkbGc6cQtCxt-ufA",
        handle="@tvNDENT",
        channel_name="tvN D ENT",
        scope="broadcast",
    ),
    "tvn_joy": OfficialChannelEntry(
        key="tvn_joy",
        channel_id="UC78PMQprrZTbU0IlMDsYZPw",
        handle="@tvNJoy_official",
        channel_name="tvN Joy",
        scope="broadcast",
    ),
    "kstar_next_door": OfficialChannelEntry(
        key="kstar_next_door",
        channel_id="UCs3uzxOtOa3bZ0WzPXeHveA",
        handle="@thekstarnextdoor",
        channel_name="동네스타K",
        scope="broadcast",
    ),
    "mmtg": OfficialChannelEntry(
        key="mmtg",
        channel_id="UCJDDxyOq0mXmPQOH1lkrtMQ",
        handle="@mmtg",
        channel_name="mmtg",
        scope="broadcast",
    ),
}

SHARED_BROADCAST_CHANNEL_IDS: set[str] = {
    entry.channel_id
    for entry in OFFICIAL_CHANNEL_REGISTRY.values()
    if entry.scope == "broadcast"
}

ALL_OFFICIAL_CHANNEL_IDS: set[str] = {
    entry.channel_id for entry in OFFICIAL_CHANNEL_REGISTRY.values()
}

OFFICIAL_CHANNEL_IDS_BY_GROUP: dict[GroupId, set[str]] = {
    gid: {
        entry.channel_id
        for entry in OFFICIAL_CHANNEL_REGISTRY.values()
        if entry.scope == "broadcast" or gid in entry.group_ids
    }
    for gid in GROUP_ORDER
}


def is_official_channel_for_group(channel_id: str, group_id: GroupId) -> bool:
    return channel_id in OFFICIAL_CHANNEL_IDS_BY_GROUP[group_id]


# ---------------------------------------------------------------------------
# Group & Member Models (Tier 1: data/groups.json)
# ---------------------------------------------------------------------------


class MemberProfile(BaseModel):
    member_id: str = Field(min_length=1)
    name_ko: str = Field(min_length=1)
    name_en: str = Field(min_length=1)
    birth_year: int = Field(ge=1985, le=2015)
    position_ko: str = Field(min_length=1)
    emoji: str = Field(min_length=1)
    representative_color: str = Field(min_length=4)
    nicknames: list[str] = Field(default_factory=list)
    signature_hook_ko: str = Field(min_length=1)

    @model_validator(mode="after")
    def _check_clean(self) -> "MemberProfile":
        assert_no_banned_group(self, f"MemberProfile({self.member_id})")
        return self


class PlatformEcosystemItem(BaseModel):
    platform: PlatformType
    channel_name: str = Field(min_length=1)
    official_url: str = Field(min_length=8)
    usage_guide_ko: str = Field(min_length=1)
    is_paid_dm: bool

    @model_validator(mode="after")
    def _check_clean(self) -> "PlatformEcosystemItem":
        assert_no_banned_group(self, f"PlatformEcosystemItem({self.platform})")
        return self


class GroupMeta(BaseModel):
    group_id: GroupId
    agency_id: AgencyId
    generation: GenerationId
    is_anchor: bool
    debut_date: str
    years_label: str = Field(min_length=1)
    title_ko: str = Field(min_length=1)
    short_title: str = Field(min_length=1)
    title_en: str = Field(min_length=1)
    fandom_name: str = Field(min_length=1)
    lightstick_name: str = Field(min_length=1)
    accent_color: str = Field(min_length=4)
    logo_path: str = Field(min_length=1)
    summary_ko: str = Field(min_length=1)
    members: list[MemberProfile] = Field(min_length=1)
    platform_ecosystem: list[PlatformEcosystemItem] = Field(default_factory=list)
    video_count: int = Field(ge=0)
    era_count: int = Field(ge=0)
    glossary_count: int = Field(ge=0)
    roadmap_step_count: int = Field(ge=0)
    self_variety_series_count: int = Field(ge=0)
    category_counts: dict[VideoCategory, int]

    @field_validator("debut_date")
    @classmethod
    def _check_debut_date(cls, v: str) -> str:
        return validate_iso_date(v, "debut_date")

    @model_validator(mode="after")
    def _validate_group_meta(self) -> "GroupMeta":
        assert_no_banned_group(self, f"GroupMeta({self.group_id})")
        expected_agency = GROUP_AGENCY_MAP[self.group_id]
        if self.agency_id != expected_agency:
            raise ValueError(
                f"{self.group_id}: agency_id must be {expected_agency!r}, got {self.agency_id!r}"
            )
        expected_logo = f"brand/{self.group_id}.png"
        if self.logo_path != expected_logo:
            raise ValueError(
                f"{self.group_id}: logo_path must be {expected_logo!r}, got {self.logo_path!r}"
            )
        expected_anchor = self.group_id in ANCHOR_GROUP_SET
        if self.is_anchor != expected_anchor:
            raise ValueError(
                f"{self.group_id}: is_anchor must be {expected_anchor}, got {self.is_anchor}"
            )
        for cat in VIDEO_CATEGORY_ORDER:
            if cat not in self.category_counts:
                raise ValueError(f"{self.group_id}: missing category_counts key {cat!r}")
        return self


# ---------------------------------------------------------------------------
# Tier-2 Per-Group Catalog, Eras, Roadmap & Glossary Models
# ---------------------------------------------------------------------------


class IdolVideo(BaseModel):
    video_id: str
    group_id: GroupId
    era_id: str = Field(min_length=1)
    category: VideoCategory
    availability: VideoAvailability
    title_ko: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: str
    duration_sec: int = Field(ge=8)
    series_id: Optional[str] = None
    series_title_ko: Optional[str] = None
    episode_index: Optional[int] = Field(default=None, ge=1)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    summary_ko: str = Field(min_length=1)
    stanning_hook_ko: str = Field(min_length=1)
    thumbnail_url: str = Field(min_length=10)
    hq_thumbnail_url: str = Field(min_length=10)
    is_recommended_entry: bool = False

    @field_validator("video_id")
    @classmethod
    def _check_video_id(cls, v: str) -> str:
        return validate_video_id(v, "IdolVideo.video_id")

    @field_validator("published_at")
    @classmethod
    def _check_published_at(cls, v: str) -> str:
        return validate_iso_date(v, "IdolVideo.published_at")

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"IdolVideo.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "IdolVideo":
        assert_no_banned_group(self, f"IdolVideo({self.video_id})")
        return self


class SelfVarietySeries(BaseModel):
    series_id: str = Field(min_length=1)
    group_id: GroupId
    title_ko: str = Field(min_length=1)
    summary_ko: str = Field(min_length=1)
    official_playlist_id: Optional[str] = None
    starter_video_id: str
    episode_video_ids: list[str] = Field(min_length=1)

    @field_validator("starter_video_id")
    @classmethod
    def _check_starter(cls, v: str) -> str:
        return validate_video_id(v, "SelfVarietySeries.starter_video_id")

    @field_validator("episode_video_ids")
    @classmethod
    def _check_episodes(cls, v: list[str]) -> list[str]:
        return [validate_video_id(vid, "SelfVarietySeries.episode_video_ids") for vid in v]

    @model_validator(mode="after")
    def _check_clean(self) -> "SelfVarietySeries":
        assert_no_banned_group(self, f"SelfVarietySeries({self.series_id})")
        return self


class GroupCatalog(BaseModel):
    group_id: GroupId
    videos: list[IdolVideo] = Field(default_factory=list)
    self_variety_series: list[SelfVarietySeries] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_catalog(self) -> "GroupCatalog":
        seen_ids: set[str] = set()
        for vid in self.videos:
            if vid.group_id != self.group_id:
                raise ValueError(
                    f"GroupCatalog({self.group_id}) contains mismatched video group_id={vid.group_id}"
                )
            if vid.video_id in seen_ids:
                raise ValueError(
                    f"Duplicate video_id {vid.video_id!r} in GroupCatalog({self.group_id})"
                )
            seen_ids.add(vid.video_id)
        for ser in self.self_variety_series:
            if ser.group_id != self.group_id:
                raise ValueError(
                    f"GroupCatalog({self.group_id}) contains mismatched series group_id={ser.group_id}"
                )
        return self


class IdolEra(BaseModel):
    era_id: str = Field(min_length=1)
    group_id: GroupId
    title_ko: str = Field(min_length=1)
    title_track: str = Field(min_length=1)
    release_date: str
    era_type: EraType
    concept_summary_ko: str = Field(min_length=1)
    highlight_note_ko: str = Field(min_length=1)
    key_video_ids: list[str] = Field(default_factory=list)

    @field_validator("release_date")
    @classmethod
    def _check_release_date(cls, v: str) -> str:
        return validate_iso_date(v, "IdolEra.release_date")

    @field_validator("key_video_ids")
    @classmethod
    def _check_key_videos(cls, v: list[str]) -> list[str]:
        return [validate_video_id(vid, "IdolEra.key_video_ids") for vid in v]

    @model_validator(mode="after")
    def _check_clean(self) -> "IdolEra":
        assert_no_banned_group(self, f"IdolEra({self.era_id})")
        return self


class RoadmapStep(BaseModel):
    step_number: Literal[1, 2, 3, 4]
    step_key: RoadmapStepKey
    title_ko: str = Field(min_length=1)
    subtitle_ko: str = Field(min_length=1)
    goal_ko: str = Field(min_length=1)
    recommended_video_ids: list[str] = Field(min_length=1)
    tip_ko: str = Field(min_length=1)

    @field_validator("recommended_video_ids")
    @classmethod
    def _check_rec_videos(cls, v: list[str]) -> list[str]:
        return [validate_video_id(vid, "RoadmapStep.recommended_video_ids") for vid in v]

    @model_validator(mode="after")
    def _check_clean(self) -> "RoadmapStep":
        assert_no_banned_group(self, f"RoadmapStep({self.step_number})")
        return self


class ChemistryPair(BaseModel):
    pair_id: str = Field(min_length=1)
    pair_name_ko: str = Field(min_length=1)
    member_ids: list[str] = Field(min_length=2)
    tagline_ko: str = Field(min_length=1)
    description_ko: str = Field(min_length=1)
    highlight_video_id: Optional[str] = None

    @field_validator("highlight_video_id")
    @classmethod
    def _check_highlight_video(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_video_id(v, "ChemistryPair.highlight_video_id")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "ChemistryPair":
        assert_no_banned_group(self, f"ChemistryPair({self.pair_id})")
        return self


class GroupRoadmap(BaseModel):
    group_id: GroupId
    steps: list[RoadmapStep] = Field(min_length=4, max_length=4)
    chemistry_pairs: list[ChemistryPair] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_steps_order(self) -> "GroupRoadmap":
        step_numbers = [s.step_number for s in self.steps]
        if step_numbers != [1, 2, 3, 4]:
            raise ValueError(f"{self.group_id}: Roadmap steps must be ordered [1, 2, 3, 4], got {step_numbers}")
        return self


class GlossaryEntry(BaseModel):
    entry_id: str = Field(min_length=1)
    group_id: GroupId
    category: GlossaryCategory
    term_ko: str = Field(min_length=1)
    reading_or_alias: Optional[str] = None
    meaning_ko: str = Field(min_length=1)
    context_ko: str = Field(min_length=1)
    era_id: Optional[str] = None
    era_title_ko: Optional[str] = None
    featured_members: list[str] = Field(default_factory=list)
    origin_video_id: Optional[str] = None
    origin_timestamp_sec: Optional[int] = Field(default=None, ge=0)

    @field_validator("origin_video_id")
    @classmethod
    def _check_origin_video(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_video_id(v, "GlossaryEntry.origin_video_id")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "GlossaryEntry":
        assert_no_banned_group(self, f"GlossaryEntry({self.entry_id})")
        return self


# ---------------------------------------------------------------------------
# Tier-1 Hub, Atlas, Relationship & Tier-1.5 Search Models
# ---------------------------------------------------------------------------


class HubVideoUnit(BaseModel):
    id: str
    video_id: str
    group_id: GroupId
    agency_id: AgencyId
    generation: GenerationId
    era_id: str
    category: VideoCategory
    availability: VideoAvailability
    title_ko: str
    summary_ko: str = Field(max_length=120)
    stanning_hook_ko: str
    channel_name: str
    published_at: str
    duration_sec: int = Field(ge=8)
    featured_members: list[str] = Field(default_factory=list)
    series_title_ko: Optional[str] = None
    thumbnail_url: str
    hq_thumbnail_url: str
    is_recommended_entry: bool = False
    rank_reason_ko: Optional[str] = None

    @field_validator("id", "video_id")
    @classmethod
    def _check_vid(cls, v: str, info: Any) -> str:
        return validate_video_id(v, f"HubVideoUnit.{info.field_name}")

    @field_validator("published_at")
    @classmethod
    def _check_pub(cls, v: str) -> str:
        return validate_iso_date(v, "HubVideoUnit.published_at")

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"HubVideoUnit.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_invariants(self) -> "HubVideoUnit":
        if self.id != self.video_id:
            raise ValueError(f"HubVideoUnit.id ({self.id!r}) must equal video_id ({self.video_id!r})")
        assert_no_banned_group(self, f"HubVideoUnit({self.video_id})")
        return self


class HubThemedRail(BaseModel):
    rail_id: str = Field(min_length=1)
    title_ko: str = Field(min_length=1)
    subtitle_ko: str = Field(min_length=1)
    category_filter: Optional[VideoCategory] = None
    group_filter: Optional[GroupId] = None
    items: list[HubVideoUnit] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_clean(self) -> "HubThemedRail":
        assert_no_banned_group(self, f"HubThemedRail({self.rail_id})")
        return self


class GenerationYearCell(BaseModel):
    year: int = Field(ge=2008, le=2027)
    group_id: GroupId
    generation: GenerationId
    video_count: int = Field(ge=0)
    era_count: int = Field(ge=0)
    category_counts: dict[VideoCategory, int]

    @model_validator(mode="after")
    def _check_sparse(self) -> "GenerationYearCell":
        if self.video_count == 0 and self.era_count == 0:
            raise ValueError(
                f"GenerationYearCell must be sparse (video_count > 0 or era_count > 0) for {self.group_id} {self.year}"
            )
        return self


class GroupDnaAxis(BaseModel):
    axis_id: VideoCategory
    label_ko: str = Field(min_length=1)
    score: float = Field(ge=0.0, le=100.0)
    count: int = Field(ge=0)


class GroupDnaProfile(BaseModel):
    group_id: GroupId
    axes: list[GroupDnaAxis] = Field(min_length=8, max_length=8)
    representative_video_id: str

    @field_validator("representative_video_id")
    @classmethod
    def _check_rep_vid(cls, v: str) -> str:
        return validate_video_id(v, "GroupDnaProfile.representative_video_id")


class HubAtlasOverview(BaseModel):
    generation_year_matrix: list[GenerationYearCell] = Field(default_factory=list)
    group_dna_profiles: list[GroupDnaProfile] = Field(default_factory=list)
    contact_sheet: list[HubVideoUnit] = Field(default_factory=list)


class HubIndex(BaseModel):
    generated_at: str
    categories: list[CategoryMeta] = Field(min_length=8, max_length=8)
    hero_candidates: list[HubVideoUnit] = Field(default_factory=list)
    top10_pool: list[HubVideoUnit] = Field(default_factory=list)
    themed_rails: list[HubThemedRail] = Field(default_factory=list)
    random_pool: list[HubVideoUnit] = Field(default_factory=list)
    atlas_overview: HubAtlasOverview


class AgencyMeta(BaseModel):
    agency_id: AgencyId
    title_ko: str = Field(min_length=1)
    short_title: str = Field(min_length=1)
    accent_color: str = Field(min_length=4)
    group_ids: list[GroupId] = Field(min_length=1)
    meaning_ko: str = Field(min_length=1)
    core_dna: str = Field(min_length=1)
    signature_traits: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_clean(self) -> "AgencyMeta":
        assert_no_banned_group(self, f"AgencyMeta({self.agency_id})")
        return self


class BridgeVideoRef(BaseModel):
    group_id: GroupId
    video_id: str
    title_ko: str = Field(min_length=1)
    role_ko: str = Field(min_length=1)

    @field_validator("video_id")
    @classmethod
    def _check_vid(cls, v: str) -> str:
        return validate_video_id(v, "BridgeVideoRef.video_id")

    @model_validator(mode="after")
    def _check_clean(self) -> "BridgeVideoRef":
        assert_no_banned_group(self, f"BridgeVideoRef({self.video_id})")
        return self


class GroupRelationship(BaseModel):
    id: str = Field(min_length=1)
    source_group_id: GroupId
    target_group_id: GroupId
    relationship_type: RelationshipType
    label_ko: str = Field(min_length=1)
    bidirectional: bool
    strength: int = Field(ge=1, le=10)
    title_ko: str = Field(min_length=1)
    meaning_ko: str = Field(min_length=1)
    shared_context: list[str] = Field(default_factory=list)
    bridge_videos: list[BridgeVideoRef] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_clean(self) -> "GroupRelationship":
        assert_no_banned_group(self, f"GroupRelationship({self.id})")
        return self


class RelationshipCatalog(BaseModel):
    generated_at: str
    agencies: list[AgencyMeta] = Field(min_length=5, max_length=5)
    relationships: list[GroupRelationship] = Field(default_factory=list)


class SearchIndexEntry(BaseModel):
    id: str
    kind: Literal["video"] = "video"
    group_id: GroupId
    agency_id: AgencyId
    generation: GenerationId
    era_id: str
    category: VideoCategory
    availability: VideoAvailability
    title_ko: str
    channel_name: str
    summary_ko: str
    published_at: str
    duration_sec: int = Field(ge=8)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    series_title_ko: Optional[str] = None
    thumbnail_url: str
    hq_thumbnail_url: str
    glossary_terms: list[str] = Field(default_factory=list)

    @field_validator("id")
    @classmethod
    def _check_id(cls, v: str) -> str:
        return validate_video_id(v, "SearchIndexEntry.id")

    @field_validator("published_at")
    @classmethod
    def _check_pub(cls, v: str) -> str:
        return validate_iso_date(v, "SearchIndexEntry.published_at")

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"SearchIndexEntry.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "SearchIndexEntry":
        assert_no_banned_group(self, f"SearchIndexEntry({self.id})")
        return self


class ArchiveVideoItem(BaseModel):
    video_id: str
    group_id: GroupId
    era_id: Optional[str] = None
    category: VideoCategory
    title_ko: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: Optional[str] = None
    duration_sec: int = Field(default=0, ge=0)
    view_count: Optional[int] = Field(default=None, ge=0)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    is_short: bool = False
    thumbnail_url: str = Field(min_length=10)
    hq_thumbnail_url: str = Field(min_length=10)

    @field_validator("video_id")
    @classmethod
    def _check_video_id(cls, v: str) -> str:
        return validate_video_id(v, "ArchiveVideoItem.video_id")

    @field_validator("published_at")
    @classmethod
    def _check_published_at(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_iso_date(v, "ArchiveVideoItem.published_at")
        return v

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"ArchiveVideoItem.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "ArchiveVideoItem":
        assert_no_banned_group(self, f"ArchiveVideoItem({self.video_id})")
        return self


class GroupArchive(BaseModel):
    group_id: GroupId
    total_count: int = Field(ge=0)
    category_counts: dict[VideoCategory, int]
    items: list[ArchiveVideoItem] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_archive(self) -> "GroupArchive":
        if self.total_count != len(self.items):
            raise ValueError(
                f"GroupArchive({self.group_id}): total_count ({self.total_count}) != len(items) ({len(self.items)})"
            )
        seen_ids: set[str] = set()
        for item in self.items:
            if item.group_id != self.group_id:
                raise ValueError(
                    f"GroupArchive({self.group_id}) contains mismatched item group_id={item.group_id}"
                )
            if item.video_id in seen_ids:
                raise ValueError(
                    f"Duplicate video_id {item.video_id!r} in GroupArchive({self.group_id})"
                )
            seen_ids.add(item.video_id)
        return self


# ---------------------------------------------------------------------------
# Thumbnail Probe & Coverage Report Models
# ---------------------------------------------------------------------------


class ThumbnailProbeStats(BaseModel):
    verified_live_count: int = Field(default=0, ge=0)
    optimistic_fallback_count: int = Field(default=0, ge=0, le=0)
    maxres_count: int = Field(default=0, ge=0)
    sd_count: int = Field(default=0, ge=0)
    hq_count: int = Field(default=0, ge=0)
    mq_count: int = Field(default=0, ge=0, le=0)
    rejected_count: int = Field(default=0, ge=0)


class CoverageReport(BaseModel):
    group_id: GroupId
    generated_at: str
    total_videos: int = Field(ge=0)
    playable_videos: int = Field(ge=0)
    era_count: int = Field(ge=0)
    glossary_count: int = Field(ge=0)
    roadmap_step_count: int = Field(ge=0)
    self_variety_series_count: int = Field(ge=0)
    category_counts: dict[VideoCategory, int]
    thumbnail_probe_stats: ThumbnailProbeStats
    archive_video_count: int = Field(default=0, ge=0)


class UnifiedCoverageReport(BaseModel):
    generated_at: str
    total_groups: int = Field(ge=1)
    total_videos: int = Field(ge=0)
    total_eras: int = Field(ge=0)
    total_glossary_entries: int = Field(ge=0)
    groups: dict[GroupId, CoverageReport]
    overall_thumbnail_probe: ThumbnailProbeStats
    total_archive_videos: int = Field(default=0, ge=0)
