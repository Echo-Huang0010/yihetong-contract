// Temporary files are sufficient for opening/sharing; do not fill persistent app storage.
export function documentFileType(url, name = '') {
  const path = String(url || '').split(/[?#]/)[0];
  const match = path.match(/\.(pdf|docx?|xlsx?|pptx?)$/i) || String(name).match(/\.(pdf|docx?|xlsx?|pptx?)$/i);
  return match ? match[1].toLowerCase() : '';
}

export function downloadDocumentFile(url) {
  return new Promise((resolve, reject) => {
    uni.downloadFile({
      url,
      success(res) {
        const path = res.tempFilePath || res.filePath;
        if (res.statusCode !== 200 || !path) {
          reject(new Error('文件下载失败，请重新进入详情后重试'));
          return;
        }
        resolve(path);
      },
      fail: () => reject(new Error('文件下载失败，请检查网络后重试')),
    });
  });
}

export function openDocumentFile(filePath, fileType) {
  return new Promise((resolve, reject) => {
    uni.openDocument({
      filePath,
      ...(fileType ? { fileType } : {}),
      showMenu: true,
      success: resolve,
      fail: () => reject(new Error('文件打开失败，请通过下载链接在浏览器中打开')),
    });
  });
}
