/**
 * 电影模块 mock 数据层（快速迭代用）：与 server 线同接口（`MoviesApi`）的全内存实现。
 * 启用面：**dev 缺省启用**（`npm run web` 即看片墙，不需要起后端）；
 * `VITE_MOVIES_MOCK=0` 切回真 API；**构建产物恒走真 API**（e2e/preview 不受污染）。
 *
 * CAS（`expectedVersion` 不符抛 `MediaConflictError` 带服务端现值）、手工来源登记
 * （`sources[field].manual = true`）、marks CRUD + usageCount、`setMediaMarks` 整 set 幂等。
 */
import type {
  ListMediaQuery,
  MediaCreateRequest,
  MediaEntryResponse,
  MediaKind,
  MediaLink,
  MediaListResponse,
  MediaSnapshot,
  MediaSourceStamp,
  MediaUpdateRequest,
} from '@umm/contracts/api-media';
import type {
  MarkCreateRequest,
  MarkDef,
  MarkUpdateRequest,
  MarksResponse,
  MediaMarksResponse,
} from '@umm/contracts/api-marks';
import { MediaConflictError, type MoviesApi } from './api';
import { SEED_MULTI_KIND, type SeedMovie } from './mock-multi-kind';
import { matchesCriteria } from './media-filter-criteria';

interface MockRow {
  media: MediaSnapshot;
  links: MediaLink[];
  markIds: string[];
}

const BASE_TIME = '2026-10-17T09:10:00.000Z';

function stamp(source: string, manual = false, at = BASE_TIME): MediaSourceStamp {
  return { source, at, manual };
}

function collectedSources(fields: readonly string[]): Record<string, MediaSourceStamp> {
  const sources: Record<string, MediaSourceStamp> = {};
  for (const field of fields) sources[field] = stamp('tmdb');
  return sources;
}

const SEED_MARKS: Array<{ id: string; name: string; color: string }> = [
  { id: 'mk-nolan', name: '诺兰导演', color: '#6d28d9' },
  { id: 'mk-classic', name: '高分经典', color: '#047857' },
  { id: 'mk-rewatch', name: '重看片单', color: '#b45309' },
  { id: 'mk-rainy', name: '雨天适宜', color: '#1d4ed8' },
];

const SEED_MOVIES: SeedMovie[] = [
  {
    providerId: '278',
    title: '肖申克的救赎',
    originalTitle: 'The Shawshank Redemption',
    year: 1994,
    runtime: 142,
    genres: ['剧情', '犯罪'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/8/81/ShawshankRedemptionMoviePoster.jpg',
    summary: '希望让人自由。高墙关不住的东西，叫做希望。',
    status: 2,
    rating: 10,
    comment: '每隔几年重看一次。',
    marks: ['mk-classic', 'mk-rewatch'],
  },
  {
    providerId: '157336',
    title: '星际穿越',
    originalTitle: 'Interstellar',
    year: 2014,
    runtime: 169,
    genres: ['科幻', '冒险'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/b/bc/Interstellar_film_poster.jpg',
    summary: '穿越虫洞寻找人类新家园——爱是唯一能穿越时空的东西。',
    status: 2,
    rating: 10,
    marks: ['mk-nolan', 'mk-classic', 'mk-rewatch'],
  },
  {
    providerId: '872585',
    title: '奥本海默',
    originalTitle: 'Oppenheimer',
    year: 2023,
    runtime: 181,
    genres: ['传记', '历史'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/4/4a/Oppenheimer_%28film%29.jpg',
    summary: '原子弹之父的传记史诗。IMAX 胶片拍摄，三小时无冷场。',
    status: 2,
    rating: 9,
    marks: ['mk-nolan', 'mk-classic'],
  },
  {
    providerId: '27205',
    title: '盗梦空间',
    originalTitle: 'Inception',
    year: 2010,
    runtime: 148,
    genres: ['科幻', '悬疑'],
    posterUrl:
      'https://upload.wikimedia.org/wikipedia/en/2/2e/Inception_%282010%29_theatrical_poster.jpg',
    summary: '潜入梦境窃取秘密，或植入一个念头。',
    status: 2,
    rating: 9,
    comment: '陀螺停没停不重要了。',
    marks: ['mk-nolan', 'mk-rewatch'],
  },
  {
    providerId: '238',
    title: '教父',
    originalTitle: 'The Godfather',
    year: 1972,
    runtime: 175,
    genres: ['犯罪', '剧情'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/1/1c/Godfather_ver1.jpg',
    summary: '我会给他一个无法拒绝的条件。',
    status: 2,
    rating: 10,
    marks: ['mk-classic', 'mk-rewatch'],
  },
  {
    providerId: '129',
    title: '千与千寻',
    originalTitle: '千と千尋の神隠し',
    year: 2001,
    runtime: 125,
    genres: ['动画', '奇幻'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/d/db/Spirited_Away_Japanese_poster.png',
    summary: '不要忘记自己的名字。宫崎骏的巅峰之作。',
    status: 2,
    rating: 10,
    marks: ['mk-classic'],
  },
  {
    providerId: '496243',
    title: '寄生虫',
    originalTitle: '기생충',
    year: 2019,
    runtime: 132,
    genres: ['剧情', '悬疑'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/5/53/Parasite_%282019_film%29.png',
    summary: '地下室的味道，跨越不了的那条线。',
    status: 2,
    rating: 9,
    marks: ['mk-classic'],
  },
  {
    providerId: '438631',
    title: '沙丘',
    originalTitle: 'Dune',
    year: 2021,
    runtime: 155,
    genres: ['科幻', '冒险'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/8/8e/Dune_%282021_film%29.jpg',
    summary: '厄拉科斯的香料与沙虫，科幻歌剧的第一幕。',
    status: 2,
    rating: 8,
    marks: ['mk-rewatch'],
  },
  {
    providerId: '155',
    title: '蝙蝠侠：黑暗骑士',
    originalTitle: 'The Dark Knight',
    year: 2008,
    runtime: 152,
    genres: ['动作', '犯罪'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/1/1c/The_Dark_Knight_%282008_film%29.jpg',
    summary: '要么作为英雄死去，要么活得足够长，长到看着自己变成恶棍。',
    status: 2,
    rating: 10,
    marks: ['mk-nolan', 'mk-classic', 'mk-rewatch'],
  },
  {
    providerId: '313369',
    title: '爱乐之城',
    originalTitle: 'La La Land',
    year: 2016,
    runtime: 128,
    genres: ['爱情', '音乐'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/a/ab/La_La_Land_%28film%29.png',
    summary: '献给所有做梦的人，以及所有心碎的人。',
    status: 2,
    rating: 9,
    marks: ['mk-rewatch'],
  },
  {
    providerId: '77338',
    title: '触不可及',
    originalTitle: 'The Intouchables',
    year: 2011,
    runtime: 112,
    genres: ['剧情', '喜剧'],
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/9/93/The_Intouchables.jpg',
    summary: '一个富豪和一个街头青年的相互救赎。',
    status: 2,
    rating: 9,
    marks: [],
  },
  {
    providerId: '545611',
    title: '瞬息全宇宙',
    originalTitle: 'Everything Everywhere All at Once',
    year: 2022,
    runtime: 139,
    genres: ['奇幻', '喜剧'],
    posterUrl:
      'https://upload.wikimedia.org/wikipedia/en/1/1e/Everything_Everywhere_All_at_Once.jpg',
    summary: '多元宇宙尽头是好好说话的母女情。',
    status: 1,
    rating: 0,
    marks: [],
  },
];

/** 每类媒体的主平台（仅 mock 演示数据；生产由采集侧写入）。 */
const LINK_PLATFORM: Record<string, string> = {
  movie: 'tmdb',
  tv: 'tmdb',
  music: 'musicbrainz',
  book: 'douban',
  game: 'igdb',
  product: 'taobao',
};

function seedRows(): MockRow[] {
  const all = [
    ...SEED_MOVIES.map((movie) => ({ ...movie, kind: 'movie' as MediaKind })),
    ...SEED_MULTI_KIND,
  ];
  return all.map((movie, index) => {
    const sources = collectedSources([
      'title',
      'originalTitle',
      'year',
      'runtime',
      'posterUrl',
      'summary',
    ]);
    if (movie.status > 0) sources.status = stamp('manual', true);
    if (movie.rating > 0) sources.rating = stamp('manual', true);
    if (movie.comment) sources.comment = stamp('manual', true);
    // 「最近更新」序 = 种子倒序（先列的片更“近”，与演示观感一致）。
    const updatedAt = new Date(Date.parse(BASE_TIME) + (all.length - index) * 60_000).toISOString();
    return {
      media: {
        id: `mock::${movie.providerId}`,
        kind: movie.kind,
        title: movie.title,
        originalTitle: movie.originalTitle,
        year: movie.year,
        summary: movie.summary,
        posterUrl: movie.posterUrl || null,
        backdropUrl: null,
        genres: movie.genres,
        runtime: movie.runtime,
        seasons: movie.seasons ?? [],
        status: movie.status,
        rating: movie.rating,
        comment: movie.comment ?? null,
        locked: false,
        lockedAt: null,
        primaryPlatform: null,
        sources,
        schemaVersion: 4,
        recordVersion: 1,
        updatedAt,
      },
      links: [
        {
          // 平台/键按媒体类型派生：音乐走 musicbrainz、图书走 douban、游戏走 igdb。
          platform: LINK_PLATFORM[movie.kind] ?? 'tmdb',
          providerId: movie.providerId,
          store: movie.kind,
          storeKey: `${movie.kind}::${movie.providerId}`,
          updatedAt: BASE_TIME,
        },
      ],
      markIds: [...movie.marks],
    };
  });
}

/** 内存库工厂：每次调用拿到独立实例（测试互不污染）。 */
export function createMockMoviesApi(): MoviesApi {
  const rows: MockRow[] = seedRows();
  const marks: MarkDef[] = SEED_MARKS.map((mark, index) => ({
    ...mark,
    createdAt: new Date(Date.parse(BASE_TIME) + index * 1000).toISOString(),
  }));
  let nextId = 1;
  const now = () => new Date().toISOString();

  const markById = (id: string): MarkDef | undefined => marks.find((mark) => mark.id === id);

  /** 与 server `ORDER BY name, id`（BINARY 码点序）同口径——勿换成 localeCompare。 */
  const byName = (a: MarkDef, b: MarkDef): number =>
    a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1;

  const entryOf = (row: MockRow): MediaEntryResponse => ({
    media: { ...row.media, genres: [...row.media.genres] },
    links: row.links.map((link) => ({ ...link })),
    marks: row.markIds
      .map(markById)
      .filter((mark): mark is MarkDef => mark !== undefined)
      .sort(byName),
  });

  const findRow = (id: string): MockRow => {
    const row = rows.find((item) => item.media.id === id);
    if (!row) throw new Error(`HTTP 404: media not found: ${id}`);
    return row;
  };

  function fetchMedia(query: Partial<ListMediaQuery>): Promise<MediaListResponse> {
    // 与服务端 SQL 同语义：判定逻辑与客户端谓词共用同一原语（避免第三份手写实现漂移）。
    const criteria = {
      ...(query.kind === undefined ? {} : { kind: query.kind }),
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.q === undefined || query.q === '' ? {} : { q: query.q }),
      ...(query.markIds === undefined ? {} : { markIds: query.markIds }),
      ...(query.genres === undefined ? {} : { genres: query.genres }),
      ...(query.minRating === undefined ? {} : { minRating: query.minRating }),
    };
    const filtered = rows.filter(
      (row) =>
        (query.year === undefined || row.media.year === query.year) &&
        (query.decade === undefined ||
          (row.media.year !== null &&
            row.media.year >= query.decade &&
            row.media.year < query.decade + 10)) &&
        (query.platform === undefined ||
          row.links.some((link) => link.platform === query.platform)) &&
        matchesCriteria(
          {
            kind: row.media.kind,
            title: row.media.title,
            originalTitle: row.media.originalTitle,
            status: row.media.status,
            rating: row.media.rating,
            genres: row.media.genres ?? [],
            markIds: row.markIds,
          },
          criteria,
        ),
    );
    const sort = query.sort ?? 'updated';
    const ordered = [...filtered].sort((a, b) => {
      if (sort === 'title') {
        const left = a.media.title ?? '';
        const right = b.media.title ?? '';
        return left === right ? 0 : left < right ? -1 : 1;
      }
      if (sort === 'rating') return b.media.rating - a.media.rating;
      if (sort === 'year') {
        if (a.media.year === b.media.year) return 0;
        if (a.media.year === null) return 1;
        if (b.media.year === null) return -1;
        return b.media.year - a.media.year;
      }
      return a.media.updatedAt === b.media.updatedAt
        ? 0
        : a.media.updatedAt < b.media.updatedAt
          ? 1
          : -1;
    });
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    // Hero 统计与 server 对齐：按 kind 计算，忽略 q/status 等其它筛选
    const statsRows = query.kind ? rows.filter((row) => row.media.kind === query.kind) : rows;
    const ratedRows = statsRows.filter((row) => row.media.rating > 0);
    const stats = {
      total: statsRows.length,
      watched: statsRows.filter((row) => row.media.status === 2).length,
      average:
        ratedRows.length > 0
          ? Number(
              (
                ratedRows.reduce((sum, row) => sum + row.media.rating, 0) / ratedRows.length
              ).toFixed(2),
            )
          : null,
    };
    return Promise.resolve({
      entries: ordered.slice(offset, offset + limit).map(entryOf),
      total: ordered.length,
      stats,
    });
  }
  function createMedia(input: MediaCreateRequest): Promise<MediaEntryResponse> {
    const at = now();
    const sources: Record<string, MediaSourceStamp> = {};
    const fields: Array<keyof MediaCreateRequest> = [
      'title',
      'originalTitle',
      'year',
      'summary',
      'posterUrl',
      'backdropUrl',
      'genres',
      'runtime',
      'seasons',
      'status',
      'rating',
      'comment',
    ];
    for (const field of fields) {
      if (input[field] !== undefined) sources[field] = stamp('manual', true, at);
    }
    const row: MockRow = {
      media: {
        id: `mock::manual-${nextId++}`,
        kind: input.kind,
        title: input.title ?? null,
        originalTitle: input.originalTitle ?? null,
        year: input.year ?? null,
        summary: input.summary ?? null,
        posterUrl: input.posterUrl ?? null,
        backdropUrl: input.backdropUrl ?? null,
        genres: [...(input.genres ?? [])],
        runtime: input.runtime ?? null,
        seasons: [...(input.seasons ?? [])],
        status: input.status ?? 0,
        rating: input.rating ?? 0,
        comment: input.comment ?? null,
        locked: false,
        lockedAt: null,
        primaryPlatform: null,
        sources,
        schemaVersion: 4,
        recordVersion: 1,
        updatedAt: at,
      },
      links: (input.links ?? []).map((link) => ({
        platform: link.platform,
        providerId: link.providerId,
        store: link.store ?? null,
        storeKey: link.storeKey ?? null,
        updatedAt: at,
      })),
      markIds: [],
    };
    rows.unshift(row);
    return Promise.resolve(entryOf(row));
  }

  function updateMedia(id: string, input: MediaUpdateRequest): Promise<MediaEntryResponse> {
    const row = findRow(id);
    if (input.expectedVersion !== row.media.recordVersion) {
      return Promise.reject(new MediaConflictError(entryOf(row)));
    }
    const at = now();
    const media = row.media;
    const touched: string[] = [];
    if (input.title !== undefined) {
      media.title = input.title;
      touched.push('title');
    }
    if (input.originalTitle !== undefined) {
      media.originalTitle = input.originalTitle;
      touched.push('originalTitle');
    }
    if (input.year !== undefined) {
      media.year = input.year;
      touched.push('year');
    }
    if (input.summary !== undefined) {
      media.summary = input.summary;
      touched.push('summary');
    }
    if (input.posterUrl !== undefined) {
      media.posterUrl = input.posterUrl;
      touched.push('posterUrl');
    }
    if (input.backdropUrl !== undefined) {
      media.backdropUrl = input.backdropUrl;
      touched.push('backdropUrl');
    }
    if (input.genres !== undefined) {
      media.genres = input.genres === null ? [] : [...input.genres];
      touched.push('genres');
    }
    if (input.runtime !== undefined) {
      media.runtime = input.runtime;
      touched.push('runtime');
    }
    if (input.status !== undefined) {
      media.status = input.status;
      touched.push('status');
    }
    if (input.rating !== undefined) {
      media.rating = input.rating;
      touched.push('rating');
    }
    if (input.comment !== undefined) {
      media.comment = input.comment;
      touched.push('comment');
    }
    media.sources = { ...(media.sources ?? {}) };
    for (const field of touched) media.sources[field] = stamp('manual', true, at);
    if (input.locked !== undefined) {
      media.locked = input.locked;
      media.lockedAt = input.locked ? at : null;
    }
    media.recordVersion += 1;
    media.updatedAt = at;
    return Promise.resolve(entryOf(row));
  }

  /** 与 server `listMarksWithUsage` 同口径：创建序（createdAt 升序，平局＝插入序）。 */
  function fetchMarks(): Promise<MarksResponse> {
    return Promise.resolve({
      marks: marks
        .map((mark) => ({
          ...mark,
          usageCount: rows.filter((row) => row.markIds.includes(mark.id)).length,
        }))
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
    });
  }

  function createMark(input: MarkCreateRequest): Promise<{ mark: MarkDef }> {
    const mark: MarkDef = {
      id: `mk-custom-${nextId++}`,
      name: input.name,
      color: input.color ?? undefined,
      createdAt: now(),
    };
    marks.push(mark);
    return Promise.resolve({ mark: { ...mark } });
  }

  function updateMark(id: string, input: MarkUpdateRequest): Promise<{ mark: MarkDef }> {
    const mark = markById(id);
    if (!mark) return Promise.reject(new Error(`HTTP 404: mark not found: ${id}`));
    if (input.name !== undefined) mark.name = input.name;
    if (input.color !== undefined) mark.color = input.color ?? undefined;
    return Promise.resolve({ mark: { ...mark } });
  }

  function deleteMark(id: string): Promise<{ deleted: boolean; affectedMediaIds: string[] }> {
    const index = marks.findIndex((mark) => mark.id === id);
    if (index < 0) return Promise.resolve({ deleted: false, affectedMediaIds: [] });
    const affectedMediaIds = rows
      .filter((row) => (row.markIds ?? []).includes(id))
      .map((row) => row.media.id);
    marks.splice(index, 1);
    for (const row of rows) row.markIds = (row.markIds ?? []).filter((markId) => markId !== id);
    return Promise.resolve({ deleted: true, affectedMediaIds });
  }

  function setMediaMarks(id: string, markIds: readonly string[]): Promise<MediaMarksResponse> {
    const row = findRow(id);
    for (const markId of markIds) {
      if (!markById(markId)) return Promise.reject(new Error(`HTTP 400: unknown mark: ${markId}`));
    }
    row.markIds = [...new Set(markIds)];
    return Promise.resolve({
      marks: row.markIds
        .map(markById)
        .filter((mark): mark is MarkDef => mark !== undefined)
        .sort(byName),
    });
  }

  function deleteMedia(id: string, expectedVersion: number): Promise<void> {
    const index = rows.findIndex((row) => row.media.id === id);
    if (index < 0) return Promise.reject(new Error(`HTTP 404: media not found: ${id}`));
    const row = rows[index]!;
    if (row.media.recordVersion !== expectedVersion) {
      return Promise.reject(new MediaConflictError(entryOf(row)));
    }
    rows.splice(index, 1);
    return Promise.resolve();
  }

  return {
    fetchMedia,
    fetchMediaDetail: async (id) => entryOf(findRow(id)),
    createMedia,
    updateMedia,
    deleteMedia,
    fetchMarks,
    createMark,
    updateMark,
    deleteMark,
    setMediaMarks,
  };
}
