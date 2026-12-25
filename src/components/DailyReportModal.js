// meat-management-fe/src/components/DailyReportModal.js
import React, { useState, useEffect, forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Platform,
  TextInput,
} from 'react-native';
import { api } from '../api/client';
import { COLORS, FONTS, SHADOWS } from '../theme';
import SmoothModal from './SmoothModal';
import DatePickerInput from './DatePickerInput';
import PopupModal from './PopupModal';
import ExportDailyReportModal from './ExportDailyReportModal';
import InvoiceImageViewerModal from './InvoiceImageViewerModal';
import InvoiceImageUploadModal from './InvoiceImageUploadModal';
import DailyBundlePreviewModal from './DailyBundlePreviewModal';
import { showGlobalToast } from '../store/toastStore';
import { matchSearch } from '../utils/searchHelper';
import { downloadOrShareImage } from '../utils/imageShareHelper';
import {
  exportDailyReportBundle,
  generateDuplicateDebtsImage,
  DUPLICATE_COLOR_PALETTES,
} from '../utils/dailyBundleExportHelper';
import { getLunarDateString } from '../utils/lunarCalendar';
import { cleanDisplayNote, stripDirectSupplierPrefix } from '../utils/cleanNote';
import { noteIndicatesReturn } from '../utils/debtAllocationHelper';

const DailyReportModal = forwardRef(({ onRefresh, onExportDebt, onEditTransaction, onEditPayment }, ref) => {
  const popupModalRef = useRef(null);
  const exportDailyReportModalRef = useRef(null);
  const invoiceImageViewerModalRef = useRef(null);
  const invoiceImageUploadModalRef = useRef(null);
  const dailyBundlePreviewModalRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState(''); // Định dạng DD/MM/YYYY
  const [selectedMonth, setSelectedMonth] = useState(''); // Định dạng MM/YYYY
  const [activeReportTab, setActiveReportTab] = useState('day'); // 'day' hoặc 'month'
  const [rawTransactions, setRawTransactions] = useState([]);
  const [rawPayments, setRawPayments] = useState([]);
  const [rawCustomers, setRawCustomers] = useState([]);
  const [error, setError] = useState('');
  // Bộ lọc loại giao dịch đang chọn: 'all' (tất cả), 'debt' (nợ phát sinh), 'payment' (tiền đã thu)
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [showMeatSummary, setShowMeatSummary] = useState(false);
  const [bundleExporting, setBundleExporting] = useState(false);
  // Danh sách các ID đơn nợ trùng được chọn để xóa hàng loạt
  const [selectedDuplicateDebtIds, setSelectedDuplicateDebtIds] = useState(new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  // Trạng thái mở rộng các đợt thu nợ gộp nhiều ngày
  const [expandedPaymentBatchIds, setExpandedPaymentBatchIds] = useState({});

  // Tự động dọn dẹp các lựa chọn khi chuyển tab hoặc bộ lọc
  useEffect(() => {
    if (activeFilter !== 'duplicate' || activeReportTab !== 'day') {
      setSelectedDuplicateDebtIds(new Set());
    }
  }, [activeFilter, activeReportTab]);

  // 1. Phơi bày hàm open/close ra bên ngoài (hỗ trợ truyền date, month và filter khi mở)
  useImperativeHandle(ref, () => ({
    open: (options = {}) => {
      const today = new Date();
      const dd = String(today.getDate()).padStart(2, '0');
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const yyyy = today.getFullYear();
      const todayStr = `${dd}/${mm}/${yyyy}`;
      const thisMonthStr = `${mm}/${yyyy}`;

      let targetDate = todayStr;
      let targetMonth = thisMonthStr;
      let targetFilter = 'all';

      if (typeof options === 'string') {
        targetFilter = options;
      } else if (options && typeof options === 'object') {
        if (options.date) {
          targetDate = options.date;
          const parts = targetDate.split('/');
          if (parts.length === 3) {
            targetMonth = `${parts[1]}/${parts[2]}`;
          }
        }
        if (options.month) {
          targetMonth = options.month;
        }
        if (options.filter) {
          targetFilter = options.filter;
        }
      }

      setSelectedDate(targetDate);
      setSelectedMonth(targetMonth);
      setActiveReportTab('day');
      setVisible(true);
      setError('');
      // Áp dụng bộ lọc chỉ định (ví dụ: 'duplicate' khi người dùng bấm xem nợ trùng)
      setActiveFilter(targetFilter);
      setSearchText('');
      fetchReportData(targetDate, targetMonth, 'day');
    },
    close: () => {
      setVisible(false);
    },
    refetch: () => {
      fetchReportData();
    },
  }));

  // Định dạng hiển thị tiền VNĐ
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND'
    }).format(amount).replace('₫', 'đ');
  };

  const formatShortAmount = (val) => {
    const num = parseFloat(val) || 0;
    if (Math.abs(num) >= 1000000000) {
      return `${(num / 1000000000).toFixed(1).replace('.0', '')}Tỷ`;
    }
    if (Math.abs(num) >= 1000000) {
      return `${(num / 1000000).toFixed(1).replace('.0', '')}Tr`;
    }
    if (Math.abs(num) >= 1000) {
      return `${(num / 1000).toFixed(0)}k`;
    }
    return `${num}`;
  };

  // Helper chuyển đổi chuỗi ngày ISO sang dạng khóa "DD/MM/YYYY" để so sánh
  const toDateKey = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const dd = d.getDate().toString().padStart(2, '0');
    const mm = (d.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  // Helper kiểm tra xem ngày có thuộc tháng mục tiêu không
  const isDateInMonth = (dateStr, targetMonthYear) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return false;
    const mm = (d.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${mm}/${yyyy}` === targetMonthYear;
  };

  // Helper kiểm tra xem khoản thanh toán có thuộc ngày được chọn hay không (chuẩn hóa theo ngày thanh toán paidAt)
  const isPaymentOnDate = (p, targetDate) => {
    if (!p || !targetDate) return false;
    const paymentDate = p.paidAt || p.createdAt;
    return toDateKey(paymentDate) === targetDate;
  };

  // Helper kiểm tra xem khoản thanh toán có thuộc tháng được chọn hay không
  const isPaymentInMonth = (p, targetMonth) => {
    if (!p || !targetMonth) return false;
    const paymentDate = p.paidAt || p.createdAt;
    if (isDateInMonth(paymentDate, targetMonth)) return true;
    const targetM = getPaymentTargetMonth(p);
    if (targetM === targetMonth) return true;
    return false;
  };

  // Helper in đậm phần số cân (VD: 6.6kg, 14.2kg, 20kg...) để chủ buôn đối soát nhanh
  const renderDetailsWithBoldWeight = (text) => {
    if (!text || typeof text !== 'string') return text;
    const parts = text.split(/(\d+(?:[.,]\d+)?\s*kg)/gi);
    if (parts.length === 1) return text;
    return parts.map((part, idx) =>
      /^\d+(?:[.,]\d+)?\s*kg$/i.test(part) ? (
        <Text key={idx} style={{ fontWeight: '800', color: '#0F172A' }}>
          {part}
        </Text>
      ) : (
        part
      )
    );
  };

  // Chuẩn hóa hiển thị ghi chú đơn trả/nhập hàng (kể cả dữ liệu cũ "[Trả lại hàng] 2.7kg Bắp bò (675.000) - NHẬP HÀNG" -> "[NHẬP] 2.7kg Bắp bò x 250")
  const formatReturnOrImportDisplayNote = (rawNote) => {
    const trimNote = (rawNote || '').trim();
    if (trimNote.startsWith('[NHẬP]') || trimNote.startsWith('[TRẢ]')) {
      return trimNote;
    }
    if (trimNote === '[Trả hàng nhanh] Trừ tiền công nợ đơn trong ngày' || trimNote === 'Trả hàng' || trimNote === 'Trả lại hàng') {
      return '[TRẢ] Trả lại hàng';
    }
    const isImport = /nhập hàng|nhap hang|nhập thịt|nhap thit|\[nhập\]/i.test(trimNote);
    const tag = isImport ? '[NHẬP]' : '[TRẢ]';
    let body = trimNote
      .replace(/^\[(Trả lại hàng|Trả hàng nhanh|Trả hàng|Nhập hàng)\]\s*/i, '')
      .replace(/\s*[-–—]+\s*(?:NHẬP HÀNG|NHAP HANG)\s*$/i, '')
      .trim();

    if (!body) return `${tag} Trả lại hàng`;

    // Chuyển từng phần "<qty>kg <tên> (<thành tiền>)" sang "<qty>kg <tên> x <đơn giá nghìn>"
    let extraSuffix = '';
    const lastParen = body.lastIndexOf(')');
    if (lastParen !== -1) {
      const afterParen = body.substring(lastParen + 1).trim();
      if (afterParen.startsWith('-')) {
        extraSuffix = ` ${afterParen}`;
        body = body.substring(0, lastParen + 1).trim();
      }
    }

    const formattedItems = body
      .split(/,\s*(?=[a-zA-Z\d\u00C0-\u1EF9])/)
      .map((part) => {
        const m = part.trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:kg|kilo)?\s+(.+?)\s*\(\s*([\d.,]+)[\s\u00a0]*[đ₫kKVND]?\s*\)$/i);
        if (!m) return part.trim();
        const qtyStr = m[1];
        const qty = parseFloat(qtyStr.replace(',', '.'));
        const name = m[2].trim();
        const amt = parseFloat(m[3].replace(/\./g, '').replace(/,/g, ''));
        if (qty > 0 && amt > 0) {
          const unitPrice = Math.round(amt / qty);
          const shortPrice = unitPrice >= 1000 && unitPrice % 1000 === 0
            ? String(unitPrice / 1000)
            : new Intl.NumberFormat('vi-VN').format(unitPrice);
          return `${qtyStr}kg ${name} x ${shortPrice}`;
        }
        return part.trim();
      })
      .join(', ');

    return `${tag} ${formattedItems}${extraSuffix}`.trim();
  };

  const formatPaymentNote = (note, paidAt) => {
    if (!note) return '[THANH TOÁN] Thu tiền nợ';
    const cleanNote = cleanDisplayNote(note);
    if (!cleanNote) return '[THANH TOÁN] Thu tiền nợ';
    const trimNote = cleanNote.trim();
    if (
      trimNote.startsWith('[NHẬP]') ||
      trimNote.startsWith('[TRẢ]') ||
      trimNote.startsWith('[Trả lại hàng]') ||
      trimNote.startsWith('[Trả hàng nhanh]') ||
      trimNote.startsWith('[Trả hàng]') ||
      trimNote.startsWith('[Nhập hàng]') ||
      trimNote === 'Trả hàng' ||
      trimNote === 'Trả lại hàng'
    ) {
      return formatReturnOrImportDisplayNote(trimNote);
    }
    // Bỏ phần ghi chú phụ trong ngoặc đối với các khoản thanh toán tiền mặt và gắn nhãn [THANH TOÁN] rõ ràng
    const cleanedCash = trimNote.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    if (!cleanedCash) return '[THANH TOÁN] Thu tiền nợ';
    if (cleanedCash.toUpperCase().startsWith('[THANH TOÁN]')) return cleanedCash;
    return `[THANH TOÁN] ${cleanedCash}`;
  };

  // Helper xác định tháng mục tiêu của khoản thanh toán dựa trên ghi chú (hỗ trợ cả tiền tố [Chuyển thẳng NCC: ...])
  const getPaymentTargetMonth = (p) => {
    const { coreNote: trimNote } = stripDirectSupplierPrefix(p.note || '');
    const monthMatch = trimNote.match(/^Thanh toán nợ Tháng (\d{2})\/(\d{4})/i);
    const dateMatch = trimNote.match(/^Thanh toán (?:nợ\s+)?ngày (\d{1,2})\/(\d{1,2})\/(\d{4})/i);

    if (monthMatch) {
      return `${monthMatch[1]}/${monthMatch[2]}`;
    }
    if (dateMatch) {
      return `${dateMatch[2].padStart(2, '0')}/${dateMatch[3]}`;
    }
    const d = new Date(p.paidAt);
    const mm = (d.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${mm}/${yyyy}`;
  };

  // Helper kiểm tra xem một giao dịch/khoản thanh toán có phải là "Trả hàng" / "Nhập hàng" hay không
  // (chỉ xử lý hình dạng dòng báo cáo; phần nhận diện ghi chú dùng chung: noteIndicatesReturn ở debtAllocationHelper)
  const isReturnPayment = (item) => {
    if (!item) return false;
    const isDebt = item.type === 'debt';
    if (isDebt) return false;
    const note = item.note || item.rawObj?.note || '';
    const details = item.details || item.rawObj?.details || '';
    return noteIndicatesReturn(note) || noteIndicatesReturn(details);
  };

  // Helper phân loại 4 trạng thái giao dịch: 'edited' (Đã sửa) | 'return' (Trả hàng) | 'payment' (Thu nợ) | 'debt' (Đơn nợ mới)
  const getItemStatus = (item) => {
    const createdAt = item.createdAt || item.rawObj?.createdAt;
    const updatedAt = item.updatedAt || item.rawObj?.updatedAt;
    const isEdited = createdAt && updatedAt && (new Date(updatedAt).getTime() - new Date(createdAt).getTime() > 1000);
    if (isEdited) return 'edited';

    if (isReturnPayment(item)) return 'return';
    const isDebt = item.type === 'debt';
    if (isDebt) return 'debt';
    return 'payment';
  };

  // Helper lấy chuỗi thời gian tạo đơn trong ngày (bỏ chữ 'Cập nhật', chỉ để thời gian tạo)
  const formatItemTime = (item) => {
    if (!item) return '';
    const createdAt = item.createdAt || item.rawObj?.createdAt || item.time || item.rawObj?.date || item.updatedAt;

    const formatT = (dateStr) => {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      const h = String(d.getHours()).padStart(2, '0');
      const m = String(d.getMinutes()).padStart(2, '0');
      return `${h}:${m}`;
    };

    return createdAt ? formatT(createdAt) : '';
  };

  // Thứ tự ưu tiên hiển thị: 1. Đã sửa -> 2. Trả hàng -> 3. Thu nợ -> 4. Đơn nợ mới
  const STATUS_PRIORITY = {
    edited: 1,
    return: 2,
    payment: 3,
    debt: 4,
  };

  // 2. Tải giao dịch, thu tiền & khách hàng từ API theo ngày cụ thể (hoặc tháng nếu chọn tab Tháng)
  const fetchReportData = async (
    targetDate = selectedDate,
    targetMonth = selectedMonth,
    tab = activeReportTab
  ) => {
    setLoading(true);
    setError('');
    try {
      let params = {};
      if (tab === 'day' && targetDate) {
        params = { date: targetDate };
      } else if (tab === 'month' && targetMonth) {
        params = { month: targetMonth };
      }

      const [transRes, payRes, custRes] = await Promise.all([
        api.get('/transactions', { params }),
        api.get('/payments', { params }),
        api.get('/customers', { params: targetMonth ? { month: targetMonth } : undefined }),
      ]);

      setRawTransactions(transRes.data?.data || []);
      setRawPayments(payRes.data?.data || []);
      setRawCustomers(custRes.data?.data || []);
    } catch (err) {
      console.error('[DAILY REPORT FETCH ERROR]', err);
      setError('Không thể tải dữ liệu thống kê.');
    } finally {
      setLoading(false);
    }
  };

  // Xử lý khi người dùng đổi ngày trên DatePicker
  const handleDateChange = (newDateStr) => {
    setSelectedDate(newDateStr);
    // Reset bộ lọc trạng thái và tìm kiếm khi đổi ngày
    setActiveFilter('all');
    setSearchText('');
    const dateParts = newDateStr.split('/');
    let targetMonth = selectedMonth;
    if (dateParts.length === 3) {
      targetMonth = `${dateParts[1]}/${dateParts[2]}`;
      setSelectedMonth(targetMonth);
    }
    fetchReportData(newDateStr, targetMonth, 'day');
  };

  // Các hàm xử lý đổi tháng cho bộ chọn tháng
  const handlePrevMonth = () => {
    // Reset bộ lọc trạng thái và tìm kiếm khi đổi tháng
    setActiveFilter('all');
    setSearchText('');
    const [m, y] = selectedMonth.split('/').map(Number);
    let prevM = m - 1;
    let prevY = y;
    if (prevM === 0) {
      prevM = 12;
      prevY = y - 1;
    }
    const newMonth = `${String(prevM).padStart(2, '0')}/${prevY}`;
    setSelectedMonth(newMonth);
    fetchReportData(selectedDate, newMonth, 'month');
  };

  const handleNextMonth = () => {
    // Reset bộ lọc trạng thái và tìm kiếm khi đổi tháng
    setActiveFilter('all');
    setSearchText('');
    const [m, y] = selectedMonth.split('/').map(Number);
    let nextM = m + 1;
    let nextY = y;
    if (nextM === 13) {
      nextM = 1;
      nextY = y + 1;
    }
    const newMonth = `${String(nextM).padStart(2, '0')}/${nextY}`;
    setSelectedMonth(newMonth);
    fetchReportData(selectedDate, newMonth, 'month');
  };

  // Lọc danh sách giao dịch và thanh toán theo tab hiện tại
  const currentTransactions = useMemo(() => {
    if (activeReportTab === 'day') {
      return rawTransactions.filter(t => toDateKey(t.date) === selectedDate);
    } else {
      return rawTransactions.filter(t => isDateInMonth(t.date, selectedMonth));
    }
  }, [rawTransactions, activeReportTab, selectedDate, selectedMonth]);

  const currentPayments = useMemo(() => {
    if (activeReportTab === 'day') {
      return rawPayments.filter(p => isPaymentOnDate(p, selectedDate));
    } else {
      return rawPayments.filter(p => isPaymentInMonth(p, selectedMonth));
    }
  }, [rawPayments, activeReportTab, selectedDate, selectedMonth]);

  // Helper lấy lợi nhuận của 1 transaction (hỗ trợ cả đơn mới và đơn cũ)
  const getTransactionProfit = (t) => {
    if (t.totalProfit !== undefined && t.totalProfit !== null && parseFloat(t.totalProfit) > 0) {
      return parseFloat(t.totalProfit);
    }
    // Fallback tính từ items nếu đơn cũ chưa lưu totalProfit
    if (t.items && Array.isArray(t.items)) {
      return t.items.reduce((sum, it) => {
        if (it.profit !== undefined && it.profit !== null && parseFloat(it.profit) > 0) {
          return sum + parseFloat(it.profit);
        }
        const qty = parseFloat(it.quantity || 0);
        const sellPrice = parseFloat(it.price || 0);
        const itemCostNum = parseFloat(it.costPrice || 0);
        const prodCostNum = parseFloat(it.product?.costPrice || 0);
        const costPrice = itemCostNum > 0 ? itemCostNum : prodCostNum;
        const amt = it.amount !== null && it.amount !== undefined ? parseFloat(it.amount) : Math.round(qty * sellPrice);
        if (costPrice > 0) {
          return sum + (amt - (qty * costPrice));
        }
        return sum;
      }, 0);
    }
    return 0;
  };

  // Tính tổng nợ phát sinh, tổng đã thu (không tính tiền trả hàng) và tổng lợi nhuận
  const totalDebtCreated = useMemo(() => {
    return currentTransactions.reduce((sum, t) => sum + parseFloat(t.totalAmount || 0), 0);
  }, [currentTransactions]);

  const totalPaymentReceived = useMemo(() => {
    return currentPayments
      .filter(p => !isReturnPayment(p))
      .reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
  }, [currentPayments]);

  const totalReturnAmount = useMemo(() => {
    return currentPayments
      .filter(p => isReturnPayment(p))
      .reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
  }, [currentPayments]);

  const totalProfit = useMemo(() => {
    return currentTransactions.reduce((sum, t) => sum + getTransactionProfit(t), 0);
  }, [currentTransactions]);

  const profitMarginPercent = useMemo(() => {
    if (totalDebtCreated <= 0 || totalProfit <= 0) return 0;
    return Math.round((totalProfit / totalDebtCreated) * 100);
  }, [totalDebtCreated, totalProfit]);

  // Gộp chung giao dịch và thanh toán thành một dòng thời gian hiển thị (Đã sửa -> Trả hàng -> Thu nợ -> Đơn nợ mới)
  const timelineItems = useMemo(() => {
    return [
      ...currentPayments.map(p => ({
        id: p.id,
        type: 'payment',
        time: p.paidAt || p.createdAt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        customerId: p.customerId,
        rawObj: p,
        invoices: p.invoices || [],
        customerName: p.customer?.name || 'Khách ẩn danh',
        amount: parseFloat(p.amount || 0),
        note: p.note,
        details: formatPaymentNote(p.note, p.paidAt)
      })),
      ...currentTransactions.map(t => ({
        id: t.id,
        type: 'debt',
        time: t.date,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        customerId: t.customerId,
        rawObj: t,
        invoices: (t.invoices || []).filter(inv => !inv.note || !inv.note.includes('[paymentId:')),
        customerName: t.customer?.name || 'Khách ẩn danh',
        amount: parseFloat(t.totalAmount || 0),
        profit: getTransactionProfit(t),
        note: t.note,
        details: t.items?.map(item => {
          const qty = parseFloat(item.quantity);
          const name = item.product?.name || 'Thịt';
          // Nếu là ghi nợ nhanh (sản phẩm là Tiền hàng hoặc bắt đầu bằng Tiền), ưu tiên hiển thị text ghi chú đã sửa nếu có
          const isQuick = name === 'Tiền hàng' || name.toLowerCase().startsWith('tiền') || t.note === 'Ghi nợ nhanh';
          if (isQuick) {
            return (t.note && t.note !== 'Ghi nợ nhanh') ? t.note : name;
          }
          let unitPrice = item.price != null ? Math.round(parseFloat(item.price)) : 0;
          if (unitPrice <= 0 && qty > 0 && item.amount != null) {
            unitPrice = Math.round(parseFloat(item.amount) / qty);
          }
          let pricePart = '';
          if (unitPrice > 0) {
            const shortPrice = unitPrice >= 1000 && unitPrice % 1000 === 0
              ? String(unitPrice / 1000)
              : new Intl.NumberFormat('vi-VN').format(unitPrice);
            pricePart = ` x ${shortPrice}`;
          }
          return `${qty}${item.product?.unit || 'kg'} ${name}${pricePart}`;
        }).join(', ')
      }))
    ].sort((a, b) => {
      // Sắp xếp theo mức độ ưu tiên trạng thái: 1. Đã sửa -> 2. Trả hàng -> 3. Thu nợ -> 4. Đơn nợ mới
      const priorityA = STATUS_PRIORITY[getItemStatus(a)] || 99;
      const priorityB = STATUS_PRIORITY[getItemStatus(b)] || 99;
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      // Cùng nhóm thì xếp theo thời gian mới nhất lên đầu; nếu trùng giờ paidAt thì xếp theo createdAt mới nhất
      const timeDiff = new Date(b.time) - new Date(a.time);
      if (timeDiff !== 0) return timeDiff;
      return new Date(b.createdAt || b.time) - new Date(a.createdAt || a.time);
    });
  }, [currentTransactions, currentPayments]);

  // Helper lấy khóa định danh khách hàng chuẩn hóa (ưu tiên tên khách hàng để gom chính xác)
  const getCustomerKey = (item) => {
    if (!item) return 'khach_an_danh';
    const name = item.customer?.name || item.customerName || (item.customerId ? String(item.customerId) : 'khach_an_danh');
    return name.trim().toLowerCase();
  };

  // Đếm số lần phát sinh đơn nợ của từng khách hàng trong ngày được chọn
  const customerDebtCountMap = useMemo(() => {
    const counts = {};
    currentTransactions.forEach(t => {
      const key = getCustomerKey(t);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [currentTransactions]);

  // Helper kiểm tra xem một giao dịch nợ có phải là đơn nợ trùng không (khách có >= 2 đơn nợ trong ngày)
  const isItemDuplicateDebt = (item) => {
    if (!item || item.type !== 'debt') return false;
    const key = getCustomerKey(item);
    return (customerDebtCountMap[key] || 0) >= 2;
  };

  // Helper lấy số lượng đơn nợ của khách hàng của đơn này trong ngày
  const getItemDebtCount = (item) => {
    if (!item || item.type !== 'debt') return 0;
    const key = getCustomerKey(item);
    return customerDebtCountMap[key] || 0;
  };

  // Danh sách các đơn nợ bị trùng trong ngày
  const duplicateDebtItems = useMemo(() => {
    return timelineItems.filter(item => isItemDuplicateDebt(item));
  }, [timelineItems, customerDebtCountMap]);

  // Số lượng khách hàng có đơn nợ bị trùng trong ngày
  const duplicateCustomerCount = useMemo(() => {
    const customerKeys = new Set();
    duplicateDebtItems.forEach(item => {
      const key = getCustomerKey(item);
      customerKeys.add(key);
    });
    return customerKeys.size;
  }, [duplicateDebtItems]);

  // Bản đồ gán màu riêng biệt cho từng khách hàng có trùng đơn (để cùng 1 khách luôn có cùng 1 màu)
  const duplicateCustomerIndexMap = useMemo(() => {
    const map = {};
    let idx = 0;
    const uniqueKeys = [];
    Object.keys(customerDebtCountMap).forEach(key => {
      if ((customerDebtCountMap[key] || 0) >= 2) {
        uniqueKeys.push(key);
      }
    });
    // Sắp xếp thứ tự tên khách để màu không bị nhảy ngẫu nhiên khi lọc hoặc xóa
    uniqueKeys.sort();
    uniqueKeys.forEach(key => {
      map[key] = idx % DUPLICATE_COLOR_PALETTES.length;
      idx++;
    });
    return map;
  }, [customerDebtCountMap]);

  // Helper lấy bảng màu cho item đơn trùng theo từng khách hàng
  const getDuplicatePalette = (item) => {
    if (!item || item.type !== 'debt') return DUPLICATE_COLOR_PALETTES[0];
    const key = getCustomerKey(item);
    const colorIdx = duplicateCustomerIndexMap[key] ?? 0;
    return DUPLICATE_COLOR_PALETTES[colorIdx % DUPLICATE_COLOR_PALETTES.length];
  };

  // Helper lấy thứ tự đơn trùng của khách hàng trong ngày (Ví dụ: Đơn 1/2, Đơn 2/2)
  const getItemDebtSequence = (item) => {
    if (!item || item.type !== 'debt') return '';
    const key = getCustomerKey(item);
    const count = customerDebtCountMap[key] || 0;
    if (count < 2) return '';
    const custItems = currentTransactions
      .filter(t => getCustomerKey(t) === key)
      .slice()
      .sort((a, b) => {
        const timeA = new Date(a.date || a.createdAt || 0).getTime();
        const timeB = new Date(b.date || b.createdAt || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return String(a.id).localeCompare(String(b.id));
      });
    const idx = custItems.findIndex(t => t.id === item.id);
    if (idx !== -1) {
      return `Đơn ${idx + 1}/${count}`;
    }
    return `Trùng (${count})`;
  };

  // Helper sắp xếp danh sách giao dịch trong ngày:
  // - Ưu tiên tuyệt đối các đơn đã sửa lên đầu danh sách (1. Đã sửa -> 2. Trả hàng -> 3. Thu nợ -> 4. Đơn nợ mới)
  // - Với các đơn đã sửa: đơn nào vừa sửa mới nhất (updatedAt) sẽ hiển thị lên trên cùng
  // - Gom các đơn nợ trùng của cùng 1 khách hàng khi cùng trạng thái (hoặc khi bật lọc đơn trùng)
  const sortDailyTimelineItems = (items) => {
    if (!items || items.length === 0) return [];

    const getItemTime = (item) => {
      const isEdited = getItemStatus(item) === 'edited';
      if (isEdited) {
        const u = item.updatedAt || item.rawObj?.updatedAt;
        if (u) return new Date(u).getTime();
      }
      return new Date(item.time || item.createdAt || item.date || 0).getTime();
    };

    // Khi đang xem ở chế độ lọc 'duplicate' (Đơn nợ trùng): gom tất cả đơn trùng của 1 khách cạnh nhau để tiện so sánh
    const isDuplicateFilter = activeFilter === 'duplicate';

    const groupLatestTime = {};
    const groupPriority = {};

    items.forEach(item => {
      const status = getItemStatus(item);
      const isDup = isItemDuplicateDebt(item);
      // Ở chế độ bình thường: gom theo status + customer để đơn chưa sửa TUYỆT ĐỐI KHÔNG bị kéo lên nhóm đã sửa
      const groupKey = isDuplicateFilter
        ? (isDup ? `dup:${getCustomerKey(item)}` : `single:${item.id}`)
        : (isDup ? `${status}:dup:${getCustomerKey(item)}` : `${status}:single:${item.id}`);

      const t = getItemTime(item);
      const p = STATUS_PRIORITY[status] || 99;

      if (!groupLatestTime[groupKey] || t > groupLatestTime[groupKey]) {
        groupLatestTime[groupKey] = t;
      }
      if (!groupPriority[groupKey] || p < groupPriority[groupKey]) {
        groupPriority[groupKey] = p;
      }
    });

    return [...items].sort((a, b) => {
      const statusA = getItemStatus(a);
      const statusB = getItemStatus(b);
      const priorityA = STATUS_PRIORITY[statusA] || 99;
      const priorityB = STATUS_PRIORITY[statusB] || 99;

      // 1. Ở chế độ xem thông thường: Ưu tiên tuyệt đối theo trạng thái: Đã sửa (1) -> Trả hàng (2) -> Thu nợ (3) -> Đơn nợ mới (4)
      if (!isDuplicateFilter && priorityA !== priorityB) {
        return priorityA - priorityB;
      }

      const isDupA = isItemDuplicateDebt(a);
      const isDupB = isItemDuplicateDebt(b);
      const keyA = getCustomerKey(a);
      const keyB = getCustomerKey(b);
      const groupA = isDuplicateFilter
        ? (isDupA ? `dup:${keyA}` : `single:${a.id}`)
        : (isDupA ? `${statusA}:dup:${keyA}` : `${statusA}:single:${a.id}`);
      const groupB = isDuplicateFilter
        ? (isDupB ? `dup:${keyB}` : `single:${b.id}`)
        : (isDupB ? `${statusB}:dup:${keyB}` : `${statusB}:single:${b.id}`);

      // Khác nhóm: xếp theo độ ưu tiên rồi tới thời gian mới nhất của nhóm đó
      if (groupA !== groupB) {
        if (isDuplicateFilter) {
          const pA = groupPriority[groupA] || 99;
          const pB = groupPriority[groupB] || 99;
          if (pA !== pB) return pA - pB;
        }

        const timeGroupA = groupLatestTime[groupA] || 0;
        const timeGroupB = groupLatestTime[groupB] || 0;
        if (timeGroupA !== timeGroupB) {
          return timeGroupB - timeGroupA; // Nhóm cập nhật/sửa mới hơn xếp trước
        }
        return groupA.localeCompare(groupB);
      }

      // Cùng nhóm (cùng một khách hàng):
      // Xếp theo thứ tự tạo đơn: Đơn 1/2 rồi tới Đơn 2/2
      const tA = new Date(a.date || a.createdAt || a.time || 0).getTime();
      const tB = new Date(b.date || b.createdAt || b.time || 0).getTime();
      if (tA !== tB) {
        return tA - tB;
      }
      return String(a.id).localeCompare(String(b.id));
    });
  };

  // Thao tác xóa từng đơn nợ hoặc lượt thu tiền trong báo cáo ngày
  const handleDeleteItem = (item) => {
    const isDebt = item.type === 'debt';
    const typeLabel = isDebt ? 'đơn ghi nợ' : 'lượt thu tiền';
    popupModalRef.current?.show({
      title: `Xác nhận xóa ${typeLabel}`,
      message: `Bạn có chắc chắn muốn xóa ${typeLabel} của ${item.customerName} không? Hành động này không thể hoàn tác.`,
      type: 'confirm',
      confirmText: 'Xóa',
      cancelText: 'Hủy',
      onConfirm: async () => {
        try {
          if (isDebt) {
            await api.delete(`/transactions/${item.id}`);
          } else {
            await api.delete(`/payments/${item.id}`);
          }
          fetchReportData();
          if (onRefresh) onRefresh();
        } catch (err) {
          const errMsg = err.response?.data?.message || err.message || 'Lỗi khi xóa.';
          showGlobalToast(errMsg, 'error');
        }
      }
    });
  };

  // Chọn hoặc bỏ chọn một đơn nợ trùng
  const toggleSelectDuplicateItem = (id) => {
    setSelectedDuplicateDebtIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Chọn tất cả hoặc bỏ chọn tất cả đơn nợ trùng đang hiển thị
  const handleToggleSelectAllDuplicates = () => {
    const debtItems = displayItems.filter((it) => it.type === 'debt');
    if (selectedDuplicateDebtIds.size === debtItems.length && debtItems.length > 0) {
      setSelectedDuplicateDebtIds(new Set());
    } else {
      setSelectedDuplicateDebtIds(new Set(debtItems.map((it) => it.id)));
    }
  };

  // Tự động chọn thông minh các đơn trùng thừa (giữ lại 1 đơn cũ nhất cho mỗi khách hàng)
  const handleSmartSelectDuplicates = () => {
    const debtItems = displayItems.filter((it) => it.type === 'debt');
    const groupMap = {};
    debtItems.forEach((it) => {
      const key = getCustomerKey(it);
      if (!groupMap[key]) groupMap[key] = [];
      groupMap[key].push(it);
    });

    const toSelect = new Set();
    Object.values(groupMap).forEach((list) => {
      if (list.length >= 2) {
        // Sắp xếp đơn theo thời gian tăng dần: đơn cũ nhất ở đầu
        const sorted = [...list].sort((a, b) => {
          const tA = new Date(a.time || a.createdAt || a.date || 0).getTime();
          const tB = new Date(b.time || b.createdAt || b.date || 0).getTime();
          if (tA !== tB) return tA - tB;
          return String(a.id).localeCompare(String(b.id));
        });
        // Giữ lại phần tử đầu tiên (đơn gốc), chọn tất cả các đơn trùng thừa phía sau
        for (let i = 1; i < sorted.length; i++) {
          toSelect.add(sorted[i].id);
        }
      }
    });

    if (toSelect.size === 0) {
      showGlobalToast('Không tìm thấy đơn nợ trùng lặp thừa nào để tự động chọn.', 'info');
      return;
    }

    setSelectedDuplicateDebtIds(toSelect);
    showGlobalToast(`Đã tự động chọn ${toSelect.size} đơn trùng thừa (giữ lại 1 đơn gốc cho mỗi khách).`, 'info');
  };

  // Xóa hàng loạt các đơn nợ trùng đã chọn
  const handleBulkDeleteDuplicates = () => {
    const selectedList = displayItems.filter((it) => it.type === 'debt' && selectedDuplicateDebtIds.has(it.id));
    if (selectedList.length === 0) {
      showGlobalToast('Vui lòng chọn ít nhất 1 đơn nợ bị trùng để xóa.', 'warning');
      return;
    }

    const totalAmt = selectedList.reduce((sum, it) => sum + Number(it.amount || 0), 0);
    const count = selectedList.length;

    popupModalRef.current?.show({
      title: `Xác nhận xóa ${count} đơn nợ trùng`,
      message: `Bạn có chắc chắn muốn xóa cùng lúc ${count} đơn nợ trùng đã chọn không?\nTổng số tiền: ${formatCurrency(totalAmt)}.\n\n⚠️ Hành động này sẽ xóa vĩnh viễn và không thể hoàn tác.`,
      type: 'confirm',
      confirmText: `Xóa ${count} đơn`,
      cancelText: 'Hủy',
      onConfirm: async () => {
        setIsBulkDeleting(true);
        try {
          const ids = selectedList.map((it) => it.id);
          try {
            await api.post('/transactions/bulk-delete', { ids });
          } catch (bulkErr) {
            // Fallback nếu API bulk-delete gặp trục trặc thì xóa tuần tự
            await Promise.all(ids.map((id) => api.delete(`/transactions/${id}`)));
          }

          showGlobalToast(`Đã xóa thành công ${count} đơn nợ trùng.`, 'success');
          setSelectedDuplicateDebtIds(new Set());
          fetchReportData();
          if (onRefresh) onRefresh();
        } catch (err) {
          const errMsg = err.response?.data?.message || err.message || 'Lỗi khi xóa hàng loạt đơn nợ.';
          showGlobalToast(errMsg, 'error');
        } finally {
          setIsBulkDeleting(false);
        }
      },
    });
  };

  // Xử lý xem ảnh/video hóa đơn của đơn hàng/đơn trả hàng hoặc tải ảnh mới
  const handleViewItemImages = (item) => {
    const raw = item.rawObj || item;
    const invoices = item.invoices || raw.invoices || [];
    const isRet = getItemStatus(item) === 'return';
    const typeLabel = isRet ? 'Đơn trả hàng' : (item.type === 'payment' ? 'Chứng từ thu nợ' : 'Hóa đơn');

    if (invoices.length > 0) {
      // Chuẩn bị dữ liệu chi tiết hóa đơn để hiển thị song song bên phải ảnh khi mở xem
      const entries = (raw.items && raw.items.length > 0)
        ? raw.items.map((it) => {
          const qty = it.quantity != null ? parseFloat(it.quantity) : null;
          const price = it.price != null ? parseFloat(it.price) : null;
          const amt = it.amount != null
            ? parseFloat(it.amount)
            : ((qty != null && price != null) ? qty * price : 0);
          return {
            name: it.product?.name || it.productName || it.name || 'Món thịt',
            quantity: qty,
            price: price,
            amount: amt,
            type: isRet ? 'RETURN' : 'DEBT',
            customerName: item.customerName,
          };
        })
        : [
          {
            name: raw.note || (isRet ? 'Trả hàng nhanh' : (item.type === 'payment' ? 'Chứng từ thu nợ' : 'Tiền hàng')),
            quantity: null,
            price: null,
            amount: parseFloat(item.amount || raw.totalAmount || 0),
            type: isRet ? 'RETURN' : 'DEBT',
            customerName: item.customerName,
          },
        ];

      const invoiceDateKey = item.time ? toDateKey(item.time) : selectedDate;
      const invoiceDayData = {
        customerName: item.customerName || raw.customer?.name || 'Khách hàng',
        displayDate: invoiceDateKey,
        dateKey: invoiceDateKey,
        displayLunarDate: getLunarDateString(item.time || raw.date),
        totalAmount: parseFloat(item.amount || raw.totalAmount || 0),
        totalQty: (raw.items || []).reduce((sum, it) => sum + (parseFloat(it.quantity) || 0), 0),
        note: raw.note,
        entries,
        isPaid: Boolean(item.isPaid),
      };

      invoiceImageViewerModalRef.current?.open({
        images: invoices,
        initialIndex: 0,
        title: `${typeLabel}: ${item.customerName || 'Khách hàng'}`,
        subtitle: `Số tiền: ${formatCurrency(item.amount)} (${invoiceDateKey})`,
        dayData: invoiceDayData,
        onDelete: async (inv, callback) => {
          try {
            await api.delete(`/transactions/invoices/${inv.id}`);
            showGlobalToast('Đã xóa tệp thành công.', 'success');
            if (callback) callback();
            fetchReportData();
            if (onRefresh) onRefresh();
          } catch (err) {
            showGlobalToast('Không thể xóa. Vui lòng thử lại.', 'error');
          }
        },
      });
    } else {
      popupModalRef.current?.show({
        type: 'confirm',
        title: isRet ? 'Chưa có ảnh/video trả hàng' : 'Chưa có ảnh hóa đơn',
        message: `Đơn của khách "${item.customerName}" chưa có ảnh/video đính kèm. Bạn có muốn tải ảnh/video lên ngay không?`,
        confirmText: 'Tải ảnh/video',
        cancelText: 'Đóng',
        onConfirm: () => {
          invoiceImageUploadModalRef.current?.open(
            item.customerId,
            toDateKey(item.time || item.createdAt) || selectedDate
          );
        },
      });
    }
  };

  // Tổng hợp số liệu toàn tháng & danh sách đối soát khách hàng phát sinh trong tháng được chọn
  const monthlyData = useMemo(() => {
    if (activeReportTab !== 'month') {
      return {
        totalPurchase: 0,
        totalReturn: 0,
        totalPaid: 0,
        totalPaidForThisMonth: 0,
        totalPaidForPriorMonth: 0,
        remainingDebt: 0,
        cashFlowDiff: 0,
        totalMeatKg: 0,
        meatSummaryList: [],
        customerList: [],
      };
    }

    const [targetMonth, targetYear] = (selectedMonth || '').split('/').map(Number);
    const customerMap = {};
    (rawCustomers || []).forEach(c => {
      if (c && c.id) {
        customerMap[String(c.id)] = c;
      }
    });

    const custMap = {};

    const getOrInitCust = (customerId, fallbackName, phone) => {
      const key = customerId ? String(customerId) : `unreg_${(fallbackName || 'khach').trim().toLowerCase()}`;
      if (!custMap[key]) {
        const found = customerMap[String(customerId)] || (rawCustomers || []).find(c => String(c.id) === String(customerId));
        custMap[key] = {
          customerId: customerId || key,
          customerName: (found?.name || fallbackName || 'Khách vãng lai').trim(),
          phone: found?.phone || phone || '',
          totalPurchase: 0,
          totalReturn: 0,
          totalPaid: 0,
          paidForThisMonth: 0,
          paidForPriorMonth: 0,
          meatKg: 0,
          itemsCount: 0,
        };
      }
      return custMap[key];
    };

    let totalMeatKg = 0;
    const meatProdMap = {}; // productName -> { name, quantity, amount }

    // 1. Xử lý các giao dịch mua hàng trong tháng
    (currentTransactions || []).forEach(t => {
      const cust = getOrInitCust(t.customerId, t.customer?.name, t.customer?.phone);
      const amt = parseFloat(t.totalAmount || 0);
      cust.totalPurchase += amt;
      cust.itemsCount += (t.items?.length || 1);

      if (t.items && Array.isArray(t.items)) {
        t.items.forEach(it => {
          const q = parseFloat(it.quantity || 0);
          const p = parseFloat(it.price || 0);
          const itAmt = (it.amount !== null && it.amount !== undefined) ? parseFloat(it.amount) : Math.round(q * p);
          const rawName = (it.product?.name || it.productName || 'Thịt').trim();
          const isQuick = rawName === 'Tiền hàng' || rawName.toLowerCase().startsWith('tiền') || t.note === 'Ghi nợ nhanh';

          if (!isQuick && q > 0) {
            totalMeatKg += q;
            cust.meatKg += q;
            const normName = rawName.toUpperCase();
            if (!meatProdMap[normName]) {
              meatProdMap[normName] = { name: normName, quantity: 0, amount: 0 };
            }
            meatProdMap[normName].quantity += q;
            meatProdMap[normName].amount += itAmt;
          }
        });
      }
    });

    // 2. Xử lý các khoản thanh toán / trả hàng phát sinh trong tháng
    let totalPaidForThisMonth = 0;
    let totalPaidForPriorMonth = 0;

    (currentPayments || []).forEach(p => {
      const cust = getOrInitCust(p.customerId, p.customer?.name, p.customer?.phone);
      const amt = parseFloat(p.amount || 0);
      if (isReturnPayment(p)) {
        cust.totalReturn += amt;
      } else {
        cust.totalPaid += amt;

        // Phân loại khoản thu: trả cho tháng này vs trả nợ cũ tháng trước (theo ghi chú)
        const note = (p.note || '').trim();
        const monthMatch = note.match(/Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{1,2})\/(\d{4})/i) ||
          note.match(/Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{1,2})/i);
        let isForOtherMonth = false;
        if (monthMatch && targetMonth && targetYear) {
          const pM = parseInt(monthMatch[1], 10);
          const pY = monthMatch[2] ? parseInt(monthMatch[2], 10) : targetYear;
          if (pM !== targetMonth || pY !== targetYear) {
            isForOtherMonth = true;
          }
        }

        if (isForOtherMonth) {
          cust.paidForPriorMonth = (cust.paidForPriorMonth || 0) + amt;
          totalPaidForPriorMonth += amt;
        } else {
          cust.paidForThisMonth = (cust.paidForThisMonth || 0) + amt;
          totalPaidForThisMonth += amt;
        }
      }
    });

    // 3. Chuyển sang mảng khách hàng và tính công nợ còn lại trong tháng
    const customerList = Object.values(custMap)
      .map(c => {
        const netPurchase = Math.max(0, c.totalPurchase - c.totalReturn);
        const effectivePaid = c.paidForThisMonth !== undefined ? c.paidForThisMonth : c.totalPaid;
        const rawRemaining = Math.max(0, netPurchase - effectivePaid);
        const foundCustomer = customerMap[String(c.customerId)];

        let remainingInMonth = rawRemaining;
        if (foundCustomer) {
          if (foundCustomer.monthDebt !== undefined) {
            remainingInMonth = parseFloat(foundCustomer.monthDebt);
          } else {
            const cDebt = Math.max(0, parseFloat(foundCustomer.debt || 0));
            remainingInMonth = Math.min(rawRemaining, cDebt);
          }
        }

        const isFullyPaid = remainingInMonth === 0 && (c.totalPurchase > 0 || c.totalPaid > 0);
        return {
          ...c,
          netPurchase,
          remainingInMonth: Math.round(remainingInMonth),
          isFullyPaid,
        };
      })
      .filter(c => c.totalPurchase > 0 || c.totalPaid > 0 || c.totalReturn > 0)
      .sort((a, b) => {
        // Ưu tiên khách còn nợ tháng này nhiều nhất lên đầu
        if (b.remainingInMonth !== a.remainingInMonth) {
          return b.remainingInMonth - a.remainingInMonth;
        }
        return b.totalPurchase - a.totalPurchase;
      });

    const totalPurchase = customerList.reduce((sum, c) => sum + c.totalPurchase, 0);
    const totalReturn = customerList.reduce((sum, c) => sum + c.totalReturn, 0);
    const totalPaid = customerList.reduce((sum, c) => sum + c.totalPaid, 0);

    // Chuẩn nợ tồn thực tế của tháng (đồng bộ 100% với Dashboard trang chủ)
    const remainingDebt = customerList.reduce((sum, c) => sum + (c.remainingInMonth || 0), 0);
    // Chênh lệch dòng tiền Thu - Bán trong tháng
    const cashFlowDiff = Math.max(0, totalPurchase - totalReturn - totalPaid);

    const meatSummaryList = Object.values(meatProdMap).sort((a, b) => b.quantity - a.quantity);

    return {
      totalPurchase,
      totalReturn,
      totalPaid,
      totalPaidForThisMonth,
      totalPaidForPriorMonth,
      remainingDebt,
      cashFlowDiff,
      totalMeatKg: Math.round(totalMeatKg * 100) / 100,
      meatSummaryList,
      customerList,
    };
  }, [rawCustomers, currentTransactions, currentPayments, activeReportTab, selectedMonth]);

  // Lọc danh sách đối soát khách hàng theo bộ lọc trạng thái và từ khóa tìm kiếm
  const filteredMonthlyCustomers = useMemo(() => {
    if (activeReportTab !== 'month') return [];
    return monthlyData.customerList.filter((c) => {
      // 1. Lọc theo trạng thái
      if (activeFilter === 'debt' && c.remainingInMonth <= 0) return false;
      if (activeFilter === 'payment' && !c.isFullyPaid) return false;

      // 2. Lọc theo từ khóa tìm kiếm (tên khách hàng, SĐT hoặc số tiền)
      if (searchText && searchText.trim()) {
        const nameMatch = matchSearch(c.customerName || '', searchText);
        const phoneMatch = (c.phone || '').includes(searchText.trim());
        const amountMatch = (c.remainingInMonth || 0).toString().includes(searchText.trim()) ||
          (c.totalPurchase || 0).toString().includes(searchText.trim()) ||
          (c.totalPaid || 0).toString().includes(searchText.trim());
        return nameMatch || phoneMatch || amountMatch;
      }
      return true;
    });
  }, [monthlyData, activeReportTab, activeFilter, searchText]);

  // Lọc và sắp xếp danh sách giao dịch hiển thị dựa trên bộ lọc đang chọn và từ khóa tìm kiếm
  const displayItems = useMemo(() => {
    if (activeReportTab === 'day') {
      const filtered = timelineItems.filter(item => {
        // 1. Lọc theo tab/loại giao dịch (hỗ trợ các trạng thái: đã sửa, trả hàng, thu nợ, đơn nợ mới, trùng đơn)
        if (activeFilter === 'debt' && item.type !== 'debt') return false;
        if (activeFilter === 'payment' && (item.type !== 'payment' || isReturnPayment(item))) return false;
        if (activeFilter === 'return' && !isReturnPayment(item)) return false;
        if (activeFilter === 'edited' && getItemStatus(item) !== 'edited') return false;
        if (activeFilter === 'duplicate' && !isItemDuplicateDebt(item)) return false;

        // 2. Lọc theo từ khóa tìm kiếm (tên khách hàng, loại thịt hoặc số tiền - hỗ trợ không dấu, viết tắt, nhiều từ)
        if (searchText && searchText.trim()) {
          const nameMatch = matchSearch(item.customerName || '', searchText);
          const detailMatch = matchSearch(item.details || '', searchText);
          const amountMatch = (item.amount || 0).toString().includes(searchText.trim());
          const duplicateMatch = isItemDuplicateDebt(item) && matchSearch('trùng đơn', searchText);

          return nameMatch || detailMatch || amountMatch || duplicateMatch;
        }

        return true;
      });

      // Sắp xếp danh sách: các công nợ trùng nhau của cùng một khách hàng luôn nằm liền kề nhau
      const sortedList = sortDailyTimelineItems(filtered);

      // Gom các khoản thu nợ theo đợt (nhiều ngày cùng 1 lần thu) thành 1 thẻ tổng gọn gàng, bấm để xổ chi tiết
      const extractDebtDateInfo = (noteStr, fallbackTime) => {
        const clean = cleanDisplayNote(noteStr || '');
        const m = clean.match(/ngày (\d{1,2})\/(\d{1,2})\/(\d{4})/i);
        if (m) {
          const dd = String(m[1]).padStart(2, '0');
          const mm = String(m[2]).padStart(2, '0');
          const yyyy = Number(m[3]);
          return {
            shortDate: `${dd}/${mm}`,
            fullDate: `${dd}/${mm}/${yyyy}`,
            sortTime: new Date(yyyy, Number(mm) - 1, Number(dd)).getTime(),
          };
        }
        const d = new Date(fallbackTime);
        if (!isNaN(d.getTime())) {
          const dd = String(d.getDate()).padStart(2, '0');
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          return {
            shortDate: `${dd}/${mm}`,
            fullDate: `${dd}/${mm}/${d.getFullYear()}`,
            sortTime: d.getTime(),
          };
        }
        return { shortDate: '', fullDate: '', sortTime: 0 };
      };

      const batchBuckets = new Map();
      const resultItems = [];

      sortedList.forEach((item) => {
        const isCashPayment = item.type === 'payment' && !isReturnPayment(item);
        if (!isCashPayment) {
          resultItems.push(item);
          return;
        }

        const { supplierPrefix, coreNote } = stripDirectSupplierPrefix(item.note || '');
        const rawNoteStr = String(item.note || '');
        const offsetPairMatch = rawNoteStr.match(/\[offsetPairId:([a-f0-9\-]+)\]/i);
        const custKey = getCustomerKey(item);
        const groupPayMatch = coreNote.match(/^Thu nợ gộp nhóm \[([^\]]+)\]/i);
        const batchSplitIdx = coreNote.indexOf(' - ');
        const isPerDayBatchNote = /^Thanh toán (?:nợ\s+)?ngày \d{1,2}\/\d{1,2}\/\d{4}$/i.test(coreNote);

        let batchKey = null;
        let groupMeta = null;
        if (groupPayMatch) {
          // Gom toàn bộ các quán trong cùng 1 đợt "Thu nợ gộp nhóm [Tên nhóm]" thành 1 thẻ duy nhất
          const grpName = groupPayMatch[1].trim();
          const createdMs = new Date(item.createdAt || item.time).getTime();
          const minuteBucket = !isNaN(createdMs) ? Math.floor(createdMs / 60000) : 0;
          batchKey = `GROUP_PAY__${grpName.toLowerCase()}__${coreNote}__${minuteBucket}`;
          groupMeta = { groupName: grpName, cleanNote: coreNote, supplierPrefix };
        } else if (batchSplitIdx !== -1) {
          batchKey = `BATCH__${custKey}__${coreNote.slice(batchSplitIdx + 3).trim()}`;
        } else if (isPerDayBatchNote) {
          if (offsetPairMatch) {
            // Cấn trừ 2 đầu nhiều ngày có cùng offsetPairId -> gom chính xác tuyệt đối 100% bất kể lệch phút
            batchKey = `DAYBATCH_OFFSET__${custKey}__${offsetPairMatch[1].toLowerCase()}`;
          } else {
            const createdMs = new Date(item.createdAt || item.time).getTime();
            const minuteBucket = !isNaN(createdMs) ? Math.floor(createdMs / 60000) : 0;
            batchKey = `DAYBATCH__${custKey}__${minuteBucket}`;
          }
        }

        if (!batchKey) {
          resultItems.push(item);
          return;
        }

        if (!batchBuckets.has(batchKey)) {
          const placeholder = { __batchPlaceholderKey: batchKey };
          batchBuckets.set(batchKey, { key: batchKey, items: [], groupMeta, supplierPrefix });
          resultItems.push(placeholder);
        }
        batchBuckets.get(batchKey).items.push(item);
      });

      return resultItems.map((entry) => {
        if (!entry.__batchPlaceholderKey) return entry;
        const bucket = batchBuckets.get(entry.__batchPlaceholderKey);
        if (!bucket || bucket.items.length <= 1) {
          return bucket?.items?.[0] || entry;
        }

        const head = bucket.items[0];
        const totalBatchAmount = bucket.items.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const supplierTagPrefix = bucket.supplierPrefix ? `${bucket.supplierPrefix} ` : '';

        // Trường hợp 1: Gom thu nợ gộp nhóm nhiều quán thành 1 thẻ tổng
        if (bucket.groupMeta) {
          const sortedStores = [...bucket.items].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
          const monthMatch = (bucket.groupMeta.cleanNote || '').match(/Thanh toán nợ Tháng \d{1,2}\/\d{4}/i);
          const monthPart = monthMatch ? ` • ${monthMatch[0]}` : '';
          return {
            ...head,
            id: bucket.key,
            customerName: `🏢 ${bucket.groupMeta.groupName}`,
            isPaymentBatch: true,
            isGroupPaymentBatch: true,
            amount: totalBatchAmount,
            batchItems: sortedStores,
            batchCount: sortedStores.length,
            batchUnitLabel: 'quán',
            details: `${supplierTagPrefix}Thu nợ gộp nhóm (${sortedStores.length} quán)${monthPart}`,
          };
        }

        // Trường hợp 2: Gom thu nợ nhiều ngày của cùng 1 khách hàng
        const enrichedSubs = bucket.items
          .map((sub) => ({
            ...sub,
            _debtDateInfo: extractDebtDateInfo(sub.note, sub.time),
          }))
          .sort((a, b) => a._debtDateInfo.sortTime - b._debtDateInfo.sortTime);

        const firstShort = enrichedSubs[0]?._debtDateInfo?.shortDate || '';
        const lastShort = enrichedSubs[enrichedSubs.length - 1]?._debtDateInfo?.shortDate || '';
        const rangeText = firstShort && lastShort && firstShort !== lastShort
          ? `${firstShort} – ${lastShort}`
          : (firstShort || '');
        const batchRangeLabel = rangeText
          ? `${rangeText} (${enrichedSubs.length} ngày)`
          : `${enrichedSubs.length} ngày`;

        return {
          ...head,
          id: bucket.key,
          isPaymentBatch: true,
          isGroupPaymentBatch: false,
          amount: totalBatchAmount,
          batchItems: enrichedSubs,
          batchCount: enrichedSubs.length,
          batchUnitLabel: 'ngày',
          batchRangeLabel,
          details: `${supplierTagPrefix}Thanh toán đợt ${batchRangeLabel}`,
        };
      });
    } else {
      // Tab Theo tháng: Trả về danh sách đối soát khách hàng đã lọc
      return filteredMonthlyCustomers;
    }
  }, [activeReportTab, timelineItems, activeFilter, searchText, filteredMonthlyCustomers, customerDebtCountMap]);

  // Xử lý xuất công nợ dạng ảnh bằng Canvas HTML5 (Cứ 15 giao dịch chia làm 1 cột, tự động tăng chiều rộng)
  const handleExportImage = () => {
    if (Platform.OS !== 'web') {
      showGlobalToast('Chức năng xuất ảnh hiện hỗ trợ trên giao diện Web.', 'warning');
      return;
    }

    try {
      // 1. Chuẩn bị canvas
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      const itemsPerCol = 15;
      const numCols = Math.max(1, Math.ceil(displayItems.length / itemsPerCol));
      const colWidth = 500;

      // Chiều rộng cơ sở: tối thiểu 1000px để hiển thị đẹp mắt 2 hộp tổng kết ở header
      const width = Math.max(1000, numCols * colWidth);
      const rowHeight = 60;
      const headerHeight = 260;
      const footerHeight = 80;
      const numRows = Math.min(itemsPerCol, displayItems.length);
      const listHeight = displayItems.length === 0 ? 100 : numRows * rowHeight;
      const height = headerHeight + listHeight + footerHeight;

      // Tỉ lệ scale ảnh lên 1.3
      const scale = 1.3;
      canvas.width = width * scale;
      canvas.height = height * scale;

      // Áp dụng tỉ lệ scale cho context vẽ để phóng to tất cả các thành phần tương ứng
      ctx.scale(scale, scale);

      // Nền trắng toàn ảnh
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Viền khung ngoài cùng
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, width - 20, height - 20);

      // 2. Vẽ Header nền xanh nhạt sang trọng
      ctx.fillStyle = '#ECFDF5';
      ctx.fillRect(12, 12, width - 24, 130);

      // Viền phân cách dưới header
      ctx.strokeStyle = '#A7F3D0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(12, 142);
      ctx.lineTo(width - 12, 142);
      ctx.stroke();

      // Tiêu đề và ngày/tháng báo cáo tùy theo tab đang chọn
      const reportTitle = activeReportTab === 'day' ? 'BÁO CÁO CÔNG NỢ TRONG NGÀY' : 'BÁO CÁO CÔNG NỢ THEO THÁNG';
      const reportSubTitle = activeReportTab === 'day' ? `Ngày thống kê: ${selectedDate}` : `Tháng thống kê: Tháng ${selectedMonth}`;
      const reportFilename = activeReportTab === 'day'
        ? `CongNo_Ngay_${selectedDate.replace(/\//g, '_')}`
        : `CongNo_Thang_${selectedMonth.replace(/\//g, '_')}`;

      ctx.fillStyle = '#065F46';
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(reportTitle, width / 2, 55);

      // Ngày/tháng báo cáo
      ctx.fillStyle = '#047857';
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText(reportSubTitle, width / 2, 90);

      // Lời chào/Thời gian xuất
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      ctx.fillStyle = '#64748B';
      ctx.font = 'italic 12px Arial, sans-serif';
      ctx.fillText(`Thời gian xuất: ${timeStr}`, width / 2, 120);

      // 3. Vẽ hộp Tổng kết (Nợ phát sinh & Tiền đã thu) - Tự động tính toán theo chiều rộng canvas
      const boxY = 165;
      const boxPadding = 25;
      const boxWidth = (width - boxPadding * 3) / 2;
      const boxHeight = 70;

      // Hộp Nợ phát sinh / Tiền hàng (bên trái)
      const debtBoxLabel = activeReportTab === 'day' ? '🔴 Nợ phát sinh trong ngày' : '🔴 Tiền hàng trong tháng';
      const debtBoxAmount = activeReportTab === 'day' ? totalDebtCreated : monthlyData.totalPurchase;
      ctx.fillStyle = '#FEF2F2';
      ctx.fillRect(boxPadding, boxY, boxWidth, boxHeight);
      ctx.strokeStyle = '#FECACA';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(boxPadding, boxY, boxWidth, boxHeight);

      ctx.fillStyle = '#991B1B';
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(debtBoxLabel, boxPadding + 15, boxY + 25);
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.fillText(formatCurrency(debtBoxAmount), boxPadding + 15, boxY + 52);

      // Hộp Tiền đã thu (bên phải)
      const payBoxLabel = activeReportTab === 'day' ? '🟢 Tiền đã thu trong ngày' : '🟢 Tiền đã thu trong tháng';
      const payBoxAmount = activeReportTab === 'day' ? totalPaymentReceived : monthlyData.totalPaid;
      const rightBoxX = boxPadding * 2 + boxWidth;
      ctx.fillStyle = '#F0FDF4';
      ctx.fillRect(rightBoxX, boxY, boxWidth, boxHeight);
      ctx.strokeStyle = '#BBF7D0';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rightBoxX, boxY, boxWidth, boxHeight);

      ctx.fillStyle = '#166534';
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.fillText(payBoxLabel, rightBoxX + 15, boxY + 25);
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.fillText(formatCurrency(payBoxAmount), rightBoxX + 15, boxY + 52);

      // 4. Vẽ danh sách chi tiết (Chia nhiều cột động)
      let currentY = boxY + boxHeight + 45;

      ctx.fillStyle = '#1E293B';
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`Chi tiết giao dịch (${displayItems.length}):`, 25, currentY - 10);

      if (displayItems.length === 0) {
        ctx.fillStyle = '#64748B';
        ctx.font = 'italic 14px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(activeReportTab === 'day' ? 'Không có giao dịch công nợ phát sinh trong ngày.' : 'Không có giao dịch công nợ phát sinh trong tháng.', width / 2, currentY + 45);
      } else {
        // Vẽ các đường kẻ ngang phân tách các hàng
        for (let r = 0; r <= numRows; r++) {
          const lineY = currentY + r * rowHeight;
          ctx.strokeStyle = '#F1F5F9';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(25, lineY);
          ctx.lineTo(width - 25, lineY);
          ctx.stroke();
        }

        // Vẽ đường kẻ dọc chia tách các cột
        ctx.strokeStyle = '#F1F5F9';
        ctx.lineWidth = 1;
        const actualColWidth = (width - 50) / numCols;
        for (let c = 1; c < numCols; c++) {
          const lineX = 25 + c * actualColWidth;
          ctx.beginPath();
          ctx.moveTo(lineX, currentY);
          ctx.lineTo(lineX, currentY + numRows * rowHeight);
          ctx.stroke();
        }

        displayItems.forEach((item, index) => {
          const colIndex = Math.floor(index / itemsPerCol);
          const rowIndex = index % itemsPerCol;

          const textLeftX = 25 + colIndex * actualColWidth + 10;
          const textRightX = 25 + (colIndex + 1) * actualColWidth - 10;

          const itemY = currentY + rowIndex * rowHeight;

          const isDayTab = activeReportTab === 'day';
          const isDebt = item.type === 'debt';
          const amtStr = isDayTab
            ? `${isDebt ? '+' : '-'}${formatCurrency(item.amount)}`
            : `Còn nợ: ${formatCurrency(item.remainingInMonth)}`;

          ctx.font = 'bold 14px Arial, sans-serif';
          const amtWidth = ctx.measureText(amtStr).width;
          const maxNameWidth = Math.max(80, actualColWidth - 20 - amtWidth - 14);

          const fitText = (context, text, maxW) => {
            if (!text) return '';
            if (context.measureText(text).width <= maxW) return text;
            let t = text;
            while (t.length > 0 && context.measureText(`${t}...`).width > maxW) {
              t = t.slice(0, -1);
            }
            return `${t.trim()}...`;
          };

          // Tên khách hàng (căn trái, chống đè chữ số tiền)
          ctx.fillStyle = '#1E293B';
          ctx.font = 'bold 14px Arial, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(fitText(ctx, item.customerName || '', maxNameWidth), textLeftX, itemY + 24);

          if (isDayTab) {
            // Chi tiết (mặt hàng/ghi chú)
            ctx.fillStyle = '#64748B';
            ctx.font = '12px Arial, sans-serif';
            const detailStr = isDebt ? `🥩 ${cleanDisplayNote(item.details || '')}` : `💵 ${cleanDisplayNote(item.details || '')}`;
            ctx.fillText(fitText(ctx, detailStr, actualColWidth - 20), textLeftX, itemY + 45);

            // Số tiền (căn phải)
            ctx.fillStyle = isDebt ? '#DC2626' : '#16A34A';
            ctx.font = 'bold 14px Arial, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText(amtStr, textRightX, itemY + 34);
          } else {
            // Chi tiết tiền hàng / đã trả theo tháng
            ctx.fillStyle = '#64748B';
            ctx.font = '12px Arial, sans-serif';
            const detailStr = `Tiền hàng: ${formatCurrency(item.totalPurchase || 0)}  |  Đã trả: ${formatCurrency(item.totalPaid || 0)}`;
            ctx.fillText(fitText(ctx, detailStr, actualColWidth - 20), textLeftX, itemY + 45);

            // Số tiền nợ còn lại (căn phải, hiển thị màu đỏ)
            ctx.fillStyle = '#DC2626';
            ctx.font = 'bold 14px Arial, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText(amtStr, textRightX, itemY + 34);
          }
        });
      }

      // 5. Vẽ Footer
      const footerY = height - 55;
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(25, footerY - 10);
      ctx.lineTo(width - 25, footerY - 10);
      ctx.stroke();

      ctx.fillStyle = '#94A3B8';
      ctx.font = '11px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Hệ thống Quản lý Giao dịch & Công nợ Sạp thịt', width / 2, footerY + 15);
      ctx.fillText('Cảm ơn bạn đã tin dùng dịch vụ!', width / 2, footerY + 32);

      // 6. Thực hiện download ảnh / gửi Zalo
      const dataUrl = canvas.toDataURL('image/png');
      downloadOrShareImage({
        imageUri: dataUrl,
        fileName: `${reportFilename}.png`,
        title: reportTitle || 'Báo cáo công nợ',
        text: reportSubTitle || '',
      });
    } catch (err) {
      console.error('[EXPORT IMAGE ERROR]', err);
      showGlobalToast('Đã xảy ra lỗi khi xuất ảnh công nợ.', 'error');
    }
  };

  // Xử lý xuất báo cáo công nợ ra file Excel dạng CSV hỗ trợ tiếng Việt có dấu
  const handleExportExcel = () => {
    if (Platform.OS !== 'web') {
      showGlobalToast('Chức năng xuất Excel hiện hỗ trợ trên giao diện Web.', 'warning');
      return;
    }

    try {
      // Sử dụng byte order mark (BOM) UTF-8 để Excel hiển thị đúng dấu tiếng Việt
      let csvContent = '\uFEFF';

      const csvReportTitle = activeReportTab === 'day' ? 'BÁO CÁO CÔNG NỢ TRONG NGÀY' : 'BÁO CÁO CÔNG NỢ THEO THÁNG';
      const csvReportSubTitle = activeReportTab === 'day' ? `Ngày thống kê: ${selectedDate}` : `Tháng thống kê: Tháng ${selectedMonth}`;
      const csvDebtSummaryLabel = activeReportTab === 'day' ? 'Tổng nợ phát sinh trong ngày' : 'Tổng nợ phát sinh trong tháng';
      const csvPaymentSummaryLabel = activeReportTab === 'day' ? 'Tổng tiền đã thu trong ngày' : 'Tổng tiền đã thu trong tháng';
      const csvDiffLabel = activeReportTab === 'day' ? 'Chênh lệch nợ ròng' : 'Chênh lệch nợ ròng trong tháng';
      const csvFilename = activeReportTab === 'day'
        ? `BaoCao_CongNo_Ngay_${selectedDate.replace(/\//g, '_')}.csv`
        : `BaoCao_CongNo_Thang_${selectedMonth.replace(/\//g, '_')}.csv`;

      // Tiêu đề báo cáo
      csvContent += `${csvReportTitle}\r\n`;
      csvContent += `${csvReportSubTitle}\r\n`;
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      csvContent += `Thời gian xuất: ${timeStr}\r\n\r\n`;

      if (activeReportTab === 'day') {
        // Tiêu đề cột cho ngày
        csvContent += 'Thời gian,Khách hàng,Loại giao dịch,Chi tiết giao dịch,Số tiền (đ)\r\n';

        // Duyệt qua danh sách để điền thông tin chi tiết
        displayItems.forEach(item => {
          const isDebt = item.type === 'debt';
          const isDup = isItemDuplicateDebt(item);
          const typeStr = isDebt ? (isDup ? 'Nợ phát sinh (Trùng đơn)' : 'Nợ phát sinh') : 'Tiền đã thu';

          const tDate = new Date(item.time);
          const hour = String(tDate.getHours()).padStart(2, '0');
          const minute = String(tDate.getMinutes()).padStart(2, '0');
          const timeFormatted = `${hour}:${minute}`;

          const customerNameEscaped = `"${(item.customerName || '').replace(/"/g, '""')}"`;
          const detailsEscaped = `"${(item.details || '').replace(/"/g, '""')}"`;
          const amountVal = isDebt ? item.amount : -item.amount;

          csvContent += `${timeFormatted},${customerNameEscaped},${typeStr},${detailsEscaped},${amountVal}\r\n`;
        });
      } else {
        // Tiêu đề cột cho tháng (đối soát khách hàng trong tháng)
        csvContent += 'Khách hàng,Tiền hàng trong tháng (đ),Đã trả trong tháng (đ),Còn nợ tháng này (đ)\r\n';

        displayItems.forEach(item => {
          const customerNameEscaped = `"${(item.customerName || '').replace(/"/g, '""')}"`;
          csvContent += `${customerNameEscaped},${item.totalPurchase || 0},${item.totalPaid || 0},${item.remainingInMonth || 0}\r\n`;
        });
      }

      // Phần tổng kết báo cáo
      csvContent += '\r\n';
      csvContent += `${csvDebtSummaryLabel},,,,,${totalDebtCreated}\r\n`;
      csvContent += `${csvPaymentSummaryLabel},,,,,${totalPaymentReceived}\r\n`;
      csvContent += `${csvDiffLabel},,,,,${totalDebtCreated - totalPaymentReceived}\r\n`;

      // Tải tệp tin về trình duyệt
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = csvFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => URL.revokeObjectURL(url), 200);
    } catch (err) {
      console.error('[EXPORT EXCEL ERROR]', err);
      showGlobalToast('Đã xảy ra lỗi khi xuất file Excel.', 'error');
    }
  };

  // Xuất ảnh theo bộ lọc (giữ nguyên giao diện canvas báo cáo theo nhóm/bộ lọc đang chọn)
  const handleExportFilteredDailyReportImage = () => {
    if (Platform.OS !== 'web') {
      showGlobalToast('Chức năng xuất ảnh hiện hỗ trợ trên giao diện Web.', 'warning');
      return;
    }

    try {
      // Nếu đang lọc đơn nợ trùng: dùng CHUNG hàm generateDuplicateDebtsImage chuẩn từ dailyBundleExportHelper (Giao diện Ảnh 2)
      if (activeFilter === 'duplicate') {
        const result = generateDuplicateDebtsImage({
          selectedDate,
          transactions: currentTransactions,
          customers: rawCustomers,
          returnDetails: true,
        });

        if (!result || !result.dataUrl) {
          showGlobalToast('Không thể tạo ảnh báo cáo đơn trùng.', 'error');
          return;
        }

        exportDailyReportModalRef.current?.open({
          selectedDate,
          customImageUri: result.dataUrl,
          customTitle: '📸 XUẤT BÁO CÁO ĐƠN NỢ TRÙNG',
          customFileName: result.fileName,
          customStats: {
            type: 'duplicate',
            totalDupAmount: result.totalDupAmount,
            duplicateCustomerCount: result.duplicateCustomerCount,
            duplicateCount: result.duplicateCount,
          },
        });
        return;
      }

      // 1. Lấy danh sách giao dịch nợ mới & thu nợ trong ngày (tách biệt tiền trả hàng)
      const newDebtOrders = rawTransactions.filter(t => toDateKey(t.date) === selectedDate);
      const paymentsCollected = rawPayments.filter(p => isPaymentOnDate(p, selectedDate) && !isReturnPayment(p));
      const returnsCollected = rawPayments.filter(p => isPaymentOnDate(p, selectedDate) && isReturnPayment(p));

      // Tính tổng tiền nợ mới, thu nợ và trả hàng
      const totalNewDebt = newDebtOrders.reduce((sum, t) => sum + parseFloat(t.totalAmount || 0), 0);
      const totalPayment = paymentsCollected.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
      const totalReturn = returnsCollected.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);

      // 2. Xác định danh sách khách quen theo thời gian gần đây (trong 2 tuần gần nhất có nhiều hơn 3 đơn nợ)
      const [dayStr, monthStr, yearStr] = selectedDate.split('/').map(Number);
      const reportDate = new Date(yearStr, monthStr - 1, dayStr);
      reportDate.setHours(0, 0, 0, 0);

      const twoWeeksAgo = new Date(reportDate);
      twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);

      const customerRecentTxCounts = {};
      rawTransactions.forEach(t => {
        if (!t.customerId || !t.date) return;
        const txDate = new Date(t.date);
        txDate.setHours(0, 0, 0, 0);

        if (txDate >= twoWeeksAgo && txDate <= reportDate) {
          customerRecentTxCounts[t.customerId] = (customerRecentTxCounts[t.customerId] || 0) + 1;
        }
      });

      const regularCustomers = rawCustomers.filter(c => {
        if (!c.isActive || c.isBadDebt) return false;
        const txCount = customerRecentTxCounts[c.id] || 0;
        return txCount > 3;
      });

      const customersWithOrderToday = new Set(newDebtOrders.map(t => t.customerId));
      const missingRegularCustomers = regularCustomers.filter(c => !customersWithOrderToday.has(c.id));

      // 3. Chuẩn bị danh sách giao dịch & chia cột theo đúng bộ lọc đang chọn (displayItems)
      const allDailyTx = displayItems;
      const totalDailyCount = allDailyTx.length;
      const isTwoCol = totalDailyCount >= 10;

      let leftItems = [];
      let rightItems = [];

      if (isTwoCol) {
        const half = Math.ceil(totalDailyCount / 2);
        leftItems = allDailyTx.slice(0, half);
        rightItems = allDailyTx.slice(half);
      } else {
        leftItems = allDailyTx;
      }

      leftItems = leftItems.map((item, idx) => ({ ...item, globalIdx: idx + 1 }));
      rightItems = rightItems.map((item, idx) => ({ ...item, globalIdx: leftItems.length + idx + 1 }));

      const numRows = Math.max(1, leftItems.length);

      let rowHeight = 48;
      let fontSizeName = 14;
      let fontSizeDetail = 11.5;
      let fontSizeAmount = 14;

      if (numRows <= 6) {
        rowHeight = 68;
        fontSizeName = 17;
        fontSizeDetail = 13.5;
        fontSizeAmount = 17;
      } else if (numRows <= 12) {
        rowHeight = 60;
        fontSizeName = 16;
        fontSizeDetail = 12.5;
        fontSizeAmount = 16;
      } else if (numRows <= 18) {
        rowHeight = 54;
        fontSizeName = 15;
        fontSizeDetail = 12;
        fontSizeAmount = 15;
      } else if (numRows <= 26) {
        rowHeight = 48;
        fontSizeName = 14;
        fontSizeDetail = 11.5;
        fontSizeAmount = 14;
      } else {
        rowHeight = Math.max(42, Math.round(48 - (numRows - 26) * 0.25));
        fontSizeName = Math.max(12.5, 14 - (numRows - 26) * 0.05);
        fontSizeDetail = Math.max(10, 11.5 - (numRows - 26) * 0.05);
        fontSizeAmount = fontSizeName;
      }

      const wrapText = (context, text, maxWidth) => {
        const lines = [];
        let currentLine = '';
        const words = text.split(' ');

        for (let i = 0; i < words.length; i++) {
          let word = words[i];
          while (context.measureText(word).width > maxWidth) {
            let breakIndex = 1;
            while (
              context.measureText(word.substring(0, breakIndex)).width <= maxWidth &&
              breakIndex <= word.length
            ) {
              breakIndex++;
            }
            breakIndex--;
            const part = word.substring(0, breakIndex);
            if (currentLine) {
              lines.push(currentLine);
              currentLine = '';
            }
            lines.push(part);
            word = word.substring(breakIndex);
          }

          if (!word) continue;
          const testLine = currentLine ? `${currentLine} ${word}` : word;
          if (context.measureText(testLine).width <= maxWidth) {
            currentLine = testLine;
          } else {
            if (currentLine) lines.push(currentLine);
            currentLine = word;
          }
        }
        if (currentLine) lines.push(currentLine);
        return lines;
      };

      const fitTextWithEllipsis = (context, text, maxWidth) => {
        if (!text) return '';
        if (context.measureText(text).width <= maxWidth) return text;
        let t = text;
        while (t.length > 0 && context.measureText(`${t}...`).width > maxWidth) {
          t = t.slice(0, -1);
        }
        return `${t.trim()}...`;
      };

      const fitCustomerTitleWithTag = (context, prefix, name, tag, maxWidth) => {
        const full = `${prefix}${name}${tag}`;
        if (context.measureText(full).width <= maxWidth) return full;
        let truncated = name;
        while (truncated.length > 0 && context.measureText(`${prefix}${truncated}...${tag}`).width > maxWidth) {
          truncated = truncated.slice(0, -1);
        }
        return `${prefix}${truncated.trim()}...${tag}`;
      };

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      const width = isTwoCol ? 1200 : 900;
      const colGap = 20;
      const sidePadding = 25;
      const colWidth = isTwoCol ? (width - sidePadding * 2 - colGap) / 2 : (width - sidePadding * 2);
      const leftColX = sidePadding;
      const rightColX = sidePadding + colWidth + colGap;

      const headerTop = 15;
      const headerHeight = 110;
      const boxY = headerTop + headerHeight + 10;
      const boxH = 70;
      const colHeaderHeight = 42;
      const listStartY = boxY + boxH + 20;
      const listHeight = colHeaderHeight + numRows * rowHeight;
      const footerGap = 20;
      const footerHeight = 55;
      const bottomPadding = 15;

      const totalHeight = listStartY + listHeight + footerGap + footerHeight + bottomPadding;

      const scale = 2;
      canvas.width = width * scale;
      canvas.height = totalHeight * scale;

      ctx.scale(scale, scale);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, totalHeight);

      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 3;
      ctx.strokeRect(10, 10, width - 20, totalHeight - 20);

      // 1. Header báo cáo
      ctx.fillStyle = '#065F46';
      ctx.fillRect(15, 15, width - 30, 110);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 24px Arial, sans-serif';
      ctx.textAlign = 'center';

      let reportHeaderTitle = 'BÁO CÁO CÔNG NỢ TRONG NGÀY';
      if (activeFilter === 'duplicate') {
        reportHeaderTitle = 'BÁO CÁO ĐƠN NỢ TRÙNG TRONG NGÀY';
      } else if (activeFilter === 'debt') {
        reportHeaderTitle = 'BÁO CÁO ĐƠN NỢ MỚI TRONG NGÀY';
      } else if (activeFilter === 'payment') {
        reportHeaderTitle = 'BÁO CÁO THU TIỀN NỢ TRONG NGÀY';
      } else if (activeFilter === 'return') {
        reportHeaderTitle = 'BÁO CÁO TRẢ HÀNG TRONG NGÀY';
      } else if (activeFilter === 'edited') {
        reportHeaderTitle = 'BÁO CÁO ĐƠN ĐÃ SỬA TRONG NGÀY';
      }
      if (searchText && searchText.trim()) {
        reportHeaderTitle += ` (${searchText.trim()})`;
      }

      ctx.fillText(reportHeaderTitle, width / 2, 52);

      ctx.fillStyle = '#A7F3D0';
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText(`Ngày báo cáo: ${selectedDate}`, width / 2, 82);

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      ctx.fillStyle = '#E2E8F0';
      ctx.font = 'italic 12px Arial, sans-serif';
      ctx.fillText(`Thời gian xuất: ${timeStr}`, width / 2, 107);

      // 2. Hộp tóm tắt
      const boxW = (width - sidePadding * 2 - 20) / 3;

      if (activeFilter === 'duplicate') {
        const totalDupAmount = allDailyTx.reduce((sum, it) => sum + parseFloat(it.amount || 0), 0);
        ctx.fillStyle = '#FFFBEB';
        ctx.fillRect(sidePadding, boxY, boxW, boxH);
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sidePadding, boxY, boxW, boxH);

        ctx.fillStyle = '#92400E';
        ctx.font = 'bold 12.5px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('⚠️ TỔNG TIỀN ĐƠN TRÙNG', sidePadding + 14, boxY + 26);
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText(formatCurrency(totalDupAmount), sidePadding + 14, boxY + 54);

        const box2X = sidePadding + boxW + 10;
        ctx.fillStyle = '#EFF6FF';
        ctx.fillRect(box2X, boxY, boxW, boxH);
        ctx.strokeStyle = '#BFDBFE';
        ctx.strokeRect(box2X, boxY, boxW, boxH);

        ctx.fillStyle = '#1E40AF';
        ctx.font = 'bold 12.5px Arial, sans-serif';
        ctx.fillText('👥 KHÁCH HÀNG BỊ TRÙNG', box2X + 14, boxY + 26);
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText(`${duplicateCustomerCount} khách hàng`, box2X + 14, boxY + 54);

        const box3X = box2X + boxW + 10;
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(box3X, boxY, boxW, boxH);
        ctx.strokeStyle = '#CBD5E1';
        ctx.strokeRect(box3X, boxY, boxW, boxH);

        ctx.fillStyle = '#334155';
        ctx.font = 'bold 12.5px Arial, sans-serif';
        ctx.fillText('📋 TỔNG SỐ ĐƠN TRÙNG', box3X + 14, boxY + 26);
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText(`${allDailyTx.length} đơn nợ`, box3X + 14, boxY + 54);
      } else {
        const box2W = (width - sidePadding * 2 - 16) / 2;

        ctx.fillStyle = '#FEF2F2';
        ctx.fillRect(sidePadding, boxY, box2W, boxH);
        ctx.strokeStyle = '#FECACA';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sidePadding, boxY, box2W, boxH);

        ctx.fillStyle = '#991B1B';
        ctx.font = 'bold 12.5px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('🔴 ĐƠN NỢ MỚI TRONG NGÀY', sidePadding + 14, boxY + 26);
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText(formatCurrency(totalNewDebt), sidePadding + 14, boxY + 54);

        const box2X = sidePadding + box2W + 16;
        ctx.fillStyle = '#F0FDF4';
        ctx.fillRect(box2X, boxY, box2W, boxH);
        ctx.strokeStyle = '#BBF7D0';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(box2X, boxY, box2W, boxH);

        ctx.fillStyle = '#166534';
        ctx.font = 'bold 12.5px Arial, sans-serif';
        ctx.fillText('🟢 TIỀN ĐÃ THU TRONG NGÀY', box2X + 14, boxY + 26);
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText(formatCurrency(totalPayment), box2X + 14, boxY + 54);
      }

      // 3. Vẽ danh sách
      const drawColumn = (items, startX, colW, headerTitle) => {
        let colY = listStartY;

        ctx.fillStyle = '#1E293B';
        ctx.fillRect(startX, colY, colW, colHeaderHeight);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 14px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(headerTitle, startX + 14, colY + 26);

        colY += colHeaderHeight;

        if (items.length === 0) {
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(startX, colY, colW, rowHeight);
          ctx.strokeStyle = '#E2E8F0';
          ctx.strokeRect(startX, colY, colW, rowHeight);

          ctx.fillStyle = '#94A3B8';
          ctx.font = 'italic 13px Arial, sans-serif';
          ctx.fillText('Không có giao dịch nào.', startX + 14, colY + Math.round(rowHeight / 2) + 5);
          colY += rowHeight;
        } else {
          items.forEach((item, idx) => {
            const status = getItemStatus(item);
            const isDebt = item.type === 'debt';
            const isEdited = activeFilter === 'edited' && status === 'edited';
            const isReturnGoods = status === 'return';

            const isDuplicate = isItemDuplicateDebt(item);
            const palette = isDuplicate ? getDuplicatePalette(item) : null;
            const seqText = isDuplicate ? getItemDebtSequence(item) : '';

            if (isEdited) {
              ctx.fillStyle = idx % 2 === 0 ? '#FAF5FF' : '#F3E8FF';
              ctx.strokeStyle = '#D8B4FE';
            } else if (isReturnGoods) {
              ctx.fillStyle = idx % 2 === 0 ? '#FFF7ED' : '#FFEDD5';
              ctx.strokeStyle = '#FED7AA';
            } else if (isDebt) {
              if (isDuplicate && activeFilter === 'duplicate') {
                ctx.fillStyle = palette.canvasBgEven;
                ctx.strokeStyle = palette.canvasStroke;
              } else {
                ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#FEF2F2';
                ctx.strokeStyle = '#FECACA';
              }
            } else {
              ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F0FDF4';
              ctx.strokeStyle = '#BBF7D0';
            }

            ctx.fillRect(startX, colY, colW, rowHeight);
            ctx.strokeRect(startX, colY, colW, rowHeight);

            // 1. Tính toán trước số tiền (căn phải) và độ rộng để dành khoảng trống an toàn chống đè chữ
            const amountText = `${isDebt ? '+' : '-'}${formatCurrency(item.amount)}`;
            ctx.font = `bold ${fontSizeAmount}px Arial, sans-serif`;
            const amountWidth = ctx.measureText(amountText).width;

            // Khoảng trống an toàn dành riêng cho tên khách hàng
            const maxCustomerTitleWidth = Math.max(80, colW - 24 - amountWidth - 16);

            // 2. Tên khách hàng & Thẻ số thứ tự / Đơn nợ trùng (tự động co gọn bằng "..." trước số tiền)
            ctx.fillStyle = (isDuplicate && activeFilter === 'duplicate') ? palette.canvasText : '#0F172A';
            ctx.font = `bold ${fontSizeName}px Arial, sans-serif`;
            ctx.textAlign = 'left';
            const dupTag = isDuplicate ? ` [${seqText}]` : '';
            const prefix = `${item.globalIdx || idx + 1}. `;
            const titleText = fitCustomerTitleWithTag(ctx, prefix, item.customerName || '', dupTag, maxCustomerTitleWidth);
            ctx.fillText(titleText, startX + 12, colY + Math.round(rowHeight * 0.42));

            // 3. Tính toán thời gian (căn phải) và độ rộng an toàn cho chi tiết món thịt
            const itemTimeStr = formatItemTime(item);
            let timeWidth = 0;
            if (itemTimeStr) {
              ctx.font = `italic ${Math.max(9.5, fontSizeDetail - 1.5)}px Arial, sans-serif`;
              timeWidth = ctx.measureText(itemTimeStr).width;
            }
            const maxDetailWidth = Math.max(60, colW - 34 - (timeWidth > 0 ? timeWidth + 16 : 0));

            ctx.fillStyle = '#64748B';
            ctx.font = `${fontSizeDetail}px Arial, sans-serif`;
            const subText = fitTextWithEllipsis(ctx, item.details || '', maxDetailWidth);
            ctx.fillText(subText, startX + 22, colY + Math.round(rowHeight * 0.8));

            // 4. Vẽ số tiền (căn phải)
            if (isEdited) {
              ctx.fillStyle = '#7E22CE';
            } else if (isReturnGoods) {
              ctx.fillStyle = '#EA580C';
            } else if (isDebt) {
              ctx.fillStyle = '#DC2626';
            } else {
              ctx.fillStyle = '#16A34A';
            }

            ctx.font = `bold ${fontSizeAmount}px Arial, sans-serif`;
            ctx.textAlign = 'right';
            ctx.fillText(amountText, startX + colW - 12, colY + Math.round(rowHeight * 0.44));

            // 5. Vẽ thời gian (căn phải)
            if (itemTimeStr) {
              ctx.fillStyle = isEdited ? '#7E22CE' : '#64748B';
              ctx.font = `italic ${Math.max(9.5, fontSizeDetail - 1.5)}px Arial, sans-serif`;
              ctx.fillText(itemTimeStr, startX + colW - 12, colY + Math.round(rowHeight * 0.8));
            }
            ctx.textAlign = 'left';

            colY += rowHeight;
          });
        }
        return colY;
      };

      const colTitlePrefix = activeFilter === 'duplicate'
        ? '⚠️ DANH SÁCH ĐƠN NỢ TRÙNG'
        : activeFilter === 'debt'
          ? '🔴 DANH SÁCH ĐƠN NỢ MỚI'
          : activeFilter === 'payment'
            ? '🟢 DANH SÁCH THU TIỀN NỢ'
            : activeFilter === 'return'
              ? '🟠 DANH SÁCH TRẢ HÀNG'
              : activeFilter === 'edited'
                ? '🟣 DANH SÁCH ĐƠN ĐÃ SỬA'
                : '📝 DANH SÁCH GIAO DỊCH CÔNG NỢ TRONG NGÀY';

      if (!isTwoCol) {
        drawColumn(leftItems, leftColX, width - sidePadding * 2, `${colTitlePrefix} (${totalDailyCount} ${activeFilter === 'payment' || activeFilter === 'return' ? 'lượt' : 'đơn'})`);
      } else {
        drawColumn(leftItems, leftColX, colWidth, `${colTitlePrefix} (Phần 1 - ${leftItems.length} đơn)`);
        drawColumn(rightItems, rightColX, colWidth, `${colTitlePrefix} (Phần 2 - ${rightItems.length} đơn)`);
      }

      // 4. Footer
      const footerY1 = listStartY + listHeight + footerGap;
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sidePadding, footerY1);
      ctx.lineTo(width - sidePadding, footerY1);
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = '12px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Hệ thống Quản lý Giao dịch & Công nợ Sạp thịt', width / 2, footerY1 + 22);
      ctx.fillText('Cảm ơn bạn đã tin dùng dịch vụ!', width / 2, footerY1 + 40);

      // Mở modal xuất báo cáo xem trước và tải/gửi Zalo theo đúng chuẩn rules
      const dataUrl = canvas.toDataURL('image/png');
      const filterFileSuffixMap = {
        all: '',
        duplicate: '_DonTrung',
        debt: '_DonNoMoi',
        payment: '_ThuNo',
        return: '_TraHang',
        edited: '_DaSua',
      };
      const fSuffix = filterFileSuffixMap[activeFilter] || (activeFilter ? `_${activeFilter}` : '');
      const sSuffix = searchText && searchText.trim() ? `_Tim_${searchText.trim().replace(/\s+/g, '_')}` : '';
      const fileName = `BaoCao_CongNo_Ngay_${selectedDate.replace(/\//g, '_')}${fSuffix}${sSuffix}.png`;

      const isDup = activeFilter === 'duplicate';
      const totalDupAmount = isDup ? allDailyTx.reduce((sum, it) => sum + parseFloat(it.amount || 0), 0) : 0;

      exportDailyReportModalRef.current?.open({
        selectedDate,
        customImageUri: dataUrl,
        customTitle: isDup ? '📸 XUẤT BÁO CÁO ĐƠN NỢ TRÙNG' : `📸 XUẤT ${reportHeaderTitle.toUpperCase()}`,
        customFileName: fileName,
        customStats: isDup ? {
          type: 'duplicate',
          totalDupAmount,
          duplicateCustomerCount,
          duplicateCount: allDailyTx.length,
        } : null,
      });
    } catch (err) {
      console.error('[EXPORT IMAGE ERROR]', err);
      showGlobalToast('Đã xảy ra lỗi khi tạo ảnh báo cáo.', 'error');
    }
  };

  // Xử lý xuất báo cáo ngày:
  // - Nếu không có bộ lọc: mở modal bảng kê hóa đơn đẹp như ảnh 2 (ExportDailyReportModal)
  // - Nếu có bộ lọc (lọc trùng, lọc nợ, thu nợ, trả hàng, đã sửa, hoặc tìm kiếm): xuất ảnh trực tiếp theo giao diện canvas có bộ lọc
  const handleExportDailyReportImage = () => {
    const hasFilter = activeFilter !== 'all' || Boolean(searchText && searchText.trim());
    if (hasFilter) {
      handleExportFilteredDailyReportImage();
    } else {
      exportDailyReportModalRef.current?.open({
        selectedDate,
        rawTransactions,
        rawPayments,
        rawCustomers,
      });
    }
  };

  // Xử lý mở Modal xem trước & chia sẻ trọn bộ 3 ảnh: Báo cáo công nợ ngày, Khách quen sót đơn, Đơn nợ trùng
  const handleExportDailyBundle = () => {
    dailyBundlePreviewModalRef.current?.open({
      selectedDate,
      transactions: (currentTransactions && currentTransactions.length > 0) ? currentTransactions : rawTransactions,
      payments: (currentPayments && currentPayments.length > 0) ? currentPayments : rawPayments,
      customers: rawCustomers,
    });
  };

  // Xử lý chuyển đổi bộ lọc trạng thái và tự động xóa từ khóa tìm kiếm trong ô search
  const handleFilterToggle = (filterType) => {
    setSearchText('');
    setActiveFilter(prev => (prev === filterType ? 'all' : filterType));
  };

  return (
    <>
      <SmoothModal visible={visible} onClose={() => setVisible(false)}>
        <View style={styles.modalView}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>
              {activeFilter === 'duplicate'
                ? `⚠️ ĐƠN NỢ NGHI TRÙNG (${selectedDate})`
                : (activeReportTab === 'day' ? '📊 THỐNG KÊ CÔNG NỢ TRONG NGÀY' : '📊 THỐNG KÊ CÔNG NỢ THEO THÁNG')}
            </Text>
            <TouchableOpacity style={styles.closeHeaderBtn} onPress={() => setVisible(false)}>
              <Text style={styles.closeHeaderBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Thanh chọn tab thống kê */}
          <View style={styles.tabContainer}>
            <TouchableOpacity
              style={[styles.tabButton, activeReportTab === 'day' && styles.tabButtonActive]}
              onPress={() => {
                setActiveReportTab('day');
                setError('');
                setActiveFilter('all');
                setSearchText('');
                fetchReportData(selectedDate, selectedMonth, 'day');
              }}
            >
              <Text style={[styles.tabButtonText, activeReportTab === 'day' && styles.tabButtonTextActive]}>
                📅 Theo ngày
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabButton, activeReportTab === 'month' && styles.tabButtonActive]}
              onPress={() => {
                setActiveReportTab('month');
                setError('');
                setActiveFilter('all');
                setSearchText('');
                fetchReportData(selectedDate, selectedMonth, 'month');
              }}
            >
              <Text style={[styles.tabButtonText, activeReportTab === 'month' && styles.tabButtonTextActive]}>
                📅 Theo tháng
              </Text>
            </TouchableOpacity>
          </View>

          {/* Bộ chọn thời gian (Ngày hoặc Tháng) */}
          {activeReportTab === 'day' ? (
            <View style={styles.datePickerContainer}>
              <DatePickerInput
                value={selectedDate}
                onChange={handleDateChange}
                allowFuture={true}
                dense={true}
              />
            </View>
          ) : (
            <View style={styles.datePickerContainer}>
              <Text style={styles.sectionLabel}>Chọn tháng xem thống kê:</Text>
              <View style={styles.monthSelectorRow}>
                <TouchableOpacity style={styles.monthSelectorArrow} onPress={handlePrevMonth}>
                  <Text style={styles.monthSelectorArrowText}>◀</Text>
                </TouchableOpacity>
                <View style={styles.monthValueContainer}>
                  <Text style={styles.monthValueText}>Tháng {selectedMonth}</Text>
                </View>
                <TouchableOpacity style={styles.monthSelectorArrow} onPress={handleNextMonth}>
                  <Text style={styles.monthSelectorArrowText}>▶</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Thanh tìm kiếm nhanh dạng text */}
          {!loading && !error && (
            <View style={styles.searchContainer}>
              <TextInput
                style={styles.searchInput}
                placeholder="🔍 Tìm theo tên khách, loại thịt hoặc số tiền..."
                placeholderTextColor={COLORS.textLight}
                value={searchText}
                onChangeText={setSearchText}
              />
              {searchText ? (
                <TouchableOpacity style={styles.clearSearch} onPress={() => setSearchText('')}>
                  <Text style={styles.clearSearchText}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={COLORS.primary} />
              <Text style={styles.loadingText}>Đang tổng hợp dữ liệu...</Text>
            </View>
          ) : error ? (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>⚠️ {error}</Text>
              <TouchableOpacity
                style={[styles.button, styles.retryButton]}
                onPress={() => fetchReportData()}
              >
                <Text style={styles.retryButtonText}>TẢI LẠI DỮ LIỆU</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.mainContent}>
              {/* Hộp tổng kết: Tab ngày hiển thị 2 ô nhanh, Tab tháng hiển thị lưới 4 chỉ số tài chính & sản lượng thịt */}
              {activeReportTab === 'month' ? (
                <View style={styles.monthlySummaryGrid}>
                  {/* Hàng 1: Tiền hàng & Tiền đã thu */}
                  <View style={styles.monthlySummaryRow}>
                    <TouchableOpacity
                      style={[
                        styles.monthlyStatCard,
                        styles.debtBox,
                        activeFilter === 'all' && styles.activeStatCardAll,
                      ]}
                      onPress={() => setActiveFilter('all')}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.monthlyStatLabel}>🔴 TIỀN HÀNG THÁNG</Text>
                      <Text style={[styles.monthlyStatValue, { color: '#DC2626' }]}>
                        {formatCurrency(monthlyData.totalPurchase)}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.monthlyStatCard,
                        styles.paymentBox,
                        activeFilter === 'payment' && styles.activePaymentBox,
                      ]}
                      onPress={() => handleFilterToggle('payment')}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.monthlyStatLabel}>🟢 TIỀN ĐÃ THU</Text>
                      <Text style={[styles.monthlyStatValue, { color: '#16A34A' }]}>
                        {formatCurrency(monthlyData.totalPaid)}
                      </Text>
                      {monthlyData.totalPaidForPriorMonth > 0 && (
                        <Text style={styles.monthlyStatSubValue} numberOfLines={1}>
                          T{selectedMonth ? parseInt(selectedMonth.split('/')[0], 10) : ''}: {formatShortAmount(monthlyData.totalPaidForThisMonth)} • Tồn cũ: {formatShortAmount(monthlyData.totalPaidForPriorMonth)}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* Hàng 2: Trả hàng & Còn nợ tháng này */}
                  <View style={styles.monthlySummaryRow}>
                    <View style={[styles.monthlyStatCard, styles.returnBox]}>
                      <Text style={styles.monthlyStatLabel}>🟠 TIỀN TRẢ HÀNG</Text>
                      <Text style={[styles.monthlyStatValue, { color: '#EA580C' }]}>
                        {formatCurrency(monthlyData.totalReturn)}
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.monthlyStatCard,
                        monthlyData.remainingDebt > 0 ? styles.remainingBoxDebt : styles.remainingBoxZero,
                        activeFilter === 'debt' && styles.activeDebtBox,
                      ]}
                      onPress={() => handleFilterToggle('debt')}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.monthlyStatLabel}>
                        {monthlyData.remainingDebt > 0 ? '🔵 CÒN NỢ THÁNG NÀY' : '✅ ĐÃ THU ĐỦ THÁNG'}
                      </Text>
                      <Text style={[
                        styles.monthlyStatValue,
                        { color: monthlyData.remainingDebt > 0 ? '#2563EB' : '#16A34A' }
                      ]}>
                        {formatCurrency(monthlyData.remainingDebt)}
                      </Text>
                      {monthlyData.cashFlowDiff !== monthlyData.remainingDebt && (
                        <Text style={styles.monthlyStatSubValue} numberOfLines={1}>
                          Chênh lệch Bán - Thu: {formatCurrency(monthlyData.cashFlowDiff)}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* Thanh tóm tắt sản lượng thịt bán ra trong tháng */}
                  <TouchableOpacity
                    style={styles.meatBarContainer}
                    onPress={() => setShowMeatSummary(prev => !prev)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.meatBarLeft}>
                      <Text style={styles.meatBarIcon}>🥩</Text>
                      <Text style={styles.meatBarText}>
                        Sản lượng thịt:{' '}
                        <Text style={styles.meatBarHighlight}>
                          {monthlyData.totalMeatKg.toLocaleString('vi-VN')} kg
                        </Text>
                        {monthlyData.meatSummaryList.length > 0 ? ` (${monthlyData.meatSummaryList.length} món thịt)` : ''}
                      </Text>
                    </View>
                    <Text style={styles.meatBarToggleText}>
                      {showMeatSummary ? '▲ Thu gọn' : '▼ Xem món thịt'}
                    </Text>
                  </TouchableOpacity>

                  {/* Bảng chi tiết sản lượng từng loại thịt (Lưới 2 cột Mobile-First) */}
                  {showMeatSummary && monthlyData.meatSummaryList.length > 0 && (
                    <View style={styles.meatDetailGrid}>
                      {monthlyData.meatSummaryList.map((mItem, mIdx) => (
                        <View key={mItem.name || mIdx} style={styles.meatDetailItem}>
                          <Text style={styles.meatDetailName} numberOfLines={1}>
                            {mItem.name}
                          </Text>
                          <Text style={styles.meatDetailStats}>
                            <Text style={styles.meatDetailKg}>
                              {mItem.quantity.toLocaleString('vi-VN')} kg
                            </Text>
                            {mItem.amount > 0 ? ` • ${formatCurrency(mItem.amount)}` : ''}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Bộ lọc trạng thái đối soát khách hàng trong tháng */}
                  <View style={styles.monthlyFilterPillsRow}>
                    <TouchableOpacity
                      style={[styles.filterPill, activeFilter === 'all' && styles.filterPillActive]}
                      onPress={() => setActiveFilter('all')}
                    >
                      <Text style={[styles.filterPillText, activeFilter === 'all' && styles.filterPillTextActive]}>
                        Tất cả ({monthlyData.customerList.length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.filterPill, activeFilter === 'debt' && styles.filterPillActiveDebt]}
                      onPress={() => handleFilterToggle('debt')}
                    >
                      <Text style={[styles.filterPillText, activeFilter === 'debt' && styles.filterPillTextActiveDebt]}>
                        🔴 Còn nợ ({monthlyData.customerList.filter(c => c.remainingInMonth > 0).length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.filterPill, activeFilter === 'payment' && styles.filterPillActivePaid]}
                      onPress={() => handleFilterToggle('payment')}
                    >
                      <Text style={[styles.filterPillText, activeFilter === 'payment' && styles.filterPillTextActivePaid]}>
                        🟢 Đã xong ({monthlyData.customerList.filter(c => c.isFullyPaid).length})
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.summaryContainer}>
                  <TouchableOpacity
                    style={[
                      styles.summaryBox,
                      styles.debtBox,
                      activeFilter === 'debt' && styles.activeDebtBox,
                      activeFilter !== 'all' && activeFilter !== 'debt' && styles.inactiveBox
                    ]}
                    onPress={() => handleFilterToggle('debt')}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.summaryBoxLabel}>🔴 Nợ phát sinh</Text>
                    <Text style={styles.summaryBoxValue}>{formatCurrency(totalDebtCreated)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.summaryBox,
                      styles.paymentBox,
                      activeFilter === 'payment' && styles.activePaymentBox,
                      activeFilter !== 'all' && activeFilter !== 'payment' && styles.inactiveBox
                    ]}
                    onPress={() => handleFilterToggle('payment')}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.summaryBoxLabel}>🟢 Tiền đã thu</Text>
                    <Text style={styles.summaryBoxValue}>{formatCurrency(totalPaymentReceived)}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Banner cảnh báo phát hiện trùng đơn trong ngày */}
              {activeReportTab === 'day' && duplicateDebtItems.length > 0 && (
                <View style={styles.duplicateBanner}>
                  <View style={styles.duplicateBannerLeft}>
                    <Text style={styles.duplicateBannerTitle}>
                      ⚠️ Phát hiện {duplicateDebtItems.length} đơn trùng ({duplicateCustomerCount} khách có từ 2 đơn nợ)
                    </Text>
                    <Text style={styles.duplicateBannerDesc}>
                      Kiểm tra tránh trường hợp ghi nợ 2 lần cho cùng một khách hàng
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.duplicateBannerBtn,
                      activeFilter === 'duplicate' && styles.duplicateBannerBtnActive
                    ]}
                    onPress={() => handleFilterToggle('duplicate')}
                    activeOpacity={0.7}
                  >
                    <Text style={[
                      styles.duplicateBannerBtnText,
                      activeFilter === 'duplicate' && styles.duplicateBannerBtnTextActive
                    ]}>
                      {activeFilter === 'duplicate' ? 'Xem tất cả' : 'Lọc xem ngay'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Thanh công cụ chọn nhiều để xóa hàng loạt khi đang lọc đơn trùng */}
              {activeReportTab === 'day' && activeFilter === 'duplicate' && (
                <View style={styles.duplicateBulkBar}>
                  <View style={styles.duplicateBulkBarTop}>
                    <Text style={styles.duplicateBulkCountText} numberOfLines={1}>
                      Đã chọn:{' '}
                      <Text style={styles.duplicateBulkCountHighlight}>
                        {selectedDuplicateDebtIds.size}
                      </Text>
                      /{displayItems.filter((it) => it.type === 'debt').length} đơn
                      {selectedDuplicateDebtIds.size > 0 ? (
                        <Text style={styles.duplicateBulkAmountText}>
                          {' '}({formatCurrency(
                            displayItems
                              .filter((it) => it.type === 'debt' && selectedDuplicateDebtIds.has(it.id))
                              .reduce((sum, it) => sum + Number(it.amount || 0), 0)
                          )})
                        </Text>
                      ) : null}
                    </Text>

                    <TouchableOpacity
                      style={[
                        styles.duplicateBulkDeleteBtn,
                        selectedDuplicateDebtIds.size === 0 && styles.duplicateBulkDeleteBtnDisabled,
                      ]}
                      onPress={handleBulkDeleteDuplicates}
                      disabled={selectedDuplicateDebtIds.size === 0 || isBulkDeleting}
                      activeOpacity={0.7}
                    >
                      {isBulkDeleting ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Text style={styles.duplicateBulkDeleteBtnText}>
                          🗑️ Xóa đã chọn ({selectedDuplicateDebtIds.size})
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  <View style={styles.duplicateBulkActionsRow}>
                    <TouchableOpacity
                      style={styles.duplicateBulkQuickBtn}
                      onPress={handleToggleSelectAllDuplicates}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.duplicateBulkQuickBtnText}>
                        {selectedDuplicateDebtIds.size > 0 && selectedDuplicateDebtIds.size === displayItems.filter((it) => it.type === 'debt').length
                          ? '✕ Bỏ chọn tất cả'
                          : '✓ Chọn tất cả'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.duplicateBulkQuickBtn, styles.duplicateBulkSmartBtn]}
                      onPress={handleSmartSelectDuplicates}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.duplicateBulkQuickBtnText, styles.duplicateBulkSmartBtnText]}>
                        ⚡ Tự chọn đơn trùng thừa (giữ 1)
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Ô chú thích 4 màu trạng thái giao dịch (bấm để lọc nhanh) */}
              {activeReportTab === 'day' && (
                <View style={styles.legendContainer}>
                  <TouchableOpacity
                    style={[
                      styles.legendBadge,
                      styles.legendBadgeEdited,
                      activeFilter === 'edited' && styles.legendBadgeActive
                    ]}
                    onPress={() => handleFilterToggle('edited')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.legendDot, { backgroundColor: '#8B5CF6' }]} />
                    <Text style={[styles.legendText, { color: '#7E22CE' }]}>Đã sửa</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.legendBadge,
                      styles.legendBadgeReturn,
                      activeFilter === 'return' && styles.legendBadgeActive
                    ]}
                    onPress={() => handleFilterToggle('return')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.legendDot, { backgroundColor: '#EA580C' }]} />
                    <Text style={[styles.legendText, { color: '#EA580C' }]}>Trả hàng</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.legendBadge,
                      styles.legendBadgePayment,
                      activeFilter === 'payment' && styles.legendBadgeActive
                    ]}
                    onPress={() => handleFilterToggle('payment')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.legendDot, { backgroundColor: '#16A34A' }]} />
                    <Text style={[styles.legendText, { color: '#16A34A' }]}>Thu nợ</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.legendBadge,
                      styles.legendBadgeDebt,
                      activeFilter === 'debt' && styles.legendBadgeActive
                    ]}
                    onPress={() => handleFilterToggle('debt')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.legendDot, { backgroundColor: '#DC2626' }]} />
                    <Text style={[styles.legendText, { color: '#DC2626' }]}>Đơn nợ mới</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Tiêu đề danh sách chi tiết / bảng đối soát */}
              <Text style={styles.listTitle}>
                {activeReportTab === 'month'
                  ? `📝 Bảng đối soát khách hàng trong tháng (${displayItems.length} khách):`
                  : `📝 Danh sách chi tiết (${displayItems.length}):`}
              </Text>

              {displayItems.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>
                    {activeReportTab === 'day'
                      ? 'Không có giao dịch công nợ phát sinh trong ngày này.'
                      : 'Không có dữ liệu công nợ phát sinh trong tháng này.'}
                  </Text>
                </View>
              ) : activeReportTab === 'month' ? (
                // BẢNG ĐỐI SOÁT KHÁCH HÀNG TRONG THÁNG (TABLE VIEW CHUẨN MẬT ĐỘ CAO)
                <View style={styles.tableWrapper}>
                  <View style={styles.tableHeaderRow}>
                    <Text style={[styles.tableHeaderCell, { width: 34, textAlign: 'center' }]}>STT</Text>
                    <Text style={[styles.tableHeaderCell, { flex: 1.8 }]}>KHÁCH HÀNG</Text>
                    <Text style={[styles.tableHeaderCell, { flex: 1.4, textAlign: 'right' }]}>TIỀN HÀNG</Text>
                    <Text style={[styles.tableHeaderCell, { flex: 1.3, textAlign: 'right' }]}>ĐÃ THU</Text>
                    <Text style={[styles.tableHeaderCell, { flex: 1.5, textAlign: 'right' }]}>CÒN NỢ</Text>
                    <Text style={[styles.tableHeaderCell, { width: 44, textAlign: 'center' }]}>ẢNH</Text>
                  </View>

                  <ScrollView
                    style={styles.scrollList}
                    contentContainerStyle={styles.scrollListContent}
                    showsVerticalScrollIndicator={false}
                  >
                    {displayItems.map((cItem, cIdx) => {
                      const isZebra = cIdx % 2 === 1;
                      const hasDebt = cItem.remainingInMonth > 0;
                      return (
                        <View
                          key={cItem.customerId || cIdx}
                          style={[
                            styles.tableRow,
                            isZebra && styles.tableRowZebra,
                            hasDebt && styles.tableRowHasDebt,
                          ]}
                        >
                          {/* Cột 1: STT */}
                          <Text style={[styles.tableCellText, { width: 34, textAlign: 'center', color: '#94A3B8' }]}>
                            {cIdx + 1}
                          </Text>

                          {/* Cột 2: Tên khách hàng & SĐT */}
                          <View style={{ flex: 1.8, paddingRight: 4 }}>
                            <Text style={styles.tableCustomerName} numberOfLines={1}>
                              {cItem.customerName}
                            </Text>
                            {cItem.phone ? (
                              <Text style={styles.tableCustomerPhone} numberOfLines={1}>
                                {cItem.phone}
                              </Text>
                            ) : null}
                          </View>

                          {/* Cột 3: Tiền hàng & tiền trả hàng nếu có */}
                          <View style={{ flex: 1.4, alignItems: 'flex-end', paddingRight: 4 }}>
                            <Text style={styles.tablePurchaseText} numberOfLines={1}>
                              {formatCurrency(cItem.totalPurchase)}
                            </Text>
                            {cItem.totalReturn > 0 ? (
                              <Text style={styles.tableReturnSubText} numberOfLines={1}>
                                ↩ -{formatCurrency(cItem.totalReturn)}
                              </Text>
                            ) : null}
                          </View>

                          {/* Cột 4: Đã thu */}
                          <View style={{ flex: 1.3, alignItems: 'flex-end', paddingRight: 4 }}>
                            <Text style={styles.tablePaidText} numberOfLines={1}>
                              {cItem.totalPaid > 0 ? formatCurrency(cItem.totalPaid) : '0 đ'}
                            </Text>
                          </View>

                          {/* Cột 5: Còn nợ */}
                          <View style={{ flex: 1.5, alignItems: 'flex-end', paddingRight: 4 }}>
                            {hasDebt ? (
                              <Text style={styles.tableDebtText} numberOfLines={1}>
                                {formatCurrency(cItem.remainingInMonth)}
                              </Text>
                            ) : (
                              <View style={styles.paidBadgePill}>
                                <Text style={styles.paidBadgeText}>✓ ĐÃ XONG</Text>
                              </View>
                            )}
                          </View>

                          {/* Cột 6: Nút Xuất ảnh công nợ khách */}
                          <View style={{ width: 44, alignItems: 'center', justifyContent: 'center' }}>
                            <TouchableOpacity
                              style={styles.tableActionIconBtn}
                              onPress={() => onExportDebt?.(cItem.customerId, selectedMonth)}
                              activeOpacity={0.7}
                              title="Xuất ảnh công nợ"
                            >
                              <Text style={styles.tableActionIconText}>📸</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : (
                // Hiển thị danh sách chi tiết ngày 1 phần tử 1 hàng (full-width)
                <ScrollView
                  style={styles.scrollList}
                  contentContainerStyle={styles.scrollListContent}
                  showsVerticalScrollIndicator={false}
                >
                  {displayItems.map((item) => {
                    const status = getItemStatus(item);
                    const isDebt = item.type === 'debt';
                    const isEdited = status === 'edited';
                    const isReturnGoods = status === 'return';
                    const isDuplicate = isItemDuplicateDebt(item);
                    const palette = isDuplicate ? getDuplicatePalette(item) : null;
                    const seqText = isDuplicate ? getItemDebtSequence(item) : '';
                    const isSelected = selectedDuplicateDebtIds.has(item.id);
                    const isRecurring = Boolean(
                      isDebt && (
                        item.isRecurring ||
                        item.rawObj?.isRecurring ||
                        item.rawObj?.recurringDebtId ||
                        (typeof item.note === 'string' && /cố định/i.test(item.note)) ||
                        (typeof item.rawObj?.note === 'string' && /cố định/i.test(item.rawObj.note))
                      )
                    );

                    const isReturnItem = isReturnPayment(item);
                    let displayDetails = item.details ? cleanDisplayNote(item.details) : '';
                    if (isReturnItem && displayDetails) {
                      displayDetails = formatReturnOrImportDisplayNote(displayDetails);
                    }

                    return (
                    <View
                      key={item.id}
                      style={[
                        styles.itemCard,
                        isEdited
                          ? styles.itemCardEdited
                          : isReturnGoods 
                            ? styles.itemCardReturnGoods 
                            : isDebt 
                              ? (isDuplicate && activeFilter === 'duplicate'
                                  ? [
                                      styles.itemCardDuplicate,
                                      {
                                        backgroundColor: palette.cardBg,
                                        borderColor: palette.borderColor,
                                        borderLeftColor: palette.borderLeftColor,
                                      },
                                      isSelected && styles.duplicateCardSelected,
                                    ]
                                  : styles.itemCardDebt)
                              : styles.itemCardPayment
                      ]}
                    >
                      <View style={styles.itemHeader}>
                        <View style={styles.customerNameRow}>
                          {/* Ô checkbox chọn đơn nợ trùng khi ở chế độ xem trùng */}
                          {activeFilter === 'duplicate' && isDebt && (
                            <TouchableOpacity
                              style={[
                                styles.duplicateItemCheckbox,
                                isSelected && styles.duplicateItemCheckboxSelected,
                              ]}
                              onPress={() => toggleSelectDuplicateItem(item.id)}
                              activeOpacity={0.7}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              {isSelected ? (
                                <Text style={styles.duplicateItemCheckmark}>✓</Text>
                              ) : null}
                            </TouchableOpacity>
                          )}

                          <Text style={styles.customerName}>{item.customerName}</Text>

                          {/* Tag hiển thị thứ tự đơn trùng của khách hàng */}
                          {isDuplicate && activeFilter === 'duplicate' && seqText ? (
                            <View style={[styles.seqBadge, isSelected && styles.seqBadgeSelected]}>
                              <Text style={[styles.seqBadgeText, isSelected && styles.seqBadgeTextSelected]}>
                                {seqText}
                              </Text>
                            </View>
                          ) : null}

                          {/* Huy hiệu đánh dấu đơn đã chọn sẽ xóa */}
                          {isSelected && (
                            <View style={styles.selectedToDeleteBadge}>
                              <Text style={styles.selectedToDeleteText}>Sẽ xóa</Text>
                            </View>
                          )}

                          {isRecurring && (
                            <View style={styles.recurringTag}>
                              <Text style={styles.recurringTagText}>📌 Đơn cố định</Text>
                            </View>
                          )}
                          {/* Nút Xem ảnh/video hóa đơn hoặc đơn trả hàng bên cạnh nút Sửa */}
                          {(isDebt || isReturnGoods || (item.invoices?.length > 0 || item.rawObj?.invoices?.length > 0)) && (() => {
                            const invList = item.invoices || item.rawObj?.invoices || [];
                            const invCount = invList.length;
                            const hasVideo = invList.some(
                              (inv) => inv.fileType === 'video' || (inv.imageUrl && /\.(mp4|mov|webm|avi|m4v)(\?.*)?$/i.test(inv.imageUrl))
                            );
                            const btnLabel = hasVideo ? 'Xem ảnh/video' : 'Xem ảnh';

                            return (
                              <TouchableOpacity
                                style={[
                                  styles.itemImageBtn,
                                  invCount > 0
                                    ? styles.itemImageBtnActive
                                    : styles.itemImageBtnEmpty,
                                ]}
                                onPress={() => handleViewItemImages(item)}
                                activeOpacity={0.7}
                                title={invCount > 0
                                  ? `Xem ${invCount} ${hasVideo ? 'ảnh/video' : 'ảnh'}`
                                  : (isReturnGoods ? 'Chưa có ảnh/video trả hàng' : 'Chưa có ảnh hóa đơn')}
                              >
                                <Text
                                  style={[
                                    styles.itemImageBtnText,
                                    invCount > 0
                                      ? styles.itemImageBtnActiveText
                                      : styles.itemImageBtnEmptyText,
                                  ]}
                                >
                                  {btnLabel}{invCount > 0 ? ` (${invCount})` : ''}
                                </Text>
                              </TouchableOpacity>
                            );
                          })()}

                          {item.isPaymentBatch ? (
                            <TouchableOpacity
                              style={styles.batchExpandBtn}
                              onPress={() =>
                                setExpandedPaymentBatchIds((prev) => ({
                                  ...prev,
                                  [item.id]: !prev[item.id],
                                }))
                              }
                              activeOpacity={0.7}
                            >
                              <Text style={styles.batchExpandBtnText}>
                                {expandedPaymentBatchIds[item.id]
                                  ? `Thu gọn (${item.batchCount} ${item.batchUnitLabel || 'ngày'}) ▴`
                                  : `Chi tiết (${item.batchCount} ${item.batchUnitLabel || 'ngày'}) ▾`}
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <>
                              <TouchableOpacity
                                style={styles.itemEditBtn}
                                onPress={() => {
                                  if (isDebt && onEditTransaction) {
                                    onEditTransaction(item.rawObj || item);
                                  } else if (!isDebt && onEditPayment) {
                                    onEditPayment(item.rawObj || item);
                                  }
                                }}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.itemEditBtnText}>Sửa</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={styles.itemDeleteBtn}
                                onPress={() => handleDeleteItem(item)}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.itemDeleteBtnText}>Xóa</Text>
                              </TouchableOpacity>
                            </>
                          )}
                        </View>

                        <View style={styles.itemAmountContainer}>
                          <Text style={[
                            styles.itemAmount, 
                            isEdited
                              ? styles.amountEdited
                              : isReturnGoods 
                                ? styles.amountReturnGoods 
                                : isDebt 
                                  ? styles.amountDebt 
                                  : styles.amountPayment
                          ]}>
                            {isDebt ? '+' : '-'}{formatCurrency(item.amount)}
                          </Text>
                          <Text style={[
                            styles.itemTimeText,
                            isEdited && styles.itemTimeTextEdited
                          ]}>
                            🕒 {formatItemTime(item)}
                          </Text>
                        </View>
                      </View>

                      {displayDetails ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={[styles.itemDetails, { flex: 1 }]} numberOfLines={2}>
                    {isDebt ? '🥩 ' : isReturnItem ? '↩️ ' : '💵 '}
                    {renderDetailsWithBoldWeight(displayDetails)}
                  </Text>
                </View>
              ) : null}

              {/* Danh sách các ngày con khi mở rộng đợt thu nợ gộp */}
              {item.isPaymentBatch && expandedPaymentBatchIds[item.id] && (
                <View style={styles.batchSubListBox}>
                  {(item.batchItems || []).map((sub) => (
                    <View key={sub.id} style={styles.batchSubRow}>
                      <View style={styles.batchSubLeft}>
                        <Text style={[styles.batchSubDate, { flex: 1, marginRight: 6 }]} numberOfLines={1}>
                          • {item.isGroupPaymentBatch
                            ? (sub.customerName || 'Khách hàng')
                            : (sub._debtDateInfo?.fullDate || sub._debtDateInfo?.shortDate || 'Ngày nợ')}
                        </Text>
                        <Text style={styles.batchSubAmt}>-{formatCurrency(sub.amount)}</Text>
                      </View>
                      <View style={styles.batchSubActions}>
                        <TouchableOpacity
                          style={styles.batchSubEditBtn}
                          onPress={() => onEditPayment && onEditPayment(sub.rawObj || sub)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.batchSubEditText}>Sửa</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.batchSubDelBtn}
                          onPress={() => handleDeleteItem(sub)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.batchSubDelText}>Xóa</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
                })}
        </ScrollView>
            )}
      </View>
        )}

      {/* Nhóm nút hành động dưới đáy */}
      <View style={styles.footerButtons}>
        {activeReportTab === 'day' && activeFilter === 'duplicate' && selectedDuplicateDebtIds.size > 0 && (
          <TouchableOpacity
            style={styles.bulkDeleteFooterBtn}
            onPress={handleBulkDeleteDuplicates}
            disabled={isBulkDeleting}
            activeOpacity={0.7}
          >
            {isBulkDeleting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.bulkDeleteFooterBtnText} numberOfLines={1}>
                🗑️ XÓA {selectedDuplicateDebtIds.size} ĐƠN ĐÃ CHỌN
              </Text>
            )}
          </TouchableOpacity>
        )}

        {activeReportTab === 'day' && (
          <>
            <TouchableOpacity
              style={styles.exportBundleBtn}
              onPress={handleExportDailyBundle}
              activeOpacity={0.7}
            >
              <Text style={styles.exportBundleBtnText} numberOfLines={1}>
                📦 TRỌN BỘ 4 ẢNH
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportReportBtn}
              onPress={handleExportDailyReportImage}
              activeOpacity={0.7}
            >
              <Text style={styles.exportReportBtnText} numberOfLines={1}>
                {activeFilter === 'duplicate'
                  ? '📸 XUẤT BÁO CÁO ĐƠN TRÙNG'
                  : activeFilter === 'debt'
                    ? '📸 XUẤT BÁO CÁO ĐƠN NỢ'
                    : activeFilter === 'payment'
                      ? '📸 XUẤT BÁO CÁO THU NỢ'
                      : activeFilter === 'return'
                        ? '📸 XUẤT BÁO CÁO TRẢ HÀNG'
                        : activeFilter === 'edited'
                          ? '📸 XUẤT BÁO CÁO ĐÃ SỬA'
                          : searchText && searchText.trim()
                            ? `📸 XUẤT BÁO CÁO (${searchText.trim()})`
                            : '📸 XUẤT BÁO CÁO NGÀY'}
              </Text>
            </TouchableOpacity>
          </>
        )}

        {activeReportTab === 'month' && (
          <TouchableOpacity
            style={styles.exportReportBtn}
            onPress={handleExportImage}
            activeOpacity={0.7}
          >
            <Text style={styles.exportReportBtnText} numberOfLines={1}>
              📸 XUẤT ẢNH BÁO CÁO THÁNG
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.closeButtonNew}
          onPress={() => setVisible(false)}
          activeOpacity={0.7}
        >
          <Text style={styles.closeButtonTextNew}>ĐÓNG LẠI</Text>
        </TouchableOpacity>
      </View>
    </View >
    </SmoothModal >
  {/* Modal xuất báo cáo ngày dạng bảng hóa đơn */ }
  < ExportDailyReportModal ref = { exportDailyReportModalRef } />
    {/* Modal tải ảnh hóa đơn */ }
    < InvoiceImageUploadModal
ref = { invoiceImageUploadModalRef }
onSuccess = {() => {
  fetchReportData();
  if (onRefresh) onRefresh();
}}
      />
{/* Modal xem ảnh hóa đơn phóng to */ }
<InvoiceImageViewerModal ref={invoiceImageViewerModalRef} />
{/* Modal xem trước & chia sẻ trọn bộ 3 ảnh ngày kèm ảnh dài chống lỗi Zalo Mobile */ }
<DailyBundlePreviewModal ref={dailyBundlePreviewModalRef} />
{/* Popup xác nhận xóa - render sau cùng để luôn ở trên cùng */ }
<PopupModal ref={popupModalRef} />
    </>
  );
});

export default DailyReportModal;

const styles = StyleSheet.create({
  modalView: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    marginTop: 10,
    maxHeight: '96%',
    flex: 1,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  modalTitle: {
    fontSize: 14.5,
    fontWeight: FONTS.weightBold,
    color: COLORS.text,
    flex: 1,
  },
  closeHeaderBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },
  closeHeaderBtnText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#64748B',
  },
  customerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 6,
    flexWrap: 'wrap',
  },
  datePickerContainer: {
    marginBottom: 6,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    marginBottom: 5,
  },
  loadingContainer: {
    paddingVertical: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 8,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  errorContainer: {
    paddingVertical: 25,
    alignItems: 'center',
  },
  errorText: {
    color: COLORS.dangerDark,
    backgroundColor: COLORS.dangerLight,
    padding: 8,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 10,
    width: '100%',
  },
  mainContent: {
    flexDirection: 'column',
    flex: 1,
    overflow: 'hidden',
  },
  summaryContainer: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  // --- BẮT ĐẦU STYLES MỚI CHO THỐNG KÊ THEO THÁNG ---
  monthlySummaryGrid: {
    marginBottom: 6,
  },
  monthlySummaryRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 5,
  },
  monthlyStatCard: {
    flex: 1,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'flex-start',
    ...SHADOWS.card,
  },
  monthlyStatLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  monthlyStatValue: {
    fontSize: 13,
    fontWeight: 'bold',
  },
  monthlyStatSubValue: {
    fontSize: 9.5,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  returnBox: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
  },
  remainingBoxDebt: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  remainingBoxZero: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  activeStatCardAll: {
    borderColor: '#3B82F6',
    borderWidth: 2,
  },
  meatBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 7,
    paddingVertical: 4.5,
    paddingHorizontal: 8,
    marginBottom: 5,
  },
  meatBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  meatBarIcon: {
    fontSize: 12,
  },
  meatBarText: {
    fontSize: 11,
    color: '#92400E',
    fontWeight: '600',
  },
  meatBarHighlight: {
    fontWeight: 'bold',
    color: '#B45309',
  },
  meatBarToggleText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#B45309',
  },
  meatDetailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderColor: '#FEF3C7',
    borderWidth: 1,
    borderRadius: 7,
    padding: 5,
    marginBottom: 5,
  },
  meatDetailItem: {
    width: '49%',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  meatDetailName: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#78350F',
  },
  meatDetailStats: {
    fontSize: 9.5,
    color: '#92400E',
  },
  meatDetailKg: {
    fontWeight: 'bold',
    color: '#B45309',
  },
  monthlyFilterPillsRow: {
    flexDirection: 'row',
    gap: 5,
    marginBottom: 4,
  },
  filterPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterPillActive: {
    backgroundColor: '#3B82F6',
    borderColor: '#2563EB',
  },
  filterPillActiveDebt: {
    backgroundColor: '#FEF2F2',
    borderColor: '#F87171',
  },
  filterPillActivePaid: {
    backgroundColor: '#F0FDF4',
    borderColor: '#4ADE80',
  },
  filterPillText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  filterPillTextActiveDebt: {
    color: '#DC2626',
    fontWeight: 'bold',
  },
  filterPillTextActivePaid: {
    color: '#16A34A',
    fontWeight: 'bold',
  },
  tableWrapper: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    marginBottom: 6,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  tableHeaderCell: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#475569',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  tableRowZebra: {
    backgroundColor: '#F8FAFC',
  },
  tableRowHasDebt: {
    borderLeftWidth: 2.5,
    borderLeftColor: '#F87171',
  },
  tableCellText: {
    fontSize: 10.5,
    color: '#334155',
  },
  tableCustomerName: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E293B',
  },
  tableCustomerPhone: {
    fontSize: 9,
    color: '#94A3B8',
  },
  tablePurchaseText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#1E293B',
  },
  tableReturnSubText: {
    fontSize: 9,
    color: '#EA580C',
    fontWeight: '600',
  },
  tablePaidText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#16A34A',
  },
  tableDebtText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#DC2626',
  },
  paidBadgePill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  paidBadgeText: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#166534',
  },
  tableActionIconBtn: {
    width: 26,
    height: 24,
    borderRadius: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tableActionIconText: {
    fontSize: 11,
  },
  // --- KẾT THÚC STYLES MỚI CHO THỐNG KÊ THEO THÁNG ---
  summaryBox: {
    flex: 1,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'flex-start',
    ...SHADOWS.card,
  },
  debtBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  paymentBox: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  profitBox: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  itemProfitBadge: {
    backgroundColor: '#E0F2FE',
    borderColor: '#7DD3FC',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginLeft: 6,
  },
  itemProfitBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#0369A1',
  },
  activeDebtBox: {
    borderColor: '#DC2626',
    borderWidth: 2,
  },
  activePaymentBox: {
    borderColor: '#16A34A',
    borderWidth: 2,
  },
  inactiveBox: {
    opacity: 0.5,
  },
  summaryBoxLabel: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  summaryBoxValue: {
    fontSize: 13.5,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  listTitle: {
    fontSize: 12.5,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 6,
  },
  emptyContainer: {
    paddingVertical: 24,
    alignItems: 'center',
    backgroundColor: COLORS.inputBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  emptyText: {
    color: COLORS.textLight,
    fontStyle: 'italic',
    fontSize: 12.5,
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  scrollList: {
    flex: 1,
    marginBottom: 6,
  },
  itemCard: {
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 6,
    flexDirection: 'column',
    gap: 3,
  },
  itemEditBtn: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemEditBtnText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#1D4ED8',
  },
  itemDeleteBtn: {
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#FECACA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemDeleteBtnText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#DC2626',
  },
  itemImageBtn: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemImageBtnActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  itemImageBtnActiveText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#16A34A',
  },
  itemImageBtnEmpty: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  itemImageBtnEmptyText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  itemCardDebt: {
    backgroundColor: COLORS.card,
    borderColor: '#FEE2E2',
    borderLeftWidth: 4,
    borderLeftColor: COLORS.danger,
  },
  itemCardDuplicate: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  duplicateBadge: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  duplicateBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#B45309',
  },
  itemCardPayment: {
    backgroundColor: COLORS.card,
    borderColor: '#DCFCE7',
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
  },
  itemCardReturnGoods: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FEF3C7',
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  itemCardEdited: {
    backgroundColor: '#FAF5FF',
    borderColor: '#E9D5FF',
    borderLeftWidth: 4,
    borderLeftColor: '#8B5CF6',
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  customerName: {
    fontSize: 13.5,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  customerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
    marginRight: 8,
  },
  recurringTag: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
  },
  recurringTagText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#6D28D9',
  },
  itemAmountContainer: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  itemTimeText: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
    fontWeight: '500',
  },
  itemTimeTextEdited: {
    color: '#7E22CE',
    fontWeight: '600',
  },
  itemAmount: {
    fontSize: 13.5,
    fontWeight: 'bold',
  },
  amountDebt: {
    color: COLORS.dangerDark,
  },
  amountPayment: {
    color: COLORS.primaryDark,
  },
  amountReturnGoods: {
    color: '#D97706',
  },
  amountEdited: {
    color: '#7E22CE',
  },
  /* Legend Box */
  legendContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  legendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    cursor: 'pointer',
  },
  legendBadgeActive: {
    borderWidth: 1.6,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
  },
  legendBadgeEdited: {
    backgroundColor: '#F3E8FF',
    borderColor: '#D8B4FE',
  },
  legendBadgeReturn: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FFEDD5',
  },
  legendBadgePayment: {
    backgroundColor: '#F0FDF4',
    borderColor: '#DCFCE7',
  },
  legendBadgeDebt: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FEE2E2',
  },
  legendBadgeDuplicate: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  duplicateBanner: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 10,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  duplicateBannerLeft: {
    flex: 1,
  },
  duplicateBannerTitle: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#92400E',
  },
  duplicateBannerDesc: {
    fontSize: 10.5,
    color: '#B45309',
    marginTop: 1,
  },
  duplicateBannerBtn: {
    backgroundColor: '#F59E0B',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  duplicateBannerBtnActive: {
    backgroundColor: '#78350F',
  },
  duplicateBannerBtnText: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  duplicateBannerBtnTextActive: {
    color: '#FEF3C7',
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  legendText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusTagEdited: {
    backgroundColor: '#EDE9FE',
    borderWidth: 1,
    borderColor: '#C4B5FD',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  statusTagEditedText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6D28D9',
  },
  itemDetails: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  itemTime: {
    fontSize: 10,
    color: COLORS.textLight,
    marginTop: 1,
  },
  button: {
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryButton: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12.5,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 'auto',
    paddingTop: 6,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    alignItems: 'center',
  },
  exportButton: {
    flex: 1,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#E0F2FE', // Màu xanh dương nhạt pastel
    borderColor: '#BAE6FD',
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  exportButtonText: {
    color: '#0369A1', // Xanh dương đậm
    fontSize: 12.5,
    fontWeight: 'bold',
  },
  excelButton: {
    backgroundColor: '#DCFCE7', // Màu xanh lá nhạt pastel
    borderColor: '#BBF7D0',
  },
  excelButtonText: {
    color: '#15803D', // Xanh lá đậm
    fontSize: 12.5,
  },
  closeButtonNew: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.inputBg,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButtonTextNew: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: 'bold',
  },
  searchContainer: {
    marginBottom: 6,
    position: 'relative',
    justifyContent: 'center',
  },
  searchInput: {
    backgroundColor: COLORS.card,
    height: 34,
    borderRadius: 8,
    paddingLeft: 10,
    paddingRight: 28,
    fontSize: 12,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  clearSearch: {
    position: 'absolute',
    right: 8,
    padding: 4,
  },
  clearSearchText: {
    fontSize: 14,
    color: COLORS.textLight,
    fontWeight: 'bold',
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: COLORS.inputBg,
    borderRadius: 8,
    padding: 3,
    marginBottom: 6,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: 6,
  },
  tabButtonActive: {
    backgroundColor: '#FFFFFF',
    ...SHADOWS.small,
  },
  tabButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  tabButtonTextActive: {
    color: COLORS.primaryDark,
    fontWeight: 'bold',
  },
  monthSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthSelectorArrow: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: COLORS.inputBg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthSelectorArrowText: {
    fontSize: 14,
    color: COLORS.text,
    fontWeight: 'bold',
  },
  monthValueContainer: {
    flex: 1,
    height: 38,
    backgroundColor: COLORS.inputBg,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthValueText: {
    fontSize: 13.5,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  scrollListContent: {
    paddingBottom: 16, // Khoảng đệm ở đáy thoáng đãng
  },
  cardActionsContainer: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  zaloButton: {
    backgroundColor: '#0068FF', // Màu xanh Zalo thương hiệu
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zaloButtonText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: 'bold',
  },
  exportReportBtn: {
    flex: 1.8, // Tăng tỷ trọng flex để nút xuất báo cáo có nhiều không gian hiển thị không bị rớt dòng
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#059669', // Emerald green
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  exportReportBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 15,
  },
  exportBundleBtn: {
    flex: 1.6,
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#4338CA', // Indigo đậm sang trọng
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  exportBundleBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 15,
  },
  // Style cho tính năng chọn nhiều và xóa hàng loạt đơn trùng
  duplicateBulkBar: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 6,
    gap: 6,
  },
  duplicateBulkBarTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  duplicateBulkCountText: {
    fontSize: 12.5,
    color: '#92400E',
    fontWeight: '600',
    flex: 1,
  },
  duplicateBulkCountHighlight: {
    color: '#DC2626',
    fontWeight: 'bold',
    fontSize: 13.5,
  },
  duplicateBulkAmountText: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '600',
  },
  duplicateBulkDeleteBtn: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 28,
  },
  duplicateBulkDeleteBtnDisabled: {
    backgroundColor: '#CBD5E1',
    opacity: 0.7,
  },
  duplicateBulkDeleteBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: 'bold',
  },
  duplicateBulkActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  duplicateBulkQuickBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duplicateBulkQuickBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#78350F',
  },
  duplicateBulkSmartBtn: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  duplicateBulkSmartBtnText: {
    color: '#B45309',
    fontWeight: '700',
  },
  duplicateItemCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 4,
  },
  duplicateItemCheckboxSelected: {
    borderColor: '#DC2626',
    backgroundColor: '#DC2626',
  },
  duplicateItemCheckmark: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
    lineHeight: 14,
  },
  duplicateCardSelected: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderLeftColor: '#EF4444',
  },
  seqBadge: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  seqBadgeSelected: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  seqBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#475569',
  },
  seqBadgeTextSelected: {
    color: '#DC2626',
  },
  selectedToDeleteBadge: {
    backgroundColor: '#EF4444',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  selectedToDeleteText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  bulkDeleteFooterBtn: {
    flex: 1.6,
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  bulkDeleteFooterBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 15,
  },
  batchExpandBtn: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  batchExpandBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  batchSubListBox: {
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#BBF7D0',
    gap: 5,
  },
  batchSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  batchSubLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    justifyContent: 'space-between',
    paddingRight: 8,
  },
  batchSubDate: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  batchSubAmt: {
    fontSize: 12,
    color: '#059669',
    fontWeight: '700',
  },
  batchSubActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  batchSubEditBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  batchSubEditText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  batchSubDelBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  batchSubDelText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#DC2626',
  },
});
