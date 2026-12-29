"""
Shared photo classification, strict member attribution, homonym rejection, and QA validation
module for all 4 IDOL ARCHIVE groups (kiiikiii, illit, ive, izone).

Used by both `pipeline/harvest_real_photos_5th.py` and `pipeline/harvest_real_photos_4th.py`
as well as `pipeline/enrich_photo_popularity.py` and pipeline QA tests.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Literal, Optional

from pipeline.models import BANNED_GROUP_RE

PhotoType = Literal[
    "official_concept",
    "editorial_magazine",
    "event_press",
    "stage_photo",
    "album_goods",
    "video_still",
]

ShotScope = Literal["solo", "unit", "group"]
PhotoAspect = Literal["portrait", "landscape", "square"]
LegacyCategory = Literal[
    "official_concept",
    "editorial_press",
    "stage_fancam",
    "behind_daily",
    "album_goods",
]

PHOTO_TYPE_ORDER: tuple[PhotoType, ...] = (
    "official_concept",
    "editorial_magazine",
    "event_press",
    "stage_photo",
    "album_goods",
    "video_still",
)
REAL_PHOTO_TYPES: frozenset[str] = frozenset(
    {"official_concept", "editorial_magazine", "event_press", "stage_photo", "album_goods"}
)
SHOT_SCOPE_ORDER: tuple[ShotScope, ...] = ("solo", "unit", "group")
LEGACY_CATEGORY_ORDER: tuple[LegacyCategory, ...] = (
    "official_concept",
    "editorial_press",
    "stage_fancam",
    "behind_daily",
    "album_goods",
)

_KST = timezone(timedelta(hours=9))

GROUP_MEMBERS: dict[str, tuple[str, ...]] = {
    "kiiikiii": ("jiyu", "leesol", "sui", "haum", "kya"),
    "illit": ("yunah", "minju", "moka", "wonhee", "iroha"),
    "ive": ("yujin", "gaeul", "rei", "wonyoung", "liz", "leeseo"),
    "izone": (
        "izone_eunbi",
        "izone_sakura",
        "izone_hyewon",
        "izone_yena",
        "izone_chaeyeon",
        "izone_chaewon",
        "izone_minju",
        "izone_nako",
        "izone_hitomi",
        "izone_yuri",
        "izone_yujin",
        "izone_wonyoung",
    ),
}

MEMBER_DISPLAY_KO: dict[str, str] = {
    "jiyu": "지유",
    "leesol": "이솔",
    "sui": "수이",
    "haum": "하음",
    "kya": "키야",
    "yunah": "윤아",
    "minju": "민주",
    "moka": "모카",
    "wonhee": "원희",
    "iroha": "이로하",
    "yujin": "안유진",
    "gaeul": "가을",
    "rei": "레이",
    "wonyoung": "장원영",
    "liz": "리즈",
    "leeseo": "이서",
    "izone_eunbi": "권은비",
    "izone_sakura": "사쿠라",
    "izone_hyewon": "강혜원",
    "izone_yena": "최예나",
    "izone_chaeyeon": "이채연",
    "izone_chaewon": "김채원",
    "izone_minju": "김민주",
    "izone_nako": "야부키 나코",
    "izone_hitomi": "혼다 히토미",
    "izone_yuri": "조유리",
    "izone_yujin": "안유진",
    "izone_wonyoung": "장원영",
}

GROUP_CONTEXT_RE: dict[str, re.Pattern[str]] = {
    "kiiikiii": re.compile(r"kiiikiii|(?<![가-힣])키키|starship", re.IGNORECASE),
    "illit": re.compile(r"(?<![A-Za-z])illit(?![A-Za-z])|i'll-?it|아일릿|belift", re.IGNORECASE),
    "ive": re.compile(r"(?<![A-Za-z])ive(?![A-Za-z])|아이브|starship", re.IGNORECASE),
    "izone": re.compile(r"iz\*?one|iz[\s_-]?one|아이즈원|produce\s*48|프로듀스\s*48", re.IGNORECASE),
}

# Strict member detection regexes (supporting Korean names, English stage names, romanized full names,
# hyphen/underscore filename tokens like KiiiKiii-Jiyu, ILLIT-Wonhee, IVE-Wonyoung, IZONE-Sakura)
MEMBER_PATTERNS: dict[str, dict[str, re.Pattern[str]]] = {
    "kiiikiii": {
        "jiyu": re.compile(
            r"(?<![가-힣])(?:서지유|지유|서츄|햄쮜유)|(?<![A-Za-z])(?:seo[\s_-]*ji[\s_-]*yu|ji[\s_-]*yu|jiyu)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "leesol": re.compile(
            r"(?<![가-힣])(?:이수민|이솔|잇솔|잇\s*\(?eat\)?\s*솔|물만두)|(?<![A-Za-z])(?:lee[\s_-]*su[\s_-]*min|lee[\s_-]*sol|leesol|eatsol)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "sui": re.compile(
            r"(?<![가-힣])(?:이수빈|수이|수블리|뀹사운드)|(?<![A-Za-z])(?:lee[\s_-]*su[\s_-]*bin|sui)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "haum": re.compile(
            r"(?<![가-힣])(?:곽하음|하음|뵬둥이|하음냥)|(?<![A-Za-z])(?:kwak[\s_-]*ha[\s_-]*um|ha[\s_-]*um|haum)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "kya": re.compile(
            r"(?<![가-힣])(?:박지우|키야|허세고딩키야|아기장군)|(?<![A-Za-z])(?:park[\s_-]*ji[\s_-]*woo|kya)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
    "illit": {
        "yunah": re.compile(
            r"(?<![가-힣])(?:노윤아|윤아)|(?<![A-Za-z])(?:noh[\s_-]*yun[\s_-]*ah|yun[\s_-]*ah|yunah)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "minju": re.compile(
            r"(?<![가-힣])(?:박민주|민주|MC민주)|(?<![A-Za-z])(?:park[\s_-]*min[\s_-]*ju|min[\s_-]*ju|minju)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "moka": re.compile(
            r"(?<![가-힣])(?:사카이\s*모카|김모카|모카)|(?<![A-Za-z])(?:sakai[\s_-]*moka|moka)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "wonhee": re.compile(
            r"(?<![가-힣])(?:이원희|원희|원히)|(?<![A-Za-z])(?:lee[\s_-]*won[\s_-]*hee|won[\s_-]*hee|wonhee)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "iroha": re.compile(
            r"(?<![가-힣])(?:호카조노\s*이로하|이로하|로하)|(?<![A-Za-z])(?:hokazono[\s_-]*iroha|iroha)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
    "ive": {
        "yujin": re.compile(
            r"(?<![가-힣])(?:안유진|유진)|(?<![A-Za-z])(?:ahn?[\s_-]*yu[\s_-]*jin|yu[\s_-]*jin|yujin)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "gaeul": re.compile(
            r"(?<![가-힣])(?:김가을|가을)|(?<![A-Za-z])(?:kim[\s_-]*ga[\s_-]*eul|ga[\s_-]*eul|gaeul)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "rei": re.compile(
            r"(?<![가-힣])(?:나오이\s*레이|레이)|(?<![A-Za-z])(?:naoi[\s_-]*rei|rei)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "wonyoung": re.compile(
            r"(?<![가-힣])(?:장원영|원영)|(?<![A-Za-z])(?:jang[\s_-]*won[\s_-]*young|won[\s_-]*young|wonyoung)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "liz": re.compile(
            r"(?<![가-힣])(?:김지원|리즈)|(?<![A-Za-z])(?:kim[\s_-]*ji[\s_-]*won|liz)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "leeseo": re.compile(
            r"(?<![가-힣])(?:이현서|이서)|(?<![A-Za-z])(?:lee[\s_-]*hyun[\s_-]*seo|lee[\s_-]*seo|leeseo)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
    "izone": {
        "izone_eunbi": re.compile(
            r"(?<![가-힣])(?:권은비|은비)|(?<![A-Za-z])(?:kwon[\s_-]*eun[\s_-]*bi|eun[\s_-]*bi|eunbi)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_sakura": re.compile(
            r"(?<![가-힣])(?:미야와키\s*사쿠라|사쿠라|꾸라)|(?<![A-Za-z])(?:miyawaki[\s_-]*sakura|sakura)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_hyewon": re.compile(
            r"(?<![가-힣])(?:강혜원|혜원|광배)|(?<![A-Za-z])(?:kang[\s_-]*hye[\s_-]*won|hye[\s_-]*won|hyewon)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_yena": re.compile(
            r"(?<![가-힣])(?:최예나|예나)|(?<![A-Za-z])(?:choi[\s_-]*ye[\s_-]*na|ye[\s_-]*na|yena)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_chaeyeon": re.compile(
            r"(?<![가-힣])(?:이채연|채연)|(?<![A-Za-z])(?:lee[\s_-]*chae[\s_-]*yeon|chae[\s_-]*yeon|chaeyeon)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_chaewon": re.compile(
            r"(?<![가-힣])(?:김채원|채원|쌈무)|(?<![A-Za-z])(?:kim[\s_-]*chae[\s_-]*won|chae[\s_-]*won|chaewon)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_minju": re.compile(
            r"(?<![가-힣])(?:김민주|민주|밍구리)|(?<![A-Za-z])(?:kim[\s_-]*min[\s_-]*ju|min[\s_-]*ju|minju)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_nako": re.compile(
            r"(?<![가-힣])(?:야부키\s*나코|나코)|(?<![A-Za-z])(?:yabuki[\s_-]*nako|nako)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_hitomi": re.compile(
            r"(?<![가-힣])(?:혼다\s*히토미|히토미|히짱)|(?<![A-Za-z])(?:honda[\s_-]*hitomi|hitomi)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_yuri": re.compile(
            r"(?<![가-힣])(?:조유리|유리)|(?<![A-Za-z])(?:jo[\s_-]*yu[\s_-]*ri|cho[\s_-]*yu[\s_-]*ri|yu[\s_-]*ri|yuri)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_yujin": re.compile(
            r"(?<![가-힣])(?:안유진|유진)|(?<![A-Za-z])(?:ahn?[\s_-]*yu[\s_-]*jin|yu[\s_-]*jin|yujin)(?![A-Za-z])",
            re.IGNORECASE,
        ),
        "izone_wonyoung": re.compile(
            r"(?<![가-힣])(?:장원영|원영)|(?<![A-Za-z])(?:jang[\s_-]*won[\s_-]*young|won[\s_-]*young|wonyoung)(?![A-Za-z])",
            re.IGNORECASE,
        ),
    },
}

UNIT_ALIASES: dict[str, tuple[tuple[re.Pattern[str], tuple[str, ...]], ...]] = {
    "kiiikiii": (
        (re.compile(r"수솔즈|suisol", re.IGNORECASE), ("sui", "leesol")),
        (re.compile(r"포틴즈|fourteenz", re.IGNORECASE), ("jiyu", "haum")),
        (re.compile(r"06즈|공육즈", re.IGNORECASE), ("jiyu", "sui", "haum")),
        (re.compile(r"맏막즈", re.IGNORECASE), ("leesol", "kya")),
        (re.compile(r"지야즈", re.IGNORECASE), ("jiyu", "kya")),
        (re.compile(r"하야즈", re.IGNORECASE), ("haum", "kya")),
    ),
    "illit": (
        (re.compile(r"희어로즈", re.IGNORECASE), ("wonhee", "iroha")),
        (re.compile(r"맏언니즈|04즈|공사즈", re.IGNORECASE), ("yunah", "minju", "moka")),
        (re.compile(r"모카로하|모로즈|일본즈", re.IGNORECASE), ("moka", "iroha")),
        (re.compile(r"윤민즈", re.IGNORECASE), ("yunah", "minju")),
        (re.compile(r"민원즈", re.IGNORECASE), ("minju", "wonhee")),
    ),
    "ive": (
        (re.compile(r"안녕즈|안녕즈", re.IGNORECASE), ("yujin", "wonyoung")),
        (re.compile(r"커플즈|콩순이즈", re.IGNORECASE), ("rei", "liz")),
        (re.compile(r"장신즈", re.IGNORECASE), ("yujin", "wonyoung", "liz")),
    ),
    "izone": (
        (re.compile(r"안녕즈", re.IGNORECASE), ("izone_yujin", "izone_wonyoung")),
        (re.compile(r"조유리즈", re.IGNORECASE), ("izone_yuri", "izone_yena", "izone_chaewon")),
        (re.compile(r"울림즈", re.IGNORECASE), ("izone_eunbi", "izone_chaewon")),
        (re.compile(r"쌈꾸", re.IGNORECASE), ("izone_chaewon", "izone_sakura")),
    ),
}

# Strict global + per-group homonym rejection rules
GLOBAL_NON_PHOTO_RE = re.compile(
    r"nazareth\s*illit|modi['’`]?in\s*illit|beitar\s*illit|nof\s*hagalil|עילית|"
    r"west\s*bank|access\s*restrictions?|palestin|"
    r"kiii\s*tv|metv\s*kiii|compton\s*abbas|jkt48|minju\s*choson|민주조선|더불어민주당|"
    r"ricardo\s*jiyu|haum\s*logo|sui\s*dynasty|sui\s*blockchain|sui\s*generis|"
    r"simphonies|violons|hautbois|spotify[\s_-]*ranking|polaroid[\s_-]*izone|kyiv[\s_-]*izone|"
    r"chaeyeon20000111|"
    r"signature\s*of|autograph|wordmark|coat\s*of\s*arms|flag\s*of|"
    r"\.(?:svg|gif|webm|ogv|ogg|pdf|mp3|wav)$",
    re.IGNORECASE,
)

GROUP_HOMONYM_REJECT_RE: dict[str, re.Pattern[str]] = {
    "kiiikiii": re.compile(
        r"dreamcatcher|드림캐처|kim\s*min-?ji|nmixx|엔믹스|hearts2hearts|triples|"
        r"wjsn\s*soobin|txt\s*soobin|kard\s*jiwoo|loona\s*chuu",
        re.IGNORECASE,
    ),
    "illit": re.compile(
        r"girls'?\s*generation|\bsnsd\b|소녀시대|im\s*yoon-?ah?|lim\s*yoon-?ah?|임윤아|"
        r"\bitzy\b|있지|shin\s*yu-?na|신유나|brave\s*girls|bbgirls|seo\s*yuna|"
        r"kim\s*min-?ju|김민주|iz\*?one|아이즈원|urban\s*works|management\s*soop",
        re.IGNORECASE,
    ),
    "ive": re.compile(
        r"iz\*?one|아이즈원|produce\s*48|프로듀스\s*48|"
        r"evangelion|ayanami|star\s*wars|queen\s*of\s*tears|눈물의\s*여왕|"
        r"liz\s*truss|elizabeth\s*taylor|\blizzo\b|kim\s*ji-?won\s*\(actress\)",
        re.IGNORECASE,
    ),
    "izone": re.compile(
        r"(?<![A-Za-z])ive(?![A-Za-z])|아이브|le\s*sserafim|르세라핌|"
        r"fearnot|피어나|dive\s*into\s*ive|waterbomb\s*202[3-6]|"
        r"girls'?\s*generation|kwon\s*yuri|권유리|park\s*min-?ju|박민주|\billit\b|아일릿",
        re.IGNORECASE,
    ),
}

# Explicit group-shot indicators (must NEVER be tagged shot_scope="solo")
GROUP_SHOT_HINT_RE = re.compile(
    r"\b(?:group|all\s*members?|full\s*group|team\s*photo|ot5|ot6|ot12|everyone)\b|"
    r"단체|완전체|전원|멤버\s*전체|그룹\s*포토|그룹\s*컷",
    re.IGNORECASE,
)

# URL host / classification regexes
YT_STILL_URL_RE = re.compile(
    r"(?:^https?://)?(?:i\d?\.ytimg\.com|img\.youtube\.com|yt3\.ggpht\.com)/",
    re.IGNORECASE,
)
YT_VID_RE = re.compile(r"/vi/([A-Za-z0-9_-]{11})/")

OFFICIAL_CONCEPT_SOURCE_RE = re.compile(
    r"kiiikiii\.kr|d1pod9gflbwpzj\.cloudfront\.net|belift|ive-official\.com|concept_sets/|/hero\.jpg",
    re.IGNORECASE,
)
EDITORIAL_MAGAZINE_RE = re.compile(
    r"marie\s*claire|마리끌레르|vogue|보그|\belle\b|엘르|bazaar|바자|harpersbazaar|"
    r"w\s*korea|wkorea|cosmopolitan|코스모폴리탄|dazed|데이즈드|allure|얼루어|"
    r"esquire|에스콰이어|singles|싱글즈|gq\s*korea|gq\.co\.kr|eyesmag|아이즈매거진|"
    r"nylon|arena\s*homme|elle\s*japan|vivi|non-?no|cancam|10\s*magazine|magazine|화보|"
    r"pictorial|editorial|campaign|3ce|clinique|크리니크|estee\s*lauder|에스티\s*로더|"
    r"chanel|샤넬|kerastase|케라스타즈|peripera|페리페라|rockfish|signiq|pocari|포카리|"
    r"miumiu|미우미우|fendi|펜디|acne\s*studios|lacoste|innisfree|amuse|hapa\s*kristin|"
    r"rolarola|tommy\s*jeans|opening\s*project|coach|louis\s*vuitton|canada\s*goose",
    re.IGNORECASE,
)
STAGE_PHOTO_RE = re.compile(
    r"concert|콘서트|world\s*tour|월드투어|fan\s*con|팬콘|show\s*what\s*i\s*have|"
    r"glitter\s*day|press\s*start|festiiival|lollapalooza|coachella|kcon|festival|페스티벌|"
    r"music\s*bank|뮤직뱅크|inkigayo|인기가요|music\s*core|음악중심|m\s*countdown|엠카운트다운|"
    r"show\s*champion|쇼챔피언|the\s*show|더쇼|showcase|쇼케이스|performance|무대|stage|"
    r"가요대전|가요대축제|가요대제전|서울가요대상|waterbomb",
    re.IGNORECASE,
)
EVENT_PRESS_RE = re.compile(
    r"photocall|photo\s*call|포토콜|포토월|red\s*carpet|레드카펫|airport|공항|departure|arrival|"
    r"출국|입국|출근길|퇴근길|radio|라디오|sbs\s*radio|mbc\s*radio|kbs\s*coolfm|가요광장|러브게임|"
    r"press\s*conference|기자간담회|제작발표회|awards|어워즈|시상식|golden\s*disc|골든디스크|"
    r"\bmma\b|\bmama\b|\baaa\b|top\s*ten\s*awards|tiktok\s*awards|gaon\s*chart|hanteo|fact\s*music|"
    r"dispatch|디스패치|newsen|뉴스엔|osen|starnews|wikimedia",
    re.IGNORECASE,
)
OFFICIAL_CONCEPT_TEXT_RE = re.compile(
    r"concept\s*photo|콘셉트\s*포토|컨셉\s*포토|teaser\s*photo|티저\s*포토|profile\s*photo|프로필\s*포토|"
    r"jacket|자켓|season'?s\s*greetings|시즌그리팅|official\s*concept|공식\s*콘셉트|공식\s*프로필|"
    r"ver\.|version|behind\s*sketch|promo\s*photo|studio\s*portrait|스튜디오\s*포트레이트|"
    r"ever2late|hey\s*hi|pop\s*off|sweet\s*sour|candy\s*pink|blue\s*hour|delulu\s*pack|uncut\s*gem|"
    r"dancing\s*alone|super\s*real\s*me|i'll\s*like\s*you|magic\s*bomb|pink\s*bomb|star\s*bomb|"
    r"not\s*cute\s*anymore|mamihlapinatapai|break\s*even|looks\s*can\s*kill|revive\+|ive\s*empathy|"
    r"ive\s*switch|i've\s*mine|i've\s*ive|after\s*like|love\s*dive|eleven|color\*iz|heart\*iz|"
    r"bloom\*iz|oneiric\s*diary|one-?reeler",
    re.IGNORECASE,
)
ALBUM_GOODS_RE = re.compile(
    r"album\s*cover|앨범\s*커버|앨범\s*아트워크|공식\s*커버|light\s*stick|lightstick|응원봉|"
    r"merch|굿즈|poster|포스터|photocard|포토카드|tracklist|트랙리스트|/albums/|/lightstick/|mzstatic\.com",
    re.IGNORECASE,
)
VIDEO_STILL_STAGE_RE = re.compile(
    r"직캠|페이스캠|입덕직캠|얼빡직캠|최애직캠|원테이크|풀캠|fancam|facecam|fullcam|unfiltered\s*cam|"
    r"안방1열|k-?fancam|k-?choreo|mpd직캠|예능연구소|studio\s*choom|스튜디오\s*춤|인기가요|뮤직뱅크|"
    r"음악중심|엠카운트다운|더쇼|쇼챔피언|릴레이댄스|안무\s*연습|dance\s*practice|리무진서비스|"
    r"킬링보이스|it'?s\s*live|밴드\s*라이브|콘서트|페스티벌|쇼케이스|무대|stage",
    re.IGNORECASE,
)
VIDEO_STILL_CONCEPT_RE = re.compile(
    r"official\s*m/?v|\bm/?v\b|music\s*video|뮤직비디오|뮤비|teaser|티저|trailer|트레일러|"
    r"concept\s*film|컨셉\s*필름|brand\s*film|mood\s*sampler|highlight\s*medley|track\s*video|"
    r"visual\s*film|jacket|자켓|스페셜\s*필름|special\s*clip|cover\s*by|covered\s*by",
    re.IGNORECASE,
)


def is_youtube_still_url(url: str) -> bool:
    return bool(YT_STILL_URL_RE.search(str(url or "").strip()))


def compute_aspect(width: int, height: int) -> PhotoAspect:
    if width <= 0 or height <= 0:
        return "landscape"
    ratio = width / float(height)
    if ratio <= 0.90:
        return "portrait"
    if ratio >= 1.12:
        return "landscape"
    return "square"


def is_homonym_or_invalid(
    group_id: str,
    text: str,
    *,
    date_str: Optional[str] = None,
    url: str = "",
) -> bool:
    """Return True if text/url/date indicates a homonym, wrong group/era, banned group, or non-photo asset."""
    blob = f"{text} {url}".strip()
    if not blob:
        return True
    if BANNED_GROUP_RE.search(blob):
        return True
    if "mqdefault.jpg" in blob.lower():
        return True
    if GLOBAL_NON_PHOTO_RE.search(blob):
        return True

    rej = GROUP_HOMONYM_REJECT_RE.get(group_id)
    if rej is not None and rej.search(blob):
        # Allow legitimate ILLIT/LE SSERAFIM collab 'ICONIC BY MISTAKE' on ILLIT only
        if group_id == "illit" and "iconic by mistake" in blob.lower():
            pass
        else:
            return True

    # Strict IVE vs IZ*ONE date boundary for An Yujin & Jang Wonyoung (and whole IZ*ONE / IVE separation)
    if date_str and re.match(r"^\d{4}-\d{2}-\d{2}", date_str):
        iso = date_str[:10]
        if group_id == "izone" and iso >= "2021-06-01":
            # Only permit rare official retrospective IZ*ONE channel uploads if explicitly titled IZ*ONE
            if not re.search(r"iz\*?one|아이즈원", blob, re.IGNORECASE):
                return True
            # Never allow 2021-11+ An Yujin / Jang Wonyoung / Chaewon / Sakura solo post-disbandment photos in IZ*ONE
            if iso >= "2021-11-01" and not is_youtube_still_url(url):
                return True
        if group_id == "ive" and iso <= "2021-06-30":
            return True
        if group_id == "illit" and iso < "2023-09-01":
            return True
        if group_id == "kiiikiii" and iso < "2025-01-01":
            return True

    return False


def detect_members_strict(
    group_id: str,
    text: str,
    *,
    date_str: Optional[str] = None,
    url: str = "",
    require_group_context: bool = False,
) -> list[str]:
    """
    Detect canonical member_ids for `group_id` from filename/title/caption text with strict homonym rejection.
    Returns [] if homonym/invalid or if no member is matched.
    """
    if group_id not in GROUP_MEMBERS:
        return []
    if is_homonym_or_invalid(group_id, text, date_str=date_str, url=url):
        return []
    if require_group_context and not GROUP_CONTEXT_RE[group_id].search(f"{text} {url}"):
        return []

    found: list[str] = []
    pats = MEMBER_PATTERNS[group_id]
    for mid in GROUP_MEMBERS[group_id]:
        if pats[mid].search(text):
            found.append(mid)
    for upat, umembers in UNIT_ALIASES.get(group_id, ()):
        if upat.search(text):
            for um in umembers:
                if um not in found:
                    found.append(um)
    return found


def classify_shot_scope(
    member_ids: Iterable[str],
    group_id: str,
    *,
    title: str = "",
    url: str = "",
    is_group_hint: bool = False,
) -> ShotScope:
    """
    Strict shot_scope classification:
      - 'solo' ONLY when len(member_ids) == 1 AND NOT an explicit group photo
      - 'unit' when 2 <= len(member_ids) <= 3
      - 'group' when len(member_ids) >= 4 or len(member_ids) == 0 or group hint
    """
    valid = GROUP_MEMBERS.get(group_id, ())
    clean_mids = [m for m in member_ids if m in valid]
    if is_group_hint or len(clean_mids) == 0 or len(clean_mids) >= 4:
        return "group"
    if len(clean_mids) == 1:
        if GROUP_SHOT_HINT_RE.search(f"{title} {url}") and len(valid) > 1:
            return "group"
        return "solo"
    return "unit"


def classify_photo_type(
    full_url: str,
    source_name: str = "",
    title: str = "",
    *,
    thumb_url: str = "",
    hint: Optional[PhotoType] = None,
    legacy_category: Optional[str] = None,
    local_source_url: str = "",
) -> PhotoType:
    """
    Strict separation between REAL PHOTOGRAPHS and YouTube video stills:
      - Any YouTube thumbnail URL (or local image cropped from YouTube watch URL) -> ALWAYS 'video_still'
      - Real photographs -> 'official_concept' | 'editorial_magazine' | 'event_press' | 'stage_photo' | 'album_goods'
    """
    if (
        is_youtube_still_url(full_url)
        or is_youtube_still_url(thumb_url)
        or ("youtube.com/watch" in local_source_url.lower() and not full_url.startswith("http"))
    ):
        return "video_still"

    blob = f"{full_url} {source_name} {title}".strip()
    low_url = full_url.lower()
    low_src = source_name.lower()

    if hint in REAL_PHOTO_TYPES:
        return hint  # type: ignore[return-value]

    if ALBUM_GOODS_RE.search(blob) or legacy_category == "album_goods":
        return "album_goods"

    if OFFICIAL_CONCEPT_SOURCE_RE.search(low_url):
        return "official_concept"

    # Magazine / beauty / fashion brand pictorials
    if EDITORIAL_MAGAZINE_RE.search(blob):
        # Photocall at a brand event (e.g. Chanel PhotoCall, Estee Lauder PhotoCall) is event_press
        if re.search(r"photocall|photo\s*call|포토콜|red\s*carpet|레드카펫|airport|출국|입국", blob, re.IGNORECASE):
            return "event_press"
        return "editorial_magazine"

    # Official agency/dbkpop concept shoots
    if "dbkpop" in low_url or "dbkpop" in low_src:
        if EDITORIAL_MAGAZINE_RE.search(title):
            return "editorial_magazine"
        return "official_concept"

    # Stage / concert / festival real photography
    if STAGE_PHOTO_RE.search(blob):
        return "stage_photo"

    # Wikimedia Commons / Korean press / red carpet / radio / awards
    if "wikimedia" in low_url or "wikimedia" in low_src or EVENT_PRESS_RE.search(blob):
        return "event_press"

    if OFFICIAL_CONCEPT_TEXT_RE.search(blob) or legacy_category == "official_concept":
        return "official_concept"

    return "event_press"


def map_photo_type_to_legacy_category(
    photo_type: PhotoType,
    *,
    title: str = "",
    source_name: str = "",
    existing_category: Optional[str] = None,
) -> LegacyCategory:
    """Keep backward-compatible 5-bucket `category` synchronized with `photo_type`."""
    if photo_type == "official_concept":
        return "official_concept"
    if photo_type in ("editorial_magazine", "event_press"):
        return "editorial_press"
    if photo_type == "stage_photo":
        return "stage_fancam"
    if photo_type == "album_goods":
        return "album_goods"

    # photo_type == "video_still"
    if existing_category in LEGACY_CATEGORY_ORDER:
        return existing_category  # type: ignore[return-value]
    blob = f"{title} {source_name}"
    if ALBUM_GOODS_RE.search(blob):
        return "album_goods"
    if EDITORIAL_MAGAZINE_RE.search(blob) or EVENT_PRESS_RE.search(blob):
        return "editorial_press"
    if VIDEO_STILL_CONCEPT_RE.search(blob):
        return "official_concept"
    if VIDEO_STILL_STAGE_RE.search(blob):
        return "stage_fancam"
    return "behind_daily"


def canonical_url_key(url: str) -> str:
    s = str(url or "").strip()
    if any(
        host in s
        for host in ("i.ytimg.com", "dbkpop.com", "kiiikiii.kr", "cloudfront.net", "0.soompi.io")
    ):
        s = s.split("?")[0]
    return s.rstrip("/").lower()


def validate_gallery_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """
    Strictly validate all V7 taxonomy, deduplication, attribution, and safety invariants on
    a `photos_gallery.json` payload. Raises AssertionError / ValueError on any violation.
    """
    gid = payload.get("group_id")
    if gid not in GROUP_MEMBERS:
        raise ValueError(f"Unknown group_id: {gid}")
    valid_members = set(GROUP_MEMBERS[gid])
    items = payload.get("items")
    if not isinstance(items, list):
        raise ValueError(f"{gid}: items must be a list")

    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if "mqdefault.jpg" in serialized:
        raise ValueError(f"{gid}: forbidden mqdefault.jpg found")
    if "온톨로지" in serialized:
        raise ValueError(f"{gid}: forbidden internal jargon '온톨로지' leaked into gallery JSON")
    if BANNED_GROUP_RE.search(serialized):
        raise ValueError(f"{gid}: forbidden banned group reference found")

    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    seen_vids: set[str] = set()

    for idx, it in enumerate(items):
        pid = it.get("id")
        if not pid or pid in seen_ids:
            raise ValueError(f"{gid}[{idx}]: missing or duplicate id={pid}")
        seen_ids.add(pid)

        full_url = str(it.get("full_url") or "").strip()
        thumb_url = str(it.get("thumb_url") or "").strip()
        if not full_url or not thumb_url:
            raise ValueError(f"{gid}[{idx}]: empty URL on {pid}")

        ckey = canonical_url_key(full_url)
        if ckey in seen_urls:
            raise ValueError(f"{gid}[{idx}]: duplicate full_url={full_url}")
        seen_urls.add(ckey)

        ptype = it.get("photo_type")
        if ptype not in PHOTO_TYPE_ORDER:
            raise ValueError(f"{gid}[{idx}]: invalid photo_type={ptype}")

        if is_youtube_still_url(full_url) or is_youtube_still_url(thumb_url):
            if ptype != "video_still":
                raise ValueError(f"{gid}[{idx}]: YouTube URL misclassified as photo_type={ptype}: {full_url}")
            m_vid = YT_VID_RE.search(full_url)
            if m_vid:
                vid = m_vid.group(1)
                if vid in seen_vids:
                    raise ValueError(f"{gid}[{idx}]: duplicate YouTube video_id={vid}")
                seen_vids.add(vid)

        mids = it.get("member_ids")
        if not isinstance(mids, list) or any(m not in valid_members for m in mids):
            raise ValueError(f"{gid}[{idx}]: invalid member_ids={mids}")
        if len(mids) != len(set(mids)):
            raise ValueError(f"{gid}[{idx}]: duplicate member_ids={mids}")

        scope = it.get("shot_scope")
        if scope not in SHOT_SCOPE_ORDER:
            raise ValueError(f"{gid}[{idx}]: invalid shot_scope={scope}")
        if scope == "solo" and len(mids) != 1:
            raise ValueError(f"{gid}[{idx}]: shot_scope='solo' requires len(member_ids)==1, got {mids}")
        if scope == "unit" and not (2 <= len(mids) <= 3):
            raise ValueError(f"{gid}[{idx}]: shot_scope='unit' requires 2<=len<=3, got {mids}")
        if scope == "group" and 1 <= len(mids) <= 3:
            raise ValueError(f"{gid}[{idx}]: shot_scope='group' incompatible with 1..3 member_ids={mids}")

        aspect = it.get("aspect")
        if aspect not in ("portrait", "landscape", "square"):
            raise ValueError(f"{gid}[{idx}]: invalid aspect={aspect}")

        w = int(it.get("width") or 0)
        h = int(it.get("height") or 0)
        if w <= 0 or h <= 0:
            raise ValueError(f"{gid}[{idx}]: invalid dims {w}x{h}")

        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(it.get("date") or "")):
            raise ValueError(f"{gid}[{idx}]: invalid ISO date={it.get('date')}")

        if it.get("category") not in LEGACY_CATEGORY_ORDER:
            raise ValueError(f"{gid}[{idx}]: invalid category={it.get('category')}")

    # Verify top-level aggregate counters match items 100%
    real_items = [it for it in items if it["photo_type"] in REAL_PHOTO_TYPES]
    still_items = [it for it in items if it["photo_type"] == "video_still"]

    if payload.get("total_count") != len(items):
        raise ValueError(f"{gid}: total_count mismatch")
    if payload.get("real_photo_count") != len(real_items):
        raise ValueError(f"{gid}: real_photo_count mismatch")
    if payload.get("video_still_count") != len(still_items):
        raise ValueError(f"{gid}: video_still_count mismatch")

    for mid in GROUP_MEMBERS[gid]:
        if payload["counts_by_member"][mid] != sum(1 for it in items if mid in it["member_ids"]):
            raise ValueError(f"{gid}: counts_by_member mismatch for {mid}")
        if payload["counts_by_member_real"][mid] != sum(1 for it in real_items if mid in it["member_ids"]):
            raise ValueError(f"{gid}: counts_by_member_real mismatch for {mid}")
        if payload["counts_by_member_solo_real"][mid] != sum(
            1 for it in real_items if it["shot_scope"] == "solo" and it["member_ids"] == [mid]
        ):
            raise ValueError(f"{gid}: counts_by_member_solo_real mismatch for {mid}")

    for pt in PHOTO_TYPE_ORDER:
        if payload["counts_by_photo_type"][pt] != sum(1 for it in items if it["photo_type"] == pt):
            raise ValueError(f"{gid}: counts_by_photo_type mismatch for {pt}")
    for sc in SHOT_SCOPE_ORDER:
        if payload["counts_by_shot_scope"][sc] != sum(1 for it in items if it["shot_scope"] == sc):
            raise ValueError(f"{gid}: counts_by_shot_scope mismatch for {sc}")
    for cat in LEGACY_CATEGORY_ORDER:
        if payload["counts_by_category"][cat] != sum(1 for it in items if it["category"] == cat):
            raise ValueError(f"{gid}: counts_by_category mismatch for {cat}")

    return {
        "group_id": gid,
        "total_count": len(items),
        "real_photo_count": len(real_items),
        "video_still_count": len(still_items),
        "counts_by_member_real": payload["counts_by_member_real"],
        "counts_by_member_solo_real": payload["counts_by_member_solo_real"],
        "counts_by_photo_type": payload["counts_by_photo_type"],
        "counts_by_shot_scope": payload["counts_by_shot_scope"],
    }


def normalize_and_finalize_gallery(
    group_id: str,
    raw_items: list[dict[str, Any]],
    *,
    now_kst_iso: Optional[str] = None,
) -> dict[str, Any]:
    """
    Deduplicate, normalize `photo_type` / `shot_scope` / `aspect` / `category`, sort real photos
    before video stills, assign sequential IDs, compute all V7 aggregate counts, and validate.
    """
    if group_id not in GROUP_MEMBERS:
        raise ValueError(f"Unsupported group_id: {group_id}")
    valid_members = GROUP_MEMBERS[group_id]
    valid_member_set = set(valid_members)

    # Sort priority: local real concepts/portraits -> external real photos -> video stills,
    # newest-first within each tier, then photo_type priority, then pixel area desc.
    ptype_rank = {
        "official_concept": 6,
        "editorial_magazine": 5,
        "event_press": 4,
        "stage_photo": 3,
        "album_goods": 2,
        "video_still": 1,
    }

    deduped: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    seen_vids: set[str] = set()

    for raw in raw_items:
        full_url = str(raw.get("full_url") or "").strip()
        thumb_url = str(raw.get("thumb_url") or full_url).strip()
        if not full_url or not thumb_url:
            continue
        if "mqdefault.jpg" in full_url.lower() or "mqdefault.jpg" in thumb_url.lower():
            continue

        title = str(raw.get("title_ko") or "").strip()
        date_str = str(raw.get("date") or "2026-01-01").strip()[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            date_str = "2026-01-01"

        if is_homonym_or_invalid(group_id, title, date_str=date_str, url=full_url):
            continue

        ckey = canonical_url_key(full_url)
        if ckey in seen_urls:
            continue
        m_vid = YT_VID_RE.search(full_url) if is_youtube_still_url(full_url) else None
        if m_vid:
            vid = m_vid.group(1)
            if vid in seen_vids:
                continue
            seen_vids.add(vid)
        seen_urls.add(ckey)

        w = max(1, int(raw.get("width") or 1280))
        h = max(1, int(raw.get("height") or 720))

        # Preserve canonical member order & deduplicate
        raw_mids = [m for m in (raw.get("member_ids") or []) if m in valid_member_set]
        mids = [m for m in valid_members if m in set(raw_mids)]

        ptype = classify_photo_type(
            full_url,
            str(raw.get("source_name") or ""),
            title,
            thumb_url=thumb_url,
            hint=raw.get("photo_type"),
            legacy_category=raw.get("category"),
            local_source_url=str(raw.get("_local_source_url") or ""),
        )

        # Enforce strict shot_scope invariants
        explicit_group = bool(raw.get("_is_group_shot")) or (
            len(mids) == 1 and GROUP_SHOT_HINT_RE.search(f"{title} {full_url}") is not None
        )
        if explicit_group and len(mids) == 1:
            mids = list(valid_members)
        scope = classify_shot_scope(mids, group_id, title=title, url=full_url, is_group_hint=explicit_group)
        if scope == "group" and 1 <= len(mids) <= 3:
            mids = list(valid_members)

        legacy_cat = map_photo_type_to_legacy_category(
            ptype,
            title=title,
            source_name=str(raw.get("source_name") or ""),
            existing_category=raw.get("category"),
        )

        item: dict[str, Any] = {
            "id": "",
            "group_id": group_id,
            "member_ids": mids,
            "shot_scope": scope,
            "photo_type": ptype,
            "category": legacy_cat,
            "era_id": raw.get("era_id"),
            "concept_tag": str(raw.get("concept_tag") or "").strip() or group_id.upper(),
            "title_ko": title or f"{group_id.upper()} 공식 포토",
            "date": date_str,
            "width": w,
            "height": h,
            "aspect": compute_aspect(w, h),
            "thumb_url": thumb_url,
            "full_url": full_url,
            "source_name": str(raw.get("source_name") or "Official Archive"),
            "cors_download": bool(raw.get("cors_download", False)),
            "_sort_real": 1 if ptype in REAL_PHOTO_TYPES else 0,
            "_sort_local": 1 if not full_url.startswith("http") else 0,
            "_sort_tier": int(raw.get("_tier", 5)),
        }
        if isinstance(raw.get("view_count"), int) and raw["view_count"] > 0 and ptype == "video_still":
            item["view_count"] = int(raw["view_count"])
        if isinstance(raw.get("popularity_score"), int) and raw["popularity_score"] > 0:
            item["popularity_score"] = int(raw["popularity_score"])
        deduped.append(item)

    deduped.sort(
        key=lambda x: (
            x["_sort_real"],
            1 if (x["_sort_real"] == 1 and x["_sort_local"] == 1) else 0,
            x["date"],
            ptype_rank.get(x["photo_type"], 0),
            1 if x["shot_scope"] == "solo" else 0,
            x["width"] * x["height"],
            x["title_ko"],
        ),
        reverse=True,
    )

    final_items: list[dict[str, Any]] = []
    for idx, it in enumerate(deduped, start=1):
        it.pop("_sort_real", None)
        it.pop("_sort_local", None)
        it.pop("_sort_tier", None)
        it["id"] = f"{group_id}-ph-{idx:04d}"
        final_items.append(it)

    real_items = [it for it in final_items if it["photo_type"] in REAL_PHOTO_TYPES]
    still_items = [it for it in final_items if it["photo_type"] == "video_still"]

    payload: dict[str, Any] = {
        "group_id": group_id,
        "updated_at": now_kst_iso or datetime.now(_KST).isoformat(timespec="seconds"),
        "total_count": len(final_items),
        "real_photo_count": len(real_items),
        "video_still_count": len(still_items),
        "counts_by_member": {
            m: sum(1 for it in final_items if m in it["member_ids"]) for m in valid_members
        },
        "counts_by_member_real": {
            m: sum(1 for it in real_items if m in it["member_ids"]) for m in valid_members
        },
        "counts_by_member_solo_real": {
            m: sum(1 for it in real_items if it["shot_scope"] == "solo" and it["member_ids"] == [m])
            for m in valid_members
        },
        "counts_by_photo_type": {
            pt: sum(1 for it in final_items if it["photo_type"] == pt) for pt in PHOTO_TYPE_ORDER
        },
        "counts_by_shot_scope": {
            sc: sum(1 for it in final_items if it["shot_scope"] == sc) for sc in SHOT_SCOPE_ORDER
        },
        "counts_by_category": {
            cat: sum(1 for it in final_items if it["category"] == cat) for cat in LEGACY_CATEGORY_ORDER
        },
        "items": final_items,
    }

    validate_gallery_payload(payload)
    return payload
