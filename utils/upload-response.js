/**
 * Safe parser for uni.uploadFile responses.
 *
 * uni.uploadFile invokes its `success` callback even for HTTP 413/502/504
 * gateway HTML pages. Parsing without statusCode and try/catch guards causes
 * an uncaught SyntaxError inside the callback, leaving the wrapping Promise
 * unsettled forever.
 */
function readableUploadMessage(value, fallback) {
  if (value === null || value === undefined) {
    return fallback;
  }
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'null' || text.toLowerCase() === 'undefined') {
    return fallback;
  }
  return text;
}

function statusCodeFallbackMessage(statusCode) {
  switch (statusCode) {
    case 413:
      return '上传文件过大，请压缩后重试';
    case 401:
      return '登录状态已失效，请重新登录';
    case 403:
      return '无上传权限，请重新登录后重试';
    case 404:
      return '上传接口不可用，请联系管理员';
    case 502:
    case 503:
      return '服务暂不可用，请稍后重试';
    case 504:
      return '上传超时，请稍后重试';
    default:
      return `上传失败（HTTP ${statusCode}），请稍后重试`;
  }
}

export function parseUploadResponse(uploadFileRes) {
  try {
    if (!uploadFileRes || typeof uploadFileRes !== 'object') {
      return { ok: false, message: '上传失败！' };
    }

    const rawStatus = uploadFileRes.statusCode;
    const hasStatusCode =
      rawStatus !== undefined && rawStatus !== null && rawStatus !== '' && Number.isFinite(Number(rawStatus));
    const statusCode = hasStatusCode ? Number(rawStatus) : undefined;

    const rawData = uploadFileRes.data;
    let payload = null;
    let parseError = false;

    if (typeof rawData === 'string') {
      const trimmed = rawData.trim();
      if (trimmed) {
        try {
          payload = JSON.parse(trimmed);
        } catch (error) {
          parseError = true;
          payload = null;
        }
      }
    } else if (rawData && typeof rawData === 'object') {
      payload = rawData;
    }

    const payloadMessage =
      payload && typeof payload === 'object'
        ? readableUploadMessage(payload.message !== undefined ? payload.message : payload.msg, '')
        : '';

    if (hasStatusCode && statusCode >= 400) {
      return {
        ok: false,
        statusCode,
        message: payloadMessage || statusCodeFallbackMessage(statusCode),
      };
    }

    if (parseError) {
      return {
        ok: false,
        statusCode,
        message: '上传响应异常，请稍后重试',
      };
    }

    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        statusCode,
        message: '上传失败！',
      };
    }

    const hasCode = payload.code !== undefined && payload.code !== null && payload.code !== '';
    const codeNumber = hasCode ? Number(payload.code) : NaN;
    if (payload.flag === false || (hasCode && codeNumber !== 0)) {
      return {
        ok: false,
        statusCode,
        code: payload.code,
        message: payloadMessage || '上传失败！',
      };
    }

    if (payload.data !== undefined && payload.data !== null && payload.data !== '') {
      return {
        ok: true,
        data: payload.data,
        statusCode,
        code: hasCode ? payload.code : undefined,
      };
    }

    return {
      ok: false,
      statusCode,
      code: hasCode ? payload.code : undefined,
      message: payloadMessage || '上传失败！',
    };
  } catch (error) {
    return {
      ok: false,
      message: '上传响应异常，请稍后重试',
    };
  }
}
