<!--
 * @Description:
 * @LastEditTime: 2023-11-02 18:22:04
 * @LastEditors: wudi
 * @Author: 刘仁秀
 * @Date: 2022-09-02 15:21:16
-->
<template>
  <view class="page-base">
    <template v-if="type == 1">
      <view class="flex-fs title">
        <view class="text-30 color-base bold">实名认证</view>
        <view class="tip text-26 color-grey-minor">* 需要验证由本人开户的手机号</view>
      </view>
      <view class="form-box">
        <view class="form-name bold text-28 color-base required">真实姓名</view>
        <input
          class="text-28 color-base"
          type="text"
          v-model.trim="form.nickname"
          placeholder="请输入您的真实姓名"
          placeholder-class="place"
          :adjust-position="true"
        />
      </view>
      <view class="form-box">
        <view class="form-name bold text-28 color-base required">身份证</view>
        <input
          class="text-28 color-base"
          type="text"
          v-model="form.idNumber"
          placeholder="请输入您的身份证号"
          placeholder-class="place"
          :adjust-position="true"
        />
      </view>
      <view class="form-box">
        <view class="form-name bold text-28 color-base required">手机号</view>
        <input
          class="text-28 color-base"
          type="text"
          :maxlength="18"
          v-model="form.phone"
          disabled
          placeholder="手机号"
          placeholder-class="place"
          :adjust-position="true"
        />
      </view>
      <!-- <view class="form-box">
				<view class="form-name required">验证码</view>
				<view class="flex-sb">
					<input type="text" v-model='form.verificationCode' placeholder="请输入验证码" placeholder-class="place"/>
					<button type="primary" :disabled='disabled' @click="getCode">{{ btnText }}</button>
				</view>
			</view> -->
      <view class="btn btn-primary text-28" @click="getCode">立即认证</view>
    </template>
    <template v-if="type == 2">
      <view class="success-box flex-col">
        <image class="img-back" src="/static/legacy/yiqiqian.oss-cn-shanghai.aliyuncs.com/images/ImgBackSuccess.png" />
        <view class="text-26 color-base">恭喜你已通过个人实名认证！</view>
        <navigator hover-class="none" open-type="switchTab" :url="jumpUrl" class="btn-primary">
          {{ jumpSeconds }}S 发起签署
        </navigator>
      </view>
    </template>
  </view>
</template>

<script>
var that,
  timer = null;
var timer2;
import reg from '@/utils/reg.js';
import userInfoApi from '@/api/api.js';
import { auth, backfill, authUserRecord } from '@/api/company.js';
import { setCache, getCache } from '@/utils/cache.js';
import { isServerPersonalAuthVerified, hasValidAuthLaunchUrl } from '@/utils/personal-auth-state.js';
import { mapState, mapActions } from 'vuex';

function readableFailReason(value) {
  if (value === null || value === undefined) return '';
  const reason = String(value).trim();
  // 历史认证失败记录可能没有失败原因，不能把 null/undefined 占位弹给用户。
  if (!reason || reason.toLowerCase() === 'null' || reason.toLowerCase() === 'undefined') {
    return '';
  }
  return reason;
}

export default {
  data() {
    return {
      form: {
        nickname: '',
        idNumber: '',
        phone: '',
        verificationCode: '',
        type: 6,
        reAuth: false,
      },
      disabled: false,
      btnText: '获取验证码',
      type: 0,
      jumpSeconds: 3,
      showPage: false,
      originType: null,
      id: '',
      authRecordObj: null,
      jumpUrl: '/pages/home/index',
    };
  },
  computed: { ...mapState(['userInfo']) },

  onShow() {
    that = this;
    // if(getCache('eCerURL')){
    // 	uni.redirectTo({
    // 		url: '/pages/user/company/authorize?path='+ encodeURIComponent(getCache('eCerURL'))
    // 	})
    // }else{
    // 	that.showPage = true
    // }
  },
  onLoad(e) {
    that = this;
    that.form.phone = (this.userInfo && this.userInfo.phone) || uni.getStorageSync('phone') || '';
    that.form.nickname = (this.userInfo && this.userInfo.nickname) || '';
    console.log('e :', e);
    if (e.originType) that.originType = e.originType;
    if (e.id) {
      that.id = e.id;
    }
    that.disabled = false;
    if (Number(e.type) === 2) {
      // 不再仅凭路由参数 e.type == 2 直接进入成功态，须先向服务端核验真实认证状态
      that.type = 1;
      that.verifyServerPersonalAuth().then(verified => {
        if (verified) {
          that.success();
        } else {
          that.type = 1;
          that.getAuthRecord();
        }
      });
      return;
    }
    that.type = 1;
    that.getAuthRecord();
  },
  onUnload() {
    if (timer2) clearInterval(timer2);
  },
  methods: {
    ...mapActions(['uinfo']),
    showFeedback(message) {
      if (this.common && typeof this.common.showToast === 'function') {
        this.common.showToast(message);
      } else {
        uni.showToast({
          title: message,
          icon: 'none',
        });
      }
    },
    verifyServerPersonalAuth() {
      const type = this.originType === 'sign' ? 7 : 6;
      const params = this.id || '';
      return userInfoApi
        .getAuthState({ type, params }, { silent: true })
        .catch(() => null)
        .then(authStateRes => {
          return this.uinfo({ silent: true })
            .catch(() => null)
            .then(freshUserInfo => {
              const resolvedUserInfo = freshUserInfo !== undefined ? freshUserInfo : this.userInfo;
              return isServerPersonalAuthVerified(authStateRes, resolvedUserInfo);
            });
        });
    },
    success() {
      that.type = 2;
      if (timer2) clearInterval(timer2);
      timer2 = setInterval(() => {
        if (that.jumpSeconds > 1) that.jumpSeconds--;
        else {
          clearInterval(timer2);
          if (that.originType && that.originType === 'sign') {
            if (that.id) {
              uni.redirectTo({
                url: '/pages/contract/detail/index?id=' + that.id,
              });
            } else {
              uni.navigateBack({
                delta: 1,
              });
            }
          } else if (that.originType && that.originType === 'mine') {
            uni.reLaunch({
              url: '/pages/user/index',
            });
          } else {
            uni.reLaunch({
              url: '/pages/user/index',
            });
          }
        }
      }, 1000);
    },
    getCode() {
      that.form.nickname = that.form.nickname;
      if (!that.form.nickname) {
        that.common.showToast('请输入真实姓名');
        return;
      }
      if (that.form.nickname.length < 2) {
        that.common.showToast('真实姓名至少两个字');
        return;
      }
      if (!that.form.idNumber) {
        that.common.showToast('请输入身份证号');
        return;
      }
      if (!reg.idCard.test(that.form.idNumber)) {
        that.common.showToast('身份证号有误');
        return;
      }
      if (!that.form.phone) {
        that.common.showToast('手机号获取失败');
        return;
      }
      if (that.disabled) return;
      that.disabled = true;
      console.log('that.originType :', that.originType);
      if (that.originType && that.originType === 'mine') {
        //type = 6 我的
        that.form.type = 6;
      } else if (that.originType && that.originType === 'sign' && that.id) {
        //type = 7 合同详情
        that.form.type = 7;
        that.form.params = that.id;
      }
      return auth(that.form)
        .then(res => {
          that.form.reAuth = false;
          if (hasValidAuthLaunchUrl(res)) {
            that.disabled = false;

            // setCache('eCerURL',res,1*60*60)
            uni.redirectTo({
              url: '/pages/user/company/authorize?path=' + encodeURIComponent(res.trim()) + 
                  (that.id ? '&contractId=' + that.id : '') + 
                  (that.originType ? '&originType=' + that.originType : '') +
                  '&source=personal',
            });
            return;
          }
          // 返回空链接或非有效链接时，不再盲目进入成功态；先刷新服务端状态确认
          return that.verifyServerPersonalAuth().then(verified => {
            that.disabled = false;
            if (verified) {
              that.success();
            } else {
              that.showFeedback('未获取到有效实名链接或认证仍在处理中，请稍后刷新状态');
            }
          });
        })
        .catch(() => {
          console.log('0000000000000000');
          that.disabled = false;
        });
    },
    getAuthRecord() {
      authUserRecord().then(res => {
        this.authRecordObj = res;
        // this.form.nickname = res.authName;
        // this.form.idNumber = res.authName;
        // this.form.phone = res.authName;
      });
    },
  },
  watch: {
    originType(value) {
      console.log('value :', value);
      if (value && value === 'mine') {
        that.jumpUrl = '/pages/user/index';
      } else if (value && value === 'sign') {
        that.jumpUrl = '/pages/contract/detail/index?id=' + that.id;
      } else {
        that.jumpUrl = '/pages/home/index';
      }
      console.log('that.jumpUrl :', that.jumpUrl);
    },
    authRecordObj(obj) {
      // obj.authState 认证状态
      // 1:认证中(需分有无obj.authUrl,如果有就直接跳转obj.authUrl,没有就弹窗提示认证中请等待)
      // 2:认证成功 直接跳转 success方法
      // 3:认证失败 弹出提示框告知用户认证失败 关闭后可重新填写认证信息
      if (!obj) return;
      switch (obj.authState) {
        case 1:
          if (hasValidAuthLaunchUrl(obj.authUrl)) {
            uni.showModal({
              content: '您之前上传过认证资料，若继续操作请点击继续认证按钮',
              confirmText: '继续认证',
              cancelText: '重新认证',
              confirmColor: '#dd524d',
              cancelColor: '#999999',
              success: function (res) {
                if (res.confirm) {
                  uni.redirectTo({
                    url: '/pages/user/company/authorize?path=' + encodeURIComponent(obj.authUrl.trim()) +
                      (that.id ? '&contractId=' + that.id : '') +
                      (that.originType ? '&originType=' + that.originType : '') +
                      '&source=personal',
                  });
                } else if (res.cancel) {
                  // 用户明确选择重新填写时，下一次提交允许替换未完成的旧认证流程。
                  that.form.reAuth = true;
                  that.authRecordObj = null;
                  uni.showToast({
                    title: '请修改信息后重新提交',
                    icon: 'none',
                  });
                }
              },
            });
          } else {
            uni.showModal({
              content: '企业认证中，请等待',
              confirmText: '刷新状态',
              cancelText: '取消',
              confirmColor: '#dd524d',
              cancelColor: '#999999',
              success: function (res) {
                if (res.confirm) {
                  // 刷新认证状态
                  that.getAuthRecord();
                }
              },
            });
          }
          break;
        case 2:
          that.verifyServerPersonalAuth().then(verified => {
            if (verified) {
              that.success();
            }
          });
          break;
        case 3:
          const failReason = readableFailReason(obj.failReason);
          if (failReason) {
            uni.showModal({
              // 只展示真实失败原因；空原因保持表单可重填，避免登录后出现 null 弹窗。
              content: failReason,
              showCancel: false,
              confirmText: '重新认证',
              // cancelText: '取消',
              confirmColor: '#dd524d',
              // cancelColor: '#999999',
              success: function (res) {
                if (res.confirm) {
                  console.log('重新认证');
                }
              },
            });
          }
          break;
        default:
          break;
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.page-base {
  padding-bottom: calc(32rpx + env(safe-area-inset-bottom)) !important;
}
.title {
  margin-top: 32rpx;
  width: 686rpx;
}
.tip {
  font-size: $uni-font-size-sm;
  margin-left: 20rpx;
  color: $uni-text-color-grey;
}
.form-box {
  box-sizing: border-box;
  padding: 32rpx;
  width: 686rpx;
  margin-top: 30rpx;
  background: #fff;
  border-radius: 12rpx;
  .form-name {
    margin-bottom: 20rpx;
    padding-bottom: 20rpx;
    border-bottom: 1px solid $uni-border-color;
  }
}
.btn {
  width: 598rpx;
  height: 88rpx;
  border-radius: $uni-border-radius-base;
  margin: 80rpx 40rpx 20rpx;
}

::v-deep {
  uni-button[type='primary'],
  uni-button[disabled][type='primary'] {
    background-color: $uni-color-primary;
  }
}
.success-box {
  position: relative;
  margin-top: 32rpx;
  width: 686rpx;
  height: 992rpx;
  background: linear-gradient(180deg, #dbe2ff 0%, #ffffff 15%);
  border-radius: 12rpx;

  .text-26 {
    position: absolute;
    top: 382rpx;
  }

  .btn-primary {
    margin-top: 80rpx;
    width: 598rpx;
    height: 88rpx;
    border-radius: 8rpx;
  }

  .img-back {
    margin-top: 80rpx;
    width: 490rpx;
    height: 414rpx;
  }
}
</style>
