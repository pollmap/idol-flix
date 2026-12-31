from __future__ import annotations

import re
from datetime import date
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

GroupId = Literal["kiiikiii", "illit", "ive", "izone"]

ACTIVE_GROUP_IDS: tuple[GroupId, ...] = ("kiiikiii", "illit", "ive", "izone")
GROUP_ORDER: tuple[GroupId, ...] = ACTIVE_GROUP_IDS

ANCHOR_GROUPS: tuple[GroupId, ...] = ACTIVE_GROUP_IDS
ANCHOR_GROUP_SET: frozenset[GroupId] = frozenset(ANCHOR_GROUPS)

AgencyId = Literal["starship", "hybe", "yg_premier"]

AGENCY_ORDER: tuple[AgencyId, ...] = ("starship", "hybe", "yg_premier")

GROUP_AGENCY_MAP: dict[GroupId, AgencyId] = {
    "kiiikiii": "starship",
    "illit": "hybe",
    "ive": "starship",
    "izone": "yg_premier",
}

GenerationId = Literal["4th", "5th"]

GROUP_GENERATION_MAP: dict[GroupId, GenerationId] = {
    "kiiikiii": "5th",
    "illit": "5th",
    "ive": "4th",
    "izone": "4th",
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

ProgramTag = Literal[
    "리무진서비스",
    "딩고",
    "잇츠라이브",
    "STUDIO CHOOM",
    "자체 예능",
    "인기가요",
    "뮤직뱅크",
    "쇼! 음악중심",
    "엠카운트다운",
    "쇼츠",
    "예능 · 비하인드",
    "공식 채널",
]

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
    "japan_release",
]

EraRegion = Literal["kr", "jp", "global"]

RoadmapStepKey = Literal[
    "open_door",
    "self_variety",
    "live_stage",
    "deep_dive",
]

FancamType = Literal["직캠", "페이스캠", "입덕직캠", "원테이크", "풀캠"]

BroadcastShow = Literal[
    "인기가요",
    "뮤직뱅크",
    "쇼! 음악중심",
    "엠카운트다운",
    "STUDIO CHOOM",
    "기타",
]

PhotoKind = Literal["member", "group", "album", "lightstick"]

SearchEntryKind = Literal["video", "fancam", "member", "era", "photo", "term"]

YOUTUBE_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BANNED_GROUP_RE = re.compile(r"rescene|리센느", re.IGNORECASE)
LECTURING_COPY_RE = re.compile(
    r"입덕|입문|정주행|권장|맛보기|어디에\s*뭐가\s*있나요|읽는\s*법|"
    r"시작해\s*보세요|확인해\s*보세요|느껴\s*보세요|들어\s*보세요|만나\s*보세요|찾아\s*보세요",
    re.IGNORECASE,
)


def assert_no_banned_group(value: Any, context: str = "") -> Any:
    """Reject any occurrence of excluded group names (RESCENE / 리센느) recursively."""
    if isinstance(value, str):
        if BANNED_GROUP_RE.search(value):
            where = f" in {context}" if context else ""
            raise ValueError(
                f"Forbidden excluded group reference (rescene/리센느){where}: {value!r}"
            )
        return value
    if isinstance(value, BaseModel):
        for field_name in type(value).model_fields:
            assert_no_banned_group(
                getattr(value, field_name),
                f"{context}.{field_name}" if context else field_name,
            )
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


def assert_no_lecturing_copy(value: Any, context: str = "") -> Any:
    """Reject lecturing/meta onboarding copy while permitting official M2 '입덕직캠'."""
    if isinstance(value, str):
        scrubbed = value.replace("입덕직캠", "")
        if LECTURING_COPY_RE.search(scrubbed):
            where = f" in {context}" if context else ""
            raise ValueError(f"Forbidden lecturing/meta copy{where}: {value!r}")
        return value
    if isinstance(value, BaseModel):
        for field_name in type(value).model_fields:
            assert_no_lecturing_copy(
                getattr(value, field_name),
                f"{context}.{field_name}" if context else field_name,
            )
        return value
    if isinstance(value, dict):
        for k, v in value.items():
            assert_no_lecturing_copy(k, f"{context}[key]")
            assert_no_lecturing_copy(v, f"{context}[{k!r}]")
        return value
    if isinstance(value, (list, tuple, set)):
        for idx, item in enumerate(value):
            assert_no_lecturing_copy(item, f"{context}[{idx}]")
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
        assert_no_lecturing_copy(self, f"CategoryMeta({self.id})")
        return self


CATEGORY_META_LIST: list[CategoryMeta] = [
    CategoryMeta(
        id="self_variety",
        label_ko="자체 예능 · 자컨",
        short_ko="자컨",
        color="#E5E5EA",
        description_ko="키키팡팡, SUPER ILLIT 등 그룹 공식 자체 예능 시리즈.",
    ),
    CategoryMeta(
        id="mv_concept",
        label_ko="MV · 트레일러 · 콘셉트",
        short_ko="MV·콘셉트",
        color="#D4D4D8",
        description_ko="타이틀곡 공식 뮤직비디오와 컴백 브랜드 필름·트랙 필름.",
    ),
    CategoryMeta(
        id="stage_perf",
        label_ko="무대 · 직캠 · 퍼포먼스",
        short_ko="무대·퍼포",
        color="#CBD5E1",
        description_ko="음악방송 무대, 직캠, STUDIO CHOOM, 안무 연습 영상.",
    ),
    CategoryMeta(
        id="live_vocal",
        label_ko="라이브 보컬 · 밴드 · 앵콜",
        short_ko="라이브·보컬",
        color="#A1A1AA",
        description_ko="딩고, it's Live 밴드 라이브, 리무진서비스, 음방 1위 앵콜 라이브.",
    ),
    CategoryMeta(
        id="guest_variety",
        label_ko="예능 · 웹예능 출연",
        short_ko="예능 출연",
        color="#94A3B8",
        description_ko="살롱드립, 동네스타K, 놀라운 토요일 등 방송·웹예능 출연분.",
    ),
    CategoryMeta(
        id="behind_live",
        label_ko="비하인드 · 브이로그 · 라이브",
        short_ko="비하인드",
        color="#71717A",
        description_ko="녹음실·뮤비·음방 비하인드, 멤버 브이로그, 공식 라이브 기록.",
    ),
    CategoryMeta(
        id="meme_viral",
        label_ko="화제 클립 · 레전드 모먼트",
        short_ko="화제 클립",
        color="#D1D5DB",
        description_ko="팬덤과 대중 사이에서 화제가 된 어록·예능·무대 클립.",
    ),
    CategoryMeta(
        id="shorts_challenge",
        label_ko="쇼츠 · 챌린지",
        short_ko="쇼츠·챌린지",
        color="#E4E4E7",
        description_ko="컴백 포인트 안무 챌린지, 멤버 케미 숏폼, 합동 댄스 챌린지.",
    ),
]


# ---------------------------------------------------------------------------
# Verified Official YouTube Channel Registry (KiiiKiii & ILLIT Flagship)
# ---------------------------------------------------------------------------


class OfficialChannelEntry(BaseModel):
    key: str
    channel_id: str
    handle: str
    channel_name: str
    scope: Literal["group", "agency", "broadcast"]
    group_ids: tuple[GroupId, ...] = ()


OFFICIAL_CHANNEL_REGISTRY: dict[str, OfficialChannelEntry] = {
    # --- Flagship Group Official Channels ---
    "kiiikiii": OfficialChannelEntry(
        key="kiiikiii",
        channel_id="UCaHwGJXFb28TekZMf7iFg5Q",
        handle="@KiiiKiii_starship",
        channel_name="KiiiKiii",
        scope="group",
        group_ids=("kiiikiii",),
    ),
    "illit": OfficialChannelEntry(
        key="illit",
        channel_id="UCEpFoWeCMCo5z3EvWaz6hQQ",
        handle="@ILLIT_official",
        channel_name="ILLIT",
        scope="group",
        group_ids=("illit",),
    ),
    "ive": OfficialChannelEntry(
        key="ive",
        channel_id="UC-Fnix71vRP64WXeo0ikd0Q",
        handle="@IVEstarship",
        channel_name="IVE",
        scope="group",
        group_ids=("ive",),
    ),
    "izone": OfficialChannelEntry(
        key="izone",
        channel_id="UCe_oTYByLWQYCUmgmOMU_xw",
        handle="@officialIZONE",
        channel_name="official IZ*ONE",
        scope="group",
        group_ids=("izone",),
    ),
    # --- Agency & Label Official Channels ---
    "starship": OfficialChannelEntry(
        key="starship",
        channel_id="UCYDmx2Sfpnaxg488yBpZIGg",
        handle="@STARSHIP_official",
        channel_name="STARSHIP",
        scope="agency",
        group_ids=("kiiikiii", "ive"),
    ),
    "hybe_labels": OfficialChannelEntry(
        key="hybe_labels",
        channel_id="UC3IZKseVpdzPSBaWxBxundA",
        handle="@HYBELABELS",
        channel_name="HYBE LABELS",
        scope="agency",
        group_ids=("illit",),
    ),
    "stone_music": OfficialChannelEntry(
        key="stone_music",
        channel_id="UC_pwIXKXNm5KGhdEVzmY60A",
        handle="@officialstonemusic",
        channel_name="STONE MUSIC",
        scope="agency",
        group_ids=("izone",),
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
# Group & Member Models (Tier 1: data/groups.json & Tier 2: members.json)
# ---------------------------------------------------------------------------


class MemberProfile(BaseModel):
    member_id: str = Field(min_length=1)
    name_ko: str = Field(min_length=1)
    name_en: str = Field(min_length=1)
    birth_year: int = Field(ge=1995, le=2015)
    position_ko: str = Field(min_length=1)
    representative_color: str = Field(min_length=4)
    nicknames: list[str] = Field(default_factory=list)
    signature_hook_ko: str = Field(min_length=1)
    portrait_path: str = Field(min_length=1)
    hero_photo_path: str = Field(min_length=1)
    real_photo_count: int = Field(default=0, ge=0)
    solo_photo_count: int = Field(default=0, ge=0)
    fancam_count: int = Field(default=0, ge=0)
    cross_group_link: Optional[dict[str, str]] = None

    @model_validator(mode="after")
    def _check_clean(self) -> "MemberProfile":
        assert_no_banned_group(self, f"MemberProfile({self.member_id})")
        assert_no_lecturing_copy(self, f"MemberProfile({self.member_id})")
        return self


class MemberSoloHighlight(BaseModel):
    title_ko: str = Field(min_length=1)
    video_id: str
    category: str = Field(min_length=1)
    note_ko: str = Field(min_length=1)

    @field_validator("video_id")
    @classmethod
    def _check_vid(cls, v: str) -> str:
        return validate_video_id(v, "MemberSoloHighlight.video_id")


class MemberCareerMilestone(BaseModel):
    date: str = Field(min_length=4)
    title_ko: str = Field(min_length=1)
    note_ko: str = Field(min_length=1)


class MemberSourceRef(BaseModel):
    label: str = Field(min_length=1)
    url: str = Field(min_length=8)


class MemberDetailProfile(BaseModel):
    member_id: str = Field(min_length=1)
    group_id: GroupId
    name_ko: str = Field(min_length=1)
    name_en: str = Field(min_length=1)
    full_name_ko: str = Field(min_length=1)
    full_name_hanja: Optional[str] = None
    birth_date: str
    birth_year: int = Field(ge=1995, le=2015)
    birth_place: str = Field(min_length=1)
    nationality: str = Field(min_length=1)
    height_cm: Optional[float] = Field(default=None, ge=140, le=200)
    blood_type: Optional[str] = None
    mbti: Optional[str] = None
    position_ko: str = Field(min_length=1)
    education: Optional[str] = None
    agency_role_note: Optional[str] = None
    portrait_path: str = Field(min_length=1)
    hero_photo_path: str = Field(min_length=1)
    real_photo_count: int = Field(default=0, ge=0)
    solo_photo_count: int = Field(default=0, ge=0)
    fancam_count: int = Field(default=0, ge=0)
    cross_group_link: Optional[dict[str, str]] = None
    nicknames: list[str] = Field(default_factory=list)
    signature_hook_ko: str = Field(min_length=1)
    vocal_performance_note_ko: str = Field(min_length=1)
    variety_character_note_ko: str = Field(min_length=1)
    solo_highlights: list[MemberSoloHighlight] = Field(default_factory=list)
    career_milestones: list[MemberCareerMilestone] = Field(default_factory=list)
    sources: list[MemberSourceRef] = Field(min_length=1)

    @field_validator("birth_date")
    @classmethod
    def _check_birth_date(cls, v: str) -> str:
        return validate_iso_date(v, "MemberDetailProfile.birth_date")

    @model_validator(mode="after")
    def _check_clean(self) -> "MemberDetailProfile":
        assert_no_banned_group(self, f"MemberDetailProfile({self.member_id})")
        assert_no_lecturing_copy(self, f"MemberDetailProfile({self.member_id})")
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
        assert_no_lecturing_copy(self, f"PlatformEcosystemItem({self.platform})")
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
    hero_photo_path: str = Field(min_length=1)
    latest_era_id: str = Field(min_length=1)
    summary_ko: str = Field(min_length=1)
    members: list[MemberProfile] = Field(min_length=5, max_length=12)
    platform_ecosystem: list[PlatformEcosystemItem] = Field(default_factory=list)
    video_count: int = Field(ge=0)
    archive_video_count: int = Field(default=0, ge=0)
    fancam_count: int = Field(default=0, ge=0)
    photo_count: int = Field(default=0, ge=0)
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
        assert_no_lecturing_copy(self, f"GroupMeta({self.group_id})")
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
        for cat in VIDEO_CATEGORY_ORDER:
            if cat not in self.category_counts:
                raise ValueError(f"{self.group_id}: missing category_counts key {cat!r}")
        return self


# ---------------------------------------------------------------------------
# Tier-2 Per-Group Catalog, Eras, Roadmap, Glossary, Fancams, Photos, LiveFeed
# ---------------------------------------------------------------------------


class IdolVideo(BaseModel):
    video_id: str
    group_id: GroupId
    era_id: str = Field(min_length=1)
    category: VideoCategory
    program_tag: ProgramTag
    availability: VideoAvailability
    title_ko: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: str
    duration_sec: int = Field(ge=8)
    view_count: Optional[int] = Field(default=None, ge=0)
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
        assert_no_lecturing_copy(
            [self.summary_ko, self.stanning_hook_ko, self.tags],
            f"IdolVideo({self.video_id})",
        )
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
        assert_no_lecturing_copy(self, f"SelfVarietySeries({self.series_id})")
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
    region: EraRegion = "kr"
    cover_path: str = Field(min_length=1)
    tracks: list[str] = Field(min_length=1)
    concept_summary_ko: str = Field(min_length=1)
    highlight_note_ko: str = Field(min_length=1)
    key_video_ids: list[str] = Field(default_factory=list)
    music_show_wins_count: int = Field(default=0, ge=0)
    encore_video_id: Optional[str] = None
    fanchant_video_id: Optional[str] = None
    special_stage_video_ids: list[str] = Field(default_factory=list)
    milestone_badges_ko: list[str] = Field(default_factory=list)
    real_photo_count: int = Field(default=0, ge=0)

    @field_validator("release_date")
    @classmethod
    def _check_release_date(cls, v: str) -> str:
        return validate_iso_date(v, "IdolEra.release_date")

    @field_validator("key_video_ids", "special_stage_video_ids")
    @classmethod
    def _check_key_videos(cls, v: list[str], info: Any) -> list[str]:
        return [validate_video_id(vid, f"IdolEra.{info.field_name}") for vid in v]

    @field_validator("encore_video_id", "fanchant_video_id")
    @classmethod
    def _check_optional_video_id(cls, v: Optional[str], info: Any) -> Optional[str]:
        if v is not None:
            return validate_video_id(v, f"IdolEra.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "IdolEra":
        assert_no_banned_group(self, f"IdolEra({self.era_id})")
        assert_no_lecturing_copy(self, f"IdolEra({self.era_id})")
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
        assert_no_lecturing_copy(self, f"RoadmapStep({self.step_number})")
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
        assert_no_lecturing_copy(self, f"ChemistryPair({self.pair_id})")
        return self


class GroupRoadmap(BaseModel):
    group_id: GroupId
    steps: list[RoadmapStep] = Field(min_length=4, max_length=4)
    chemistry_pairs: list[ChemistryPair] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_steps_order(self) -> "GroupRoadmap":
        step_numbers = [s.step_number for s in self.steps]
        if step_numbers != [1, 2, 3, 4]:
            raise ValueError(
                f"{self.group_id}: Roadmap steps must be ordered [1, 2, 3, 4], got {step_numbers}"
            )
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
    photo_id: Optional[str] = None
    photo_path: Optional[str] = None

    @field_validator("origin_video_id")
    @classmethod
    def _check_origin_video(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_video_id(v, "GlossaryEntry.origin_video_id")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "GlossaryEntry":
        assert_no_banned_group(self, f"GlossaryEntry({self.entry_id})")
        assert_no_lecturing_copy(self, f"GlossaryEntry({self.entry_id})")
        return self


class FancamItem(BaseModel):
    video_id: str
    group_id: GroupId
    member_id: str = Field(min_length=1)
    member_name_ko: str = Field(min_length=1)
    fancam_type: FancamType
    broadcast_show: BroadcastShow
    program_tag: ProgramTag
    song_title: str = Field(min_length=1)
    era_id: Optional[str] = None
    title_ko: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: Optional[str] = None
    duration_sec: int = Field(default=0, ge=0)
    view_count: Optional[int] = Field(default=None, ge=0)
    thumbnail_url: str = Field(min_length=10)
    hq_thumbnail_url: str = Field(min_length=10)

    @field_validator("video_id")
    @classmethod
    def _check_video_id(cls, v: str) -> str:
        return validate_video_id(v, "FancamItem.video_id")

    @field_validator("published_at")
    @classmethod
    def _check_published_at(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_iso_date(v, "FancamItem.published_at")
        return v

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"FancamItem.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "FancamItem":
        assert_no_banned_group(self, f"FancamItem({self.video_id})")
        return self


class GroupFancams(BaseModel):
    group_id: GroupId
    total_count: int = Field(ge=0)
    items: list[FancamItem] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_counts(self) -> "GroupFancams":
        if self.total_count != len(self.items):
            raise ValueError(
                f"GroupFancams({self.group_id}): total_count ({self.total_count}) != len(items) ({len(self.items)})"
            )
        seen: set[str] = set()
        for item in self.items:
            if item.group_id != self.group_id:
                raise ValueError(f"Mismatched group_id {item.group_id} in GroupFancams({self.group_id})")
            if item.video_id in seen:
                raise ValueError(f"Duplicate video_id {item.video_id} in GroupFancams({self.group_id})")
            seen.add(item.video_id)
        return self


class PhotoItem(BaseModel):
    photo_id: str = Field(min_length=1)
    group_id: GroupId
    kind: PhotoKind
    member_ids: list[str] = Field(default_factory=list)
    era_id: Optional[str] = None
    title_ko: str = Field(min_length=1)
    caption_ko: str = Field(min_length=1)
    date_label: str = Field(min_length=4)
    width: int = Field(ge=200)
    height: int = Field(ge=200)
    src: str = Field(min_length=5)
    thumb_src: str = Field(min_length=5)
    download_filename: str = Field(min_length=5)
    source_name: str = Field(min_length=1)
    source_url: str = Field(min_length=8)
    license: str = Field(min_length=1)

    @model_validator(mode="after")
    def _check_clean(self) -> "PhotoItem":
        assert_no_banned_group(self, f"PhotoItem({self.photo_id})")
        assert_no_lecturing_copy(
            [self.title_ko, self.caption_ko],
            f"PhotoItem({self.photo_id})",
        )
        return self


class GroupPhotos(BaseModel):
    group_id: GroupId
    total_count: int = Field(ge=0)
    items: list[PhotoItem] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_photos(self) -> "GroupPhotos":
        if self.total_count != len(self.items):
            raise ValueError(
                f"GroupPhotos({self.group_id}): total_count ({self.total_count}) != len(items) ({len(self.items)})"
            )
        seen: set[str] = set()
        for item in self.items:
            if item.group_id != self.group_id:
                raise ValueError(f"Mismatched group_id {item.group_id} in GroupPhotos({self.group_id})")
            if item.photo_id in seen:
                raise ValueError(f"Duplicate photo_id {item.photo_id} in GroupPhotos({self.group_id})")
            seen.add(item.photo_id)
        return self


class LiveFeedItem(BaseModel):
    video_id: str
    group_id: GroupId
    era_id: Optional[str] = None
    category: VideoCategory
    program_tag: ProgramTag
    title_ko: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    published_at: str
    duration_sec: int = Field(default=0, ge=0)
    view_count: Optional[int] = Field(default=None, ge=0)
    views_per_day: Optional[float] = Field(default=None, ge=0.0)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    is_short: bool = False
    thumbnail_url: str = Field(min_length=10)
    hq_thumbnail_url: str = Field(min_length=10)

    @field_validator("video_id")
    @classmethod
    def _check_video_id(cls, v: str) -> str:
        return validate_video_id(v, "LiveFeedItem.video_id")

    @field_validator("published_at")
    @classmethod
    def _check_published_at(cls, v: str) -> str:
        return validate_iso_date(v, "LiveFeedItem.published_at")

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: str, info: Any) -> str:
        reject_mqdefault_url(v, f"LiveFeedItem.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "LiveFeedItem":
        assert_no_banned_group(self, f"LiveFeedItem({self.video_id})")
        return self


class TrendingKeyword(BaseModel):
    keyword: str = Field(min_length=1)
    count: int = Field(ge=1)
    kind: Literal["era", "member", "program", "topic"]
    sample_video_ids: list[str] = Field(default_factory=list)


class GroupLiveFeed(BaseModel):
    group_id: GroupId
    synced_at: str
    latest_uploads: list[LiveFeedItem] = Field(default_factory=list)
    trending_velocity: list[LiveFeedItem] = Field(default_factory=list)
    top_viewed: list[LiveFeedItem] = Field(default_factory=list)
    trending_keywords: list[TrendingKeyword] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_unique_keywords(self) -> "GroupLiveFeed":
        seen: set[str] = set()
        for kw in self.trending_keywords:
            norm = kw.keyword.strip().lower()
            if norm in seen:
                raise ValueError(f"Duplicate trending_keyword {kw.keyword!r} in GroupLiveFeed({self.group_id})")
            seen.add(norm)
        return self


class SyncMeta(BaseModel):
    synced_at: str
    synced_at_kst: str
    groups: list[GroupId]
    total_videos: int = Field(ge=0)
    total_fancams: int = Field(ge=0)
    total_photos: int = Field(ge=0)


# ---------------------------------------------------------------------------
# Tier-1 Hub & Compact 2-Group Search Models
# ---------------------------------------------------------------------------


class HubVideoUnit(BaseModel):
    id: str
    video_id: str
    group_id: GroupId
    agency_id: AgencyId
    generation: GenerationId
    era_id: str
    category: VideoCategory
    program_tag: ProgramTag
    availability: VideoAvailability
    title_ko: str
    summary_ko: str = Field(max_length=140)
    stanning_hook_ko: str
    channel_name: str
    published_at: str
    duration_sec: int = Field(ge=8)
    view_count: Optional[int] = Field(default=None, ge=0)
    featured_members: list[str] = Field(default_factory=list)
    series_title_ko: Optional[str] = None
    thumbnail_url: str
    hq_thumbnail_url: str
    is_recommended_entry: bool = False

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
            raise ValueError(
                f"HubVideoUnit.id ({self.id!r}) must equal video_id ({self.video_id!r})"
            )
        assert_no_banned_group(self, f"HubVideoUnit({self.video_id})")
        assert_no_lecturing_copy(
            [self.summary_ko, self.stanning_hook_ko],
            f"HubVideoUnit({self.video_id})",
        )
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
        assert_no_lecturing_copy(self, f"HubThemedRail({self.rail_id})")
        return self


class HubIndex(BaseModel):
    generated_at: str
    categories: list[CategoryMeta] = Field(min_length=8, max_length=8)
    hero_candidates: list[HubVideoUnit] = Field(default_factory=list)
    latest_uploads: list[LiveFeedItem] = Field(default_factory=list)
    trending_velocity: list[LiveFeedItem] = Field(default_factory=list)
    featured_photos: list[PhotoItem] = Field(default_factory=list)
    themed_rails: list[HubThemedRail] = Field(default_factory=list)


class SearchIndexEntry(BaseModel):
    id: str = Field(min_length=1)
    kind: SearchEntryKind
    group_id: GroupId
    title_ko: str = Field(min_length=1)
    subtitle_ko: Optional[str] = None
    era_id: Optional[str] = None
    category: Optional[VideoCategory] = None
    program_tag: Optional[ProgramTag] = None
    member_id: Optional[str] = None
    video_id: Optional[str] = None
    photo_id: Optional[str] = None
    channel_name: Optional[str] = None
    published_at: Optional[str] = None
    duration_sec: Optional[int] = Field(default=None, ge=0)
    view_count: Optional[int] = Field(default=None, ge=0)
    featured_members: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    thumbnail_url: Optional[str] = None
    hq_thumbnail_url: Optional[str] = None
    route_hash: Optional[str] = None

    @field_validator("thumbnail_url", "hq_thumbnail_url")
    @classmethod
    def _check_thumbs(cls, v: Optional[str], info: Any) -> Optional[str]:
        reject_mqdefault_url(v, f"SearchIndexEntry.{info.field_name}")
        return v

    @model_validator(mode="after")
    def _check_clean(self) -> "SearchIndexEntry":
        assert_no_banned_group(self, f"SearchIndexEntry({self.id})")
        assert_no_lecturing_copy(
            [self.subtitle_ko, self.tags],
            f"SearchIndexEntry({self.id})",
        )
        return self


class ArchiveVideoItem(BaseModel):
    video_id: str
    group_id: GroupId
    era_id: Optional[str] = None
    category: VideoCategory
    program_tag: ProgramTag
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
    fancam_count: int = Field(default=0, ge=0)
    photo_count: int = Field(default=0, ge=0)
