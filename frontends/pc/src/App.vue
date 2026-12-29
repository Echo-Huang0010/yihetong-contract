<template>
  <a-config-provider :locale="locale">
    <router-view />
    <global-setting />
    <client-only v-if="isDev">
      <stagewise-toolbar :config="stagewiseConfig" />
    </client-only>
  </a-config-provider>
</template>

<script lang="ts" setup>
  import { computed, defineAsyncComponent, onMounted } from 'vue';
  import enUS from '@arco-design/web-vue/es/locale/lang/en-us';
  import zhCN from '@arco-design/web-vue/es/locale/lang/zh-cn';
  import GlobalSetting from '@/components/global-setting/index.vue';
  import useLocale from '@/hooks/locale';
  import { useAppStore } from '@/store';

  const appStore = useAppStore();

  // 仅在开发环境中导入stagewise
  const isDev = import.meta.env.VITE_ENABLE_STAGEWISE === 'true';
  
  // stagewise配置
  const stagewiseConfig = {
    plugins: []
  };

  // 异步导入stagewise工具栏组件
  const StagewiseToolbar = isDev 
    ? defineAsyncComponent(() => import('@stagewise/toolbar-vue').then(mod => mod.StagewiseToolbar))
    : null;

  // 创建一个简单的ClientOnly组件
  const ClientOnly = defineAsyncComponent(() => import('./components/ClientOnly.vue'));

  const { currentLocale } = useLocale();
  const locale = computed(() => {
    switch (currentLocale.value) {
      case 'zh-CN':
        return zhCN;
      case 'en-US':
        return enUS;
      default:
        return enUS;
    }
  });

  onMounted(() => {
    appStore.fetchBrandConfig();
  });
</script>
