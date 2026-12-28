<template>
  <view class="account-hub" data-brand="neutral" data-context="product">
    <view class="hub-body">
      <view class="hub-nav" :style="navStyle">
        <view v-if="pageLogo" class="brand-mark">
          <image class="brand-image" :src="pageLogo" mode="aspectFit" @error="handlePageLogoError" />
        </view>
        <text class="truncate">{{ activeSetting.appName }}</text>
      </view>
      <view class="profile-row">
        <view class="profile" @click="handleProfileClick">
          <image class="avatar" :src="avatar" mode="aspectFill" @error="failedAvatar = avatar" />
          <view class="profile-copy">
            <text class="username truncate">{{ userInfo ? (userInfo.nickname || userInfo.phone) : '登录 / 注册' }}</text>
            <text v-if="!userInfo" class="guest-copy">开启电子签署</text>
            <view v-else-if="userInfo.authentication" class="verification">
              <view class="verified">
                <image class="verified-icon" src="/static/home_verified.png" mode="aspectFit" />
                {{ userInfo.companyId ? '企业认证' : '个人认证' }}
              </view>
            </view>
            <text v-else class="unverified">尚未实名认证</text>
          </view>
        </view>
        <button v-if="userInfo && userInfo.authentication" class="tap role-switch" @click.stop="$refs.checkUserRef.open()">
          <image class="switch-icon" src="/static/home_switch.png" mode="aspectFit" />切换身份
        </button>
        <button v-else-if="userInfo && !userInfo.authentication" class="tap role-switch role-verify" @click.stop="navigateTo('/pages/user/personal/Certification', 1, false)">
          去认证
        </button>
        <button v-else-if="!userInfo" class="tap guest-link" aria-label="登录或注册" @click="handleProfileClick">
          <image class="arrow" src="/static/user_arrow.png" mode="aspectFit" />
        </button>
      </view>

      <view class="assets" @click="handleProfileClick">
        <image class="vault" src="/static/home_vault_bg.jpg" mode="aspectFill" aria-hidden="true" />
        <view class="asset-heading">
          <text class="asset-title">我的电子合同</text>
          <text v-if="userInfo && userInfo.companyId && userInfo.companyName" class="company truncate">{{ userInfo.companyName }}</text>
        </view>
        <view class="asset-row">
          <view v-if="userInfo" class="balance">
            剩余<text class="balance-value">{{ userInfo.companyId ? userInfo.companyMealCount || 0 : userInfo.individualMealCount || 0 }}</text>份
          </view>
          <text v-else class="guest-balance">剩余合同份数</text>
          <button class="tap package" @click.stop="navigateTo(`/pages/user/package/comboDetails?type=${userInfo && userInfo.companyId ? 1 : 0}`, 1, null)">
            {{ !userInfo ? '登录后查看' : activeSetting.rechargeEnabled === false ? '查看额度明细' : '查看套餐' }}
            <view class="chevron"></view>
          </button>
        </view>
      </view>

      <view class="panel management">
        <button class="tap tool" @click="navigateTo('/pages/user/company/myCompany?originType=mine', 1, false, true)">
          <view class="tile ice"><image class="tool-icon" src="/static/user_company.png" mode="aspectFit" /></view>
          <text class="tool-title">我的企业</text><text class="tool-desc">企业信息</text>
        </button>
        <button class="tap tool" @click="navigateTo('/pages/user/companyMembers/index', 1, true, true)">
          <view class="tile jade"><image class="tool-icon" src="/static/user_member.png" mode="aspectFit" /></view>
          <text class="tool-title">成员管理</text><text class="tool-desc">成员与权限</text>
        </button>
        <button class="tap tool" @click="navigateTo('/pages/user/file/fileManage', 1, false)">
          <view class="tile sand"><image class="tool-icon" src="/static/user_files.png" mode="aspectFit" /></view>
          <text class="tool-title">文件管理</text><text class="tool-desc">签署文件</text>
        </button>
      </view>
      <view class="panel settings">
        <button v-if="activeSetting.inviteEnabled !== false" class="tap link" @click="inviteOrAgentApply">
          <image class="link-icon" src="/static/user_invite.png" mode="aspectFit" />邀请用户
          <image class="arrow" src="/static/user_arrow.png" mode="aspectFit" />
        </button>
        <button class="tap link" @click="navigateTo('/pages/user/setting/Privacy', false, false)">
          <image class="link-icon" src="/static/user_privacy.png" mode="aspectFit" />隐私政策
          <image class="arrow" src="/static/user_arrow.png" mode="aspectFit" />
        </button>
      </view>
      <button v-if="token" class="tap btn-logout" @click="$refs.popupRef.open()">退出登录</button>
    </view>
    <uni-popup ref="popupRef" type="bottom" :safe-area="false">
      <view class="logout-sheet">
        <text class="logout-title">退出登录</text>
        <text class="tips">退出后，将不能发起个人签署和企业签署</text>
        <button class="tap row-popup confirm" @click="logout">确认退出</button>
        <button class="tap row-popup" @click="$refs.popupRef.close()">取消</button>
      </view>
    </uni-popup>
    <view class="footer-layer"><tabbar /></view>
    <checkUser ref="checkUserRef" :check="false" backType="mine" />
  </view>
</template>

<script>
import { upload } from '@/api/oss.js';
import userInfoApi from '@/api/api';
import { getCompanyState, isAdmin } from '@/api/company.js';
import { logout } from '@/api/login';
import { mapState, mapActions } from 'vuex';
import setting from '@/config/setting.js';
import { buildMiniInviteShare, buildMiniInviteTimeline } from '@/utils/invite-share.js';
export default {
  data() {
    let self = this;
    console.log(self.userInfo);
    return {
      setting,
      navStyle: '',
      failedAvatar: '',
      list: [
        {
          title: '我的企业',
          icon: '/static/IconEnterprise.png',
          url: '/pages/user/company/myCompany?originType=mine',
          hidden: false,
          checkToken: true,
          mustCompany: false,
          mustCross: true,
          type: 'service'
        },
        {
          title: '企业成员',
          icon: '/static/iconMember.png',
          url: '/pages/user/companyMembers/index',
          hidden: false,
          checkToken: true,
          mustCompany: true,
          mustAdmin: true,
          mustCross: true,
          type: 'service'
        },
        {
          title: '企业印章',
          icon: '/static/IconSeal.png',
          url: '/pages/user/company/companySeal',
          hidden: true,
          checkToken: true,
          mustCompany: true,
          type: 'service'
        },
        {
          title: '文件管理',
          icon: '/static/IconFilder.png',
          url: '/pages/user/file/fileManage',
          hidden: false,
          checkToken: true,
          mustCompany: false,
          type: 'service'
        },
        {
          title: '印章管理',
          icon: '/static/IconSign.png',
          url: '/pages/user/mySign/index',
          hidden: false,
          checkToken: true,
          mustCompany: false,
          signType: 1, // channel: 1=open platform 2=legacy 3=third-party
          type: 'service'
        },
        {
          title: '邀请用户',
          icon: '/static/ImgInvite.png',
          url: '/pages/user/invite/index',
          hidden: false,
          checkToken: true,
          mustCompany: false,
          type: 'service'
        },
        {
          title: '隐私政策',
          icon: '/static/IconPrivacy.png',
          url: '/pages/user/setting/Privacy',
          hidden: false,
          checkToken: false,
          mustCompany: false,
          type: 'service'
        },
        {
          title: '修改密码',
          icon: '/static/IconPwd.png',
          url: '/pages/login/reset',
          hidden: true,
          checkToken: false,
          mustCompany: false,
          type: 'setting'
        },
      ],
      authObj: {},
      authCompanyObj: {},
      admin: false,
      pageLogoUseLocalFallback: false,
      pageLogoUnavailable: false,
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
    this.init();
  },
  onShareAppMessage() {
    return buildMiniInviteShare(
      this.activeSetting,
      this.userInfo && this.userInfo.inviteCode
    );
  },
  onShareTimeline() {
    return buildMiniInviteTimeline(
      this.activeSetting,
      this.userInfo && this.userInfo.inviteCode
    );
  },
  computed: {
    ...mapState(['userInfo', 'token', 'brandConfig']),
    activeSetting() {
      return this.brandConfig || this.setting;
    },
    avatar() {
      const src = this.userInfo && (this.userInfo.avatar || this.userInfo.avatarUrl);
      return src !== this.failedAvatar && this.isRaster(src) ? src : '/static/user_avatar_default.png';
    },
    pageLogo() {
      if (this.pageLogoUnavailable) return '';
      const brand = this.activeSetting;
      const source = !this.pageLogoUseLocalFallback && [brand.logoIcon, brand.logoSquare, brand.logo, brand.miniNavLogo].find(this.isRaster);
      return source || '/static/login_logo.png';
    },
    filteredServiceList() {
      return this.list.filter(
        item =>
          item.type === 'service' &&
          item.hidden === false &&
          (item.url !== '/pages/user/invite/index' || this.activeSetting.inviteEnabled !== false) &&
          (!item.mustAdmin || this.admin) &&
          (!item.signType || (item.signType && this.userInfo.batchSignPlan === item.signType))
      );
    },
  },
  methods: {
    ...mapActions(['uinfo']),
    isRaster(src) {
      return typeof src === 'string' && /\.(png|jpe?g)$/i.test(src.split(/[?#]/)[0]) && !/^(?:https?:)?\/\/resource\.yi-types\.com\b/i.test(src);
    },
    handlePageLogoError() {
      if (!this.pageLogoUseLocalFallback && this.pageLogo !== '/static/login_logo.png') {
        this.pageLogoUseLocalFallback = true;
        return;
      }
      this.pageLogoUnavailable = true;
    },
    handleProfileClick() {
      if (!this.userInfo) {
        this.common.navigateTo('/pages/login/login');
      }
    },
    init() {
      if (!this.token) return;
      this.uinfo();
    },

    // 邀请用户或申请代理
    inviteOrAgentApply() {
      if (this.activeSetting.inviteEnabled === false) {
        uni.showToast({
          title: '邀请用户功能已关闭',
          icon: 'none'
        });
        return;
      }
      if (!this.token) {
        this.common.toLogin();
        return;
      }

      // 检查用户是否有邀请码
      if (this.userInfo && this.userInfo.inviteCode) {
        // 有邀请码，跳转到邀请用户页面
        this.navigateTo('/pages/user/invite/index', 1, false);
      } else {
        // 无邀请码，跳转到申请代理页面
        this.navigateTo('/pages/user/agent/apply', 1, false);
      }
    },

    // 检查globalAuthState
    checkGlobalAuthState(obj, type) {
      // obj - 认证对象
      // type - person用户 company公司
      // globalAuthState 全局认证状态
      // 1:需重新认证 (有authUrl直接跳转)
      // 3:认证中 (判断是否有authUrl，如果有就是认证到一半的用户，直接跳转authUrl继续认证即可，如果没有就是回调还没有回来，刷新认证状态即可)
      let flag = true;
      switch (obj && obj.globalAuthState) {
        case 1:
          if (obj && obj.authUrl) {
            uni.showModal({
              content: `由于签署渠道变更，需要重新认证${type === 'person' ? '用户' : '企业'}`,
              confirmText: '去认证',
              confirmColor: '#FF6565',
              success: function (res) {
                if (res.confirm) {
                  uni.redirectTo({
                    url: '/pages/user/company/authorize?path=' + encodeURIComponent(obj && obj.authUrl),
                  });
                }
              },
            });
            flag = false;
          }
          break;
        case 3:
          if (obj && obj.authUrl) {
            uni.showModal({
              content: `${type === 'person' ? '用户' : '企业'}认证中，请稍后再试`,
              confirmText: '继续认证',
              confirmColor: '#FF6565',
              success: function (res) {
                if (res.confirm) {
                  uni.redirectTo({
                    url: '/pages/user/company/authorize?path=' + encodeURIComponent(obj && obj.authUrl),
                  });
                }
              },
            });
            flag = false;
          } else {
            uni.showModal({
              content: `${type === 'person' ? '用户' : '企业'}认证中，请稍后再试`,
              confirmText: '刷新状态',
              confirmColor: '#FF6565',
              success: function (res) {
                if (res.confirm) {
                  if (type === 'person') {
                    that.getCurrentState();
                  } else {
                    that.getCurrentCompanyState();
                  }
                }
              },
            });
            flag = false;
          }
          break;
        default:
          break;
      }

      return flag;
    },
    navigateTo(url, checkToken, mustCompany, mustCross) {
      if (checkToken && !this.token) {
        this.common.toLogin();
        return;
      }
      if (mustCompany && !this.userInfo.companyId) {
        if (!this.userInfo.authentication) {
          uni.showModal({
            content: '需要完成个人认证，方可进行下一步操作',
            confirmText: '去认证',
            confirmColor: '#FF6565',
            success: function (res) {
              if (res.confirm) {
                uni.navigateTo({
                  url: '/pages/user/personal/Certification?originType=mine',
                });
              }
            },
          });
          return;
        }
        uni.showModal({
          title: '温馨提示',
          content: '该操作需要企业认证，请切换企业身份或进行企业认证！',
          confirmText: '去认证',
          cancelText: '取消',
          confirmColor: '#FF6565',
          cancelColor: '#999999',
          success: function (res) {
            if (res.confirm) {
              uni.navigateTo({
                url: '/pages/user/company/Certification?originType=mine',
              });
            }
          },
        });
        return;
      }

      let that = this;
      if (mustCross) {
        let personFlag = true;
        let companyFlag = true;
        // 检查个人globalAuthState
        personFlag = that.checkGlobalAuthState(that && that.authObj, 'person');
        if (!personFlag) {
          return;
        }
        // 检查公司globalAuthState
        companyFlag = that.checkGlobalAuthState(that && that.authCompanyObj, 'company');
        if (!companyFlag) {
          return;
        }
      }

      this.common.navigateTo(url);
    },
    getCurrentState() {
      userInfoApi.getAuthState({ type: 6 }, { silent: true })
        .then(res => {
          this.authObj = res || {};
        })
        .catch(() => {
          this.authObj = {};
        });
    },
    getCurrentCompanyState() {
      getCompanyState({ type: 6 }, { silent: true })
        .then(res => {
          this.authCompanyObj = res || {};
          if (res && res.globalAuthState === 2) {
            this.getIsAdmin();
          } else {
            this.admin = false;
          }
        })
        .catch(() => {
          this.authCompanyObj = {};
          this.admin = false;
        });
    },
    getIsAdmin() {
      isAdmin().then(res => {
        this.admin = res;
      });
    },
    logout() {
      const token = this.$store.state.token;
      logout().catch(() => null).finally(() => {
        if (this.$store.state.token && this.$store.state.token !== token) return;
        this.$store.commit('clearSession');
        uni.reLaunch({
          url: '/pages/login/login?logout=1',
        });
      });
    },
    handleShare() {
      uni.showShareMenu({
        withShareTicket: true,
        menus: ['shareAppMessage']
      })
    },
  },
  watch: {
    brandConfig() {
      this.pageLogoUseLocalFallback = false;
      this.pageLogoUnavailable = false;
    },
    userInfo(value) {
      this.getCurrentState();
      if (!value.companyAccountId) {
        this.admin = false;
      }
      if (value.companyAccountId && value.authentication) {
        this.getCurrentCompanyState();
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.account-hub {
  @include signing-palette;
  --ds-color-canvas: #f4f7fc;
  --ds-color-muted: #{mix($uni-color-paragraph, $uni-bg-color, 90%)};
  --ds-color-action: #{mix($uni-color-title, darken($uni-color-primary, 12%), 36%)};
  --ds-color-ice: #edf3fa;
  --ds-panel-shadow: 0 8px 24px rgba(24, 58, 130, .055), 0 0 0 1px rgba(37, 104, 240, .07);
  --ds-font-data: Barlow, 'Helvetica Neue', Arial, sans-serif;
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
.account-hub {
  --ds-color-verified: #136652;
  --ds-color-jade: #ebf6f1;
  --ds-color-sand: #f7f2e9;
  --ds-color-warm: #865218;
  --ds-color-danger: #{darken($uni-color-error, 25%)};
  --ds-color-tint: #edf4ff;
  --ds-shadow-mark: 0 3px 10px rgba(34, 98, 232, .11);
}
// 底栏高于页面操作，低于 uni-popup 的遮罩与操作层。
.footer-layer { position: relative; z-index: 20; }
.brand-mark, .profile-row, .profile, .verified, .asset-heading, .asset-row, .tile, .management { display: flex; align-items: center; }
.brand-mark {
  justify-content: center;
  flex: none;
  width: 60rpx;
  height: 60rpx;
  margin-right: 18rpx;
  border-radius: 18rpx;
  background: var(--ds-color-panel);
  box-shadow: var(--ds-shadow-mark);
}
.brand-image { width: 82%; height: 82%; border-radius: 12rpx; }
.truncate { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.profile-row { gap: 16rpx; padding: 16rpx 0 34rpx; }
.profile, .profile-copy { min-width: 0; flex: 1; }
.avatar {
  flex: none;
  box-sizing: border-box;
  width: 112rpx;
  height: 112rpx;
  border-radius: 50%;
  border: 6rpx solid var(--ds-color-panel);
  box-shadow: var(--ds-shadow-mark);
  margin-right: 22rpx;
}
.username { font-size: 38rpx; font-weight: 650; line-height: 1.3; }
.verification { display: flex; margin-top: 10rpx; }
.verified, .unverified {
  border-radius: 32rpx;
  padding: 5rpx 16rpx 5rpx 10rpx;
  background: var(--ds-color-jade);
  color: var(--ds-color-verified);
  font-weight: 550;
  font-size: 22rpx;
}
.verified-icon { width: 26rpx; height: 26rpx; margin-right: 6rpx; }
.unverified { display: inline-block; padding-left: 16rpx; margin-top: 10rpx; color: var(--ds-color-warm); background: var(--ds-color-sand); }
.guest-copy { display: block; color: var(--ds-color-muted); margin-top: 8rpx; }
.guest-link { padding: 24rpx; }
.role-switch {
  flex: none;
  padding: 0 22rpx;
  min-height: 66rpx;
  background: var(--ds-color-panel);
  border: 1px solid transparentize($uni-color-primary, .82);
  border-radius: 40rpx;
  box-shadow: var(--ds-shadow-mark);
  color: var(--ds-color-action);
  font-size: 24rpx;
  font-weight: 550;
}
.role-verify {
  background: var(--ds-color-sand);
  border-color: rgba(134, 82, 24, .22);
  color: var(--ds-color-warm);
}
.switch-icon { width: 28rpx; height: 28rpx; margin-right: 8rpx; }
.assets {
  position: relative;
  overflow: hidden;
  padding: 32rpx 34rpx 36rpx;
  color: var(--ds-color-panel);
  background: var(--ds-color-primary);
  border-radius: 32rpx;
  box-shadow: 0 10px 24px rgba(34, 98, 232, .18);
  &::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: var(--ds-shadow-edge); pointer-events: none; }
  &::before { content: ''; position: absolute; inset: 0; z-index: 1; background-image: linear-gradient(110deg, rgba(17, 64, 162, .26), rgba(8, 42, 129, .32) 35%, rgba(8, 42, 129, .62) 76%); }
}
.vault { position: absolute; inset: 0; width: 100%; height: 100%; }
.asset-heading, .asset-row { position: relative; z-index: 2; justify-content: space-between; gap: 16rpx; }
.asset-title { flex: none; font-size: 30rpx; font-weight: 600; }
.company { font-size: 22rpx; }
.asset-row { margin-top: 28rpx; flex-wrap: wrap; }
.guest-balance { color: var(--ds-color-panel); font-size: 27rpx; }
.balance { display: flex; align-items: baseline; color: var(--ds-color-tint); }
.balance-value { margin: 0 14rpx; font: 600 84rpx/1.05 var(--ds-font-data); letter-spacing: -2rpx; font-variant-numeric: tabular-nums; color: var(--ds-color-panel); }
.package {
  border: 1px solid var(--ds-color-frost);
  background: transparentize(darken($uni-color-primary, 32%), .79);
  border-radius: 40rpx;
  padding: 0 22rpx;
  min-height: 74rpx;
  font-size: 24rpx;
  font-weight: 550;
  &:focus-visible { outline-color: var(--ds-color-panel); }
}
.chevron { width: 10rpx; height: 10rpx; margin: 0 4rpx 0 10rpx; border-top: 3rpx solid; border-right: 3rpx solid; transform: rotate(45deg); }
.management { margin: 26rpx 0 24rpx; padding: 34rpx 12rpx; }
.tool { flex: 1; flex-direction: column; }
.tile { width: 88rpx; height: 88rpx; border-radius: 26rpx; justify-content: center; }
.tool-icon { width: 54rpx; height: 54rpx; }
.ice { background: var(--ds-color-ice); }
.jade { background: var(--ds-color-jade); }
.sand { background: var(--ds-color-sand); }
.tool-title { font-size: 28rpx; font-weight: 650; margin-top: 14rpx; }
.tool-desc { color: var(--ds-color-muted); margin-top: 4rpx; font-size: 22rpx; }
.settings { padding: 0 30rpx; }
.link { width: 100%; min-height: 112rpx; gap: 20rpx; font-size: 28rpx; font-weight: 500; }
.link + .link { border-top: 1px solid var(--ds-color-line); }
.link-icon { width: 42rpx; height: 42rpx; }
.arrow { margin-left: auto; width: 26rpx; height: 26rpx; }
.btn-logout, .row-popup { justify-content: center; width: 100%; font-size: 28rpx; font-weight: 500; min-height: 96rpx; }
.btn-logout { color: var(--ds-color-danger); background: var(--ds-color-ice); margin-top: 36rpx; border-radius: 26rpx; }
.logout-sheet { max-width: 560px; margin: auto; text-align: center; padding: 38rpx 32rpx calc(20rpx + env(safe-area-inset-bottom)); background: var(--ds-color-panel); border-radius: 36rpx 36rpx 0 0; box-sizing: border-box; }
.logout-title { display: block; font-size: 34rpx; font-weight: 650; }
.tips { display: block; margin: 12rpx 0 32rpx; color: var(--ds-color-muted); font-size: 25rpx; }
.confirm { color: var(--ds-color-danger); background: mix($uni-color-error, $uni-bg-color, 12%); border-radius: 22rpx; }
</style>
