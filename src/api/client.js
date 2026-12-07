// meat-management-fe/src/api/client.js
import axios from 'axios';
import { useAuthStore } from '../store/authStore';
import { getClientDeviceInfo } from '../utils/deviceDetector';

// Cấu hình URL máy chủ Backend (Ưu tiên biến môi trường, tự động nhận diện hostname khi chạy Web)
export const getApiHost = () => {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }
  if (typeof window !== 'undefined' && window.location) {
    const protocol = window.location.protocol || 'http:';
    const hostname = window.location.hostname || 'localhost';
    return `${protocol}//${hostname}:3010`;
  }
  return 'http://127.0.0.1:3010';
};

export const API_HOST = getApiHost();

export const api = axios.create({
  baseURL: `${API_HOST}/api/v1`,
  timeout: 60000, // Hết hạn kết nối mặc định sau 60 giây (60000ms) để hỗ trợ gọi AI
});

// Bộ gom các request GET trùng lặp đang chạy song song (in-flight deduplication)
// Ví dụ: khi 4 component cùng gọi GET /portal/manage/links trong 1 giây, chỉ gửi 1 request duy nhất lên Render và dùng chung kết quả
const inFlightGetRequests = new Map();
const rawApiGet = api.get.bind(api);

const buildGetDedupKey = (url, config = {}) => {
  if (!url || config.skipDedup || config.responseType) return null;
  const params = config.params || {};
  // Không gom nếu caller chủ động truyền cache-buster (_t) hoặc signal hủy riêng
  if (params._t !== undefined || config.signal) return null;
  const sortedParamKeys = Object.keys(params).sort();
  const paramStr = sortedParamKeys.map((k) => `${k}=${JSON.stringify(params[k])}`).join('&');
  return `${url}?${paramStr}`;
};

api.get = (url, config) => {
  const key = buildGetDedupKey(url, config);
  if (!key) {
    return rawApiGet(url, config);
  }
  const existing = inFlightGetRequests.get(key);
  if (existing) {
    return existing;
  }
  const promise = rawApiGet(url, config).finally(() => {
    inFlightGetRequests.delete(key);
  });
  inFlightGetRequests.set(key, promise);
  return promise;
};

// Helper chuẩn hóa URL hình ảnh/video (tự động đính kèm API_HOST và chuyển hướng qua proxy stream cho Cloudflare R2)
export const resolveMediaUrl = (url) => {
  if (!url) return '';
  let finalUrl = url;
  if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('data:') && !url.startsWith('blob:')) {
    finalUrl = `${API_HOST}${url}`;
  }
  // Với video Cloudflare R2 có đuôi .mov từ iPhone, tự động chuyển sang .mp4 để trình duyệt máy tính Windows xem mượt mà
  if (finalUrl && finalUrl.includes('res.cloudinary.com') && /\.mov(\?.*)?$/i.test(finalUrl)) {
    finalUrl = finalUrl.replace(/\.mov(\?.*)?$/i, '.mp4$1');
  }
  // Với media (cả hình ảnh và video) trên Cloudflare R2, chuyển tiếp qua Media Streaming Proxy của Backend để tránh lỗi CORS và hỗ trợ Range 206
  if (finalUrl && (finalUrl.includes('.r2.dev') || finalUrl.includes('r2.cloudflarestorage.com'))) {
    return `${API_HOST}/api/v1/media/stream?url=${encodeURIComponent(finalUrl)}`;
  }
  return finalUrl;
};

// 1. Request Interceptor: Tự động đính kèm Access Token và Thiết bị máy khách vào mọi yêu cầu
api.interceptors.request.use(
  (config) => {
    const accessToken = useAuthStore.getState().accessToken;
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    // Đính kèm thông tin thiết bị chi tiết (ví dụ: iPhone 11, iPhone 12 / 13, PC Windows...)
    try {
      const deviceInfo = getClientDeviceInfo();
      if (deviceInfo) {
        config.headers['X-Client-Device'] = encodeURIComponent(deviceInfo);
      }
    } catch {}

    return config;
  },
  (error) => Promise.reject(error)
);

// Quản lý việc làm mới Token đồng thời nhiều API
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// 2. Response Interceptor: Tự động xử lý lỗi hết hạn Token (401) và làm mới tự động (Silent Refresh)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Nếu gặp lỗi 401 Unauthorized và request chưa được thử lại lần nào
    if (error.response && error.response.status === 401 && !originalRequest._retry) {
      const authStore = useAuthStore.getState();
      
      // Nếu có sẵn Refresh Token trong store
      if (authStore.refreshToken) {
        if (isRefreshing) {
          // Nếu đang tiến hành làm mới token từ một luồng khác, xếp hàng chờ
          return new Promise((resolve, reject) => {
            failedQueue.push({ resolve, reject });
          })
            .then((token) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              return api(originalRequest);
            })
            .catch((err) => Promise.reject(err));
        }

        originalRequest._retry = true;
        isRefreshing = true;

        try {
          // Gọi API làm mới token trực tiếp qua Axios thuần để tránh lặp vô hạn
          const refreshRes = await axios.post(`${API_HOST}/api/v1/auth/refresh-token`, {
            refreshToken: authStore.refreshToken,
          });

          if (refreshRes.data && refreshRes.data.success) {
            const { accessToken, refreshToken } = refreshRes.data.tokens;
            
            // Lưu cặp token mới vào store và bộ nhớ máy
            await authStore.login(authStore.user, { accessToken, refreshToken });
            
            processQueue(null, accessToken);
            isRefreshing = false;
            
            // Thực hiện lại yêu cầu ban đầu với token mới
            originalRequest.headers.Authorization = `Bearer ${accessToken}`;
            return api(originalRequest);
          }
        } catch (refreshError) {
          processQueue(refreshError, null);
          isRefreshing = false;
          
          // Làm mới thất bại (Refresh Token hết hạn) -> Đăng xuất người dùng ngay
          await authStore.logout();
          return Promise.reject(refreshError);
        }
      }
    }
    
    return Promise.reject(error);
  }
);
