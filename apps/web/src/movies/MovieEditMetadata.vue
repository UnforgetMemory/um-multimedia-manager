<script setup lang="ts">
/**
 * 详情抽屉编辑模式的「元数据」表单区：从 MovieDetail 抽出（尺寸门禁 ≤600 行）。
 * 纯表单渲染：状态由父级 reactive `form` 承载（对象引用传入，子组件只改字段），
 * 年份/片长错误文案与 invalid 语义原样透传。
 */
import { useI18n } from '../i18n';
import { UiField, UiInput, UiTextarea } from '@umm/web-ui';
import type { MediaSeason } from '@umm/contracts/api-media';
import { kindHasRuntime } from './media-kind-presentation';
import TvSeasonsEditor from './TvSeasonsEditor.vue';

export interface MetadataForm {
  title: string;
  originalTitle: string;
  year: string;
  runtime: string;
  genres: string;
  /** 剧集季/集/特别篇（仅 tv 使用）。 */
  seasons: MediaSeason[];
  posterUrl: string;
  summary: string;
}

defineProps<{
  form: MetadataForm;
  kind: string;
  yearError: string;
  runtimeError: string;
}>();

const { t } = useI18n();
</script>

<template>
  <section class="mv-section">
    <h3>{{ t('mv.detail.metadata') }}</h3>
    <UiField :label="t('mv.detail.titleField')" for-id="mv-title" :hint="t('mv.detail.titleHint')">
      <UiInput input-id="mv-title" v-model="form.title" />
    </UiField>
    <UiField :label="t('mv.detail.originalTitle')" for-id="mv-original">
      <UiInput input-id="mv-original" v-model="form.originalTitle" />
    </UiField>
    <div class="mv-row">
      <UiField class="flex-1" :label="t('mv.detail.year')" for-id="mv-year" :error="yearError">
        <UiInput
          input-id="mv-year"
          v-model="form.year"
          type="number"
          :invalid="Boolean(yearError)"
        />
      </UiField>
      <UiField
        v-if="kindHasRuntime(kind)"
        class="flex-1"
        :label="kind === 'tv' ? t('mv.detail.runtime.tv') : t('mv.detail.runtime')"
        for-id="mv-runtime"
        :error="runtimeError"
      >
        <UiInput
          input-id="mv-runtime"
          v-model="form.runtime"
          type="number"
          :invalid="Boolean(runtimeError)"
        />
      </UiField>
    </div>
    <TvSeasonsEditor v-if="kind === 'tv'" v-model="form.seasons" />
    <UiField
      :label="
        kind === 'music'
          ? t('mv.detail.genres.music')
          : kind === 'book'
            ? t('mv.detail.genres.book')
            : t('mv.detail.genresHint')
      "
      for-id="mv-genres"
    >
      <UiInput input-id="mv-genres" v-model="form.genres" />
    </UiField>
    <UiField :label="t('mv.detail.posterUrl')" for-id="mv-poster">
      <UiInput input-id="mv-poster" v-model="form.posterUrl" />
    </UiField>
    <UiField :label="t('mv.detail.summary')" for-id="mv-summary">
      <UiTextarea input-id="mv-summary" v-model="form.summary" />
    </UiField>
  </section>
</template>
