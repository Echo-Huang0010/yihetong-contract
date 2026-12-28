<template>
  <swiper class="slides" :circular="sources.length > 1" :autoplay="sources.length > 1 && !reduceMotion"
    :interval="5000" :indicator-dots="sources.length > 1" indicator-active-color="white"
    indicator-color="rgba(255,255,255,.45)" :current="current" @change="onChange">
    <swiper-item v-for="image in sources" :key="image">
      <image class="banner-image" :src="image" :data-source="image" mode="aspectFill" @error="handleBannerError" />
    </swiper-item>
  </swiper>
</template>

<script>
export default {
  props: { sources: { type: Array, required: true } },
  data() {
    return { current: 0, reduceMotion: false };
  },
  watch: {
    sources() { this.current = 0; },
  },
  mounted() {
    // #ifdef H5
    this.reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // #endif
  },
  methods: {
    handleBannerError(event) {
      this.$emit('failed', event.currentTarget.dataset.source);
    },
    onChange(event) {
      this.current = event.detail.current;
    },
  },
};
</script>

<style lang="scss" scoped>
.slides {
  position: relative;
  width: 100%;
  height: var(--ds-banner-height, 276rpx);
  overflow: hidden;
  margin-bottom: var(--ds-gap, 18rpx);
  border-radius: var(--ds-banner-radius, 12px);
  box-shadow: var(--ds-banner-shadow, none);
  background: var(--ds-color-paper, aliceblue);
}
.banner-image { display: block; width: 100%; height: 100%; }
</style>
