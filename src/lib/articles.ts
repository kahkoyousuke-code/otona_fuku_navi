import fs from "fs";
import path from "path";

const ARTICLES_DIR = path.join(process.cwd(), "content", "articles");

export interface ArticleMeta {
  slug: string;
  title: string;
  description: string;
  date: string;
  /** 大きく書き直した日。frontmatter の updated で指定（dateModified・サイトマップに使う）。 */
  updated?: string;
  tags?: string[];
  /** 通常コラムと分けて一覧上部に特集表示する記事。frontmatter の featured: true で指定。 */
  featured?: boolean;
}

export interface Article extends ArticleMeta {
  body: string;
}

function parseFrontmatter(raw: string): { meta: Record<string, string | string[]>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };

  const meta: Record<string, string | string[]> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      meta[key] = val
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""));
    } else {
      meta[key] = val.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body: match[2] };
}

export function getAllArticleMetas(): ArticleMeta[] {
  if (!fs.existsSync(ARTICLES_DIR)) return [];

  return fs
    .readdirSync(ARTICLES_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((filename) => {
      const slug = filename.replace(/\.md$/, "");
      const raw = fs.readFileSync(path.join(ARTICLES_DIR, filename), "utf8");
      const { meta } = parseFrontmatter(raw);
      return {
        slug,
        title: String(meta.title ?? slug),
        description: String(meta.description ?? ""),
        date: String(meta.date ?? ""),
        updated: meta.updated ? String(meta.updated) : undefined,
        tags: Array.isArray(meta.tags) ? meta.tags : undefined,
        featured: meta.featured === "true",
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** 特集記事（featured: true）を新しい順で返す。 */
export function getFeaturedArticleMetas(): ArticleMeta[] {
  return getAllArticleMetas().filter((a) => a.featured);
}

/** 通常コラム一覧に載せる記事（特集を除く）を新しい順で返す。 */
export function getListedArticleMetas(): ArticleMeta[] {
  return getAllArticleMetas().filter((a) => !a.featured);
}

/** 記事一覧の1ページあたりの表示件数。 */
export const ARTICLES_PER_PAGE = 12;

/** 通常コラムの総ページ数（最低1）。 */
export function getArticlePageCount(): number {
  return Math.max(1, Math.ceil(getListedArticleMetas().length / ARTICLES_PER_PAGE));
}

/** 通常コラムを指定ページ分だけ切り出して返す（page は1始まり）。 */
export function getListedArticleMetasByPage(page: number): ArticleMeta[] {
  const start = (page - 1) * ARTICLES_PER_PAGE;
  return getListedArticleMetas().slice(start, start + ARTICLES_PER_PAGE);
}

/** タグの日本語ラベル。表示・タグページの見出しに使う。 */
export const TAG_LABELS: Record<string, string> = {
  // 体型
  gasshiri: "がっしり体型",
  hyojun: "標準体型",
  onaka: "お腹まわり",
  kyasha: "細身体型",
  // 雰囲気
  kireime: "きれいめ",
  casual: "カジュアル",
  // 場面
  work: "仕事の日",
  off: "休日",
  // 悩み
  fit: "似合うものが分からない",
  young: "若作りが心配",
  tedious: "服選びが面倒",
  // 予算
  low: "〜1万円",
  mid: "1〜3万円",
  high: "3万円以上",
};

/** 絞り込みUIで「体型から探す／悩みから探す」とグループ表示するための分類。 */
export const TAG_GROUPS: { heading: string; tags: string[] }[] = [
  { heading: "体型から探す", tags: ["gasshiri", "hyojun", "onaka", "kyasha"] },
  { heading: "雰囲気から探す", tags: ["kireime", "casual"] },
  { heading: "悩みから探す", tags: ["fit", "young", "tedious"] },
  { heading: "場面・予算から探す", tags: ["work", "off", "low", "mid", "high"] },
];

export function tagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag;
}

/** 記事が一つでも持っているタグだけを、グループ構造を保ったまま返す。 */
export function getUsedTagGroups(): { heading: string; tags: string[] }[] {
  const used = new Set<string>();
  for (const a of getAllArticleMetas()) {
    a.tags?.forEach((t) => used.add(t));
  }
  return TAG_GROUPS.map((g) => ({
    heading: g.heading,
    tags: g.tags.filter((t) => used.has(t)),
  })).filter((g) => g.tags.length > 0);
}

/** 指定タグを含む記事を新しい順で返す。 */
export function getArticlesByTag(tag: string): ArticleMeta[] {
  return getAllArticleMetas().filter((a) => a.tags?.includes(tag));
}

/** すべての使用中タグ（タグページの静的生成に使う）。 */
export function getAllUsedTags(): string[] {
  const used = new Set<string>();
  for (const a of getAllArticleMetas()) {
    a.tags?.forEach((t) => used.add(t));
  }
  return [...used];
}

/**
 * ピラー記事（柱）：サイトの中心に据えるテーマの記事。
 * どの記事の関連記事欄にも必ず 1 枠入れ、内部リンクを集中させて検索順位を押し上げる。
 * タグが噛み合う記事では通常の関連度順で出るため、ここでの差し込みは
 * タグが噛み合わない記事の救済として働く。
 */
const PILLAR_SLUGS = ["niawau-fuku-wakaranai"];

/**
 * 記事一覧の「まずはこれ」枠。体型ごとに、基本の1本＋検索で強い冬アイテムの1本を並べる。
 * 季節が変わったら2本目を差し替える。
 */
const STARTER_GUIDE: { tag: string; slugs: string[] }[] = [
  { tag: "gasshiri", slugs: ["gasshiri-fuku-ni-kirarenai", "gasshiri-knit-pichipichi"] },
  { tag: "hyojun", slugs: ["hyojun-kireime-guide", "hyojun-casual-konare"] },
  { tag: "onaka", slugs: ["onaka-kiyase-coordinate", "onaka-knit-erabikata"] },
  { tag: "kyasha", slugs: ["kyasha-hinso-ni-mienai", "hosomi-coat-kirarenai"] },
];

export interface StarterGuide {
  /** 体型を問わず最初に読んでほしい記事（ピラー記事）。 */
  pillar?: ArticleMeta;
  groups: { tag: string; articles: ArticleMeta[] }[];
}

/** 「まずはこれ」枠のデータ。存在しない slug は黙って飛ばす。 */
export function getStarterGuide(): StarterGuide {
  const all = getAllArticleMetas();
  const find = (s: string) => all.find((a) => a.slug === s);
  return {
    pillar: find(PILLAR_SLUGS[0]),
    groups: STARTER_GUIDE.map((g) => ({
      tag: g.tag,
      articles: g.slugs.map(find).filter((a): a is ArticleMeta => !!a),
    })).filter((g) => g.articles.length > 0),
  };
}

/**
 * 関連記事を手で指定する記事。指定した記事を先頭に並べ、残りの枠はタグ関連度で埋める。
 * 季節外れの記事に来た人を、今の季節の記事へ送るために使う。
 */
const RELATED_OVERRIDES: Record<string, string[]> = {
  "polo-shirt-otona": ["otona-knit-erabikata", "11gatsu-fukusou"],
  "12gatsu-fukusou": ["onaka-coat-erabikata", "hosomi-down-hinso"],
  "1gatsu-fukusou": ["inner-down-otona", "otona-down-jacket"],
  "gasshiri-down-ikatsui": ["katahaba-hiroi-coat", "gasshiri-knit-pichipichi"],
  "gasshiri-pants-futomomo": ["gasshiri-knit-pichipichi", "gasshiri-down-ikatsui"],
  "gasshiri-knit-pichipichi": ["gasshiri-pants-futomomo", "gasshiri-down-ikatsui"],
  "hosomi-pants-hinso": ["hosomi-knit-hinso", "hosomi-down-hinso"],
  "hosomi-knit-hinso": ["hosomi-pants-hinso", "hosomi-down-hinso"],
  "hosomi-down-hinso": ["hosomi-pants-hinso", "hosomi-coat-kirarenai"],
  "onaka-jacket-erabikata": ["onaka-shirt-in-out", "onaka-pants-erabikata"],
  "jacket-taikei-betsu-erabikata": ["onaka-jacket-erabikata"],
};

/**
 * 関連記事：同じタグを多く共有する記事を、共有数の多い順に最大 limit 件返す。
 * 自分自身は除外する。RELATED_OVERRIDES に指定があればそれを先頭に置く。
 * 結果にピラー記事が含まれない場合は、最後の 1 枠をピラー記事に差し替える。
 */
export function getRelatedArticles(slug: string, limit = 3): ArticleMeta[] {
  const all = getAllArticleMetas();
  const current = all.find((a) => a.slug === slug);
  const currentTags = new Set(current?.tags ?? []);

  const pinned = (RELATED_OVERRIDES[slug] ?? [])
    .map((s) => all.find((a) => a.slug === s))
    .filter((a): a is ArticleMeta => !!a)
    .slice(0, limit);
  const pinnedSlugs = new Set(pinned.map((a) => a.slug));

  const byTag = currentTags.size
    ? all
        .filter((a) => a.slug !== slug && !pinnedSlugs.has(a.slug) && a.tags?.length)
        .map((a) => ({
          meta: a,
          shared: a.tags!.filter((t) => currentTags.has(t)).length,
        }))
        .filter((x) => x.shared > 0)
        .sort((a, b) => b.shared - a.shared || b.meta.date.localeCompare(a.meta.date))
        .slice(0, limit - pinned.length)
        .map((x) => x.meta)
    : [];

  return withPillar([...pinned, ...byTag], slug, limit, all);
}

/**
 * 関連記事のリストにピラー記事を 1 件ねじ込む。
 * すでに含まれているか、自分自身がピラー記事なら何もしない。
 * 枠が埋まっている場合は末尾と入れ替える（関連度の高い記事を優先して残す）。
 */
function withPillar(
  articles: ArticleMeta[],
  slug: string,
  limit: number,
  all: ArticleMeta[],
): ArticleMeta[] {
  if (PILLAR_SLUGS.includes(slug)) return articles;
  if (articles.some((a) => PILLAR_SLUGS.includes(a.slug))) return articles;

  const pillar = all.find((a) => PILLAR_SLUGS.includes(a.slug));
  if (!pillar) return articles;

  return articles.length < limit
    ? [...articles, pillar]
    : [...articles.slice(0, limit - 1), pillar];
}

export function getArticle(slug: string): Article | null {
  const filePath = path.join(ARTICLES_DIR, `${slug}.md`);
  if (!fs.existsSync(filePath)) return null;

  const raw = fs.readFileSync(filePath, "utf8");
  const { meta, body } = parseFrontmatter(raw);
  return {
    slug,
    title: String(meta.title ?? slug),
    description: String(meta.description ?? ""),
    date: String(meta.date ?? ""),
    updated: meta.updated ? String(meta.updated) : undefined,
    tags: Array.isArray(meta.tags) ? meta.tags : undefined,
    featured: meta.featured === "true",
    body,
  };
}
