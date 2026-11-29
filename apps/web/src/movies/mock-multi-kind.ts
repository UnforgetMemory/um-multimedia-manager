/** 商品主图 data URI：带真实宽高，前端据此归一到 1:1 / 3:4 / 4:3。 */
function productCover(width: number, height: number, label: string, fill: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="${fill}"/>` +
    `<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" ` +
    `font-family="sans-serif" font-size="28" fill="#5a4a35">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** mock 多类型种子：dev 预览/联调可直接看到全部媒体类型（生产走 server）。 */
import type { MediaKind, MediaSeason } from '@umm/contracts/api-media';

export interface SeedMovie {
  providerId: string;
  /** 剧集季/集/特别篇（仅 tv；number=0 特别篇）。 */
  seasons?: MediaSeason[];
  title: string;
  originalTitle: string;
  year: number;
  runtime: number;
  genres: string[];
  posterUrl: string;
  summary: string;
  status: number;
  rating: number;
  comment?: string;
  marks: string[];
}

/** 非电影类型种子：让 dev mock/联调能直接看到「全部类型」媒体库（生产数据来自 server）。 */
export const SEED_MULTI_KIND: ReadonlyArray<SeedMovie & { kind: MediaKind }> = [
  {
    kind: 'tv',
    providerId: 'tv-black-mirror',
    seasons: [
      {
        number: 1,
        title: '第一季',
        episodeCount: 3,
        status: 2,
        posterUrl: productCover(300, 450, 'S1', '#cfd8dc'),
        episodes: [
          {
            number: 1,
            title: '国歌',
            status: 2,
            posterUrl: productCover(640, 360, 'S1E1', '#90a4ae'),
          },
          {
            number: 2,
            title: '一千五百万的价值',
            status: 2,
            posterUrl: productCover(640, 360, 'S1E2', '#90a4ae'),
          },
          {
            number: 3,
            title: '你的全部历史',
            status: 2,
            posterUrl: productCover(640, 360, 'S1E3', '#90a4ae'),
          },
        ],
      },
      {
        number: 2,
        title: '第二季',
        episodeCount: 3,
        status: 3,
        posterUrl: productCover(300, 450, 'S2', '#c5cae9'),
        episodes: [
          {
            number: 1,
            title: '马上回来',
            status: 2,
            posterUrl: productCover(640, 360, 'S2E1', '#9fa8da'),
          },
          {
            number: 2,
            title: '白熊',
            status: 1,
            posterUrl: productCover(640, 360, 'S2E2', '#9fa8da'),
          },
          {
            number: 3,
            title: '沃尔多时刻',
            status: 0,
            posterUrl: productCover(640, 360, 'S2E3', '#9fa8da'),
          },
        ],
      },
      {
        number: 3,
        title: '第三季',
        episodeCount: 3,
        status: 1,
        posterUrl: productCover(300, 450, 'S3', '#d1c4e9'),
        episodes: [
          {
            number: 1,
            title: '急转直下',
            status: 0,
            posterUrl: productCover(640, 360, 'S3E1', '#b39ddb'),
          },
          {
            number: 2,
            title: '游戏测试',
            status: 0,
            posterUrl: productCover(640, 360, 'S3E2', '#b39ddb'),
          },
          {
            number: 3,
            title: '闭嘴跳舞',
            status: 0,
            posterUrl: productCover(640, 360, 'S3E3', '#b39ddb'),
          },
        ],
      },
      {
        number: 0,
        title: '特别篇',
        episodeCount: 3,
        posterUrl: productCover(300, 450, 'SP', '#ffe0b2'),
        episodes: [
          {
            number: 1,
            title: '白色圣诞',
            status: 0,
            posterUrl: productCover(640, 360, 'SP1', '#ffcc80'),
          },
          {
            number: 2,
            title: '卡利斯特号',
            status: 0,
            posterUrl: productCover(640, 360, 'SP2', '#ffcc80'),
          },
          {
            number: 3,
            title: '潘达斯奈基',
            status: 0,
            posterUrl: productCover(640, 360, 'SP3', '#ffcc80'),
          },
        ],
      },
    ],
    title: '黑镜',
    originalTitle: 'Black Mirror',
    year: 2011,
    runtime: 60,
    genres: ['科幻', '剧集'],
    posterUrl: '',
    summary: '科技伦理寓言：每一次进步都可能反噬。',
    status: 2,
    rating: 9,
    marks: [],
  },
  {
    kind: 'tv',
    providerId: 'tv-reply-1988',
    seasons: [
      {
        number: 1,
        title: '第一季',
        episodeCount: 6,
        status: 2,
        posterUrl: productCover(300, 450, 'S1', '#d7ccc8'),
        episodes: [
          {
            number: 1,
            title: '双门洞',
            status: 2,
            posterUrl: productCover(640, 360, 'E1', '#bcaaa4'),
          },
          {
            number: 2,
            title: '你为了我',
            status: 2,
            posterUrl: productCover(640, 360, 'E2', '#bcaaa4'),
          },
          {
            number: 3,
            title: '第一场雪',
            status: 2,
            posterUrl: productCover(640, 360, 'E3', '#bcaaa4'),
          },
          {
            number: 4,
            title: '青春',
            status: 2,
            posterUrl: productCover(640, 360, 'E4', '#bcaaa4'),
          },
          {
            number: 5,
            title: '再见双门洞',
            status: 2,
            posterUrl: productCover(640, 360, 'E5', '#bcaaa4'),
          },
          {
            number: 6,
            title: '回答',
            status: 1,
            posterUrl: productCover(640, 360, 'E6', '#bcaaa4'),
          },
        ],
      },
    ],
    title: '请回答1988',
    originalTitle: 'Reply 1988',
    year: 2015,
    runtime: 90,
    genres: ['剧情', '家庭'],
    posterUrl: '',
    summary: '双门洞五个家庭的一年四季。',
    status: 3,
    rating: 10,
    marks: [],
  },
  {
    kind: 'music',
    providerId: 'music-ram',
    title: 'Random Access Memories',
    originalTitle: 'Random Access Memories',
    year: 2013,
    runtime: 0,
    genres: ['电子', '放克'],
    posterUrl: '',
    summary: 'Daft Punk 对 disco/funk 的致敬。',
    status: 2,
    rating: 9,
    marks: [],
  },
  {
    kind: 'music',
    providerId: 'music-fantasy',
    title: '范特西',
    originalTitle: 'Fantasy',
    year: 2001,
    runtime: 0,
    genres: ['流行', 'R&B'],
    posterUrl: '',
    summary: '周杰伦的黄金年代。',
    status: 2,
    rating: 8,
    marks: [],
  },
  {
    kind: 'book',
    providerId: 'book-three-body',
    title: '三体',
    originalTitle: 'The Three-Body Problem',
    year: 2008,
    runtime: 0,
    genres: ['科幻', '小说'],
    posterUrl: '',
    summary: '地球往事三部曲第一部。',
    status: 2,
    rating: 10,
    marks: [],
  },
  {
    kind: 'book',
    providerId: 'book-sapiens',
    title: '人类简史',
    originalTitle: 'Sapiens',
    year: 2011,
    runtime: 0,
    genres: ['历史', '人类学'],
    posterUrl: '',
    summary: '从认知革命到科学革命。',
    status: 1,
    rating: 0,
    marks: [],
  },
  {
    kind: 'game',
    providerId: 'game-botw',
    title: '塞尔达传说：旷野之息',
    originalTitle: 'The Legend of Zelda: Breath of the Wild',
    year: 2017,
    runtime: 0,
    genres: ['开放世界', '冒险'],
    posterUrl: '',
    summary: '海拉鲁的自由探索。',
    status: 2,
    rating: 10,
    marks: [],
  },
  {
    kind: 'game',
    providerId: 'game-disco',
    title: '极乐迪斯科',
    originalTitle: 'Disco Elysium',
    year: 2019,
    runtime: 0,
    genres: ['RPG', '叙事'],
    posterUrl: '',
    summary: '思想即武器。',
    status: 1,
    rating: 0,
    marks: [],
  },

  {
    kind: 'product',
    providerId: 'product-lamp',
    title: '黄铜台灯',
    originalTitle: 'Brass Desk Lamp',
    year: 2024,
    runtime: 0,
    genres: ['家居', '照明'],
    posterUrl: productCover(400, 400, '台灯', '#e7dcc7'),
    summary: '暖光黄铜台灯，桌面氛围。',
    status: 2,
    rating: 0,
    marks: [],
  },
  {
    kind: 'product',
    providerId: 'product-chair',
    title: '折叠躺椅',
    originalTitle: 'Folding Lounge Chair',
    year: 2023,
    runtime: 0,
    genres: ['家居', '家具'],
    posterUrl: productCover(300, 400, '躺椅', '#dfe3d8'),
    summary: '阳台折叠躺椅，轻便收纳。',
    status: 1,
    rating: 0,
    marks: [],
  },
  {
    kind: 'product',
    providerId: 'product-keyboard',
    title: '机械键盘',
    originalTitle: 'Mechanical Keyboard',
    year: 2025,
    runtime: 0,
    genres: ['数码', '外设'],
    posterUrl: productCover(400, 300, '键盘', '#d9e2ea'),
    summary: '75% 配列，热插拔轴体。',
    status: 3,
    rating: 0,
    marks: [],
  },
];
