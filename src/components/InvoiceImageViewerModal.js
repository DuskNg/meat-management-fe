import React, { useState, useRef, useEffect, forwardRef, useImperativeHandle, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  Image,
  TouchableOpacity,
  Platform,
  Dimensions,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import SmoothModal from './SmoothModal';
import CustomSelect from './CustomSelect';
import { API_HOST, api, resolveMediaUrl } from '../api/client';
import axios from 'axios';
import { downloadOrShareImage, shareTextToZalo, isMobileDevice } from '../utils/imageShareHelper';
import { showGlobalToast } from '../store/toastStore';
import { getLunarDateString } from '../utils/lunarCalendar';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// Kiểm tra URL có phải là định dạng Video hay không
const checkIsVideoUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('data:video/')) return true;
  if (url.includes('/video/upload/')) return true;
  if (url.includes('/meat_invoices/videos/')) return true;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch (_) {}
  return /\.(mp4|mov|webm|m4v|avi|mkv)(\?.*)?$/i.test(decoded) || /\.(mp4|mov|webm|m4v|avi|mkv)/i.test(decoded);
};

// Định dạng tiền tệ VND
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
  }).format(amount || 0).replace('₫', 'đ');
};

// Format ngắn ngày dương lịch: DD/MM (bỏ năm)
const formatShortDate = (displayDate, dateKey) => {
  // displayDate dạng DD/MM/YYYY
  if (displayDate && displayDate.includes('/')) {
    const parts = displayDate.split('/');
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  }
  // dateKey dạng YYYY-MM-DD
  if (dateKey && dateKey.includes('-')) {
    const parts = dateKey.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  }
  return displayDate || dateKey || '';
};

// Sao chép nội dung vào Clipboard
const copyTextToClipboard = async (text) => {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  return false;
};

/**
 * Modal xem ảnh hóa đơn phóng to:
 * - Hỗ trợ Zoom in (+) / Zoom out (-) đa cấp độ từ 0.5x -> 4.0x.
 * - Hỗ trợ kéo di chuyển (Pan / Drag) ảnh tự do bằng chuột hoặc cảm ứng.
 * - Hỗ trợ cuộn chuột (Mouse wheel) để zoom nhanh.
 * - Hỗ trợ xoay ảnh 90 độ (Rotate) và nhấp đúp để phóng to / đặt lại 100%.
 * - Hỗ trợ chuyển đổi giữa nhiều ảnh hóa đơn (Next/Prev).
 * - Hỗ trợ hiển thị bảng số liệu chi tiết ngày đó song song với ảnh (Side-by-side).
 * - Hỗ trợ nút chuyển nhanh sang hóa đơn hôm trước / hôm sau.
 */
const InvoiceImageViewerModal = forwardRef((props, ref) => {
  // portalToken + portalSessionToken: chỉ truyền vào khi dùng trong portal khách hàng (không có auth Bearer)
  const { portalToken, portalSessionToken, onRefreshPortal } = props;
  const isPortalMode = Boolean(portalToken);
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 840;

  const [visible, setVisible] = useState(false);
  const [images, setImages] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [title, setTitle] = useState('Ảnh hóa đơn');
  const [subtitle, setSubtitle] = useState('');
  const [onDeleteCallback, setOnDeleteCallback] = useState(null);

  // State hỗ trợ sửa đơn trực tiếp trong modal xem ảnh (yêu cầu mã PIN Thu/Sửa nợ)
  const [actionToken, setActionToken] = useState(null);
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinValue, setPinValue] = useState('');
  const [pinShow, setPinShow] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [editProducts, setEditProducts] = useState([]);
  const [editItems, setEditItems] = useState([]);
  const [editNote, setEditNote] = useState('');
  const [openProductRowIdx, setOpenProductRowIdx] = useState(null);

  // State hỗ trợ hiển thị số liệu ngày và điều hướng Hôm trước / Hôm sau
  const [dayData, setDayData] = useState(null);
  const [hasPrevDay, setHasPrevDay] = useState(false);
  const [hasNextDay, setHasNextDay] = useState(false);
  const [prevDayLabel, setPrevDayLabel] = useState('');
  const [nextDayLabel, setNextDayLabel] = useState('');
  const [onPrevDayCallback, setOnPrevDayCallback] = useState(null);
  const [onNextDayCallback, setOnNextDayCallback] = useState(null);

  // State điều khiển Zoom, Kéo ảnh và Xoay ảnh
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  // State quản lý trạng thái tải ảnh và bắt lỗi
  const [imageLoading, setImageLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // State đồng bộ Cloudflare R2 khi video lỗi tải từ máy chủ cục bộ
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isMissingFile, setIsMissingFile] = useState(false);
  const [syncedUrls, setSyncedUrls] = useState({}); // lưu cache URL sau khi sync theo id hoặc index

  const [mobileViewMode, setMobileViewMode] = useState('split'); // 'split' (chia đôi 50/50), 'image' (chỉ ảnh), 'data' (chỉ số liệu)
  const containerRef = useRef(null);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });

  // Đặt lại zoom & vị trí về mặc định (100%, căn giữa)
  const resetZoom = () => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
    setRotation(0);
    setIsDragging(false);
  };

  // Tự động đặt lại zoom và trạng thái tải khi chuyển ảnh hoặc mở modal
  useEffect(() => {
    resetZoom();
    setImageLoading(true);
    setImageError(false);
    setIsSyncingCloud(false);
    setIsMissingFile(false);
  }, [currentIndex, visible, reloadKey]);

  // Phơi bày hàm điều khiển ra ngoài ref
  useImperativeHandle(ref, () => ({
    open: ({
      images: inputImages = [],
      initialIndex = 0,
      title: modalTitle = 'Ảnh hóa đơn',
      subtitle: modalSubtitle = '',
      onDelete = null,
      dayData: inputDayData = null,
      hasPrevDay: inputHasPrev = false,
      hasNextDay: inputHasNext = false,
      prevDayLabel: inputPrevLabel = '',
      nextDayLabel: inputNextLabel = '',
      onPrevDay = null,
      onNextDay = null,
    }) => {
      const formatted = (inputImages || []).map((img, idx) => {
        if (typeof img === 'string') {
          return { id: `img-${idx}`, imageUrl: img };
        }
        return img;
      });

      setImages(formatted);
      setCurrentIndex(Math.max(0, Math.min(initialIndex, formatted.length - 1)));
      setTitle(modalTitle);
      setSubtitle(modalSubtitle);
      setOnDeleteCallback(() => onDelete);
      setDayData(inputDayData || null);
      setHasPrevDay(Boolean(inputHasPrev));
      setHasNextDay(Boolean(inputHasNext));
      setPrevDayLabel(inputPrevLabel || '');
      setNextDayLabel(inputNextLabel || '');
      setOnPrevDayCallback(() => onPrevDay);
      setOnNextDayCallback(() => onNextDay);
      resetZoom();
      setMobileViewMode('split');
      setImageLoading(true);
      setImageError(false);
      setIsSyncingCloud(false);
      setIsMissingFile(false);
      setSyncedUrls({}); // Xóa cache URL đã sync của lần mở trước
      setIsEditing(false);
      setEditingTx(null);
      setEditItems([]);
      setOpenProductRowIdx(null);
      setVisible(true);
    },
    close: () => {
      setVisible(false);
      setIsEditing(false);
      setPinModalVisible(false);
      resetZoom();
      setMobileViewMode('split');
      setDayData(null);
      setOnPrevDayCallback(null);
      setOnNextDayCallback(null);
    },
  }));

  const handleClose = () => {
    setVisible(false);
    setIsEditing(false);
    setPinModalVisible(false);
    resetZoom();
    setMobileViewMode('split');
    setDayData(null);
    setOnPrevDayCallback(null);
    setOnNextDayCallback(null);
  };

  // Định dạng ngày từ ISO string sang DD/MM/YYYY để khớp với dayData.dateKey
  const formatTxDateKey = (dateVal) => {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  };

  // Tải danh sách sản phẩm & giao dịch gần nhất để chuyển sang chế độ sửa trực tiếp tại chỗ
  const loadAndEnterInlineEdit = async (tok) => {
    if (!portalToken || !dayData) return;
    try {
      setEditLoading(true);
      const res = await axios.get(`${API_HOST}/api/v1/portal/debt-action/bootstrap/${portalToken}`, {
        headers: { 'x-portal-action-token': tok },
      });
      const data = res.data?.data || {};
      const recentTxs = data.recentTransactions || [];
      const productsList = data.products || [];

      const targetDateKey = (dayData.dateKey || '').trim();
      const targetCust = (dayData.customerName || '').trim().toLowerCase();

      let matchedTx = recentTxs.find((tx) => {
        const txDateKey = formatTxDateKey(tx.date);
        if (targetDateKey && txDateKey !== targetDateKey) return false;
        if (targetCust && tx.customer?.name) {
          return tx.customer.name.trim().toLowerCase() === targetCust;
        }
        return true;
      });

      if (!matchedTx && targetDateKey) {
        matchedTx = recentTxs.find((tx) => formatTxDateKey(tx.date) === targetDateKey);
      }

      if (!matchedTx) {
        showGlobalToast('Không tìm thấy đơn nợ gốc của ngày này để sửa trực tiếp.', 'warning');
        return;
      }

      setEditProducts(productsList);
      setEditingTx(matchedTx);
      setEditNote(matchedTx.note || '');
      setEditItems(
        (matchedTx.items || []).map((it, idx) => ({
          key: it.id || `item-${idx}`,
          productId: it.productId,
          productName: it.productName || it.product?.name || '',
          quantity: String(it.quantity ?? ''),
          price: String(Math.round(Number(it.price || 0))),
          costPrice: Number(it.costPrice || 0),
        }))
      );
      setOpenProductRowIdx(null);
      setIsEditing(true);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        setActionToken(null);
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.sessionStorage.removeItem(`portal_debt_action_${portalToken}`);
        }
        setPinValue('');
        setPinError('');
        setPinModalVisible(true);
      } else {
        showGlobalToast(err.response?.data?.message || 'Không thể tải dữ liệu để sửa hóa đơn.', 'error');
      }
    } finally {
      setEditLoading(false);
    }
  };

  // Khi bấm nút Sửa ở header THÔNG TIN HÓA ĐƠN
  const handleClickEditBtn = () => {
    if (!portalToken) return;
    const savedTok =
      actionToken ||
      (Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.sessionStorage.getItem(`portal_debt_action_${portalToken}`)
        : null);

    if (savedTok) {
      setActionToken(savedTok);
      loadAndEnterInlineEdit(savedTok);
    } else {
      setPinValue('');
      setPinError('');
      setPinShow(false);
      setPinModalVisible(true);
    }
  };

  // Xác thực mã PIN Thu / Sửa nợ, tắt pop-up nhập mã và mở sửa trực tiếp tại chỗ
  const handleVerifyEditPin = async () => {
    if (!pinValue || !pinValue.trim()) {
      setPinError('Vui lòng nhập mã PIN bảo mật.');
      return;
    }
    try {
      setPinLoading(true);
      setPinError('');
      const res = await axios.post(`${API_HOST}/api/v1/portal/debt-action/verify-pin/${portalToken}`, {
        pin: pinValue.trim(),
      });
      const tok = res.data?.actionToken;
      if (!tok) {
        setPinError('Không nhận được token xác thực từ máy chủ.');
        return;
      }
      setActionToken(tok);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.sessionStorage.setItem(`portal_debt_action_${portalToken}`, tok);
      }
      setPinModalVisible(false);
      showGlobalToast('Xác thực mã PIN thành công!', 'success');
      loadAndEnterInlineEdit(tok);
    } catch (err) {
      setPinError(err.response?.data?.message || 'Mã PIN bảo mật không chính xác. Vui lòng thử lại.');
    } finally {
      setPinLoading(false);
    }
  };

  // Lưu thay đổi đơn nợ trực tiếp ngay trên bảng THÔNG TIN HÓA ĐƠN
  const handleSaveInlineEdit = async () => {
    if (!editingTx || !actionToken) return;
    if (editItems.length === 0) {
      showGlobalToast('Đơn nợ phải có ít nhất một mặt hàng.', 'warning');
      return;
    }

    try {
      setEditSaving(true);
      const parsedItems = editItems.map((it) => {
        const q = parseFloat(String(it.quantity).replace(',', '.'));
        const p = parseFloat(String(it.price).replace(/[^0-9]/g, ''));
        if (isNaN(q) || q <= 0 || isNaN(p) || p <= 0) {
          throw new Error('Số lượng và đơn giá của mỗi dòng phải lớn hơn 0.');
        }
        return {
          productId: it.productId,
          productName: it.productName,
          quantity: q,
          price: p,
          costPrice: it.costPrice || 0,
        };
      });

      await axios.put(
        `${API_HOST}/api/v1/portal/debt-action/update-debt/${portalToken}/${editingTx.id}`,
        {
          date: editingTx.date,
          note: editNote ? editNote.trim() : null,
          items: parsedItems,
        },
        {
          headers: { 'x-portal-action-token': actionToken },
        }
      );

      // Cập nhật ngay giao diện THÔNG TIN HÓA ĐƠN tại chỗ
      const returnEntries = (dayData?.entries || []).filter((e) => e.type === 'RETURN');
      const newMeatEntries = parsedItems.map((it) => ({
        type: 'MEAT',
        name: (it.productName || 'THỊT').toUpperCase(),
        productName: it.productName,
        quantity: it.quantity,
        price: it.price,
        amount: Math.round(it.quantity * it.price),
        customerName: editingTx.customer?.name || dayData?.customerName,
      }));
      setDayData((prev) =>
        prev
          ? {
              ...prev,
              note: editNote ? editNote.trim() : '',
              entries: [...newMeatEntries, ...returnEntries],
            }
          : prev
      );

      setIsEditing(false);
      setEditingTx(null);
      setEditItems([]);
      showGlobalToast('Cập nhật đơn nợ thành công!', 'success');
      if (onRefreshPortal) onRefreshPortal();
    } catch (err) {
      showGlobalToast(err.message || err.response?.data?.message || 'Không thể cập nhật đơn nợ.', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handlePrevDay = () => {
    if (onPrevDayCallback) {
      onPrevDayCallback();
    }
  };

  const handleNextDay = () => {
    if (onNextDayCallback) {
      onNextDayCallback();
    }
  };

  // Lấy nội dung chi tiết hóa đơn ngày để gửi kèm ảnh hoặc sao chép
  const getFullDayInvoiceText = () => {
    if (!dayData) return subtitle || title || '';
    const lines = [];
    const displayDate = dayData.displayDate || dayData.dateKey || '';
    const lunarStr = dayData.displayLunarDate || (dayData.dateKey ? getLunarDateString(dayData.dateKey) : (dayData.date ? getLunarDateString(dayData.date) : ''));
    lines.push(`🧾 HÓA ĐƠN GIAO HÀNG NGÀY ${displayDate}${lunarStr ? ` (${lunarStr} âm)` : ''}`);
    if (dayData.customerName) {
      lines.push(`🏢 Khách hàng: ${dayData.customerName}`);
    }
    lines.push('--------------------------------');

    (dayData.entries || []).forEach((e) => {
      if (
        e.type === 'DAY_TOTAL' ||
        e.type === 'DAY_PARTIAL_PAID' ||
        e.type === 'DAY_PARTIAL_REMAINING'
      ) {
        return;
      }
      const isRet = e.type === 'RETURN';
      const amt = parseFloat(e.amount) || 0;
      const q = parseFloat(e.quantity ?? e.weight) || 0;
      let p = parseFloat(e.price) || 0;
      if (p <= 0 && q > 0 && amt > 0) {
        p = Math.round(Math.abs(amt) / q);
      }

      const itemName = e.name || e.productName || e.rawName || '';
      let line = isRet ? '[-] TRẢ HÀNG: ' : '• ';
      line += itemName;
      if (q > 0) line += `: ${q}kg`;
      if (p > 0) line += ` x ${formatCurrency(p)}`;
      line += ` = ${isRet ? '-' : ''}${formatCurrency(Math.abs(amt))}`;
      lines.push(line);
    });

    lines.push('--------------------------------');
    if (daySummary.totalQty > 0) {
      lines.push(`⚖️ Tổng kg thịt: ${daySummary.totalQty} kg`);
    }
    if (daySummary.totalReturn > 0) {
      lines.push(`💰 Tiền mua hàng: +${formatCurrency(daySummary.totalMeat)}`);
      lines.push(`↩️ Tiền trả hàng: -${formatCurrency(daySummary.totalReturn)}`);
    }
    lines.push(`💵 TỔNG TIỀN: ${formatCurrency(daySummary.totalAmount)}`);

    if (dayData.isPaid) {
      lines.push('✅ Trạng thái: ĐÃ THANH TOÁN');
    } else if (dayData.isPartialPaid) {
      lines.push('⚡ Trạng thái: ĐÃ TRẢ 1 PHẦN');
      if (dayData.remainingDebt != null) {
        lines.push(`⏳ Còn nợ lại: ${formatCurrency(dayData.remainingDebt)}`);
      }
    } else {
      lines.push('⏳ Trạng thái: CHƯA THANH TOÁN (GHI NỢ)');
    }

    return lines.join('\n');
  };

  const handleCopyDaySummary = async () => {
    if (!dayData) return;
    const text = getFullDayInvoiceText();
    const success = await copyTextToClipboard(text);
    if (success) {
      showGlobalToast('Đã sao chép nội dung hóa đơn vào bộ nhớ tạm!', 'success');
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < images.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  const currentItem = images[currentIndex];

  // Chuẩn hóa đường dẫn ảnh đầy đủ (tự động đính kèm API_HOST và định tuyến qua proxy stream cho Cloudflare R2)
  const getFullImageUrl = (path) => {
    return resolveMediaUrl(path);
  };

  // URL hiện tại — ưu tiên URL đã được sync Cloudflare R2 nếu có
  const rawUrl = currentItem ? (syncedUrls[currentIndex] || currentItem.imageUrl) : '';
  const currentUrl = getFullImageUrl(rawUrl);

  // Hàm tự động thử sync Cloudflare R2 khi video lỗi (chỉ khi có invoiceId và URL còn là /uploads/)
  const handleVideoError = async (errCode, errMsg) => {
    const invoiceId = currentItem?.id;
    const isLocalUrl = rawUrl && rawUrl.startsWith('/uploads/');

    // Nếu có invoiceId và là link /uploads/ — tự động gọi sync-cloud
    if (invoiceId && isLocalUrl && !isSyncingCloud) {
      setIsSyncingCloud(true);
      try {
        let res;
        if (isPortalMode) {
          // Chế độ Portal: gọi endpoint công khai, xác thực qua portal token + session
          const headers = {};
          if (portalSessionToken) {
            headers['x-portal-session'] = portalSessionToken;
          }
          res = await axios.post(
            `${API_HOST}/api/v1/portal/sync-invoice/${portalToken}/${invoiceId}`,
            {},
            { headers }
          );
        } else {
          // Chế độ Admin: gọi endpoint authenticated
          res = await api.post(`/transactions/invoices/${invoiceId}/sync-cloud`);
        }

        if (res.data?.success && res.data?.data?.imageUrl) {
          // Đã sync xong, lưu URL mới vào cache và reload video
          setSyncedUrls((prev) => ({ ...prev, [currentIndex]: res.data.data.imageUrl }));
          setImageError(false);
          setImageLoading(true);
          setReloadKey((k) => k + 1);
          return;
        } else if (res.data?.isMissingFile) {
          // File hết hạn trên server — hiển thị thông báo riêng
          setIsMissingFile(true);
          setImageLoading(false);
          setImageError(true);
          return;
        }
      } catch (_) {
        // Bỏ qua lỗi sync, tiếp tục hiển thị error UI bình thường
      } finally {
        setIsSyncingCloud(false);
      }
    }

    // Hiển thị error UI bình thường
    setImageLoading(false);
    setImageError(true);
  };

  // Mở ảnh trong tab mới
  const handleOpenInNewTab = () => {
    if (typeof window !== 'undefined' && currentUrl) {
      window.open(currentUrl, '_blank');
    }
  };

  // Tải ảnh (PC) hoặc chuyển tiếp Zalo kèm text hóa đơn (Mobile)
  const handleDownload = async () => {
    if (!currentUrl) return;

    // Nếu hóa đơn là dạng Video: CHỈ GỬI TEXT, không gửi file video
    const isVideo = checkIsVideoUrl(currentUrl) || currentItem?.fileType === 'VIDEO';
    if (isVideo) {
      const invoiceText = getFullDayInvoiceText();
      const dateStr = dayData?.displayDate || dayData?.dateKey || '';
      await shareTextToZalo({
        text: invoiceText,
        title: title || `Hóa đơn ngày ${dateStr}`,
        customerName: dayData?.customerName || '',
      });
      return;
    }

    const invoiceText = getFullDayInvoiceText();
    const dateStr = dayData?.dateKey || 'ngay';
    await downloadOrShareImage({
      imageUri: currentUrl,
      fileName: `hoa_don_${dateStr}_${currentIndex + 1}.jpg`,
      title: title || `Hóa đơn ngày ${dayData?.displayDate || dayData?.dateKey || ''}`,
      text: invoiceText,
      customerName: dayData?.customerName || '',
    });
  };

  // Phóng to ảnh
  const handleZoomIn = () => {
    setScale((prev) => Math.min(4.0, Math.round((prev + 0.25) * 100) / 100));
  };

  // Thu nhỏ ảnh
  const handleZoomOut = () => {
    setScale((prev) => {
      const next = Math.max(0.5, Math.round((prev - 0.25) * 100) / 100);
      if (next <= 1) {
        setPosition({ x: 0, y: 0 });
      }
      return next;
    });
  };

  // Xoay ảnh 90 độ
  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  // Nhấp đúp để phóng to nhanh 2x hoặc quay lại 1x
  const handleDoubleClick = () => {
    if (scale > 1) {
      resetZoom();
    } else {
      setScale(2);
    }
  };

  // Lắng nghe sự kiện cuộn chuột (Mouse Wheel) để phóng to/thu nhỏ trên Web
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const node = containerRef.current;
    if (!node) return;

    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      setScale((prev) => {
        const next = Math.min(4.0, Math.max(0.5, Math.round((prev + delta) * 100) / 100));
        if (next <= 1) {
          setPosition({ x: 0, y: 0 });
        }
        return next;
      });
    };

    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', onWheel);
    };
  }, [visible]);

  // Xử lý kéo di chuyển ảnh bằng chuột (Mouse Dragging)
  const handleMouseDown = (e) => {
    if (Platform.OS !== 'web') return;
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      posX: position.x,
      posY: position.y,
    };
  };

  const handleMouseMove = (e) => {
    if (!isDragging || Platform.OS !== 'web') return;
    e.preventDefault();
    const deltaX = e.clientX - dragStartRef.current.x;
    const deltaY = e.clientY - dragStartRef.current.y;
    setPosition({
      x: dragStartRef.current.posX + deltaX,
      y: dragStartRef.current.posY + deltaY,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Xử lý kéo di chuyển bằng cảm ứng trên điện thoại (Touch Events)
  const handleTouchStart = (e) => {
    if (e.nativeEvent.touches?.length === 1) {
      const touch = e.nativeEvent.touches[0];
      setIsDragging(true);
      dragStartRef.current = {
        x: touch.pageX,
        y: touch.pageY,
        posX: position.x,
        posY: position.y,
      };
    }
  };

  const handleTouchMove = (e) => {
    if (!isDragging || e.nativeEvent.touches?.length !== 1) return;
    const touch = e.nativeEvent.touches[0];
    const deltaX = touch.pageX - dragStartRef.current.x;
    const deltaY = touch.pageY - dragStartRef.current.y;
    setPosition({
      x: dragStartRef.current.posX + deltaX,
      y: dragStartRef.current.posY + deltaY,
    });
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };

  const handleDelete = () => {
    if (onDeleteCallback && currentItem) {
      onDeleteCallback(currentItem, () => {
        const nextList = images.filter((_, idx) => idx !== currentIndex);
        if (nextList.length === 0) {
          setVisible(false);
        } else {
          setImages(nextList);
          setCurrentIndex(Math.min(currentIndex, nextList.length - 1));
        }
      });
    }
  };

  const isVideo = checkIsVideoUrl(currentUrl) || checkIsVideoUrl(rawUrl) || currentItem?.fileType === 'VIDEO' || Boolean(currentItem?.isVideo);

  // Tự động tính toán tổng hợp (Tổng tiền, Tổng kg, Tiền trả hàng) từ danh sách món nếu không được truyền vào
  const daySummary = useMemo(() => {
    if (!dayData) {
      return {
        totalAmount: 0,
        totalQty: 0,
        totalMeat: 0,
        totalReturn: 0,
        remainingDebt: null,
      };
    }

    let sumMeat = 0;
    let sumReturn = 0;
    let sumQty = 0;

    (dayData.entries || []).forEach((e) => {
      if (
        e.type === 'DAY_TOTAL' ||
        e.type === 'DAY_PARTIAL_PAID' ||
        e.type === 'DAY_PARTIAL_REMAINING'
      ) {
        return;
      }

      const amt = parseFloat(e.amount) || 0;
      const q = parseFloat(e.quantity) || 0;

      if (e.type === 'RETURN') {
        sumReturn += Math.abs(amt);
      } else {
        sumMeat += Math.abs(amt);
        sumQty += q;
      }
    });

    const netAmount = sumMeat - sumReturn;
    // Sửa: bỏ điều kiện > 0 để tính đúng khi ngày chỉ có trả hàng (net âm)
    const finalTotalAmount =
      dayData.totalAmount != null
        ? dayData.totalAmount
        : (netAmount !== 0 ? netAmount : 0);

    const finalTotalQty =
      dayData.totalQty != null && dayData.totalQty > 0
        ? dayData.totalQty
        : Math.round(sumQty * 100) / 100;

    const finalTotalMeat =
      dayData.totalMeat != null && dayData.totalMeat > 0
        ? dayData.totalMeat
        : sumMeat;

    const finalTotalReturn =
      dayData.totalReturn != null && dayData.totalReturn > 0
        ? dayData.totalReturn
        : sumReturn;

    const finalRemainingDebt =
      dayData.remainingDebt != null
        ? dayData.remainingDebt
        : (dayData.isPaid ? 0 : finalTotalAmount);

    return {
      totalAmount: finalTotalAmount,
      totalQty: finalTotalQty,
      totalMeat: finalTotalMeat,
      totalReturn: finalTotalReturn,
      remainingDebt: finalRemainingDebt,
    };
  }, [dayData]);

  return (
    <>
      <SmoothModal visible={visible} onClose={handleClose} centered={true} zIndex={50000}>
      <View style={[styles.container, dayData && (isWide ? styles.containerWide : styles.containerMobileWithData)]}>
        {/* Thanh Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerTitleContainer}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={styles.titleText} numberOfLines={1}>
                {isVideo ? '🎬 ' : ''}{title} {images.length > 1 ? `(${currentIndex + 1}/${images.length})` : ''}
              </Text>
              {dayData ? (
                <View style={[
                  styles.headerStatusBadge,
                  dayData.isPaid
                    ? styles.headerStatusBadgePaid
                    : dayData.isPartialPaid
                    ? styles.headerStatusBadgePartial
                    : styles.headerStatusBadgeUnpaid
                ]}>
                  <Text style={[
                    styles.headerStatusBadgeText,
                    dayData.isPaid
                      ? styles.headerStatusTextPaid
                      : dayData.isPartialPaid
                      ? styles.headerStatusTextPartial
                      : styles.headerStatusTextUnpaid
                  ]}>
                    {dayData.isPaid
                      ? '✓ ĐÃ THANH TOÁN'
                      : dayData.isPartialPaid
                      ? '⚡ TRẢ 1 PHẦN'
                      : '⏳ CÒN NỢ'}
                  </Text>
                </View>
              ) : null}
            </View>
            {subtitle ? <Text style={styles.subText} numberOfLines={1}>{subtitle}</Text> : null}
          </View>

          {/* Cụm điều hướng Hôm trước / Hôm sau trên Desktop */}
          {isWide && (onPrevDayCallback || onNextDayCallback) && (
            <View style={styles.dayNavCluster}>
              <TouchableOpacity
                style={[styles.dayNavClusterBtn, !hasPrevDay && styles.dayNavClusterBtnDisabled]}
                onPress={handlePrevDay}
                disabled={!hasPrevDay}
                activeOpacity={0.7}
              >
                <Text style={[styles.dayNavClusterBtnText, !hasPrevDay && styles.dayNavClusterBtnTextDisabled]}>
                  {prevDayLabel ? `◀ ${prevDayLabel}` : '◀ Hôm trước'}
                </Text>
              </TouchableOpacity>

              <View style={styles.desktopDayNavCenter}>
                {dayData?.dateKey ? (
                  <Text style={styles.desktopDayNavCurrentText}>
                    📅 {formatShortDate(dayData.displayDate, dayData.dateKey)}
                  </Text>
                ) : null}
                {(dayData?.displayLunarDate || (dayData?.dateKey && getLunarDateString(dayData.dateKey))) ? (
                  <Text style={styles.desktopDayNavLunarText}>
                    ({dayData?.displayLunarDate || getLunarDateString(dayData.dateKey)} âm)
                  </Text>
                ) : null}
              </View>

              <TouchableOpacity
                style={[styles.dayNavClusterBtn, !hasNextDay && styles.dayNavClusterBtnDisabled]}
                onPress={handleNextDay}
                disabled={!hasNextDay}
                activeOpacity={0.7}
              >
                <Text style={[styles.dayNavClusterBtnText, !hasNextDay && styles.dayNavClusterBtnTextDisabled]}>
                  {nextDayLabel ? `${nextDayLabel} ▶` : 'Hôm sau ▶'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.headerActions}>
            {/* Nút Sao chép số liệu ngày (thay thế nút Mở tab theo yêu cầu người dùng) */}
            {dayData && (
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={handleCopyDaySummary}
                title="Sao chép số liệu ngày"
              >
                <Text style={styles.actionBtnText}>📋 Copy</Text>
              </TouchableOpacity>
            )}

            {Platform.OS === 'web' && currentUrl ? (
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={handleDownload}
                title={isMobileDevice() ? 'Gửi Zalo' : (isVideo ? 'Tải video về máy' : 'Tải ảnh về máy')}
              >
                <Text style={styles.actionBtnText}>
                  {isMobileDevice() ? '📲 Gửi Zalo' : (isVideo ? '⬇️ Tải video' : '⬇️ Lưu ảnh')}
                </Text>
              </TouchableOpacity>
            ) : null}

            {onDeleteCallback && (
              <TouchableOpacity
                style={[styles.actionBtn, styles.deleteBtn]}
                onPress={handleDelete}
              >
                <Text style={styles.deleteBtnText}>🗑️ Xóa</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity style={styles.closeBtn} onPress={handleClose}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Thanh điều hướng Hôm trước / Hôm sau trên Mobile */}
        {!isWide && (onPrevDayCallback || onNextDayCallback) && (
          <View style={styles.mobileDayNavRow}>
            <TouchableOpacity
              style={[styles.mobileDayNavBtn, !hasPrevDay && styles.dayNavClusterBtnDisabled]}
              onPress={handlePrevDay}
              disabled={!hasPrevDay}
              activeOpacity={0.7}
            >
              <Text style={[styles.mobileDayNavBtnText, !hasPrevDay && styles.dayNavClusterBtnTextDisabled]}>
                {prevDayLabel ? `◀ ${prevDayLabel}` : '◀ Hôm trước'}
              </Text>
            </TouchableOpacity>

            <View style={styles.mobileDayNavCenter}>
              {dayData?.dateKey ? (
                <Text style={styles.mobileDayNavCurrentText} numberOfLines={1}>
                  📅 {formatShortDate(dayData.displayDate, dayData.dateKey)}
                </Text>
              ) : null}
              {(dayData?.displayLunarDate || (dayData?.dateKey && getLunarDateString(dayData.dateKey))) ? (
                <Text style={styles.mobileDayNavLunarText} numberOfLines={1}>
                  ({dayData?.displayLunarDate || getLunarDateString(dayData.dateKey)} âm)
                </Text>
              ) : null}
            </View>

            <TouchableOpacity
              style={[styles.mobileDayNavBtn, !hasNextDay && styles.dayNavClusterBtnDisabled]}
              onPress={handleNextDay}
              disabled={!hasNextDay}
              activeOpacity={0.7}
            >
              <Text style={[styles.mobileDayNavBtnText, !hasNextDay && styles.dayNavClusterBtnTextDisabled]}>
                {nextDayLabel ? `${nextDayLabel} ▶` : 'Hôm sau ▶'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Thanh chọn chế độ xem nhanh trên Mobile khi có số liệu: Chia đôi / Chỉ ảnh / Chỉ số liệu */}
        {!isWide && dayData && (
          <View style={styles.mobileViewModeBar}>
            <TouchableOpacity
              style={[styles.mobileViewModeBtn, mobileViewMode === 'split' && styles.mobileViewModeBtnActive]}
              onPress={() => setMobileViewMode('split')}
              activeOpacity={0.7}
            >
              <Text style={[styles.mobileViewModeBtnText, mobileViewMode === 'split' && styles.mobileViewModeBtnTextActive]}>
                ⚖️ Chia đôi (50/50)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.mobileViewModeBtn, mobileViewMode === 'image' && styles.mobileViewModeBtnActive]}
              onPress={() => setMobileViewMode('image')}
              activeOpacity={0.7}
            >
              <Text style={[styles.mobileViewModeBtnText, mobileViewMode === 'image' && styles.mobileViewModeBtnTextActive]}>
                🖼️ Chỉ ảnh {images.length > 0 ? `(${images.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.mobileViewModeBtn, mobileViewMode === 'data' && styles.mobileViewModeBtnActive]}
              onPress={() => setMobileViewMode('data')}
              activeOpacity={0.7}
            >
              <Text style={[styles.mobileViewModeBtnText, mobileViewMode === 'data' && styles.mobileViewModeBtnTextActive]}>
                🧾 Chỉ số liệu
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Thân chính modal: Khi có dayData sẽ chia 2 bên (ảnh/video 1 bên, số liệu 1 bên) */}
        <View style={[styles.viewerMainBody, isWide && dayData && styles.viewerMainBodyWide]}>
          {/* Cụm xem ảnh/video + thanh công cụ riêng biệt không đè lên ảnh */}
          <View style={[
            styles.imageViewerSection,
            dayData && (
              isWide
                ? styles.imageViewerSectionSplit
                : [
                    styles.imageViewerSectionMobileSplit,
                    mobileViewMode === 'data' && styles.hiddenSection,
                    mobileViewMode === 'image' && styles.fullMobileSection,
                  ]
            ),
          ]}>
            {/* Khung hiển thị hình ảnh / video có hỗ trợ Zoom & Kéo */}
            <View
              ref={containerRef}
              style={styles.imageViewerBox}
          onMouseDown={!isVideo ? handleMouseDown : undefined}
          onMouseMove={!isVideo ? handleMouseMove : undefined}
          onMouseUp={!isVideo ? handleMouseUp : undefined}
          onMouseLeave={!isVideo ? handleMouseUp : undefined}
          onTouchStart={!isVideo ? handleTouchStart : undefined}
          onTouchMove={!isVideo ? handleTouchMove : undefined}
          onTouchEnd={!isVideo ? handleTouchEnd : undefined}
          onDoubleClick={!isVideo ? handleDoubleClick : undefined}
        >
          {/* Trạng thái đang tải */}
          {imageLoading && !imageError && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={styles.loadingText}>
                {isVideo ? 'Đang tải video hóa đơn...' : 'Đang tải ảnh hóa đơn...'}
              </Text>
            </View>
          )}

          {/* Trạng thái bị lỗi không tải được */}
          {imageError && (
            <View style={styles.errorContainer}>
              {isSyncingCloud ? (
                // Đang tự động thử sync Cloudflare R2
                <>
                  <ActivityIndicator size="large" color="#38BDF8" />
                  <Text style={[styles.errorTitle, { color: '#38BDF8', marginTop: 12 }]}>
                    Đang đồng bộ video lên đám mây...
                  </Text>
                  <Text style={styles.errorDesc}>
                    Video sẽ sẵn sàng trong vài giây. Vui lòng chờ.
                  </Text>
                </>
              ) : isMissingFile ? (
                // File hết hạn trên server
                <>
                  <Text style={styles.errorIcon}>🎬</Text>
                  <Text style={styles.errorTitle}>Video tạm đã hết hạn trên máy chủ</Text>
                  <Text style={styles.errorDesc}>
                    Dữ liệu AI nhận diện và đơn nợ vẫn được lưu an toàn. Tệp video tạm chỉ lưu 24-48 giờ nếu chưa kịp đồng bộ lên Cloudflare R2.
                  </Text>
                  <View style={[styles.errorBtnRow, { justifyContent: 'center' }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#065F46', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}>
                      <Text style={{ color: '#34D399', fontSize: 12, fontWeight: 'bold' }}>✓ Dữ liệu đơn nợ an toàn</Text>
                    </View>
                  </View>
                </>
              ) : (
                // Lỗi tải thông thường
                <>
                  <Text style={styles.errorIcon}>⚠️</Text>
                  <Text style={styles.errorTitle}>
                    {isVideo ? 'Không thể phát video hóa đơn' : 'Không thể tải được hình ảnh hóa đơn'}
                  </Text>
                  <Text style={styles.errorDesc}>
                    Đường truyền mạng bị gián đoạn hoặc định dạng tệp không tương thích.
                  </Text>
                  <View style={styles.errorBtnRow}>
                    <TouchableOpacity
                      style={styles.retryBtn}
                      onPress={() => {
                        setImageError(false);
                        setImageLoading(true);
                        setIsMissingFile(false);
                        setReloadKey((k) => k + 1);
                      }}
                    >
                      <Text style={styles.retryBtnText}>🔄 Thử lại</Text>
                    </TouchableOpacity>

                    {Platform.OS === 'web' && currentUrl ? (
                      <TouchableOpacity style={styles.openTabBtn} onPress={handleOpenInNewTab}>
                        <Text style={styles.openTabBtnText}>🔗 Mở tab mới</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </>
              )}
            </View>
          )}

          {currentUrl && !imageError ? (
            isVideo ? (
              Platform.OS === 'web' ? (
                <video
                  key={`${currentUrl}_${reloadKey}`}
                  src={currentUrl}
                  controls
                  autoPlay
                  playsInline
                  onLoadedData={() => {
                    setImageLoading(false);
                    setImageError(false);
                  }}
                  onError={(e) => {
                    // Chỉ log thông tin an toàn, tránh circular structure từ HTMLVideoElement
                    const errCode = e?.target?.error?.code;
                    const errMsg = e?.target?.error?.message || 'Không xác định';
                    console.error('Lỗi khi tải video hóa đơn trên Web:', currentUrl, `code=${errCode}`, errMsg);
                    // Gọi hàm xử lý lỗi thông minh (tự sync Cloudflare R2 nếu video iPhone chưa kịp upload)
                    handleVideoError(errCode, errMsg);
                  }}
                  style={{
                    maxWidth: '100%',
                    maxHeight: '100%',
                    objectFit: 'contain',
                    borderRadius: 8,
                    boxShadow: '0 8px 30px rgba(0,0,0,0.6)',
                    backgroundColor: '#000000',
                  }}
                />
              ) : (
                <View style={{ alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 16, marginBottom: 12 }}>🎬 Video hóa đơn</Text>
                  <TouchableOpacity style={styles.openTabBtn} onPress={handleOpenInNewTab}>
                    <Text style={styles.openTabBtnText}>▶️ Mở xem video</Text>
                  </TouchableOpacity>
                </View>
              )
            ) : (
              <View
                style={[
                  styles.imageTransformWrapper,
                  {
                    transform: [
                      { translateX: position.x },
                      { translateY: position.y },
                      { scale: scale },
                      { rotate: `${rotation}deg` },
                    ],
                    cursor: isDragging ? 'grabbing' : (scale > 1 ? 'grab' : 'default'),
                    display: imageLoading ? 'none' : 'flex',
                  },
                ]}
              >
                {Platform.OS === 'web' ? (
                  <img
                    key={`${currentUrl}_${reloadKey}`}
                    src={currentUrl}
                    alt={title || 'Hóa đơn'}
                    draggable={false}
                    onLoad={() => {
                      setImageLoading(false);
                      setImageError(false);
                    }}
                    onError={(e) => {
                      console.error('Lỗi khi tải ảnh hóa đơn trên Web:', currentUrl, e);
                      setImageLoading(false);
                      setImageError(true);
                    }}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '100%',
                      objectFit: 'contain',
                      userSelect: 'none',
                      pointerEvents: 'none',
                    }}
                  />
                ) : (
                  <Image
                    key={`${currentUrl}_${reloadKey}`}
                    source={{ uri: currentUrl }}
                    style={styles.mainImage}
                    resizeMode="contain"
                    onLoadStart={() => setImageLoading(true)}
                    onLoadEnd={() => setImageLoading(false)}
                    onError={() => {
                      setImageLoading(false);
                      setImageError(true);
                    }}
                  />
                )}
              </View>
            )
          ) : !currentUrl ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Không thể hiển thị hình ảnh này.</Text>
            </View>
          ) : null}

          {/* Nút sang trái / sang phải khi có nhiều ảnh */}
          {images.length > 1 && (
            <>
              {currentIndex > 0 && (
                <TouchableOpacity
                  style={[styles.navBtn, styles.navBtnLeft]}
                  onPress={handlePrev}
                  activeOpacity={0.8}
                >
                  <Text style={styles.navBtnText}>‹</Text>
                </TouchableOpacity>
              )}

              {currentIndex < images.length - 1 && (
                <TouchableOpacity
                  style={[styles.navBtn, styles.navBtnRight]}
                  onPress={handleNext}
                  activeOpacity={0.8}
                >
                  <Text style={styles.navBtnText}>›</Text>
                </TouchableOpacity>
              )}
            </>
          )}

            </View>

            {/* Thanh công cụ Zoom & Xoay ảnh đặt riêng bên dưới, KHÔNG ĐÈ LÊN ẢNH */}
            <View style={styles.dedicatedZoomBar}>
              <TouchableOpacity style={styles.zoomBtn} onPress={handleZoomOut} title="Thu nhỏ (-)">
                <Text style={styles.zoomBtnText}>−</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.zoomPercentBtn} onPress={resetZoom} title="Nhấp để về 100%">
                <Text style={styles.zoomPercentText}>{Math.round(scale * 100)}%</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.zoomBtn} onPress={handleZoomIn} title="Phóng to (+)">
                <Text style={styles.zoomBtnText}>+</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.zoomToolBtn} onPress={handleRotate} title="Xoay ảnh 90°">
                <Text style={styles.zoomToolBtnText}>🔄 Xoay</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.zoomToolBtn} onPress={resetZoom} title="Đặt lại ảnh về giữa">
                <Text style={styles.zoomToolBtnText}>↺ Đặt lại</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* CỘT PHẢI (HOẶC NỬA DƯỚI TRÊN MOBILE): BẢNG SỐ LIỆU HÓA ĐƠN ĐÓ */}
          {dayData && (
            <View style={[
              styles.dayDataBox,
              isWide
                ? styles.dayDataBoxSplit
                : [
                    styles.dayDataBoxMobileSplit,
                    mobileViewMode === 'image' && styles.hiddenSection,
                    mobileViewMode === 'data' && styles.fullMobileSection,
                  ],
            ]}>
              {/* Header đầu cột phải */}
              <View style={styles.dayDataHeader}>
                <View style={styles.dayDataTitleRow}>
                  <Text style={styles.dayDataTitle}>
                    {isEditing ? '✏️ SỬA ĐƠN HÓA ĐƠN' : '🧾 THÔNG TIN HÓA ĐƠN'}
                  </Text>
                  {dayData.customerName ? (
                    <Text style={styles.dayDataCustomerTag} numberOfLines={1}>
                      🏢 {dayData.customerName}
                    </Text>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {isPortalMode && !isEditing && (
                    <TouchableOpacity
                      style={[styles.copyDayDataBtn, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}
                      onPress={handleClickEditBtn}
                      disabled={editLoading}
                      activeOpacity={0.7}
                      title="Sửa đơn nợ ngày này (yêu cầu mã PIN)"
                    >
                      {editLoading ? (
                        <ActivityIndicator size="small" color="#B45309" />
                      ) : (
                        <Text style={[styles.copyDayDataBtnText, { color: '#B45309' }]}>✏️ Sửa</Text>
                      )}
                    </TouchableOpacity>
                  )}
                  {isEditing ? (
                    <TouchableOpacity
                      style={[styles.copyDayDataBtn, { backgroundColor: '#F1F5F9', borderColor: '#CBD5E1' }]}
                      onPress={() => {
                        setIsEditing(false);
                        setOpenProductRowIdx(null);
                      }}
                      disabled={editSaving}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.copyDayDataBtnText, { color: '#475569' }]}>✕ Hủy</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.copyDayDataBtn}
                      onPress={handleCopyDaySummary}
                      activeOpacity={0.7}
                      title="Sao chép nội dung hóa đơn"
                    >
                      <Text style={styles.copyDayDataBtnText}>📋 Sao chép</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {isEditing ? (
                <ScrollView style={styles.dayDataScroll} showsVerticalScrollIndicator={true} keyboardShouldPersistTaps="handled">
                  <View style={styles.inlineEditList}>
                    {editItems.map((it, idx) => {
                      const qNum = parseFloat(String(it.quantity).replace(',', '.')) || 0;
                      const pNum = parseFloat(String(it.price).replace(/[^0-9]/g, '')) || 0;
                      const rowTotal = Math.round(qNum * pNum);
                      const isOpen = openProductRowIdx === idx;
                      return (
                        <View
                          key={it.key || idx}
                          style={[styles.inlineEditItemCard, isOpen && { zIndex: 999999, elevation: 999999 }]}
                        >
                          <View style={styles.inlineEditRowTop}>
                            <View style={{ flex: 1, zIndex: isOpen ? 999999 : 1 }}>
                              <CustomSelect
                                items={editProducts}
                                value={it.productId}
                                placeholder="Chọn mặt hàng..."
                                renderSelected={(p) => p?.name || it.productName || 'Chọn mặt hàng'}
                                onOpenChange={(open) => setOpenProductRowIdx(open ? idx : null)}
                                onSelect={(prod) => {
                                  setEditItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx
                                        ? {
                                            ...row,
                                            productId: prod.id,
                                            productName: prod.name,
                                            price: row.price && Number(row.price) > 0 ? row.price : String(Math.round(Number(prod.defaultPrice || 0))),
                                          }
                                        : row
                                    )
                                  );
                                  setOpenProductRowIdx(null);
                                }}
                                style={{ borderWidth: 0, borderColor: 'transparent' }}
                              />
                            </View>
                            <TouchableOpacity
                              style={styles.inlineEditRemoveBtn}
                              onPress={() => setEditItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.inlineEditRemoveBtnText}>🗑️</Text>
                            </TouchableOpacity>
                          </View>

                          <View style={styles.inlineEditInputsRow}>
                            <View style={styles.inlineEditField}>
                              <Text style={styles.inlineEditFieldLabel}>Số kg</Text>
                              <TextInput
                                style={styles.inlineEditInput}
                                value={it.quantity}
                                onChangeText={(val) =>
                                  setEditItems((prev) =>
                                    prev.map((row, rIdx) => (rIdx === idx ? { ...row, quantity: val } : row))
                                  )
                                }
                                keyboardType="decimal-pad"
                                placeholder="0"
                              />
                            </View>
                            <View style={styles.inlineEditField}>
                              <Text style={styles.inlineEditFieldLabel}>Đơn giá</Text>
                              <TextInput
                                style={styles.inlineEditInput}
                                value={it.price}
                                onChangeText={(val) =>
                                  setEditItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, price: val.replace(/[^0-9]/g, '') } : row
                                    )
                                  )
                                }
                                keyboardType="numeric"
                                placeholder="0"
                              />
                            </View>
                            <View style={styles.inlineEditAmountCol}>
                              <Text style={styles.inlineEditFieldLabel}>Thành tiền</Text>
                              <Text style={styles.inlineEditRowTotal}>{formatCurrency(rowTotal)}</Text>
                            </View>
                          </View>
                        </View>
                      );
                    })}

                    <TouchableOpacity
                      style={styles.inlineAddItemBtn}
                      onPress={() => {
                        const firstProd = editProducts[0];
                        setEditItems((prev) => [
                          ...prev,
                          {
                            key: `new-${Date.now()}`,
                            productId: firstProd?.id || '',
                            productName: firstProd?.name || '',
                            quantity: '',
                            price: firstProd?.defaultPrice ? String(Math.round(Number(firstProd.defaultPrice))) : '',
                            costPrice: Number(firstProd?.costPrice || 0),
                          },
                        ]);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.inlineAddItemBtnText}>+ Thêm món</Text>
                    </TouchableOpacity>

                    <View style={styles.inlineNoteBox}>
                      <Text style={styles.inlineEditFieldLabel}>Ghi chú đơn:</Text>
                      <TextInput
                        style={styles.inlineNoteInput}
                        value={editNote}
                        onChangeText={setEditNote}
                        placeholder="Nhập ghi chú (nếu có)..."
                      />
                    </View>

                    <View style={styles.inlineEditSummaryBar}>
                      <Text style={styles.inlineEditSummaryLabel}>TỔNG CỘNG MỚI:</Text>
                      <Text style={styles.inlineEditSummaryValue}>
                        {formatCurrency(
                          editItems.reduce((sum, it) => {
                            const q = parseFloat(String(it.quantity).replace(',', '.')) || 0;
                            const p = parseFloat(String(it.price).replace(/[^0-9]/g, '')) || 0;
                            return sum + Math.round(q * p);
                          }, 0)
                        )}
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={[styles.inlineSaveBtn, editSaving && { opacity: 0.7 }]}
                      onPress={handleSaveInlineEdit}
                      disabled={editSaving}
                      activeOpacity={0.8}
                    >
                      {editSaving ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.inlineSaveBtnText}>💾 LƯU THAY ĐỔI</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              ) : (
                /* Bảng danh sách chi tiết các món thịt */
                <ScrollView style={styles.dayDataScroll} showsVerticalScrollIndicator={true}>
                {/* Header bảng */}
                <View style={styles.dayDataTableHeader}>
                  <Text style={[styles.dayDataTh, styles.dayDataColName]}>TÊN HÀNG</Text>
                  <Text style={[styles.dayDataTh, styles.dayDataColQty]}>KG</Text>
                  <Text style={[styles.dayDataTh, styles.dayDataColPrice]}>ĐƠN GIÁ</Text>
                  <Text style={[styles.dayDataTh, styles.dayDataColAmount]}>THÀNH TIỀN</Text>
                </View>

                {/* Danh sách các món thịt */}
                {(dayData.entries || [])
                  .filter((e) => e.type !== 'DAY_TOTAL' && e.type !== 'DAY_PARTIAL_PAID' && e.type !== 'DAY_PARTIAL_REMAINING')
                  .map((item, idx) => {
                    const isReturn = item.type === 'RETURN';
                    const itemName = item.name || item.productName || item.rawName || '';
                    const itemQty = item.quantity ?? item.weight;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.dayDataTableRow,
                          idx % 2 === 1 && styles.dayDataTableRowAlt,
                          isReturn && styles.dayDataTableRowReturn,
                        ]}
                      >
                        <View style={styles.dayDataColName}>
                          <Text style={[styles.dayDataCellText, styles.dayDataMeatName, isReturn && styles.textRed]}>
                            {isReturn ? `[TRẢ HÀNG] ${itemName}` : itemName}
                          </Text>
                          {item.customerName && dayData.customerName !== item.customerName ? (
                            <Text style={styles.dayDataBranchNote}>🏢 {item.customerName}</Text>
                          ) : null}
                        </View>

                        <Text style={[styles.dayDataCellText, styles.dayDataColQty, isReturn && styles.textRed]}>
                          {itemQty != null ? itemQty : '-'}
                        </Text>

                        <Text style={[styles.dayDataCellText, styles.dayDataColPrice, isReturn && styles.textRed]}>
                          {item.price != null ? formatCurrency(item.price) : '-'}
                        </Text>

                        <Text style={[styles.dayDataCellText, styles.dayDataColAmount, styles.dayDataAmountText, isReturn && styles.textRed]}>
                          {isReturn ? '-' : ''}{formatCurrency(item.amount)}
                        </Text>
                      </View>
                    );
                  })}

                {/* Ghi chú đơn nếu có */}
                {dayData.note ? (
                  <View style={styles.invoiceNoteBox}>
                    <Text style={styles.invoiceNoteLabel}>💡 Ghi chú đơn:</Text>
                    <Text style={styles.invoiceNoteText}>{dayData.note}</Text>
                  </View>
                ) : null}

              {/* Khối tổng kết ngày - đã bỏ tổng kg và còn nợ ngày */}
              <View style={styles.dayDataSummaryCard}>
                {/* Hiện dòng tiền mua khi có trả hàng (cần phân biệt 2 số) */}
                {daySummary.totalReturn > 0 && (
                  <>
                    <View style={styles.dayDataSummaryRow}>
                      <Text style={styles.dayDataSummaryLabel}>Tiền mua hàng:</Text>
                      <Text style={styles.dayDataSummaryValue}>+{formatCurrency(daySummary.totalMeat)}</Text>
                    </View>
                    <View style={styles.dayDataSummaryRow}>
                      <Text style={styles.dayDataSummaryLabel}>Tiền trả hàng (-):</Text>
                      <Text style={[styles.dayDataSummaryValue, styles.textRed]}>-{formatCurrency(daySummary.totalReturn)}</Text>
                    </View>
                  </>
                )}

                <View style={[styles.dayDataSummaryRow, styles.dayDataTotalGrandRow]}>
                  <Text style={styles.dayDataTotalGrandLabel}>TỔNG CỘNG:</Text>
                  <Text style={[
                    styles.dayDataTotalGrandValue,
                    dayData.isPaid ? styles.totalGrandPaid : styles.totalGrandUnpaid,
                  ]}>{formatCurrency(daySummary.totalAmount)}</Text>
                </View>
              </View>
            </ScrollView>
              )}
          </View>
        )}
      </View>

        {/* Thanh ghi chú và mẹo tương tác dưới đáy */}
        <View style={styles.viewerFooter}>
          <Text style={styles.interactionHintText} numberOfLines={1}>
            💡 Mẹo: Nhấp đúp phóng to • Cuộn chuột để zoom • Nhấn giữ chuột kéo ảnh
          </Text>
        </View>
      </View>
    </SmoothModal>

      {/* Pop-up nhập mã PIN Thu/Sửa nợ ĐỘC LẬP ở tầng cao nhất */}
      {pinModalVisible && (
        <View style={styles.pinOverlay}>
          <View style={styles.pinSheet}>
            <View style={styles.pinHeader}>
              <Text style={styles.pinTitle}>🔐 NHẬP MÃ PIN THU / SỬA NỢ</Text>
              <TouchableOpacity
                style={styles.pinCloseBtn}
                onPress={() => setPinModalVisible(false)}
                disabled={pinLoading}
              >
                <Text style={styles.pinCloseBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.pinDesc}>
              Nhập mã PIN bảo mật để mở khóa chỉnh sửa trực tiếp hóa đơn này:
            </Text>
            <View style={styles.pinInputWrap}>
              <TextInput
                style={styles.pinInput}
                value={pinValue}
                onChangeText={(txt) => {
                  setPinValue(txt);
                  if (pinError) setPinError('');
                }}
                placeholder="Nhập mã PIN..."
                secureTextEntry={!pinShow}
                autoFocus={true}
                onSubmitEditing={handleVerifyEditPin}
              />
              <TouchableOpacity
                style={styles.pinEyeBtn}
                onPress={() => setPinShow((prev) => !prev)}
              >
                <Text style={{ fontSize: 16 }}>{pinShow ? '🙈' : '👁️'}</Text>
              </TouchableOpacity>
            </View>
            {pinError ? <Text style={styles.pinErrorText}>⚠️ {pinError}</Text> : null}
            <View style={styles.pinBtnRow}>
              <TouchableOpacity
                style={styles.pinCancelBtn}
                onPress={() => setPinModalVisible(false)}
                disabled={pinLoading}
              >
                <Text style={styles.pinCancelBtnText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.pinConfirmBtn, pinLoading && { opacity: 0.7 }]}
                onPress={handleVerifyEditPin}
                disabled={pinLoading}
              >
                {pinLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.pinConfirmBtnText}>Xác nhận & Sửa</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </>
  );
});

const styles = StyleSheet.create({
  container: {
    width: Platform.OS === 'web' ? 'min(96vw, 1100px)' : '96%',
    height: Platform.OS === 'web' ? 'min(90vh, 850px)' : '90%',
    maxHeight: Platform.OS === 'web' ? '90vh' : '90%',
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#334155',
    alignSelf: 'center',
    display: 'flex',
    flexDirection: 'column',
    zIndex: 10,
    elevation: 10,
    ...Platform.select({
      web: { userSelect: 'none' },
    }),
  },
  containerWide: {
    width: Platform.OS === 'web' ? 'min(98vw, 1320px)' : '98%',
    height: Platform.OS === 'web' ? 'min(94vh, 900px)' : '94%',
    maxHeight: Platform.OS === 'web' ? '94vh' : '94%',
  },
  containerMobileWithData: {
    width: '98%',
    height: Platform.OS === 'web' ? 'min(96vh, 920px)' : '96%',
    maxHeight: Platform.OS === 'web' ? '96vh' : '96%',
  },
  dayNavCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 10,
  },
  dayNavClusterBtn: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dayNavClusterBtnDisabled: {
    borderColor: '#334155',
    backgroundColor: '#1E293B',
    opacity: 0.4,
  },
  dayNavClusterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#38BDF8',
  },
  dayNavClusterBtnTextDisabled: {
    color: '#64748B',
  },
  desktopDayNavCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  desktopDayNavCurrentText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#F8FAFC',
  },
  desktopDayNavLunarText: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '500',
    marginTop: 1,
  },
  mobileDayNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  mobileDayNavBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  mobileDayNavBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#38BDF8',
  },
  mobileDayNavCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileDayNavCurrentText: {
    fontSize: 12.5,
    fontWeight: 'bold',
    color: '#F8FAFC',
  },
  mobileDayNavLunarText: {
    fontSize: 10.5,
    color: '#94A3B8',
    fontWeight: '500',
    marginTop: 1,
  },
  mobileViewModeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 6,
  },
  mobileViewModeBtn: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 6,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  mobileViewModeBtnActive: {
    backgroundColor: '#0284C7',
    borderColor: '#38BDF8',
  },
  mobileViewModeBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  mobileViewModeBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  hiddenSection: {
    display: 'none',
  },
  fullMobileSection: {
    flex: 1,
    height: '100%',
    maxHeight: '100%',
    borderBottomWidth: 0,
  },
  viewerMainBody: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  viewerMainBodyWide: {
    flexDirection: 'row',
  },
  imageViewerSection: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#020617',
    overflow: 'hidden',
  },
  imageViewerSectionSplit: {
    flex: 1.15,
    minWidth: 0,
    borderRightWidth: 1,
    borderRightColor: '#334155',
  },
  imageViewerSectionMobileSplit: {
    flex: 1,
    maxHeight: '48%',
    minHeight: 180,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  imageViewerBoxSplit: {
    flex: 1.15,
    borderRightWidth: 1,
    borderRightColor: '#334155',
  },
  imageViewerBoxMobileSplit: {
    height: 360,
    maxHeight: '52%',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  dayDataBox: {
    backgroundColor: '#FFFFFF',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  dayDataBoxSplit: {
    flex: 0.85,
    minWidth: 360,
    maxWidth: 540,
  },
  dayDataBoxMobileSplit: {
    flex: 1,
    maxHeight: '52%',
    minHeight: 180,
  },
  dayDataHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  dayDataTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  dayDataTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 0.3,
  },
  dayDataStatusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusBadgePaid: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  statusBadgePartial: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  statusBadgeUnpaid: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  dayDataStatusBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusTextPaid: {
    color: '#15803D',
  },
  statusTextPartial: {
    color: '#B45309',
  },
  statusTextUnpaid: {
    color: '#B91C1C',
  },
  dayDataDateSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  copyDayDataBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  copyDayDataBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  dayDataCustomerTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0284C7',
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    maxWidth: 180,
  },
  invoiceNoteBox: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  invoiceNoteLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#B45309',
    marginBottom: 2,
  },
  invoiceNoteText: {
    fontSize: 12,
    color: '#92400E',
  },
  dayDataScroll: {
    flex: 1,
    padding: 10,
  },
  dayDataTableHeader: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  dayDataTh: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: 0.3,
  },
  dayDataColName: {
    flex: 2,
  },
  dayDataColQty: {
    flex: 0.8,
    textAlign: 'center',
  },
  dayDataColPrice: {
    flex: 1.1,
    textAlign: 'right',
  },
  dayDataColAmount: {
    flex: 1.3,
    textAlign: 'right',
  },
  dayDataTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  dayDataTableRowAlt: {
    backgroundColor: '#F8FAFC',
  },
  dayDataTableRowReturn: {
    backgroundColor: '#FEF2F2',
  },
  dayDataCellText: {
    fontSize: 12,
    color: '#1E293B',
  },
  dayDataMeatName: {
    fontWeight: '700',
    color: '#0F172A',
  },
  dayDataBranchNote: {
    fontSize: 10,
    color: '#0284C7',
    marginTop: 1,
  },
  dayDataAmountText: {
    fontWeight: '700',
    color: '#0F172A',
  },
  dayDataSummaryCard: {
    marginTop: 12,
    marginBottom: 16,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 5,
  },
  dayDataSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dayDataSummaryLabel: {
    fontSize: 11.5,
    color: '#64748B',
  },
  dayDataSummaryValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  dayDataSummaryValueQty: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },
  dayDataTotalGrandRow: {
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
    paddingTop: 6,
    marginTop: 3,
  },
  dayDataTotalGrandLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  dayDataTotalGrandValue: {
    fontSize: 15,
    fontWeight: '900',
    color: '#1E3A8A',
  },
  totalGrandUnpaid: {
    color: '#DC2626',
  },
  totalGrandPaid: {
    color: '#15803D',
  },
  dayDataRemainingRow: {
    marginTop: 3,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  dayDataRemainingLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  dayDataRemainingValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#DC2626',
  },
  textRed: {
    color: '#DC2626',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    backgroundColor: '#1E293B',
    flexShrink: 0,
    zIndex: 10,
  },
  headerTitleContainer: {
    flex: 1,
    marginRight: 8,
    minWidth: 0,
  },
  headerTitleContainer: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  headerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerStatusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 7,
    borderWidth: 1,
  },
  headerStatusBadgePaid: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  headerStatusBadgePartial: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  headerStatusBadgeUnpaid: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  headerStatusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerStatusTextPaid: {
    color: '#15803D',
  },
  headerStatusTextPartial: {
    color: '#B45309',
  },
  headerStatusTextUnpaid: {
    color: '#B91C1C',
  },
  headerImageIndex: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  titleText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  subText: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#334155',
  },
  actionBtnText: {
    color: '#F1F5F9',
    fontSize: 12,
    fontWeight: '600',
  },
  deleteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
  },
  deleteBtnText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
    flexShrink: 0,
  },
  closeBtnText: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: 'bold',
  },
  imageViewerBox: {
    position: 'relative',
    width: '100%',
    flex: 1,
    minHeight: 0,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  imageTransformWrapper: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainImage: {
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
  },
  navBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -25,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  navBtnLeft: {
    left: 16,
  },
  navBtnRight: {
    right: 16,
  },
  navBtnText: {
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 34,
    fontWeight: 'bold',
  },
  floatingZoomBar: {
    position: 'absolute',
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    gap: 8,
    zIndex: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  dedicatedZoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 8,
    flexShrink: 0,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
    lineHeight: 20,
  },
  zoomPercentBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  zoomPercentText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
    minWidth: 40,
    textAlign: 'center',
  },
  zoomToolBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  zoomToolBtnText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '600',
  },
  viewerFooter: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: '#1E293B',
    borderTopWidth: 1,
    borderTopColor: '#334155',
    alignItems: 'center',
    flexShrink: 0,
  },
  interactionHintText: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 14,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#020617',
    zIndex: 15,
  },
  loadingText: {
    marginTop: 12,
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '500',
  },
  errorContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#020617',
    zIndex: 16,
  },
  errorIcon: {
    fontSize: 40,
    marginBottom: 10,
  },
  errorTitle: {
    color: '#F87171',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  errorDesc: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    maxWidth: 400,
    marginBottom: 16,
    lineHeight: 18,
  },
  errorBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  retryBtn: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  openTabBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  openTabBtnText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '600',
  },
  inlineEditList: {
    padding: 12,
    gap: 10,
  },
  inlineEditItemCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  inlineEditRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineEditRemoveBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineEditRemoveBtnText: {
    fontSize: 15,
  },
  inlineEditInputsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  inlineEditField: {
    flex: 1,
  },
  inlineEditFieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  inlineEditInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  inlineEditAmountCol: {
    minWidth: 96,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingBottom: 6,
  },
  inlineEditRowTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  inlineAddItemBtn: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#3B82F6',
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
  inlineAddItemBtnText: {
    color: '#1D4ED8',
    fontSize: 13,
    fontWeight: '700',
  },
  inlineNoteBox: {
    marginTop: 2,
  },
  inlineNoteInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  inlineEditSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inlineEditSummaryLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#991B1B',
  },
  inlineEditSummaryValue: {
    fontSize: 15,
    fontWeight: '800',
    color: '#DC2626',
  },
  inlineSaveBtn: {
    backgroundColor: '#059669',
    borderRadius: 10,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  pinOverlay: {
    position: Platform.OS === 'web' ? 'fixed' : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    zIndex: 9999999,
    elevation: 9999999,
  },
  pinSheet: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
  },
  pinHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  pinTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  pinCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCloseBtnText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#475569',
  },
  pinDesc: {
    fontSize: 13,
    color: '#475569',
    marginBottom: 12,
  },
  pinInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
  },
  pinInput: {
    flex: 1,
    height: 44,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  pinEyeBtn: {
    padding: 6,
  },
  pinErrorText: {
    color: '#DC2626',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 8,
  },
  pinBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  pinCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  pinConfirmBtn: {
    flex: 2,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#D97706',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinConfirmBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});

export default InvoiceImageViewerModal;

