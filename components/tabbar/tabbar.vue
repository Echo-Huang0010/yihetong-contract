<template>
  <view class="sign-nav" data-brand="neutral" data-context="product">
    <view class="nav-items" :class="{ 'single-left': items.length === 4 && items[1].center }">
      <button v-for="item in items" :key="item.pagePath" class="nav-item"
        :class="{ selected: activeTab === item.pagePath, unavailable: item.center && !signTarget }"
        :aria-current="activeTab === item.pagePath ? 'page' : 'false'" :aria-disabled="item.center && !signTarget"
        @click="selectItem(item)">
        <view class="nav-symbol" :class="{ 'nav-stamp': item.center }">
          <image class="nav-icon" :src="activeTab === item.pagePath && item.activeIcon ? item.activeIcon : item.icon" mode="aspectFit" />
        </view>
        <text>{{ item.text }}</text>
      </button>
    </view>
  </view>
</template>

<script>
import { mapState } from 'vuex';

const entries = [
  { text: '首页', pagePath: '/pages/home/index', icon: '/static/tabbar_home.png', activeIcon: '/static/tabbar_home_active.png' },
  { text: '服务助手', pagePath: '/pages/ai/index', icon: '/static/tabbar_service.png', activeIcon: '/static/tabbar_service_active.png', featureKey: 'serviceAssistantEnabled' },
  { text: '发起签署', pagePath: '/pages/contract/sign/index', icon: '/static/tabbar_sign.png', featureKey: 'startContractEnabled', center: true },
  { text: '合同管理', pagePath: '/pages/contract/index', icon: '/static/tabbar_contract.png', activeIcon: '/static/tabbar_contract_active.png' },
  { text: '我的', pagePath: '/pages/user/index', icon: '/static/tabbar_user.png', activeIcon: '/static/tabbar_user_active.png' },
];

export default {
  props: {
    // 首页根据当前身份的余额、认证和授权状态指定目标，空字符串表示暂不可发起。
    signUrl: { type: String, default: '/pages/contract/sign/index' },
  },
  data() {
    return { activeTab: '' };
  },
  computed: {
    ...mapState(['brandConfig', 'token', 'userInfo', 'licenseStatus']),
    items() {
      return entries.filter(item => !item.featureKey || !this.brandConfig || this.brandConfig[item.featureKey] !== false);
    },
    signTarget() {
      if (this.activeTab === '/pages/home/index') return this.signUrl;
      if (!this.token) return '/pages/login/login';
      if (this.userInfo && !this.userInfo.authentication) return '/pages/user/personal/Certification';
      const status = this.licenseStatus;
      if (status && (status.configured === false || status.startContractAllowed === false)) return '';
      return this.signUrl;
    },
  },
  created() {
    uni.hideTabBar();
    const pages = getCurrentPages();
    const current = pages[pages.length - 1];
    if (current) this.activeTab = '/' + current.route;
    this.$nextTick(this.ensureActiveTab);
  },
  watch: {
    items: 'ensureActiveTab',
  },
  methods: {
    ensureActiveTab() {
      // 隐藏中的服务助手页不能把当前页强制切回首页。
      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      if (this.activeTab === '/pages/ai/index' && current && '/' + current.route === this.activeTab &&
          !this.items.some(item => item.pagePath === this.activeTab)) {
        this.common.switchTab('/pages/home/index');
      }
    },
    selectItem(item) {
      if (item.center) {
        if (this.signTarget) this.common.navigateTo(this.signTarget);
      } else if (item.pagePath !== this.activeTab) {
        this.common.switchTab(item.pagePath);
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.sign-nav {
  @include signing-palette;
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 999;
  overflow: visible;
  background: var(--ds-color-panel, white);
  /* #ifdef H5 */
  --ds-nav-glass: rgba(255, 255, 255, .92);
  background: var(--ds-nav-glass);
  background-image: linear-gradient(to bottom, transparent 65%, var(--ds-color-panel, white));
  -webkit-backdrop-filter: blur(20px);
  backdrop-filter: blur(20px);
  /* #endif */
  border-top: 1px solid var(--ds-color-line, lightgray);
  box-shadow: var(--ds-shadow-nav, none);
  padding-bottom: constant(safe-area-inset-bottom);
  padding-bottom: env(safe-area-inset-bottom);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.nav-items { display: flex; max-width: 560px; margin: 0 auto; }
.nav-item {
  flex: 1 1 0;
  min-width: 0;
  height: 122rpx;
  padding: 0 0 10rpx;
  overflow: visible;
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  border-radius: 0;
  background: transparent;
  color: var(--ds-color-subtle, dimgray);
  font: inherit;
  font-size: 22rpx;
  line-height: 1.4;
  white-space: nowrap;
  &::after { border: none; }
  &:active { opacity: .72; }
  &.unavailable .nav-stamp { background: var(--ds-color-subtle, dimgray); box-shadow: none; }
  &:focus-visible { outline: 2px solid var(--ds-color-ink, black); outline-offset: -2px; }
}
// 仅隐藏助手时，左侧首页占两列，方章仍对齐屏幕中线。
.single-left .nav-item:first-child { flex-grow: 2; }
.nav-symbol {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64rpx;
  height: 64rpx;
  margin-bottom: 4rpx;
}
.nav-icon { width: 48rpx; height: 48rpx; }
.selected { color: var(--ds-color-primary, #2264ec); font-weight: 650; }
.nav-stamp {
  --ds-stamp-shadow: 0 8rpx 20rpx rgba(26, 82, 206, .3);
  flex: none;
  width: 88rpx;
  height: 88rpx;
  margin-bottom: 6rpx;
  background: var(--ds-metal, #2264ec);
  box-shadow: var(--ds-shadow-edge, inset 0 1px transparent), var(--ds-stamp-shadow);
  border-radius: 28rpx;
  .nav-icon { width: 56rpx; height: 56rpx; }
}
</style>
