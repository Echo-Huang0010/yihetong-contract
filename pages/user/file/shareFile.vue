<template>
  <view class="page" v-if="contractData">
    <image src="/static/IconPdf.png" class="icon"></image>
    <view class="name">{{ contractData.name }}.pdf</view>
    <!-- <view class="text-30">463.1K</view> -->
    <view class="box">
      <view class="bold text-32">下载方式</view>
      <view class="text-28 color-grey">将文件分享微信好友</view>
      <button class="text-28" type="primary" :loading="preparing || sharing" :disabled="preparing || sharing" @click="share">{{ preparing ? '文件准备中' : '分享文件' }}</button>
    </view>
  </view>
</template>
<script>
import userInfoApi from '@/api/api.js';
import config from '@/config/index.js';
import { downloadDocumentFile, openDocumentFile } from '@/utils/document-file.js';
export default {
  data() {
    return {
      contractId: '',
      contractData: '',
      filePath: '',
      preparing: false,
      sharing: false,
    };
  },
  onLoad(e) {
    if (e.contractId) {
      this.contractId = e.contractId;
      this.getDetail();
    }
  },
  methods: {
    getDetail() {
      userInfoApi
        .contractDetails({
          contractId: this.contractId,
        })
        .then(res => {
          this.contractData = res;
          // Download first so sharing is invoked directly by the next user gesture.
          // #ifdef MP-WEIXIN
          return this.prepareFile();
          // #endif
        }).catch(() => uni.showToast({ title: '文件信息加载失败，请重新进入', icon: 'none' }));
    },
    async prepareFile() {
      this.preparing = true;
      try {
        if (!this.contractData.url) throw new Error('合同暂未生成可下载文件');
        try {
          this.filePath = await downloadDocumentFile(this.contractData.url);
        } catch (error) {
          // Existing server proxy validates the configured OSS source; no new URL trust rule.
          this.filePath = await downloadDocumentFile(`${config.getBaseUrl()}/upload/v1/pdf?url=${encodeURIComponent(this.contractData.url)}`);
        }
        return true;
      } catch (error) {
        uni.showToast({ title: error.message || '文件下载失败，请点击重试', icon: 'none' });
        return false;
      } finally {
        this.preparing = false;
      }
    },
    async share() {
      if (this.preparing || this.sharing) return;
      // #ifdef H5
      if (this.contractData && this.contractData.url && typeof window !== 'undefined') {
        const downloadWindow = window.open(`${config.getBaseUrl()}/upload/v1/pdf?url=${encodeURIComponent(this.contractData.url)}`, '_blank');
        if (downloadWindow) downloadWindow.opener = null;
        else uni.showToast({ title: '请允许浏览器打开下载窗口', icon: 'none' });
      }
      return;
      // #endif
      // #ifdef MP-WEIXIN
      if (!this.filePath) {
        if (await this.prepareFile()) uni.showToast({ title: '文件已准备好，请再次点击分享', icon: 'none' });
        return;
      }
      this.sharing = true;
      try {
        if (typeof wx.shareFileMessage === 'function') {
          wx.shareFileMessage({
            filePath: this.filePath,
            fileName: String(this.contractData.name || '合同').replace(/\.pdf$/i, '') + '.pdf',
            fail: (error) => {
              if (!/cancel/i.test(error.errMsg || '')) {
                this.filePath = '';
                uni.showToast({ title: '分享失败，请重试或更新微信版本', icon: 'none' });
              }
            },
            complete: () => { this.sharing = false; },
          });
        } else {
          await openDocumentFile(this.filePath, 'pdf');
          this.sharing = false;
        }
      } catch (error) {
        this.sharing = false;
        uni.showToast({ title: error.message || '分享失败，请更新微信后重试', icon: 'none' });
      }
      // #endif
    },
  },
};
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  padding: 164rpx 32rpx 64rpx;
  background: white;
  display: flex;
  flex-direction: column;
  align-items: center;
  .icon {
    width: 74rpx;
    height: 74rpx;
  }
  .name {
    font-size: 32rpx;
    padding: 24rpx 64rpx;
    text-align: center;
    font-weight: bold;
  }
  .box {
    margin-top: 180rpx;
    text-align: center;
    padding: 80rpx 64rpx;
    border: 1px solid #f1f1f1;
    border-radius: 12rpx;
    button {
      width: 560rpx;
      height: 88rpx;
      line-height: 88rpx;
    }
    .color-grey {
      line-height: 72rpx;
    }
  }
}
</style>
