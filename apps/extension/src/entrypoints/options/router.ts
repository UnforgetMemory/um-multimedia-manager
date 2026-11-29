import { createRouter, createWebHashHistory } from 'vue-router';

const router = createRouter({
  history: createWebHashHistory(),
  /**
   * 切换 tab 回顶部；浏览器前进/后退恢复原位置（避免「滚动丢失」）。
   * 后退时目标 tab 的异步子页需要一点时间展开内容，否则恢复 scrollTo 会被
   * 较短文档钳到 0；稍等一拍再滚（仍返回 savedPosition，滚动由 router 执行）。
   */
  async scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) {
      await new Promise((resolve) => setTimeout(resolve, 160));
      return savedPosition;
    }
    return { left: 0, top: 0 };
  },
  routes: [
    {
      path: '/',
      redirect: '/overview',
    },
    {
      path: '/overview',
      name: 'overview',
      component: () => import('./tabs/OverviewTab.vue'),
    },
    {
      path: '/rating',
      name: 'rating',
      component: () => import('./tabs/RatingTab.vue'),
    },
    {
      path: '/linked',
      name: 'linked',
      component: () => import('./tabs/LinkedTab.vue'),
    },
    {
      path: '/sync',
      name: 'sync',
      component: () => import('./tabs/SyncTab.vue'),
    },
    {
      path: '/appearance',
      name: 'appearance',
      component: () => import('./tabs/AppearanceTab.vue'),
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('./tabs/SettingsTab.vue'),
    },
  ],
});

export default router;
