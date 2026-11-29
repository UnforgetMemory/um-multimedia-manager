/**
 * 电影 demo 种子（ADR-032 MD-4）：本地库直连写入，幂等可重跑。
 *
 * 数据来源叙事还原双源模型：**元数据走采集线**（`ingestCollected('tmdb', …)`
 * → origin=tmdb、字段登记 collected，可被后续采集覆盖）；**追踪字段
 * （status/rating/comment）走手工线**（`updateMedia` → manual 盖章，采集永不
 * 覆盖）——与 ADR-031 D4/D7 的语义演示一致。
 *
 * 海报 = Wikimedia（真实影片海报；2026-10-16 逐张 HEAD 实证 200 + image/*）。
 * 原拟 TMDB CDN：www.themoviedb.org 对非浏览器抓取 403、api 需 key，路径无法
 * 实证——禁臆造，故换可验证的等价真实来源（同款海报美术）。
 *
 * 幂等键 = `(platform='tmdb', providerId)` 关联：已存在即跳过（重复跑只补缺）。
 * 用法：`npm run seed:demo -w @umm/server`（可加 `-- dbPath` 覆盖，默认
 * `umm-server.sqlite`——与 dev server 同库，WAL 下并发写安全）。
 */
import path from 'node:path';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { MarksApplicationService } from '@umm/application/marks-ops';

interface SeedMovie {
  providerId: string;
  title: string;
  originalTitle: string;
  year: number;
  runtime: number;
  posterUrl: string;
  summary: string;
  /** 追踪字段（手工线）：0 未看 / 1 想看 / 2 看过 / 3 在看。 */
  status: number;
  rating: number;
  comment?: string;
  marks: string[];
}

/** 海报 URL 全部经 HEAD 实证（2026-10-16；200 + image/jpeg|png）。 */
const MOVIES: SeedMovie[] = [
  {
    providerId: '278',
    title: '肖申克的救赎',
    originalTitle: 'The Shawshank Redemption',
    year: 1994,
    runtime: 142,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/8/81/ShawshankRedemptionMoviePoster.jpg',
    summary: '希望让人自由。高墙关不住的东西，叫做希望。',
    status: 2,
    rating: 10,
    comment: '每隔几年重看一次。',
    marks: ['高分经典', '重看片单'],
  },
  {
    providerId: '157336',
    title: '星际穿越',
    originalTitle: 'Interstellar',
    year: 2014,
    runtime: 169,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/b/bc/Interstellar_film_poster.jpg',
    summary: '穿越虫洞寻找人类新家园——爱是唯一能穿越时空的东西。',
    status: 2,
    rating: 10,
    marks: ['诺兰导演', '高分经典', '重看片单'],
  },
  {
    providerId: '872585',
    title: '奥本海默',
    originalTitle: 'Oppenheimer',
    year: 2023,
    runtime: 181,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/4/4a/Oppenheimer_%28film%29.jpg',
    summary: '原子弹之父的传记史诗。IMAX 胶片拍摄，三小时无冷场。',
    status: 2,
    rating: 9,
    marks: ['诺兰导演', '高分经典'],
  },
  {
    providerId: '27205',
    title: '盗梦空间',
    originalTitle: 'Inception',
    year: 2010,
    runtime: 148,
    posterUrl:
      'https://upload.wikimedia.org/wikipedia/en/2/2e/Inception_%282010%29_theatrical_poster.jpg',
    summary: '潜入梦境窃取秘密，或植入一个念头。',
    status: 2,
    rating: 9,
    comment: '陀螺停没停不重要了。',
    marks: ['诺兰导演', '重看片单'],
  },
  {
    providerId: '238',
    title: '教父',
    originalTitle: 'The Godfather',
    year: 1972,
    runtime: 175,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/1/1c/Godfather_ver1.jpg',
    summary: '我会给他一个无法拒绝的条件。',
    status: 2,
    rating: 10,
    marks: ['高分经典', '重看片单'],
  },
  {
    providerId: '129',
    title: '千与千寻',
    originalTitle: '千と千尋の神隠し',
    year: 2001,
    runtime: 125,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/d/db/Spirited_Away_Japanese_poster.png',
    summary: '不要忘记自己的名字。宫崎骏的巅峰之作。',
    status: 2,
    rating: 10,
    marks: ['高分经典'],
  },
  {
    providerId: '496243',
    title: '寄生虫',
    originalTitle: '기생충',
    year: 2019,
    runtime: 132,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/5/53/Parasite_%282019_film%29.png',
    summary: '地下室的味道，跨越不了的那条线。',
    status: 2,
    rating: 9,
    marks: ['高分经典'],
  },
  {
    providerId: '438631',
    title: '沙丘',
    originalTitle: 'Dune',
    year: 2021,
    runtime: 155,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/8/8e/Dune_%282021_film%29.jpg',
    summary: '厄拉科斯的香料与沙虫，科幻歌剧的第一幕。',
    status: 2,
    rating: 8,
    marks: ['重看片单'],
  },
  {
    providerId: '155',
    title: '蝙蝠侠：黑暗骑士',
    originalTitle: 'The Dark Knight',
    year: 2008,
    runtime: 152,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/1/1c/The_Dark_Knight_%282008_film%29.jpg',
    summary: '要么作为英雄死去，要么活得足够长，长到看着自己变成恶棍。',
    status: 2,
    rating: 10,
    marks: ['诺兰导演', '高分经典', '重看片单'],
  },
  {
    providerId: '313369',
    title: '爱乐之城',
    originalTitle: 'La La Land',
    year: 2016,
    runtime: 128,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/a/ab/La_La_Land_%28film%29.png',
    summary: '献给所有做梦的人，以及所有心碎的人。',
    status: 2,
    rating: 9,
    marks: ['重看片单'],
  },
  {
    providerId: '77338',
    title: '触不可及',
    originalTitle: 'The Intouchables',
    year: 2011,
    runtime: 112,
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
    posterUrl:
      'https://upload.wikimedia.org/wikipedia/en/1/1e/Everything_Everywhere_All_at_Once.jpg',
    summary: '多元宇宙尽头是好好说话的母女情。',
    status: 1,
    rating: 0,
    marks: [],
  },
];

/** 标注定义（名称 → 颜色）。 */
const MARKS: Array<{ name: string; color: string }> = [
  { name: '诺兰导演', color: '#6d28d9' },
  { name: '高分经典', color: '#047857' },
  { name: '重看片单', color: '#b45309' },
  { name: '雨天适宜', color: '#1d4ed8' },
];

const SEEDED_AT = '2026-10-16T20:00:00.000Z';

function main(): void {
  const dbPath = process.argv[2] ?? 'umm-server.sqlite';
  const db = openDatabase(path.resolve(dbPath));
  try {
    migrate(db);
    const mediaRepo = new SqliteMediaRepository(db);
    const markRepo = new SqliteMarkRepository(db);
    const mediaSvc = new MediaApplicationService(mediaRepo, markRepo);
    const marksSvc = new MarksApplicationService(markRepo, mediaRepo);

    // 标注定义（按名称幂等）。
    const markIdByName = new Map<string, string>();
    for (const seed of MARKS) {
      const existing = marksSvc.listMarks().find((m) => m.name === seed.name);
      const mark = existing ?? marksSvc.createMark({ name: seed.name, color: seed.color });
      markIdByName.set(seed.name, mark.id);
    }
    console.log(`[seed] marks ready: ${markIdByName.size}`);

    let created = 0;
    let skipped = 0;
    let tagged = 0;
    for (const movie of MOVIES) {
      const storeKey = `movie::${movie.providerId}`;
      const existingLink = mediaRepo.findLinkByProvider('tmdb', movie.providerId);
      const isNew = existingLink === null;
      let mediaId: string;
      if (existingLink) {
        mediaId = existingLink.mediaId;
        skipped += 1;
      } else {
        // 1) 元数据走采集线（origin=tmdb；字段登记 collected）。
        mediaSvc.ingestCollected('tmdb', [
          {
            link: {
              platform: 'tmdb',
              providerId: movie.providerId,
              store: 'tmdb_movie',
              storeKey,
            },
            fields: {
              title: movie.title,
              originalTitle: movie.originalTitle,
              year: movie.year,
              runtime: movie.runtime,
              posterUrl: movie.posterUrl,
              summary: movie.summary,
            },
            updatedAt: SEEDED_AT,
          },
        ]);
        const link = mediaRepo.findLinkByProvider('tmdb', movie.providerId);
        if (!link) {
          console.error(`[seed] FAILED to create media for ${movie.title}`);
          continue;
        }
        mediaId = link.mediaId;
        created += 1;
      }

      // 2) 追踪字段走手工线（manual 盖章；采集永不覆盖）。仅新建行设置——
      //    既有行尊重用户后续编辑（重跑不破坏人工修改）。
      if (isNew) {
        const current = mediaRepo.findById(mediaId);
        mediaSvc.updateMedia(
          mediaId,
          {
            expectedVersion: current?.recordVersion ?? 1,
            status: movie.status,
            rating: movie.rating,
            ...(movie.comment === undefined ? {} : { comment: movie.comment }),
          },
          SEEDED_AT,
        );
      }

      // 3) 打标：新行 = 精确 set；既有行 = **并集**补打（不抹用户后续手工标注）。
      const currentMarkIds = markRepo.marksFor(mediaId).map((m) => m.id);
      const seedMarkIds = movie.marks
        .map((name) => markIdByName.get(name))
        .filter((id): id is string => id !== undefined);
      const next = isNew ? seedMarkIds : [...new Set([...currentMarkIds, ...seedMarkIds])];
      marksSvc.setMediaMarks(mediaId, next, SEEDED_AT);
      if (markRepo.marksFor(mediaId).length !== currentMarkIds.length) tagged += 1;
    }

    console.log(
      `[seed] movies: created=${created} skipped=${skipped} tagged=${tagged} (db: ${path.resolve(dbPath)})`,
    );
  } finally {
    db.close();
  }
}

main();
