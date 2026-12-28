<template>
  <view class="workspace" data-brand="neutral" data-context="product">
    <view class="stage" :style="safeTopStyle">
      <view class="identity-row" :style="brandBarStyle">
        <view class="brand-mark">
          <text v-if="logoVisibility.showFallback" class="brand-initial">{{ brandInitial }}</text>
          <image v-if="logoVisibility.showImage" :key="homeLogo" class="logo-image"
            :class="{ 'logo-ready': logoVisibility.imageReady }" :src="homeLogo" :data-logo-source="homeLogo"
            mode="aspectFit" @load="onLogoLoad" @error="onLogoError" />
        </view>
        <view class="brand-copy">
          <text class="app-title">{{ activeSetting.appName }}</text>
        </view>
        <!-- #ifndef MP-WEIXIN -->
        <button v-if="token && verified" class="tap role-switch" @click="navigateTo('/pages/user/setting/changeIdentity')">
          <image class="switch-icon" src="/static/home_switch.png" mode="aspectFit" />
          {{ enterprise ? '切换身份' : '切换企业' }}
        </button>
        <!-- #endif -->
      </view>

      <view v-if="licenseMessage" class="license-notice" role="status">
        <view class="alert-symbol">!</view><text>{{ licenseMessage }}</text>
      </view>
      <view class="overview">
        <banner v-if="bannerImages.length" :sources="bannerImages" @failed="excludeBanner" />
        <view v-if="token" class="account">
          <view v-if="userInfo" class="account-heading">
            <text v-if="accountName" class="account-name">{{ accountName }}</text>
            <view class="heading-right">
              <view class="role-badge" :class="{ verified }">
                <image v-if="verified" src="/static/home_verified.png" class="small-icon" mode="aspectFit" />
                {{ identityLabel }}
              </view>
              <!-- #ifdef MP-WEIXIN -->
              <button v-if="verified" class="tap role-switch-inline" @click="navigateTo('/pages/user/setting/changeIdentity')">
                {{ enterprise ? '切换' : '切企业' }}
              </button>
              <!-- #endif -->
            </view>
          </view>
          <view v-else-if="profileFailed" class="profile-error">
            <text>身份信息暂不可用 · </text>
            <button class="tap retry" @click="init">点此重试</button>
          </view>
          <view v-else class="profile-placeholder" aria-label="正在加载身份信息"></view>
        </view>
        <view class="stage-columns" :class="{ 'without-start': token && !canStart }">
          <view v-if="!token" class="guest">
            <text class="guest-title">{{ subtitle }}</text>
            <view v-if="giftMessage" class="gift">
              <image src="/static/home_gift.png" class="small-icon" mode="aspectFit" />
              <text class="gift-message">{{ giftMessage }}</text>
            </view>
          </view>
          <view v-else class="balance-main">
            <text class="balance-label">可用合同余量</text>
            <view class="balance-row">
              <view class="balance-figure">
                <text class="balance-value" :class="{ medium: remainingCount >= 1000, compact: remainingCount >= 100000 }">{{ remainingCount == null ? '—' : remainingCount }}</text>
                <text class="balance-unit">份</text>
              </view>
              <button v-if="lowQuota && rechargeEnabled" class="tap quota-link" @click="navigateTo(packageUrl)">
                去补充<view class="chevron"></view>
              </button>
              <text v-else-if="lowQuota" class="quota-advice">联系管理员分配</text>
            </view>
          </view>
          <view v-if="profileLoading && canStart" class="action-placeholder" aria-hidden="true"></view>
          <button v-else-if="!token || canStart" class="tap sign-action"
            :class="{ 'login-action': !token, 'retry-action': profileFailed, unavailable: !!signHint }"
            :aria-disabled="!!signHint" @click="openSigning()">
            <text class="action-title">{{ !token ? '立即登录' : profileFailed ? '身份加载失败' : '发起签署' }}</text>
            <image v-if="!token || signUrl" class="arrow-icon" src="/static/home_arrow.png" mode="aspectFit" />
          </button>
          <text v-if="canStart && signHint" class="action-desc">{{ signHint }}</text>
          <image class="desk-art" src="/static/home_ink.png" mode="aspectFit" aria-hidden="true" />
        </view>
        <navigator v-if="token && userInfo && !verified" class="tap auth-note" url="/pages/user/personal/Certification" hover-class="none">
          尚未完成实名认证<view class="note-link">去认证<view class="chevron"></view></view>
        </navigator>
        <view v-if="token" class="stats" :class="{ 'long-counts': hasLongCounts }">
          <button v-for="stat in stats" :key="stat.type" class="tap stat-item"
            :class="{ 'task-reminder': stat.type === 2 && stat.value > 0 }" @click="switchTab(stat.type)">
            <text class="stat-value">{{ stat.value }}</text>
            <view class="stat-label">{{ stat.label }}<view class="chevron"></view></view>
          </button>
        </view>
      </view>
    </view>
    <view class="home">
      <view v-if="tools.length" class="tool-layout" :class="{ 'few-tools': tools.length < 3 }">
        <button v-for="tool in tools" :key="tool.path" class="tap tool" @click="navigateTo(tool.path)">
          <image class="tool-icon" :src="tool.icon" mode="aspectFit" />
          <view class="tool-copy">
            <text class="action-title">{{ tool.title }}</text>
            <text v-if="tools.length < 3" class="tool-detail">{{ tool.detail }}</text>
          </view>
        </button>
      </view>
      <navigator class="document-section" url="/pages/user/template/document-list" hover-class="none">
        <image class="document-illustration" src="/static/home_folio.png" mode="aspectFit" aria-hidden="true" />
        <text class="section-title-text">合同文书</text>
        <text class="document-desc">采购、服务、保密等范本</text>
        <view class="chevron"></view>
      </navigator>

      <view v-if="canStart" class="template-section">
        <view class="section-heading">
          <text class="section-title-text">常用合同模板</text>
          <button v-if="!templatesReady || recommendedTemplates.length" class="tap more" @click="navigateTo('/pages/template/index')">全部模板<view class="chevron"></view></button>
        </view>
        <scroll-view v-if="!templatesReady || recommendedTemplates.length" class="paper-scroll" scroll-x :show-scrollbar="false">
          <view v-if="!templatesReady" class="paper-strip skeleton" aria-label="加载模板中">
            <view v-for="n in 2" :key="n" class="paper skeleton-row"><view></view><view></view><view></view></view>
          </view>
          <view v-else class="paper-strip">
            <button v-for="(item, index) in recommendedTemplates" :key="item.id" class="tap paper template-row"
              :aria-disabled="!!signHint || profileLoading" @click="openSigning(item.id)">
              <image class="engraving" :src="engravings[index % engravings.length]" mode="aspectFill" aria-hidden="true" />
              <text class="template-name">{{ item.homeTitle || item.name }}</text>
              <text v-if="item.homeSummary || item.homeTag || item.categoryName" class="template-summary">{{ item.homeSummary || item.homeTag || item.categoryName }}</text>
              <view v-if="readyToSign" class="template-action">发起<view class="diagonal-arrow"></view></view>
            </button>
          </view>
        </scroll-view>
        <button v-else class="tap template-empty" @click="navigateTo('/pages/template/index')">
          浏览全部可用模板<view class="chevron"></view>
        </button>
      </view>

      <view v-if="showContentSection && newsList.length" class="content-section">
        <view class="section-heading">
          <text class="section-title-text">甄选内容</text>
          <button class="tap more" @click="switchContent">查看更多<view class="chevron"></view></button>
        </view>
        <view class="list-group">
          <button v-for="item in newsList" :key="item.id" class="tap story" @click="viewContent(item)">
            <view class="story-copy">
              <text class="story-title">{{ item.title }}</text>
              <view class="story-meta">
                <text v-if="item.viewCount">{{ item.viewCount }} 阅读</text>
                <text v-if="item.viewCount && item.publishTime" class="meta-dot">·</text>
                <text v-if="item.publishTime">{{ item.publishTime }}</text>
              </view>
            </view>
            <image v-if="item.coverUrl && item.coverUrl !== contentCoverFallback" class="story-image"
              :src="item.coverUrl" mode="aspectFill" @error="handleContentCoverError(item)" />
          </button>
        </view>
      </view>
      <view v-if="activeSetting.videoRecordingEnabled || showInvite" class="support">
        <view v-if="activeSetting.videoRecordingEnabled" class="recording">
          <image class="small-icon" src="/static/home_record.png" mode="aspectFit" />支持音视频意愿双录
        </view>
        <button v-if="showInvite" class="tap invite" @click="navigateTo('/pages/user/invite/index')">
          <image class="small-icon" src="/static/home_collaborate.png" mode="aspectFit" />邀请协作<view class="chevron"></view>
        </button>
      </view>
    </view>
    <view @tap="onTabTap">
      <tabbar ref="homeTabs" class="home-tabs" :sign-url="signUrl" />
    </view>
  </view>
</template>

<script>
import { mapState, mapActions } from 'vuex';
import userInfoApi from '@/api/api.js';
import { getNewsList } from '@/api/news.js';
import { recommendedTemplateList } from '@/api/file.js';
import setting from '@/config/setting.js';
import { CONTENT_COVER_FALLBACK, normalizeContentRows } from '@/utils/content-assets.js';
import {
  createBrandLogoState, syncBrandLogoSource, getBrandLogoVisibility, markBrandLogoLoaded, markBrandLogoFailed,
} from '@/utils/brand-logo-state.js';
import banner from './components/banner.vue';
import tabbar from '@/components/tabbar/tabbar.vue';

// 老版管理端和本地缓存仍可能带回旧图床的默认素材。
const legacyAsset = /^(?:https?:)?\/\/resource\.yi-types\.com(?:[/:?#]|$)/i;
const signPath = '/pages/contract/sign/index';
const usableImage = src => !!src && !legacyAsset.test(src) && !/(?:\.svgz?(?:[?#]|$)|^data:image\/svg)/i.test(src);

export default {
  components: { banner, tabbar },
  data() {
    return {
      safeTopStyle: '',
      brandBarStyle: '',
      logoState: createBrandLogoState(),
      failedBanners: [],
      balanceQuery: null,
      profileFailed: false,
      recommendedTemplates: [],
      engravings: ['/static/home_engraving_0.png', '/static/home_engraving_1.png', '/static/home_engraving_2.png'],
      templatesReady: false,
      newsList: [],
      contentCoverFallback: CONTENT_COVER_FALLBACK,
    };
  },
  computed: {
    ...mapState(['token', 'userInfo', 'brandConfig', 'licenseStatus']),
    activeSetting() {
      return this.brandConfig || setting;
    },
    subtitle() {
      return String(this.activeSetting.subtitle || '').trim() || '安全可控的企业电子合同签署平台';
    },
    homeLogo() {
      const brand = this.activeSetting;
      const candidate = [brand.logoIcon, brand.logoSquare, brand.logo, brand.miniNavLogo].find(usableImage);
      return candidate || '/static/login_logo.png';
    },
    brandInitial() {
      return String(this.activeSetting.appName || '').trim().slice(0, 1) || '签';
    },
    logoVisibility() {
      return getBrandLogoVisibility(this.logoState);
    },
    bannerImages() {
      // Vuex 已统一解析 JSON、换行和逗号分隔的配置。
      const images = this.activeSetting.homeBannerImages || [];
      return images.filter((src, i) => usableImage(src) && images.indexOf(src) === i && !this.failedBanners.includes(src));
    },
    giftMessage() {
      const personal = this.activeSetting.personalRegisterGiftContractCount;
      const business = this.activeSetting.enterpriseRegisterGiftContractCount;
      if (personal > 0 && business === personal) return `注册赠 ${personal} 份体验合同`;
      if (personal > 0 && business > 0) return `注册赠体验合同 · 个人 ${personal} 份，企业 ${business} 份`;
      if (personal > 0) return `个人新用户注册赠 ${personal} 份体验合同`;
      return business > 0 ? `企业新用户注册赠 ${business} 份体验合同` : '';
    },
    showContentSection() {
      return this.activeSetting.serviceAssistantEnabled !== false;
    },
    showInvite() {
      return !!(this.token && this.activeSetting.inviteEnabled !== false && this.userInfo && this.userInfo.inviteCode);
    },
    canStart() {
      return this.activeSetting.startContractEnabled !== false;
    },
    verified() {
      return !!(this.userInfo && this.userInfo.authentication);
    },
    enterprise() {
      return this.userInfo && this.userInfo.identityType === 1;
    },
    profileLoading() {
      return !!this.token && !this.userInfo && !this.profileFailed;
    },
    identityLabel() {
      if (this.enterprise) return this.verified ? '企业认证' : '企业待认证';
      return this.verified ? '个人认证' : '未实名认证';
    },
    accountName() {
      if (!this.userInfo) return '';
      const rawPhone = String(this.userInfo.phone || '').trim();
      const maskedPhone = /^1\d{10}$/.test(rawPhone) ? `${rawPhone.slice(0, 3)}****${rawPhone.slice(7)}` : rawPhone;
      if (this.enterprise) {
        return String(this.userInfo.companyName || this.userInfo.nickname || '').trim() || maskedPhone || '企业用户';
      }
      return String(this.userInfo.nickname || '').trim() || maskedPhone || '个人用户';
    },
    remainingCount() {
      const user = this.userInfo;
      if (!user) return null;
      const meal = this.balanceQuery || {};
      const values = this.enterprise ? [meal.companyMealCount, user.companyMealCount]
        : [meal.personalMealCount, meal.individualMealCount, user.individualMealCount];
      const value = values.find(n => n != null && n !== '' && Number.isFinite(Number(n)));
      return value == null ? null : Number(value);
    },
    lowQuota() {
      return this.remainingCount != null && this.remainingCount <= 5;
    },
    rechargeEnabled() {
      return this.activeSetting.rechargeEnabled !== false;
    },
    packageUrl() {
      return '/pages/user/package/comboDetails?type=' + (this.enterprise ? 1 : 0);
    },
    licenseMessage() {
      const status = this.licenseStatus;
      if (!this.token || !status || (status.configured !== false && status.startContractAllowed !== false)) return '';
      return String(status.reasonText || '').trim() || '签署通道尚未就绪，请联系管理员检查授权配置';
    },
    signUrl() {
      if (!this.canStart) return '';
      if (!this.token) return '/pages/login/login';
      if (!this.userInfo || this.signHint) return '';
      if (!this.verified) return '/pages/user/personal/Certification';
      return signPath;
    },
    readyToSign() {
      return this.signUrl === signPath;
    },
    signHint() {
      if (!this.token || !this.userInfo) return '';
      if (this.licenseMessage) return '签署通道未就绪';
      return this.remainingCount === 0 ? '暂无可用份数' : '';
    },
    hasLongCounts() {
      return this.stats.some(stat => stat.value >= 100000);
    },
    stats() {
      const meal = this.balanceQuery;
      return [
        { type: 2, label: '待我处理', value: meal ? meal.myHandle || 0 : '—' },
        { type: 3, label: '待他人处理', value: meal ? meal.othersHandle || 0 : '—' },
        { type: 4, label: '签署完成', value: meal ? meal.signedContractCount || 0 : '—' },
      ];
    },
    tools() {
      const tools = [];
      if (this.activeSetting.contractCompareEnabled !== false) {
        tools.push({ title: '合同比对', detail: '逐字核验', icon: '/static/home_ink_compare.png', path: '/pages/contract/compare/index' });
      }
      if (this.activeSetting.contractAuditEnabled !== false) {
        tools.push({ title: '合同审查', detail: '风险识别', icon: '/static/home_ink_audit.png', path: '/pages/contract/audit/index' });
      }
      if (this.activeSetting.aiContractEnabled !== false) {
        tools.push({ title: '智能生成', detail: 'AI 起草', icon: '/static/home_ink_generate.png', path: '/pages/user/file/aiGenerate' });
      }
      if (this.canStart && this.token) {
        tools.push({ title: '草稿箱', detail: '继续编辑', icon: '/static/home_ink_draft.png', path: '/pages/home/draft/index' });
      }
      return tools;
    },
  },
  watch: {
    homeLogo: {
      immediate: true,
      handler(source) { syncBrandLogoSource(this.logoState, source); },
    },
    'activeSetting.homeBannerImages'() {
      this.failedBanners = [];
    },
    'activeSetting.appName'(name) {
      if (name && this.homeVisible) uni.setNavigationBarTitle({ title: name });
    },
    showContentSection(enabled) {
      if (enabled) this.getNewsList();
      else this.newsList = [];
    },
    canStart(enabled) {
      if (enabled) {
        this.templatesReady = false;
        this.getRecommendedTemplates();
      } else this.recommendedTemplates = [];
    },
    token() {
      this.balanceQuery = null;
      this.profileFailed = false;
    },
  },
  onLoad(options) {
    if (options.type && options.id) {
      uni.setStorageSync('external_params', { type: options.type, id: options.id });
    }
    if (options.inviteCode) uni.setStorageSync('inviteCode', options.inviteCode);
  },
  onShow() {
    // #ifdef MP-WEIXIN
    // 浅冰蓝顶区配深色状态栏文字，并让品牌区与微信右上角胶囊同排齐平，避免顶部大块留白或撞胶囊。
    uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#dcebff' });
    const sys = uni.getSystemInfoSync();
    const status = sys.statusBarHeight || 0;
    const menu = uni.getMenuButtonBoundingClientRect();
    const menuTop = (menu && menu.top) || status + 6;
    const menuHeight = (menu && menu.height) || 32;
    const rightReserve = menu && menu.left && sys.windowWidth ? Math.max(96, sys.windowWidth - menu.left + 12) : 104;
    this.safeTopStyle = `padding-top: ${menuTop}px`;
    this.brandBarStyle = `height: ${menuHeight}px; padding-right: ${rightReserve}px`;
    // #endif
    this.homeVisible = true;
    this.$nextTick(() => uni.setNavigationBarTitle({ title: this.activeSetting.appName }));
    uni.hideTabBar();
    uni.removeStorageSync('signing');
    this.init();
  },
  onHide() {
    this.homeVisible = false;
  },
  methods: {
    ...mapActions(['uinfo', 'fetchLicenseStatus']),
    excludeBanner(src) {
      if (this.bannerImages.includes(src)) this.failedBanners.push(src);
    },
    onLogoLoad(event) { markBrandLogoLoaded(this.logoState, event); },
    onLogoError(event) { markBrandLogoFailed(this.logoState, event); },
    async init() {
      if (this.canStart) this.getRecommendedTemplates();
      if (this.showContentSection) this.getNewsList();
      if (!this.token) return;
      const requestedToken = this.token;
      this.fetchLicenseStatus();
      this.profileFailed = false;
      this.uinfo({ silent: true }).then(() => {
        if (this.token === requestedToken) this.profileFailed = !this.userInfo;
      });
      const meal = await userInfoApi.balanceQuery({ silent: true }).catch(() => null);
      if (this.token === requestedToken) this.balanceQuery = meal;
    },
    async getRecommendedTemplates() {
      try {
        const data = await recommendedTemplateList({ limit: 6 }, { silent: true });
        const rows = Array.isArray(data) ? data : ((data && data.rows) || []);
        // 空推荐不能回退普通列表，避免绕过后台的首页展示开关。
        this.recommendedTemplates = rows.filter(item => item && item.enableState !== false && item.enableState !== 0).slice(0, 6);
      } catch (error) {
        this.recommendedTemplates = [];
      } finally {
        this.templatesReady = true;
      }
    },
    handleContentCoverError(item) {
      if (item && item.coverUrl !== CONTENT_COVER_FALLBACK) this.$set(item, 'coverUrl', CONTENT_COVER_FALLBACK);
    },
    viewContent(item) {
      uni.navigateTo({ url: `/pages/content/detail?id=${item.id}` });
    },
    switchContent() {
      if (this.showContentSection) uni.navigateTo({ url: '/pages/content/selected' });
    },
    navigateTo(url) {
      if (!url) return;
      if (!this.token) return this.goLogin();
      this.common.navigateTo(url);
    },
    // 底栏收到空目标时只拦截，不发事件。首页只为受限的中间按钮补充同一提示。
    onTabTap(event) {
      if (!this.canStart || !this.token || this.signUrl) return;
      const point = event.changedTouches && event.changedTouches[0];
      if (!point || !this.$refs.homeTabs) return;
      const query = uni.createSelectorQuery().in(this.$refs.homeTabs);
      query.select('.nav-item.unavailable').boundingClientRect();
      query.select('.nav-stamp').boundingClientRect();
      query.exec(rects => {
        if (this.homeVisible && this.token && !this.signUrl && rects.some(rect => rect &&
            point.clientX >= rect.left && point.clientX <= rect.right &&
            point.clientY >= rect.top && point.clientY <= rect.bottom)) this.openSigning();
      });
    },
    openSigning(templateId) {
      if (!this.token) return this.goLogin();
      if (!this.canStart) return;
      if (this.profileFailed) return this.init();
      if (this.profileLoading) return uni.showToast({ title: '正在加载身份信息', icon: 'none' });
      if (this.signHint) {
        const title = this.licenseMessage || (this.rechargeEnabled
          ? '暂无可用合同份数，请先补充套餐' : '暂无可用份数，请联系管理员分配');
        return uni.showToast({ title, icon: 'none' });
      }
      this.navigateTo(this.readyToSign && templateId != null
        ? `/pages/contract/sign/signByTemplate?tid=${templateId}` : this.signUrl);
    },
    goLogin() {
      this.common.navigateTo('/pages/login/login');
    },
    switchTab(type) {
      uni.setStorageSync('contractType', type);
      this.common.switchTab('/pages/contract/index');
    },
    async getNewsList() {
      try {
        const result = await getNewsList({ pageNum: 1, pageSize: 3, publishStatus: 'PUBLISHED' }, { silent: true });
        const data = result && (result.data || result);
        if (this.showContentSection) {
          this.newsList = normalizeContentRows(data && (data.rows || data)).map(item =>
            usableImage(item.coverUrl) ? item : { ...item, coverUrl: CONTENT_COVER_FALLBACK });
        }
      } catch (error) {
        this.newsList = [];
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import './components/workspace.scss';
</style>
