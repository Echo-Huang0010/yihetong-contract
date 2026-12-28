import config from '@/config/index.js';
import store from '../store/index.js';
import { parseUploadResponse } from '@/utils/upload-response.js';

function handleUploadSuccess(uploadFileRes, resolve, reject) {
  const parsed = parseUploadResponse(uploadFileRes);
  if (parsed.ok) {
    resolve(parsed.data);
    return;
  }
  const message = parsed.message || '上传失败！';
  uni.showToast({
    title: message,
    icon: 'none',
  });
  reject(new Error(message));
}

function handleUploadFail(res, reject) {
  const message = '上传失败，请检查网络';
  uni.showToast({
    title: message,
    icon: 'none',
  });
  reject(new Error((res && res.errMsg) || message));
}

export function upload(file, url = '/upload/v1') {
  // #ifdef MP-WEIXIN
  url = config.getBaseUrl() + url;
  // #endif
  let Quality = 80;
  if (file.size > 2097152) {
    // 2M -> 1M
    Quality = 50;
  }
  if (file.size > 5242880) {
    // 5M -> 2.5M
    Quality = 20;
  }
  if (file.size > 10485760) {
    // 10M-> 1M
    Quality = 10;
  }
  if (file.size > 10485760 * 2) {
    // 上限
    uni.showToast({
      title: '文件最大20M',
      icon: 'none',
    });
    return Promise.resolve(false);
  }
  // #ifdef H5
  if (!/^https?:\/\//i.test(url)) {
    url = config.getBaseUrl() + url;
  }
  // #endif
  return new Promise((resolve, reject) => {
    // #ifdef H5
    uni.uploadFile({
      url: url,
      filePath: file.path,
      name: 'file',
      dataType: 'json',
      header: {
        'x-access-token': store.state.token,
      },
      success: function(uploadFileRes) {
        handleUploadSuccess(uploadFileRes, resolve, reject);
      },
      fail(res) {
        handleUploadFail(res, reject);
      },
    });
    // #endif
    // #ifndef H5
    uni.compressImage({
      src: file.path,
      quality: Quality,
      success(res2) {
        let filePath = '';
        if (uni.getSystemInfoSync().platform == 'devtools') {
          filePath = file.path;
        } else {
          filePath = res2.tempFilePath;
        }
        uni.uploadFile({
          url: url,
          filePath: filePath,
          name: 'file',
          dataType: 'json',
          header: {
            'x-access-token': store.state.token
          },
          success: function(uploadFileRes) {
            handleUploadSuccess(uploadFileRes, resolve, reject);
          },
          fail: function(res) {
            console.log('fail');
            console.log(res);
            handleUploadFail(res, reject);
          },
        });
      },
      fail: function(res) {
        uni.uploadFile({
          url: url,
          filePath: file.path,
          name: 'file',
          dataType: 'json',
          header: {
            'x-access-token': store.state.token,
          },
          success: function(uploadFileRes) {
            handleUploadSuccess(uploadFileRes, resolve, reject);
          },
          fail(res) {
            handleUploadFail(res, reject);
          },
        });
      },
    });
    // #endif
  });
}
