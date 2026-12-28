<template>
  <view class="login-hub" data-brand="neutral" data-context="product">
    <view class="hub-body">
      <image class="architecture" src="/static/login_glass.png" mode="scaleToFill" aria-hidden="true" />
      <!-- #ifdef MP-WEIXIN -->
      <view class="hub-nav" :style="navStyle">登录</view>
      <!-- #endif -->
      <view class="brand-panel">
        <view class="brand-logo">
          <text v-if="loginLogoVisibility.showFallback" class="brand-logo-fallback">签</text>
          <image v-if="loginLogoVisibility.showImage" :key="loginLogoState.source" class="brand-logo-image"
            :class="{ 'brand-logo-image--ready': loginLogoVisibility.imageReady }"
            :src="loginLogoState.source" :data-logo-source="loginLogoState.source" mode="aspectFit"
            @load="handleLoginLogoLoad" @error="handleLoginLogoError" />
        </view>
        <text class="brand-name">{{ displayAppName }}</text>
        <text class="brand-desc">{{ activeSetting.subtitle || '安全可控的企业电子合同签署平台' }}</text>
      </view>
      <view class="panel login-card">
        <view class="auth-copy">
          <text class="auth-title">手机号快捷登录</text>
          <!-- #ifdef MP-WEIXIN -->
          <text class="auth-desc">使用手机号登录后即可管理合同并使用微信支付</text>
          <!-- #endif -->
          <!-- #ifdef H5 -->
          <text class="auth-desc">登录后即可管理合同、查看签署进度</text>
          <!-- #endif -->
        </view>
        <!-- #ifdef H5 -->
        <view class="h5-login-form">
          <view class="field">
            <image class="form-icon" src="/static/login_phone.png" mode="aspectFit" />
            <input class="h5-login-input" type="number" maxlength="11" v-model.trim="form.phone"
              placeholder="请输入手机号" aria-label="手机号" placeholder-class="place" />
          </view>
          <view class="field">
            <button class="tap h5-human-question" @click="refreshHumanCheck">
              <image class="form-icon" src="/static/login_refresh.png" mode="aspectFit" />
              {{ humanCheck.question || '获取安全校验' }}
            </button>
            <input class="h5-login-input h5-human-input" type="number" maxlength="3" v-model.trim="humanCheck.answer"
              placeholder="答案" aria-label="安全校验答案" placeholder-class="place" />
          </view>
          <view class="field">
            <image class="form-icon" src="/static/login_sms.png" mode="aspectFit" />
            <input class="h5-login-input h5-code-input" type="number" maxlength="6" v-model.trim="form.verificationCode"
              placeholder="短信验证码" aria-label="短信验证码" placeholder-class="place" />
            <button type="default" class="tap btn-code" :disabled="disabled" @click="getCode">{{ codeButtonText }}</button>
          </view>
        </view>
        <!-- #endif -->
        <view class="agreement"><checkBox @change="e => (checked = e)" :check="checked" /></view>
        <!-- #ifdef H5 -->
        <button type="default" class="btn-login" :disabled="disabledNext" @click="submit">确认登录</button>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <button v-if="!checked" type="default" @click="showTost" class="btn-login">手机号快捷登录</button>
        <button v-else-if="!privacyAuthorized" type="default" @click="showPrivacyModal" class="btn-login">完成隐私授权</button>
        <button v-else type="default" open-type="getPhoneNumber" @getphonenumber="getPhoneNumber"
          class="btn-login" :disabled="phoneLoginBusy">
          {{ phoneLoginBusy ? '手机号登录中…' : '手机号快捷登录' }}
        </button>
        <!-- #endif -->
        <button class="tap defer-login" @click="cancelLogin">暂不登录</button>
      </view>
    </view>
    <!-- #ifndef H5 -->
    <wxPrivacy ref="wxPrivacy" @agree="handlePrivacyAgree"></wxPrivacy>
    <!-- #endif -->
  </view>
</template>

<script>
var that,
  timer = null,
  fastClick = true;
import reg from '@/utils/reg.js';
import { mapState, mapActions } from 'vuex';
import { login, getCode, getSmsLoginChallenge, loginBySms, appletsLogin, bind } from '@/api/login.js';
import checkBox from './checkBox.vue';
import wxPrivacy from '@/components/wxPrivacy/index.vue';
import setting from '@/config/setting.js';
import {
  createBrandLogoState,
  getBrandLogoVisibility,
  markBrandLogoFailed,
  markBrandLogoLoaded,
  syncBrandLogoSource,
} from '@/utils/brand-logo-state.js';

function errorMessage(error, fallback) {
  if (typeof error === 'string') return error;
  if (error && error.message) return error.message;
  if (error && error.data && error.data.message) return error.data.message;
  if (error && error.errMsg) return error.errMsg;
  return fallback;
}

function showLoginError(title, error, fallback) {
  const content = errorMessage(error, fallback);
  console.warn(`[login] ${title}:`, JSON.stringify(error || {}));
  uni.showModal({
    title,
    content,
    showCancel: false,
    confirmText: '知道了',
  });
}

function showPhoneAuthDiagnostic(detail) {
  const info = detail || {};
  const errMsg = info.errMsg || 'empty';
  console.warn('[login] getPhoneNumber diagnostic:', JSON.stringify(info));
  const isCancel = errMsg.indexOf('user deny') > -1 || errMsg.indexOf('cancel') > -1;
  uni.showModal({
    title: '手机号快捷登录失败',
    content: isCancel ? '你已取消手机号授权，请重新操作后登录。' : '未返回可用的手机号授权凭据，请重试；如反复失败，请联系管理员检查小程序配置。',
    showCancel: false,
    confirmText: '知道了',
  });
}

export default {
  components: { checkBox, wxPrivacy },
  data() {
    return {
      setting,
      passwordVisible: false,
      form: {
        password: '',
        phone: '',
        verificationCode: '',
      },
      humanCheck: {
        phone: '',
        question: '',
        token: '',
        answer: '',
      },
      disabled: false,
      codeCountdown: 0,
      phoneLoginBusy: false,
      isCertification: false,
      checked: false,
      loginType: null,
      id: '',
      tid:'',
      uid:'',
      privacyAuthorized: false,
      navStyle: '',
      loginLogoState: createBrandLogoState(),
    };
  },
  computed: {
    ...mapState(['brandConfig']),
    activeSetting() {
      return this.brandConfig || this.setting;
    },
    displayAppName() {
      return this.activeSetting.appName || this.activeSetting.projectName || this.setting.appName;
    },
    loginLogo() {
      const brand = this.activeSetting;
      return [brand.logoIcon, brand.logo, brand.logoSquare].find(src => typeof src === 'string' &&
        /\.(png|jpe?g)$/i.test(src.split(/[?#]/)[0]) && !/^(?:https?:)?\/\/resource\.yi-types\.com\b/i.test(src)) || '/static/login_logo.png';
    },
    loginLogoVisibility() {
      return getBrandLogoVisibility(this.loginLogoState);
    },
    disabledNext() {
      return !this.form.phone || this.form.verificationCode.length !== 6;
    },
    codeButtonText() {
      return this.codeCountdown > 0 ? `${this.codeCountdown}s 后重试` : '获取验证码';
    },
  },
  watch: {
    loginLogo: {
      immediate: true,
      handler(source) {
        syncBrandLogoSource(this.loginLogoState, source);
      },
    },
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
    // 页面重新可见时刷新隐私授权状态，防止从系统设置返回后状态过时
    this.checkPrivacyAuthorization();
  },
  onLoad(e) {
    that = this;
    fastClick = true;
    that.form.phone = uni.getStorageSync('phone');
    if (e.id) {
      that.id = e.id;
    }
    if (e.loginType) {
      that.loginType = e.loginType;
      return;
    }
    if(e.tid && e.uid) {
      that.tid = e.tid;
      that.uid = e.uid;
    }
    // if (e.logout != 1) {
    //   uni.login({
    //     provider: 'weixin',
    //     success: function (loginRes) {
    //       appletsLogin({
    //         code: loginRes.code,
    //       }).then(res => {
    //         if (res.token) {
    //           that.$store.commit('setToken', res.token);
    //           that.$store.commit('setUserInfo', res);
    //           if (e && e.isCertification && !res.authentication) {
    //             uni.navigateTo({
    //               url: '/pages/user/personal/Certification',
    //             });
    //           } else {
    //             uni.reLaunch({
    //               url: '/pages/home/index',
    //             });
    //           }
    //         }
    //       });
    //     },
    //   });
    // }
    // 邀请注册进来的
    if (e && e.isCertification) {
      this.isCertification = true;
    }
    this.checkPrivacyAuthorization();
  },
  onUnload() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  },
  methods: {
    handleLoginLogoLoad(event) {
      markBrandLogoLoaded(this.loginLogoState, event);
    },
    handleLoginLogoError(event) {
      markBrandLogoFailed(this.loginLogoState, event);
    },
    checkPrivacyAuthorization() {
      // #ifdef MP-WEIXIN
      if (typeof wx !== 'undefined' && wx.getPrivacySetting) {
        wx.getPrivacySetting({
          success: res => {
            this.privacyAuthorized = !res.needAuthorization;
          },
          fail: error => {
            // 隐私状态读取失败时保持拦截，避免合规状态不明时直接进入快捷登录。
            console.warn('[login] getPrivacySetting failed:', JSON.stringify(error || {}));
            this.privacyAuthorized = false;
          },
        });
      } else {
        this.privacyAuthorized = true;
      }
      // #endif
    },
    handlePrivacyAgree() {
      this.privacyAuthorized = true;
      uni.showToast({
        title: '已同意隐私授权，请再次点击登录',
        icon: 'none',
      });
    },
    showPrivacyModal() {
      if (this.$refs.wxPrivacy) {
        this.$refs.wxPrivacy.showModal();
      } else if (typeof wx !== 'undefined' && wx.openPrivacyContract) {
        wx.openPrivacyContract({});
      }
    },
    showTost() {
      if (!this.checked) {
        uni.showToast({
          title: '请先阅读用户隐私协议',
          icon: 'none',
        });
        return;
      }
      if (!this.privacyAuthorized) {
        this.showPrivacyModal();
      }
    },
    cancelLogin() {
      // 获取当前页面栈
      const pages = getCurrentPages();

      // 如果页面栈只有一个页面，说明是通过redirectTo打开的登录页面
      if (pages.length <= 1) {
        // 直接跳转到首页
        uni.reLaunch({
          url: '/pages/home/index'
        });
      } else {
        // 正常返回上一页
        uni.navigateBack({
          delta: 1
        });
      }
    },
    getPhoneNumber(e) {
      if (e.detail.errMsg == 'getPhoneNumber:ok') {
        if (!fastClick) return;
        const phoneAuth = {
          code: e.detail.code || '',
          encryptedData: e.detail.encryptedData || '',
          iv: e.detail.iv || ''
        };
        if (!phoneAuth.code && (!phoneAuth.encryptedData || !phoneAuth.iv)) {
          showPhoneAuthDiagnostic(e.detail);
          return;
        }
        fastClick = false;
        this.phoneLoginBusy = true;
        uni.showLoading();
        uni.login({
          provider: 'weixin',
          fail() {
            fastClick = true;
            that.phoneLoginBusy = false;
            uni.hideLoading();
            showLoginError('登录失败', null, '登录凭据获取失败，请重试。');
          },
          success: function (loginRes) {
            const inviteCode = uni.getStorageSync('inviteCode')
            appletsLogin({
              code: loginRes.code,
              phoneCode: phoneAuth.code,
              encryptedData: phoneAuth.encryptedData,
              iv: phoneAuth.iv,
              inviteCode: inviteCode || ''
            })
              .then(res => {
                if (res.token) {
                  uni.removeStorageSync('inviteCode')
                  that.$store.commit('setToken', res.token);
                  uni.setStorageSync('token', res.token);
                  that.$store.commit('setUserInfo', res);
                  fastClick = true;
                  that.phoneLoginBusy = false;
                  uni.hideLoading();
                  if(that.tid && that.uid) {
                      uni.redirectTo({
                         url: '/pages/user/company/authorize?tid=' + that.tid + '&uid=' + that.uid,
                      });
                      return;
                   }
                  if (that.id) {
                    uni.redirectTo({
                      url: '/pages/contract/detail/index?id=' + that.id,
                    });
                  } else {
                    if (that.isCertification && !res.authentication) {
                      uni.navigateTo({
                        url: '/pages/user/personal/Certification',
                      });
                    } else {
                      uni.reLaunch({
                        url: '/pages/home/index',
                      });
                    }
                  }
                  return;
                }
                if (!res.openId) {
                  throw new Error('登录未返回 openId，请检查后端小程序配置');
                }
                // third-login 无 token 时进入手机号绑定；return 该链路，避免授权失败被表现成无反应。
                return bind(
                  Object.assign(
                    {
                      openId: res.openId,
                      inviteCode: uni.getStorageSync('inviteCode')
                    },
                    phoneAuth
                  )
                )
                  .then(data => {
                    if (data && data.token) {
                      uni.removeStorageSync('inviteCode')
                      that.$store.commit('setToken', data.token);
                      uni.setStorageSync('token', data.token);
                      that.$store.commit('setUserInfo', data);
                      if(that.tid && that.uid) {
                        uni.redirectTo({
                          url: '/pages/user/company/authorize?tid=' + that.tid + '&uid=' + that.uid,
                        });
                        return;
                      }
                      if (that.id) {
                        uni.redirectTo({
                          url: '/pages/contract/detail/index?id=' + that.id,
                        });
                      } else {
                        if (that.isCertification && !data.authentication) {
                          uni.navigateTo({
                            url: '/pages/user/personal/Certification',
                          });
                        } else {
                          uni.reLaunch({
                            url: '/pages/home/index',
                          });
                        }
                      }
                    } else {
                      // third-bind 返回无 token 时必须显式报错，否则用户感知为"没反应"
                      showLoginError('登录失败', data, '绑定失败，请重试。');
                    }
                  })
                  .catch(error => {
                    showLoginError('手机号快捷登录失败', error, '手机号快捷登录失败，请重试。');
                  })
                  .finally(() => {
                    fastClick = true;
                    that.phoneLoginBusy = false;
                    uni.hideLoading();
                  });
              })
              .catch(error => {
                showLoginError('登录失败', error, '登录失败，请重试。');
                fastClick = true;
                that.phoneLoginBusy = false;
                uni.hideLoading();
              });
          },
        });
      } else if (e.detail && e.detail.errMsg) {
        this.phoneLoginBusy = false;
        if (!this.privacyAuthorized) {
          this.showPrivacyModal();
          return;
        }
        showPhoneAuthDiagnostic(e.detail);
      } else {
        this.phoneLoginBusy = false;
        showPhoneAuthDiagnostic(e && e.detail);
      }
    },
    refreshHumanCheck() {
      if (!reg.phone.test(that.form.phone)) {
        that.common.showToast('请先输入正确手机号');
        return Promise.resolve();
      }
      return getSmsLoginChallenge(that.form.phone).then(data => {
        that.humanCheck = {
          phone: that.form.phone,
          question: data.question,
          token: data.challengeToken,
          answer: '',
        };
      });
    },
    getCode() {
      if (this.disabled) return;

      if (!that.form.phone.trim()) {
        that.common.showToast('手机号获取失败');
        return;
      }
      if (!reg.phone.test(that.form.phone)) {
        that.common.showToast('手机号格式有误');
        return;
      }
      if (!that.humanCheck.token || that.humanCheck.phone !== that.form.phone) {
        that.refreshHumanCheck();
        that.common.showToast('请先完成安全校验');
        return;
      }
      if (!that.humanCheck.answer.trim()) {
        that.common.showToast('请输入安全校验答案');
        return;
      }
      that.disabled = true;
      that.codeCountdown = 0;
      getCode({
        phone: that.form.phone,
        type: 1,
        challengeToken: that.humanCheck.token,
        challengeAnswer: that.humanCheck.answer,
      })
        .then(res => {
          that.humanCheck.token = '';
          that.humanCheck.answer = '';
          that.codeCountdown = 60;
          timer = setInterval(() => {
            if (that.codeCountdown > 1) {
              that.codeCountdown -= 1;
            } else {
              clearInterval(timer);
              timer = null;
              that.codeCountdown = 0;
              that.disabled = false;
            }
          }, 1000);
        })
        .catch(() => {
          that.disabled = false;
          that.codeCountdown = 0;
          that.refreshHumanCheck();
        });
    },
    submit() {
      if (!this.checked) {
        this.showTost();
        return;
      }
      if (this.disabledNext) return;
      if (!that.form.phone.trim()) {
        that.common.showToast('手机号不能为空');
        return;
      }
      if (!reg.phone.test(that.form.phone)) {
        that.common.showToast('手机号格式有误');
        return;
      }

      // 2验证码登录
      if (!that.form.verificationCode.trim()) {
        that.common.showToast('请输入验证码');
        return;
      }

      uni.showLoading();
      const inviteCode = uni.getStorageSync('inviteCode')
      loginBySms({
        ...that.form,
        inviteCode: inviteCode || ''
      }).then(data => {
        uni.hideLoading();
        if (data.token) {
          uni.removeStorageSync('inviteCode')
          uni.setStorageSync('phone', that.form.phone);
          that.$store.commit('setToken', data.token);
          uni.setStorageSync('token', data.token);
          that.$store.commit('setUserInfo', data);

          if(that.tid && that.uid) {
             uni.redirectTo({
               url: '/pages/user/company/authorize?tid=' + that.tid + '&uid=' + that.uid,
              });
              return;
           }

          if (that.id) {
            uni.redirectTo({
              url: '/pages/contract/detail/index?id=' + that.id,
            });
          } else {
            uni.reLaunch({
              url: '/pages/home/index',
            });
          }
        }
      });
    },
  },
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.login-hub {
  @include signing-palette;
  --ds-color-canvas: #f4f7fc;
  --ds-color-muted: #{mix($uni-color-paragraph, $uni-bg-color, 90%)};
  --ds-color-action: #{mix($uni-color-title, darken($uni-color-primary, 12%), 36%)};
  --ds-color-ice: #edf3fa;
  --ds-color-border: #{transparentize($uni-color-primary, .93)};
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
  box-shadow: var(--ds-panel-shadow);
}
.login-hub {
  --ds-color-field: #f4f7fc;
  --ds-color-control: #e1edff;
  --ds-color-hint: var(--ds-color-muted);
  --ds-color-focus: #{transparentize($uni-color-primary, .84)};
}
.hub-body { position: relative; padding-bottom: calc(48rpx + env(safe-area-inset-bottom)); }
.architecture { position: absolute; left: 0; top: 0; width: 100%; height: 600rpx; pointer-events: none; }
.hub-nav, .brand-panel, .login-card { position: relative; }
.brand-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 72rpx 20rpx 58rpx;
  /* #ifdef H5 */
  padding-top: calc(13vh + env(safe-area-inset-top));
  /* #endif */
}
.brand-logo {
  display: flex;
  justify-content: center;
  align-items: center;
  background: var(--ds-color-panel);
  width: 140rpx;
  height: 140rpx;
  position: relative;
  border-radius: 40rpx;
  box-shadow: 0 10px 26px rgba(24, 73, 166, .13), inset 0 0 0 1px var(--ds-color-border);
}
.brand-logo-fallback { font-size: 62rpx; font-weight: 650; color: var(--ds-color-primary); }
.brand-logo-image { position: absolute; width: 80%; height: 80%; border-radius: 28rpx; opacity: 0; }
.brand-logo-image--ready { opacity: 1; }
.brand-name { margin-top: 30rpx; font-size: 46rpx; font-weight: 700; line-height: 1.3; }
.brand-desc { margin-top: 14rpx; color: var(--ds-color-muted); font-size: 26rpx; }
.login-card { padding: 44rpx 40rpx 14rpx; border-radius: 40rpx; }
.auth-title { display: block; font-size: 35rpx; font-weight: 650; }
.auth-desc { display: block; margin-top: 8rpx; font-size: 24rpx; color: var(--ds-color-muted); }
.h5-login-form { display: flex; flex-direction: column; gap: 22rpx; margin-top: 36rpx; }
.field {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-height: 96rpx;
  padding: 0 14rpx 0 24rpx;
  border-radius: 22rpx;
  background: var(--ds-color-field);
  border: 1px solid var(--ds-color-border);
  &:focus-within { background: var(--ds-color-panel); border-color: var(--ds-color-primary); box-shadow: 0 0 0 3px var(--ds-color-focus); }
}
.form-icon { flex: none; width: 36rpx; height: 36rpx; margin-right: 16rpx; }
.h5-login-input { min-width: 0; flex: 1; height: 88rpx; font: 400 30rpx/1.4 var(--ds-font-data); font-variant-numeric: tabular-nums; }
.field ::v-deep .place { color: var(--ds-color-hint); font: 400 28rpx/1.45 -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.h5-human-question { min-height: 88rpx; width: 54%; color: var(--ds-color-action); font-size: 26rpx; font-weight: 500; }
.h5-human-input { border-left: 1px solid var(--ds-color-focus); height: 46rpx; text-align: center; }
.btn-code {
  flex: none;
  border-radius: 40rpx;
  padding: 0 22rpx;
  min-height: 66rpx;
  color: var(--ds-color-action);
  background: var(--ds-color-control);
  font-size: 24rpx;
  font-weight: 550;
  &[disabled] { color: var(--ds-color-muted); background: var(--ds-color-ice); }
}
.agreement { margin: 30rpx 0 32rpx; }
/* #ifdef H5 */
.agreement ::v-deep {
  .text-28 { align-items: flex-start; justify-content: flex-start; font-size: 23rpx; line-height: 1.65; color: var(--ds-color-muted); margin: 0; }
  .check-box { flex: none; margin: 4rpx 12rpx 0 0; border-radius: 8rpx; }
  .check-box + uni-view { flex: none; }
  .text-link { color: var(--ds-color-action); min-width: 0; }
}
/* #endif */
.btn-login {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  min-height: 94rpx;
  padding: 0;
  border-radius: 48rpx;
  background-image: linear-gradient(135deg, rgba(8, 38, 122, .18), rgba(8, 38, 122, .04)), var(--ds-metal);
  color: var(--ds-color-panel);
  font-family: inherit;
  font-size: 30rpx;
  font-weight: 600;
  line-height: 1.4;
  &::after { border: none; }
  &[disabled] { color: var(--ds-color-panel); filter: saturate(.82); }
  &:focus-visible { outline: 2px solid var(--ds-color-ink); outline-offset: 2px; }
  &:active { opacity: .8; }
}
.defer-login { width: 100%; justify-content: center; min-height: 88rpx; margin-top: 10rpx; font-size: 26rpx; color: var(--ds-color-muted); }
@media screen and (min-width: 561px) {
  .architecture { mask-image: linear-gradient(90deg, transparent, black 12%, black 88%, transparent); }
}
@media screen and (max-height: 740px) {
  .brand-panel { padding-top: calc(6vh + env(safe-area-inset-top)); padding-bottom: 38rpx; }
  .login-card { padding-top: 34rpx; }
}
</style>
