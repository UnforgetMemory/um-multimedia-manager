<script setup lang="ts">
/**
 * 组件画廊（仅 dev 可见）：@umm/web-ui 的原语逐个上架，
 * 用于迭代视觉与交互时「一处看全」，不进入生产导航。
 */
import { ref } from 'vue';
import {
  UiAlert,
  UiBadge,
  UiButton,
  UiCheckbox,
  UiCard,
  UiCardContent,
  UiCardHeader,
  UiChip,
  UiDisclosure,
  UiEmptyState,
  UiField,
  UiIconButton,
  UiIcon,
  UiInput,
  UiKbd,
  UiSwitch,
  UiNav,
  UiPagination,
  UiRating,
  UiSegmentedControl,
  UiSelect,
  UiSeparator,
  UiSkeleton,
  UiTable,
  UiSideNav,
  UiTabs,
  UiTextarea,
  UiTooltip,
  pushToast,
} from '@umm/web-ui';
import GalleryOverlays from './GalleryOverlays.vue';

/** 图标按钮演示：点击给一条轻提示（证明事件接线）。 */
const ICON_NAMES = [
  'chevron-down',
  'check',
  'minus',
  'close',
  'search',
  'search-x',
  'warning',
  'info',
  'film',
  'lock',
] as const;

function onIconButtonClick(): void {
  pushToast('图标按钮被点击', { duration: 1500 });
}

const text = ref('肖申克的救赎');
const longText = ref('希望让人自由。');
const kind = ref('movie');
const seg = ref('2');
const input = ref('肖申克'); // 预填值：让 clearable 的清空按钮在画廊里可见
const check = ref(false);
const checkOn = ref(true);
const checkDisabled = ref(true);
const checkHint = ref(false);
const checkMixed = ref(false);
/** 开关演示：受控布尔。 */
const switchOn = ref(true);
const disclosureOpen = ref(false);
const tabDemo = ref('basic');
const tabManual = ref('basic');
const sideNavDemo = ref('douban_movie');
const navA = ref('movies');
const navB = ref('records');

const navDemoItems = [
  { value: 'movies', label: '我的电影' },
  { value: 'records', label: '记录镜像' },
  { value: 'gallery', label: '组件画廊' },
];

const kindOptions = [
  { value: 'movie', label: '电影' },
  { value: 'tv', label: '剧集' },
  { value: 'book', label: '图书' },
];
const segOptions = [
  { value: '', label: '全部' },
  { value: '0', label: '未看' },
  { value: '1', label: '想看' },
  { value: '2', label: '看过' },
];

const tableSelected = ref('row-2');
const tableColumns: Array<{ key: string; label: string; align?: 'left' | 'right' }> = [
  { key: 'title', label: '片名' },
  { key: 'year', label: '年份', align: 'right' },
  { key: 'status', label: '状态' },
];
const tableRows: Array<Record<string, unknown>> = [
  { id: 'row-1', title: '肖申克的救赎', year: 1994, status: 2 },
  { id: 'row-2', title: '星际穿越', year: 2014, status: 3 },
  { id: 'row-3', title: '奥本海默', year: 2023, status: 1 },
];
const tableStatusLabels = ['未看', '想看', '看过', '在看'];

function selectTableRow(row: Record<string, unknown>): void {
  tableSelected.value = String(row.id ?? '');
}

/** 分页示例：可点击，验证 emit 与禁用态。 */
const ratingDemo = ref(7);
const ratingSmall = ref(4);
const pagerOffset = ref(0);
function pagerPrev(): void {
  pagerOffset.value = Math.max(0, pagerOffset.value - 50);
}
function pagerNext(): void {
  pagerOffset.value += 50;
}

/** 大数据集分页示例：13,443 条 ⇒ 269 页，演示首页/尾页与「第 X / Y 页」。 */
const PAGER_TOTAL = 13443;
// 首页/尾页示例初始停在最后一页（offset 必须是 50 的整数倍）
const pagerTotalOffset = ref(Math.floor((PAGER_TOTAL - 1) / 50) * 50);
function pagerTotalFirst(): void {
  pagerTotalOffset.value = 0;
}
function pagerTotalLast(): void {
  pagerTotalOffset.value = Math.floor((PAGER_TOTAL - 1) / 50) * 50;
}
</script>

<template>
  <main id="main-content" class="mx-auto max-w-5xl px-4 py-8 text-ink" tabindex="-1">
    <h2 class="m-0 mb-1 font-display text-ui-display">组件画廊</h2>
    <p class="m-0 mb-8 text-ui-body text-muted">
      @umm/web-ui 原语总览（dev-only）。新增组件先在此上架，再进入业务页面。
    </p>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Button</h3>
      <div class="flex flex-wrap items-center gap-2">
        <UiButton variant="primary">主操作</UiButton>
        <UiButton>次级</UiButton>
        <UiButton variant="ghost">幽灵</UiButton>
        <UiButton variant="danger">危险</UiButton>
        <UiButton size="sm">小号</UiButton>
        <UiButton loading>加载中</UiButton>
        <UiButton disabled>禁用</UiButton>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <UiIconButton label="关闭" @click="onIconButtonClick"
          ><span aria-hidden="true">×</span></UiIconButton
        >
        <UiIconButton size="sm" label="小号关闭"><span aria-hidden="true">×</span></UiIconButton>
        <UiIconButton variant="secondary" label="次级图标按钮"
          ><span aria-hidden="true">＋</span></UiIconButton
        >
        <UiIconButton label="禁用图标按钮" disabled><span aria-hidden="true">×</span></UiIconButton>
      </div>
      <p class="m-0 mt-2 text-ui-small text-muted">
        图标按钮：纯图标按钮必须给 <code>label</code>（aria-label），图标本身标 aria-hidden。
      </p>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Tooltip</h3>
      <div class="flex flex-wrap items-center gap-3">
        <UiTooltip label="悬停或聚焦后显示">
          <UiButton variant="secondary">悬停我</UiButton>
        </UiTooltip>
        <UiTooltip label="快捷键：n" describedby>
          <UiButton variant="primary">＋ 新建影片</UiButton>
        </UiTooltip>
      </div>
      <p class="m-0 mt-2 text-ui-small text-muted">
        触发器必须已有可访问名；默认只做视觉重复（不挂 aria-describedby），
        <code>describedby</code> 用于补充信息（快捷键等）。
      </p>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Icon</h3>
      <div class="mb-3 flex flex-wrap items-center gap-4 text-ink">
        <UiIcon v-for="name in ICON_NAMES" :key="name" :name="name" :size="20" />
      </div>
      <div class="mb-2 flex flex-wrap items-end gap-4 text-muted">
        <UiIcon name="check" :size="12" />
        <UiIcon name="check" :size="14" />
        <UiIcon name="check" :size="16" />
        <UiIcon name="check" :size="20" />
        <UiIcon name="check" :size="28" />
      </div>
      <p class="m-0 text-ui-small text-muted">
        图标唯一事实源：24 viewBox / 描边 2（≥28px 装饰 1.6）/ currentColor / aria-hidden。
      </p>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Nav</h3>
      <div class="flex flex-col gap-4">
        <UiNav
          v-model="navA"
          :items="navDemoItems"
          item-data-key="demo"
          label="导航示例（选中第一项）"
        />
        <UiNav
          v-model="navB"
          :items="navDemoItems"
          item-data-key="demo"
          label="导航示例（选中第二项）"
          size="sm"
        />
        <p class="m-0 text-ui-small text-muted">
          roving tabindex：整组一个 Tab 位；←/→ 循环移动焦点，Home/End
          跳首尾，方向键不激活，Enter/Space 才切换。
        </p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Input / Textarea / Select / Field
      </h3>
      <div class="grid gap-4 sm:grid-cols-2">
        <UiField label="片名" hint="支持中英文" for-id="gallery-input-title">
          <UiInput input-id="gallery-input-title" v-model="text" />
        </UiField>
        <UiField label="类型" for-id="gallery-select-kind">
          <UiSelect input-id="gallery-select-kind" v-model="kind" :options="kindOptions" />
        </UiField>
        <UiField label="短评" class="sm:col-span-2" for-id="gallery-textarea-comment">
          <UiTextarea input-id="gallery-textarea-comment" v-model="longText" :rows="2" />
        </UiField>
        <UiInput
          v-model="input"
          shape="pill"
          placeholder="搜索片名…（有值时右侧出现清空按钮）"
          aria-label="搜索"
          clearable
          clear-label="清除搜索"
        >
          <template #prefix>
            <UiIcon name="search" :size="14" />
          </template>
        </UiInput>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Chip / Badge / Segmented
      </h3>
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <UiChip :pressed="true" color="#6d28d9"
          >诺兰导演<span class="text-[11px] opacity-70">4</span></UiChip
        >
        <UiChip color="#047857">高分经典</UiChip>
        <UiChip :interactive="false" :dot="false">title · tmdb</UiChip>
        <UiBadge :status="2">看过</UiBadge>
        <UiBadge :status="1">想看</UiBadge>
        <UiBadge>★ 9.4</UiBadge>
      </div>
      <UiSegmentedControl v-model="seg" :options="segOptions" aria-label="状态" />
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Kbd（快捷键键帽）
      </h3>
      <div class="flex flex-wrap items-center gap-2 text-ui-body text-ink-soft">
        <span>快捷键</span>
        <UiKbd>/</UiKbd>
        <span>聚焦搜索，</span>
        <UiKbd>n</UiKbd>
        <span>添加影片，</span>
        <UiKbd size="md">?</UiKbd>
        <span>帮助</span>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Checkbox
      </h3>
      <div class="flex flex-col gap-4">
        <UiCheckbox v-model="check" label="未选状态" />
        <UiCheckbox v-model="checkOn" label="已选状态" />
        <UiCheckbox v-model="checkDisabled" label="禁用状态（已选）" disabled />
        <UiCheckbox v-model="checkMixed" :indeterminate="true" label="半选（部分选中）" />
        <UiCheckbox
          v-model="checkHint"
          label="带提示"
          hint="扩展采集不会覆盖该字段"
          input-id="gallery-check-hint"
        />
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Skeleton
      </h3>
      <div class="grid gap-6 sm:grid-cols-3">
        <div>
          <UiSkeleton width="100%" height="1rem" />
          <p class="m-0 mt-2 text-ui-small text-muted">单行</p>
        </div>
        <div>
          <UiSkeleton :lines="3" />
          <p class="m-0 mt-2 text-ui-small text-muted">多行（末行 60%）</p>
        </div>
        <div class="rounded-lg border border-line bg-surface p-3">
          <UiSkeleton height="120px" rounded="lg" />
          <UiSkeleton class="mt-3" width="80%" height="14px" />
          <UiSkeleton class="mt-2" width="50%" height="12px" />
          <p class="m-0 mt-2 text-ui-small text-muted">卡片占位</p>
        </div>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Tabs</h3>
      <div class="flex flex-col gap-3">
        <UiTabs
          v-model="tabDemo"
          :items="[
            { value: 'basic', label: '基础' },
            { value: 'form', label: '表单' },
            { value: 'data', label: '数据' },
          ]"
          label="分区分组示例"
        >
          <template #panel-basic>
            <p class="m-0 text-ui-body text-muted">基础分区：Button / Chip / Badge。</p>
          </template>
          <template #panel-form>
            <p class="m-0 text-ui-body text-muted">
              表单分区：Input / Select / Checkbox / Rating。
            </p>
          </template>
          <template #panel-data>
            <p class="m-0 text-ui-body text-muted">数据分区：Table / Pagination / Skeleton。</p>
          </template>
        </UiTabs>
        <UiTabs
          v-model="tabManual"
          :items="[
            { value: 'basic', label: '基础' },
            { value: 'form', label: '表单' },
            { value: 'data', label: '数据' },
          ]"
          label="手动激活示例"
          activation="manual"
        >
          <template #panel-basic>
            <p class="m-0 text-ui-body text-muted">
              手动激活：方向键只移焦点，Enter/Space 才切换。
            </p>
          </template>
          <template #panel-form>
            <p class="m-0 text-ui-body text-muted">表单分区（手动激活）。</p>
          </template>
          <template #panel-data>
            <p class="m-0 text-ui-body text-muted">数据分区（手动激活）。</p>
          </template>
        </UiTabs>
        <p class="m-0 text-ui-small text-muted">
          下划线式标签页：←/→ 自动激活并移动焦点，Home/End 跳首尾；面板 v-show 保留 DOM。
        </p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">SideNav</h3>
      <div class="flex flex-col gap-3">
        <div class="max-w-xs">
          <UiSideNav
            v-model="sideNavDemo"
            :items="[
              { value: 'douban_movie', label: 'douban_movie', count: 13443 },
              { value: 'neodb_movie', label: 'neodb_movie', count: 1155 },
              { value: 'bangumi_tv', label: 'bangumi_tv', count: 2 },
              { value: 'tmdb_movie', label: 'tmdb_movie', count: 92 },
            ]"
            label="侧边导航示例"
          />
        </div>
        <UiSideNav
          :model-value="''"
          :items="[]"
          label="侧边导航空态示例"
          empty-text="镜像为空——先在扩展里配置本地镜像并「立即同步」。"
        />
        <p class="m-0 text-ui-small text-muted">
          竖向列表导航：每项可 Tab 到达（长列表场景），选中项用 aria-current="page" 表达。
        </p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Table</h3>
      <div class="flex flex-col gap-4">
        <UiTable
          :columns="tableColumns"
          :rows="tableRows"
          row-key="id"
          :selected-key="tableSelected"
          aria-label="表格示例（选中行）"
          @row-click="selectTableRow"
        >
          <template #cell-status="{ row }">
            <UiBadge :status="Number(row.status)">
              {{ tableStatusLabels[Number(row.status)] ?? '' }}
            </UiBadge>
          </template>
        </UiTable>
        <UiTable
          :columns="tableColumns"
          :rows="[]"
          row-key="id"
          empty-text="暂无数据"
          aria-label="空表示例"
        />
        <UiTable
          :columns="tableColumns"
          :rows="[]"
          row-key="id"
          loading
          :loading-rows="4"
          aria-label="加载骨架示例"
        />
        <div
          class="max-w-[320px] overflow-x-auto rounded-lg border border-dashed border-line-strong p-1"
        >
          <UiTable
            :columns="tableColumns"
            :rows="tableRows"
            row-key="id"
            aria-label="窄容器横向滚动示例"
            style="min-width: 420px"
          />
        </div>
        <p class="m-0 text-ui-small text-muted">窄容器横向滚动（左右滑动查看完整列）</p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Pagination
      </h3>
      <div class="flex flex-col gap-4">
        <UiPagination
          :offset="pagerOffset"
          :limit="50"
          :has-prev="pagerOffset > 0"
          has-next
          aria-label="分页示例（可点击）"
          @prev="pagerPrev"
          @next="pagerNext"
        />
        <UiPagination
          :offset="pagerTotalOffset"
          :limit="50"
          :total="PAGER_TOTAL"
          :has-prev="pagerTotalOffset > 0"
          :has-next="pagerTotalOffset + 50 < PAGER_TOTAL"
          :page-text="
            '第 ' + (pagerTotalOffset / 50 + 1) + ' / ' + Math.ceil(PAGER_TOTAL / 50) + ' 页'
          "
          aria-label="大数据集分页示例（首页/尾页 + 跳至页码）"
          jumpable
          jump-label="跳至页码"
          jump-range-label="范围"
          @prev="pagerTotalOffset -= 50"
          @next="pagerTotalOffset += 50"
          @first="pagerTotalFirst"
          @last="pagerTotalLast"
          @jump="pagerTotalOffset = $event"
        />
        <UiPagination
          :offset="50"
          :limit="50"
          has-prev
          has-next
          status-label="偏移 50"
          aria-label="分页示例（中段）"
        />
        <UiPagination
          :offset="100"
          :limit="50"
          status-label="第 101–150 条"
          aria-label="分页示例（单页首尾禁用）"
        />
        <UiPagination
          :offset="50"
          :limit="50"
          has-prev
          has-next
          loading
          loading-label="加载中…"
          aria-label="分页示例（加载中）"
        />
        <p class="m-0 text-ui-small text-muted">
          首组可点击（上一页/下一页改变偏移），其余为静态状态演示。
        </p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Rating</h3>
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-6">
          <UiRating v-model="ratingDemo" :max="10" label="评分示例（10 分制）" />
          <UiRating v-model="ratingSmall" :max="5" size="sm" label="评分示例（5 分制小号）" />
        </div>
        <div class="flex flex-wrap items-center gap-6">
          <UiRating :model-value="0" :max="10" label="未评分示例" value-text="未评分" />
          <UiRating :model-value="8" :max="10" disabled label="禁用示例" />
          <UiRating :model-value="3" :max="5" :show-value="false" label="不显示数值示例" />
        </div>
        <p class="m-0 text-ui-small text-muted">
          可点击评分；点击当前分值清零；聚焦后用 ←/→/Home/End/PageUp/PageDown 调整（role="slider"
          单焦点）。
        </p>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Alert / EmptyState
      </h3>
      <div class="grid gap-3">
        <UiAlert tone="error" role="alert">错误：服务不可达</UiAlert>
        <UiAlert tone="warn">警告：数据已被更新</UiAlert>
        <UiAlert tone="info">提示：内存演示数据</UiAlert>
        <div class="rounded-lg border border-line bg-surface-2">
          <UiEmptyState title="还没有影片" hint="先添加一部，或从记录镜像同步。">
            <template #icon>
              <UiIcon class="text-muted" name="film" :size="28" :stroke-width="1.6" />
            </template>
            <template #action>
              <UiButton variant="primary">＋ 添加影片</UiButton>
            </template>
          </UiEmptyState>
        </div>
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
        Disclosure / Card / Separator
      </h3>
      <div class="flex flex-col gap-4">
        <UiDisclosure v-model="disclosureOpen" label="更多影片信息">
          <p class="m-0 text-ui-body text-muted">
            可用 Enter 或 Space 展开和收起；面板保持挂载，并在收起时从焦点顺序中移除。
          </p>
        </UiDisclosure>
        <UiSeparator />
        <UiCard>
          <UiCardHeader>
            <h4 class="m-0 text-ui-title font-semibold">卡片标题</h4>
            <span class="text-ui-small text-muted">CardHeader</span>
          </UiCardHeader>
          <UiCardContent>
            <p class="m-0 text-ui-body text-muted">
              CardContent 提供内边距，卡片外壳负责表面、描边与阴影。
            </p>
          </UiCardContent>
        </UiCard>
        <div class="flex h-10 items-center gap-3 text-ui-small text-muted">
          <span>左侧内容</span>
          <UiSeparator orientation="vertical" />
          <span>右侧内容</span>
        </div>
        <p class="m-0 text-ui-small text-muted">
          分隔线默认是装饰性的；内容分组需要语义时可传入 <code>:decorative="false"</code>。
        </p>
        <UiSeparator orientation="horizontal" :decorative="false" />
      </div>
    </section>

    <section class="mb-8">
      <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Switch</h3>
      <div class="flex flex-wrap items-center gap-6">
        <UiSwitch v-model="switchOn" aria-label="开关演示" />
        <UiSwitch :model-value="true" aria-label="已开启" />
        <UiSwitch :model-value="true" disabled aria-label="禁用开" />
        <UiSwitch :model-value="false" size="sm" aria-label="小尺寸" />
      </div>
    </section>
    <GalleryOverlays />
  </main>
</template>
