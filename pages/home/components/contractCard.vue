<template>
  <navigator class="receipt" :class="{ selecting: !canClick, ineligible: !canClick && item.disabled }" hover-class="none"
    :url="canClick ? '/pages/contract/detail/index?id=' + item.id : ''">
    <view class="receipt-head">
      <text class="contract-name truncate">{{ item.name || '' }}</text>
      <text v-if="pendingLabel" class="status" :class="pendingLabel === '待我处理' ? 'mine' : 'others'">{{ pendingLabel }}</text>
      <text v-else class="status" :class="{ completed: item.state === 1 }">{{ item.state | stateHandle }}</text>
    </view>
    <view class="party">
      <text class="marker">发</text>
      <view class="party-info truncate">
        <text class="party-name">{{ item.initiatorName || '' }}</text>
        <text v-if="item.initiatorCompany" class="company truncate">{{ item.initiatorCompany }}</text>
      </view>
    </view>
    <view class="party">
      <text class="marker signer">签</text>
      <view class="party-info truncate">
        <text class="party-name">{{ item.signers }}</text>
        <text v-if="item.signerCompany" class="company truncate">{{ item.signerCompany }}</text>
      </view>
    </view>
    <view class="schedule">
      <view class="date">发起时间<text class="time">{{ item.startTime || '—' }}</text></view>
      <view class="time-arrow" aria-hidden="true"></view>
      <view class="date">截止时间<text class="time">{{ item.endTime || '—' }}</text></view>
    </view>
    <view class="action-bar" v-if="showActionBar" @click.stop>
      <button class="action cancel" @click.stop="handleCancel" v-if="showCancel">撤销</button>
      <button class="action share" open-type="share" :data-item="JSON.stringify(item)" @click.stop>
        <image src="/static/contract_share.png" class="action-icon" mode="aspectFit" />分享
      </button>
      <button class="action scan" @click.stop="handleScanSign" v-if="showScanSign">
        <image src="/static/contract_scan.png" class="action-icon" mode="aspectFit" />扫码签
      </button>
    </view>
  </navigator>
</template>

<script>
export default {
  props: {
    item: {
      default: {},
      type: Object,
    },
    filterSelf: { type: [Number, String], default: '' },
    canClick: {
      default: true,
      type: Boolean,
    },
  },
  computed: {
    pendingLabel() {
      const item = this.item;
      if (item.state !== 0 && item.state !== -2) return '';
      // 录制前服务端会暂时关闭 canSign，不能仅凭签署链接判定经办人。
      if (this.filterSelf === 1) return '待我处理';
      if (this.filterSelf === 0) return '待他人处理';
      if (item.canSign || (item.requireVideo && item.videoUploaded === false && !item.canView)) return '待我处理';
      return item.canSign === false ? '待他人处理' : '';
    },
    // 是否显示底部按钮区域
    showActionBar() {
      return true; // 所有状态都显示底部按钮区域
    },
    // 是否显示扫码签按钮
    showScanSign() {
      return this.item.state === 0 || this.item.state === -2;
    },
    // 是否显示撤销按钮（待签署且是发起方）
    showCancel() {
      return (this.item.state === 0 || this.item.state === -2) && this.isInitiator;
    },
    // 是否显示拒签按钮（待签署且是签署方）
    showReject() {
      return (this.item.state === 0 || this.item.state === -2) && !this.isInitiator;
    },
    // 是否是发起方
    isInitiator() {
      // 这里需要根据实际业务逻辑判断是否是发起方
      // 假设item中有一个字段表示当前用户是否是发起方
      return this.item.isInitiator === true;
    }
  },
  methods: {
    handleScanSign(e) {
      this.$emit('scan-sign', this.item);
      e.preventDefault();
      e.stopPropagation();
    },
    handleCancel(e) {
      this.$emit('cancel', this.item);
      e.preventDefault();
      e.stopPropagation();
    },
    handleReject(e) {
      this.$emit('reject', this.item);
      e.preventDefault();
      e.stopPropagation();
    }
  }
};
</script>

<style lang="scss" scoped>
@import '@/pages/home/components/palette.scss';

.receipt {
  @include signing-palette;
  --ds-font-data: Barlow, 'Helvetica Neue', Arial, sans-serif;
  --ds-color-muted: #{mix($uni-color-paragraph, $uni-bg-color, 90%)};
  --ds-color-body: #{$uni-color-paragraph};
  --ds-color-ice: #edf3fa;
  --ds-color-action: #{mix($uni-color-title, darken($uni-color-primary, 12%), 36%)};
  --ds-color-jade: #ebf6f1;
  --ds-color-certified: #13715a;
  --ds-color-warm: #fff3da;
  --ds-color-pending: #91500e;
  --ds-color-track: #f4f7fc;
  --ds-panel-shadow: 0 8px 24px rgba(24, 58, 130, .055), 0 0 0 1px rgba(37, 104, 240, .07);
  box-sizing: border-box;
  margin-bottom: 22rpx;
  padding: 28rpx 30rpx 16rpx;
  background: var(--ds-color-panel);
  border-radius: 32rpx;
  box-shadow: var(--ds-panel-shadow);
  color: var(--ds-color-ink);
  line-height: 1.4;
}
.receipt-head, .party, .schedule, .action-bar, .action { display: flex; align-items: center; }
.receipt-head { gap: 16rpx; margin-bottom: 20rpx; }
.truncate { min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.contract-name { color: var(--ds-color-ink); font-size: 31rpx; font-weight: 650; }
.status {
  flex: none;
  padding: 6rpx 16rpx;
  border-radius: 32rpx;
  background: var(--ds-color-track);
  color: var(--ds-color-muted);
  font-size: 22rpx;
  font-weight: 550;
}
.mine { background: var(--ds-color-warm); color: var(--ds-color-pending); }
.others, .marker { background: var(--ds-color-ice); color: var(--ds-color-action); }
.party { gap: 14rpx; color: var(--ds-color-body); font-size: 25rpx; }
.party + .party { margin-top: 12rpx; }
.party-info { display: flex; align-items: center; }
.party-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.party-name:not(:last-child) { max-width: 46%; }
.company { color: var(--ds-color-muted); }
.party-name:not(:empty) + .company::before { content: '·'; margin: 0 8rpx; }
.marker { flex: none; width: 36rpx; line-height: 36rpx; text-align: center; font-size: 21rpx; font-weight: 600; border-radius: 10rpx; }
.completed, .signer { background: var(--ds-color-jade); color: var(--ds-color-certified); }
.schedule {
  margin: 22rpx 0;
  padding: 13rpx 18rpx;
  background: var(--ds-color-track);
  color: var(--ds-color-muted);
  border-radius: 18rpx;
  font-size: 21rpx;
}
.date { flex: 1; min-width: 0; }
.date:last-child { text-align: right; }
.time { display: block; margin-top: 2rpx; font: 500 23rpx/1.4 var(--ds-font-data); font-variant-numeric: tabular-nums; color: var(--ds-color-body); overflow-wrap: anywhere; }
.time-arrow {
  width: 36rpx;
  height: 1px;
  background: currentColor;
  position: relative;
  opacity: .62;
  &::after { content: ''; position: absolute; right: 0; bottom: 0; width: 12rpx; height: 1px; background: currentColor; transform-origin: right; transform: rotate(40deg); }
}
.action-bar { justify-content: flex-end; gap: 16rpx; border-top: 1px solid var(--ds-color-line); padding-top: 14rpx; }
.action {
  justify-content: center;
  padding: 0 25rpx;
  margin: 0;
  min-height: 68rpx;
  border-radius: 42rpx;
  color: var(--ds-color-body);
  background: transparent;
  border: 1px solid var(--ds-color-line);
  font-family: inherit;
  font-weight: 500;
  font-size: 25rpx;
  line-height: 1.4;
  &::after { border: none; }
  &:focus-visible { outline: 2px solid var(--ds-color-ink); outline-offset: 2px; }
  &:active { opacity: .75; }
}
.action-icon { width: 32rpx; height: 32rpx; margin-right: 8rpx; }
.cancel { border-color: transparent; margin-right: auto; padding: 0 12rpx; color: var(--ds-color-muted); }
.scan { background: var(--ds-color-ice); color: var(--ds-color-action); border-color: transparent; }
.selecting {
  padding-left: 22rpx;
  padding-right: 22rpx;
  &.ineligible { background: var(--ds-color-track); }
  .time-arrow { width: 22rpx; }
  .schedule { padding: 12rpx; }
  .time { font-size: 22rpx; }
  .action { padding: 0 16rpx; }
}
@media screen and (max-width: 359px) {
  .selecting .action { padding: 0 10rpx; }
}
</style>
