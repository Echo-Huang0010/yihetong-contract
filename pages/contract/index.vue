<template>
  <view class="contract-hub" data-brand="neutral" data-context="product">
    <view class="filter-head">
      <view class="filter-width">
        <view class="hub-nav" :style="navStyle">
          <text>合同管理</text>
          <button v-if="contract && contract.length > 1 && current < 3 && userInfo &&
              (userInfo.batchSignPlan == 1 || userInfo.batchSignPlan == 2) && !onChecking"
            class="tap batch-btn" @click="onChecking = true">
            <image class="batch-icon" src="/static/contract_batch.png" mode="aspectFit" />批量签署
          </button>
        </view>
        <view class="filters">
          <scroll-view scroll-x class="tabs-scroll-view" :show-scrollbar="false" scroll-with-animation
            :scroll-into-view="current > 1 ? 'status-' + (current - 1) : 'filter-start'">
            <view id="filter-start" class="filter-strip">
              <button v-for="(item, index) in list" :key="item.id" :id="'status-' + index"
                class="tap tab-button" :class="{ active: current === index }" :aria-pressed="current === index"
                @click="switchClick(index)">{{ item.name }}</button>
            </view>
          </scroll-view>
        </view>
      </view>
    </view>
    <view class="hub-body">
      <view class="panel approval-entry" :class="{ 'has-pending': approvalPendingCount > 0 }">
        <view class="approval-tile">
          <image class="approval-icon" :src="approvalIcon" mode="aspectFit" />
        </view>
        <view class="approval-copy">
          <text class="approval-title">预发起审批</text>
          <text class="approval-desc">审批通过后可发起正式合同</text>
        </view>
        <view v-if="approvalPendingCount > 0" class="approval-badge">
          <text class="badge-count">{{ approvalPendingCount > 99 ? '99+' : approvalPendingCount }}</text> 待处理
        </view>
        <button class="tap approval-link" aria-label="查看预发起审批" @click="navigateTo('/pages/contract/approval/index')">
          <image class="arrow" src="/static/user_arrow.png" mode="aspectFit" />
        </button>
      </view>
      <view class="contract-list" v-if="contract.length" :class="{ choosing: onChecking }">
        <view v-for="item in contract" :key="item.id" class="item-box"
          :class="{ disabled: onChecking === true && (item.disabled || (checkList.length === maxLength && item.checked !== true)) }"
          @click="check(item)">
          <view v-if="onChecking" class="check-icon" :class="{ checked: item.checked === true }">
            <image v-if="item.checked === true" class="tick" src="/static/contract_selected.png" mode="aspectFit" />
          </view>
          <contractCard :canClick="!onChecking" :item="item" :filter-self="params.self"
            @scan-sign="handleScanSign" @cancel="handleCancel" />
        </view>
      </view>
      <loadMore v-if="loading" />
      <baseline v-if="showBaseline" />
      <view v-if="noData" class="empty-container">
        <image src="/static/empty_contract.png" class="empty-art" mode="aspectFit" />
        <text class="empty-title">{{ current ? '暂无符合条件的合同' : '暂无合同' }}</text>
        <text class="empty-copy">{{ current ? '试试其他筛选条件' : '发起或收到的合同会显示在这里' }}</text>
        <button v-if="activeSetting.startContractEnabled !== false" class="tap primary" @click="navigateTo('/pages/contract/sign/index')">发起签署合同</button>
      </view>
      <view v-if="onChecking === true" class="batch-bar">
        <button class="tap select-all" @click="onCheckAll">
          <view class="check-icon" :class="{ checked: checkAll }">
            <image v-if="checkAll" class="tick" src="/static/contract_selected.png" mode="aspectFit" />
          </view>全选
        </button>
        <view class="selected-count">已选 <text class="badge-count">{{ checkList.length }}</text> 项</view>
        <button class="tap primary" :disabled="checkList.length < 1" @click="onBatch">批量签署</button>
        <button class="tap clear" @click="onClear">取消</button>
      </view>
    </view>
    <view class="footer-layer"><tabbar /></view>
    <uni-popup ref="qrCodePopup" type="center">
      <view class="qr-popup">
        <view class="qr-title">合同签署二维码</view>
        <view class="qr-content">
          <uqrcode ref="uqrcode" canvas-id="qrcode" :value="qrCodeUrl" :options="qrCodeOptions" @tap="copyLinkFromCanvas"></uqrcode>
        </view>
        <view class="qr-tip">请使用微信扫一扫</view>
        <button class="close-btn" @click="closeQrCode">关闭</button>
      </view>
    </uni-popup>
  </view>
</template>

<script>
import { mapState } from 'vuex';
import contractCard from '../home/components/contractCard';
import userInfoApi from '@/api/api.js';
import { approvalMine } from '@/api/contract-approval.js';
import { getSignUrl } from '@/api/seal.js';
import config from '@/config/index.js';
import setting from '@/config/setting.js';

function urlHost(value) {
  const match = String(value || '').trim().match(/^https?:\/\/([^/?#]+)/i);
  return match ? match[1].toLowerCase() : '';
}

// 不需要导入uQRCode，可以直接使用
export default {
  components: {
    contractCard,
  },
  data() {
    return {
      navStyle: '',
      contract: [],
      current: 0,
      maxLength: 10,
      list: [
        {
          id: 0,
          state: '',
          self: '',
          showStartWithMe: false,
          name: '全部',
        },
        {
          id: 7,
          state: '',
          self: '',
          showStartWithMe: true,
          name: '我发起的',
        },
        {
          id: 1,
          state: 0,
          self: 1,
          showStartWithMe: false,
          name: '待我处理',
        },
        {
          id: 2,
          state: 0,
          self: 0,
          showStartWithMe: false,
          name: '待他人处理',
        },
        {
          id: 3,
          state: 1,
          self: '',
          showStartWithMe: false,
          name: '已完成',
        },
        {
          id: 4,
          state: 2,
          self: '',
          showStartWithMe: false,
          name: '已拒签',
        },
        {
          id: 5,
          state: 3,
          self: '',
          showStartWithMe: false,
          name: '已撤销',
        },
        {
          id: 6,
          state: 4,
          self: '',
          showStartWithMe: false,
          name: '已逾期',
        },
      ],
      params: {
        pageNum: 1,
        pageSize: 10,
        state: '', // 0待处理,1已完成,2已拒签,3已撤销,4已逾期
        self: '', // 0查询他人,1查询自己,不传查询所有
        showStartWithMe: false,
      },
      hasMore: false,
      loading: true,
      onChecking: false,
      qrCodeUrl: '', // 二维码链接
      qrCodeOptions: {
        margin: 10,
        size: 300,
        backgroundColor: '#ffffff',
        foregroundColor: '#000000'
      },
      approvalPendingCount: 0,
      approvalBadgeLoading: false,
    };
  },
  computed: {
    approvalIcon() {
      return this.approvalPendingCount > 0 ? '/static/contract_pending.png' : '/static/contract_approval.png';
    },
    noData() {
      return !this.loading && !this.contract.length;
    },
    showBaseline() {
      return !this.hasMore && !this.loading && this.params.pageNum > 1;
    },
    checkList() {
      return this.contract.filter(i => i.checked === true);
    },
    canCheckList() {
      return this.contract.filter(i => i.disabled === false);
    },
    checkAll() {
      return (
        this.checkList.length === this.maxLength ||
        (this.checkList.length === this.canCheckList.length && this.checkList.length > 0)
      );
    },
    ...mapState(['token', 'userInfo', 'brandConfig']),
    activeSetting() {
      return this.brandConfig || setting;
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
    const type = uni.getStorageSync('contractType');
    if (type) {
      this.current = type;
      uni.removeStorageSync('contractType');
    }
    this.init();
    this.fetchApprovalBadge();
  },
  onHide() {
    setTimeout(() => {
      this.onClear();
    }, 300);
  },
  methods: {
    loadMore() {
      if (this.hasMore) {
        this.loading = true;
        this.params.pageNum++;
        this.getData();
      }
    },
    init() {
      this.loading = true;
      this.params.state = this.list[this.current].state;
      this.params.self = this.list[this.current].self;
      this.params.showStartWithMe = this.list[this.current].showStartWithMe;
      this.params.pageNum = 1;
      if (!this.token) {
        this.loading = false;
        this.approvalPendingCount = 0;
        return;
      }
      this.getData();
    },
    fetchApprovalBadge() {
      if (!this.token || this.approvalBadgeLoading) {
        if (!this.token) {
          this.approvalPendingCount = 0;
        }
        return;
      }
      this.approvalBadgeLoading = true;
      approvalMine({}, { silent: true })
        .then(records => {
          const list = Array.isArray(records) ? records : [];
          this.approvalPendingCount = list.filter(item => {
            const status = Number(item && item.approvalStatus);
            return status === 2 || status === 3;
          }).length;
        })
        .catch(() => {
          this.approvalPendingCount = 0;
        })
        .finally(() => {
          this.approvalBadgeLoading = false;
        });
    },
    getData() {
      this.hasMore = false;
      userInfoApi.contractList(this.params).then(data => {
        const rows = Array.isArray(data && data.rows) ? data.rows : [];
        const currentUser = this.userInfo || {};
        const batchSignPlan = Number(currentUser.batchSignPlan);
        data = data || {};
        data.rows = rows.map(item => {
          const signUrl = String(item.signUrl || '');
          item.disabled = false;
          item.isInitiator = item.initiatorId === currentUser.id;
          if (!signUrl || (item.state != 0 && item.state != -2)) {
            item.disabled = true;
          } else if (batchSignPlan === 1 && urlHost(signUrl) !== urlHost(config.yiLinkUrl)) {
            item.disabled = true;
          } else if (batchSignPlan === 2 && !urlHost(signUrl).endsWith('.h5.esign.cn')) {
            item.disabled = true;
          }
          return item;
        });
        if (this.params.pageNum == 1) {
          this.contract = data.rows;
        } else {
          this.contract = this.contract.concat(data.rows);
        }
        if (data.rows.length == this.params.pageSize) {
          this.hasMore = true;
        }
        this.loading = false;
        uni.stopPullDownRefresh();
      }).catch(() => {
        if (this.params.pageNum === 1) {
          this.contract = [];
        }
        this.loading = false;
        uni.stopPullDownRefresh();
      });
    },
    switchClick(index) {
      //导航切换
      this.current = index;
      this.contract = [];
      this.params.pageNum = 1;
      this.params.state = this.list[index].state;
      this.params.self = this.list[index].self;
      this.params.showStartWithMe = this.list[index].showStartWithMe;
      this.loading = true;
      if (!this.token) {
        this.loading = false;
        return;
      }
      this.onChecking = false;
      this.getData();
    },
    navigateTo(url) {
      if (this.token) {
        this.common.navigateTo(url);
      } else {
        this.common.toLogin();
      }
    },
    check(item) {
      if (!item.signUrl || (item.state != 0 && item.state != -2) || item.disabled) {
        return;
      }
      item.checked = item.checked === true ? false : true;
      this.contract = [].concat(this.contract);
    },
    onCheckAll() {
      let val;
      if (this.checkAll) val = this.checkAll;
      else val = this.checkList.length === this.maxLength;
      this.contract.forEach(i => {
        if (
          !i.signUrl ||
          (i.state != 0 && i.state != -2) ||
          this.checkList.length === this.maxLength ||
          i.disabled
        ) {
          i.checked = false;
        } else {
          i.checked = !val;
        }
        this.contract = [...this.contract, ...[]];
      });
    },
    onBatch() {
      const that = this;
      uni.showModal({
        content: `您正在批量签署${that.checkList.length}份合同，当您选择批量签署时，代表您已完全阅读并熟知并确认每一份文档的内容。`,
        confirmText: '确认',
        confirmColor: '#317CFF',
        success: function (res) {
          if (res.confirm) {
            if (that.userInfo.batchSignPlan == 2) {
              // batch sign via open platform, no redirect to avoid duplicate page
              const ids = that.checkList.map(i => {
                return i.id;
              });
              getSignUrl({
                ids: ids,
              }).then(res => {
                if (res) {
                  uni.navigateTo({
                    url: '/pages/user/company/authorize?path=' + encodeURIComponent(res),
                  });
                } else {
                  uni.showToast({
                    title: '签署链接获取失败！',
                    icon: 'none',
                  });
                }
              });
            } else {
              setTimeout(() => {
                uni.$emit('checkList', that.checkList);
              }, 200);
              uni.navigateTo({
                url: '/pages/contract/signByBatch/index',
              });
            }
          }
        },
      });
    },
    onClear() {
      this.onChecking = false;
      this.contract = this.contract.map(i => {
        i.checked = false;
        return i;
      });
    },
    handleScanSign(item) {
      console.log('扫码签收到的item:', item);

      // 检查item是否为字符串，如果是则解析为对象
      let itemData = item;
      if (typeof itemData === 'string') {
        try {
          itemData = JSON.parse(itemData);
          console.log('解析后的item:', itemData);
        } catch (error) {
          console.error('解析item失败:', error);
        }
      }

      if (!itemData || !itemData.id) {
        this.common.showToast('合同ID不存在');
        return;
      }

      // 生成新的二维码链接格式
      this.qrCodeUrl = `${config.getBasicsUrl()}/mp?id=${itemData.id}&uid=${this.userInfo.id}`;
      console.log('生成二维码链接:', this.qrCodeUrl);

      // 打开弹窗
      this.$refs.qrCodePopup.open();
    },
    closeQrCode() {
      this.$refs.qrCodePopup.close();
    },
    handleCancel(item) {
      console.log('撤销收到的item:', item);

      // 检查item是否为字符串，如果是则解析为对象
      let itemData = item;
      if (typeof itemData === 'string') {
        try {
          itemData = JSON.parse(itemData);
          console.log('解析后的item:', itemData);
        } catch (error) {
          console.error('解析item失败:', error);
        }
      }

      if (!itemData || !itemData.id) {
        this.common.showToast('合同ID不存在');
        return;
      }

      uni.showModal({
        title: '撤销确认',
        content: '确定要撤销该合同吗？撤销后无法恢复。',
        confirmColor: '#317CFF',
        success: (res) => {
          if (res.confirm) {
            uni.showLoading({
              title: '撤销中...'
            });

            userInfoApi.cancellationOfContract({}, itemData.id)
              .then(() => {
                uni.hideLoading();
                this.common.showToast('撤销成功');
                // 刷新列表
                this.params.pageNum = 1;
                this.loading = true;
                this.contract = [];
                this.getData();
              })
              .catch(err => {
                uni.hideLoading();
                this.common.showToast('撤销失败：' + (err.message || '未知错误'));
              });
          }
        }
      });
    },
    copyLinkFromCanvas() {
      if (this.qrCodeUrl) {
        uni.setClipboardData({
          data: this.qrCodeUrl,
          success: () => {
            this.common.showToast('链接已复制到剪贴板');
          }
        });
      }
    },
  },
  onReachBottom() {
    if (this.hasMore) {
      this.loading = true;
      this.params.pageNum++;
      this.getData();
    }
  },
  onPullDownRefresh() {
    this.loading = true;
    this.params.pageNum = 1;
    this.getData();
  },
  // 小程序分享功能
  onShareAppMessage(res) {
    console.log('分享', res);
    // 来自contractCard的分享按钮
    if (res.from === 'button' && res.target) {
      let itemData = res.target.dataset.item;
      console.log('item', itemData);

      // 检查item是否为字符串，如果是则解析为对象
      if (typeof itemData === 'string') {
        try {
          itemData = JSON.parse(itemData);
          console.log('解析后的item:', itemData);
        } catch (error) {
          console.error('解析item失败:', error);
        }
      }

      if (itemData && itemData.id) {
        // 生成分享参数
        const contractId = itemData.id;
        const userId = this.userInfo.id;

        console.log('分享合同:', contractId, '用户ID:', userId);

        return {
          title: itemData.name || '合同签署',
          // 直接在小程序路径中带上参数，进入小程序后会自动解析
          path: '/pages/index/index?id=' + contractId + '&uid=' + userId,
        };
      }
    }

    // 默认分享
    const share = (this.activeSetting && this.activeSetting.share) || setting.share;
    return {
      ...share,
      path: share.path || '/pages/index/index',
    };
  }
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.contract-hub {
  @include signing-palette;
  --ds-color-canvas: #f4f7fc;
  --ds-color-muted: #{mix($uni-color-paragraph, $uni-bg-color, 90%)};
  --ds-color-action: #{mix($uni-color-title, darken($uni-color-primary, 12%), 36%)};
  --ds-color-ice: #edf3fa;
  --ds-panel-shadow: 0 8px 24px rgba(24, 58, 130, .055), 0 0 0 1px rgba(37, 104, 240, .07);
  --ds-font-data: Barlow, 'Helvetica Neue', Arial, sans-serif;
  min-height: 100vh;
  background: linear-gradient(180deg, var(--ds-color-tint), #edf4ff 270rpx, var(--ds-color-canvas) 480rpx);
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
.contract-hub {
  --ds-color-frosted: #{transparentize($uni-bg-color, .06)};
  --ds-color-tint: #e1edff;
  --ds-color-warm: #fff3da;
  --ds-color-amber: #91500e;
  --ds-color-outline: #{transparentize($uni-color-primary, .84)};
}
.footer-layer { position: relative; z-index: 20; }
.filter-head { position: sticky; top: 0; z-index: 10; background: linear-gradient(var(--ds-color-tint), var(--ds-color-ice)); }
.filter-width { max-width: 560px; margin: 0 auto; }
.hub-nav { padding: 24rpx 30rpx 18rpx; padding-top: calc(24rpx + env(safe-area-inset-top)); justify-content: space-between; }
.batch-btn {
  flex: none;
  padding: 0 20rpx;
  min-height: 64rpx;
  border-radius: 40rpx;
  border: 1px solid var(--ds-color-outline);
  color: var(--ds-color-action);
  background: var(--ds-color-frosted);
  box-shadow: 0 3px 9px rgba(24, 58, 130, .07);
  font-size: 24rpx;
  font-weight: 550;
}
.batch-icon { width: 32rpx; height: 32rpx; margin-right: 8rpx; }
.filters {
  position: relative;
  overflow: hidden;
  border-radius: 32rpx 32rpx 0 0;
  background: var(--ds-color-panel);
  &::after { content: ''; position: absolute; top: 14rpx; right: 0; bottom: 0; width: 56rpx; pointer-events: none; background: linear-gradient(90deg, transparent, var(--ds-color-panel)); }
}
.tabs-scroll-view { width: 100%; white-space: nowrap; }
.filter-strip { display: inline-flex; align-items: center; padding: 4rpx 54rpx 4rpx 20rpx; }
.tab-button {
  flex: none;
  justify-content: center;
  height: 88rpx;
  padding: 0 22rpx;
  white-space: nowrap;
  color: var(--ds-color-muted);
  font-size: 26rpx;
  &:focus-visible { outline-offset: -3px; }
  &.active { color: var(--ds-color-action); font-weight: 650; background: var(--ds-color-ice); height: 62rpx; border-radius: 32rpx; }
}
.hub-body { padding-top: 24rpx; }
.approval-entry { position: relative; display: flex; align-items: center; padding: 22rpx 64rpx 22rpx 24rpx; margin-bottom: 22rpx; gap: 16rpx; border-radius: 26rpx; }
.approval-link { position: absolute; top: 0; left: 0; width: 100%; height: 100%; justify-content: flex-end; padding-right: 24rpx; border-radius: inherit; }
.approval-tile { display: flex; align-items: center; justify-content: center; width: 78rpx; height: 78rpx; flex: none; background: var(--ds-color-ice); border-radius: 24rpx; }
.approval-icon { width: 48rpx; height: 48rpx; }
.approval-copy { flex: 1; min-width: 0; }
.approval-title { display: block; font-size: 29rpx; font-weight: 650; }
.approval-desc { display: block; margin-top: 3rpx; font-size: 22rpx; color: var(--ds-color-muted); }
.has-pending {
  box-shadow: 0 8px 24px rgba(24, 58, 130, .055), 0 0 0 1px rgba(213, 144, 44, .2);
  background-image: radial-gradient(ellipse at 94% 100%, rgba(255, 218, 142, .25), transparent 65%);
  .approval-tile { background: var(--ds-color-warm); }
}
.approval-badge { display: flex; align-items: center; gap: 8rpx; padding: 6rpx 16rpx; border-radius: 32rpx; color: var(--ds-color-amber); background: var(--ds-color-warm); font-size: 22rpx; flex: none; }
.badge-count { font: 650 30rpx/1.2 var(--ds-font-data); font-variant-numeric: tabular-nums; }
.arrow { flex: none; width: 24rpx; height: 24rpx; }
.item-box { position: relative; }
.choosing { padding: 0 0 120rpx 56rpx; }
.check-icon { box-sizing: border-box; width: 38rpx; height: 38rpx; border-radius: 50%; border: 1px solid var(--ds-color-muted); }
.item-box .check-icon { position: absolute; top: 50%; left: -54rpx; transform: translateY(-50%); }
.checked { border: none; }
.tick { display: block; width: 100%; height: 100%; }
.disabled .check-icon { background: var(--ds-color-line); opacity: .62; }
.empty-container { display: flex; flex-direction: column; align-items: center; padding: 10vh 0 36rpx; }
.empty-art { width: 340rpx; height: 264rpx; }
.empty-title { font-size: 34rpx; font-weight: 650; margin-top: 28rpx; }
.empty-copy { color: var(--ds-color-muted); margin: 12rpx 0 38rpx; }
.primary, .close-btn {
  justify-content: center;
  color: var(--ds-color-panel);
  background-image: linear-gradient(135deg, rgba(8, 38, 122, .18), rgba(8, 38, 122, .04)), var(--ds-metal);
  padding: 0 56rpx;
  border-radius: 52rpx;
  min-height: 88rpx;
  font-size: 28rpx;
  font-weight: 600;
}
.batch-bar {
  display: flex;
  align-items: center;
  gap: 18rpx;
  position: fixed;
  z-index: 11;
  box-sizing: border-box;
  max-width: 560px;
  margin: auto;
  left: 0;
  right: 0;
  bottom: calc(142rpx + env(safe-area-inset-bottom));
  background: var(--ds-color-frosted);
  box-shadow: var(--ds-shadow-nav);
  border-radius: 26rpx;
  padding: 14rpx 28rpx;
  /* #ifdef H5 */
  backdrop-filter: blur(16px);
  /* #endif */
  .tap { min-height: 76rpx; }
  .primary { margin-left: auto; padding: 0 28rpx; font-size: 26rpx; }
  .primary[disabled] { opacity: .56; }
  .badge-count { color: var(--ds-color-action); }
}
.select-all { gap: 10rpx; }
.clear { padding: 0 10rpx; color: var(--ds-color-muted); }
.qr-popup { background: var(--ds-color-panel); border-radius: 32rpx; width: 680rpx; max-width: 96vw; padding: 36rpx 12rpx; box-sizing: border-box; text-align: center; }
.qr-title { font-size: 34rpx; font-weight: 650; }
.qr-content { display: flex; justify-content: center; margin: 18rpx 0; }
.qr-tip { color: var(--ds-color-muted); margin-bottom: 24rpx; }
.close-btn { width: 86%; line-height: 88rpx; }
</style>
