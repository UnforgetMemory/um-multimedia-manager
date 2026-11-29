<script setup lang="ts">
/**
 * 画廊 · 浮层类原语（对话框 / 抽屉 / 二次确认 / 轻提示）。
 *
 * 从 GalleryView 拆出：这些演示各自持有开关状态，与页面级展示原语无关；
 * 同时让画廊主文件回到 600 行尺寸门禁以内。
 */
import { ref } from 'vue';
import { UiButton, UiConfirmDialog, UiDialog, UiDrawer, pushToast } from '@umm/web-ui';

const dialogOpen = ref(false);
const confirmOpen = ref(false);
const drawerOpen = ref(false);
</script>

<template>
  <section class="mb-8">
    <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">
      Dialog / Drawer
    </h3>
    <div class="flex gap-2">
      <UiButton @click="dialogOpen = true">打开对话框</UiButton>
      <UiButton @click="drawerOpen = true">打开抽屉</UiButton>
      <UiButton variant="danger" @click="confirmOpen = true">危险操作二次确认</UiButton>
    </div>
    <UiDialog
      :open="dialogOpen"
      title="对话框示例"
      description="读屏会先播标题，再播这段用途说明（aria-describedby）。"
      @close="dialogOpen = false"
    >
      <p class="mb-4 text-ui-body text-ink-soft">焦点陷阱、Escape 关闭、遮罩点击关闭。</p>
      <div class="flex justify-end gap-2">
        <UiButton variant="ghost" @click="dialogOpen = false">取消</UiButton>
        <UiButton variant="primary" @click="dialogOpen = false">确定</UiButton>
      </div>
    </UiDialog>
    <UiConfirmDialog
      :open="confirmOpen"
      title="删除标注「诺兰导演」？"
      hint="该标注会从 4 部影片上移除，且不可撤销。"
      confirm-label="删除"
      cancel-label="取消"
      tone="danger"
      @cancel="confirmOpen = false"
      @confirm="
        confirmOpen = false;
        pushToast('已删除（示例）', { tone: 'success' });
      "
    />
    <UiDrawer :open="drawerOpen" label="抽屉示例" @close="drawerOpen = false">
      <h2 class="mb-2 font-display text-ui-title-lg">抽屉标题</h2>
      <p class="mb-4 text-ui-body text-ink-soft">窄屏自动占满视口，桌面侧滑 560px。</p>
      <UiButton variant="primary" @click="drawerOpen = false">关闭抽屉</UiButton>
    </UiDrawer>
  </section>

  <section class="mb-8">
    <h3 class="m-0 mb-3 text-ui-small font-bold tracking-widest text-muted uppercase">Toast</h3>
    <div class="flex flex-wrap gap-2">
      <UiButton @click="pushToast('普通提示', { tone: 'info' })">info</UiButton>
      <UiButton @click="pushToast('保存成功', { tone: 'success' })">success</UiButton>
      <UiButton @click="pushToast('数据已被更新', { tone: 'warn' })">warn</UiButton>
      <UiButton @click="pushToast('服务不可达', { tone: 'error' })">error</UiButton>
      <UiButton variant="ghost" @click="pushToast('不自动关闭', { duration: 0 })">常驻</UiButton>
      <UiButton
        @click="
          pushToast('已删除标注：诺兰导演', {
            tone: 'success',
            actionLabel: '撤销',
            onAction: () => pushToast('已撤销删除（示例）', { tone: 'info' }),
          })
        "
      >
        带行动按钮
      </UiButton>
    </div>
  </section>
</template>
