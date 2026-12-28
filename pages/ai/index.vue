<template>
  <view class="assistant" data-brand="neutral" data-context="product">
    <view class="hub-body">
      <view class="hub-nav" :style="navStyle">服务助手</view>
      <view class="concierge" :class="{ compact: enabledTools.length < 2 }">
        <image class="vault" src="/static/home_vault_bg.jpg" mode="aspectFill" aria-hidden="true" />
        <image class="crystal" src="/static/ai_concierge_orb.png" mode="aspectFit" aria-hidden="true" />
        <view class="intro">
          <view class="greeting"><text class="brand">{{ activeSetting.appName }}</text><text class="role">· 智能助手</text></view>
          <text class="description">{{ description }}</text>
        </view>
        <view v-if="enabledTools.length" class="prompts">
          <button v-for="item in enabledTools" :key="item.featureKey" class="tap prompt" @click="ask(item)">
            {{ item.question }}<image class="prompt-arrow" src="/static/home_arrow.png" mode="aspectFit" />
          </button>
        </view>
      </view>

      <view v-if="functionList.length" class="capabilities" :class="{ single: functionList.length === 1 }">
        <button v-for="item in functionList" :key="item.featureKey" class="tap panel capability" @click="navigateToFunction(item)">
          <view class="tile" :class="item.tone"><image class="symbol" :src="item.icon" mode="aspectFit" /></view>
          <view class="tool-copy"><text class="tool-name">{{ item.title }}</text><text class="subline">{{ item.desc }}</text></view>
          <image class="tool-arrow" src="/static/user_arrow.png" mode="aspectFit" />
        </button>
      </view>

      <view v-if="dynamicServices.length" class="services">
        <view class="services-heading">企业推荐服务</view>
        <view class="panel service-group">
          <button v-for="item in dynamicServices" :key="item.id" class="tap service-row" @click="navigateToFunction(item)">
            <view class="service-tile">
              <image class="service-icon" :src="item.icon" mode="aspectFit" @error="item.icon = defaultIcon" />
            </view>
            <view class="service-copy">
              <text class="service-name">{{ item.title }}</text>
              <text v-if="item.desc" class="subline">{{ item.desc }}</text>
            </view>
            <image class="arrow" src="/static/user_arrow.png" mode="aspectFit" />
          </button>
        </view>
      </view>
      <view v-else-if="!loading && !functionList.length" class="service-note">
        {{ enabledTools.length ? '登录后即可使用' : '暂无可用服务' }}
      </view>
    </view>
    <tabbar />
  </view>
</template>

<script>
import tabbar from '@/components/tabbar/tabbar.vue';
import { getServiceTypeList } from '@/api/content.js';
import { mapState } from 'vuex';
import setting from '@/config/setting.js';

export default {
  components: { tabbar },
  computed: {
    ...mapState(['token', 'brandConfig']),
    activeSetting() {
      return this.brandConfig || this.setting;
    },
    enabledTools() {
      return this.baseFunctionList.filter(item => this.activeSetting[item.featureKey] !== false);
    },
    functionList() {
      return this.enabledTools.filter(item => !item.requireToken || (this.token && this.token.trim() !== ''));
    },
    description() {
      if (this.enabledTools.length === 2) return '合同审查、智能起草与合规咨询，随时协助';
      if (this.enabledTools.length) return this.enabledTools[0].featureKey === 'contractAuditEnabled'
        ? '上传合同，查看条款修改建议' : '说说签约需求，起草一份合同';
      return this.dynamicServices.length ? '选择企业服务，查看办理详情' : '';
    },
  },
  data() {
    return {
      setting,
      navStyle: '',
      defaultIcon: '/static/ai_service_default.png',
      baseFunctionList: [
        {
          title: '合同审查',
          desc: '找出风险条款',
          question: '这份合同有哪些风险？',
          tone: 'ice',
          icon: '/static/ai_audit.png',
          path: '/pages/contract/audit/index',
          isFixed: true,
          requireToken: true,
          featureKey: 'contractAuditEnabled',
        },
        {
          title: '生成合同',
          desc: '按需求起草初稿',
          question: '怎么起草采购合同？',
          tone: 'iris',
          icon: '/static/home_feature_generate.png',
          path: '/pages/user/file/aiGenerate',
          isFixed: true,
          requireToken: true,
          featureKey: 'aiContractEnabled',
        },
      ],
      dynamicServices: [],
      loading: false,
    };
  },
  onShow() {
    // #ifdef MP-WEIXIN
    uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#e1edff' });
    const sys = uni.getSystemInfoSync();
    const menu = uni.getMenuButtonBoundingClientRect() || {};
    const top = menu.top || (sys.statusBarHeight || 0) + 6;
    const reserve = menu.left && sys.windowWidth ? Math.max(96, sys.windowWidth - menu.left + 12) : 104;
    this.navStyle = `padding-top: ${top}px; padding-right: ${reserve}px; min-height: ${menu.height || 32}px`;
    // #endif
  },
  mounted() {
    this.getServiceTypes();
  },
  methods: {
    ask(item) {
      if (this.functionList.some(tool => tool.featureKey === item.featureKey)) return this.navigateToFunction(item);
      uni.showToast({ title: '登录后即可使用', icon: 'none' });
    },
    serviceIcon(src) {
      // 推荐服务只加载本站位图，未配置或旧图床地址统一使用本地服务图标。
      return typeof src === 'string' && /^\/(?![\\/])[^?#]+\.(?:png|jpe?g)(?:[?#]|$)/i.test(src) ? src : this.defaultIcon;
    },
    async getServiceTypes() {
      this.loading = true;
      try {
        const res = await getServiceTypeList();
        let services = [];
        if (Array.isArray(res)) {
          services = res;
        } else if (res && res.code === 0 && res.data) {
          services = res.data;
        }
        this.dynamicServices = services.map(service => ({
          title: service.title,
          desc: service.desc || service.description || '',
          icon: this.serviceIcon(service.iconUrl),
          path: '',
          id: service.id,
          isFixed: false,
        }));
      } catch (error) {
        console.error('获取服务类型列表异常:', error);
      } finally {
        this.loading = false;
      }
    },
    navigateToFunction(item) {
      if (item.isFixed && item.path) {
        uni.navigateTo({ url: item.path });
      } else if (item.id) {
        uni.navigateTo({ url: `/pages/content/service-detail?id=${item.id}` });
      } else {
        uni.showToast({ title: '功能开发中...', icon: 'none' });
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.assistant {
  @include signing-palette;
  --ds-color-canvas: #f4f7fc;
  --ds-color-muted: #{mix($uni-color-paragraph, $uni-bg-color, 90%)};
  --ds-color-ice: #edf3fa;
  --ds-color-iris: #f2effb;
  --ds-panel-shadow: 0 8px 24px rgba(24, 58, 130, .055), 0 0 0 1px rgba(37, 104, 240, .07);
  min-height: 100vh;
  background: linear-gradient(180deg, #e1edff, #edf4ff 340rpx, var(--ds-color-canvas) 660rpx);
  color: var(--ds-color-ink);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 26rpx;
  line-height: 1.45;
  word-break: break-word;
}
.hub-body {
  box-sizing: border-box;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  padding: 0 30rpx 164rpx;
  padding-bottom: calc(164rpx + env(safe-area-inset-bottom));
}
.hub-nav {
  display: flex;
  align-items: center;
  box-sizing: content-box;
  min-height: 66rpx;
  padding: 26rpx 0 24rpx;
  /* #ifdef H5 */
  padding-top: calc(26rpx + env(safe-area-inset-top));
  /* #endif */
  font-size: 35rpx;
  font-weight: 700;
  line-height: 1.3;
}
.tap {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-width: 0;
  margin: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  white-space: normal;
  &::after { border: none; }
  &:active { opacity: .78; }
  &:focus-visible { outline: 2px solid var(--ds-color-ink); outline-offset: 2px; }
}
.panel {
  background: var(--ds-color-panel);
  border-radius: 32rpx;
  box-shadow: var(--ds-panel-shadow);
}
.concierge {
  position: relative;
  overflow: hidden;
  padding: 36rpx 32rpx 32rpx;
  border-radius: 32rpx;
  color: var(--ds-color-panel);
  background: var(--ds-color-primary);
  box-shadow: 0 10px 24px rgba(34, 98, 232, .18);
  &::after { content: ''; position: absolute; inset: 0; box-shadow: var(--ds-shadow-edge); border-radius: inherit; pointer-events: none; }
}
.vault { position: absolute; left: 0; top: 0; width: 100%; height: 100%; opacity: .76; }
.concierge::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background-image: linear-gradient(105deg, rgba(17, 62, 168, .41), rgba(12, 48, 145, .27) 68%, transparent);
}
.crystal { position: absolute; z-index: 2; width: 262rpx; height: 262rpx; right: 12rpx; bottom: 16rpx; }
.compact .crystal { width: 182rpx; height: 182rpx; right: 22rpx; bottom: 50%; transform: translateY(50%); }
.compact .intro { min-height: 112rpx; }
.compact .greeting { max-width: 68%; }
.compact .prompts { margin-top: 12rpx; }
.intro, .prompts { position: relative; z-index: 3; }
.intro { min-height: 134rpx; }
.greeting { display: flex; font-size: 34rpx; font-weight: 650; align-items: center; max-width: 74%; }
.brand { display: block; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-right: 10rpx; }
.role { flex: none; white-space: nowrap; }
.description { display: block; width: 64%; font-size: 24rpx; margin-top: 12rpx; line-height: 1.6; text-wrap: balance; }
.prompts { display: flex; flex-direction: column; align-items: flex-start; gap: 16rpx; margin-top: 28rpx; }
.prompt {
  background: transparentize(darken($uni-color-primary, 32%), .76);
  color: var(--ds-color-panel);
  border: 1px solid var(--ds-color-frost);
  font-size: 24rpx;
  padding: 0 20rpx 0 24rpx;
  border-radius: 42rpx;
  min-height: 72rpx;
  &:focus-visible { outline-color: var(--ds-color-panel); }
}
.prompt-arrow { flex: none; width: 28rpx; height: 28rpx; margin-left: 16rpx; }
.capabilities { display: flex; gap: 22rpx; margin-top: 26rpx; }
.capability { flex: 1 1 0; flex-direction: column; align-items: flex-start; padding: 28rpx 30rpx 30rpx; position: relative; }
.tile, .service-tile { display: flex; align-items: center; justify-content: center; flex: none; width: 88rpx; height: 88rpx; border-radius: 26rpx; }
.ice, .service-tile { background: var(--ds-color-ice); }
.iris { background: var(--ds-color-iris); }
.symbol { width: 54rpx; height: 54rpx; }
.tool-copy { margin-top: 20rpx; }
.tool-name { display: block; font-size: 31rpx; font-weight: 650; }
.subline { display: block; margin-top: 5rpx; color: var(--ds-color-muted); font-size: 23rpx; }
.tool-arrow, .arrow { width: 28rpx; height: 28rpx; flex: none; }
.tool-arrow { position: absolute; top: 38rpx; right: 28rpx; }
.single {
  .capability { flex-direction: row; align-items: center; }
  .tool-copy { flex: 1; margin: 0 20rpx; }
  .tool-arrow { position: static; }
}
.services-heading { margin: 36rpx 6rpx 20rpx; font-size: 32rpx; font-weight: 650; }
.service-group { padding: 0 28rpx; }
.service-row { width: 100%; padding: 26rpx 0; gap: 22rpx; }
.service-row + .service-row { border-top: 1px solid var(--ds-color-line); }
.service-tile { width: 76rpx; height: 76rpx; border-radius: 22rpx; }
.service-icon { width: 46rpx; height: 46rpx; }
.service-copy { min-width: 0; flex: 1; }
.service-name { display: block; font-size: 28rpx; font-weight: 600; }
.service-note { margin: 48rpx 0; text-align: center; color: var(--ds-color-muted); }
</style>
