<template>
  <view class="portal-launch-page">
    <!-- #ifdef MP-WEIXIN -->
    <web-view v-if="launchUrl" :src="launchUrl"></web-view>
    <!-- #endif -->
    <view v-if="!launchUrl" class="launch-state">
      <view class="state-title">{{ error ? '暂时无法进入商业平台' : '正在创建安全入口' }}</view>
      <view class="state-copy">{{ error || '一次性入口 60 秒内有效，请稍候。' }}</view>
      <view v-if="error" class="retry" @click="load">重试</view>
    </view>
  </view>
</template>

<script>
import { issueOfficialCommercialSsoCode } from '@/api/brand-config.js';

export default {
  data() {
    return { launchUrl: '', error: '' };
  },
  onLoad() {
    this.load();
  },
  methods: {
    load() {
      this.error = '';
      issueOfficialCommercialSsoCode().then(data => {
        if (!data || !data.launchUrl) throw new Error('商业平台入口未返回');
        this.launchUrl = data.launchUrl;
        // #ifdef H5
        window.location.replace(this.launchUrl);
        // #endif
      }).catch(error => {
        this.error = error && error.message ? error.message : '当前实例未开放商业平台联动，请联系管理员。';
      });
    },
  },
};
</script>

<style lang="scss" scoped>
.portal-launch-page { min-height: 100vh; background: #f5f7fa; }
.launch-state { padding: 180rpx 56rpx 0; text-align: center; }
.state-title { color: #222; font-size: 34rpx; font-weight: 600; }
.state-copy { color: #777; font-size: 26rpx; line-height: 1.7; margin-top: 18rpx; }
.retry { display: inline-flex; align-items: center; justify-content: center; min-width: 180rpx; height: 76rpx; margin-top: 40rpx; border-radius: 8rpx; background: #165dff; color: #fff; font-size: 28rpx; }
</style>
