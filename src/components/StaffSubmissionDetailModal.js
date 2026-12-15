// meat-management-fe/src/components/StaffSubmissionDetailModal.js
import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle, useMemo } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Platform,
  Linking,
  useWindowDimensions,
} from 'react-native';
import CustomSelect from './CustomSelect';
import DatePickerInput from './DatePickerInput';
import MoneyInput from './MoneyInput';
import { COLORS, FONTS, SHADOWS } from '../theme';
import { API_HOST, resolveMediaUrl } from '../api/client';
import { showGlobalToast } from '../store/toastStore';
import { isMobileDevice } from '../utils/imageShareHelper';
import { isTruongHoangBranch, isActualTruongHoangGroup } from './StaffSubmissionReviewModal';

// Helper định dạng tiền VNĐ
const formatCurrency = (amount) =>
  new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0));

// Helper chuẩn hóa ngày hiển thị (DD/MM/YYYY)
const formatDisplayDate = (dateVal) => {
  if (!dateVal) return '';
  if (typeof dateVal === 'string' && dateVal.includes('-')) {
    const parts = dateVal.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  }
  return String(dateVal);
};

// Helper lấy phần tử DOM thực tế từ ref
const getDomElement = (target) => {
  if (!target) return null;
  if (typeof target.nodeType === 'number') return target;
  if (target.getScrollableNode && typeof target.getScrollableNode().nodeType === 'number') {
    return target.getScrollableNode();
  }
  if (target._touchableNode && typeof target._touchableNode.nodeType === 'number') {
    return target._touchableNode;
  }
  if (target._node && typeof target._node.nodeType === 'number') {
    return target._node;
  }
  if (target._reactInternals?.stateNode && typeof target._reactInternals.stateNode.nodeType === 'number') {
    return target._reactInternals.stateNode;
  }
  return null;
};

const StaffSubmissionDetailModal = forwardRef((props, ref) => {
  const {
    submissions = [],
    cardDataMap = {},
    customers = [],
    suppliers = [],
    products = [],
    custProductsMap = {},
    supProductsMap = {},
    fetchProductsForCustomer,
    fetchProductsForSupplier,
    handleCustomerChange,
    handleSupplierChange,
    updateCardField,
    updateCardItem,
    addCardItem,
    removeCardItem,
    selectProductForCardItem,
    toggleCardReturnType,
    toggleOrderMode,
    updateQuickAmount,
    addQuickSubAmount,
    updateQuickSubAmount,
    removeQuickSubAmount,
    handleSaveCard,
    handleRejectCard,
    truongHoangCustIds,
    onToggleSigned,
    onQuickAddCustomer,
  } = props;

  const { width, height } = useWindowDimensions();
  const isMobile = width < 860;

  const [visible, setVisible] = useState(false);
  const [activeSubId, setActiveSubId] = useState(null);
  const [mobileTab, setMobileTab] = useState('split'); // 'image' | 'form' | 'split'
  const [customerSelectZIndex, setCustomerSelectZIndex] = useState(10);
  const [activeMeatItemIdx, setActiveMeatItemIdx] = useState(null);

  // State điều khiển Zoom, Kéo rê (Pan) và Xoay ảnh ở cột Viewer
  const [scale, setScale] = useState(1.5); // Mặc định zoom 150% theo yêu cầu
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const containerRef = useRef(null);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const modalRootRef = useRef(null);
  const formScrollRef = useRef(null);
  const submissionsRef = useRef(submissions);
  submissionsRef.current = submissions;

  // Tìm vị trí của submission hiện tại trong danh sách
  const currentIndex = useMemo(() => {
    if (!activeSubId || !submissions.length) return -1;
    return submissions.findIndex((s) => s.id === activeSubId);
  }, [activeSubId, submissions]);

  const currentSub = useMemo(() => {
    if (currentIndex === -1) return null;
    return submissions[currentIndex];
  }, [currentIndex, submissions]);

  const currentCard = useMemo(() => {
    if (!activeSubId) return null;
    return cardDataMap[activeSubId] || null;
  }, [activeSubId, cardDataMap]);

  // Tự động tải bảng giá riêng của khách hàng đang xem để kiểm tra chính xác món nào chưa có giá riêng
  useEffect(() => {
    if (!visible || !currentCard || currentCard.targetType === 'supplier') return;
    const custId = currentCard.customer?.id;
    if (custId && !custProductsMap[custId] && typeof fetchProductsForCustomer === 'function') {
      fetchProductsForCustomer(custId);
    }
  }, [visible, currentCard?.targetType, currentCard?.customer?.id, custProductsMap, fetchProductsForCustomer]);

  // Danh sách các món thịt trong đơn hiện tại chưa được thiết lập giá riêng cho khách hàng này
  const missingCustomPriceNames = useMemo(() => {
    if (!currentCard || currentCard.targetType === 'supplier' || currentCard.orderMode === 'quick' || currentCard.isLoadingPrice) {
      return [];
    }
    const custId = currentCard.customer?.id;
    if (!custId) return [];
    const custProdList = custProductsMap[custId];
    if (!Array.isArray(custProdList) || custProdList.length === 0) return [];

    const missing = [];
    for (const item of currentCard.items || []) {
      const prodId = item?.selectedProduct?.id;
      const rawName = (item?.selectedProduct?.name || item?.rawName || '').trim();
      if (!rawName) continue;
      const lowerName = rawName.toLowerCase();
      if (lowerName === 'tiền hàng' || lowerName.startsWith('tiền') || lowerName === 'trả hàng nhanh' || lowerName === 'ghi nợ nhanh') {
        continue;
      }

      const matched = prodId
        ? custProdList.find((p) => p.id === prodId)
        : custProdList.find((p) => (p.name || '').trim().toLowerCase() === lowerName);

      if (matched) {
        const hasCustom = Boolean(
          matched.hasCustomPrice ||
          (matched.customPrice !== undefined && matched.customPrice !== null && Number(matched.customPrice) > 0)
        );
        if (!hasCustom && !missing.includes(matched.name || rawName)) {
          missing.push(matched.name || rawName);
        }
      }
    }
    return missing;
  }, [currentCard, custProductsMap]);

  // Nếu hóa đơn hiện tại bị xóa/bác bỏ khỏi danh sách submissions, tự động chuyển sang hóa đơn kế tiếp hoặc đóng modal
  useEffect(() => {
    if (!visible || !activeSubId) return;
    const exists = submissions.some((s) => s.id === activeSubId);
    if (!exists) {
      if (submissions.length > 0) {
        // Tự động chọn hóa đơn ở cùng vị trí index (chính là hóa đơn tiếp theo) hoặc hóa đơn liền trước nếu đang ở cuối danh sách
        const targetIdx = Math.min(currentIndex >= 0 ? currentIndex : 0, submissions.length - 1);
        setActiveSubId(submissions[targetIdx].id);
        resetZoom();
        formScrollRef.current?.scrollTo?.({ y: 0, animated: false });
      } else {
        setVisible(false);
      }
    }
  }, [submissions, activeSubId, visible, currentIndex]);

  // Đặt lại zoom & vị trí ảnh
  const resetZoom = () => {
    setScale(1.5);
    setPosition({ x: 0, y: 0 });
    setRotation(0);
    setIsDragging(false);
  };

  // Đảm bảo Modal nằm ở tầng zIndex cao nhất tuyệt đối (9999999) trên Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (!visible) return;

    let isMounted = true;
    const applyPortalZ = () => {
      if (!isMounted) return;
      const elNode = getDomElement(modalRootRef.current);
      if (!elNode) return;
      if (elNode.style) {
        elNode.style.setProperty('z-index', '9999999', 'important');
      }
      let el = elNode;
      while (el && el.parentElement && el.parentElement !== document.body) {
        if (el.style) {
          el.style.setProperty('z-index', '9999999', 'important');
        }
        el = el.parentElement;
      }
      if (el) {
        if (el.style) {
          el.style.setProperty('z-index', '9999999', 'important');
        }
        if (el.firstElementChild && el.firstElementChild.style) {
          el.firstElementChild.style.setProperty('z-index', '9999999', 'important');
        }
      }
    };

    applyPortalZ();
    const t0 = requestAnimationFrame(applyPortalZ);
    const t1 = setTimeout(applyPortalZ, 0);
    const t2 = setTimeout(applyPortalZ, 50);
    const t3 = setTimeout(applyPortalZ, 150);
    const t4 = setTimeout(applyPortalZ, 300);

    return () => {
      isMounted = false;
      cancelAnimationFrame(t0);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [visible]);

  // Điều hướng chuyển sang thẻ tiếp theo hoặc trước đó
  const goToIndex = (targetIdx) => {
    const list = submissionsRef.current || submissions;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const targetSub = list[targetIdx];
    if (targetSub) {
      if (typeof document !== 'undefined' && document.activeElement) {
        document.activeElement.blur?.();
      }
      setActiveMeatItemIdx(null);
      setCustomerSelectZIndex(10);
      setActiveSubId(targetSub.id);
      resetZoom();
      formScrollRef.current?.scrollTo?.({ y: 0, animated: false });
    }
  };

  const handlePrev = () => {
    const list = submissionsRef.current || submissions;
    const curIdx = list.findIndex((s) => s.id === activeSubId);
    if (curIdx > 0) {
      goToIndex(curIdx - 1);
    }
  };

  const handleNext = () => {
    const list = submissionsRef.current || submissions;
    const curIdx = list.findIndex((s) => s.id === activeSubId);
    if (curIdx >= 0 && curIdx < list.length - 1) {
      goToIndex(curIdx + 1);
    }
  };

  // Lắng nghe phím mũi tên bàn phím: Left/Right để chuyển thẻ, Escape để đóng
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handleKeyDown = (e) => {
      // Không bắt phím khi đang gõ vào input
      const tagName = e.target?.tagName?.toLowerCase();
      if (tagName === 'input' || tagName === 'textarea') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible, currentIndex, submissions]);

  // Phơi bày ref ra component cha
  useImperativeHandle(ref, () => ({
    open: (subId) => {
      setActiveSubId(subId);
      resetZoom();
      setVisible(true);
    },
    close: () => {
      setVisible(false);
      resetZoom();
    },
    next: handleNext,
    prev: handlePrev,
    isOpen: () => visible,
  }));

  const handleClose = () => {
    setVisible(false);
    resetZoom();
  };

  // Các thao tác phóng to / thu nhỏ / xoay ảnh
  const handleZoomIn = () => {
    setScale((prev) => Math.min(4.0, Math.round((prev + 0.25) * 100) / 100));
  };

  const handleZoomOut = () => {
    setScale((prev) => Math.max(0.5, Math.round((prev - 0.25) * 100) / 100));
  };

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  // Xử lý kéo di chuyển ảnh bằng chuột / cảm ứng
  const handleMouseDown = (e) => {
    if (scale <= 1) return;
    if (e?.target?.closest?.('button, [role="button"], [data-focusable="true"]')) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      posX: position.x,
      posY: position.y,
    };
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPosition({
      x: dragStartRef.current.posX + dx,
      y: dragStartRef.current.posY + dy,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };
  // Xử lý kéo di chuyển ảnh trên màn hình cảm ứng điện thoại khi phóng to
  const handleTouchStart = (e) => {
    if (scale <= 1) return;
    if (e.touches && e.touches.length === 1) {
      setIsDragging(true);
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        posX: position.x,
        posY: position.y,
      };
    }
  };

  const handleTouchMove = (e) => {
    if (!isDragging) return;
    if (e.touches && e.touches.length === 1) {
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setPosition({
        x: dragStartRef.current.posX + dx,
        y: dragStartRef.current.posY + dy,
      });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };


  // Cuộn chuột để zoom mượt mà
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setScale((prev) => Math.min(4.0, Math.max(0.5, Math.round((prev + delta) * 100) / 100)));
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
    };
  }, [visible, activeSubId]);

  // Phím tắt mũi tên Trái / Phải để chuyển hóa đơn nhanh khi không nhập liệu
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || activeEl?.isContentEditable) return;

      if (e.key === 'ArrowLeft') {
        if (currentIndex > 0) {
          e.preventDefault();
          handlePrev();
        }
      } else if (e.key === 'ArrowRight') {
        if (currentIndex < submissions.length - 1) {
          e.preventDefault();
          handleNext();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible, currentIndex, submissions.length, handlePrev, handleNext]);

  // Xử lý khi nhấn nút Nhập công nợ trong modal chi tiết: Tự động chuyển sang công nợ mới kế tiếp
  const handleSaveAndAutoNext = async (subId) => {
    if (!handleSaveCard) return;
    const success = await handleSaveCard(subId);
    // Nếu lưu thành công và còn hóa đơn tiếp theo, tự động chuyển tiếp sang hóa đơn mới!
    if (success) {
      const list = submissionsRef.current || submissions;
      const curIdx = list.findIndex((s) => s.id === subId);
      if (curIdx >= 0 && curIdx < list.length - 1) {
        goToIndex(curIdx + 1);
      } else if (curIdx >= list.length - 1) {
        showGlobalToast('Đã đến hóa đơn cuối cùng trong danh sách!', 'info');
      }
    }
  };

  // Xử lý khi nhấn nút Bỏ qua / Xóa trong modal xem to: Tự động chuyển tiếp sang hóa đơn kế tiếp
  const handleRejectAndAutoNext = (subId) => {
    if (!handleRejectCard) return;

    const list = submissionsRef.current || submissions;
    const curIdx = list.findIndex((s) => s.id === subId);
    let nextSubId = null;
    if (curIdx >= 0 && curIdx < list.length - 1) {
      nextSubId = list[curIdx + 1].id;
    } else if (curIdx > 0) {
      nextSubId = list[curIdx - 1].id;
    }

    handleRejectCard(subId, () => {
      if (nextSubId) {
        setActiveSubId(nextSubId);
        resetZoom();
        formScrollRef.current?.scrollTo?.({ y: 0, animated: false });
      } else {
        setVisible(false);
      }
    });
  };

  if (!visible || !currentSub || !currentCard) return null;

  const isQuickMode = currentCard.orderMode === 'quick';

  const cardTotal = isQuickMode
    ? (parseFloat(currentCard.quickAmount) || 0)
    : (currentCard.items || []).reduce((sum, it) => {
      const amt = parseFloat(it.amount) || 0;
      return sum + amt;
    }, 0);

  const isApproved = currentSub.status === 'APPROVED';
  const isVideo = currentSub.fileType === 'VIDEO' || /\.(mp4|mov|webm|avi|mkv)(\?.*)?$/i.test(currentSub.fileUrl || '');
  const mediaUrl = resolveMediaUrl(currentSub.fileUrl);

  // Xử lý gửi lại ảnh hoặc video vào Zalo để cho anh chủ kiểm tra lại
  const handleShareZalo = async () => {
    if (!currentSub || !currentSub.fileUrl) {
      showGlobalToast('Không tìm thấy file ảnh hoặc video để gửi Zalo!', 'warning');
      return;
    }

    const mediaUrl = resolveMediaUrl(currentSub.fileUrl);
    if (!mediaUrl) {
      showGlobalToast('Đường dẫn file ảnh/video không hợp lệ!', 'warning');
      return;
    }

    const isMobile = isMobileDevice();
    const mediaName = isVideo ? 'video' : 'ảnh';
    const custName = currentCard?.customer?.name || currentSub.detectedCustomerName || 'Khách hàng';
    const ext = isVideo ? 'mp4' : (mediaUrl.includes('.png') ? 'png' : 'jpg');
    const fileName = `HoaDon_${isVideo ? 'Video' : 'Anh'}_${Date.now()}.${ext}`;

    showGlobalToast(`Đang chuẩn bị file ${mediaName} để gửi cho anh chủ qua Zalo...`, 'info');

    try {
      // Fetch file về dạng Blob và File để hỗ trợ chia sẻ / tải về
      let fileBlob = null;
      let fileToShare = null;

      try {
        const response = await fetch(mediaUrl);
        fileBlob = await response.blob();
        if (fileBlob && typeof File !== 'undefined') {
          const mimeType = fileBlob.type || (isVideo ? 'video/mp4' : (ext === 'png' ? 'image/png' : 'image/jpeg'));
          fileToShare = new File([fileBlob], fileName, { type: mimeType });
        }
      } catch (fetchErr) {
        console.warn('Không thể fetch blob từ mediaUrl:', fetchErr);
      }

      // ─── 1. TRƯỜNG HỢP MOBILE: ƯU TIÊN WEB SHARE API CHUYỂN TIẾP FILE VÀO ZALO ───
      if (isMobile) {
        let sharedSuccess = false;

        // Thử chia sẻ file trực tiếp qua Web Share API (chọn app Zalo để gửi cho anh chủ)
        if (fileToShare && typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
          try {
            if (navigator.canShare({ files: [fileToShare] })) {
              await navigator.share({
                title: `Gửi anh chủ kiểm tra ${mediaName} đơn ${custName}`,
                files: [fileToShare],
              });
              sharedSuccess = true;
              return;
            }
          } catch (shareErr) {
            if (shareErr.name === 'AbortError') {
              return; // Người dùng chủ động đóng bảng chia sẻ
            }
            console.warn('[WebShare file thất bại, thử share URL]:', shareErr);
          }
        }

        // Nếu không share file được, share link mediaUrl qua Web Share API
        if (!sharedSuccess && typeof navigator !== 'undefined' && navigator.share) {
          try {
            await navigator.share({
              title: `Kiểm tra ${mediaName} hóa đơn: ${custName}`,
              url: mediaUrl,
            });
            sharedSuccess = true;
            return;
          } catch (shareUrlErr) {
            if (shareUrlErr.name === 'AbortError') return;
            console.warn('[WebShare URL thất bại]:', shareUrlErr);
          }
        }

        // Fallback Mobile: Sao chép link media vào Clipboard và mở ứng dụng Zalo
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(mediaUrl);
          }
        } catch (_) {}

        const zaloUrl = 'https://zalo.me';
        if (typeof window !== 'undefined') {
          window.open(zaloUrl, '_blank');
        } else {
          Linking.openURL(zaloUrl).catch(() => {});
        }
        showGlobalToast(`Đã sao chép link ${mediaName} & mở Zalo để gửi anh chủ!`, 'success');
        return;
      }

      // ─── 2. TRƯỜNG HỢP WEB PC: TẢI FILE VỀ MÁY VÀ MỞ ZALO WEB ĐỂ KÉO THẢ GỬI ANH CHỦ ───
      if (typeof window !== 'undefined') {
        let downloadUrl = mediaUrl;
        let blobUrl = null;

        if (fileBlob) {
          blobUrl = URL.createObjectURL(fileBlob);
          downloadUrl = blobUrl;
        }

        // Tự động tải file ảnh/video về máy tính
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = fileName;
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        if (blobUrl) {
          setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
        }

        // Sao chép link media vào Clipboard
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(mediaUrl);
          }
        } catch (_) {}

        // Mở Zalo Web (chat.zalo.me) để người dùng dán link hoặc kéo thả file vừa tải vào chat anh chủ
        const zaloWebUrl = 'https://chat.zalo.me';
        window.open(zaloWebUrl, '_blank');

        showGlobalToast(
          `Đã tải ${mediaName} về máy & mở Zalo Web để gửi cho anh chủ kiểm tra!`,
          'success'
        );
      }
    } catch (err) {
      console.error('Lỗi khi chia sẻ Zalo:', err);
      // Fallback sao chép link & mở Zalo Web
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(mediaUrl);
        }
      } catch (_) {}
      if (typeof window !== 'undefined') {
        window.open('https://chat.zalo.me', '_blank');
      }
      showGlobalToast(`Đã sao chép link ${mediaName} & mở Zalo để gửi anh chủ!`, 'info');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={handleClose}
      statusBarTranslucent={true}
    >
      <View ref={modalRootRef} style={styles.modalOverlay}>
        {/* Khung chứa chính toàn màn hình đối chiếu */}
        <View style={[styles.mainDialogContainer, isMobile && styles.mainDialogContainerMobile]}>
          {/* ═══ 1. THANH HEADER ĐIỀU HƯỚNG TỔNG (TỐI GIẢN & TÍCH HỢP ĐIỀU HƯỚNG) ═══ */}
          <View style={[styles.topNavigationHeader, isMobile && styles.topNavigationHeaderMobile]}>
            {/* Nút chia sẻ Zalo trên thanh tiêu đề */}
            <TouchableOpacity
              style={[styles.btnHeaderZalo, isMobile && styles.btnHeaderZaloMobile]}
              onPress={handleShareZalo}
              activeOpacity={0.7}
              accessibilityLabel="Chia sẻ Zalo"
            >
              <Text style={styles.btnHeaderZaloText}>{isVideo ? '💬 Zalo' : '💬 Zalo ảnh'}</Text>
            </TouchableOpacity>

            {/* Thông tin vị trí hóa đơn & 2 nút điều hướng lùi/tiến tiện lợi */}
            <View style={styles.navCenterInfoWrap}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: isMobile ? 6 : 8 }}>
                {/* Nút lùi nhanh trên Header */}
                <TouchableOpacity
                  style={[styles.headerNavBtn, currentIndex <= 0 && styles.headerNavBtnDisabled]}
                  onPress={handlePrev}
                  disabled={currentIndex <= 0}
                  activeOpacity={0.7}
                  accessibilityLabel="Hóa đơn trước"
                >
                  <Text style={[styles.headerNavBtnText, currentIndex <= 0 && styles.headerNavBtnTextDisabled]}>◀</Text>
                </TouchableOpacity>

                <Text style={[styles.navCardIndexTitle, isMobile && styles.navCardIndexTitleMobile]}>
                  #{submissions.length - currentIndex}
                </Text>

                <View style={[styles.badgeStatusPill, isApproved ? styles.badgeApproved : styles.badgePending]}>
                  <Text style={[styles.badgeStatusText, isApproved ? styles.badgeTextApproved : styles.badgeTextPending]}>
                    {isApproved ? '✓ ĐÃ LÊN NỢ' : 'CHƯA LÊN NỢ'}
                  </Text>
                </View>

                {/* Nút tiến nhanh trên Header */}
                <TouchableOpacity
                  style={[styles.headerNavBtn, currentIndex >= submissions.length - 1 && styles.headerNavBtnDisabled]}
                  onPress={handleNext}
                  disabled={currentIndex >= submissions.length - 1}
                  activeOpacity={0.7}
                  accessibilityLabel="Hóa đơn tiếp theo"
                >
                  <Text style={[styles.headerNavBtnText, currentIndex >= submissions.length - 1 && styles.headerNavBtnTextDisabled]}>▶</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.navCounterSubtitle}>
                ({currentIndex + 1} / {submissions.length})
              </Text>
            </View>

            {/* Nút đóng modal */}
            <TouchableOpacity style={styles.btnCloseCircle} onPress={handleClose} activeOpacity={0.7}>
              <Text style={styles.btnCloseText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Thanh chuyển Tab trên Mobile */}
          {isMobile && (
            <View style={styles.mobileTabRow}>
              <TouchableOpacity
                style={[styles.mobileTabBtn, mobileTab === 'split' && styles.mobileTabBtnActive]}
                onPress={() => setMobileTab('split')}
              >
                <Text style={[styles.mobileTabBtnText, mobileTab === 'split' && styles.mobileTabBtnTextActive]}>
                  ⚖️ Song song
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.mobileTabBtn, mobileTab === 'image' && styles.mobileTabBtnActive]}
                onPress={() => setMobileTab('image')}
              >
                <Text style={[styles.mobileTabBtnText, mobileTab === 'image' && styles.mobileTabBtnTextActive]}>
                  🖼️ Xem ảnh
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.mobileTabBtn, mobileTab === 'form' && styles.mobileTabBtnActive]}
                onPress={() => setMobileTab('form')}
              >
                <Text style={[styles.mobileTabBtnText, mobileTab === 'form' && styles.mobileTabBtnTextActive]}>
                  📝 Nhập nợ
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ═══ 2. NỘI DUNG CHÍNH CHIA 2 CỘT (SPLIT-VIEW) ═══ */}
          <View style={[styles.splitBodyWrap, isMobile && styles.splitBodyWrapMobile]}>
            {/* ───── CỘT TRÁI: VIEWER ẢNH / VIDEO PHÓNG TO (TỐI ƯU KHÔNG BỊ NÚT ĐÈ) ───── */}
            {(!isMobile || mobileTab === 'split' || mobileTab === 'image') && (
              <View
                style={[
                  styles.viewerCol,
                  isMobile && mobileTab === 'split' && { height: height * 0.40 },
                  isMobile && mobileTab === 'image' && { flex: 1 },
                ]}
              >
                {/* Thanh công cụ xem ảnh thu nhỏ gọn gàng */}
                {!isVideo && (
                  <View style={[styles.viewerToolbar, isMobile && styles.viewerToolbarMobile]}>
                    <View style={styles.zoomButtonGroup}>
                      <TouchableOpacity style={styles.toolBtn} onPress={handleZoomOut} activeOpacity={0.7}>
                        <Text style={styles.toolBtnText}>–</Text>
                      </TouchableOpacity>
                      <Text style={styles.toolScaleText}>{Math.round(scale * 100)}%</Text>
                      <TouchableOpacity style={styles.toolBtn} onPress={handleZoomIn} activeOpacity={0.7}>
                        <Text style={styles.toolBtnText}>+</Text>
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity style={styles.toolActionBtn} onPress={handleRotate} activeOpacity={0.7}>
                      <Text style={styles.toolActionBtnText}>🔄 Xoay</Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.toolActionBtn} onPress={resetZoom} activeOpacity={0.7}>
                      <Text style={styles.toolActionBtnText}>↺ Đặt lại</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Khung hiển thị ảnh hoặc video (padding siêu mỏng trên mobile để ảnh to nhất) */}
                <View
                  ref={containerRef}
                  style={[styles.imageCanvasWrap, isMobile && styles.imageCanvasWrapMobile]}
                  {...(Platform.OS === 'web'
                    ? {
                      onMouseDown: handleMouseDown,
                      onMouseMove: handleMouseMove,
                      onMouseUp: handleMouseUp,
                      onMouseLeave: handleMouseUp,
                      onTouchStart: handleTouchStart,
                      onTouchMove: handleTouchMove,
                      onTouchEnd: handleTouchEnd,
                    }
                    : {})}
                >
                  {isVideo ? (
                    Platform.OS === 'web' ? (
                      <video
                        src={mediaUrl}
                        controls
                        autoPlay
                        playsInline
                        onError={(e) => {
                          try {
                            e.target.removeAttribute('src');
                            e.target.load();
                          } catch { }
                        }}
                        style={{
                          width: '100%',
                          height: '100%',
                          maxHeight: '100%',
                          objectFit: 'contain',
                          backgroundColor: '#0F172A',
                          borderRadius: 8,
                        }}
                      />
                    ) : (
                      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 32 }}>🎬</Text>
                        <Text style={{ color: '#94A3B8', marginTop: 6 }}>Video hóa đơn</Text>
                      </View>
                    )
                  ) : (
                    <Image
                      source={{ uri: mediaUrl }}
                      style={[
                        styles.viewerMainImage,
                        Platform.OS === 'web' && {
                          transform: [
                            { translateX: position.x },
                            { translateY: position.y },
                            { scale: scale },
                            { rotate: `${rotation}deg` },
                          ],
                          cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default',
                          userSelect: 'none',
                        },
                      ]}
                      resizeMode="contain"
                    />
                  )}
                </View>

                {/* NÚT ĐIỀU HƯỚNG NỔI TRÊN ẢNH: Đè lên 2 góc trái phải giúp bấm chuyển hóa đơn cực tiện bằng ngón tay cái */}
                <TouchableOpacity
                  style={[
                    styles.floatingNavBtn,
                    styles.floatingNavBtnLeft,
                    isMobile && styles.floatingNavBtnMobile,
                    currentIndex <= 0 && styles.floatingNavBtnDisabled,
                  ]}
                  onPress={handlePrev}
                  disabled={currentIndex <= 0}
                  activeOpacity={0.8}
                  accessibilityLabel="Hóa đơn trước"
                >
                  <Text style={[styles.floatingNavBtnText, isMobile && styles.floatingNavBtnTextMobile, currentIndex <= 0 && styles.floatingNavBtnTextDisabled]}>
                    {isMobile ? '◀' : '◀ Trước'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.floatingNavBtn,
                    styles.floatingNavBtnRight,
                    isMobile && styles.floatingNavBtnMobile,
                    currentIndex >= submissions.length - 1 && styles.floatingNavBtnDisabled,
                  ]}
                  onPress={handleNext}
                  disabled={currentIndex >= submissions.length - 1}
                  activeOpacity={0.8}
                  accessibilityLabel="Hóa đơn tiếp theo"
                >
                  <Text style={[styles.floatingNavBtnText, isMobile && styles.floatingNavBtnTextMobile, currentIndex >= submissions.length - 1 && styles.floatingNavBtnTextDisabled]}>
                    {isMobile ? '▶' : 'Sau ▶'}
                  </Text>
                </TouchableOpacity>

                {/* Dòng mẹo chuột chỉ hiện trên PC, ẩn hoàn toàn trên Mobile để tiết kiệm không gian */}
                {!isVideo && !isMobile && (
                  <Text style={styles.viewerTipText}>
                    💡 Mẹo: Cuộn chuột để phóng to / thu nhỏ. Nhấn giữ chuột để kéo di chuyển soi từng con số.
                  </Text>
                )}
              </View>
            )}

            {/* ───── CỘT PHẢI: FORM BÓC TÁCH & NHẬP CÔNG NỢ ───── */}
            {(!isMobile || mobileTab === 'split' || mobileTab === 'form') && (
              <View
                style={[
                  styles.formCol,
                  isMobile && mobileTab === 'split' && { flex: 1 },
                  isMobile && mobileTab === 'form' && { flex: 1 },
                ]}
              >
                <ScrollView
                  ref={formScrollRef}
                  showsVerticalScrollIndicator={true}
                  contentContainerStyle={styles.formScrollContent}
                  style={customerSelectZIndex > 10 || activeMeatItemIdx !== null ? { zIndex: 999999 } : undefined}
                >
                  {/* Báo lỗi / nhắc nhở AI nếu có */}
                  {currentSub.aiError ? (
                    <View style={styles.alertBannerWrap}>
                      <Text style={styles.alertBannerText}>⚠️ {currentSub.aiError}</Text>
                    </View>
                  ) : null}

                  {/* BANNER THÔNG BÁO ĐANG NẠP BẢNG GIÁ RIÊNG */}
                  {currentCard.isLoadingPrice ? (
                    <View style={styles.cardLoadingPriceBanner}>
                      <ActivityIndicator size="small" color="#0284C7" />
                      <Text style={styles.cardLoadingPriceText}>
                        {currentCard.targetType === 'supplier'
                          ? 'Đang cập nhật bảng giá riêng nhà cung cấp...'
                          : 'Đang cập nhật giá riêng khách hàng...'}
                      </Text>
                    </View>
                  ) : null}

                  {/* 1. TAB CHUYỂN ĐỔI: KHÁCH HÀNG HOẶC NHÀ CUNG CẤP (TINH GỌN CHO MOBILE) */}
                  <View style={[styles.partnerTypeTabWrap, isMobile && styles.partnerTypeTabWrapMobile]}>
                    <TouchableOpacity
                      style={[
                        styles.partnerTypeTabBtn,
                        isMobile && styles.partnerTypeTabBtnMobile,
                        (!currentCard.targetType || currentCard.targetType === 'customer') && styles.partnerTypeTabBtnActiveCust,
                      ]}
                      onPress={() => updateCardField(currentSub.id, 'targetType', 'customer')}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.partnerTypeTabBtnText,
                          isMobile && styles.partnerTypeTabBtnTextMobile,
                          (!currentCard.targetType || currentCard.targetType === 'customer') && styles.partnerTypeTabBtnTextActive,
                        ]}
                      >
                        {isMobile ? '👥 Khách (Bán/Trả)' : '👥 Khách hàng (Bán ra / Trả hàng)'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.partnerTypeTabBtn,
                        isMobile && styles.partnerTypeTabBtnMobile,
                        currentCard.targetType === 'supplier' && styles.partnerTypeTabBtnActiveSup,
                      ]}
                      onPress={() => {
                        updateCardField(currentSub.id, 'targetType', 'supplier');
                        if (currentCard.supplier?.id && handleSupplierChange) {
                          handleSupplierChange(currentSub.id, currentCard.supplier);
                        }
                      }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.partnerTypeTabBtnText,
                          isMobile && styles.partnerTypeTabBtnTextMobile,
                          currentCard.targetType === 'supplier' && styles.partnerTypeTabBtnTextActive,
                        ]}
                      >
                        {isMobile ? '🏭 Nhà CC (Nhập)' : '🏭 Nhà cung cấp (Nhập thịt)'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* FORM NHẬP THÔNG TIN TƯƠNG ỨNG */}
                  <View style={[styles.formSectionBox, isMobile && styles.formSectionBoxMobile, { zIndex: customerSelectZIndex }]}>
                    {currentCard.targetType === 'supplier' ? (
                      <>
                        <Text style={styles.formFieldLabel}>
                          Nhà cung cấp nhập thịt <Text style={{ color: '#EF4444' }}>*</Text>
                          {currentSub.detectedCustomerName ? (
                            <Text style={{ color: '#0EA5E9', fontWeight: 'normal', fontSize: 12 }}>
                              {' '}(AI bóc tách: "{currentSub.detectedCustomerName}")
                            </Text>
                          ) : null}
                        </Text>
                        <CustomSelect
                          key={`supplier-select-${currentSub.id}`}
                          value={currentCard.supplier}
                          placeholder="Chọn nhà cung cấp nhập thịt..."
                          options={suppliers}
                          disabled={currentCard.isLoadingPrice}
                          onSelect={(s) => {
                            if (handleSupplierChange) {
                              handleSupplierChange(currentSub.id, s);
                            } else {
                              updateCardField(currentSub.id, 'supplier', s);
                            }
                          }}
                          renderSelected={(s) => s?.name || ''}
                          zIndex={100000000}
                          onOpenChange={(isOpen) => setCustomerSelectZIndex(isOpen ? 9999999 : 10)}
                          renderOption={(s) => (
                            <View style={styles.custOptionRow}>
                              <Text style={styles.custOptionName}>{s.name}</Text>
                              {s.phone ? <Text style={styles.custOptionPhone}>📞 {s.phone}</Text> : null}
                            </View>
                          )}
                        />

                        <View style={styles.dateAndNoteRow}>
                          <View style={{ flex: 1.2 }}>
                            <Text style={styles.formFieldLabel}>Ngày nhập</Text>
                            <DatePickerInput
                              value={currentCard.date}
                              onChange={(d) => updateCardField(currentSub.id, 'date', d)}
                              placeholder="DD/MM/YYYY"
                              compact={true}
                            />
                          </View>

                          <View style={{ flex: 2 }}>
                            <Text style={styles.formFieldLabel}>Ghi chú đơn</Text>
                            <TextInput
                              style={styles.textInputCompact}
                              value={currentCard.note}
                              onChangeText={(txt) => updateCardField(currentSub.id, 'note', txt)}
                              placeholder="Ghi chú nhập thịt..."
                              placeholderTextColor="#94A3B8"
                            />
                          </View>
                        </View>
                      </>
                    ) : (
                      <>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
                          <Text style={[styles.formFieldLabel, { marginBottom: 0, flex: 1 }]} numberOfLines={1}>
                            {currentCard.isReturn ? 'Khách hàng trả hàng' : 'Khách hàng ghi nợ'}{' '}
                            <Text style={{ color: '#EF4444' }}>*</Text>
                            {currentSub.detectedCustomerName ? (
                              <Text style={{ color: '#0EA5E9', fontWeight: 'normal', fontSize: 12 }}>
                                {' '}(AI bóc tách: "{currentSub.detectedCustomerName}")
                              </Text>
                            ) : null}
                          </Text>
                          {!isApproved && onQuickAddCustomer && (
                            <TouchableOpacity
                              style={{
                                backgroundColor: '#ECFDF5',
                                borderWidth: 1,
                                borderColor: '#6EE7B7',
                                borderRadius: 6,
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                              }}
                              onPress={() => onQuickAddCustomer(currentSub.id, currentSub.detectedCustomerName || '')}
                              activeOpacity={0.75}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#047857' }}>➕ Thêm khách</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        <CustomSelect
                          key={`cust-select-${currentSub.id}`}
                          value={currentCard.customer}
                          placeholder="Chọn khách hàng..."
                          options={customers}
                          disabled={currentCard.isLoadingPrice}
                          onSelect={(c) => handleCustomerChange(currentSub.id, c)}
                          renderSelected={(c) => c?.name || ''}
                          zIndex={100000000}
                          onOpenChange={(isOpen) => setCustomerSelectZIndex(isOpen ? 9999999 : 10)}
                          renderOption={(c) => (
                            <View style={styles.custOptionRow}>
                              <Text style={styles.custOptionName}>{c.name}</Text>
                              {c.phone ? <Text style={styles.custOptionPhone}>📞 {c.phone}</Text> : null}
                            </View>
                          )}
                        />

                        {/* DẤU TÍCH KÝ NHẬN CHO CÁC CƠ SỞ NHÓM TRƯỜNG HOÀNG */}
                        {currentCard.targetType !== 'supplier' && isTruongHoangBranch(currentCard.customer, truongHoangCustIds) && (
                          <TouchableOpacity
                            style={[
                              styles.truongHoangSignBox,
                              currentCard.isSigned ? styles.truongHoangSignBoxChecked : styles.truongHoangSignBoxUnchecked,
                            ]}
                            onPress={() => onToggleSigned?.(currentSub.id)}
                            activeOpacity={0.75}
                          >
                            <View style={[styles.truongHoangCheckbox, currentCard.isSigned && styles.truongHoangCheckboxChecked]}>
                              {currentCard.isSigned ? <Text style={styles.truongHoangCheckIcon}>✓</Text> : null}
                            </View>
                            <Text style={[styles.truongHoangSignText, currentCard.isSigned && styles.truongHoangSignTextChecked]}>
                              {currentCard.isSigned ? '✓ Đã có ký nhận' : '⚠️ Chưa có ký nhận (chạm để tích)'}
                            </Text>
                            <View style={[styles.truongHoangTag, currentCard.isSigned && styles.truongHoangTagChecked]}>
                              <Text style={[styles.truongHoangTagText, currentCard.isSigned && styles.truongHoangTagTextChecked]}>
                                {isActualTruongHoangGroup(currentCard.customer, truongHoangCustIds) ? 'Trường Hoàng' : 'Ký nhận'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        )}

                        <View style={styles.dateAndNoteRow}>
                          <View style={{ flex: 1.2 }}>
                            <Text style={styles.formFieldLabel}>
                              {currentCard.isReturn ? 'Ngày trả' : 'Ngày giao'}
                            </Text>
                            <DatePickerInput
                              value={currentCard.date}
                              onChange={(d) => updateCardField(currentSub.id, 'date', d)}
                              placeholder="DD/MM/YYYY"
                              compact={true}
                              allowFuture={true}
                              disabled={currentCard.isLoadingPrice}
                            />
                          </View>

                          <View style={{ flex: 2 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                              <Text style={styles.formFieldLabel}>Ghi chú đơn</Text>
                              <TouchableOpacity
                                style={[styles.btnToggleOrderType, currentCard.isReturn && styles.btnToggleOrderTypeReturn, currentCard.isLoadingPrice && { opacity: 0.5 }]}
                                onPress={() => toggleCardReturnType(currentSub.id)}
                                disabled={currentCard.isLoadingPrice}
                                activeOpacity={0.8}
                              >
                                <Text style={[styles.btnToggleOrderTypeText, currentCard.isReturn && styles.btnToggleOrderTypeTextReturn]}>
                                  {currentCard.isReturn ? '↩️ Trả hàng' : '🥩 Xuất hàng'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                            <TextInput
                              style={[styles.textInputCompact, currentCard.isLoadingPrice && { backgroundColor: '#F1F5F9', opacity: 0.7 }]}
                              value={currentCard.note}
                              onChangeText={(txt) => updateCardField(currentSub.id, 'note', txt)}
                              editable={!currentCard.isLoadingPrice}
                              placeholder="Ghi chú đơn hàng..."
                              placeholderTextColor="#94A3B8"
                            />
                          </View>
                        </View>
                      </>
                    )}
                  </View>

                  {/* 2. CHỌN CHẾ ĐỘ: NHẬP NHANH (TIỀN HÀNG) HOẶC CHI TIẾT (MÓN THỊT) */}
                  <View style={styles.orderModeToggleBar}>
                    <TouchableOpacity
                      style={[styles.orderModeTabBtn, isQuickMode && styles.orderModeTabBtnActive]}
                      onPress={() => toggleOrderMode && toggleOrderMode(currentSub.id)}
                      disabled={currentCard.isLoadingPrice}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.orderModeTabText, isQuickMode && styles.orderModeTabTextActive]}>
                        {currentCard.isReturn ? '⚡ Trả nhanh (theo tiền)' : '⚡ Nhập nhanh (Tiền hàng)'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.orderModeTabBtn, !isQuickMode && styles.orderModeTabBtnActive]}
                      onPress={() => toggleOrderMode && toggleOrderMode(currentSub.id)}
                      disabled={currentCard.isLoadingPrice}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.orderModeTabText, !isQuickMode && styles.orderModeTabTextActive]}>
                        {currentCard.isReturn ? `↩️ Trả chi tiết (${currentCard.items?.length || 0} món)` : `🥩 Nhập chi tiết (${currentCard.items?.length || 0} món)`}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {isQuickMode ? (
                    <View style={styles.quickDebtCard}>
                      <View style={styles.quickDebtAmountBox}>
                        <Text style={styles.quickDebtLabel}>SỐ TIỀN CÔNG NỢ (VND) *</Text>
                        <MoneyInput
                          style={styles.quickDebtMoneyContainer}
                          inputStyle={styles.quickDebtMoneyInput}
                          value={currentCard.quickAmount}
                          disabled={currentCard.isLoadingPrice}
                          onChangeValue={(val) => {
                            updateQuickAmount && updateQuickAmount(currentSub.id, val > 0 ? String(val) : '');
                          }}
                          placeholder="0"
                          textAlign="center"
                        />
                      </View>

                      {/* Các khoản tiền thành phần cộng lại */}
                      <View style={styles.quickSubAmountsContainer}>
                        <View style={styles.quickSubAmountsHeader}>
                          <Text style={styles.quickSubAmountsTitle}>
                            🧾 Các khoản tiền cộng gộp ({(currentCard.quickSubAmounts || []).length}):
                          </Text>
                          <TouchableOpacity
                            style={styles.btnAddSubAmount}
                            onPress={() => addQuickSubAmount && addQuickSubAmount(currentSub.id)}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.btnAddSubAmountText}>+ Thêm khoản</Text>
                          </TouchableOpacity>
                        </View>

                        {(currentCard.quickSubAmounts || []).length > 0 ? (
                          <View style={styles.quickSubChipsWrap}>
                            {(currentCard.quickSubAmounts || []).map((subAmt, sIdx) => (
                              <View key={sIdx} style={styles.quickSubChip}>
                                <MoneyInput
                                  style={styles.subAmountMoneyContainer}
                                  inputStyle={styles.subAmountMoneyInput}
                                  value={subAmt}
                                  disabled={currentCard.isLoadingPrice}
                                  onChangeValue={(val) => {
                                    updateQuickSubAmount && updateQuickSubAmount(currentSub.id, sIdx, val > 0 ? val : 0);
                                  }}
                                  placeholder="Số tiền"
                                  textAlign="right"
                                />
                                <Text style={styles.subAmountCurrency}>đ</Text>
                                <TouchableOpacity
                                  style={styles.btnRemoveSubAmount}
                                  onPress={() => removeQuickSubAmount && removeQuickSubAmount(currentSub.id, sIdx)}
                                  activeOpacity={0.7}
                                >
                                  <Text style={styles.btnRemoveSubAmountText}>✕</Text>
                                </TouchableOpacity>
                              </View>
                            ))}
                          </View>
                        ) : (
                          <Text style={styles.quickSubAmountsEmptyHint}>
                            💡 Bạn có thể nhập trực tiếp tổng tiền ở trên hoặc bấm "+ Thêm khoản" để cộng dồn các khoản tiền nhỏ.
                          </Text>
                        )}
                      </View>
                    </View>
                  ) : (
                    /* 2. DANH SÁCH MÓN THỊT CHI TIẾT */
                    <View style={[styles.formSectionBox, { zIndex: activeMeatItemIdx !== null ? 9999999 : 5 }]}>
                      <View style={styles.itemsHeaderRow}>
                        <Text style={styles.itemsSectionTitle}>
                          DANH SÁCH MÓN THỊT ({currentCard.items?.length || 0})
                        </Text>
                        <TouchableOpacity
                          style={[styles.btnAddItemBtn, currentCard.isLoadingPrice && { opacity: 0.5 }]}
                          onPress={() => addCardItem(currentSub.id)}
                          disabled={currentCard.isLoadingPrice}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.btnAddItemText}>+ Thêm món</Text>
                        </TouchableOpacity>
                      </View>

                      {/* Tiêu đề các cột (chỉ hiển thị dạng bảng ngang 4 cột trên PC/Tablet) */}
                      {!isMobile && (
                        <View style={styles.tableHeaderRow}>
                          <Text style={[styles.tableHeadCell, { flex: 3.2 }]}>Tên món thịt</Text>
                          <Text style={[styles.tableHeadCell, { flex: 1.2, textAlign: 'center' }]}>Số kg</Text>
                          <Text style={[styles.tableHeadCell, { flex: 1.5, textAlign: 'right' }]}>Đơn giá (đ)</Text>
                          <Text style={[styles.tableHeadCell, { flex: 1.8, textAlign: 'right' }]}>Thành tiền (đ)</Text>
                          <View style={{ width: 28 }} />
                        </View>
                      )}

                      {/* Danh sách từng dòng món thịt */}
                      {(currentCard.items || []).map((item, itemIdx) => {
                        const meatSelectNode = (
                          <CustomSelect
                            key={`meat-select-${currentSub.id}-${item.id || itemIdx}`}
                            value={item.selectedProduct}
                            placeholder="Tên thịt..."
                            options={
                              currentCard.targetType === 'supplier'
                                ? ((currentCard.supplier?.id && supProductsMap[currentCard.supplier.id]) || products)
                                : ((currentCard.customer?.id && custProductsMap[currentCard.customer.id]) || products)
                            }
                            disabled={currentCard.isLoadingPrice}
                            zIndex={100000000}
                            onOpenChange={(isOpen) => {
                              setActiveMeatItemIdx(isOpen ? itemIdx : null);
                              if (isOpen) {
                                if (currentCard.targetType === 'supplier' && currentCard.supplier?.id && !supProductsMap[currentCard.supplier.id]) {
                                  fetchProductsForSupplier && fetchProductsForSupplier(currentCard.supplier.id);
                                } else if (currentCard.targetType !== 'supplier' && currentCard.customer?.id && !custProductsMap[currentCard.customer.id]) {
                                  fetchProductsForCustomer && fetchProductsForCustomer(currentCard.customer.id);
                                }
                              }
                            }}
                            onSelect={(p) => selectProductForCardItem(currentSub.id, itemIdx, p)}
                            onInputChange={(txt) => updateCardItem(currentSub.id, itemIdx, 'rawName', txt)}
                            renderSelected={(p) => p?.name || item.rawName || ''}
                            renderOption={(p) => {
                              const isCustom = Boolean(p.hasCustomPrice || (p.customPrice !== undefined && p.customPrice !== null));
                              const effectivePrice = isCustom ? p.customPrice : (p.baseDefaultPrice ?? p.defaultPrice);
                              return (
                                <View style={styles.productOptionRow}>
                                  <Text style={styles.productOptionName}>{p.name}</Text>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    {isCustom && (
                                      <View style={styles.customPriceBadge}>
                                        <Text style={styles.customPriceBadgeText}>Giá riêng</Text>
                                      </View>
                                    )}
                                    <Text style={[styles.productOptionPrice, isCustom && styles.productOptionCustomPrice]}>
                                      {formatCurrency(effectivePrice)}/{p.unit}
                                    </Text>
                                  </View>
                                </View>
                              );
                            }}
                          />
                        );

                        const qtyInputNode = (
                          <TextInput
                            style={[styles.compactInputCell, currentCard.isLoadingPrice && { backgroundColor: '#F1F5F9', opacity: 0.7 }]}
                            value={item.quantity}
                            onChangeText={(val) => updateCardItem(currentSub.id, itemIdx, 'quantity', val.replace(',', '.'))}
                            editable={!currentCard.isLoadingPrice}
                            placeholder={isMobile ? '0' : 'Số kg'}
                            placeholderTextColor="#94A3B8"
                            keyboardType="decimal-pad"
                            inputMode="decimal"
                          />
                        );

                        const priceInputNode = (
                          <MoneyInput
                            style={styles.tableMoneyContainer}
                            inputStyle={styles.tableMoneyInput}
                            value={item.price}
                            disabled={currentCard.isLoadingPrice}
                            onChangeValue={(val) => {
                              const priceNum = val > 0 ? val : 0;
                              updateCardItem(currentSub.id, itemIdx, 'price', priceNum > 0 ? String(priceNum) : '');
                            }}
                            placeholder="Đơn giá"
                            textAlign="right"
                          />
                        );

                        const amountInputNode = (
                          <MoneyInput
                            style={styles.tableMoneyContainer}
                            inputStyle={styles.tableMoneyInputAmount}
                            value={item.amount}
                            disabled={currentCard.isLoadingPrice}
                            onChangeValue={(val) => {
                              const amtNum = val > 0 ? val : 0;
                              updateCardItem(currentSub.id, itemIdx, 'amount', amtNum > 0 ? String(amtNum) : '');
                            }}
                            placeholder="Thành tiền"
                            textAlign="right"
                          />
                        );

                        const deleteBtnNode = (
                          <TouchableOpacity
                            style={[styles.btnRowDelete, currentCard.isLoadingPrice && { opacity: 0.4 }]}
                            onPress={() => removeCardItem(currentSub.id, itemIdx)}
                            disabled={currentCard.isLoadingPrice}
                            activeOpacity={0.7}
                          >
                            <Text style={{ color: '#EF4444', fontWeight: 'bold', fontSize: 16 }}>✕</Text>
                          </TouchableOpacity>
                        );

                        // Bố cục Mobile-First 2 tầng gọn gàng để không bao giờ bị cắt chữ Số kg / Đơn giá / Thành tiền
                        if (isMobile) {
                          return (
                            <View
                              key={item.id || itemIdx}
                              style={[
                                styles.mobileItemRow,
                                { zIndex: activeMeatItemIdx === itemIdx ? 9999999 : (100 - itemIdx) },
                              ]}
                            >
                              {/* Dòng 1: Chọn món thịt rộng hết chiều ngang + nút xóa */}
                              <View style={[styles.mobileItemTopLine, { zIndex: activeMeatItemIdx === itemIdx ? 9999999 : 2 }]}>
                                <View style={{ flex: 1, zIndex: activeMeatItemIdx === itemIdx ? 9999999 : 2 }}>
                                  {meatSelectNode}
                                </View>
                                {deleteBtnNode}
                              </View>

                              {/* Dòng 2: 3 ô Số kg | Đơn giá | Thành tiền chia tỷ lệ thoáng mắt */}
                              <View style={styles.mobileItemNumbersLine}>
                                <View style={{ flex: 0.85 }}>
                                  <Text style={[styles.mobileFieldLabel, { textAlign: 'center' }]}>Số kg</Text>
                                  {qtyInputNode}
                                </View>
                                <View style={{ flex: 1.15 }}>
                                  <Text style={[styles.mobileFieldLabel, { textAlign: 'right' }]}>Đơn giá (đ)</Text>
                                  {priceInputNode}
                                </View>
                                <View style={{ flex: 1.3 }}>
                                  <Text style={[styles.mobileFieldLabel, { textAlign: 'right' }]}>Thành tiền (đ)</Text>
                                  {amountInputNode}
                                </View>
                              </View>
                            </View>
                          );
                        }

                        // Bố cục bảng ngang 4 cột trên PC / Tablet
                        return (
                          <View
                            key={item.id || itemIdx}
                            style={[
                              styles.tableDataRow,
                              { zIndex: activeMeatItemIdx === itemIdx ? 9999999 : (100 - itemIdx) },
                            ]}
                          >
                            {/* Chọn món thịt */}
                            <View style={{ flex: 3.2, zIndex: activeMeatItemIdx === itemIdx ? 9999999 : 1 }}>
                              {meatSelectNode}
                            </View>

                            {/* Số kg */}
                            <View style={{ flex: 1.2 }}>{qtyInputNode}</View>

                            {/* Đơn giá */}
                            <View style={{ flex: 1.5 }}>{priceInputNode}</View>

                            {/* Thành tiền */}
                            <View style={{ flex: 1.8 }}>{amountInputNode}</View>

                            {/* Nút xóa dòng */}
                            {deleteBtnNode}
                          </View>
                        );
                      })}

                      {/* Lưu ý nếu khách hàng lấy loại thịt chưa có giá riêng (đang dùng giá chung) */}
                      {missingCustomPriceNames.length > 0 && (
                        <View
                          style={{
                            marginTop: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: 8,
                            backgroundColor: '#FFFBEB',
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                          }}
                        >
                          <Text style={{ fontSize: 12, color: '#B45309', fontWeight: '600', lineHeight: 17 }}>
                            ⚠️ Lưu ý: Khách &quot;{currentCard.customer?.name}&quot; chưa có giá riêng cho{' '}
                            {missingCustomPriceNames.length === 1
                              ? `món "${missingCustomPriceNames[0]}"`
                              : `các món: ${missingCustomPriceNames.join(', ')}`}{' '}
                            (đang áp dụng giá chung).
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </ScrollView>

                {/* ═══ FOOTER CỘT PHẢI: TỔNG TIỀN VÀ NÚT NHẬP CÔNG NỢ ═══ */}
                <View style={[styles.formFooterWrap, (customerSelectZIndex > 10 || activeMeatItemIdx !== null) && { zIndex: 0 }]}>
                  <View style={styles.totalMoneyBox}>
                    <Text
                      style={[
                        styles.totalMoneyLabel,
                        currentCard.targetType === 'supplier' && { color: '#4F46E5' },
                        currentCard.targetType !== 'supplier' && currentCard.isReturn && { color: '#EA580C' },
                      ]}
                    >
                      {currentCard.targetType === 'supplier' ? 'TỔNG TIỀN NHẬP:' : currentCard.isReturn ? 'TIỀN TRẢ LẠI:' : 'TỔNG CỘNG:'}
                    </Text>
                    <Text
                      style={[
                        styles.totalMoneyValue,
                        currentCard.targetType === 'supplier' && { color: '#4F46E5' },
                        currentCard.targetType !== 'supplier' && currentCard.isReturn && { color: '#F97316' },
                      ]}
                    >
                      {currentCard.targetType !== 'supplier' && currentCard.isReturn
                        ? `-${formatCurrency(cardTotal)} đ`
                        : `${formatCurrency(cardTotal)} đ`}
                    </Text>
                  </View>

                  <View style={styles.actionButtonsWrap}>
                    <TouchableOpacity
                      style={styles.btnSkipAction}
                      onPress={() => handleRejectAndAutoNext(currentSub.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.btnSkipActionText}>🗑️ Bỏ qua</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.btnSaveAction,
                        currentCard.targetType === 'supplier' && styles.btnSaveActionSupplier,
                        currentCard.targetType !== 'supplier' && currentCard.isReturn && styles.btnSaveActionReturn,
                        isApproved && styles.btnSaveActionApproved,
                        (currentCard.isSaving || currentCard.isLoadingPrice) && { opacity: 0.7 },
                      ]}
                      onPress={() => handleSaveAndAutoNext(currentSub.id)}
                      disabled={currentCard.isSaving || currentCard.isLoadingPrice}
                      activeOpacity={0.85}
                    >
                      {currentCard.isSaving || currentCard.isLoadingPrice ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Text style={styles.btnSaveActionText}>
                          {isApproved
                            ? '🔄 CẬP NHẬT LẠI'
                            : currentCard.targetType === 'supplier'
                            ? '📦 NHẬP HÀNG NCC'
                            : currentCard.isReturn
                            ? '↩️ TRẢ HÀNG (TRỪ NỢ)'
                            : '💾 NHẬP CÔNG NỢ'}
                        </Text>
                      )}
                    </TouchableOpacity>

                    {/* Khi đơn đã lưu (isApproved): Nút chuyển nhanh sang đơn kế tiếp để người dùng bấm khi đã xem xong đơn cũ */}
                    {isApproved && currentIndex < submissions.length - 1 && (
                      <TouchableOpacity
                        style={[styles.btnSaveAction, { backgroundColor: '#059669' }]}
                        onPress={handleNext}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.btnSaveActionText} numberOfLines={1}>ĐƠN TIẾP ▶</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  partnerTypeTabWrap: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 3,
    marginBottom: 10,
    gap: 4,
  },
  partnerTypeTabWrapMobile: {
    padding: 2,
    marginBottom: 6,
    borderRadius: 8,
    gap: 3,
  },
  partnerTypeTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partnerTypeTabBtnMobile: {
    paddingVertical: 5,
    borderRadius: 6,
  },
  partnerTypeTabBtnActiveCust: {
    backgroundColor: '#0284C7',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  partnerTypeTabBtnActiveSup: {
    backgroundColor: '#4F46E5',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  partnerTypeTabBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  partnerTypeTabBtnTextMobile: {
    fontSize: 11.5,
  },
  partnerTypeTabBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
    zIndex: 9999999,
    elevation: 9999999,
  },
  mainDialogContainer: {
    width: '96%',
    maxWidth: 1440,
    height: '94%',
    maxHeight: 960,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    zIndex: 9999999,
    elevation: 9999999,
    ...SHADOWS.card,
  },
  mainDialogContainerMobile: {
    width: '100%',
    height: '98%',
    borderRadius: 12,
  },

  // 1. Header điều hướng
  topNavigationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  topNavigationHeaderMobile: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  headerNavBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  headerNavBtnDisabled: {
    opacity: 0.25,
    backgroundColor: '#1E293B',
    ...(Platform.OS === 'web' ? { cursor: 'default' } : {}),
  },
  headerNavBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: 'bold',
  },
  headerNavBtnTextDisabled: {
    color: '#64748B',
  },
  floatingNavBtn: {
    position: 'absolute',
    top: '50%',
    transform: [{ translateY: -22 }],
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#475569',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  floatingNavBtnMobile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 0,
    paddingVertical: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  floatingNavBtnLeft: {
    left: 8,
  },
  floatingNavBtnRight: {
    right: 8,
  },
  floatingNavBtnDisabled: {
    opacity: 0.2,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    borderColor: 'rgba(71, 85, 105, 0.2)',
    ...(Platform.OS === 'web' ? { cursor: 'default' } : {}),
  },
  floatingNavBtnText: {
    color: '#38BDF8',
    fontWeight: 'bold',
    fontSize: 13,
    letterSpacing: 0.5,
  },
  floatingNavBtnTextMobile: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  floatingNavBtnTextDisabled: {
    color: '#64748B',
  },
  navCenterInfoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCardIndexTitle: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 15,
    letterSpacing: 0.5,
  },
  navCardIndexTitleMobile: {
    fontSize: 13,
  },
  navCounterSubtitle: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  badgeStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgePending: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
  },
  badgeApproved: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
  },
  badgeStatusText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  badgeTextPending: {
    color: '#F59E0B',
  },
  badgeTextApproved: {
    color: '#10B981',
  },
  btnCloseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCloseText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  btnHeaderZalo: {
    backgroundColor: '#0068FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
    height: 30,
  },
  btnHeaderZaloMobile: {
    height: 26,
    minWidth: 54,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  btnHeaderZaloText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12,
  },

  // Tab Mobile
  mobileTabRow: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    padding: 4,
  },
  mobileTabBtn: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 6,
  },
  mobileTabBtnActive: {
    backgroundColor: '#0EA5E9',
  },
  mobileTabBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  mobileTabBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },

  // 2. Nội dung chính Split-View
  splitBodyWrap: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  splitBodyWrapMobile: {
    flexDirection: 'column',
  },

  // Cột trái: Viewer
  viewerCol: {
    flex: 1.15,
    backgroundColor: '#0F172A',
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    position: 'relative',
  },
  viewerToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#1E293B',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    zIndex: 10,
  },
  viewerToolbarMobile: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    gap: 6,
  },
  zoomButtonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  toolBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#1E293B',
  },
  toolBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  toolScaleText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: 'bold',
    paddingHorizontal: 8,
  },
  toolActionBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  toolActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  imageCanvasWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 10,
  },
  imageCanvasWrapMobile: {
    padding: 2,
  },
  viewerMainImage: {
    width: '100%',
    height: '100%',
  },
  viewerTipText: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    paddingVertical: 5,
    backgroundColor: '#0F172A',
  },

  // Cột phải: Form nhập nợ
  formCol: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  formScrollContent: {
    padding: 14,
    paddingBottom: 24,
  },
  alertBannerWrap: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  alertBannerText: {
    color: '#92400E',
    fontSize: 12,
    fontWeight: '500',
  },
  cardLoadingPriceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
  },
  cardLoadingPriceText: {
    color: '#0369A1',
    fontSize: 12.5,
    fontWeight: '600',
  },
  formSectionBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
  },
  formSectionBoxMobile: {
    padding: 8,
    marginBottom: 8,
    borderRadius: 8,
  },
  formFieldLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 4,
  },
  dateAndNoteRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
    alignItems: 'flex-start',
  },
  textInputCompact: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#1E293B',
  },
  btnToggleOrderType: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  btnToggleOrderTypeReturn: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FB923C',
  },
  btnToggleOrderTypeText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: 'bold',
  },
  btnToggleOrderTypeTextReturn: {
    color: '#C2410C',
  },

  // Danh sách món thịt
  itemsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  itemsSectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  btnAddItemBtn: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  btnAddItemText: {
    color: '#16A34A',
    fontWeight: 'bold',
    fontSize: 12,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    paddingVertical: 4,
    paddingHorizontal: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 6,
    marginBottom: 6,
  },
  tableHeadCell: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#475569',
  },
  tableDataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  // Bố cục 2 dòng gọn gàng trên màn hình điện thoại để không cắt chữ đơn giá / thành tiền
  mobileItemRow: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    marginBottom: 7,
  },
  mobileItemTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  mobileItemNumbersLine: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  mobileFieldLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 2,
  },
  compactInputCell: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 6,
    fontSize: 13,
    color: '#0F172A',
    textAlign: 'center',
  },
  tableMoneyContainer: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  tableMoneyInput: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '500',
  },
  tableMoneyInputAmount: {
    fontSize: 13,
    color: '#059669',
    fontWeight: 'bold',
  },
  btnRowDelete: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEE2E2',
    borderRadius: 13,
  },

  // Dropdown option styles
  custOptionRow: {
    paddingVertical: 6,
  },
  custOptionName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  custOptionPhone: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  productOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5,
  },
  productOptionName: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '500',
  },
  productOptionPrice: {
    fontSize: 12,
    color: '#64748B',
  },
  productOptionCustomPrice: {
    color: '#059669',
    fontWeight: 'bold',
  },
  customPriceBadge: {
    backgroundColor: '#DCFCE7',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  customPriceBadgeText: {
    color: '#15803D',
    fontSize: 10,
    fontWeight: 'bold',
  },

  // Footer cột phải (tự xuống dòng gọn gàng khi hiển thị đủ 3 nút trên màn hình hẹp để không bị cắt tràn mép phải)
  formFooterWrap: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    rowGap: 8,
    columnGap: 8,
  },
  totalMoneyBox: {
    flexDirection: 'column',
    flexShrink: 0,
  },
  totalMoneyLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#64748B',
  },
  totalMoneyValue: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#059669',
  },
  actionButtonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    gap: 6,
  },
  btnSkipAction: {
    paddingHorizontal: 9,
    paddingVertical: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  btnSkipActionText: {
    color: '#64748B',
    fontWeight: 'bold',
    fontSize: 12,
  },
  btnZaloAction: {
    backgroundColor: '#0068FF',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
  },
  btnZaloActionText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12.5,
  },
  btnSaveAction: {
    backgroundColor: '#10B981',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
  },
  btnSaveActionReturn: {
    backgroundColor: '#F97316',
  },
  btnSaveActionSupplier: {
    backgroundColor: '#4F46E5',
  },
  btnSaveActionApproved: {
    backgroundColor: '#64748B',
  },
  btnSaveActionText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
    letterSpacing: 0.2,
  },
  orderModeToggleBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 12,
  },
  orderModeTabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  orderModeTabBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  orderModeTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  orderModeTabTextActive: {
    color: '#0F172A',
    fontWeight: 'bold',
  },
  quickDebtCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
  },
  quickDebtAmountBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#10B981',
    alignItems: 'center',
    marginBottom: 12,
  },
  quickDebtLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#047857',
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  quickDebtMoneyContainer: {
    width: '100%',
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingVertical: 0,
  },
  quickDebtMoneyInput: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#059669',
    textAlign: 'center',
  },
  quickSubAmountsContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickSubAmountsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  quickSubAmountsTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  btnAddSubAmount: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  btnAddSubAmountText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2563EB',
  },
  quickSubChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickSubChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 120,
  },
  subAmountMoneyContainer: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
    flex: 1,
  },
  subAmountMoneyInput: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  subAmountCurrency: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#64748B',
    marginLeft: 2,
    marginRight: 6,
  },
  btnRemoveSubAmount: {
    padding: 2,
  },
  btnRemoveSubAmountText: {
    color: '#EF4444',
    fontWeight: 'bold',
    fontSize: 13,
  },
  quickSubAmountsEmptyHint: {
    fontSize: 12,
    color: '#64748B',
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  // Style cho tính năng Dấu tích Ký nhận (Nhóm Trường Hoàng)
  truongHoangSignBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    marginTop: 6,
    borderWidth: 1,
    gap: 8,
  },
  truongHoangSignBoxChecked: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  truongHoangSignBoxUnchecked: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
  },
  truongHoangCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#D97706',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  truongHoangCheckboxChecked: {
    borderColor: '#10B981',
    backgroundColor: '#10B981',
  },
  truongHoangCheckIcon: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
    lineHeight: 15,
  },
  truongHoangSignText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B45309',
    flex: 1,
  },
  truongHoangSignTextChecked: {
    color: '#047857',
    fontWeight: '700',
  },
  truongHoangTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#FEF3C7',
  },
  truongHoangTagChecked: {
    backgroundColor: '#D1FAE5',
  },
  truongHoangTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B45309',
  },
  truongHoangTagTextChecked: {
    color: '#047857',
  },
});

export default StaffSubmissionDetailModal;
