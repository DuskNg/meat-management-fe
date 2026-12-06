// meat-management-fe/app/submit/[token].js
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Platform,
  Modal,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { api, API_HOST } from '../../src/api/client';
import { showGlobalToast } from '../../src/store/toastStore';
import DatePickerInput from '../../src/components/DatePickerInput';
import ImagePreviewModal from '../../src/components/ImagePreviewModal';

// Helper chuẩn hóa URL hình ảnh/video (hỗ trợ cả link Cloudflare R2 lẫn link cục bộ máy chủ)
const resolveMediaUrl = (url) => {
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

// Helper kiểm tra an toàn tệp là ảnh hay video dựa vào cả MIME, tên file và Magic Bytes nhị phân (Đặc biệt cho iPhone 11 Pro Max / iOS Safari)
const detectMediaCategoryFromFile = async (file) => {
  if (!file) return { isVideo: false, isImage: true };
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  // 1. Kiểm tra nhanh qua mime type hoặc đuôi tên tệp
  if (
    type.includes('video') ||
    type.includes('quicktime') ||
    type.includes('mp4') ||
    type.includes('mov') ||
    /\.(mp4|mov|qt|avi|webm|m4v|3gp|mkv|flv|ts|mts)$/i.test(name)
  ) {
    return { isVideo: true, isImage: false };
  }

  // 2. Đọc 16 bytes đầu của file để nhận diện Magic Bytes (Tránh Safari trên iPhone gán nhầm name="image.jpg" hoặc type="")
  try {
    if (typeof file.slice === 'function') {
      const slice = file.slice(0, 16);
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // ISO Base Media format (QuickTime MOV của Apple, MP4, M4V, 3GP)
      // 4 bytes ở offset 4..7 là 'ftyp', 'moov', 'mdat', 'wide'
      if (bytes.length >= 8) {
        const tag = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
        if (tag === 'ftyp' || tag === 'moov' || tag === 'mdat' || tag === 'wide') {
          // Kiểm tra xem có phải ảnh tĩnh HEIC/HEIF không
          if (bytes.length >= 12) {
            const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
            if (['heic', 'heix', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
              return { isVideo: false, isImage: true };
            }
          }
          // Tất cả major brand còn lại (qt  , mp41, mp42, isom, avc1...) đều là VIDEO trên iPhone
          return { isVideo: true, isImage: false };
        }
      }

      // WebM / MKV: 1A 45 DF A3
      if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
        return { isVideo: true, isImage: false };
      }

      // AVI: RIFF....AVI 
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
        if (bytes.length >= 12) {
          const aviTag = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
          if (aviTag === 'AVI ') {
            return { isVideo: true, isImage: false };
          }
        }
      }

      // Ảnh chuẩn JPEG: FF D8
      if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        return { isVideo: false, isImage: true };
      }
      // Ảnh PNG: 89 50 4E 47
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return { isVideo: false, isImage: true };
      }
      // Ảnh GIF: GIF8
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
        return { isVideo: false, isImage: true };
      }
    }
  } catch (e) {
    console.warn('Không thể đọc magic bytes, fallback logic thường:', e);
  }

  const isVid = type.startsWith('video/') || /\.(mp4|mov|avi|webm|m4v|3gp|mkv)$/i.test(name);
  return { isVideo: isVid, isImage: !isVid };
};

// Helper đồng bộ kiểm tra an toàn tệp
const getFileCategory = (file) => {
  if (!file) return { isVideo: false, isImage: true };
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  const isVideo =
    type.includes('video') ||
    type.includes('quicktime') ||
    type.includes('mp4') ||
    type.includes('mov') ||
    /\.(mp4|mov|qt|avi|webm|m4v|3gp|mkv|flv|ts|mts)$/i.test(name);

  const isImage = !isVideo;
  return { isVideo, isImage };
};

// Helper chuyển Blob/File sang DataURL Base64 (chỉ dùng cho nhánh fallback khi không thể PUT trực tiếp lên R2)
const blobToDataUrl = (blob) => {
  return new Promise((resolve) => {
    if (!blob) return resolve(null);
    const reader = new FileReader();
    reader.onload = (ev) => resolve(ev.target?.result || null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
};

// Helper nén ảnh siêu tốc bằng HTML5 Canvas, trả về trực tiếp Blob nhị phân JPEG (không tốn CPU/RAM mã hóa Base64)
const compressImageToBlobClient = async (file, maxWidth = 1200, quality = 0.65) => {
  if (!file) return null;
  const { isImage } = getFileCategory(file);
  if (!isImage) return null;

  // Cắt nhẹ 5% viền ngoài mỗi cạnh để ảnh tự động zoom to hơn, dễ nhìn hơn mà không mất chữ ký ở đáy
  const CROP_RATIO = 0.05;
  const decodeTargetWidth = Math.round(maxWidth / (1 - CROP_RATIO * 2));

  // Helper xuất Canvas sang Blob nhị phân JPEG bất đồng bộ không chặn luồng giao diện chính trên điện thoại
  const canvasToJpegBlob = (canvas) => {
    return new Promise((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
              return;
            }
            resolve(null);
          },
          'image/jpeg',
          quality
        );
      } else {
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const commaIdx = dataUrl.indexOf(',');
          const binStr = atob(dataUrl.substring(commaIdx + 1));
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
          resolve(new Blob([bytes], { type: 'image/jpeg' }));
        } catch {
          resolve(null);
        }
      }
    });
  };

  try {
    // 1. Ưu tiên giải mã phần cứng kèm resizeWidth để giảm 10x RAM cho ảnh camera 12MP-48MP trên Mobile
    if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
      try {
        let bitmap;
        try {
          bitmap = await createImageBitmap(file, {
            resizeWidth: decodeTargetWidth,
            resizeQuality: 'medium',
          });
        } catch {
          bitmap = await createImageBitmap(file);
        }
        const origW = bitmap.width;
        const origH = bitmap.height;

        const sx = Math.round(origW * CROP_RATIO);
        const sy = Math.round(origH * CROP_RATIO);
        const sw = origW - sx * 2;
        const sh = origH - sy * 2;

        let width = sw;
        let height = sh;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false }); // Tắt alpha channel để tăng tốc render 2x
        if (ctx) {
          ctx.imageSmoothingQuality = 'medium'; // Cân bằng tốc độ phần cứng trên Mobile và độ nét chữ ký
          ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
          if (typeof bitmap.close === 'function') bitmap.close();
          const compressedBlob = await canvasToJpegBlob(canvas);
          // Giải phóng ngay bộ nhớ đồ họa Canvas trên iOS
          canvas.width = 1;
          canvas.height = 1;
          ctx.clearRect(0, 0, 1, 1);
          return compressedBlob;
        }
        if (typeof bitmap.close === 'function') bitmap.close();
      } catch (bitmapErr) {
        console.warn('createImageBitmap lỗi (đặc biệt trên Safari/HEIC), chuyển sang fallback Image Blob:', bitmapErr);
      }
    }

    // 2. Fallback sử dụng URL.createObjectURL
    return await new Promise((resolve) => {
      if (typeof URL === 'undefined' || !URL.createObjectURL) {
        resolve(file);
        return;
      }

      let blobUrl = null;
      try {
        blobUrl = URL.createObjectURL(file);
      } catch {
        resolve(file);
        return;
      }

      const img = new window.Image();
      img.onload = async () => {
        try {
          const origW = img.naturalWidth || img.width;
          const origH = img.naturalHeight || img.height;

          const sx = Math.round(origW * CROP_RATIO);
          const sy = Math.round(origH * CROP_RATIO);
          const sw = origW - sx * 2;
          const sh = origH - sy * 2;

          let width = sw;
          let height = sh;

          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.imageSmoothingQuality = 'medium';
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
            const compressedBlob = await canvasToJpegBlob(canvas);
            // Dọn sạch VRAM Canvas & thu hồi Blob URL
            canvas.width = 1;
            canvas.height = 1;
            ctx.clearRect(0, 0, 1, 1);
            URL.revokeObjectURL(blobUrl);
            resolve(compressedBlob);
          } else {
            URL.revokeObjectURL(blobUrl);
            resolve(file);
          }
        } catch {
          URL.revokeObjectURL(blobUrl);
          resolve(file);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        // Nếu img.onerror (ví dụ HEIC thô không render được trên browser này), giữ nguyên file gốc
        resolve(file);
      };
      img.src = blobUrl;
    });
  } catch (err) {
    console.error('Lỗi khi nén ảnh:', err);
    return file;
  }
};

// Helper sinh ảnh thumbnail thực tế từ frame đầu tiên của Video
const generateVideoThumbnail = (file) => {
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined') return resolve(null);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';
      const url = URL.createObjectURL(file);
      video.src = url;

      let isResolved = false;

      const captureFrame = () => {
        if (isResolved) return;
        isResolved = true;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(video.videoWidth || 320, 480);
          canvas.height = Math.min(video.videoHeight || 240, 360);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const thumb = canvas.toDataURL('image/jpeg', 0.85);
          URL.revokeObjectURL(url);
          resolve(thumb);
        } catch (e) {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };

      video.onloadeddata = () => {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
      };

      video.onseeked = () => {
        captureFrame();
      };

      video.onerror = () => {
        if (!isResolved) {
          isResolved = true;
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };

      setTimeout(() => {
        if (!isResolved) {
          isResolved = true;
          URL.revokeObjectURL(url);
          resolve(null);
        }
      }, 2500);
    } catch {
      resolve(null);
    }
  });
};

// Component hiển thị khung hình Video thực tế (thay cho icon mặc định)
const VideoThumbPreview = ({ file }) => {
  const [thumbSrc, setThumbSrc] = useState(file.thumbUrl || null);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    if (!thumbSrc && file.fileData && typeof document !== 'undefined') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.playsInline = true;
      v.src = file.blobUrl || file.fileData;
      v.onerror = () => {
        setVideoError(true);
      };
      v.onloadeddata = () => {
        v.currentTime = 0.5;
      };
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas');
          c.width = Math.min(v.videoWidth || 320, 480);
          c.height = Math.min(v.videoHeight || 240, 360);
          const ctx = c.getContext('2d');
          ctx.drawImage(v, 0, 0, c.width, c.height);
          setThumbSrc(c.toDataURL('image/jpeg', 0.8));
        } catch (e) {}
      };
    }
  }, [file]);

  return (
    <View style={styles.videoThumbWrap}>
      {thumbSrc ? (
        <Image source={{ uri: thumbSrc }} style={styles.thumbImage} resizeMode="cover" />
      ) : !videoError && typeof window !== 'undefined' ? (
        <video
          src={file.blobUrl || file.fileData}
          onError={(e) => {
            setVideoError(true);
            try {
              e.target.removeAttribute('src');
              e.target.load();
            } catch {}
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            pointerEvents: 'none',
            backgroundColor: '#0F172A',
          }}
          muted
          playsInline
          preload="metadata"
        />
      ) : (
        <View style={styles.thumbVideoFallback}>
          <Text style={{ fontSize: 22 }}>🎬</Text>
        </View>
      )}

      {/* Lớp phủ nút Play sắc nét ở giữa */}
      <View style={styles.videoPlayOverlay}>
        <View style={styles.videoPlayCircle}>
          <Text style={styles.videoPlayTriangle}>▶</Text>
        </View>
      </View>

      {/* Badge nhãn VIDEO góc dưới */}
      <View style={styles.videoBadgeTag}>
        <Text style={styles.videoBadgeTagText}>VIDEO</Text>
      </View>
    </View>
  );
};

export default function StaffSubmitScreen() {
  const { token } = useLocalSearchParams();

  // State thông tin link (Tải ngay từ cache nếu đã mở trước đó để hiển thị trong 0ms)
  const [linkInfo, setLinkInfo] = useState(() => {
    if (typeof window !== 'undefined' && window.localStorage && token) {
      try {
        const cached = localStorage.getItem(`staff_link_info_${token}`);
        if (cached) return JSON.parse(cached);
      } catch {}
    }
    return null;
  });
  const [error, setError] = useState(null);

  // Cờ báo link có yêu cầu mã PIN bảo mật
  const [hasPinRequired, setHasPinRequired] = useState(() => {
    if (typeof window !== 'undefined' && window.localStorage && token) {
      try {
        const cached = localStorage.getItem(`staff_link_info_${token}`);
        if (cached) return JSON.parse(cached)?.hasPin === true;
      } catch {}
    }
    return false;
  });

  // State mã PIN (Nếu đã xác thực trước đó trên máy này, tự động ghi nhớ không bắt nhập lại)
  const [pin, setPin] = useState('');
  const [isPinVerified, setIsPinVerified] = useState(() => {
    if (typeof window !== 'undefined' && window.localStorage && token) {
      return localStorage.getItem(`staff_pin_verified_${token}`) === 'true';
    }
    return false;
  });
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Ngày trên hóa đơn (Mặc định hôm nay)
  const [selectedDate, setSelectedDate] = useState(() => {
    const today = new Date();
    const d = String(today.getDate()).padStart(2, '0');
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const y = today.getFullYear();
    return `${d}/${m}/${y}`;
  });

  // Danh sách hàng đợi tải ngầm (phong cách Zalo: đưa lên giao diện ngay lập tức trong 0ms)
  const [uploadQueue, setUploadQueue] = useState([]);
  const activeUploadsRef = useRef(0);
  const inFlightIdsRef = useRef(new Set());
  const uploadQueueRef = useRef([]);
  uploadQueueRef.current = uploadQueue;

  // Lịch sử gửi trong ngày của nhóm
  const [historySubmissions, setHistorySubmissions] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  // Giới hạn hiển thị ban đầu 24 tệp để triệt tiêu tràn RAM trên Safari iOS
  const [visibleCount, setVisibleCount] = useState(24);
  const isFetchingHistoryRef = useRef(false);

  // Reset số lượng hiển thị khi người dùng đổi ngày
  useEffect(() => {
    setVisibleCount(24);
  }, [selectedDate]);

  // Kiểm tra ngày đang chọn có phải là ngày hôm nay không
  const isToday = useMemo(() => {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = now.getFullYear();
    return selectedDate === `${d}/${m}/${y}`;
  }, [selectedDate]);

  // Nhóm lịch sử hóa đơn theo khung giờ (các tệp gửi cách nhau <= 5 phút sẽ tính chung 1 khung giờ)
  const groupedHistory = useMemo(() => {
    if (!historySubmissions || historySubmissions.length === 0) return [];

    // Chỉ render tối đa visibleCount tệp trên màn hình để bảo vệ bộ nhớ RAM máy khách
    const displayedList = historySubmissions.slice(0, visibleCount);

    // Helper định dạng giờ phút HH:mm (chuẩn 2 chữ số)
    const formatHM = (d) => {
      const h = String(d.getHours()).padStart(2, '0');
      const m = String(d.getMinutes()).padStart(2, '0');
      return `${h}:${m}`;
    };

    // Chuẩn hóa và sắp xếp tệp theo thời gian tạo giảm dần (mới nhất lên đầu)
    const sorted = displayedList
      .map((item, originalIdx) => {
        const rawTime = item.createdAt || item.date;
        const time = rawTime ? new Date(rawTime).getTime() : 0;
        return {
          ...item,
          originalIdx,
          timestamp: isNaN(time) ? 0 : time,
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp);

    // Gán lại globalIdx theo thứ tự hiển thị tuần tự (#1, #2, #3...)
    sorted.forEach((item, idx) => {
      item.globalIdx = idx;
    });

    const GAP_LIMIT_MS = 5 * 60 * 1000; // 5 phút (300.000 ms)
    const groups = [];
    let currentGroup = null;

    sorted.forEach((item) => {
      if (!item.timestamp) {
        // Tệp không có mốc thời gian hợp lệ
        if (!currentGroup || !currentGroup.isInvalidTime) {
          currentGroup = {
            id: 'group_other',
            hourKey: 'Khác',
            isInvalidTime: true,
            items: [],
          };
          groups.push(currentGroup);
        }
        currentGroup.items.push(item);
        return;
      }

      if (!currentGroup || currentGroup.isInvalidTime) {
        // Khởi tạo khung giờ đầu tiên
        currentGroup = {
          id: `group_${item.timestamp}`,
          latestTime: item.timestamp,
          earliestTime: item.timestamp,
          lastItemTime: item.timestamp,
          items: [item],
        };
        groups.push(currentGroup);
      } else {
        // So sánh khoảng cách thời gian giữa tệp hiện tại và tệp liền trước trong nhóm
        const timeDiff = currentGroup.lastItemTime - item.timestamp;
        if (timeDiff <= GAP_LIMIT_MS) {
          // Cách nhau <= 5 phút -> gom chung vào khung giờ hiện tại
          currentGroup.items.push(item);
          currentGroup.lastItemTime = item.timestamp;
          currentGroup.earliestTime = item.timestamp;
        } else {
          // Cách nhau > 5 phút -> tách ra khung giờ mới
          currentGroup = {
            id: `group_${item.timestamp}`,
            latestTime: item.timestamp,
            earliestTime: item.timestamp,
            lastItemTime: item.timestamp,
            items: [item],
          };
          groups.push(currentGroup);
        }
      }
    });

    // Tạo tiêu đề khung giờ (hourKey) cho từng nhóm
    groups.forEach((group) => {
      if (group.isInvalidTime) {
        group.hourKey = 'Khác';
        return;
      }
      const latestDate = new Date(group.latestTime);
      const earliestDate = new Date(group.earliestTime);
      const latestStr = formatHM(latestDate);
      const earliestStr = formatHM(earliestDate);

      // Nếu các tệp trong cùng 1 phút (ví dụ: 10:43) -> hiển thị "10:43"
      // Nếu đợt gửi trải dài qua các phút (ví dụ: 10:40 đến 10:43) -> hiển thị "10:40 - 10:43"
      if (earliestStr === latestStr) {
        group.hourKey = latestStr;
      } else {
        group.hourKey = `${earliestStr} - ${latestStr}`;
      }
    });

    return groups;
  }, [historySubmissions, visibleCount]);

  // Modal phóng to / thu nhỏ / xoay ảnh chuyên dụng
  const imagePreviewModalRef = useRef(null);

  // State phát video khi chạm vào tệp video
  const [previewVideoUrl, setPreviewVideoUrl] = useState(null);

  const mediaInputRef = useRef(null);

  // Mở phóng to ảnh (có zoom, pan, xoay) hoặc mở video
  const handlePreviewMedia = (url, fileType) => {
    if (!url) return;
    if (fileType === 'VIDEO') {
      setPreviewVideoUrl(url);
    } else {
      imagePreviewModalRef.current?.open(url);
    }
  };

  // Tải thông tin link ngầm từ Backend (Không chặn màn hình người dùng)
  const fetchLinkInfo = async () => {
    if (!token) return;
    try {
      setError(null);
      const res = await api.get(`/staff-submissions/public/info/${token}`);
      if (res.data.success) {
        const info = res.data.data;
        setLinkInfo(info);
        if (typeof window !== 'undefined' && window.localStorage) {
          try {
            localStorage.setItem(`staff_link_info_${token}`, JSON.stringify(info));
          } catch {}
        }
        if (info.hasPin) {
          setHasPinRequired(true);
          const cachedVerified = typeof window !== 'undefined' && localStorage.getItem(`staff_pin_verified_${token}`) === 'true';
          if (cachedVerified) {
            setIsPinVerified(true);
          }
        } else {
          setHasPinRequired(false);
          setIsPinVerified(true);
        }
      }
    } catch (err) {
      console.error('Lỗi khi tải thông tin link nhân viên:', err);
      setError(err.response?.data?.message || 'Đường dẫn không tồn tại hoặc đã hết hiệu lực.');
    }
  };

  // Tải lịch sử gửi theo ngày được chọn
  const fetchHistory = async (dateStr = selectedDate) => {
    if (!token || isFetchingHistoryRef.current) return;
    try {
      isFetchingHistoryRef.current = true;
      setLoadingHistory(true);
      let queryDate = '';
      if (dateStr) {
        const parts = dateStr.split('/');
        if (parts.length === 3) {
          queryDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
        } else {
          queryDate = dateStr;
        }
      }
      const res = await api.get(`/staff-submissions/public/history/${token}`, {
        params: {
          date: queryDate,
          _t: Date.now(),
        },
      });
      if (res.data.success) {
        setHistorySubmissions(res.data.data || []);
      }
    } catch (err) {
      console.warn('Lỗi khi tải lịch sử:', err);
    } finally {
      isFetchingHistoryRef.current = false;
      setLoadingHistory(false);
    }
  };

  // Cập nhật tiêu đề tab trình duyệt web
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.title = 'Gửi ảnh hóa đơn, video công nợ';
    }
  }, []);

  useEffect(() => {
    fetchLinkInfo();
  }, [token]);

  // Tự động tải lại lịch sử khi xác thực PIN hoặc khi đổi sang ngày khác
  useEffect(() => {
    if (isPinVerified) {
      fetchHistory(selectedDate);
    }
  }, [isPinVerified, selectedDate]);

  // Xử lý xác thực mã PIN nếu có
  const handleVerifyPin = async () => {
    if (!pin.trim()) {
      showGlobalToast('Vui lòng nhập mã PIN bảo mật.', 'warning');
      return;
    }
    try {
      setVerifyingPin(true);
      const res = await api.post(`/staff-submissions/public/verify-pin/${token}`, { pin: pin.trim() });
      if (res.data.success) {
        setIsPinVerified(true);
        if (typeof window !== 'undefined' && window.localStorage) {
          try {
            localStorage.setItem(`staff_pin_verified_${token}`, 'true');
          } catch {}
        }
        showGlobalToast('Xác thực mã PIN thành công.', 'success');
      }
    } catch (err) {
      showGlobalToast(err.response?.data?.message || 'Mã PIN không chính xác.', 'error');
    } finally {
      setVerifyingPin(false);
    }
  };

  // Xử lý chọn nhiều ảnh và video từ thư viện máy: Đưa ngay lên giao diện tức thì trong 0ms (phong cách Zalo)
  const handleMediaChange = (e) => {
    try {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      // TUYỆT ĐỐI KHÔNG gán mediaInputRef.current.value = '' tại đây vì iOS Safari sẽ giải phóng con trỏ File ngay lập tức!
      // Việc reset value được thực hiện ở sự kiện onClick khi người dùng bắt đầu mở chọn tệp tiếp theo.

      // Nhận diện nhanh đồng bộ qua getFileCategory để đưa ngay toàn bộ tệp lên UI trong 0ms
      // Tuyệt đối không chạy async đọc nhị phân 48 lần cùng lúc ở đây để tránh làm đơ main thread của iPhone
      const newItems = files.map((file) => {
        const { isVideo } = getFileCategory(file);
        let blobUrl = '';
        // Trên Mobile, tránh tạo blobUrl cho ảnh chụp dung lượng lớn (> 1.5MB) để không bắt trình duyệt giải mã hàng chục ảnh 12MP-48MP cùng lúc gây đơ máy
        const isLargeMobilePhoto = (file.size || 0) > 1500000;
        if (!isVideo && !isLargeMobilePhoto && typeof URL !== 'undefined' && URL.createObjectURL) {
          try {
            blobUrl = URL.createObjectURL(file);
          } catch (blobErr) {
            console.warn('Không thể tạo blob URL cho tệp:', blobErr);
          }
        }

        return {
          id: `upload_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          file,
          blobUrl,
          fileType: isVideo ? 'VIDEO' : 'IMAGE',
          name: file.name || (isVideo ? 'video.mp4' : 'image.jpg'),
          status: 'QUEUED', // 'QUEUED' | 'UPLOADING' | 'ERROR'
          errorMsg: '',
        };
      });

      setUploadQueue((prev) => [...prev, ...newItems]);
      if (files.length >= 20) {
        showGlobalToast(`Đang đưa ${files.length} tệp vào hàng đợi, hệ thống đang tăng tốc tải lên song song...`, 'info');
      }
    } catch (err) {
      console.error('Lỗi trong handleMediaChange:', err);
    }
  };

  // Giới hạn số luồng upload song song (tải thẳng nhị phân lên Cloudflare R2 nên có thể tăng tốc lên 3 luồng Mobile / 5 luồng PC mà không tốn RAM Render)
  const isMobileWeb = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const MAX_CONCURRENT = isMobileWeb ? 3 : 5;
  // Gom tối đa 5 ảnh vào 1 lượt cấp Presigned URL & xác nhận lưu DB (Video vẫn chạy riêng 1 tệp/lượt)
  const IMAGE_BATCH_SIZE = 5;

  // Helper gửi PUT nhị phân trực tiếp lên Cloudflare R2 với cơ chế tự động thử lại 3 lần
  const putBinaryToR2 = async (uploadUrl, binaryBlob, contentType) => {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType || 'application/octet-stream',
          },
          body: binaryBlob,
        });
        if (putRes.ok) {
          return true;
        }
        throw new Error(`R2 HTTP ${putRes.status}`);
      } catch (err) {
        lastErr = err;
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 1200 * attempt));
        }
      }
    }
    throw lastErr || new Error('Không thể tải tệp trực tiếp lên đám mây.');
  };

  // Helper gọi POST /public/submit có retry (chỉ nhận JSON siêu nhẹ < 1KB khi đã tải R2, hoặc Base64 ở nhánh fallback)
  const postSubmitWithRetry = async (payload) => {
    let res = null;
    let lastUploadErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        res = await api.post(`/staff-submissions/public/submit/${token}`, payload);
        if (res?.data?.success) break;
      } catch (postErr) {
        lastUploadErr = postErr;
        const status = postErr.response?.status;
        // Nếu lỗi 400/403/404 (sai PIN, link khóa...) thì không retry
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          throw postErr;
        }
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 2000 * attempt));
        }
      }
    }
    if (!res && lastUploadErr) {
      throw lastUploadErr;
    }
    return res;
  };

  // Xử lý tải lên một nhóm tệp (1 video hoặc tối đa 5 ảnh/lượt) qua luồng Presigned URL trực tiếp Cloudflare R2
  const uploadBatchItems = async (batchItems) => {
    const batchIds = batchItems.map((it) => it.id);
    const preparedSuccess = [];
    const preparedFailed = [];

    try {
      // 1. Nén ảnh sang Blob nhị phân JPEG (hoặc giữ nguyên File nhị phân đối với Video)
      // Trên Mobile Web giảm maxWidth xuống 1024px (nhẹ hơn ~30%, nén nhanh hơn trên iOS/Android mà AI vẫn đọc chữ rõ nét)
      const targetMaxWidth = isMobileWeb ? 1024 : 1200;

      await Promise.all(
        batchItems.map(async (item) => {
          try {
            // Kiểm tra lại một lần nữa bằng Magic Bytes để đảm bảo tuyệt đối không nén nhầm Video thành Canvas Image
            const checkCategory = await detectMediaCategoryFromFile(item.file);
            const isActuallyVideo = checkCategory.isVideo || item.fileType === 'VIDEO';
            const actualFileType = isActuallyVideo ? 'VIDEO' : 'IMAGE';

            let binaryBlob = null;
            let contentType = actualFileType === 'VIDEO' ? 'video/mp4' : 'image/jpeg';

            if (actualFileType === 'IMAGE') {
              binaryBlob = await compressImageToBlobClient(item.file, targetMaxWidth);
              if (!binaryBlob) {
                binaryBlob = item.file;
              }
              contentType = (binaryBlob && binaryBlob.type && binaryBlob.type.startsWith('image/'))
                ? binaryBlob.type
                : 'image/jpeg';
            } else {
              // Đối với Video: Giữ nguyên tệp nhị phân gốc, TUYỆT ĐỐI KHÔNG nén bằng Canvas và KHÔNG đổi sang Base64
              binaryBlob = item.file;
              const rawVidType = (item.file?.type || '').toLowerCase();
              contentType = rawVidType.startsWith('video/') ? rawVidType : 'video/mp4';
            }

            if (!binaryBlob) {
              throw new Error('Không thể đọc dữ liệu tệp.');
            }

            preparedSuccess.push({
              item,
              binaryBlob,
              actualFileType,
              contentType,
              fileName: item.name || (actualFileType === 'VIDEO' ? 'video.mp4' : 'image.jpg'),
            });
          } catch (prepErr) {
            preparedFailed.push({
              item,
              errorMsg: prepErr?.message || 'Không thể đọc dữ liệu tệp.',
            });
          }
        })
      );

      // Đánh dấu lỗi ngay cho các tệp không đọc được (nếu có) để không ảnh hưởng các tệp hợp lệ còn lại
      if (preparedFailed.length > 0) {
        const failedMap = new Map(preparedFailed.map((f) => [f.item.id, f.errorMsg]));
        setUploadQueue((prev) =>
          prev.map((it) =>
            failedMap.has(it.id) ? { ...it, status: 'ERROR', errorMsg: failedMap.get(it.id) } : it
          )
        );
      }

      if (preparedSuccess.length === 0) {
        return;
      }

      const [d, m, y] = selectedDate.split('/');
      const isoDate = `${y}-${m}-${d}`;

      // 2. Tách các tệp đã tải lên R2 từ lượt trước (nếu người dùng bấm thử lại sau lỗi timeout) để tái sử dụng đúng publicUrl cũ, chống trùng lặp tuyệt đối
      const alreadyOnR2List = [];
      const needPresignList = [];
      for (const p of preparedSuccess) {
        if (p.item?.uploadedPublicUrl) {
          alreadyOnR2List.push({
            ...p,
            publicUrl: p.item.uploadedPublicUrl,
          });
        } else {
          needPresignList.push(p);
        }
      }

      // Xin cấp Presigned URL siêu nhẹ từ Backend chỉ cho các tệp chưa lên R2
      let directUploadEnabled = false;
      let presignMap = new Map();
      if (needPresignList.length > 0) {
        try {
          const presignRes = await api.post(`/staff-submissions/public/presign/${token}`, {
            files: needPresignList.map((p) => ({
              clientId: p.item.id,
              fileType: p.actualFileType,
              contentType: p.contentType,
              fileName: p.fileName,
            })),
          });
          if (presignRes?.data?.success && presignRes?.data?.directUploadEnabled && Array.isArray(presignRes.data.data)) {
            directUploadEnabled = true;
            presignRes.data.data.forEach((signed) => {
              if (signed?.clientId && signed?.uploadUrl && signed?.publicUrl) {
                presignMap.set(signed.clientId, signed);
              }
            });
          }
        } catch (presignErr) {
          // Nếu lỗi 400/403/404 (link bị khóa/sai token) thì dừng ngay; lỗi khác sẽ tự fallback an toàn
          const status = presignErr.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            throw presignErr;
          }
          console.warn('[DIRECT_R2_PRESIGN_WARN] Không xin được Presigned URL, chuyển nhánh fallback:', presignErr.message);
        }
      }

      const directUploadedList = [...alreadyOnR2List];
      const fallbackNeededList = [];

      // 3. Tải thẳng nhị phân song song lên Cloudflare R2 (0% RAM và 0% băng thông trên Render)
      if (needPresignList.length > 0) {
        if (directUploadEnabled && presignMap.size > 0) {
          await Promise.all(
            needPresignList.map(async (p) => {
              const signed = presignMap.get(p.item.id);
              if (!signed) {
                fallbackNeededList.push(p);
                return;
              }
              try {
                await putBinaryToR2(signed.uploadUrl, p.binaryBlob, signed.contentType || p.contentType);
                // Lưu lại publicUrl vào item để nếu commit bị timeout phải thử lại thì dùng lại đúng URL này (Backend sẽ chống trùng 100%)
                p.item.uploadedPublicUrl = signed.publicUrl;
                directUploadedList.push({
                  ...p,
                  publicUrl: signed.publicUrl,
                });
              } catch (r2Err) {
                console.warn('[DIRECT_R2_PUT_WARN] PUT trực tiếp R2 thất bại, tự động chuyển nhánh fallback:', r2Err.message);
                fallbackNeededList.push(p);
              }
            })
          );
        } else {
          fallbackNeededList.push(...needPresignList);
        }
      }

      const savedSubmissions = [];
      const succeededItemList = [];

      // 4A. Xác nhận lưu DB cho tất cả tệp đã lên thẳng Cloudflare R2 (chỉ gửi JSON URL < 1KB -> phản hồi tức thì)
      if (directUploadedList.length > 0) {
        const commitPayload = {
          senderName: 'Nhân viên',
          note: '',
          date: isoDate,
          files: directUploadedList.map((p) => ({
            fileUrl: p.publicUrl,
            fileType: p.actualFileType,
            fileName: p.fileName,
          })),
        };
        const commitRes = await postSubmitWithRetry(commitPayload);
        if (commitRes?.data?.success && Array.isArray(commitRes.data.data)) {
          savedSubmissions.push(...commitRes.data.data);
          succeededItemList.push(...directUploadedList);
        } else {
          throw new Error(commitRes?.data?.message || 'Không thể lưu hóa đơn.');
        }
      }

      // 4B. Nhánh Fallback an toàn (chỉ chạy khi chưa cấu hình R2 hoặc R2 CORS bị chặn): gửi từng tệp một để bảo vệ RAM Render
      for (const p of fallbackNeededList) {
        let dataUrl = await blobToDataUrl(p.binaryBlob);
        if (!dataUrl) {
          throw new Error('Không thể đọc dữ liệu tệp.');
        }
        // Chuẩn hóa MIME header cho Video nếu DataURL sinh ra bị thiếu hoặc sai (đặc biệt trên iOS Safari)
        if (p.actualFileType === 'VIDEO' && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
          const commaIdx = dataUrl.indexOf(',');
          if (commaIdx !== -1) {
            const header = dataUrl.substring(0, commaIdx);
            if (!header.includes('video')) {
              dataUrl = 'data:video/mp4;base64,' + dataUrl.substring(commaIdx + 1);
            }
          }
        }
        const fbRes = await postSubmitWithRetry({
          senderName: 'Nhân viên',
          note: '',
          date: isoDate,
          files: [
            {
              fileData: dataUrl,
              fileType: p.actualFileType,
              fileName: p.fileName,
            },
          ],
        });
        if (fbRes?.data?.success && Array.isArray(fbRes.data.data)) {
          savedSubmissions.push(...fbRes.data.data);
          succeededItemList.push(p);
        } else {
          throw new Error(fbRes?.data?.message || 'Không thể lưu hóa đơn.');
        }
      }

      if (savedSubmissions.length > 0) {
        // Thu hồi URL Blob của tất cả tệp trong batch để giải phóng RAM
        succeededItemList.forEach(({ item }) => {
          if (item.blobUrl) {
            try {
              URL.revokeObjectURL(item.blobUrl);
            } catch {}
          }
        });

        // Đưa trực tiếp các hóa đơn vừa gửi lên đầu danh sách Đã gửi hôm nay (chống trùng theo id và fileUrl)
        setHistorySubmissions((prev) => {
          const seenIds = new Set();
          const seenUrls = new Set();
          const merged = [];
          for (const sub of [...[...savedSubmissions].reverse(), ...prev]) {
            if (!sub) continue;
            if (sub.id && seenIds.has(sub.id)) continue;
            if (sub.fileUrl && seenUrls.has(sub.fileUrl)) continue;
            if (sub.id) seenIds.add(sub.id);
            if (sub.fileUrl) seenUrls.add(sub.fileUrl);
            merged.push(sub);
          }
          return merged;
        });

        // Xóa khỏi hàng đợi đang tải + kiểm tra hoàn thành toàn bộ
        const doneIdSet = new Set(succeededItemList.map((p) => p.item.id));
        setUploadQueue((prev) => {
          const updated = prev.filter((it) => !doneIdSet.has(it.id));
          // Kiểm tra nếu không còn file nào đang chờ/đang gửi → toast tổng kết & đồng bộ lại số đếm chuẩn từ DB
          const stillActive = updated.some((it) => it.status === 'QUEUED' || it.status === 'UPLOADING');
          if (!stillActive) {
            const errorCount = updated.filter((it) => it.status === 'ERROR').length;
            setTimeout(() => {
              fetchHistory(selectedDate);
              if (errorCount === 0) {
                showGlobalToast(
                  '✅ Đã gửi tất cả ảnh/video hóa đơn thành công! Chủ buôn sẽ xem và duyệt sớm nhé.',
                  'success'
                );
              } else {
                showGlobalToast(
                  `⚠️ Đã gửi xong, nhưng có ${errorCount} tệp bị lỗi. Vui lòng kiểm tra lại!`,
                  'warning'
                );
              }
            }, 0);
          }
          return updated;
        });
      } else {
        throw new Error('Không thể lưu hóa đơn.');
      }
    } catch (err) {
      console.error('Lỗi khi tải tệp lên:', err);
      const errIdSet = new Set(
        preparedSuccess.length > 0 ? preparedSuccess.map((p) => p.item.id) : batchIds
      );
      const errMsg = err.response?.data?.message || err.message || 'Lỗi tải lên';
      setUploadQueue((prev) =>
        prev.map((it) =>
          errIdSet.has(it.id) ? { ...it, status: 'ERROR', errorMsg: errMsg } : it
        )
      );
    } finally {
      batchIds.forEach((id) => inFlightIdsRef.current.delete(id));
      activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
      // Kích hoạt tiếp tục xử lý các tệp kế tiếp trong hàng đợi
      processUploadQueue();
    }
  };

  // Tự động điều phối hàng đợi upload ngầm đa luồng (gom tối đa 3 ảnh/request để giảm độ trễ mạng 4G)
  const processUploadQueue = () => {
    while (activeUploadsRef.current < MAX_CONCURRENT) {
      const currentQueue = uploadQueueRef.current;
      const queuedItems = currentQueue.filter(
        (it) => it.status === 'QUEUED' && !inFlightIdsRef.current.has(it.id)
      );
      if (queuedItems.length === 0) break;

      const firstItem = queuedItems[0];
      let batchItems = [];
      if (firstItem.fileType === 'VIDEO') {
        // Video dung lượng lớn nên luôn gửi riêng lẻ 1 tệp/request
        batchItems = [firstItem];
      } else {
        // Gom tối đa IMAGE_BATCH_SIZE (3) ảnh vào chung 1 request
        batchItems = queuedItems
          .filter((it) => it.fileType !== 'VIDEO')
          .slice(0, IMAGE_BATCH_SIZE);
      }

      if (batchItems.length === 0) break;

      const batchIdSet = new Set(batchItems.map((it) => it.id));
      // Đánh dấu ngay các ID đang tải vào Set để không bị luồng khác bốc trùng
      batchItems.forEach((it) => inFlightIdsRef.current.add(it.id));
      activeUploadsRef.current += 1;

      // Chuyển trạng thái sang UPLOADING trên state
      setUploadQueue((prev) =>
        prev.map((it) => (batchIdSet.has(it.id) ? { ...it, status: 'UPLOADING', errorMsg: '' } : it))
      );

      // Chạy worker upload cho nhóm tệp
      uploadBatchItems(batchItems);
    }
  };

  // Kích hoạt tiến trình upload mỗi khi hàng đợi có tệp chờ
  useEffect(() => {
    const hasQueued = uploadQueue.some((it) => it.status === 'QUEUED');
    if (hasQueued) {
      processUploadQueue();
    }
  }, [uploadQueue]);

  // Hủy một tệp trong hàng đợi
  const handleCancelQueueItem = (id) => {
    inFlightIdsRef.current.delete(id);
    setUploadQueue((prev) => {
      const item = prev.find((it) => it.id === id);
      if (item && item.blobUrl) {
        try {
          URL.revokeObjectURL(item.blobUrl);
        } catch {}
      }
      return prev.filter((it) => it.id !== id);
    });
  };

  // Thử lại tệp bị lỗi
  const handleRetryQueueItem = (id) => {
    inFlightIdsRef.current.delete(id);
    setUploadQueue((prev) =>
      prev.map((it) => (it.id === id ? { ...it, status: 'QUEUED', errorMsg: '' } : it))
    );
  };

  // Màn hình lỗi link không tồn tại hoặc bị khóa
  if (error) {
    return (
      <View style={styles.centerBox}>
        <Text style={styles.errorIcon}>⚠️</Text>
        <Text style={styles.errorTitle}>Không thể truy cập</Text>
        <Text style={styles.errorDesc}>{error}</Text>
      </View>
    );
  }

  // Màn hình nhập mã PIN nếu link yêu cầu và thiết bị chưa xác thực
  if (hasPinRequired && !isPinVerified) {
    return (
      <View style={styles.centerBox}>
        <View style={styles.pinCard}>
          <Text style={styles.pinCardIcon}>🔒</Text>
          <Text style={styles.pinCardTitle}>{linkInfo?.name || 'Gửi hóa đơn'}</Text>
          <Text style={styles.pinCardSub}>Cửa hàng: {linkInfo?.ownerName || 'Chủ buôn'}</Text>
          <Text style={styles.pinCardDesc}>Vui lòng nhập mã PIN do chủ buôn cung cấp:</Text>

          <TextInput
            style={styles.pinInput}
            value={pin}
            onChangeText={setPin}
            placeholder="Nhập mã PIN..."
            placeholderTextColor="#94A3B8"
            keyboardType="number-pad"
            secureTextEntry={true}
            maxLength={10}
            onSubmitEditing={handleVerifyPin}
          />

          <TouchableOpacity
            style={[styles.btnVerifyPin, verifyingPin && { opacity: 0.6 }]}
            onPress={handleVerifyPin}
            disabled={verifyingPin}
            activeOpacity={0.8}
          >
            {verifyingPin ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.btnVerifyPinText}>XÁC NHẬN MÃ PIN</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
  <>
    <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>

      <View style={styles.innerWrapper}>
        {/* ─── TIÊU ĐỀ GỌN GÀNG ─── */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Gửi hóa đơn trong ngày</Text>
        </View>

        {/* ─── KHỐI THAO TÁC CỐT LÕI (CHỌN NGÀY & ĐĂNG ẢNH/VIDEO) ─── */}
        <View style={styles.card}>
          {/* Ô chọn ngày thu gọn (dense), không lãng phí diện tích */}
          <View style={styles.datePickerWrap}>
            <DatePickerInput
              value={selectedDate}
              onChange={setSelectedDate}
              dense={true}
              placeholder="DD/MM/YYYY"
            />
          </View>

          {/* Vùng chọn ảnh/video: Thẻ input native phủ kín toàn bộ nút bấm với opacity: 0 */}
          <View style={styles.pickMediaWrap}>
            {Platform.OS === 'web' && (
              <input
                type="file"
                accept="image/*,video/*,.mov,.mp4,video/quicktime"
                multiple
                ref={mediaInputRef}
                onClick={(e) => {
                  // Chỉ dọn dẹp value cũ khi người dùng bắt đầu CHẠM để chọn đợt mới
                  try {
                    e.target.value = '';
                  } catch {}
                }}
                onChange={handleMediaChange}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  opacity: 0,
                  zIndex: 20,
                  cursor: 'pointer',
                }}
              />
            )}

            <View style={styles.btnPickMediaMain}>
              <Text style={styles.pickMediaIcon}>📸 🎬</Text>
              <Text style={styles.pickMediaTitle}>GỬI HÓA ĐƠN / VIDEO HÓA ĐƠN</Text>
              <Text style={styles.pickMediaSub}>Chạm để chọn nhiều ảnh hoặc video từ thư viện máy</Text>
            </View>
          </View>

          <Text style={styles.pickMediaTip}>
            ⚡ Hệ thống tự động nén nhẹ và gửi ngầm siêu tốc (Mẹo: Chọn từ 15 – 25 ảnh/đợt để máy gửi nhanh tức thì)
          </Text>

          {/* Banner thông báo trạng thái hàng đợi đang tải ngầm nếu có */}
          {uploadQueue.length > 0 && (
            <View style={styles.uploadQueueStatusBanner}>
              <ActivityIndicator size="small" color="#059669" />
              <Text style={styles.uploadQueueStatusText}>
                Đang tự động gửi {uploadQueue.length} tệp lên hệ thống...
              </Text>
            </View>
          )}
        </View>

        {/* ─── 3. LỊCH SỬ HÓA ĐƠN ĐÃ GỬI THEO NGÀY ─── */}
        <View style={styles.card}>
          <View style={styles.historyHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.historyTitle}>
                📋 {isToday ? 'Đã gửi hôm nay' : `Đã gửi ngày ${selectedDate}`} ({historySubmissions.length})
              </Text>
              {uploadQueue.length > 0 && (
                <View style={styles.uploadQueueBadge}>
                  <Text style={styles.uploadQueueBadgeText}>+{uploadQueue.length} đang tải</Text>
                </View>
              )}
            </View>
            <TouchableOpacity onPress={() => fetchHistory(selectedDate)} disabled={loadingHistory}>
              <Text style={styles.btnReloadHistory}>{loadingHistory ? 'Đang tải...' : '🔄 Làm mới'}</Text>
            </TouchableOpacity>
          </View>

          {uploadQueue.length === 0 && historySubmissions.length === 0 ? (
            <Text style={styles.historyEmptyText}>
              {isToday
                ? 'Chưa có hóa đơn nào được gửi trong ngày hôm nay.'
                : `Chưa có hóa đơn nào được gửi trong ngày ${selectedDate}.`}
            </Text>
          ) : (
            <View style={{ gap: 10 }}>
              {/* CÁC TỆP ĐANG TẢI (HIỂN THỊ TỨC THÌ PHONG CÁCH ZALO) */}
              {uploadQueue.length > 0 && (
                <View style={styles.timeGroupContainer}>
                  <View style={styles.timeGroupHeader}>
                    <View style={styles.timeGroupBadgeUploading}>
                      <ActivityIndicator size="small" color="#059669" style={{ transform: [{ scale: 0.75 }] }} />
                      <Text style={styles.timeGroupUploadingText}>Đang tải lên ({uploadQueue.length} tệp)</Text>
                    </View>
                    <View style={styles.timeGroupDivider} />
                  </View>
                  <View style={styles.historyGrid}>
                    {uploadQueue.map((item) => {
                      const isVideo = item.fileType === 'VIDEO';
                      const isError = item.status === 'ERROR';

                      return (
                        <View key={item.id} style={styles.historyGridBox}>
                          {isVideo ? (
                            <View style={styles.historyVideoWrap}>
                              <View style={styles.historyVideoFallback}>
                                <Text style={{ fontSize: 26 }}>🎬</Text>
                                <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2, fontWeight: '600' }}>Video</Text>
                              </View>
                              <View style={styles.videoBadgeTag}>
                                <Text style={styles.videoBadgeTagText}>VIDEO</Text>
                              </View>
                            </View>
                          ) : item.blobUrl ? (
                            <Image source={{ uri: item.blobUrl }} style={styles.historyGridImg} resizeMode="cover" />
                          ) : (
                            <View style={styles.historyVideoFallback}>
                              <Text style={{ fontSize: 26 }}>🖼️</Text>
                              <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2, fontWeight: '600' }}>Ảnh HĐ</Text>
                            </View>
                          )}

                          {/* Lớp phủ trạng thái Zalo (Đang gửi hoặc Thử lại nếu lỗi) */}
                          {isError ? (
                            <TouchableOpacity
                              style={styles.uploadQueueOverlayError}
                              activeOpacity={0.8}
                              onPress={() => handleRetryQueueItem(item.id)}
                            >
                              <Text style={{ fontSize: 16 }}>⚠️</Text>
                              <Text style={styles.uploadQueueErrorText}>Thử lại</Text>
                            </TouchableOpacity>
                          ) : (
                            <View style={styles.uploadQueueOverlay}>
                              <ActivityIndicator size="small" color="#FFFFFF" />
                              <Text style={styles.uploadQueueLoadingText}>
                                {item.status === 'UPLOADING' ? 'Đang gửi...' : 'Chờ tải...'}
                              </Text>
                            </View>
                          )}

                          {/* Nút hủy ✕ góc trên phải */}
                          <TouchableOpacity
                            style={styles.btnCancelQueueItem}
                            activeOpacity={0.7}
                            onPress={() => handleCancelQueueItem(item.id)}
                          >
                            <Text style={styles.btnCancelQueueItemText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* CÁC TỆP ĐÃ GỬI THÀNH CÔNG HÔM NAY - PHÂN THEO MỐC GIỜ */}
              {groupedHistory.map((group, groupIdx) => (
                <View
                  key={group.id || `${group.hourKey}_${groupIdx}`}
                  style={[styles.timeGroupContainer, groupIdx === 0 && uploadQueue.length === 0 && { marginTop: 0 }]}
                >
                  {/* Mốc giờ (ví dụ: 17:00, 14:00, 09:00...) */}
                  <View style={styles.timeGroupHeader}>
                    <View style={styles.timeGroupBadge}>
                      <Text style={styles.timeGroupClockIcon}>⏰</Text>
                      <Text style={styles.timeGroupTitleText}>{group.hourKey}</Text>
                      <Text style={styles.timeGroupCountText}>({group.items.length} tệp)</Text>
                    </View>
                    <View style={styles.timeGroupDivider} />
                  </View>

                  {/* Danh sách ảnh + video trong khung giờ */}
                  <View style={styles.historyGrid}>
                    {group.items.map((item) => {
                      const isVideo = item.fileType === 'VIDEO';
                      const mediaUrl = resolveMediaUrl(item.fileUrl);
                      const timeStr = item.createdAt
                        ? new Date(item.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                        : '';

                      return (
                        <TouchableOpacity
                          key={item.id || item.globalIdx}
                          style={styles.historyGridBox}
                          activeOpacity={0.85}
                          onPress={() => handlePreviewMedia(mediaUrl, item.fileType)}
                        >
                          {isVideo ? (
                            <View style={styles.historyVideoWrap}>
                              {mediaUrl && mediaUrl.includes('res.cloudinary.com') ? (
                                <Image
                                  source={{ uri: mediaUrl.replace(/\.(mp4|mov|avi|webm)$/i, '.jpg').replace('/upload/', '/upload/w_160,h_160,c_fill,q_auto,f_auto/') }}
                                  style={styles.historyGridImg}
                                  resizeMode="cover"
                                  {...(Platform.OS === 'web' ? { loading: 'lazy', decoding: 'async' } : {})}
                                />
                              ) : (
                                <View style={styles.historyVideoFallback}>
                                  <Text style={{ fontSize: 26 }}>🎬</Text>
                                  <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2, fontWeight: '600' }}>Video</Text>
                                </View>
                              )}
                              <View style={styles.videoPlayOverlay}>
                                <View style={styles.videoPlayCircle}>
                                  <Text style={styles.videoPlayTriangle}>▶</Text>
                                </View>
                              </View>
                              <View style={styles.videoBadgeTag}>
                                <Text style={styles.videoBadgeTagText}>VIDEO</Text>
                              </View>
                            </View>
                          ) : (
                            <Image
                              source={{
                                uri: mediaUrl && mediaUrl.includes('res.cloudinary.com')
                                  ? mediaUrl.replace('/upload/', '/upload/w_160,h_160,c_fill,q_auto,f_auto/')
                                  : mediaUrl,
                              }}
                              style={styles.historyGridImg}
                              resizeMode="cover"
                              {...(Platform.OS === 'web' ? { loading: 'lazy', decoding: 'async' } : {})}
                            />
                          )}

                          {/* Số thứ tự và giờ gửi nhỏ ở góc */}
                          <View style={styles.historyIndexBadge}>
                            <Text style={styles.historyIndexBadgeText}>#{item.globalIdx + 1}</Text>
                          </View>
                          {timeStr && !isVideo ? (
                            <View style={styles.historyTimeBadge}>
                              <Text style={styles.historyTimeBadgeText}>{timeStr}</Text>
                            </View>
                          ) : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}

              {/* Nút bấm Xem thêm tệp cũ hơn (Bảo vệ bộ nhớ RAM máy khách) */}
              {historySubmissions.length > visibleCount && (
                <View style={styles.btnLoadMoreWrap}>
                  <TouchableOpacity
                    style={styles.btnLoadMore}
                    activeOpacity={0.8}
                    onPress={() => setVisibleCount((prev) => prev + 24)}
                  >
                    <Text style={styles.btnLoadMoreText}>
                      👇 Xem thêm 24 tệp cũ hơn (còn {historySubmissions.length - visibleCount} tệp)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setVisibleCount(historySubmissions.length)}
                  >
                    <Text style={styles.btnShowAllText}>
                      Xem toàn bộ ({historySubmissions.length} tệp)
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
      </View>

      {/* ─── MODAL PHÓNG TO / THU NHỎ / XOAY ẢNH CHUYÊN DỤNG ─── */}
      <ImagePreviewModal ref={imagePreviewModalRef} />

      {/* ─── MODAL PHÁT VIDEO ĐẦY ĐỦ ─── */}
      <Modal
        visible={!!previewVideoUrl}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPreviewVideoUrl(null)}
      >
        <View style={styles.previewModalOverlay}>
          <View style={styles.previewModalContent}>
            <View style={styles.previewModalHeader}>
              <Text style={styles.previewModalTitle} numberOfLines={1}>
                🎥 Video cân thịt
              </Text>
              <TouchableOpacity
                style={styles.btnClosePreviewModal}
                onPress={() => setPreviewVideoUrl(null)}
                activeOpacity={0.7}
              >
                <Text style={styles.btnClosePreviewModalText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.previewModalBody}>
              {typeof window !== 'undefined' && previewVideoUrl ? (
                <video
                  src={previewVideoUrl}
                  controls
                  autoPlay
                  playsInline
                  onError={(e) => {
                    try {
                      e.target.removeAttribute('src');
                      e.target.load();
                    } catch {}
                  }}
                  style={{
                    width: '100%',
                    maxHeight: '75vh',
                    borderRadius: 10,
                    backgroundColor: '#000000',
                  }}
                />
              ) : (
                <Text style={{ color: '#FFFFFF' }}>Không hỗ trợ phát video trên thiết bị này</Text>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF', // Toàn bộ màn hình nền trắng sáng tinh tế
  },
  contentContainer: {
    paddingTop: 10,
    paddingBottom: 24,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  innerWrapper: {
    width: '100%',
    maxWidth: 520,
  },
  centerBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748B',
    fontWeight: '500',
  },
  errorIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#0F172A',
    marginBottom: 6,
  },
  errorDesc: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
  },

  // Khung nhập PIN (nếu có)
  pinCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    boxShadow: '0 4px 16px rgba(0,0,0,0.06)',
  },
  pinCardIcon: {
    fontSize: 40,
    marginBottom: 8,
  },
  pinCardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  pinCardSub: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 12,
  },
  pinCardDesc: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
  },
  pinInput: {
    width: '100%',
    height: 48,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    paddingHorizontal: 16,
    fontSize: 18,
    textAlign: 'center',
    color: '#0F172A',
    fontWeight: 'bold',
    letterSpacing: 4,
    marginBottom: 16,
  },
  btnVerifyPin: {
    width: '100%',
    height: 46,
    backgroundColor: '#059669',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnVerifyPinText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },

  // Header gọn nhẹ
  header: {
    marginBottom: 8,
    alignItems: 'center',
    paddingVertical: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  headerOwner: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },

  // Card trắng sạch sẽ gọn gàng
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
  },
  datePickerWrap: {
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 6,
  },

  pickMediaWrap: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    borderRadius: 10,
  },
  // Nút chính: ĐĂNG ẢNH / VIDEO (Một nút duy nhất, rõ ràng, chiều cao vừa vặn)
  btnPickMediaMain: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#86EFAC',
    borderRadius: 10,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  pickMediaIcon: {
    fontSize: 28,
    marginBottom: 4,
  },
  pickMediaTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#047857',
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  pickMediaSub: {
    fontSize: 12,
    color: '#059669',
    textAlign: 'center',
  },
  pickMediaTip: {
    fontSize: 11.5,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 8,
    fontStyle: 'italic',
  },
  // Banner thông báo tiến trình tải ngầm
  uploadQueueStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#F0FDF4',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  uploadQueueStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#047857',
  },
  uploadQueueBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  uploadQueueBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#D97706',
  },

  // ── Lớp phủ trạng thái tải Zalo (Spinner tròn & Lỗi thử lại) ──
  uploadQueueOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
    zIndex: 5,
  },
  uploadQueueLoadingText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
  },
  uploadQueueOverlayError: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(220, 38, 38, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
    zIndex: 5,
    cursor: 'pointer',
  },
  uploadQueueErrorText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
    marginTop: 3,
    textDecorationLine: 'underline',
  },
  btnCancelQueueItem: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  btnCancelQueueItemText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: 'bold',
    lineHeight: 11,
  },

  // Lịch sử hôm nay
  historyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  historyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
  },
  btnReloadHistory: {
    fontSize: 12.5,
    color: '#059669',
    fontWeight: '600',
  },
  historyEmptyText: {
    fontSize: 12.5,
    color: '#94A3B8',
    textAlign: 'center',
    paddingVertical: 14,
    fontStyle: 'italic',
  },
  historyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  timeGroupContainer: {
    marginTop: 12,
  },
  timeGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  timeGroupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 14,
  },
  timeGroupClockIcon: {
    fontSize: 12,
  },
  timeGroupTitleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  timeGroupCountText: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  timeGroupDivider: {
    flex: 1,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  timeGroupBadgeUploading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 14,
  },
  timeGroupUploadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
  },
  historyGridBox: {
    position: 'relative',
    width: 76,
    height: 76,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  historyGridImg: {
    width: '100%',
    height: '100%',
  },
  historyVideoWrap: {
    width: '100%',
    height: '100%',
    position: 'relative',
    backgroundColor: '#0F172A',
  },
  historyVideoFallback: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1E293B',
  },
  historyIndexBadge: {
    position: 'absolute',
    top: 3,
    left: 3,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    zIndex: 2,
  },
  historyIndexBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: 'bold',
  },
  historyTimeBadge: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    zIndex: 2,
  },
  historyTimeBadgeText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '600',
  },

  // ── Giao diện Video Thumbnail chân thực ──
  videoThumbWrap: {
    width: '100%',
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
  },
  videoPlayOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  videoPlayCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoPlayTriangle: {
    color: '#FFFFFF',
    fontSize: 10,
    marginLeft: 2,
    fontWeight: 'bold',
  },
  videoBadgeTag: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    backgroundColor: '#6366F1',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  videoBadgeTagText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: 'bold',
    letterSpacing: 0.3,
  },
  thumbVideoFallback: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#EDE9FE',
  },

  // Lịch sử Video Thumbnail
  historyVideoThumbWrap: {
    width: '100%',
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    borderRadius: 6,
  },
  historyPlayBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },

  // ── Modal phóng to xem ảnh / video ──
  previewModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    zIndex: 999999,
  },
  previewModalContent: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
  },
  previewModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  previewModalTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  btnClosePreviewModal: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnClosePreviewModalText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  previewModalBody: {
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 250,
  },
  previewModalImage: {
    width: '100%',
    height: 420,
  },

  // Nút xem thêm tệp cũ hơn
  btnLoadMoreWrap: {
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 6,
    gap: 8,
  },
  btnLoadMore: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    width: '100%',
    cursor: 'pointer',
  },
  btnLoadMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  btnShowAllText: {
    fontSize: 12,
    color: '#059669',
    fontWeight: '600',
    textDecorationLine: 'underline',
    cursor: 'pointer',
    paddingVertical: 4,
  },
});

