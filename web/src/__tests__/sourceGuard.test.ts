import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACTIVE_GROUP_IDS } from '../types/idol';
import { isValidMemberForGroup } from '../lib/router';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../..');
const SRC_DIR = path.resolve(WEB_DIR, 'src');
const PUBLIC_DIR = path.resolve(WEB_DIR, 'public');

const BANNED_EXACT_TERMS = [
  '<Sparkles',
  '<BookOpen',
  'GroupBadgePill',
  'h-[2.5px]',
  'topBarGradient',
  'YouTubeGuideModal',
  'Top10Rail',
  'AgencyHubStrip',
  'Level 2',
  '배치 재생 큐',
  '50편 단위 분할',
  '큐 실행',
  'URL 모드',
  'Video ID 복사',
  '원클릭 ID',
  'Ctrl+K',
  '입문',
  '정주행',
  '5대 기획사',
  '연관 그룹',
  'K-Pop 계보 지도',
  '전체 그룹 (27)',
  '입덕 맛보기',
  '입덕 코스',
  '입덕 가이드',
  '입덕 포인트',
  '입덕 1번 곡',
  '맛보기',
  '어디에 뭐가 있나요',
  '읽는 법',
  '시작해 보세요',
  '확인해 보세요',
  'bg-[#E50914]',
  'mqdefault.jpg',
  'youtube.com/embed',
  'youtube-nocookie.com/embed',
  '<iframe',
  '인라인 재생',
  '온톨로지',
] as const;

const BANNED_CASE_INSENSITIVE_TERMS = ['rescene', '리센느'] as const;

const BANNED_PURPLE_HEXES = [
  '#A855F7',
  '#A78BFA',
  '#D8B4FE',
  '#B9A4F5',
  '#A882F5',
  '#C084FC',
  '#8B5CF6',
] as const;

const ROSTER_BY_GROUP: Record<(typeof ACTIVE_GROUP_IDS)[number], readonly string[]> = {
  kiiikiii: ['jiyu', 'leesol', 'sui', 'haum', 'kya'],
  illit: ['yunah', 'minju', 'moka', 'wonhee', 'iroha'],
  ive: ['yujin', 'gaeul', 'rei', 'wonyoung', 'liz', 'leeseo'],
  izone: [
    'izone_eunbi',
    'izone_sakura',
    'izone_hyewon',
    'izone_yena',
    'izone_chaeyeon',
    'izone_chaewon',
    'izone_minju',
    'izone_nako',
    'izone_hitomi',
    'izone_yuri',
    'izone_yujin',
    'izone_wonyoung',
  ],
};

function walkNonTestFiles(dir: string, exts?: readonly string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walkNonTestFiles(full, exts));
    } else if (!exts || exts.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
      if (/\.test\.(ts|tsx|js|jsx)$/i.test(entry.name)) continue;
      out.push(full);
    }
  }
  return out;
}

describe('Source Guard: 4-Group Architecture, Zero AI-Tells, Zero Legacy Jargon, Zero Emojis', () => {
  const srcFiles = walkNonTestFiles(SRC_DIR, ['.ts', '.tsx', '.js', '.jsx', '.css']);
  const htmlFile = path.join(WEB_DIR, 'index.html');
  const allCheckedFiles = fs.existsSync(htmlFile) ? [...srcFiles, htmlFile] : srcFiles;

  it('locks active roster strictly to 4 groups and 28 members', () => {
    expect(ACTIVE_GROUP_IDS).toEqual(['kiiikiii', 'illit', 'ive', 'izone']);
    let totalMembers = 0;
    for (const gid of ACTIVE_GROUP_IDS) {
      const members = ROSTER_BY_GROUP[gid];
      totalMembers += members.length;
      for (const mid of members) {
        expect(isValidMemberForGroup(gid, mid), `${gid}:${mid} should be valid`).toBe(true);
      }
    }
    expect(totalMembers).toBe(28);
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'atlas'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'YouTubeGuideModal.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'Top10Rail.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'VideoPlayerModal.tsx'))).toBe(false);
  });

  it('contains zero banned AI-tell components, legacy dev jargon, 27-group labels, rescene, or mqdefault.jpg', () => {
    expect(srcFiles.length).toBeGreaterThan(10);

    for (const filePath of allCheckedFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');

      for (const term of BANNED_EXACT_TERMS) {
        expect(content, `Banned term '${term}' found in ${filePath}`).not.toContain(term);
      }

      const lower = content.toLowerCase();
      for (const term of BANNED_CASE_INSENSITIVE_TERMS) {
        expect(lower, `Banned term '${term}' found in ${filePath}`).not.toContain(
          term.toLowerCase()
        );
      }

      const upper = content.toUpperCase();
      for (const hex of BANNED_PURPLE_HEXES) {
        expect(upper, `Banned purple hex '${hex}' found in ${filePath}`).not.toContain(hex);
      }

      // Permit M2's official broadcast format name "입덕직캠", forbid any other "입덕" phrasing
      const withoutOfficialFancam = content.replace(/입덕직캠/g, '');
      expect(
        withoutOfficialFancam,
        `Lecturing "입덕" phrasing (outside "입덕직캠") found in ${filePath}`
      ).not.toContain('입덕');

      // Forbid Sparkles import from lucide-react
      expect(content, `Sparkles import forbidden in ${filePath}`).not.toMatch(
        /\bSparkles\b/
      );
    }
  });

  it('contains zero emojis in UI chrome strings, components, and source files', () => {
    for (const filePath of allCheckedFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const emojiMatches = content.match(/\p{Extended_Pictographic}/gu);
      expect(
        emojiMatches,
        `Emoji(s) ${JSON.stringify(emojiMatches)} found in ${filePath}`
      ).toBeNull();
      expect(content, `Legacy '.emoji' property access found in ${filePath}`).not.toMatch(
        /\.emoji\b/
      );
    }
  });

  it('contains zero .svg files in web/public (and web/dist if built)', () => {
    expect(walkNonTestFiles(PUBLIC_DIR, ['.svg'])).toEqual([]);
    const distDir = path.join(WEB_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      expect(walkNonTestFiles(distDir, ['.svg'])).toEqual([]);
    }
  });
});
