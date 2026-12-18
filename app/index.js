import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TextInput,
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  Platform,
  Alert,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../src/api/client';
import { useAuthStore } from '../src/store/authStore';
import { COLORS, FONTS, SHADOWS } from '../src/theme';
import AddCustomerModal from '../src/components/AddCustomerModal';
import ProductListModal from '../src/components/ProductListModal';
import ProfileModal from '../src/components/ProfileModal';
import AdminOwnerDetailModal from '../src/components/AdminOwnerDetailModal';
import EditCustomerModal from '../src/components/EditCustomerModal';
import WorkspaceMemberActionsModal from '../src/components/WorkspaceMemberActionsModal';
import PopupModal from '../src/components/PopupModal';
import BatchDebtModal from '../src/components/BatchDebtModal';
import BatchPaymentModal from '../src/components/BatchPaymentModal';
import ExportDebtModal from '../src/components/ExportDebtModal';
import DebtModal from '../src/components/DebtModal';
import PaymentModal from '../src/components/PaymentModal';
import TransactionDetailModal from '../src/components/TransactionDetailModal';
import EditDebtModal from '../src/components/EditDebtModal';
import EditPaymentModal from '../src/components/EditPaymentModal';
import EditReturnGoodsModal from '../src/components/EditReturnGoodsModal';
import CustomerDebtHistoryModal from '../src/components/CustomerDebtHistoryModal';
import DailyReportModal from '../src/components/DailyReportModal';
import DailyBundlePreviewModal from '../src/components/DailyBundlePreviewModal';
import EmployeeDailyDebtModal from '../src/components/EmployeeDailyDebtModal';
import AddBadDebtModal from '../src/components/AddBadDebtModal';
import AddSupplierModal from '../src/components/AddSupplierModal';
import SupplierDebtModal from '../src/components/SupplierDebtModal';
import SupplierPaymentModal from '../src/components/SupplierPaymentModal';
import SupplierHistoryModal from '../src/components/SupplierHistoryModal';
import AddEmployeeModal from '../src/components/AddEmployeeModal';
import SalaryAdvanceModal from '../src/components/SalaryAdvanceModal';
import EmployeeHistoryModal from '../src/components/EmployeeHistoryModal';
import EmployeeSalaryShareModal from '../src/components/EmployeeSalaryShareModal';
import EditEmployeeModal from '../src/components/EditEmployeeModal';
import EmployeeLeaveModal from '../src/components/EmployeeLeaveModal';
import PaySalaryModal from '../src/components/PaySalaryModal';
import ReturnGoodsModal from '../src/components/ReturnGoodsModal';
import ProfitFeatureIntroModal from '../src/components/ProfitFeatureIntroModal';
import RecurringDebtModal from '../src/components/RecurringDebtModal';
import RegularCustomersModal from '../src/components/RegularCustomersModal';
import DailyPriceManagementModal from '../src/components/DailyPriceManagementModal';
import PortalManagementModal from '../src/components/PortalManagementModal';
import ZaloIcon from '../src/components/ZaloIcon';
import DeliveryRequestsModal from '../src/components/DeliveryRequestsModal';
import InvoiceImageUploadModal from '../src/components/InvoiceImageUploadModal';
import InvoiceImageViewerModal from '../src/components/InvoiceImageViewerModal';
import BatchExportDebtModal from '../src/components/BatchExportDebtModal';
import CustomerGroupsModal from '../src/components/CustomerGroupsModal';
import { useCustomerGroups, removeCustomerFromSavedGroups } from '../src/hooks/useCustomerGroups';
import QuickNoteModal from '../src/components/QuickNoteModal';
import ScheduledNotificationModal from '../src/components/ScheduledNotificationModal';
import ScheduledPriceUpdateModal from '../src/components/ScheduledPriceUpdateModal';
import NotificationCenterModal from '../src/components/NotificationCenterModal';
import StaffSubmissionReviewModal from '../src/components/StaffSubmissionReviewModal';
import QuickPriceLinkModal from '../src/components/QuickPriceLinkModal';
import BankTransactionsView from '../src/components/BankTransactionsView';
import ProfitManagementModal from '../src/components/ProfitManagementModal';
import PeriodicDebtReminderModal from '../src/components/PeriodicDebtReminderModal';
import MonthlySalaryNotificationModal from '../src/components/MonthlySalaryNotificationModal';
import MonthlyPaymentsModal from '../src/components/MonthlyPaymentsModal';
import { showGlobalToast } from '../src/store/toastStore';
import { isMobileDevice } from '../src/utils/imageShareHelper';
import { exportDailyReportBundle } from '../src/utils/dailyBundleExportHelper';
import AnimatedPressable from '../src/components/AnimatedPressable';
import { useLockStore } from '../src/store/lockStore';
import ResourceLockOverlay from '../src/components/ResourceLockOverlay';
import { getSocket, joinWorkspaceRoom, leaveWorkspaceRoom } from '../src/utils/socket';
import { matchItemSearch } from '../src/utils/searchHelper';
import useGlobalDuplicateDebtAudit from '../src/hooks/useGlobalDuplicateDebtAudit';
import GlobalDuplicateDebtBanner from '../src/components/GlobalDuplicateDebtBanner';
import DuplicateDebtResolveModal from '../src/components/DuplicateDebtResolveModal';
import { isReturnPayment } from '../src/utils/debtAllocationHelper';

// Giữ nguyên markup/action hiện có nhưng bổ sung feedback scale cho toàn bộ nút của dashboard.
const TouchableOpacity = AnimatedPressable;

// Loại bỏ dấu tiếng Việt để phục vụ tìm kiếm không dấu
const removeDiacritics = (str) => {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
};

// Trả về chuỗi danh sách các ngày nghỉ hoặc làm nửa ngày dưới dạng (ngày X, Y)
const getLeavesText = (leaves) => {
  if (!leaves || leaves.length === 0) return '';
  const dayStrings = leaves
    .map((leaf) => {
      if (!leaf.date) return '';
      const dateParts = leaf.date.split('-');
      if (dateParts.length < 3) return '';
      const day = parseInt(dateParts[2], 10);
      if (isNaN(day)) return '';
      if (leaf.status === 'PRESENT' && leaf.shift === 'HALF') {
        return `${day} (nghỉ nửa ngày)`;
      }
      return `${day}`;
    })
    .filter(Boolean);
  if (dayStrings.length === 0) return '';
  return ` (ngày ${dayStrings.join(', ')})`;
};

// Tính tổng số ngày trong tháng từ chuỗi "MM/YYYY" hoặc mặc định tháng hiện tại
const getDaysInMonthFromStr = (monthStr) => {
  if (!monthStr) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  }
  const parts = monthStr.split('/');
  if (parts.length !== 2) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  }
  const month = parseInt(parts[0], 10);
  const year = parseInt(parts[1], 10);
  return new Date(year, month, 0).getDate();
};

export default function DashboardScreen() {
  const router = useRouter();
  const auth = useAuthStore();
  const { width: windowWidth } = useWindowDimensions();
  // Phân tầng kích thước màn hình để bảng, sidebar và các nút thao tác luôn mượt mà, không bị cắt ngang
  const isDesktop = Platform.OS === 'web' && windowWidth >= 1024;
  const showRightSidebar = Platform.OS === 'web' && windowWidth >= 1280;
  const isCompactDesktop = isDesktop && windowWidth < 1380;
  const isSmallMobile = windowWidth < 400;
  const isCompactMobile = !isDesktop && windowWidth < 520;
  const isTablet = !isDesktop && windowWidth >= 600;
  // Đồng bộ tuyệt đối chiều rộng cột thao tác giữa tiêu đề bảng và từng dòng dữ liệu
  const pcCustomerActionsWidth = auth.user?.workspaceMember ? 96 : (isCompactDesktop ? 310 : 334);
  const pcSupplierActionsWidth = isCompactDesktop ? 344 : 368;
  const { setLock, removeLock, getLock, syncLocks } = useLockStore();
  const params = useLocalSearchParams();
  const modalRef = useRef(null);
  const productModalRef = useRef(null);
  const profileModalRef = useRef(null);
  const workspaceModalRef = useRef(null);
  const editCustomerModalRef = useRef(null);
  const popupModalRef = useRef(null);
  const batchDebtModalRef = useRef(null);
  const batchPaymentModalRef = useRef(null);
  const exportDebtModalRef = useRef(null);
  const customerDebtHistoryModalRef = useRef(null);
  const debtModalRef = useRef(null);
  const paymentModalRef = useRef(null);
  const detailModalRef = useRef(null);
  const editDebtModalRef = useRef(null);
  const editPaymentModalRef = useRef(null);
  const editReturnGoodsModalRef = useRef(null);
  const dailyReportModalRef = useRef(null);
  const dailyBundlePreviewModalRef = useRef(null);

  const handleOpenDailyBundlePreview = () => {
    const now = new Date();
    const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    dailyBundlePreviewModalRef.current?.open({
      selectedDate: todayStr,
      transactions: transactionsResponse?.data || null,
      payments: paymentsResponse?.data || null,
      customers,
    });
  };
  const addBadDebtModalRef = useRef(null); // Modal thêm bản ghi nợ xấu mới
  const addSupplierModalRef = useRef(null);
  const supplierDebtModalRef = useRef(null);
  const supplierPaymentModalRef = useRef(null);
  const supplierHistoryModalRef = useRef(null);
  const addEmployeeModalRef = useRef(null);
  const salaryAdvanceModalRef = useRef(null);
  const employeeHistoryModalRef = useRef(null);
  const employeeSalaryShareModalRef = useRef(null);
  const editEmployeeModalRef = useRef(null);
  const employeeLeaveModalRef = useRef(null);
  const paySalaryModalRef = useRef(null);
  const memberActionsModalRef = useRef(null);
  const dailyPriceManagementModalRef = useRef(null);
  const employeeDailyDebtModalRef = useRef(null); // Modal danh sách ghi nợ trong ngày (chỉ dùng cho tk thành viên)
  const returnGoodsModalRef = useRef(null); // Modal trả hàng (nhanh & thủ công)
  const invoiceImageUploadModalRef = useRef(null); // Modal tải ảnh hóa đơn hàng loạt & dán Ctrl+V
  const invoiceImageViewerModalRef = useRef(null); // Modal xem phóng to ảnh hóa đơn
  const profitFeatureIntroModalRef = useRef(null); // Modal giới thiệu tính năng tính Lợi Nhuận mới
  const recurringDebtModalRef = useRef(null); // Modal đơn nợ cố định hàng ngày (00:30 mỗi ngày)
  const regularCustomersModalRef = useRef(null); // Modal quản lý khách quen và đối chiếu công nợ tránh sót đơn
  const portalManagementModalRef = useRef(null); // Modal quản lý Link Ghim Zalo cho nhóm khách và NCC
  const deliveryRequestsModalRef = useRef(null); // Modal quản lý Báo hàng & Chốt đơn từ Zalo Portal
  const batchExportDebtModalRef = useRef(null); // Modal xuất công nợ hàng loạt (tải ảnh PC / chuyển tiếp Zalo)
  const customerGroupsModalRef = useRef(null); // Modal quản lý nhóm nhà hàng & chuỗi chi nhánh
  const quickNoteModalRef = useRef(null); // Modal ghi chú nhanh cần nhớ
  const scheduledNotificationModalRef = useRef(null); // Modal tạo và xem thông báo hẹn ngày
  const scheduledPriceUpdateModalRef = useRef(null); // Modal lên lịch tự động cập nhật giá thịt theo ngày
  const notificationCenterModalRef = useRef(null); // Modal trung tâm thông báo tổng hợp trên header
  const [dueNotifications, setDueNotifications] = useState([]);
  const [todayPriceSchedules, setTodayPriceSchedules] = useState([]);
  const hasToastedTodayNotifRef = useRef(false);
  const staffSubmissionReviewModalRef = useRef(null); // Modal duyệt hóa đơn & tích kê từ Zalo nhân viên
  const duplicateDebtResolveModalRef = useRef(null); // Modal xem chi tiết và sửa/xóa trực tiếp các đơn nghi trùng
  const quickPriceLinkModalRef = useRef(null); // Modal link Zalo cập nhật giá bán cho Anh Chủ
  const profitManagementModalRef = useRef(null); // Modal quản lý lợi nhuận & đối soát lò
  const periodicDebtReminderModalRef = useRef(null); // Modal nhắc gửi công nợ định kỳ Ngày 1 & Ngày 15 hàng tháng qua Zalo
  const monthlySalaryNotificationModalRef = useRef(null); // Modal thông báo trả lương & xuất ảnh bảng lương vào ngày cuối tháng
  const monthlyPaymentsModalRef = useRef(null); // Modal xem khách trả tiền trong tháng (dạng bảng)

  // Nhắc hẹn chốt công nợ định kỳ theo nhóm nhà hàng (ví dụ: nhóm Trường Hoàng từ 15 đến 31)
  const [dismissedReminderGroupIds, setDismissedReminderGroupIds] = useState(new Set());
  const { groups: userCustomerGroups } = useCustomerGroups(auth.user?.id);
  const todayDayOfMonth = new Date().getDate();
  const activeReminderGroups = useMemo(() => {
    if (!userCustomerGroups || userCustomerGroups.length === 0) return [];
    return userCustomerGroups.filter((g) => {
      if (dismissedReminderGroupIds.has(g.id)) return false;
      if (g.billingCycle === '15_to_end' && todayDayOfMonth >= 15) return true;
      if (g.billingCycle === 'end_of_month' && todayDayOfMonth >= 26) return true;
      return false;
    });
  }, [userCustomerGroups, todayDayOfMonth, dismissedReminderGroupIds]);

  // Lấy số lượng hóa đơn nhân viên nộp chờ duyệt (cập nhật mỗi 20s)
  const { data: pendingStaffSubmissionsRes, refetch: refetchStaffSubmissions } = useQuery({
    queryKey: ['staffPendingSubmissions'],
    queryFn: async () => {
      const res = await api.get('/staff-submissions');
      return { data: (res.data?.data || []).filter((s) => s.status !== 'APPROVED') };
    },
    refetchInterval: 20000,
    enabled: !!auth.user && !auth.user?.workspaceMember,
  });
  const pendingStaffSubmissionCount = pendingStaffSubmissionsRes?.data?.length || 0;

  const [showFloatingLogs, setShowFloatingLogs] = useState(false);
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [currentView, setCurrentView] = useState(params.view || 'menu'); // 'menu' hoặc 'customers' để điều hướng

  const [search, setSearch] = useState('');
  const [activeMenuId, setActiveMenuId] = useState(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [showDebtSummary, setShowDebtSummary] = useState(false);
  const [showDebtToolsMenu, setShowDebtToolsMenu] = useState(false); // State quản lý menu công cụ ghi nợ AI
  const debtToolsMenuRef = useRef(null); // Ref bọc container menu tính năng để tự đóng khi click ngoài

  // Lắng nghe sự kiện click ngoài để đóng dropdown menu tính năng trên Web
  useEffect(() => {
    if (!showDebtToolsMenu || Platform.OS !== 'web' || typeof document === 'undefined') return undefined;

    const handleOutsideClick = (event) => {
      if (debtToolsMenuRef.current && !debtToolsMenuRef.current.contains(event.target)) {
        setShowDebtToolsMenu(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showDebtToolsMenu]);
  const [selectedRevenueMonth, setSelectedRevenueMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
  });

  // Tháng tính lương mặc định tháng hiện tại
  const [salaryMonth, setSalaryMonth] = useState(() => {
    const d = new Date();
    return `${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
  });


  // Đồng bộ view khi URL thay đổi (bao gồm cả khi reload hoặc bấm quay lại)
  React.useEffect(() => {
    setCurrentView(params.view || 'menu');
  }, [params.view]);

  // Đồng bộ lại quyền hạn mới nhất từ backend khi mở app
  React.useEffect(() => {
    if (auth.accessToken) {
      api.get('/auth/profile')
        .then((response) => {
          if (response.data?.success && response.data?.user) {
            auth.updateUser(response.data.user);
          }
        })
        .catch((err) => {
          console.error('[AUTH] Lỗi khi đồng bộ quyền hạn từ server:', err);
        });
    }
  }, [auth.accessToken]);

  // Các hàm định dạng và màu sắc bổ trợ cho bảng nhật ký nhanh
  const formatTime = (dateStr) => {
    try {
      const d = new Date(dateStr);
      const hours = String(d.getHours()).padStart(2, '0');
      const minutes = String(d.getMinutes()).padStart(2, '0');
      return `${hours}:${minutes}`;
    } catch {
      return '';
    }
  };

  const getBadgeColor = (type) => {
    switch (type) {
      case 'TRANSACTION': return '#D97706';
      case 'PAYMENT': return '#059669';
      case 'CUSTOMER': return '#7C3AED';
      case 'STORE_ORDER': return '#0284C7';
      case 'STORE_PAYMENT': return '#0D9488';
      case 'SHOP_SESSION': return '#DB2777';
      case 'INVENTORY': return '#4F46E5';
      case 'SUPPLIER_TX':
      case 'SUPPLIER_PAYMENT': return '#CA8A04';
      default: return '#64748B';
    }
  };

  const getBorderLeftColor = (item) => {
    if (item.type === 'SHOP_SESSION' && item.rawItem?.isPaid) {
      return '#059669'; // Xanh lá khi đã thanh toán
    }
    return getBadgeColor(item.type);
  };

  const renderActionTitleFloating = (item) => {
    if (item?.type === 'SHOP_SESSION' && item?.rawItem) {
      const { startTime, endTime, isPaid, totalAmount, table } = item.rawItem || {};
      const tableName = table?.name || 'Bàn/Phòng';

      const formatTimeOnly = (dateStr) => {
        if (!dateStr) return '';
        try {
          const d = new Date(dateStr);
          if (isNaN(d.getTime())) return '';
          const hours = String(d.getHours()).padStart(2, '0');
          const minutes = String(d.getMinutes()).padStart(2, '0');
          return `${hours}:${minutes}`;
        } catch {
          return '';
        }
      };

      const startStr = startTime ? formatTimeOnly(startTime) : '';
      const endStr = endTime ? formatTimeOnly(endTime) : 'đang chơi';
      const amountStr = totalAmount ? (parseFloat(totalAmount) || 0).toLocaleString('vi-VN') + 'đ' : '';

      return (
        <Text style={styles.floatingLogText} numberOfLines={2}>
          {tableName}: {startStr ? `${startStr} - ${endStr}` : endStr}
          {isPaid ? (
            <Text style={{ color: '#059669', fontWeight: 'bold' }}> (Đã thanh toán {amountStr})</Text>
          ) : endTime ? (
            <Text style={{ color: '#D97706', fontWeight: 'bold' }}> (Chờ thanh toán {amountStr})</Text>
          ) : (
            <Text style={{ color: '#0284C7', fontWeight: 'bold' }}> (Đang chơi)</Text>
          )}
        </Text>
      );
    }

    return (
      <Text style={styles.floatingLogText} numberOfLines={2}>
        {item?.actionTitle || ''}
      </Text>
    );
  };

  // Tải nhanh 5 thao tác nhân viên mới nhất của ngày hiện tại
  const fetchRecentLogs = async () => {
    setLoadingLogs(true);
    try {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;

      const res = await api.get('/workspace/member-actions', {
        params: { date: dateStr },
      });
      if (res.data?.success && res.data?.data) {
        setLogs(res.data.data.actions?.slice(0, 5) || []);
      }
    } catch (error) {
      console.error('Lỗi khi tải nhật ký thao tác nhanh:', error);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleToggleFloatingLogs = () => {
    const nextState = !showFloatingLogs;
    setShowFloatingLogs(nextState);
    if (nextState) {
      fetchRecentLogs();
    }
  };

  // 1. Dùng React Query tải danh sách khách hàng và cache lại
  const { data: customersResponse, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ['customers'],
    queryFn: async () => {
      const response = await api.get('/customers?isBadDebt=false');
      return response.data;
    },
    enabled: auth.hasPermission('canManageCustomers'),
  });

  // 1.5. Dùng React Query tải danh sách khách hàng nợ xấu
  const { data: badCustomersResponse, isLoading: isLoadingBad, refetch: refetchBad, isRefetching: isRefetchingBad } = useQuery({
    queryKey: ['bad_customers'],
    queryFn: async () => {
      const response = await api.get('/customers?isBadDebt=true');
      return response.data;
    },
    enabled: auth.hasPermission('canManageBadDebt'),
  });

  const { data: paymentsResponse, isLoading: isLoadingPayments, refetch: refetchPayments } = useQuery({
    queryKey: ['customer_payments_summary'],
    queryFn: async () => {
      const response = await api.get('/payments');
      return response.data;
    },
    // Luôn tải danh sách thanh toán khi ở tab khách hàng để hiển thị doanh thu trên thẻ tổng hợp
    enabled: currentView === 'customers' && auth.hasPermission('canManageCustomers'),
  });

  const { data: transactionsResponse, isLoading: isLoadingTransactions, refetch: refetchTransactions } = useQuery({
    queryKey: ['customer_transactions_summary'],
    queryFn: async () => {
      const response = await api.get('/transactions');
      return response.data;
    },
    // Luôn tải danh sách giao dịch khi ở tab khách hàng để hiển thị tổng tiền trên thẻ tổng hợp
    enabled: currentView === 'customers' && auth.hasPermission('canManageCustomers'),
  });

  // Helper chuẩn hóa date thành chuỗi YYYY-MM-DD theo giờ địa phương
  const getLocalDateKey = (dateInput) => {
    if (!dateInput) return '';
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  // Khởi tạo kiểm tra ngầm toàn cục trùng lặp đơn hàng trong ngày (quét định kỳ 30 phút/lần)
  const {
    globalDuplicates,
    showDuplicateAlertModal,
    notifyDebtSubmitted,
  } = useGlobalDuplicateDebtAudit({
    transactions: transactionsResponse?.data,
    customers: customersResponse?.data,
    popupModalRef,
    duplicateResolveModalRef: duplicateDebtResolveModalRef,
    onRefetchTransactions: refetchTransactions,
    onInspectCustomer: () => {
      duplicateDebtResolveModalRef.current?.open(globalDuplicates);
    },
  });

  // Các hàm làm mới dữ liệu khách hàng kèm theo lịch sử nợ chi tiết nếu đang mở
  const handleRefreshAll = (options = {}) => {
    if (options?.fromSubmit) {
      notifyDebtSubmitted();
      refetchUnbilledDelivery().then((res) => {
        const d = res.data;
        if (d && d.unbilledCount > 0) {
          const names = (d.unbilledCustomers || []).slice(0, 3).map((c) => c.customerName).join(', ');
          const extra = d.unbilledCount > 3 ? ` và ${d.unbilledCount - 3} quán khác` : '';
          showGlobalToast(
            `⚠️ Còn ${d.unbilledCount} quán đã báo hàng hôm nay nhưng chưa có công nợ: ${names}${extra}!`,
            'warning',
            6000
          );
        }
      });
    }
    refetch();
    refetchPayments(); // Luôn cập nhật lại cả lịch sử thanh toán để đảm bảo doanh thu mới nhất
    refetchTransactions(); // Luôn cập nhật lại giao dịch để đảm bảo tổng tiền mới nhất
    customerDebtHistoryModalRef.current?.refresh();
    // Làm mới danh sách ghi nợ trong ngày của nhân viên nếu đang hiển thị
    employeeDailyDebtModalRef.current?.refresh();
    deliveryRequestsModalRef.current?.refetch();
    refetchUnbilledDelivery();
  };

  const handleRefreshBadAll = () => {
    refetchBad();
    customerDebtHistoryModalRef.current?.refresh();
    // Làm mới danh sách ghi nợ trong ngày của nhân viên nếu đang hiển thị
    employeeDailyDebtModalRef.current?.refresh();
  };

  // Điều hướng sửa lượt thu tiền hoặc sửa đơn trả lại hàng chi tiết
  const handleEditPayment = (payment) => {
    if (!payment) return;
    setSelectedCustomerId(payment.customerId);
    if (isReturnPayment(payment)) {
      editReturnGoodsModalRef.current?.open(payment);
    } else {
      editPaymentModalRef.current?.open(payment);
    }
  };

  const handleExportDebtFromReport = (customerId, month) => {
    // Tìm khách hàng trong danh sách đã tải
    const customerObj = (customersResponse?.data || []).find((c) => c.id === customerId);
    if (customerObj) {
      exportDebtModalRef.current?.open(customerObj, month);
    } else {
      // Tải chi tiết khách hàng từ API nếu chưa có trong danh sách
      api.get(`/customers/${customerId}`)
        .then((res) => {
          if (res.data?.success && res.data?.data) {
            exportDebtModalRef.current?.open(res.data.data, month);
          }
        })
        .catch((err) => {
          console.error('[REPORT] Không thể tải thông tin khách hàng:', err);
        });
    }
  };

  // Lắng nghe sự kiện realtime CUSTOMER_UPDATED & lock events từ Socket.IO
  React.useEffect(() => {
    const socket = getSocket();
    const currentWorkspaceId = auth.user?.workspaceMember?.workspace?.ownerId || auth.user?.id;

    if (socket && currentWorkspaceId) {
      joinWorkspaceRoom(currentWorkspaceId);

      let customerUpdateTimer = null;
      const handleCustomerUpdate = (data) => {
        // Gom nhóm (debounce) các sự kiện socket liên tiếp để tránh bão API đồng thời
        if (customerUpdateTimer) clearTimeout(customerUpdateTimer);
        customerUpdateTimer = setTimeout(() => {
          console.log('[SOCKET] Nhận thông báo cập nhật khách hàng/ghi nợ:', data);
          refetch();
          refetchBad();
          refetchPayments();
          refetchTransactions();
          customerDebtHistoryModalRef.current?.refresh();
          employeeDailyDebtModalRef.current?.refresh();
        }, 400);
      };

      // Đồng bộ danh sách locks khi mới kết nối
      const handleLocksSync = ({ locks }) => {
        syncLocks(locks.filter((l) => l.type === 'CUSTOMER'));
      };

      // Cập nhật trạng thái khóa khi có người mở/đóng thao tác với khách hàng
      const handleLockChanged = ({ action, lockInfo }) => {
        if (lockInfo.type !== 'CUSTOMER') return;
        if (action === 'LOCKED') {
          setLock(lockInfo.type, lockInfo.resourceId, lockInfo);
        } else if (action === 'UNLOCKED') {
          removeLock(lockInfo.type, lockInfo.resourceId);
        }
      };

      const handleStaffSubmissionReady = (data) => {
        refetchStaffSubmissions();
        showGlobalToast(`Hóa đơn mới từ ${data?.submitterName || 'nhân viên'} đã được AI phân tích xong!`, 'info');
      };

      socket.on('CUSTOMER_UPDATED', handleCustomerUpdate);
      socket.on('RESOURCE_LOCKS_SYNC', handleLocksSync);
      socket.on('RESOURCE_LOCK_CHANGED', handleLockChanged);
      socket.on('STAFF_SUBMISSION_READY', handleStaffSubmissionReady);

      return () => {
        if (customerUpdateTimer) clearTimeout(customerUpdateTimer);
        socket.off('CUSTOMER_UPDATED', handleCustomerUpdate);
        socket.off('RESOURCE_LOCKS_SYNC', handleLocksSync);
        socket.off('RESOURCE_LOCK_CHANGED', handleLockChanged);
        socket.off('STAFF_SUBMISSION_READY', handleStaffSubmissionReady);
      };
    }
  }, [auth.user?.id, auth.user?.workspaceMember?.workspace?.ownerId]);

  // ─── TỰ ĐỘNG HIỂN THỊ POP-UP NHẮC GỬI CÔNG NỢ ĐỊNH KỲ (NGÀY 1 & NGÀY 15) ───
  useEffect(() => {
    // Chỉ kích hoạt khi đã đăng nhập và là chủ buôn / quản lý
    if (!auth.user || auth.user?.workspaceMember) return;

    const today = new Date();
    const day = today.getDate();
    const year = today.getFullYear();
    const month = today.getMonth() + 1;

    // Kiểm tra đúng ngày 1 (gửi cả tháng trước) hoặc ngày 15 (gửi từ 1->15), hoặc khi truyền query param testReminder
    const isDay1 = day === 1;
    const isDay15 = day === 15;
    const isTestMode = Boolean(params?.testReminder);

    if (isDay1 || isDay15 || isTestMode) {
      let periodKey = isDay1 ? 'last_month' : 'first_half';
      if (params?.testReminder === 'first_half' || params?.testReminder === '15') {
        periodKey = 'first_half';
      } else if (params?.testReminder === 'last_month' || params?.testReminder === '1') {
        periodKey = 'last_month';
      }

      const storageKey = `periodic_debt_reminder_${periodKey}_${year}_${month}_${day}`;

      if (typeof window !== 'undefined') {
        const isDismissed = !isTestMode && localStorage.getItem(storageKey);
        if (!isDismissed) {
          // Trì hoãn 1.2s để màn hình chính tải xong mượt mà rồi mới mở pop-up
          const timer = setTimeout(() => {
            periodicDebtReminderModalRef.current?.open({ periodType: periodKey });
          }, 1200);
          return () => clearTimeout(timer);
        }
      }
    }
  }, [auth.user?.id, params?.testReminder]);

  // Tự động kiểm tra và bung Pop-up thông báo trả lương nhân viên vào ngày cuối cùng của tháng
  useEffect(() => {
    if (!auth.user?.id || !auth.hasPermission('canManageEmployees')) return;

    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const curDay = now.getDate();
    const lastDayOfMonth = new Date(curYear, curMonth, 0).getDate();

    const isLastDay = curDay === lastDayOfMonth;
    const isTestSalaryMode = Boolean(params?.testSalaryReminder);

    if (isLastDay || isTestSalaryMode) {
      const curMonthKey = `${curMonth.toString().padStart(2, '0')}/${curYear}`;
      const storageKey = `salary_exported_${curMonthKey}`;

      if (typeof window !== 'undefined') {
        const isExported = !isTestSalaryMode && localStorage.getItem(storageKey) === 'true';
        if (!isExported) {
          // Trì hoãn 1.5s để màn hình chính tải xong dữ liệu rồi bung pop-up thông báo
          const timer = setTimeout(() => {
            monthlySalaryNotificationModalRef.current?.open(curMonthKey);
          }, 1500);
          return () => clearTimeout(timer);
        }
      }
    }
  }, [auth.user?.id, params?.testSalaryReminder]);

  // Lấy danh sách thông báo hẹn ngày đến hạn hôm nay (giờ Việt Nam)
  const fetchDueNotifications = useCallback(async () => {
    if (!auth.user?.id) {
      setDueNotifications([]);
      return;
    }
    try {
      const now = new Date();
      const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
      const y = vnTime.getUTCFullYear();
      const m = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
      const d = String(vnTime.getUTCDate()).padStart(2, '0');
      const todayYMD = `${y}-${m}-${d}`;

      const res = await api.get('/scheduled-notifications', {
        params: { targetDate: todayYMD, activeOnly: 'true' },
      });
      if (res.data?.success && Array.isArray(res.data.data)) {
        setDueNotifications(res.data.data);
        if (res.data.data.length > 0 && !hasToastedTodayNotifRef.current) {
          hasToastedTodayNotifRef.current = true;
          showGlobalToast(
            `🔔 Hôm nay có ${res.data.data.length} thông báo nhắc việc: ${res.data.data[0].content}`,
            'info'
          );
        }
      }
    } catch (err) {
      console.warn('[ScheduledNotification] Không thể tải thông báo hôm nay:', err?.message);
    }
  }, [auth.user?.id]);

  useEffect(() => {
    fetchDueNotifications();
  }, [fetchDueNotifications]);

  // Lấy danh sách lịch cập nhật giá thịt của ngày hôm nay (giờ Việt Nam) hoặc lịch lỗi
  const fetchTodayPriceSchedules = useCallback(async () => {
    if (!auth.user?.id) {
      setTodayPriceSchedules([]);
      return;
    }
    try {
      const now = new Date();
      const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
      const y = vnTime.getUTCFullYear();
      const m = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
      const d = String(vnTime.getUTCDate()).padStart(2, '0');
      const todayYMD = `${y}-${m}-${d}`;

      const res = await api.get('/scheduled-price-updates');
      if (res.data?.success && Array.isArray(res.data.data)) {
        const relevant = res.data.data.filter(
          (s) => s.targetDate === todayYMD || s.status === 'FAILED'
        );
        setTodayPriceSchedules(relevant);
      }
    } catch (err) {
      console.warn('[ScheduledPriceUpdate] Không thể tải lịch giá hôm nay:', err?.message);
    }
  }, [auth.user?.id]);

  useEffect(() => {
    fetchTodayPriceSchedules();
  }, [fetchTodayPriceSchedules]);

  // Tổng hợp tiền khách trả trong ngày hôm nay (loại bỏ trả hàng) từ danh sách thanh toán
  const todayPaymentsSummary = useMemo(() => {
    const rawList = paymentsResponse?.data || [];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return { count: 0, totalAmount: 0, items: [] };
    }
    const now = new Date();
    const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const todayYMD = `${vnNow.getUTCFullYear()}-${String(vnNow.getUTCMonth() + 1).padStart(2, '0')}-${String(vnNow.getUTCDate()).padStart(2, '0')}`;

    const items = [];
    let totalAmount = 0;
    rawList.forEach((p) => {
      if (isReturnPayment(p)) {
        return;
      }
      const pd = new Date(p.paidAt || p.createdAt);
      if (isNaN(pd.getTime())) return;
      const vnPd = new Date(pd.getTime() + 7 * 60 * 60 * 1000);
      const pYMD = `${vnPd.getUTCFullYear()}-${String(vnPd.getUTCMonth() + 1).padStart(2, '0')}-${String(vnPd.getUTCDate()).padStart(2, '0')}`;
      if (pYMD === todayYMD) {
        const amt = parseFloat(p.amount) || 0;
        if (amt > 0) {
          totalAmount += amt;
          items.push({
            id: p.id,
            customerName: p.customer?.name || 'Khách hàng',
            amount: amt,
          });
        }
      }
    });
    return { count: items.length, totalAmount, items };
  }, [paymentsResponse]);

  // Thông tin nhắc trả lương cuối tháng & nhắc định kỳ ngày 1/15
  const salaryReminderInfo = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const curDay = now.getDate();
    const lastDay = new Date(curYear, curMonth, 0).getDate();
    const monthKey = `${String(curMonth).padStart(2, '0')}/${curYear}`;
    const isExported =
      typeof window !== 'undefined' &&
      localStorage.getItem(`salary_exported_${monthKey}`) === 'true';
    return {
      shouldShow: curDay === lastDay && !isExported,
      monthKey,
    };
  }, []);

  const isPeriodicDay = todayDayOfMonth === 1 || todayDayOfMonth === 15;

  // Đóng thông báo đã hoàn thành trong ngày
  const handleDismissDueNotification = async (notifId) => {
    setDueNotifications((prev) => prev.filter((n) => n.id !== notifId));
    try {
      await api.put(`/scheduled-notifications/${notifId}`, { isDismissed: true });
      showGlobalToast('Đã đóng thông báo hôm nay.', 'success');
    } catch (err) {
      fetchDueNotifications();
      showGlobalToast('Không thể cập nhật trạng thái thông báo.', 'error');
    }
  };

  // 1.8. Dùng React Query tải danh sách nhà cung cấp
  const { data: suppliersResponse, isLoading: isLoadingSuppliers, refetch: refetchSuppliers, isRefetching: isRefetchingSuppliers } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      const response = await api.get('/suppliers');
      return response.data;
    },
    enabled: auth.hasPermission('canManageDebt'),
  });

  // Query kiểm tra danh sách quán đã báo hàng hôm nay nhưng chưa có công nợ
  const { data: unbilledDeliveryData, refetch: refetchUnbilledDelivery } = useQuery({
    queryKey: ['unbilledDeliveryRequests'],
    queryFn: async () => {
      const res = await api.get('/portal/manage/delivery-requests/unbilled');
      return res.data?.data;
    },
    enabled: Boolean(auth.user && auth.hasPermission('canManageDebt')),
    refetchInterval: 30000,
  });

  // Query danh sách công nợ chưa có ký nhận của các nhà hàng thuộc nhóm yêu cầu ký nhận (nhóm Trường Hoàng)
  const { data: unsignedDebtsData, refetch: refetchUnsignedDebts } = useQuery({
    queryKey: ['unsignedDebts'],
    queryFn: async () => {
      const res = await api.get('/transactions/unsigned-debts');
      return res.data?.data;
    },
    enabled: Boolean(auth.user && auth.hasPermission('canManageDebt')),
    refetchInterval: 60000,
  });

  // Query danh sách đơn nhập hàng NCC có dấu hiệu bất thường trong 7 ngày gần nhất (hậu kiểm hành vi NCC)
  const { data: supplierAnomaliesData, refetch: refetchSupplierAnomalies } = useQuery({
    queryKey: ['supplierAnomalies'],
    queryFn: async () => {
      const res = await api.get('/suppliers/anomalies?days=7');
      return res.data?.data;
    },
    enabled: Boolean(auth.user && auth.hasPermission('canManageDebt')),
    refetchInterval: 60000,
  });

  // Đánh dấu nhanh một đơn nhập hàng NCC bất thường là "Đã kiểm tra hợp lệ"
  const handleConfirmSupplierAnomalyValid = async (txId) => {
    if (!txId) return;
    try {
      const res = await api.patch(`/suppliers/transactions/${txId}/confirm-valid`);
      if (res.data?.success) {
        showGlobalToast(res.data.message || 'Đã xác nhận đơn nhập hàng hợp lệ!', 'success');
        refetchSupplierAnomalies();
      }
    } catch (err) {
      showGlobalToast(err.response?.data?.message || 'Không thể xác nhận đơn.', 'error');
    }
  };

  // Đánh dấu nhanh một đơn công nợ là đã ký nhận ngay từ Trung tâm Thông báo
  const handleMarkTransactionSigned = async (txId) => {
    if (!txId) return;
    try {
      const res = await api.patch(`/transactions/${txId}/mark-signed`);
      if (res.data?.success) {
        showGlobalToast(res.data.message || 'Đã đánh dấu ký nhận thành công!', 'success');
        refetchUnsignedDebts();
        refetch?.();
      }
    } catch (err) {
      showGlobalToast(err.response?.data?.message || 'Không thể đánh dấu ký nhận.', 'error');
    }
  };

  // 1.8c. Tải danh sách nhân viên đến kỳ trả lương định kỳ theo ngày (ví dụ 10 ngày/lần)
  const { data: salaryCycleDueResponse, refetch: refetchSalaryCycleDue } = useQuery({
    queryKey: ['employees-salary-cycle-due'],
    queryFn: async () => {
      const response = await api.get('/employees/salary-cycle-due');
      return response.data;
    },
    enabled: auth.hasPermission('canManageEmployees'),
    staleTime: 60 * 1000,
  });
  const salaryCycleDueData = salaryCycleDueResponse?.data || { totalDueCount: 0, items: [] };

  // Tổng số mục thông báo hiển thị trên badge nút chuông header (đặt sau unbilledDeliveryData, unsignedDebtsData, supplierAnomaliesData & salaryCycleDueData để tránh TDZ)
  const totalHeaderNotificationCount =
    dueNotifications.length +
    todayPriceSchedules.length +
    (unbilledDeliveryData?.unbilledCount > 0 ? 1 : 0) +
    (unsignedDebtsData?.totalCount > 0 ? 1 : 0) +
    (supplierAnomaliesData?.totalCount > 0 ? 1 : 0) +
    (todayPaymentsSummary.count > 0 ? 1 : 0) +
    (salaryReminderInfo.shouldShow ? 1 : 0) +
    (salaryCycleDueData?.totalDueCount || 0) +
    activeReminderGroups.length +
    (isPeriodicDay ? 1 : 0);

  // 1.9. Dùng React Query tải danh sách nhân viên (tự động tải lại khi đổi tháng xem lương)
  const { data: employeesResponse, isLoading: isLoadingEmployees, refetch: refetchEmployees } = useQuery({
    queryKey: ['employees', salaryMonth],
    queryFn: async () => {
      const response = await api.get(`/employees?monthKey=${salaryMonth}`);
      return response.data;
    },
    enabled: auth.hasPermission('canManageEmployees'),
  });

  // Đồng bộ lại cả danh sách nhân viên lẫn thông báo đến kỳ lương định kỳ sau khi thêm/sửa/trả lương
  const handleRefreshEmployeeAndCycle = () => {
    refetchEmployees();
    refetchSalaryCycleDue();
  };

  // States quản lý thao tác nhân viên
  const [activeOptionsEmpId, setActiveOptionsEmpId] = useState(null);
  const [payingSalaryEmpId, setPayingSalaryEmpId] = useState(null);

  // Lắng nghe sự kiện click ngoài để đóng dropdown menu 3 chấm nhân viên trên Web
  useEffect(() => {
    if (!activeOptionsEmpId || Platform.OS !== 'web' || typeof document === 'undefined') return undefined;

    const handleOutsideClick = () => {
      setActiveOptionsEmpId(null);
    };

    const timer = setTimeout(() => {
      document.addEventListener('click', handleOutsideClick);
    }, 10);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleOutsideClick);
    };
  }, [activeOptionsEmpId]);

  // Gửi yêu cầu chốt trả lương
  const handlePaySalary = async (empId) => {
    if (payingSalaryEmpId) return; // Chống spam click
    setPayingSalaryEmpId(empId);
    try {
      const response = await api.post('/employees/salary/pay', {
        employeeId: empId,
        monthKey: salaryMonth,
      });

      if (response.data.success) {
        showGlobalToast('Đã chốt và chi trả lương tháng thành công!', 'success');
        refetchEmployees(); // Làm mới danh sách nhân viên để cập nhật lương hiển thị & trạng thái
      }
    } catch (err) {
      showGlobalToast(err.response?.data?.message || 'Lỗi thanh toán lương.', 'error');
    } finally {
      setPayingSalaryEmpId(null);
    }
  };

  // Xử lý xác nhận xóa khách hàng trực tiếp trên trang chủ qua PopupModal
  const confirmDeleteCustomer = (customerId, customerName) => {
    popupModalRef.current?.show({
      title: 'Xác nhận xóa',
      message: `Bạn có chắc chắn muốn xóa khách hàng "${customerName}" không? Mọi lịch sử giao dịch liên quan sẽ không thể truy cập trực tiếp nữa.`,
      type: 'confirm',
      confirmText: 'Xóa ngay',
      cancelText: 'Hủy bỏ',
      onConfirm: () => handleDeleteCustomer(customerId),
    });
  };

  // Gửi yêu cầu xóa khách hàng lên backend và làm mới danh sách
  const handleDeleteCustomer = async (customerId) => {
    try {
      const response = await api.delete(`/customers/${customerId}`);
      if (response.data.success) {
        // Tự động gỡ bỏ khách hàng vừa xóa khỏi toàn bộ các nhóm nhà hàng lưu trên máy
        removeCustomerFromSavedGroups(customerId);
        popupModalRef.current?.show({
          title: 'Thành công',
          message: 'Đã xóa khách hàng thành công.',
          type: 'success',
          onConfirm: () => refetch(),
        });
      } else {
        popupModalRef.current?.show({
          title: 'Thất bại',
          message: response.data.message || 'Không thể xóa khách hàng.',
          type: 'error',
        });
      }
    } catch (err) {
      console.error(err);
      popupModalRef.current?.show({
        title: 'Lỗi kết nối',
        message: err.response?.data?.message || 'Có lỗi xảy ra khi kết nối máy chủ để xóa khách hàng.',
        type: 'error',
      });
    }
  };

  const customers = customersResponse?.data || [];
  const customerIdSet = new Set(customers.map((c) => c.id));
  const customerPayments = (paymentsResponse?.data || []).filter((payment) => customerIdSet.has(payment.customerId));

  // Helper lấy định dạng tháng/năm dạng ngắn MM/YYYY
  const getShortMonthYear = (monthKey) => {
    const [year, month] = monthKey.split('-');
    return `${month}/${year}`;
  };

  // Helper rút gọn số tiền hiển thị cho không gian hẹp (Ví dụ: 1.5Tr, 200k)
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
    return `${Math.round(num)}`;
  };

  // Lấy số tháng đang chọn (ví dụ: 9) và tháng trước đó (ví dụ: 8)
  const selectedMonthNum = parseInt(selectedRevenueMonth.split('-')[1], 10);
  const priorMonthNum = selectedMonthNum === 1 ? 12 : selectedMonthNum - 1;

  // 2. Tính toán tổng nợ của toàn bộ khách hàng để hiển thị
  const totalDebt = customers.reduce((sum, c) => sum + (c.debt || 0), 0);
  const selectedMonthPayments = customerPayments.filter((payment) => {
    const paidDate = payment.paidAt ? new Date(payment.paidAt) : null;
    if (!paidDate || isNaN(paidDate.getTime())) return false;
    const monthKey = `${paidDate.getFullYear()}-${(paidDate.getMonth() + 1).toString().padStart(2, '0')}`;
    return monthKey === selectedRevenueMonth;
  });
  const totalCollectedInSelectedMonth = selectedMonthPayments.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);

  // Tính tổng giao dịch (tiền hàng nợ phát sinh) của tháng được chọn
  const customerTransactions = (transactionsResponse?.data || []).filter((t) => customerIdSet.has(t.customerId));
  const selectedMonthTransactions = customerTransactions.filter((transaction) => {
    const tDate = transaction.date ? new Date(transaction.date) : null;
    if (!tDate || isNaN(tDate.getTime())) return false;
    const monthKey = `${tDate.getFullYear()}-${(tDate.getMonth() + 1).toString().padStart(2, '0')}`;
    return monthKey === selectedRevenueMonth;
  });
  const totalTransactionsInSelectedMonth = selectedMonthTransactions.reduce((sum, t) => sum + parseFloat(t.totalAmount || 0), 0);

  // Tính tổng lợi nhuận của tháng được chọn
  const totalProfitInSelectedMonth = selectedMonthTransactions.reduce((sum, t) => {
    if (t.totalProfit !== undefined && t.totalProfit !== null && parseFloat(t.totalProfit) > 0) {
      return sum + parseFloat(t.totalProfit);
    }
    // Fallback tính từ items nếu đơn cũ chưa lưu totalProfit
    if (t.items && Array.isArray(t.items)) {
      const itemsProfit = t.items.reduce((iSum, it) => {
        if (it.profit !== undefined && it.profit !== null && parseFloat(it.profit) > 0) {
          return iSum + parseFloat(it.profit);
        }
        const qty = parseFloat(it.quantity || 0);
        const sellPrice = parseFloat(it.price || 0);
        const itemCostNum = parseFloat(it.costPrice || 0);
        const prodCostNum = parseFloat(it.product?.costPrice || 0);
        const costPrice = itemCostNum > 0 ? itemCostNum : prodCostNum;
        const amt = it.amount !== null && it.amount !== undefined ? parseFloat(it.amount) : Math.round(qty * sellPrice);
        if (costPrice > 0) {
          return iSum + (amt - (qty * costPrice));
        }
        return iSum;
      }, 0);
      return sum + itemsProfit;
    }
    return sum;
  }, 0);

  // Tính tổng công nợ chưa thanh toán của riêng tháng được chọn (chuẩn công nợ theo từng khách)
  const totalDebtInSelectedMonth = useMemo(() => {
    if (!customers || customers.length === 0) return 0;
    const [targetYear, targetMonth] = selectedRevenueMonth.split('-').map(Number);

    // Gom tiền mua hàng theo từng khách hàng trong tháng được chọn
    const purchaseByCustomer = {};
    selectedMonthTransactions.forEach((t) => {
      const cId = t.customerId;
      purchaseByCustomer[cId] = (purchaseByCustomer[cId] || 0) + parseFloat(t.totalAmount || 0);
    });

    // Gom tiền thanh toán theo từng khách hàng cho tháng được chọn
    const paidByCustomer = {};
    customerPayments.forEach((pm) => {
      const amt = parseFloat(pm.amount) || 0;
      const note = (pm.note || '').trim();
      const monthMatch = note.match(/Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{2})\/(\d{4})/i);

      if (monthMatch) {
        const pM = parseInt(monthMatch[1], 10);
        const pY = parseInt(monthMatch[2], 10);
        if (pM === targetMonth && pY === targetYear) {
          paidByCustomer[pm.customerId] = (paidByCustomer[pm.customerId] || 0) + amt;
        }
      } else if (pm.paidAt) {
        const pDate = new Date(pm.paidAt);
        if (!isNaN(pDate.getTime())) {
          const monthKey = `${pDate.getFullYear()}-${(pDate.getMonth() + 1).toString().padStart(2, '0')}`;
          if (monthKey === selectedRevenueMonth) {
            paidByCustomer[pm.customerId] = (paidByCustomer[pm.customerId] || 0) + amt;
          }
        }
      }
    });

    return customers.reduce((sum, c) => {
      const mPurchase = Math.round(purchaseByCustomer[c.id] || 0);
      const mPaid = Math.round(paidByCustomer[c.id] || 0);
      let rawMDebt = Math.max(0, mPurchase - mPaid);
      const cDebt = Math.max(0, c.debt || 0);
      const mDebt = Math.min(rawMDebt, cDebt);
      return sum + mDebt;
    }, 0);
  }, [customers, selectedRevenueMonth, selectedMonthTransactions, customerPayments]);

  // Bóc tách số tiền đã thu trong tháng: phần trả cho đơn tháng này vs phần trả nợ tồn tháng trước
  const { paidForSelectedMonth, paidForPriorMonth } = useMemo(() => {
    let forSelectedMonth = 0;
    let forPriorMonth = 0;

    const [targetYear, targetMonth] = selectedRevenueMonth.split('-').map(Number);

    // Tiền mua hàng trong tháng theo từng khách
    const purchaseByCustomer = {};
    selectedMonthTransactions.forEach((t) => {
      purchaseByCustomer[t.customerId] = (purchaseByCustomer[t.customerId] || 0) + parseFloat(t.totalAmount || 0);
    });

    // Theo dõi số tiền đã trả của từng khách cho đơn tháng này
    const customerMonthPaidTracking = {};

    selectedMonthPayments.forEach((p) => {
      const amt = parseFloat(p.amount || 0);
      const note = (p.note || '').trim();
      const monthMatch = note.match(/Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{1,2})\/(\d{4})/i) ||
        note.match(/Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{1,2})/i);

      if (monthMatch) {
        const pM = parseInt(monthMatch[1], 10);
        const pY = monthMatch[2] ? parseInt(monthMatch[2], 10) : targetYear;
        if (pM === targetMonth && pY === targetYear) {
          // Khách ghi rõ trả cho tháng này
          forSelectedMonth += amt;
          customerMonthPaidTracking[p.customerId] = (customerMonthPaidTracking[p.customerId] || 0) + amt;
        } else {
          // Khách ghi rõ trả cho nợ tồn tháng trước (hoặc tháng khác)
          forPriorMonth += amt;
        }
      } else {
        // Khoản thu không ghi rõ tháng: ưu tiên đối trừ tiền hàng phát sinh trong tháng của khách
        const custPurchase = purchaseByCustomer[p.customerId] || 0;
        const alreadyPaid = customerMonthPaidTracking[p.customerId] || 0;
        const remainingPurchase = Math.max(0, custPurchase - alreadyPaid);

        if (remainingPurchase >= amt) {
          forSelectedMonth += amt;
          customerMonthPaidTracking[p.customerId] = alreadyPaid + amt;
        } else if (remainingPurchase > 0) {
          forSelectedMonth += remainingPurchase;
          forPriorMonth += (amt - remainingPurchase);
          customerMonthPaidTracking[p.customerId] = alreadyPaid + remainingPurchase;
        } else {
          // Khách không có đơn mới trong tháng này -> Toàn bộ tiền trả dùng để thu nợ tồn cũ
          forPriorMonth += amt;
        }
      }
    });

    return {
      paidForSelectedMonth: Math.round(forSelectedMonth),
      paidForPriorMonth: Math.round(forPriorMonth),
    };
  }, [selectedMonthPayments, selectedMonthTransactions, selectedRevenueMonth]);

  const totalCollected = customerPayments.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
  const totalOriginalDebt = totalDebt + totalCollected;
  const collectedByDay = selectedMonthPayments.reduce((groups, payment) => {
    const paidDate = payment.paidAt ? new Date(payment.paidAt) : null;
    const dateKey = paidDate && !isNaN(paidDate.getTime())
      ? `${paidDate.getFullYear()}-${(paidDate.getMonth() + 1).toString().padStart(2, '0')}-${paidDate.getDate().toString().padStart(2, '0')}`
      : 'unknown';
    groups[dateKey] = (groups[dateKey] || 0) + parseFloat(payment.amount || 0);
    return groups;
  }, {});
  const dailyCollectedRows = Object.entries(collectedByDay)
    .map(([dateKey, amount]) => ({ dateKey, amount }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  // 3. Bộ lọc tìm kiếm nhanh theo tên hoặc SĐT khách hàng (hỗ trợ không dấu, viết tắt, nhiều từ rời rạc) và sắp xếp
  const filteredCustomers = customers
    .filter((c) => matchItemSearch(c, search, ['name', 'phone', 'address', 'note']))
    .sort((a, b) => {
      const debtA = a.debt || 0;
      const debtB = b.debt || 0;

      // Ưu tiên những người còn nợ lên đầu
      if (debtA > 0 && debtB <= 0) return -1;
      if (debtB > 0 && debtA <= 0) return 1;

      // Nếu cả hai đều còn nợ, xếp theo số nợ từ lớn đến bé
      if (debtA > 0 && debtB > 0) {
        return debtB - debtA;
      }

      // Nếu cả hai đều không còn nợ, sắp xếp theo tên theo bảng chữ cái tiếng Việt
      return a.name.localeCompare(b.name, 'vi');
    });

  const badCustomers = badCustomersResponse?.data || [];
  const totalBadDebt = badCustomers.reduce((sum, c) => sum + (c.debt || 0), 0);

  const filteredBadCustomers = badCustomers
    .filter((c) => matchItemSearch(c, search, ['name', 'phone', 'address', 'note']))
    .sort((a, b) => {
      const debtA = a.debt || 0;
      const debtB = b.debt || 0;

      // Ưu tiên những người còn nợ lên đầu
      if (debtA > 0 && debtB <= 0) return -1;
      if (debtB > 0 && debtA <= 0) return 1;

      if (debtA > 0 && debtB > 0) {
        return debtB - debtA;
      }

      return a.name.localeCompare(b.name, 'vi');
    });

  const suppliers = suppliersResponse?.data || [];
  const totalSupplierDebt = suppliers.reduce((sum, s) => sum + (s.debt || 0), 0);

  const filteredSuppliers = suppliers
    .filter((s) => matchItemSearch(s, search, ['name', 'phone', 'address', 'note']))
    .sort((a, b) => {
      const debtA = a.debt || 0;
      const debtB = b.debt || 0;

      // Ưu tiên nhà cung cấp mình đang nợ tiền lên đầu
      if (debtA > 0 && debtB <= 0) return -1;
      if (debtB > 0 && debtA <= 0) return 1;

      if (debtA > 0 && debtB > 0) {
        return debtB - debtA;
      }

      return a.name.localeCompare(b.name, 'vi');
    });

  const renderSupplierItem = ({ item, index }) => {
    const hasDebt = item.debt > 0;
    const isOverpaid = item.debt < 0;
    const firstLetter = (item.name || 'S').trim().charAt(0).toUpperCase();

    // Xác định màu sắc tươi sáng cho nhà cung cấp
    const avatarBg = '#FFE4E6';
    const avatarText = '#9F1239';

    if (isDesktop) {
      return (
        <View
          style={[
            styles.pcTableRow,
            isCompactDesktop && styles.pcTableRowCompact,
            index % 2 === 1 && styles.pcTableRowAlt,
          ]}
        >
          <Text style={[styles.pcColStt, isCompactDesktop && styles.pcColSttCompact]}>{index + 1}</Text>

          <TouchableOpacity
            style={styles.pcColCustomer}
            onPress={() => {
              setSelectedSupplier(item);
              supplierHistoryModalRef.current?.open(item);
            }}
            activeOpacity={0.7}
          >
            <View style={[styles.pcAvatar, { backgroundColor: avatarBg }]}>
              <Text style={[styles.pcAvatarText, { color: avatarText }]}>{firstLetter}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.pcCustomerName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.pcCustomerPhone} numberOfLines={1}>
                {item.phone ? `📞 ${item.phone}` : 'Chưa có SĐT'}
              </Text>
            </View>
          </TouchableOpacity>

          <View style={[styles.pcColDebt, isCompactDesktop && styles.pcColDebtCompact]}>
            {hasDebt ? (
              <Text style={[styles.pcDebtAmount, { color: '#9F1239' }]} numberOfLines={1}>
                {formatCurrency(item.debt)}
              </Text>
            ) : isOverpaid ? (
              <View style={styles.overpaidBadge}>
                <Text style={styles.overpaidBadgeText} numberOfLines={1}>
                  Thừa: {formatCurrency(Math.abs(item.debt))}
                </Text>
              </View>
            ) : (
              <View style={styles.noDebtBadge}>
                <Text style={styles.noDebtBadgeText} numberOfLines={1}>Đã trả đủ ✅</Text>
              </View>
            )}
          </View>

          <View style={[styles.pcColSupplierActions, { width: pcSupplierActionsWidth }, isCompactDesktop && styles.pcColActionsCompact]}>
            <TouchableOpacity
              style={[styles.viewDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
              onPress={() => {
                setSelectedSupplier(item);
                supplierHistoryModalRef.current?.open(item);
              }}
              activeOpacity={0.6}
            >
              <Text style={[styles.viewDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                👁️ Lịch sử
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.addDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
              onPress={() => {
                setSelectedSupplier(item);
                supplierDebtModalRef.current?.open(item);
              }}
              activeOpacity={0.6}
            >
              <Text style={[styles.addDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                📥 Nhập hàng
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.payBadDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
              onPress={() => {
                setSelectedSupplier(item);
                supplierPaymentModalRef.current?.open(item.debt > 0 ? item.debt : '', item);
              }}
              activeOpacity={0.6}
            >
              <Text style={[styles.payBadDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                💵 Trả tiền
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.deleteSupplierBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
              onPress={() => confirmDeleteSupplier(item)}
              activeOpacity={0.6}
            >
              <Text style={[styles.deleteSupplierBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                🗑️ Xóa
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.customerCard,
          hasDebt
            ? styles.supplierCardDebtStripe
            : styles.supplierCardNoDebtStripe
        ]}
      >
        <View style={styles.customerCardClickable}>
          {/* PHẦN TRÊN: Thông tin nhà cung cấp & dư nợ */}
          <View style={styles.cardHeaderSection}>
            <View style={[styles.customerAvatar, { backgroundColor: avatarBg }]}>
              <Text style={[styles.customerAvatarText, { color: avatarText }]}>{firstLetter}</Text>
            </View>

            <View style={styles.cardInfo}>
              <Text style={styles.customerName} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.customerPhone} numberOfLines={1}>
                {item.phone ? `📞 ${item.phone}` : '📞 Không có số điện thoại'}
              </Text>
            </View>

            <View style={styles.cardDebtStatusSection}>
              {hasDebt ? (
                <View style={styles.debtValueContainer}>
                  <Text style={[styles.debtValueAmount, { color: '#9F1239' }]}>{formatCurrency(item.debt)}</Text>
                  <Text style={styles.debtValueLabel}>cần trả lò ⚠️</Text>
                </View>
              ) : isOverpaid ? (
                <View style={styles.debtValueContainer}>
                  <Text style={[styles.debtValueAmount, { color: '#0369A1' }]}>{formatCurrency(Math.abs(item.debt))}</Text>
                  <Text style={[styles.debtValueLabel, { color: '#0369A1' }]}>trả thừa 💰</Text>
                </View>
              ) : (
                <View style={styles.noDebtBadge}>
                  <Text style={styles.noDebtBadgeText}>Đã trả đủ ✅</Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.cardDivider} />

          {/* PHẦN DƯỚI: Các nút hành động trải đều 1 hàng gọn đẹp trên mọi kích thước điện thoại & tablet */}
          <View style={styles.cardDebtContainer}>
            <View style={[styles.actionsRightGroup, isCompactMobile && styles.actionsRowFullWidth, isSmallMobile && { gap: 4 }]}>
              {/* Nút xem lịch sử dòng tiền */}
              <AnimatedPressable
                style={[styles.viewDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlex]}
                onPress={() => {
                  setSelectedSupplier(item);
                  supplierHistoryModalRef.current?.open(item);
                }}
                activeOpacity={0.6}
              >
                <Text style={[styles.viewDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                  👁️ Lịch sử
                </Text>
              </AnimatedPressable>

              {/* Nút nhập hàng ghi nợ thêm */}
              <AnimatedPressable
                style={[styles.addDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlexWide]}
                onPress={() => {
                  setSelectedSupplier(item);
                  supplierDebtModalRef.current?.open(item);
                }}
                activeOpacity={0.6}
              >
                <Text style={[styles.addDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                  📥 Nhập hàng
                </Text>
              </AnimatedPressable>

              {/* Nút trả tiền hàng */}
              <AnimatedPressable
                style={[styles.payBadDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlex]}
                onPress={() => {
                  setSelectedSupplier(item);
                  supplierPaymentModalRef.current?.open(item.debt > 0 ? item.debt : '', item);
                }}
                activeOpacity={0.6}
              >
                <Text style={[styles.payBadDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                  💵 Trả tiền
                </Text>
              </AnimatedPressable>

              {/* Nút xóa nhà cung cấp: thu gọn thành icon trên màn hình nhỏ để không bị rớt dòng */}
              <AnimatedPressable
                style={[
                  styles.deleteSupplierBtn,
                  styles.cardActionBtn,
                  windowWidth < 460 && styles.mobileDeleteIconBtn,
                ]}
                onPress={() => confirmDeleteSupplier(item)}
                activeOpacity={0.6}
                accessibilityLabel="Xóa nhà cung cấp"
              >
                <Text style={[styles.deleteSupplierBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                  {windowWidth < 460 ? '🗑️' : '🗑️ Xóa'}
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </View>
    );
  };

  // Xác nhận xóa nhà cung cấp
  const confirmDeleteSupplier = (item) => {
    const hasDebt = (item.debt || 0) > 0;
    const warningMsg = hasDebt
      ? `Nhà cung cấp "${item.name}" hiện đang có dư nợ ${formatCurrency(item.debt)}. Bạn có chắc chắn muốn xóa nhà cung cấp này không? Lịch sử giao dịch vẫn được lưu trữ an toàn.`
      : `Bạn có chắc chắn muốn xóa nhà cung cấp "${item.name}" không?`;

    popupModalRef.current?.show({
      title: 'Xác nhận xóa nhà cung cấp',
      message: warningMsg,
      type: 'confirm',
      confirmText: 'Xóa ngay',
      cancelText: 'Hủy bỏ',
      onConfirm: () => handleDeleteSupplier(item.id, item.name),
    });
  };

  const handleDeleteSupplier = async (supplierId, supplierName) => {
    try {
      const response = await api.delete(`/suppliers/${supplierId}`);
      if (response.data.success) {
        showGlobalToast(`Đã xóa nhà cung cấp "${supplierName}" thành công!`, 'success');
        refetchSuppliers();
      } else {
        showGlobalToast(response.data.message || 'Không thể xóa nhà cung cấp.', 'error');
      }
    } catch (err) {
      console.error('Lỗi khi xóa nhà cung cấp:', err);
      showGlobalToast(err.response?.data?.message || 'Có lỗi xảy ra khi xóa nhà cung cấp.', 'error');
    }
  };

  const confirmDeleteEmployee = (empId, empName) => {
    popupModalRef.current?.show({
      title: 'Xác nhận xóa',
      message: `Bạn có chắc chắn muốn xóa nhân viên "${empName}" khỏi sạp không?`,
      type: 'confirm',
      confirmText: 'Xóa ngay',
      cancelText: 'Hủy bỏ',
      onConfirm: () => handleDeleteEmployee(empId),
    });
  };

  const handleDeleteEmployee = async (empId) => {
    try {
      const response = await api.delete(`/employees/${empId}`);
      if (response.data.success) {
        popupModalRef.current?.show({
          title: 'Thành công',
          message: 'Đã xóa nhân viên thành công.',
          type: 'success',
          onConfirm: () => refetchEmployees(),
        });
      }
    } catch (err) {
      popupModalRef.current?.show({
        title: 'Thất bại',
        message: err.response?.data?.message || 'Có lỗi xảy ra khi xóa nhân viên.',
        type: 'error',
      });
    }
  };

  const renderEmployeeItem = ({ item }) => {
    const firstLetter = (item.name || 'E').trim().charAt(0).toUpperCase();
    const avatarBg = '#E0F2FE'; // Xanh dương nhạt
    const avatarText = '#0369A1'; // Xanh dương đậm
    const remainingSalary = item.remainingSalary !== undefined
      ? item.remainingSalary
      : (item.baseSalary - (item.leaveDeduction || 0) - (item.totalAdvances || 0) + (item.carryOver || 0));
    const showOptions = activeOptionsEmpId === item.id;

    const formatEmployeeStartDate = (dateStr) => {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
    };

    const formatEmpLeaveDates = (leaves) => {
      if (!Array.isArray(leaves) || leaves.length === 0) return '';
      const dateList = leaves
        .map((l) => {
          const d = l.date ? new Date(l.date) : null;
          if (!d || isNaN(d.getTime())) return '';
          const day = d.getDate();
          const month = d.getMonth() + 1;
          const isHalf = l.shift === 'HALF';
          return isHalf ? `${day}/${month}(0.5b)` : `${day}/${month}`;
        })
        .filter(Boolean);
      return dateList.length > 0 ? ` (${dateList.join(', ')})` : '';
    };

    // Tính toán thông tin lương luỹ kế tính đến ngày hiện tại (đã trừ tạm ứng và trừ đợt trả lương, trừ bớt số công đã trả)
    const computeCurrentSalaryInfo = () => {
      const paidDays = Number(item.paidWorkingDays) || 0;
      if (item.currentRemainingSalary !== undefined && item.currentWorkingDays !== undefined) {
        const displayDays = item.remainingCurrentWorkingDays !== undefined
          ? item.remainingCurrentWorkingDays
          : Math.max(0, Math.round((item.currentWorkingDays - paidDays) * 100) / 100);
        return {
          currentSalary: item.currentRemainingSalary,
          rawCurrentSalary: item.currentSalary,
          currentWorkingDays: displayDays,
          currentDayCutoff: item.currentDayCutoff,
          isCurrentMonth: item.isCurrentMonth,
          isPastMonth: item.isPastMonth,
          isFutureMonth: item.isFutureMonth,
        };
      }
      if (item.currentSalary !== undefined && item.currentWorkingDays !== undefined) {
        const netCur = Math.max(0, item.currentSalary - (item.totalAdvances || 0) - (item.totalPaidSalary || 0));
        const displayDays = item.remainingCurrentWorkingDays !== undefined
          ? item.remainingCurrentWorkingDays
          : Math.max(0, Math.round((item.currentWorkingDays - paidDays) * 100) / 100);
        return {
          currentSalary: netCur,
          rawCurrentSalary: item.currentSalary,
          currentWorkingDays: displayDays,
          currentDayCutoff: item.currentDayCutoff,
          isCurrentMonth: item.isCurrentMonth,
          isPastMonth: item.isPastMonth,
          isFutureMonth: item.isFutureMonth,
        };
      }

      // Fallback tính toán tại Frontend nếu chưa tải dữ liệu mới
      const now = new Date();
      const [mStr, yStr] = (salaryMonth || '').split('/');
      const targetMonth = parseInt(mStr, 10) || (now.getMonth() + 1);
      const targetYear = parseInt(yStr, 10) || now.getFullYear();
      const totalDays = getDaysInMonthFromStr(salaryMonth);

      const isCurrentMonth = (targetYear === now.getFullYear() && targetMonth === (now.getMonth() + 1));
      const isPastMonth = (targetYear < now.getFullYear() || (targetYear === now.getFullYear() && targetMonth < (now.getMonth() + 1)));
      const isFutureMonth = (targetYear > now.getFullYear() || (targetYear === now.getFullYear() && targetMonth > (now.getMonth() + 1)));

      let cutoff = totalDays;
      if (isCurrentMonth) {
        cutoff = Math.min(now.getDate(), totalDays);
      } else if (isFutureMonth) {
        cutoff = 0;
      }

      let startDay = 1;
      if (item.startDate) {
        const sd = new Date(item.startDate);
        if (sd.getFullYear() === targetYear && (sd.getMonth() + 1) === targetMonth) {
          startDay = sd.getDate();
        } else if (sd.getFullYear() > targetYear || (sd.getFullYear() === targetYear && (sd.getMonth() + 1) > targetMonth)) {
          startDay = totalDays + 1;
        }
      }

      const eligible = (!isFutureMonth && cutoff >= startDay) ? (cutoff - startDay + 1) : 0;
      const leaveD = item.leaveDays || 0;
      const curWorkDays = Math.max(0, eligible - leaveD);
      const displayCurWorkDays = Math.max(0, Math.round((curWorkDays - paidDays) * 100) / 100);
      const curSal = Math.max(0, Math.round((item.baseSalary / totalDays) * curWorkDays));
      const netCur = Math.max(0, curSal - (item.totalAdvances || 0) - (item.totalPaidSalary || 0));

      return {
        currentSalary: netCur,
        rawCurrentSalary: curSal,
        currentWorkingDays: displayCurWorkDays,
        currentDayCutoff: cutoff,
        isCurrentMonth,
        isPastMonth,
        isFutureMonth,
      };
    };

    const currentInfo = computeCurrentSalaryInfo();
    const daysInMonth = getDaysInMonthFromStr(salaryMonth);
    const dailyRate = Math.round(item.baseSalary / daysInMonth);

    return (
      <View style={[styles.empCardCompact, { position: 'relative' }, showOptions && { zIndex: 999999, elevation: 999999 }]}>
        {/* HÀNG 1: THÔNG TIN NHÂN VIÊN & LƯƠNG TỔNG QUAN */}
        <View style={styles.empHeaderRowCompact}>
          {/* CỘT TRÁI: AVATAR + TÊN + MÃ LƯƠNG / CHỨC VỤ */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1.1, minWidth: 0 }}>
            <View style={[styles.empAvatarSmall, { backgroundColor: avatarBg }]}>
              <Text style={[styles.empAvatarTextSmall, { color: avatarText }]}>{firstLetter}</Text>
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                <Text style={styles.empNameTextCompact} numberOfLines={1}>
                  {item.name}
                </Text>
                {item.accessCode ? (
                  <View style={styles.empCodeBadgeSmall}>
                    <Text style={styles.empCodeBadgeTextSmall}>#{item.accessCode}</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.empSubTextCompact} numberOfLines={1}>
                {item.role || 'Nhân viên'} {item.phone ? `• ${item.phone}` : ''}
                {item.startDate ? ` • Vào: ${formatEmployeeStartDate(item.startDate)}` : ''}
              </Text>
              {item.isBeforeJoined && (
                <Text style={{ fontSize: 9.5, color: '#D97706', fontWeight: 'bold' }}>⏳ Chưa vào làm tháng này</Text>
              )}
            </View>
          </View>

          {/* CỘT PHẢI: LƯƠNG THỰC LĨNH + LƯƠNG TÍNH ĐẾN NAY + NÚT MENU */}
          <View style={{ alignItems: 'flex-end', flex: 0.9 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 10, color: '#64748B', fontWeight: '500' }}>
                {item.isPartiallyPaid ? 'Còn lại:' : (item.isPaid ? 'Đã trả đủ:' : 'Thực lĩnh:')}
              </Text>
              <Text style={[
                styles.empSalaryAmountCompact,
                {
                  color: item.isPaid ? '#059669' : (remainingSalary < 0 ? '#EF4444' : (item.isPartiallyPaid ? '#D97706' : '#0369A1')),
                }
              ]}>
                {item.isPaid
                  ? formatCurrency(item.monthNetSalary || item.calculatedSalary)
                  : formatCurrency(remainingSalary)}
              </Text>

              {/* Nút 3 chấm menu nhỏ gọn góc phải */}
              <View style={{ marginLeft: 2 }}>
                <AnimatedPressable
                  style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center' }}
                  onPress={(e) => {
                    if (e && e.stopPropagation) e.stopPropagation();
                    setActiveOptionsEmpId(activeOptionsEmpId === item.id ? null : item.id);
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={{ color: '#64748B', fontSize: 13, fontWeight: 'bold', lineHeight: 14 }}>⋮</Text>
                </AnimatedPressable>
              </View>
            </View>

            {/* Dòng Lương tính đến hiện tại */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 }}>
              <Text style={{ fontSize: 10, color: '#64748B' }}>
                Đến {currentInfo.isCurrentMonth && currentInfo.currentDayCutoff ? `${currentInfo.currentDayCutoff}/${salaryMonth.split('/')[0]}` : 'nay'}:
              </Text>
              <Text style={{ fontSize: 11, fontWeight: 'bold', color: item.totalPaidSalary > 0 && currentInfo.currentSalary === 0 ? '#059669' : '#0284C7' }}>
                {formatCurrency(currentInfo.currentSalary)}
              </Text>
              <Text style={{ fontSize: 9.5, color: '#94A3B8' }}>
                ({currentInfo.currentWorkingDays}c)
              </Text>
            </View>
          </View>
        </View>

        {/* HÀNG 2: BẢNG CHỈ SỐ ĐỐI SOÁT 4 Ô TINH GỌN (LƯƠNG GỐC | ĐÃ ỨNG | NGHỈ | ĐỊNH MỨC) */}
        <View style={styles.empMetricsStripCompact}>
          <View style={styles.empMetricColCompact}>
            <Text style={styles.empMetricLabelCompact}>Lương gốc</Text>
            <Text style={styles.empMetricValueCompact} numberOfLines={1}>
              {formatCurrency(item.baseSalary)}
            </Text>
          </View>

          <View style={styles.empMetricDividerCompact} />

          <View style={styles.empMetricColCompact}>
            <Text style={styles.empMetricLabelCompact}>Đã ứng</Text>
            <Text style={[styles.empMetricValueCompact, item.totalAdvances > 0 && { color: '#D97706', fontWeight: 'bold' }]} numberOfLines={1}>
              {item.totalAdvances > 0 ? `-${formatCurrency(item.totalAdvances)}` : '0 đ'}
            </Text>
          </View>

          <View style={styles.empMetricDividerCompact} />

          <View style={styles.empMetricColCompact}>
            <Text style={styles.empMetricLabelCompact}>Nghỉ</Text>
            <Text style={[styles.empMetricValueCompact, item.leaveDays > 0 && { color: '#DC2626', fontWeight: 'bold' }]} numberOfLines={1}>
              {item.leaveDays > 0 ? `${item.leaveDays} buổi${formatEmpLeaveDates(item.leaves)}` : '0'}
            </Text>
          </View>

          <View style={styles.empMetricDividerCompact} />

          <View style={styles.empMetricColCompact}>
            <Text style={styles.empMetricLabelCompact}>Định mức</Text>
            <Text style={[styles.empMetricValueCompact, { color: '#64748B' }]} numberOfLines={1}>
              ~{formatCurrency(dailyRate)}/c
            </Text>
          </View>
        </View>

        {/* CÁC THÔNG TIN ĐẶC BIỆT NẾU CÓ (ĐÃ TRẢ 1 PHẦN / NỢ THÁNG TRƯỚC / VÀO GIỮA THÁNG) */}
        {item.isPartiallyPaid && (
          <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginBottom: 5 }}>
            <Text style={{ fontSize: 10, color: '#D97706', fontWeight: '600', textAlign: 'center' }}>
              ⏳ Đã trả: {formatCurrency(item.totalPaidSalary)}{Number(item.paidWorkingDays) > 0 ? ` (${item.paidWorkingDays}c)` : ''} • Còn cần thanh toán: {formatCurrency(remainingSalary)}
            </Text>
          </View>
        )}
        {item.carryOver < 0 && (
          <View style={{ backgroundColor: '#FEF2F2', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginBottom: 5 }}>
            <Text style={{ fontSize: 10, color: '#EF4444', fontWeight: '600', textAlign: 'center' }}>
              ⚠️ Nợ tháng trước chuyển sang: {formatCurrency(item.carryOver)}
            </Text>
          </View>
        )}
        {item.joinedMidMonth && (
          <View style={{ backgroundColor: '#F0F9FF', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginBottom: 5 }}>
            <Text style={{ fontSize: 10, color: '#0284C7', fontWeight: '600', textAlign: 'center' }}>
              📅 Vào làm giữa tháng: {item.workingDays} công = {formatCurrency(item.calculatedSalary)}
            </Text>
          </View>
        )}
        {item.salaryCycleStatus && (
          <View
            style={{
              backgroundColor: item.salaryCycleStatus.isDue ? '#FEF2F2' : '#EFF6FF',
              borderWidth: 1,
              borderColor: item.salaryCycleStatus.isDue ? '#FECACA' : '#BFDBFE',
              paddingHorizontal: 6,
              paddingVertical: 3,
              borderRadius: 6,
              marginBottom: 5,
            }}
          >
            <Text
              style={{
                fontSize: 10.5,
                color: item.salaryCycleStatus.isDue ? '#DC2626' : '#1D4ED8',
                fontWeight: '700',
                textAlign: 'center',
              }}
            >
              {item.salaryCycleStatus.isDue
                ? `⏰ Kỳ ${item.salaryCycleStatus.salaryCycleDays} ngày (${item.salaryCycleStatus.periodFromDisplay.slice(0, 5)} → ${item.salaryCycleStatus.periodToDisplay.slice(0, 5)}) • ${item.salaryCycleStatus.isOverdue ? `Quá hạn ${item.salaryCycleStatus.overdueDays} ngày!` : 'Đến kỳ trả lương hôm nay!'}`
                : `📅 Kỳ ${item.salaryCycleStatus.salaryCycleDays} ngày (${item.salaryCycleStatus.periodFromDisplay.slice(0, 5)} → ${item.salaryCycleStatus.periodToDisplay.slice(0, 5)}) • Còn ${item.salaryCycleStatus.daysRemaining} ngày`}
            </Text>
          </View>
        )}

        {/* HÀNG 3: BỘ 4 NÚT THAO TÁC TRÊN 1 DÒNG DUY NHẤT */}
        <View style={styles.empActionsRowSingle}>
          <AnimatedPressable
            style={[styles.empActionBtnSingle, { backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }]}
            onPress={() => {
              setSelectedEmployee(item);
              employeeHistoryModalRef.current?.open(item);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.empActionBtnTextSingle, { color: '#334155' }]} numberOfLines={1}>👁️ Lịch sử</Text>
          </AnimatedPressable>

          <AnimatedPressable
            style={[styles.empActionBtnSingle, { backgroundColor: '#FEF2F2', borderColor: '#FECDD3' }]}
            onPress={() => {
              setSelectedEmployee(item);
              employeeLeaveModalRef.current?.open(item);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.empActionBtnTextSingle, { color: '#DC2626' }]} numberOfLines={1}>📝 Xin nghỉ</Text>
          </AnimatedPressable>

          <AnimatedPressable
            style={[styles.empActionBtnSingle, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}
            onPress={() => {
              setSelectedEmployee(item);
              salaryAdvanceModalRef.current?.open();
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.empActionBtnTextSingle, { color: '#D97706' }]} numberOfLines={1}>💸 Ứng lương</Text>
          </AnimatedPressable>

          <AnimatedPressable
            style={[styles.empActionBtnSingle, { backgroundColor: '#059669', borderColor: '#059669', flex: 1.15 }]}
            onPress={() => {
              const cycleRange = item.salaryCycleStatus
                ? {
                    fromDate: item.salaryCycleStatus.periodFromDisplay,
                    toDate: item.salaryCycleStatus.periodToDisplay,
                    note: `Lương kỳ ${item.salaryCycleStatus.salaryCycleDays} ngày`,
                  }
                : null;
              paySalaryModalRef.current?.open(item, salaryMonth, cycleRange);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.empActionBtnTextSingle, { color: '#FFFFFF', fontWeight: 'bold' }]} numberOfLines={1}>💵 Trả lương</Text>
          </AnimatedPressable>
        </View>

        {/* Dropdown Menu Sửa / Xóa Nhân viên: đặt ở cấp cao nhất của thẻ để đè lên mọi hàng bên dưới */}
        {showOptions && (
          <View style={styles.employeeOptionsDropdown}>
            <TouchableOpacity
              style={styles.employeeOptionsDropdownItem}
              onPress={(e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                setActiveOptionsEmpId(null);
                editEmployeeModalRef.current?.open(item);
              }}
            >
              <Text style={styles.employeeOptionsDropdownText}>✏️ Sửa thông tin</Text>
            </TouchableOpacity>
            <View style={styles.employeeOptionsDropdownDivider} />
            <TouchableOpacity
              style={styles.employeeOptionsDropdownItem}
              onPress={(e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                setActiveOptionsEmpId(null);
                confirmDeleteEmployee(item.id, item.name);
              }}
            >
              <Text style={[styles.employeeOptionsDropdownText, { color: '#EF4444' }]}>🗑️ Xóa nhân viên</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // Định dạng hiển thị tiền VNĐ (Ví dụ: 1.500.000 đ)
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND'
    }).format(amount).replace('₫', 'đ');
  };

  const formatPaymentDate = (dateKey) => {
    if (dateKey === 'unknown') return 'Không rõ ngày';
    const date = new Date(`${dateKey}T00:00:00`);
    return date.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const formatRevenueMonth = (monthKey) => {
    const [year, month] = monthKey.split('-');
    return `Tháng ${month}/${year}`;
  };

  const adjustRevenueMonth = (months) => {
    const [year, month] = selectedRevenueMonth.split('-').map(Number);
    const date = new Date(year, month - 1 + months, 1);
    setSelectedRevenueMonth(`${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}`);
  };

  const renderCustomerItem = ({ item, index }) => {
    const hasDebt = item.debt > 0;
    const isOverpaid = item.debt < 0;
    const isBadDebtCustomer = item.isBadDebt === true;
    // Nhân viên là tài khoản có workspaceMember (thành viên workspace của chủ)
    const isEmployee = !!auth.user?.workspaceMember;
    // Lấy chữ cái đầu của tên khách hàng làm avatar
    const firstLetter = (item.name || 'K').trim().charAt(0).toUpperCase();

    // Xác định màu nền avatar ngẫu nhiên dựa trên tên để sinh động
    const avatarBgColors = ['#FFE2E2', '#E3F2FD', '#E8F5E9', '#FFF3E0', '#F3E5F5', '#E0F7FA'];
    const avatarTextColors = ['#D32F2F', '#1976D2', '#388E3C', '#F57C00', '#7B1FA2', '#0097A7'];
    const charCode = item.name ? item.name.charCodeAt(0) : 0;
    const colorIdx = charCode % avatarBgColors.length;
    const avatarBg = avatarBgColors[colorIdx];
    const avatarText = avatarTextColors[colorIdx];

    const activeLock = getLock('CUSTOMER', item.id);
    const isLockedByOther = activeLock && activeLock.userId !== auth.user?.id;

    // Giao diện Bảng ngang cô đọng dành riêng cho màn hình PC rộng (>= 1024px)
    if (isDesktop && !isBadDebtCustomer) {
      return (
        <View
          style={[
            styles.pcTableRow,
            isCompactDesktop && styles.pcTableRowCompact,
            index % 2 === 1 && styles.pcTableRowAlt,
            activeMenuId === item.id && { zIndex: 100, elevation: 100 },
          ]}
        >
          {isLockedByOther ? (
            <ResourceLockOverlay lockInfo={activeLock} borderRadius={8} />
          ) : null}

          <Text style={[styles.pcColStt, isCompactDesktop && styles.pcColSttCompact]}>{index + 1}</Text>

          <TouchableOpacity
            style={styles.pcColCustomer}
            onPress={() => {
              setSelectedCustomerId(item.id);
              if (isEmployee) {
                debtModalRef.current?.open();
              } else {
                customerDebtHistoryModalRef.current?.open(item);
              }
            }}
            activeOpacity={0.7}
          >
            <View style={[styles.pcAvatar, { backgroundColor: avatarBg }]}>
              <Text style={[styles.pcAvatarText, { color: avatarText }]}>{firstLetter}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.pcCustomerName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.pcCustomerPhone} numberOfLines={1}>
                {item.phone ? `📞 ${item.phone}` : 'Chưa có SĐT'}
              </Text>
            </View>
          </TouchableOpacity>

          {!isEmployee && (
            <View style={[styles.pcColDebt, isCompactDesktop && styles.pcColDebtCompact]}>
              {hasDebt ? (
                <Text style={styles.pcDebtAmount} numberOfLines={1}>{formatCurrency(item.debt)}</Text>
              ) : isOverpaid ? (
                <View style={styles.overpaidBadge}>
                  <Text style={styles.overpaidBadgeText} numberOfLines={1}>
                    Thừa: {formatCurrency(Math.abs(item.debt))}
                  </Text>
                </View>
              ) : (
                <View style={styles.noDebtBadge}>
                  <Text style={styles.noDebtBadgeText} numberOfLines={1}>Hết nợ ✅</Text>
                </View>
              )}
            </View>
          )}

          <View style={[styles.pcColActions, { width: pcCustomerActionsWidth }, isCompactDesktop && styles.pcColActionsCompact]}>
            {isEmployee ? (
              <TouchableOpacity
                style={[styles.addDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
                onPress={() => {
                  setSelectedCustomerId(item.id);
                  debtModalRef.current?.open();
                }}
                activeOpacity={0.6}
              >
                <Text style={[styles.addDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                  Ghi nợ
                </Text>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.viewDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
                  onPress={() => {
                    setSelectedCustomerId(item.id);
                    customerDebtHistoryModalRef.current?.open(item);
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.viewDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                    Xem nợ
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.addDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
                  onPress={() => {
                    setSelectedCustomerId(item.id);
                    debtModalRef.current?.open();
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.addDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                    Ghi nợ
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.returnGoodsBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
                  onPress={() => {
                    setSelectedCustomerId(item.id);
                    returnGoodsModalRef.current?.open(item);
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.returnGoodsBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                    Trả hàng
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.exportDebtBtn, styles.pcActionBtn, isCompactDesktop && styles.pcActionBtnCompact]}
                  onPress={() => exportDebtModalRef.current?.open(item)}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.exportDebtBtnText, styles.pcActionBtnText, isCompactDesktop && styles.pcActionBtnTextCompact]} numberOfLines={1}>
                    Xuất nợ
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {!isEmployee && (
              <View style={styles.actionMenuContainer}>
                <TouchableOpacity
                  style={[styles.threeDotsBtn, styles.pcThreeDotsBtn]}
                  onPress={() => setActiveMenuId(activeMenuId === item.id ? null : item.id)}
                  activeOpacity={0.6}
                >
                  <Text style={styles.threeDotsText}>⋮</Text>
                </TouchableOpacity>

                {activeMenuId === item.id && (
                  <View style={styles.dropdownMenu}>
                    <TouchableOpacity
                      style={styles.dropdownItem}
                      onPress={() => {
                        setActiveMenuId(null);
                        editCustomerModalRef.current?.open(item);
                      }}
                    >
                      <Text style={styles.dropdownItemText}>✏️ Sửa</Text>
                    </TouchableOpacity>
                    <View style={styles.menuDivider} />
                    <TouchableOpacity
                      style={styles.dropdownItem}
                      onPress={() => {
                        setActiveMenuId(null);
                        confirmDeleteCustomer(item.id, item.name);
                      }}
                    >
                      <Text style={[styles.dropdownItemText, styles.deleteText]}>🗑️ Xóa</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.customerCard,
          isBadDebtCustomer
            ? styles.customerCardBadDebtStripe
            : hasDebt
              ? styles.customerCardDebtStripe
              : styles.customerCardNoDebtStripe,
          activeMenuId === item.id && { zIndex: 10, elevation: 10 }
        ]}
      >
        {/* Lớp phủ Overlay nếu khách hàng này đang có người khác xử lý */}
        {isLockedByOther ? (
          <ResourceLockOverlay lockInfo={activeLock} borderRadius={12} />
        ) : null}
        <View style={styles.customerCardClickable}>
          {/* PHẦN TRÊN: Thông tin khách hàng và dư nợ (Click để mở lịch sử công nợ) */}
          <TouchableOpacity
            style={styles.cardHeaderTouchable}
            onPress={() => {
              setSelectedCustomerId(item.id);
              if (isEmployee) {
                debtModalRef.current?.open();
              } else {
                customerDebtHistoryModalRef.current?.open(item);
              }
            }}
            activeOpacity={0.7}
          >
            <View style={styles.cardHeaderSection}>
              {/* Avatar chữ cái đại diện */}
              <View style={[styles.customerAvatar, { backgroundColor: avatarBg }]}>
                <Text style={[styles.customerAvatarText, { color: avatarText }]}>{firstLetter}</Text>
              </View>

              {/* Thông tin tên & số điện thoại */}
              <View style={styles.cardInfo}>
                <Text style={styles.customerName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.customerPhone} numberOfLines={1}>
                  {item.phone ? `📞 ${item.phone}` : '📞 Không có số điện thoại'}
                </Text>
              </View>

              {/* Trạng thái công nợ bên phải: Ẩn hoàn toàn với nhân viên */}
              {!isEmployee && (
                <View style={styles.cardDebtStatusSection}>
                  {isBadDebtCustomer ? (
                    <View style={styles.badDebtValueContainer}>
                      <Text style={styles.badDebtValueAmount}>{formatCurrency(item.debt)}</Text>
                      <Text style={styles.badDebtValueLabel}>NỢ XẤU ⚠️</Text>
                    </View>
                  ) : hasDebt ? (
                    <View style={styles.debtValueContainer}>
                      <Text style={styles.debtValueAmount}>{formatCurrency(item.debt)}</Text>
                      <Text style={styles.debtValueLabel}>còn nợ ⚠️</Text>
                    </View>
                  ) : isOverpaid ? (
                    <View style={styles.debtValueContainer}>
                      <Text style={[styles.debtValueAmount, { color: '#0369A1' }]}>{formatCurrency(Math.abs(item.debt))}</Text>
                      <Text style={[styles.debtValueLabel, { color: '#0369A1' }]}>trả thừa 💰</Text>
                    </View>
                  ) : (
                    <View style={styles.noDebtBadge}>
                      <Text style={styles.noDebtBadgeText}>Hết nợ ✅</Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          </TouchableOpacity>

          {/* Đường phân cách nét đứt nhẹ */}
          <View style={styles.cardDivider} />

          {/* PHẦN DƯỚI: Các nút hành động trải đều mượt mà trên mobile và gọn gàng trên tablet */}
          <View style={styles.cardDebtContainer}>
            <View
              style={[
                styles.actionsRightGroup,
                isCompactMobile && !isBadDebtCustomer && !isEmployee && styles.actionsRowFullWidth,
                isSmallMobile && { gap: 4 },
              ]}
            >
              {isBadDebtCustomer ? (
                <TouchableOpacity
                  style={[
                    styles.payBadDebtBtn,
                    styles.cardActionBtn,
                    item.debt <= 0 && styles.payBadDebtBtnDisabled
                  ]}
                  onPress={(e) => {
                    if (e && e.stopPropagation) {
                      e.stopPropagation();
                    }
                    setSelectedCustomerId(item.id);
                    // Mở PaymentModal với số tiền nợ hiện tại để điền sẵn làm mặc định
                    paymentModalRef.current?.open(item.debt || '');
                  }}
                  activeOpacity={0.6}
                  disabled={item.debt <= 0}
                >
                  <Text style={[
                    styles.payBadDebtBtnText,
                    styles.cardActionBtnText,
                    item.debt <= 0 && styles.payBadDebtBtnTextDisabled
                  ]} numberOfLines={1}>
                    {item.debt <= 0 ? '✅ Đã trả đủ' : '💰 Đã trả'}
                  </Text>
                </TouchableOpacity>
              ) : isEmployee ? (
                // Nhân viên: chỉ hiện nút Ghi nợ, ẩn Xem nợ và Xuất nợ
                <TouchableOpacity
                  style={[styles.addDebtBtn, styles.cardActionBtn]}
                  onPress={(e) => {
                    if (e && e.stopPropagation) {
                      e.stopPropagation();
                    }
                    setSelectedCustomerId(item.id);
                    debtModalRef.current?.open();
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.addDebtBtnText, styles.cardActionBtnText]} numberOfLines={1}>Ghi nợ</Text>
                </TouchableOpacity>
              ) : (
                <>
                  <TouchableOpacity
                    style={[styles.viewDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlex]}
                    onPress={(e) => {
                      if (e && e.stopPropagation) {
                        e.stopPropagation();
                      }
                      setSelectedCustomerId(item.id);
                      customerDebtHistoryModalRef.current?.open(item);
                    }}
                    activeOpacity={0.6}
                  >
                    <Text style={[styles.viewDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                      Xem nợ
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.addDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlex]}
                    onPress={(e) => {
                      if (e && e.stopPropagation) {
                        e.stopPropagation();
                      }
                      setSelectedCustomerId(item.id);
                      debtModalRef.current?.open();
                    }}
                    activeOpacity={0.6}
                  >
                    <Text style={[styles.addDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                      Ghi nợ
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.returnGoodsBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlexWide]}
                    onPress={(e) => {
                      if (e && e.stopPropagation) {
                        e.stopPropagation();
                      }
                      setSelectedCustomerId(item.id);
                      returnGoodsModalRef.current?.open(item);
                    }}
                    activeOpacity={0.6}
                  >
                    <Text style={[styles.returnGoodsBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                      Trả hàng
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.exportDebtBtn, styles.cardActionBtn, isCompactMobile && styles.mobileActionFlex]}
                    onPress={(e) => {
                      if (e && e.stopPropagation) {
                        e.stopPropagation();
                      }
                      exportDebtModalRef.current?.open(item);
                    }}
                    activeOpacity={0.6}
                  >
                    <Text style={[styles.exportDebtBtnText, styles.cardActionBtnText, isSmallMobile && styles.cardActionBtnTextSmall]} numberOfLines={1}>
                      Xuất nợ
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {/* Nút 3 chấm Sửa & Xóa: chỉ hiện với chủ tài khoản */}
              {!isEmployee && (
                <View style={styles.actionMenuContainer}>
                  <TouchableOpacity
                    style={[styles.threeDotsBtn, styles.cardThreeDotsBtn]}
                    onPress={(e) => {
                      if (e && e.stopPropagation) {
                        e.stopPropagation();
                      }
                      setActiveMenuId(activeMenuId === item.id ? null : item.id);
                    }}
                    activeOpacity={0.6}
                  >
                    <Text style={styles.threeDotsText}>⋮</Text>
                  </TouchableOpacity>

                  {activeMenuId === item.id && (
                    <View style={styles.dropdownMenu}>
                      <TouchableOpacity
                        style={styles.dropdownItem}
                        onPress={(e) => {
                          if (e && e.stopPropagation) {
                            e.stopPropagation();
                          }
                          setActiveMenuId(null);
                          editCustomerModalRef.current?.open(item);
                        }}
                      >
                        <Text style={styles.dropdownItemText}>✏️ Sửa</Text>
                      </TouchableOpacity>
                      <View style={styles.menuDivider} />
                      <TouchableOpacity
                        style={styles.dropdownItem}
                        onPress={(e) => {
                          if (e && e.stopPropagation) {
                            e.stopPropagation();
                          }
                          setActiveMenuId(null);
                          confirmDeleteCustomer(item.id, item.name);
                        }}
                      >
                        <Text style={[styles.dropdownItemText, styles.deleteText]}>🗑️ Xóa</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          </View>
        </View>
      </View>
    );
  };

  const CustomCellRenderer = (cellProps) => {
    // Nâng zIndex khi menu khách hàng hoặc menu nhân viên đang mở
    const isMenuOpen = activeMenuId === cellProps.item?.id || activeOptionsEmpId === cellProps.item?.id;
    return (
      <View
        {...cellProps}
        style={[
          cellProps.style,
          { zIndex: isMenuOpen ? 999999 : 1, elevation: isMenuOpen ? 999999 : 1 }
        ]}
      />
    );
  };

  if (currentView === 'menu') {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />

        <View style={[styles.contentWrapper, isTablet && styles.contentWrapperTablet, isDesktop && styles.contentWrapperDesktop]}>
          {/* HEADER đơn giản: Nút Logout bên trái, Profile chủ tài khoản bên phải (Avatar bên trái Tên) */}
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.logoutButtonMini}
              onPress={() => auth.logout()}
              activeOpacity={0.7}
            >
              <Text style={styles.logoutTextMini}>Thoát 🚪</Text>
            </TouchableOpacity>

            <View style={styles.headerRightRow}>
              {/* Nút Quản lý Link Ghim Zalo (Khách & NCC) */}
              {!auth.user?.workspaceMember && (
                <TouchableOpacity
                  style={[styles.portalNotifyBtn, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                  onPress={() => portalManagementModalRef.current?.open()}
                  activeOpacity={0.7}
                  title="Link Ghim Zalo (Khách & NCC)"
                >
                  <ZaloIcon size={22} />
                </TouchableOpacity>
              )}

              {/* Nút Link Zalo cập nhật giá bán nhanh */}
              {!auth.user?.workspaceMember && (
                <TouchableOpacity
                  style={[styles.portalNotifyBtn, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
                  onPress={() => quickPriceLinkModalRef.current?.open()}
                  activeOpacity={0.7}
                  title="Link Zalo Cập Nhật Giá Bán Nhanh"
                >
                  <Text style={styles.portalNotifyIcon}>⚡</Text>
                </TouchableOpacity>
              )}

              {/* Nút xem khách trả tiền trong tháng */}
              {auth.hasPermission('canManageDebt') && (
                <TouchableOpacity
                  style={[styles.portalNotifyBtn, { backgroundColor: '#F0FDF4', borderColor: '#86EFAC' }]}
                  onPress={() => monthlyPaymentsModalRef.current?.open()}
                  activeOpacity={0.7}
                  title="Khách trả tiền trong tháng (dạng bảng)"
                >
                  <Text style={styles.portalNotifyIcon}>💰</Text>
                </TouchableOpacity>
              )}

              {/* Nút duyệt hóa đơn nhân viên gửi qua Zalo (AI bóc tách) */}
              {!auth.user?.workspaceMember && (
                <TouchableOpacity
                  style={[styles.portalNotifyBtn, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}
                  onPress={() => staffSubmissionReviewModalRef.current?.open()}
                  activeOpacity={0.7}
                  title="Phân tích hóa đơn & nhập công nợ từ Zalo nhân viên"
                >
                  <Text style={styles.portalNotifyIcon}>🤖</Text>
                  {pendingStaffSubmissionCount > 0 && (
                    <View style={[styles.portalNotifyBadge, { backgroundColor: '#7C3AED' }]}>
                      <Text style={styles.portalNotifyBadgeText}>
                        {pendingStaffSubmissionCount > 9 ? '9+' : pendingStaffSubmissionCount}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.merchantProfileCardRight}
                onPress={() => profileModalRef.current?.open()}
                activeOpacity={0.7}
              >
                <View style={styles.avatarContainerRight}>
                  <Text style={styles.avatarTextRight}>
                    {(auth.user?.name || 'Hoa').trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>

          {/* Tiêu đề cố định ở đầu */}
          <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
            <Text style={styles.menuTitle}>HỆ THỐNG QUẢN LÝ</Text>
            <Text style={styles.menuSubtitle}>Vui lòng lựa chọn nghiệp vụ để bắt đầu làm việc</Text>
          </View>

          {/* Danh sách các chức năng chính có thể cuộn */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.menuContainer}
            showsVerticalScrollIndicator={true}
          >

            {/* Chức năng: Quản lý Workspace */}
            {auth.user?.isWorkspaceOwner && (
              <TouchableOpacity
                style={[styles.menuCard, { borderColor: '#8B5CF6', backgroundColor: '#8B5CF610' }]}
                onPress={() => {
                  workspaceModalRef.current?.open(auth.user);
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.menuCardIconBg, { backgroundColor: '#8B5CF620' }]}>
                  <Text style={styles.menuCardIcon}>👑</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={[styles.menuCardTitle, { color: '#C084FC' }]}>Quản lý Workspace</Text>
                  <Text style={styles.menuCardDesc}>Thiết lập mã mời QR, tuyển dụng nhân viên và phân quyền chấm công.</Text>
                </View>
              </TouchableOpacity>
            )}



            {/* Chức năng 1: Quản lý khách hàng */}
            {auth.hasPermission('canManageCustomers') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActive]}
                onPress={() => {
                  router.replace({ pathname: '/', params: { view: 'customers' } });
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBg}>
                  <Text style={styles.menuCardIcon}>👥</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitle}>Quản lý khách hàng</Text>
                  <Text style={styles.menuCardDesc}>Xem sổ nợ khách quen, ghi nợ thịt, thanh toán công nợ và báo cáo</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Chức năng 4: Quản lý tiền hàng */}
            {auth.hasPermission('canManageDebt') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveSupplier]}
                onPress={() => {
                  router.replace({ pathname: '/', params: { view: 'suppliers' } });
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgSupplier}>
                  <Text style={styles.menuCardIcon}>📦</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitleSupplier}>Quản lý tiền hàng</Text>
                  <Text style={styles.menuCardDesc}>Quản lý công nợ với chủ bò</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Chức năng: Quản lý lợi nhuận */}
            {auth.hasPermission('canManageProfit') && (
              <TouchableOpacity
                style={[styles.menuCard, { borderColor: '#0284C7', backgroundColor: '#F0F9FF' }]}
                onPress={() => {
                  profitManagementModalRef.current?.open();
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.menuCardIconBg, { backgroundColor: '#E0F2FE' }]}>
                  <Text style={styles.menuCardIcon}>📈</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={[styles.menuCardTitle, { color: '#0369A1' }]}>Quản lý lợi nhuận</Text>
                  <Text style={styles.menuCardDesc}>Đối soát tiền bán ra, tiền nhập hàng các lò, kết luận lãi lỗ theo tháng và toàn bộ</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Chức năng: Quản lý giao dịch ngân hàng (SePay Webhook) */}
            {auth.hasPermission('canManageTransactions') && (
              <TouchableOpacity
                style={[styles.menuCard, { borderColor: '#10B981', backgroundColor: '#ECFDF5' }]}
                onPress={() => {
                  router.replace({ pathname: '/', params: { view: 'bank_transactions' } });
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.menuCardIconBg, { backgroundColor: '#D1FAE5' }]}>
                  <Text style={styles.menuCardIcon}>💳</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={[styles.menuCardTitle, { color: '#047857' }]}>Quản lý giao dịch</Text>
                  <Text style={styles.menuCardDesc}>Tự động nhận biến động số dư SePay, gán khách hàng và cấn trừ công nợ</Text>
                </View>
              </TouchableOpacity>
            )}

            {auth.hasPermission('canManageStore') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveStore]}
                onPress={() => {
                  router.push('/store');
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgStore}>
                  <Text style={styles.menuCardIcon}>🏪</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitleStore}>Quản lý nhà hàng</Text>
                  <Text style={styles.menuCardDescStore}>Quản lý bàn ăn, thực đơn món ăn, thanh toán bàn, doanh thu nhà hàng</Text>
                </View>
              </TouchableOpacity>
            )}

            {auth.hasPermission('canManageShop') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveShop]}
                onPress={() => {
                  router.push('/shop');
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgShop}>
                  <Text style={styles.menuCardIcon}>🏪</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitleShop}>Quản lý cửa hàng</Text>
                  <Text style={styles.menuCardDescShop}>Tính tiền theo giờ (bida, karaoke, giặt đồ...), phụ thu dịch vụ và báo cáo doanh thu</Text>
                </View>
              </TouchableOpacity>
            )}

            {auth.hasPermission('canManageInventory') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveInventory]}
                onPress={() => {
                  router.push('/inventory');
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgInventory}>
                  <Text style={styles.menuCardIcon}>📦</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitleInventory}>Quản lý kho</Text>
                  <Text style={styles.menuCardDescInventory}>Xem danh sách tồn kho, thêm sản phẩm và tổng giá trị kho hàng</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Chức năng 2: Quản lý nhân viên */}
            {auth.hasPermission('canManageEmployees') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveEmployee]}
                onPress={() => {
                  router.replace({ pathname: '/', params: { view: 'employees' } });
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgEmployee}>
                  <Text style={styles.menuCardIcon}>👤</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitleEmployee}>Quản lý nhân viên</Text>
                  <Text style={styles.menuCardDescEmployee}>Chấm công hàng ngày, quản lý tạm ứng lương, tính lương tháng</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Chức năng 3: Quản lý nợ xấu */}
            {auth.hasPermission('canManageBadDebt') && (
              <TouchableOpacity
                style={[styles.menuCard, styles.menuCardActiveBad]}
                onPress={() => {
                  router.replace({ pathname: '/', params: { view: 'bad_debts' } });
                }}
                activeOpacity={0.8}
              >
                <View style={styles.menuCardIconBgBad}>
                  <Text style={styles.menuCardIcon}>⚠️</Text>
                </View>
                <View style={styles.menuCardContent}>
                  <Text style={styles.menuCardTitle}>Quản lý nợ xấu</Text>
                  <Text style={styles.menuCardDesc}>Khoanh vùng khách hàng khó đòi nợ, theo dõi số tiền đọng và phục hồi trạng thái</Text>
                </View>
              </TouchableOpacity>
            )}



          </ScrollView>
        </View>

        {/* Nút nổi và Bảng nhật ký nhanh của nhân viên (Dành riêng cho Chủ Workspace) */}
        {auth.user?.isWorkspaceOwner && (
          <View style={styles.floatingLogContainer}>
            {showFloatingLogs && (
              <View style={styles.floatingLogPanel}>
                <View style={styles.floatingLogHeader}>
                  <Text style={styles.floatingLogTitle}>📋 Nhật ký hôm nay</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setShowFloatingLogs(false);
                      memberActionsModalRef.current?.open(auth.user);
                    }}
                    style={styles.floatingLogExpandBtn}
                  >
                    <Text style={styles.floatingLogExpandText}>Chi tiết ➔</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.floatingLogList}>
                  {loadingLogs ? (
                    <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 15 }} />
                  ) : logs.length === 0 ? (
                    <Text style={styles.floatingLogEmpty}>Không có thao tác nào trong ngày.</Text>
                  ) : (
                    logs.map((item) => {
                      const badgeColor = getBadgeColor(item.type);
                      return (
                        <View key={item.id} style={[styles.floatingLogItem, { borderLeftColor: badgeColor }]}>
                          <View style={styles.floatingLogItemHeader}>
                            <Text style={styles.floatingLogActor}>🧑‍💼 {item.actor?.name}</Text>
                            <Text style={styles.floatingLogTime}>{formatTime(item.createdAt)}</Text>
                          </View>
                          <Text style={styles.floatingLogText} numberOfLines={2}>
                            {item.actionTitle}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            )}

            <TouchableOpacity
              style={styles.floatingLogButton}
              onPress={handleToggleFloatingLogs}
              activeOpacity={0.8}
            >
              <Text style={styles.floatingLogButtonText}>
                {showFloatingLogs ? '✕ Thu gọn' : '📜 Nhật ký nhân viên'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Modal xem nhật ký chi tiết */}
        <WorkspaceMemberActionsModal ref={memberActionsModalRef} />

        {/* Modal Hồ sơ */}
        <ProfileModal ref={profileModalRef} />
        {/* Modal Quản lý Workspace */}
        <AdminOwnerDetailModal ref={workspaceModalRef} />

        {/* Modal Quản lý Lợi Nhuận & Đối Soát Lò */}
        <ProfitManagementModal ref={profitManagementModalRef} />

        {/* Modal Link Zalo Cập Nhật Giá Bán Riêng */}
        <QuickPriceLinkModal ref={quickPriceLinkModalRef} />

        {/* Modal Duyệt đơn nhân viên */}
        <StaffSubmissionReviewModal ref={staffSubmissionReviewModalRef} />

        {/* Popup Thông báo */}
        <PopupModal ref={popupModalRef} />
      </SafeAreaView>
    );
  }

  // MÀN HÌNH QUẢN LÝ GIAO DỊCH NGÂN HÀNG (SEPAY WEBHOOK)
  if (currentView === 'bank_transactions') {
    if (!auth.hasPermission('canManageTransactions')) {
      return (
        <SafeAreaView style={styles.container}>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
            <Text style={{ fontSize: 16, color: '#EF4444', fontWeight: 'bold', marginBottom: 12 }}>
              Bạn không có quyền truy cập Quản lý giao dịch ngân hàng
            </Text>
            <TouchableOpacity
              style={{ backgroundColor: '#0284C7', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 }}
              onPress={() => router.replace({ pathname: '/', params: { view: 'menu' } })}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>Quay lại menu</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      );
    }
    return (
      <BankTransactionsView
        onBack={() => router.replace({ pathname: '/', params: { view: 'menu' } })}
        auth={auth}
      />
    );
  }

  if (currentView === 'bad_debts') {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFBEB" />

        <View style={[styles.contentWrapper, isTablet && styles.contentWrapperTablet, isDesktop && styles.contentWrapperDesktop]}>
          {/* HEADER nợ xấu: tông màu cam/vàng pastel */}
          <View style={[styles.header, styles.headerBadDebt]}>
            <TouchableOpacity
              style={styles.backButtonNew}
              onPress={() => {
                router.replace({ pathname: '/', params: { view: 'menu' } });
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.backTextNew}>← Quay lại</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.merchantProfileCardRight}
              onPress={() => profileModalRef.current?.open()}
              activeOpacity={0.7}
            >
              <View style={styles.avatarContainerRight}>
                <Text style={styles.avatarTextRight}>
                  {(auth.user?.name || 'Hoa').trim().charAt(0).toUpperCase()}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* TỔNG TIỀN NỢ XẤU */}
          <View style={styles.summaryCardBad}>
            <Text style={styles.summaryLabelBad}>⚠️ TỔNG NỢ XẤU KHOANH VÙNG:</Text>
            <Text style={styles.summaryValueBad}>{formatCurrency(totalBadDebt)}</Text>
          </View>

          {/* NÚT THÊM NỢ XẤU (MỚI DI CHUYỂN LÊN TRÊN) */}
          <TouchableOpacity
            style={[styles.addBadDebtButtonFull, { marginHorizontal: 16, marginTop: 0, marginBottom: 4 }]}
            onPress={() => addBadDebtModalRef.current?.open()}
            activeOpacity={0.8}
          >
            <Text style={styles.addBadDebtButtonFullText}>➕ THÊM NỢ XẤU</Text>
          </TouchableOpacity>

          {/* Ô TÌM KIẾM NHANH KHÁCH NỢ XẤU */}
          <View style={styles.searchContainer}>
            <TextInput
              style={styles.searchInput}
              placeholder="🔍 Tìm khách nợ xấu..."
              placeholderTextColor={COLORS.textLight}
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <TouchableOpacity style={styles.clearSearch} onPress={() => setSearch('')}>
                <Text style={styles.clearSearchText}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.listHeaderContainer}>
            <Text style={styles.listHeaderBad}>📂 KHO LƯU TRỮ NỢ XẤU ({filteredBadCustomers.length})</Text>
          </View>

          {/* DANH SÁCH KHÁCH HÀNG NỢ XẤU */}
          {isLoadingBad ? (
            <ActivityIndicator size="large" color="#D97706" style={{ marginTop: 40 }} />
          ) : (
            <FlatList
              data={filteredBadCustomers}
              renderItem={renderCustomerItem}
              keyExtractor={(item) => item.id}
              contentContainerStyle={isDesktop ? styles.pcListContent : styles.listContent}
              refreshing={isRefetchingBad}
              onRefresh={refetchBad}
              CellRendererComponent={CustomCellRenderer}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>Không có khách hàng nào trong kho nợ xấu.</Text>
                </View>
              }
            />
          )}
        </View>

        <ProfileModal ref={profileModalRef} />
        <PopupModal ref={popupModalRef} />
        {/* Modal thêm bản ghi nợ xấu mới */}
        <AddBadDebtModal ref={addBadDebtModalRef} onRefresh={handleRefreshBadAll} />
        {/* Các modal cần thiết để nút Xem nợ và Xuất nợ trên thẻ khách hàng hoạt động */}
        <ExportDebtModal ref={exportDebtModalRef} onRefresh={handleRefreshBadAll} />
        <CustomerDebtHistoryModal
          ref={customerDebtHistoryModalRef}
          paymentModalRef={paymentModalRef}
          detailModalRef={detailModalRef}
          debtModalRef={debtModalRef}
          onRefresh={handleRefreshBadAll}
        />
        <DebtModal ref={debtModalRef} customerId={selectedCustomerId} onRefresh={handleRefreshBadAll} />
        <PaymentModal ref={paymentModalRef} customerId={selectedCustomerId} onRefresh={handleRefreshBadAll} />
        <TransactionDetailModal
          ref={detailModalRef}
          customerId={selectedCustomerId}
          customerName={customers?.find(c => c.id === selectedCustomerId)?.name}
          onRefresh={handleRefreshBadAll}
          onEditTransaction={(transaction) => editDebtModalRef.current?.open(transaction)}
          onEditPayment={handleEditPayment}
          invoiceImageViewerModalRef={invoiceImageViewerModalRef}
          invoiceImageUploadModalRef={invoiceImageUploadModalRef}
        />
        <EditDebtModal ref={editDebtModalRef} customerId={selectedCustomerId} onRefresh={handleRefreshBadAll} />
        <EditPaymentModal ref={editPaymentModalRef} onRefresh={handleRefreshBadAll} editReturnGoodsModalRef={editReturnGoodsModalRef} />

        {/* Nút nổi và Bảng nhật ký nhanh của nhân viên (Dành riêng cho Chủ Workspace) */}
        {auth.user?.isWorkspaceOwner && (
          <View style={styles.floatingLogContainer}>
            {showFloatingLogs && (
              <View style={styles.floatingLogPanel}>
                <View style={styles.floatingLogHeader}>
                  <Text style={styles.floatingLogTitle}>📋 Nhật ký hôm nay</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setShowFloatingLogs(false);
                      memberActionsModalRef.current?.open(auth.user);
                    }}
                    style={styles.floatingLogExpandBtn}
                  >
                    <Text style={styles.floatingLogExpandText}>Chi tiết ➔</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.floatingLogList}>
                  {loadingLogs ? (
                    <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 15 }} />
                  ) : logs.length === 0 ? (
                    <Text style={styles.floatingLogEmpty}>Không có thao tác nào trong ngày.</Text>
                  ) : (
                    logs.map((item) => {
                      const badgeColor = getBadgeColor(item.type);
                      return (
                        <View key={item.id} style={[styles.floatingLogItem, { borderLeftColor: badgeColor }]}>
                          <View style={styles.floatingLogItemHeader}>
                            <Text style={styles.floatingLogActor}>🧑‍💼 {item.actor?.name}</Text>
                            <Text style={styles.floatingLogTime}>{formatTime(item.createdAt)}</Text>
                          </View>
                          <Text style={styles.floatingLogText} numberOfLines={2}>
                            {item.actionTitle}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            )}

            <TouchableOpacity
              style={styles.floatingLogButton}
              onPress={handleToggleFloatingLogs}
              activeOpacity={0.8}
            >
              <Text style={styles.floatingLogButtonText}>
                {showFloatingLogs ? '✕ Thu gọn' : '📜 Nhật ký nhân viên'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Modal xem nhật ký chi tiết */}
        <WorkspaceMemberActionsModal ref={memberActionsModalRef} />
      </SafeAreaView>
    );
  }

  if (currentView === 'employees') {
    // Lọc danh sách nhân viên phục vụ tìm kiếm nhanh (hỗ trợ không dấu, viết tắt, nhiều từ)
    const employees = employeesResponse?.data || [];
    const filteredEmployees = employees.filter((emp) => {
      return matchItemSearch(emp, search, ['name', 'phone', 'role', 'note']);
    });

    // Thay đổi ngày chấm công
    const adjustAttendanceDate = (days) => {
      const current = new Date(attendanceDate);
      current.setDate(current.getDate() + days);
      setAttendanceDate(current.toISOString().split('T')[0]);
    };

    // Thay đổi tháng tính lương
    const adjustSalaryMonth = (months) => {
      const parts = salaryMonth.split('/');
      const month = parseInt(parts[0], 10);
      const year = parseInt(parts[1], 10);

      const date = new Date(year, month - 1 + months, 1);
      setSalaryMonth(`${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`);
    };

    const formatDateDisplay = (dateStr) => {
      const d = new Date(dateStr);
      return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
    };

    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#EEF2F6" />

        <View style={[styles.contentWrapper, isTablet && styles.contentWrapperTablet, isDesktop && styles.contentWrapperDesktop]}>
          {/* HEADER nhân viên: Indigo pastel nhạt */}
          <View style={[styles.header, styles.headerEmployee]}>
            <TouchableOpacity
              style={styles.backButtonNew}
              onPress={() => {
                router.replace({ pathname: '/', params: { view: 'menu' } });
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.backTextNew}>← Quay lại</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.merchantProfileCardRight}
              onPress={() => profileModalRef.current?.open()}
              activeOpacity={0.7}
            >
              <View style={styles.avatarContainerRight}>
                <Text style={styles.avatarTextRight}>
                  {(auth.user?.name || 'Hoa').trim().charAt(0).toUpperCase()}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* ĐIỀU KHIỂN LỌC THÁNG LƯƠNG & ỨNG LƯƠNG */}
          <View style={styles.dateSelectorContainer}>
            <TouchableOpacity style={styles.dateSelectorArrow} onPress={() => adjustSalaryMonth(-1)}>
              <Text style={styles.dateSelectorArrowText}>◀️ Tháng trước</Text>
            </TouchableOpacity>
            <View style={styles.dateDisplayWrapper}>
              <Text style={styles.dateDisplayTitle}>Tháng xem lương & ứng</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <Text style={styles.dateDisplayVal}>Tháng {salaryMonth}</Text>
                <TouchableOpacity
                  onPress={() => {
                    refetchEmployees();
                    showGlobalToast('Đã làm mới dữ liệu lương nhân viên.', 'success');
                  }}
                  style={{ padding: 4 }}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 13 }}>🔄</Text>
                </TouchableOpacity>
              </View>
            </View>
            <TouchableOpacity style={styles.dateSelectorArrow} onPress={() => adjustSalaryMonth(1)}>
              <Text style={styles.dateSelectorArrowText}>Tháng sau ▶️</Text>
            </TouchableOpacity>
          </View>

          {/* MẸO CHUYỂN ĐỔI LỊCH ÂM SANG DƯƠNG */}
          <View style={{ marginHorizontal: 16, marginTop: 4, marginBottom: 2, paddingVertical: 5, paddingHorizontal: 8, backgroundColor: '#F0F9FF', borderRadius: 6, borderWidth: 1, borderColor: '#BAE6FD' }}>
            <Text style={{ fontSize: 10.5, color: '#0369A1', lineHeight: 15 }}>
              💡 <Text style={{ fontWeight: 'bold' }}>Chu kỳ lương Dương:</Text> Tính công thực tế theo ngày vào làm hoặc ngày chuyển đổi âm/dương.
            </Text>
          </View>

          {/* CỤM NÚT THAO TÁC NHÂN SỰ (1 HÀNG 3 NÚT ĐỀU NHAU, KHÔNG VỠ DÒNG) */}
          <View style={{ flexDirection: 'row', marginHorizontal: 16, marginTop: 6, marginBottom: 4, gap: 6 }}>
            <TouchableOpacity
              style={[styles.addEmployeeButtonFull, { flex: 1, minWidth: 0, paddingVertical: 7, backgroundColor: '#0284C7' }]}
              onPress={() => employeeSalaryShareModalRef.current?.openGeneral(salaryMonth)}
              activeOpacity={0.8}
            >
              <Text style={[styles.addEmployeeButtonFullText, { fontSize: 11 }]}>🔗 LINK CHUNG</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.addEmployeeButtonFull, { flex: 1.15, minWidth: 0, paddingVertical: 7, backgroundColor: '#059669' }]}
              onPress={() => {
                refetchEmployees();
                monthlySalaryNotificationModalRef.current?.open(salaryMonth, employees);
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.addEmployeeButtonFullText, { fontSize: 11 }]}>📸 BẢNG LƯƠNG</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.addEmployeeButtonFull, { flex: 1, minWidth: 0, paddingVertical: 7, backgroundColor: '#0369A1' }]}
              onPress={() => addEmployeeModalRef.current?.open()}
              activeOpacity={0.8}
            >
              <Text style={[styles.addEmployeeButtonFullText, { fontSize: 11 }]}>➕ THÊM NV</Text>
            </TouchableOpacity>
          </View>

          {/* Ô TÌM KIẾM NHÂN VIÊN */}
          <View style={[styles.searchContainer, { marginTop: 12 }]}>
            <TextInput
              style={styles.searchInput}
              placeholder="🔍 Tìm nhân viên..."
              placeholderTextColor={COLORS.textLight}
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <TouchableOpacity style={styles.clearSearch} onPress={() => setSearch('')}>
                <Text style={styles.clearSearchText}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.listHeaderContainer}>
            <Text style={styles.listHeaderEmployee}>📂 DANH SÁCH NHÂN VIÊN ({filteredEmployees.length})</Text>
          </View>

          {isLoadingEmployees ? (
            <ActivityIndicator size="large" color="#0369A1" style={{ marginTop: 40 }} />
          ) : (
            <FlatList
              data={filteredEmployees}
              renderItem={renderEmployeeItem}
              keyExtractor={(item) => item.id}
              contentContainerStyle={isDesktop ? styles.pcListContent : styles.listContent}
              refreshing={isLoadingEmployees}
              onRefresh={refetchEmployees}
              CellRendererComponent={CustomCellRenderer}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>Chưa có nhân viên nào. Hãy nhấn nút trên để thêm!</Text>
                </View>
              }
            />
          )}
        </View>

        <ProfileModal ref={profileModalRef} />
        <PopupModal ref={popupModalRef} />

        {/* Modals nhân viên */}
        <AddEmployeeModal ref={addEmployeeModalRef} onRefresh={handleRefreshEmployeeAndCycle} />
        <EditEmployeeModal ref={editEmployeeModalRef} onRefresh={handleRefreshEmployeeAndCycle} />
        <EmployeeLeaveModal ref={employeeLeaveModalRef} onRefresh={handleRefreshEmployeeAndCycle} />
        <SalaryAdvanceModal ref={salaryAdvanceModalRef} employee={selectedEmployee} onRefresh={handleRefreshEmployeeAndCycle} />
        <EmployeeHistoryModal ref={employeeHistoryModalRef} employee={selectedEmployee} onRefresh={handleRefreshEmployeeAndCycle} />
        <EmployeeSalaryShareModal ref={employeeSalaryShareModalRef} />
        <PaySalaryModal ref={paySalaryModalRef} onSuccess={handleRefreshEmployeeAndCycle} />
        <MonthlySalaryNotificationModal ref={monthlySalaryNotificationModalRef} />

        {/* Nút nổi và Bảng nhật ký nhanh của nhân viên (Dành riêng cho Chủ Workspace) */}
        {auth.user?.isWorkspaceOwner && (
          <View style={styles.floatingLogContainer}>
            {showFloatingLogs && (
              <View style={styles.floatingLogPanel}>
                <View style={styles.floatingLogHeader}>
                  <Text style={styles.floatingLogTitle}>📋 Nhật ký hôm nay</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setShowFloatingLogs(false);
                      memberActionsModalRef.current?.open(auth.user);
                    }}
                    style={styles.floatingLogExpandBtn}
                  >
                    <Text style={styles.floatingLogExpandText}>Chi tiết ➔</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.floatingLogList}>
                  {loadingLogs ? (
                    <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 15 }} />
                  ) : logs.length === 0 ? (
                    <Text style={styles.floatingLogEmpty}>Không có thao tác nào trong ngày.</Text>
                  ) : (
                    logs.map((item) => {
                      const badgeColor = getBadgeColor(item.type);
                      return (
                        <View key={item.id} style={[styles.floatingLogItem, { borderLeftColor: badgeColor }]}>
                          <View style={styles.floatingLogItemHeader}>
                            <Text style={styles.floatingLogActor}>🧑‍💼 {item.actor?.name}</Text>
                            <Text style={styles.floatingLogTime}>{formatTime(item.createdAt)}</Text>
                          </View>
                          <Text style={styles.floatingLogText} numberOfLines={2}>
                            {item.actionTitle}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            )}

            <TouchableOpacity
              style={styles.floatingLogButton}
              onPress={handleToggleFloatingLogs}
              activeOpacity={0.8}
            >
              <Text style={styles.floatingLogButtonText}>
                {showFloatingLogs ? '✕ Thu gọn' : '📜 Nhật ký nhân viên'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Modal xem nhật ký chi tiết */}
        <WorkspaceMemberActionsModal ref={memberActionsModalRef} />
      </SafeAreaView>
    );
  }

  if (currentView === 'suppliers') {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFF1F1" />

        <View style={[styles.contentWrapper, isTablet && styles.contentWrapperTablet, isDesktop && styles.contentWrapperDesktop]}>
          {/* HEADER nhà cung cấp: tông màu đỏ pastel nhạt */}
          <View style={[styles.header, styles.headerSupplier]}>
            <TouchableOpacity
              style={styles.backButtonNew}
              onPress={() => {
                router.replace({ pathname: '/', params: { view: 'menu' } });
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.backTextNew}>← Quay lại</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.merchantProfileCardRight}
              onPress={() => profileModalRef.current?.open()}
              activeOpacity={0.7}
            >
              <View style={styles.avatarContainerRight}>
                <Text style={styles.avatarTextRight}>
                  {(auth.user?.name || 'Hoa').trim().charAt(0).toUpperCase()}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          <View style={isDesktop ? [styles.desktopBodyLayout, isCompactDesktop && styles.desktopBodyLayoutCompact] : { flex: 1 }}>
            {isDesktop && (
              <ScrollView
                style={[styles.desktopSidebarLeft, isCompactDesktop && styles.desktopSidebarLeftCompact]}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.desktopSidebarTitle}>🔄 CHUYỂN MÀN HÌNH</Text>
                <TouchableOpacity
                  style={styles.pcQuickActionBtn}
                  onPress={() => router.replace({ pathname: '/', params: { view: 'customers' } })}
                >
                  <Text style={styles.pcQuickActionIcon}>👥</Text>
                  <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Công nợ khách</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pcQuickActionBtn, { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' }]}
                  activeOpacity={1}
                >
                  <Text style={styles.pcQuickActionIcon}>🚚</Text>
                  <Text style={[styles.pcQuickActionLabel, { color: '#9F1239', fontWeight: '800' }]} numberOfLines={1}>Quản lý tiền hàng</Text>
                </TouchableOpacity>

                <View style={styles.pcSidebarDivider} />
                <Text style={styles.desktopSidebarTitle}>⚡ TÁC VỤ TIỀN HÀNG</Text>
                <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => addSupplierModalRef.current?.open()}>
                  <Text style={styles.pcQuickActionIcon}>➕</Text>
                  <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Thêm nhà cung cấp</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => profitManagementModalRef.current?.open()}>
                  <Text style={styles.pcQuickActionIcon}>📈</Text>
                  <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Đối soát lãi / lỗ</Text>
                </TouchableOpacity>
              </ScrollView>
            )}

            <View style={isDesktop ? styles.desktopMainCol : { flex: 1 }}>
              {/* TỔNG TIỀN NỢ NHÀ CUNG CẤP */}
              <View style={[styles.summaryCardSupplier, isDesktop && styles.desktopSectionMargin]}>
                <Text style={styles.summaryLabelSupplier}>📦 TỔNG NỢ LÒ / NHÀ CUNG CẤP:</Text>
                <Text style={styles.summaryValueSupplier}>{formatCurrency(totalSupplierDebt)}</Text>
              </View>

              {/* NÚT THÊM NHÀ CUNG CẤP & ĐỐI SOÁT LÃI/LỖ */}
              <View style={{ flexDirection: 'row', marginHorizontal: isDesktop ? 12 : 16, marginTop: 0, marginBottom: 8, gap: 8 }}>
                <TouchableOpacity
                  style={[styles.addSupplierButtonFull, { flex: 1, marginHorizontal: 0 }]}
                  onPress={() => addSupplierModalRef.current?.open()}
                  activeOpacity={0.8}
                >
                  <Text style={styles.addSupplierButtonFullText} numberOfLines={1}>➕ THÊM NCC</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.addSupplierButtonFull,
                    { flex: 1, marginHorizontal: 0, backgroundColor: '#0284C7', borderColor: '#0369A1' },
                  ]}
                  onPress={() => profitManagementModalRef.current?.open()}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.addSupplierButtonFullText, { color: '#FFFFFF' }]} numberOfLines={1}>📈 ĐỐI SOÁT LÃI/LỖ</Text>
                </TouchableOpacity>
              </View>

              {/* Ô TÌM KIẾM NHANH NHÀ CUNG CẤP */}
              <View style={[styles.searchContainer, isDesktop && styles.desktopSectionMargin]}>
                <TextInput
                  style={styles.searchInput}
                  placeholder="🔍 Tìm nhà cung cấp thịt..."
                  placeholderTextColor={COLORS.textLight}
                  value={search}
                  onChangeText={setSearch}
                />
                {search ? (
                  <TouchableOpacity style={styles.clearSearch} onPress={() => setSearch('')}>
                    <Text style={styles.clearSearchText}>✕</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={[styles.listHeaderContainer, isDesktop && { paddingHorizontal: 12 }]}>
                <Text style={styles.listHeaderSupplier}>📂 DANH SÁCH NHÀ CUNG CẤP ({filteredSuppliers.length})</Text>
              </View>

              {/* DANH SÁCH NHÀ CUNG CẤP */}
              {isLoadingSuppliers ? (
                <ActivityIndicator size="large" color="#7F1D1D" style={{ marginTop: 40 }} />
              ) : (
                <FlatList
                  data={filteredSuppliers}
                  renderItem={renderSupplierItem}
                  keyExtractor={(item) => item.id}
                  contentContainerStyle={isDesktop ? styles.pcListContent : styles.listContent}
                  refreshing={isRefetchingSuppliers}
                  onRefresh={refetchSuppliers}
                  CellRendererComponent={CustomCellRenderer}
                  stickyHeaderIndices={isDesktop && filteredSuppliers.length > 0 ? [0] : undefined}
                  ListHeaderComponent={
                    isDesktop && filteredSuppliers.length > 0 ? (
                      <View style={[styles.pcTableHeader, isCompactDesktop && styles.pcTableHeaderCompact]}>
                        <Text style={[styles.pcTableHeaderText, styles.pcColStt, isCompactDesktop && styles.pcColSttCompact]}>#</Text>
                        <Text style={[styles.pcTableHeaderText, styles.pcColCustomer]}>NHÀ CUNG CẤP</Text>
                        <Text style={[styles.pcTableHeaderText, styles.pcColDebt, isCompactDesktop && styles.pcColDebtCompact, { textAlign: 'right' }]}>
                          NỢ PHẢI TRẢ
                        </Text>
                        <View style={[styles.pcHeaderActionsBox, { width: pcSupplierActionsWidth }]}>
                          <Text style={styles.pcTableHeaderText} numberOfLines={1}>THAO TÁC</Text>
                        </View>
                      </View>
                    ) : null
                  }
                  ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                      <Text style={styles.emptyText}>Chưa có nhà cung cấp nào. Hãy nhấn nút dưới đáy để thêm!</Text>
                    </View>
                  }
                />
              )}
            </View>

            {showRightSidebar && (
              <ScrollView
                style={[styles.desktopSidebarRight, isCompactDesktop && styles.desktopSidebarRightCompact]}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.desktopSidebarTitle}>📦 TỔNG QUAN TIỀN HÀNG</Text>
                <View style={styles.pcStatCardRed}>
                  <Text style={styles.pcStatCardLabel} numberOfLines={1}>Tổng nợ lò / NCC</Text>
                  <Text style={[styles.pcStatCardValGreen, { color: '#9F1239' }]} numberOfLines={1}>{formatCurrency(totalSupplierDebt)}</Text>
                </View>

                <View style={styles.pcSidebarDivider} />
                <Text style={styles.desktopSidebarTitle}>🔥 TOP LÒ ĐANG NỢ</Text>
                {(suppliers || [])
                  .filter((s) => parseFloat(s.debt || 0) > 0)
                  .sort((a, b) => parseFloat(b.debt || 0) - parseFloat(a.debt || 0))
                  .slice(0, 8)
                  .map((s, idx) => (
                    <TouchableOpacity
                      key={s.id}
                      style={styles.pcTopDebtorRow}
                      onPress={() => {
                        setSelectedSupplier(s);
                        supplierHistoryModalRef.current?.open(s);
                      }}
                    >
                      <Text style={styles.pcTopDebtorName} numberOfLines={1}>
                        {idx + 1}. {s.name}
                      </Text>
                      <Text style={[styles.pcTopDebtorDebt, { color: '#9F1239' }]} numberOfLines={1}>
                        {formatCurrency(s.debt)}
                      </Text>
                    </TouchableOpacity>
                  ))}
              </ScrollView>
            )}
          </View>
        </View>

        <ProfileModal ref={profileModalRef} />
        <PopupModal ref={popupModalRef} />
        {/* Modals nhà cung cấp */}
        <AddSupplierModal ref={addSupplierModalRef} onRefresh={refetchSuppliers} />
        <SupplierDebtModal ref={supplierDebtModalRef} supplier={selectedSupplier} onRefresh={refetchSuppliers} />
        <SupplierPaymentModal ref={supplierPaymentModalRef} supplier={selectedSupplier} onRefresh={refetchSuppliers} />
        <SupplierHistoryModal ref={supplierHistoryModalRef} supplier={selectedSupplier} onRefresh={refetchSuppliers} />
        <ProfitManagementModal ref={profitManagementModalRef} />

        {/* Nút nổi và Bảng nhật ký nhanh của nhân viên (Dành riêng cho Chủ Workspace) */}
        {auth.user?.isWorkspaceOwner && (
          <View style={styles.floatingLogContainer}>
            {showFloatingLogs && (
              <View style={styles.floatingLogPanel}>
                <View style={styles.floatingLogHeader}>
                  <Text style={styles.floatingLogTitle}>📋 Nhật ký hôm nay</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setShowFloatingLogs(false);
                      memberActionsModalRef.current?.open(auth.user);
                    }}
                    style={styles.floatingLogExpandBtn}
                  >
                    <Text style={styles.floatingLogExpandText}>Chi tiết ➔</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.floatingLogList}>
                  {loadingLogs ? (
                    <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 15 }} />
                  ) : logs.length === 0 ? (
                    <Text style={styles.floatingLogEmpty}>Không có thao tác nào trong ngày.</Text>
                  ) : (
                    logs.map((item) => {
                      const badgeColor = getBadgeColor(item.type);
                      return (
                        <View key={item.id} style={[styles.floatingLogItem, { borderLeftColor: badgeColor }]}>
                          <View style={styles.floatingLogItemHeader}>
                            <Text style={styles.floatingLogActor}>🧑‍💼 {item.actor?.name}</Text>
                            <Text style={styles.floatingLogTime}>{formatTime(item.createdAt)}</Text>
                          </View>
                          <Text style={styles.floatingLogText} numberOfLines={2}>
                            {item.actionTitle}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            )}

            <TouchableOpacity
              style={styles.floatingLogButton}
              onPress={handleToggleFloatingLogs}
              activeOpacity={0.8}
            >
              <Text style={styles.floatingLogButtonText}>
                {showFloatingLogs ? '✕ Thu gọn' : '📜 Nhật ký nhân viên'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Modal xem nhật ký chi tiết */}
        <WorkspaceMemberActionsModal ref={memberActionsModalRef} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />

      <View style={[styles.contentWrapper, isTablet && styles.contentWrapperTablet, isDesktop && styles.contentWrapperDesktop]}>
        {/* HEADER đơn giản: Nút Quay lại bên trái, Profile chủ tài khoản bên phải (Avatar bên trái Tên) */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButtonNew}
            onPress={() => {
              router.replace({ pathname: '/', params: { view: 'menu' } });
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.backTextNew}>← Quay lại</Text>
          </TouchableOpacity>

          <View style={styles.headerRightRow}>
            {/* Nút Quản lý Link Ghim Zalo (Khách & NCC) */}
            {!auth.user?.workspaceMember && (
              <TouchableOpacity
                style={[styles.portalNotifyBtn, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                onPress={() => portalManagementModalRef.current?.open()}
                activeOpacity={0.7}
                title="Link Ghim Zalo (Khách & NCC)"
              >
                <ZaloIcon size={22} />
              </TouchableOpacity>
            )}

            {/* Nút duyệt hóa đơn nhân viên gửi qua Zalo (AI bóc tách) */}
            {!auth.user?.workspaceMember && (
              <TouchableOpacity
                style={[styles.portalNotifyBtn, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}
                onPress={() => staffSubmissionReviewModalRef.current?.open()}
                activeOpacity={0.7}
                title="Phân tích hóa đơn & nhập công nợ từ Zalo nhân viên"
              >
                <Text style={styles.portalNotifyIcon}>🤖</Text>
                {pendingStaffSubmissionCount > 0 && (
                  <View style={[styles.portalNotifyBadge, { backgroundColor: '#7C3AED' }]}>
                    <Text style={styles.portalNotifyBadgeText}>
                      {pendingStaffSubmissionCount > 9 ? '9+' : pendingStaffSubmissionCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            )}

            {/* Nút Trung tâm Thông báo tổng hợp (Lên lịch, Báo hàng, Tiền trả hôm nay, Lương, Định kỳ) */}
            <TouchableOpacity
              style={[styles.portalNotifyBtn, { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' }]}
              onPress={() => notificationCenterModalRef.current?.open()}
              activeOpacity={0.7}
              title="Trung tâm thông báo"
            >
              <Text style={styles.portalNotifyIcon}>🔔</Text>
              {totalHeaderNotificationCount > 0 && (
                <View style={[styles.portalNotifyBadge, { backgroundColor: '#DC2626' }]}>
                  <Text style={styles.portalNotifyBadgeText}>
                    {totalHeaderNotificationCount > 9 ? '9+' : totalHeaderNotificationCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.merchantProfileCardRight}
              onPress={() => profileModalRef.current?.open()}
              activeOpacity={0.7}
            >
              <View style={styles.avatarContainerRight}>
                <Text style={styles.avatarTextRight}>
                  {(auth.user?.name || 'Hoa').trim().charAt(0).toUpperCase()}
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Toàn bộ thông báo (Hẹn ngày, Lịch giá thịt, Báo hàng, Tiền trả trong ngày, Lương, Định kỳ) đã được gom vào nút 🔔 trên Header */}

        {/* Khung 2-3 cột trên PC (Trái: Tác vụ nhanh | Giữa: Bảng khách hàng | Phải: Hoạt động hôm nay từ >= 1280px) */}
        <View style={isDesktop && !auth.user?.workspaceMember ? [styles.desktopBodyLayout, isCompactDesktop && styles.desktopBodyLayoutCompact] : { flex: 1 }}>
          {isDesktop && !auth.user?.workspaceMember && (
            <ScrollView
              style={[styles.desktopSidebarLeft, isCompactDesktop && styles.desktopSidebarLeftCompact]}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.desktopSidebarTitle}>🔄 CHUYỂN MÀN HÌNH</Text>
              <TouchableOpacity
                style={[styles.pcQuickActionBtn, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                activeOpacity={1}
              >
                <Text style={styles.pcQuickActionIcon}>👥</Text>
                <Text style={[styles.pcQuickActionLabel, { color: '#1D4ED8', fontWeight: '800' }]} numberOfLines={1}>Công nợ khách</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.pcQuickActionBtn}
                onPress={() => router.replace({ pathname: '/', params: { view: 'suppliers' } })}
              >
                <Text style={styles.pcQuickActionIcon}>🚚</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Quản lý tiền hàng</Text>
              </TouchableOpacity>

              <View style={styles.pcSidebarDivider} />
              <Text style={styles.desktopSidebarTitle}>⚡ TÁC VỤ NHANH</Text>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => batchDebtModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>📥</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Ghi nợ hàng loạt</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => batchPaymentModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>💰</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Thu nợ hàng loạt</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => staffSubmissionReviewModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🤖</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Duyệt đơn AI</Text>
                {pendingStaffSubmissionCount > 0 && (
                  <View style={styles.pcQuickBadgePurple}>
                    <Text style={styles.pcQuickBadgeText}>{pendingStaffSubmissionCount}</Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => dailyReportModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>📅</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Thống kê ngày</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.pcQuickActionBtn}
                onPress={handleOpenDailyBundlePreview}
              >
                <Text style={styles.pcQuickActionIcon}>📦</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Trọn bộ 4 ảnh ngày</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => batchExportDebtModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>📊</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Xuất nợ hàng loạt</Text>
              </TouchableOpacity>

              <View style={styles.pcSidebarDivider} />
              <Text style={styles.desktopSidebarTitle}>⚙️ QUẢN LÝ</Text>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => customerGroupsModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🏢</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Nhóm nhà hàng</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => regularCustomersModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🌟</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Khách quen</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => productModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🥩</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Danh mục thịt</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => dailyPriceManagementModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>💹</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Quản lý giá sạp</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => invoiceImageUploadModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🧾</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Ảnh hóa đơn R2</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcQuickActionBtn} onPress={() => portalManagementModalRef.current?.open()}>
                <Text style={styles.pcQuickActionIcon}>🔗</Text>
                <Text style={styles.pcQuickActionLabel} numberOfLines={1}>Zalo Portal</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          <View style={isDesktop && !auth.user?.workspaceMember ? styles.desktopMainCol : { flex: 1 }}>
            {/* TỔNG TIỀN NỢ & KINH DOANH: Chỉ hiện với chủ tài khoản, ẩn với tài khoản thành viên */}
            {!auth.user?.workspaceMember && <View style={[styles.summaryCard, isDesktop && styles.desktopSectionMargin]}>
              {/* Thanh tiêu đề nhỏ hiển thị tháng và gợi ý mở rộng */}
              <TouchableOpacity
                style={styles.summaryCardTopHeader}
                onPress={() => setShowDebtSummary((prev) => !prev)}
                activeOpacity={0.8}
              >
                <View style={styles.summaryMonthBadge}>
                  <Text style={styles.summaryMonthBadgeText}>
                    📊 Thống kê Tháng {getShortMonthYear(selectedRevenueMonth)}
                  </Text>
                </View>
                <Text style={styles.summaryExpandHint}>
                  {showDebtSummary ? 'Thu gọn ▲' : 'Xem chi tiết ▼'}
                </Text>
              </TouchableOpacity>

              {/* Chia giao diện thành 3 ô thống kê con màu sắc trực quan */}
              <View style={styles.summaryColumnsRow}>
                {/* 1. Tiền nợ: Dòng 1 là nợ tháng đang chọn, Dòng 2 là tổng nợ */}
                <TouchableOpacity
                  style={[styles.summaryMicroBox, styles.summaryMicroBoxDebt]}
                  onPress={() => setShowDebtSummary((prev) => !prev)}
                  activeOpacity={0.8}
                >
                  <View style={styles.summaryMicroBoxDebtContent}>
                    {/* Dòng 1: Nợ tháng đang chọn */}
                    <Text numberOfLines={1} adjustsFontSizeToFit={true} style={styles.summaryMicroDebtRow}>
                      <Text style={styles.summaryMicroDebtLabel}>Nợ T{selectedMonthNum}: </Text>
                      <Text style={styles.summaryMicroDebtVal}>
                        {isLoadingTransactions || isLoadingPayments ? '...' : formatCurrency(totalDebtInSelectedMonth)}
                      </Text>
                    </Text>

                    {/* Dòng 2: Tổng nợ toàn bộ */}
                    <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.summaryMicroDebtRow, { marginTop: 2 }]}>
                      <Text style={styles.summaryMicroDebtLabel}>Tổng nợ: </Text>
                      <Text style={styles.summaryMicroDebtVal}>
                        {formatCurrency(totalDebt)}
                      </Text>
                    </Text>
                  </View>
                </TouchableOpacity>

                {/* 2. Tiền đã trả trong tháng: Bấm vào để đóng/mở chi tiết */}
                <TouchableOpacity
                  style={[styles.summaryMicroBox, styles.summaryMicroBoxRevenue]}
                  onPress={() => setShowDebtSummary((prev) => !prev)}
                  activeOpacity={0.8}
                >
                  <View style={styles.summaryMicroBoxDebtContent}>
                    {/* Dòng 1: Tổng tiền đã trả theo Cách 1 */}
                    <Text numberOfLines={1} adjustsFontSizeToFit={true} style={styles.summaryMicroDebtRow}>
                      <Text style={styles.summaryMicroRevenueLabel}>Đã trả: </Text>
                      <Text style={styles.summaryMicroRevenueVal}>
                        {isLoadingPayments ? '...' : formatCurrency(totalCollectedInSelectedMonth)}
                      </Text>
                    </Text>

                    {/* Dòng 2: Chi tiết đã trả tháng này & đã trả tồn tháng trước */}
                    <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.summaryMicroDebtRow, { marginTop: 2 }]}>
                      <Text style={styles.summaryMicroRevenueSubLabel}>T{selectedMonthNum}: </Text>
                      <Text style={styles.summaryMicroRevenueSubVal}>{formatShortAmount(paidForSelectedMonth)}</Text>
                      <Text style={styles.summaryMicroRevenueSubLabel}> • Tồn T{priorMonthNum}: </Text>
                      <Text style={styles.summaryMicroRevenueSubVal}>{formatShortAmount(paidForPriorMonth)}</Text>
                    </Text>
                  </View>
                </TouchableOpacity>

                {/* 3. Tổng tiền hàng trong tháng đang chọn (chỉ hiển thị trên PC, Mobile giữ nguyên 2 ô) */}
                {isDesktop && (
                  <TouchableOpacity
                    style={[styles.summaryMicroBox, styles.summaryMicroBoxSales]}
                    onPress={() => setShowDebtSummary((prev) => !prev)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.summaryMicroBoxDebtContent}>
                      <Text numberOfLines={1} adjustsFontSizeToFit={true} style={styles.summaryMicroDebtRow}>
                        <Text style={styles.summaryMicroSalesLabel}>Tiền hàng T{selectedMonthNum}</Text>
                      </Text>
                      <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.summaryMicroDebtRow, { marginTop: 2 }]}>
                        <Text style={styles.summaryMicroSalesVal}>
                          {isLoadingTransactions ? '...' : formatCurrency(totalTransactionsInSelectedMonth)}
                        </Text>
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
              </View>

              {showDebtSummary && (
                <View style={styles.debtSummaryDetail}>
                  {isLoadingPayments || isLoadingTransactions ? (
                    <ActivityIndicator size="small" color={COLORS.dangerDark} style={styles.summaryLoader} />
                  ) : (
                    <>
                      <View style={styles.monthPickerSection}>
                        <Text style={styles.monthPickerLabel}>Chọn tháng xem doanh thu</Text>
                        <View style={styles.monthPickerRow}>
                          <TouchableOpacity
                            style={styles.monthArrowButton}
                            onPress={(e) => {
                              if (e && e.stopPropagation) e.stopPropagation();
                              adjustRevenueMonth(-1);
                            }}
                            activeOpacity={0.75}
                          >
                            <Text style={styles.monthArrowText}>{'<'}</Text>
                          </TouchableOpacity>

                          <View style={styles.monthInputWrapper}>
                            <Text style={styles.monthInputText}>{formatRevenueMonth(selectedRevenueMonth)}</Text>
                            {Platform.OS === 'web' && (
                              <input
                                type="month"
                                value={selectedRevenueMonth}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  if (e.target.value) {
                                    setSelectedRevenueMonth(e.target.value);
                                  }
                                }}
                                style={{
                                  position: 'absolute',
                                  top: 0,
                                  left: 0,
                                  width: '100%',
                                  height: '100%',
                                  opacity: 0,
                                  cursor: 'pointer',
                                }}
                              />
                            )}
                          </View>

                          <TouchableOpacity
                            style={styles.monthArrowButton}
                            onPress={(e) => {
                              if (e && e.stopPropagation) e.stopPropagation();
                              adjustRevenueMonth(1);
                            }}
                            activeOpacity={0.75}
                          >
                            <Text style={styles.monthArrowText}>{'>'}</Text>
                          </TouchableOpacity>
                        </View>

                        <View style={styles.monthTotalSalesBox}>
                          <Text style={styles.monthTotalSalesLabel}>🥩 Tổng tiền hàng trong tháng:</Text>
                          <Text numberOfLines={1} adjustsFontSizeToFit={true} style={styles.monthTotalSalesValue}>
                            {formatCurrency(totalTransactionsInSelectedMonth)}
                          </Text>
                        </View>

                        {/* 💰 Lợi nhuận trong tháng: Đã ẩn theo yêu cầu */}

                        <View style={[styles.monthTotalSalesBox, { marginTop: 4, paddingTop: 4 }]}>
                          <Text style={[styles.monthTotalSalesLabel, { color: '#DC2626' }]}>🔴 Nợ chưa trả trong tháng:</Text>
                          <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.monthTotalSalesValue, { color: '#DC2626' }]}>
                            {isLoadingTransactions || isLoadingPayments ? '...' : formatCurrency(totalDebtInSelectedMonth)}
                          </Text>
                        </View>

                        <View style={[styles.monthTotalSalesBox, { marginTop: 4, paddingTop: 4 }]}>
                          <Text style={[styles.monthTotalSalesLabel, { color: '#16A34A' }]}>🟢 Đã trả cho đơn Tháng {selectedMonthNum}:</Text>
                          <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.monthTotalSalesValue, { color: '#16A34A' }]}>
                            {isLoadingPayments ? '...' : formatCurrency(paidForSelectedMonth)}
                          </Text>
                        </View>

                        <View style={[styles.monthTotalSalesBox, { marginTop: 4, paddingTop: 4 }]}>
                          <Text style={[styles.monthTotalSalesLabel, { color: '#059669' }]}>📦 Đã trả nợ tồn Tháng {priorMonthNum} (và cũ hơn):</Text>
                          <Text numberOfLines={1} adjustsFontSizeToFit={true} style={[styles.monthTotalSalesValue, { color: '#059669' }]}>
                            {isLoadingPayments ? '...' : formatCurrency(paidForPriorMonth)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.dailyCollectedSection}>
                        <Text style={styles.dailyCollectedTitle}>Tiền đã thu từng ngày</Text>
                        {dailyCollectedRows.length > 0 ? (
                          // Thanh cuộn cho danh sách tiền đã thu từng ngày
                          <ScrollView style={styles.dailyCollectedScroll} nestedScrollEnabled={true}>
                            {dailyCollectedRows.map((row) => (
                              <View key={row.dateKey} style={styles.dailyCollectedRow}>
                                <Text style={styles.dailyCollectedDate}>{formatPaymentDate(row.dateKey)}</Text>
                                <Text style={styles.dailyCollectedAmount}>{formatCurrency(row.amount)}</Text>
                              </View>
                            ))}
                          </ScrollView>
                        ) : (
                          <Text style={styles.dailyCollectedEmpty}>Chưa có khoản thu nào.</Text>
                        )}
                      </View>
                    </>
                  )}
                </View>
              )}
            </View>}

            {/* HÀNG THỐNG KÊ & TÍNH NĂNG CHUNG (MỖI NÚT 1 NỬA 50%) */}
            <View style={[styles.topControlRowGroup, isDesktop && styles.desktopSectionMargin]}>
              {/* Nút 1: Thống Kê / Báo Cáo */}


              {/* Nút 2: Tính Năng AI & Thêm Khách/Thịt */}
              <View ref={debtToolsMenuRef} style={{ flex: 1, position: 'relative', zIndex: 1000, elevation: 1000 }}>
                <TouchableOpacity
                  style={styles.topControlHalfBtnRight}
                  onPress={() => setShowDebtToolsMenu((prev) => !prev)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.topControlHalfBtnRightText} numberOfLines={1}>
                    ⚡ TÍNH NĂNG ▼
                  </Text>
                </TouchableOpacity>

                {/* Dropdown Menu chứa các tính năng tiện ích nợ */}
                {showDebtToolsMenu && (
                  <View style={[styles.smartDebtDropdownMenu, { width: Math.min(340, Math.max(260, windowWidth - 32)) }]}>
                    <ScrollView
                      style={styles.smartDebtMenuScroll}
                      contentContainerStyle={styles.smartDebtMenuScrollContent}
                      showsVerticalScrollIndicator={true}
                      nestedScrollEnabled={true}
                    >

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          batchDebtModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>⚡</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Nhập công nợ hàng loạt</Text>
                          <Text style={styles.smartDebtMenuSub}>Nhập công nợ số lượng lớn</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          batchPaymentModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🟢</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Thu nợ hàng loạt</Text>
                          <Text style={styles.smartDebtMenuSub}>Thu tiền trả nợ từ nhiều khách hàng cùng lúc</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          customerGroupsModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🏢</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Quản lý nhóm nhà hàng & chuỗi</Text>
                          <Text style={styles.smartDebtMenuSub}>Gom cụm chi nhánh, xem tổng nợ chuỗi, thu nợ gộp & nhắc lịch</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          invoiceImageUploadModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🧾</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Lưu ảnh & video hóa đơn</Text>
                          <Text style={styles.smartDebtMenuSub}>Lưu ảnh/video (Cloudflare R2), dán Ctrl+V, quản lý tệp</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          batchExportDebtModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>📊</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Xuất công nợ hàng loạt</Text>
                          <Text style={styles.smartDebtMenuSub}>
                            {isMobileDevice() ? 'Chuyển tiếp Zalo nhiều khách theo nhóm' : 'Tải bảng kê nhiều khách theo nhóm'}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          regularCustomersModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🌟</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Quản lý khách quen</Text>
                          <Text style={styles.smartDebtMenuSub}>Đối chiếu khách đặt 5 buổi qua để tránh sót đơn</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          productModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🥩</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Thêm loại thịt mới</Text>
                          <Text style={styles.smartDebtMenuSub}>Cập nhật bảng giá sản phẩm</Text>
                        </View>
                      </TouchableOpacity>



                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          dailyPriceManagementModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🏷️</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Quản lý cập nhật giá thịt</Text>
                          <Text style={styles.smartDebtMenuSub}>Theo dõi giá thịt thay đổi qua đơn nợ theo ngày</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />



                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          portalManagementModalRef.current?.open();
                        }}
                      >
                        <View style={{ width: 28, alignItems: 'center', justifyContent: 'center' }}>
                          <ZaloIcon size={22} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Link Ghim Zalo (Khách & NCC)</Text>
                          <Text style={styles.smartDebtMenuSub}>Ghim link tra cứu công nợ, giá và phản hồi vào nhóm Zalo</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          quickPriceLinkModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>⚡</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Link Zalo Cập Nhật Giá Nhanh</Text>
                          <Text style={styles.smartDebtMenuSub}>Gửi Zalo để tự sửa tên thịt, chỉnh giá riêng & tính lại nợ</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          recurringDebtModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🔁</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Đơn nợ cố định hàng ngày</Text>
                          <Text style={styles.smartDebtMenuSub}>Tự động lên đơn lúc 0:30 mỗi ngày</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          quickNoteModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>📝</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Ghi chú cần nhớ</Text>
                          <Text style={styles.smartDebtMenuSub}>Lưu ghi chú, mẹo công việc, giá riêng từng quán</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          scheduledNotificationModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>🔔</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Tạo thông báo hẹn ngày</Text>
                          <Text style={styles.smartDebtMenuSub}>Chọn ngày & nội dung, đến ngày sẽ tự động nhắc</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          scheduledPriceUpdateModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>⏰</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Lên lịch cập nhật giá thịt</Text>
                          <Text style={styles.smartDebtMenuSub}>Hẹn ngày tự động đổi giá riêng cho khách hàng</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          handleOpenDailyBundlePreview();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>📦</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.smartDebtMenuTitle}>Tải trọn bộ 4 ảnh báo cáo</Text>
                          <Text style={styles.smartDebtMenuSub}>Công nợ ngày, khách chưa lên đơn, đơn trùng & nhập hàng NCC</Text>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.smartDebtMenuDivider} />

                      <TouchableOpacity
                        style={styles.smartDebtMenuItem}
                        onPress={() => {
                          setShowDebtToolsMenu(false);
                          periodicDebtReminderModalRef.current?.open();
                        }}
                      >
                        <Text style={styles.smartDebtMenuIcon}>📅</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.smartDebtMenuTitle, { color: '#DC2626' }]}>
                            Lịch gửi công nợ định kỳ (Ngày 1 & 15)
                          </Text>
                          <Text style={styles.smartDebtMenuSub}>
                            Gửi công nợ qua Zalo cho 22 nhà hàng (Trường Hoàng, Bếp hàng xóm...)
                          </Text>
                        </View>
                      </TouchableOpacity>

                      {auth.hasPermission('canManageProfit') && (
                        <>
                          <View style={styles.smartDebtMenuDivider} />

                          <TouchableOpacity
                            style={styles.smartDebtMenuItem}
                            onPress={() => {
                              setShowDebtToolsMenu(false);
                              profitManagementModalRef.current?.open();
                            }}
                          >
                            <Text style={styles.smartDebtMenuIcon}>📈</Text>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.smartDebtMenuTitle}>Quản lý lợi nhuận & đối soát lò</Text>
                              <Text style={styles.smartDebtMenuSub}>Đối soát tiền bán, tiền nhập, kết luận lãi/lỗ theo tháng</Text>
                            </View>
                          </TouchableOpacity>
                        </>
                      )}

                    </ScrollView>
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={styles.topControlHalfBtnLeft}
                onPress={() => {
                  if (auth.user?.workspaceMember) {
                    employeeDailyDebtModalRef.current?.open(auth.user?.id);
                  } else {
                    dailyReportModalRef.current?.open();
                  }
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.topControlHalfBtnLeftText}>
                  {auth.user?.workspaceMember ? '📋 NỢ TRONG NGÀY' : '📈 THỐNG KÊ NỢ'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Ô TÌM KIẾM NHANH KHÁCH QUEN */}
            <View style={[styles.searchContainer, isDesktop && styles.desktopSectionMargin]}>
              <TextInput
                style={styles.searchInput}
                placeholder="🔍 Gõ tên hoặc SĐT khách quen..."
                placeholderTextColor={COLORS.textLight}
                value={search}
                onChangeText={setSearch}
              />
              {search ? (
                <TouchableOpacity style={styles.clearSearch} onPress={() => setSearch('')}>
                  <Text style={styles.clearSearchText}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* BANNER CẢNH BÁO TRÙNG ĐƠN TRONG NGÀY (TỰ ĐỘNG HIỆN KHI KIỂM TRA NGẦM PHÁT HIỆN) */}
            <GlobalDuplicateDebtBanner
              duplicates={globalDuplicates}
              onPress={() => {
                duplicateDebtResolveModalRef.current?.open(globalDuplicates);
              }}
            />

            <View style={[styles.listHeaderContainer, isDesktop && { paddingHorizontal: 12 }]}>
              <Text style={styles.listHeader} numberOfLines={1}>👥 DANH SÁCH KHÁCH ({filteredCustomers.length})</Text>
              <TouchableOpacity
                style={styles.addCustomerHeaderBtn}
                onPress={() => modalRef.current?.open()}
                activeOpacity={0.8}
              >
                <Text style={styles.addCustomerHeaderBtnText} numberOfLines={1}>➕ Thêm khách</Text>
              </TouchableOpacity>
            </View>

            {/* DANH SÁCH KHÁCH HÀNG */}
            {isLoading ? (
              <ActivityIndicator size="large" color={COLORS.primaryDark} style={{ marginTop: 40 }} />
            ) : (
              <FlatList
                data={filteredCustomers}
                renderItem={renderCustomerItem}
                keyExtractor={(item) => item.id}
                contentContainerStyle={isDesktop ? styles.pcListContent : styles.listContent}
                refreshing={isRefetching}
                onRefresh={refetch}
                CellRendererComponent={CustomCellRenderer}
                stickyHeaderIndices={isDesktop && filteredCustomers.length > 0 ? [0] : undefined}
                ListHeaderComponent={
                  isDesktop && filteredCustomers.length > 0 ? (
                    <View style={[styles.pcTableHeader, isCompactDesktop && styles.pcTableHeaderCompact]}>
                      <Text style={[styles.pcTableHeaderText, styles.pcColStt, isCompactDesktop && styles.pcColSttCompact]}>#</Text>
                      <Text style={[styles.pcTableHeaderText, styles.pcColCustomer]}>KHÁCH HÀNG</Text>
                      {!auth.user?.workspaceMember && (
                        <Text style={[styles.pcTableHeaderText, styles.pcColDebt, isCompactDesktop && styles.pcColDebtCompact, { textAlign: 'right' }]}>
                          CÔNG NỢ
                        </Text>
                      )}
                      <View style={[styles.pcHeaderActionsBox, { width: pcCustomerActionsWidth }]}>
                        <Text style={styles.pcTableHeaderText} numberOfLines={1}>THAO TÁC</Text>
                      </View>
                    </View>
                  ) : null
                }
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>Chưa có ai trong danh sách. Hãy nhấn nút phía dưới để thêm!</Text>
                  </View>
                }
              />
            )}
          </View>

          {showRightSidebar && !auth.user?.workspaceMember && (
            <ScrollView
              style={[styles.desktopSidebarRight, isCompactDesktop && styles.desktopSidebarRightCompact]}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.desktopSidebarTitle}>📌 TÌNH TRẠNG HÔM NAY</Text>

              <TouchableOpacity style={styles.pcStatCardGreen} onPress={() => dailyReportModalRef.current?.open()}>
                <Text style={styles.pcStatCardLabel} numberOfLines={1}>💵 Đã thu hôm nay ({todayPaymentsSummary.count} lượt)</Text>
                <Text style={styles.pcStatCardValGreen} numberOfLines={1}>{formatCurrency(todayPaymentsSummary.totalAmount || 0)}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcStatCardOrange} onPress={() => deliveryRequestsModalRef.current?.open()}>
                <View style={styles.pcStatRowBetween}>
                  <Text style={styles.pcStatCardLabel} numberOfLines={1}>📦 Báo hàng chưa lên đơn</Text>
                  <Text style={styles.pcStatCountOrange} numberOfLines={1}>{unbilledDeliveryData?.unbilledCount || 0} quán</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcStatCardPurple} onPress={() => staffSubmissionReviewModalRef.current?.open()}>
                <View style={styles.pcStatRowBetween}>
                  <Text style={styles.pcStatCardLabel} numberOfLines={1}>🤖 Đơn AI chờ duyệt</Text>
                  <Text style={styles.pcStatCountPurple} numberOfLines={1}>{pendingStaffSubmissionCount} đơn</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.pcStatCardRed}
                onPress={() => {
                  if (globalDuplicates?.length > 0) {
                    duplicateDebtResolveModalRef.current?.open(globalDuplicates);
                  } else {
                    dailyReportModalRef.current?.open();
                  }
                }}
              >
                <View style={styles.pcStatRowBetween}>
                  <Text style={styles.pcStatCardLabel} numberOfLines={1}>⚠️ Đơn trùng nghi ngờ</Text>
                  <Text style={styles.pcStatCountRed} numberOfLines={1}>{globalDuplicates?.length || 0} đơn</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity style={styles.pcStatCardBlue} onPress={() => notificationCenterModalRef.current?.open()}>
                <View style={styles.pcStatRowBetween}>
                  <Text style={styles.pcStatCardLabel} numberOfLines={1}>🔔 Trung tâm thông báo</Text>
                  <Text style={styles.pcStatCountBlue} numberOfLines={1}>{totalHeaderNotificationCount} mục</Text>
                </View>
              </TouchableOpacity>

              <View style={styles.pcSidebarDivider} />
              <Text style={styles.desktopSidebarTitle}>🔥 TOP NỢ CAO NHẤT</Text>
              {(customers || [])
                .filter((c) => !c.isBadDebt && parseFloat(c.debt || 0) > 0)
                .sort((a, b) => parseFloat(b.debt || 0) - parseFloat(a.debt || 0))
                .slice(0, 6)
                .map((c, idx) => (
                  <TouchableOpacity
                    key={c.id}
                    style={styles.pcTopDebtorRow}
                    onPress={() => {
                      setSelectedCustomerId(c.id);
                      customerDebtHistoryModalRef.current?.open(c);
                    }}
                  >
                    <Text style={styles.pcTopDebtorName} numberOfLines={1}>
                      {idx + 1}. {c.name}
                    </Text>
                    <Text style={styles.pcTopDebtorDebt} numberOfLines={1}>{formatCurrency(c.debt)}</Text>
                  </TouchableOpacity>
                ))}
            </ScrollView>
          )}
        </View>



      </View>

      {/* MODAL THÊM KHÁCH MỚI (Ẩn) */}
      <AddCustomerModal ref={modalRef} onRefresh={handleRefreshAll} />

      {/* MODAL SỬA KHÁCH HÀNG (Ẩn) */}
      <EditCustomerModal ref={editCustomerModalRef} onRefresh={handleRefreshAll} />

      {/* MODAL HỒ SƠ CHỦ TÀI KHOẢN (Ẩn) */}
      <ProfileModal ref={profileModalRef} />

      {/* MODAL QUẢN LÝ DANH MỤC THỊT (Ẩn) */}
      <ProductListModal ref={productModalRef} />




      {/* MODAL NHẬP NỢ HÀNG LOẠT (Ẩn) */}
      <BatchDebtModal ref={batchDebtModalRef} onRefresh={() => handleRefreshAll({ fromSubmit: true })} />

      {/* MODAL THU NỢ HÀNG LOẠT (Ẩn) */}
      <BatchPaymentModal
        ref={batchPaymentModalRef}
        onRefresh={handleRefreshAll}
        currentUserId={auth.user?.id}
      />

      {/* MODAL XUẤT CÔNG NỢ DẠNG ẢNH (Ẩn) */}
      <ExportDebtModal ref={exportDebtModalRef} onRefresh={handleRefreshAll} />

      {/* MODAL XEM CHI TIẾT LỊCH SỬ NỢ THEO THÁNG/NGÀY (Ẩn) */}
      <CustomerDebtHistoryModal
        ref={customerDebtHistoryModalRef}
        paymentModalRef={paymentModalRef}
        detailModalRef={detailModalRef}
        debtModalRef={debtModalRef}
        onRefresh={handleRefreshAll}
      />

      {/* CÁC SUB-MODAL PHỤC VỤ LỊCH SỬ NỢ */}
      <DebtModal ref={debtModalRef} customerId={selectedCustomerId} onRefresh={() => handleRefreshAll({ fromSubmit: true })} />
      <PaymentModal ref={paymentModalRef} customerId={selectedCustomerId} onRefresh={handleRefreshAll} />
      <TransactionDetailModal
        ref={detailModalRef}
        customerId={selectedCustomerId}
        customerName={customers?.find(c => c.id === selectedCustomerId)?.name}
        onRefresh={handleRefreshAll}
        onEditTransaction={(transaction) => editDebtModalRef.current?.open(transaction)}
        onEditPayment={handleEditPayment}
        invoiceImageViewerModalRef={invoiceImageViewerModalRef}
        invoiceImageUploadModalRef={invoiceImageUploadModalRef}
      />
      {/* Modal danh sách ghi nợ trong ngày dành cho nhân viên - render TRƯỚC EditDebtModal để EditDebtModal nằm đè trên khi cùng mở */}
      <EmployeeDailyDebtModal
        ref={employeeDailyDebtModalRef}
        popupModalRef={popupModalRef}
        onRefresh={handleRefreshAll}
        onEditTransaction={(transaction) => {
          setSelectedCustomerId(transaction.customerId);
          editDebtModalRef.current?.open(transaction);
        }}
      />
      <DailyBundlePreviewModal ref={dailyBundlePreviewModalRef} />
      <DailyReportModal
        ref={dailyReportModalRef}
        onRefresh={handleRefreshAll}
        onEditTransaction={(transaction) => {
          setSelectedCustomerId(transaction.customerId);
          editDebtModalRef.current?.open(transaction);
        }}
        onEditPayment={handleEditPayment}
      />
      <EditDebtModal
        ref={editDebtModalRef}
        customerId={selectedCustomerId}
        onRefresh={() => {
          handleRefreshAll();
          dailyReportModalRef.current?.refetch();
        }}
      />
      <EditPaymentModal
        ref={editPaymentModalRef}
        editReturnGoodsModalRef={editReturnGoodsModalRef}
        onRefresh={() => {
          handleRefreshAll();
          dailyReportModalRef.current?.refetch();
        }}
      />
      <EditReturnGoodsModal
        ref={editReturnGoodsModalRef}
        onRefresh={() => {
          handleRefreshAll();
          dailyReportModalRef.current?.refetch();
        }}
      />
      <DuplicateDebtResolveModal
        ref={duplicateDebtResolveModalRef}
        onEditTransaction={(transaction) => {
          editDebtModalRef.current?.open(transaction);
        }}
        onRefresh={handleRefreshAll}
      />
      <ReturnGoodsModal ref={returnGoodsModalRef} onRefresh={handleRefreshAll} />
      <RecurringDebtModal ref={recurringDebtModalRef} onRefresh={handleRefreshAll} />
      {/* MODAL QUẢN LÝ KHÁCH QUEN (Ẩn) */}
      <RegularCustomersModal
        ref={regularCustomersModalRef}
        onRefresh={handleRefreshAll}
        onOpenDebt={(customer) => {
          setSelectedCustomerId(customer.id);
          debtModalRef.current?.open(customer);
        }}
        onViewHistory={(customer) => {
          setSelectedCustomerId(customer.id);
          customerDebtHistoryModalRef.current?.open(customer);
        }}
      />
      {/* MODAL GIỚI THIỆU TÍNH NĂNG LỢI NHUẬN */}
      <ProfitFeatureIntroModal
        ref={profitFeatureIntroModalRef}
        onOpenProductList={() => productModalRef.current?.open()}
      />
      {/* MODAL QUẢN LÝ GIÁ THỊT THEO NGÀY (Ẩn) */}
      <DailyPriceManagementModal
        ref={dailyPriceManagementModalRef}
        onRefresh={handleRefreshAll}
      />
      {/* MODAL QUẢN LÝ LINK GHIM ZALO CHO KHÁCH & NHÀ CUNG CẤP */}
      <PortalManagementModal
        ref={portalManagementModalRef}
        onOpenDeliveryRequests={() => deliveryRequestsModalRef.current?.open()}
      />

      {/* MODAL QUẢN LÝ BÁO HÀNG & CHỐT ĐƠN (ZALO PORTAL) */}
      <DeliveryRequestsModal
        ref={deliveryRequestsModalRef}
        onRefresh={() => {
          handleRefreshAll();
          refetchUnbilledDelivery();
        }}
        onOpenDebt={(customer, dateIso) => {
          setSelectedCustomerId(customer.id);
          debtModalRef.current?.open(customer);
        }}
      />

      {/* MODAL XEM KHÁCH TRẢ TIỀN TRONG THÁNG (DẠNG BẢNG) */}
      <MonthlyPaymentsModal
        ref={monthlyPaymentsModalRef}
        onSelectCustomer={(cust) => {
          setSelectedCustomerId(cust.id);
          customerDebtHistoryModalRef.current?.open(cust);
        }}
      />

      {/* MODAL DUYỆT HÓA ĐƠN & TÍCH KÊ TỪ ZALO NHÂN VIÊN */}
      <StaffSubmissionReviewModal
        ref={staffSubmissionReviewModalRef}
        onRefresh={handleRefreshAll}
      />

      {/* MODAL TẢI ẢNH HÓA ĐƠN HÀNG LOẠT (Ẩn) - Đặt ở cuối để luôn hiển thị đè lên TransactionDetailModal & CustomerDebtHistoryModal */}
      <InvoiceImageUploadModal
        ref={invoiceImageUploadModalRef}
        onRefresh={handleRefreshAll}
        popupModalRef={popupModalRef}
        customers={customers}
      />

      {/* MODAL XEM PHÓNG TO ẢNH HÓA ĐƠN (Ẩn) - Đặt sau modal tải ảnh để có thể hiển thị đè lên trên */}
      <InvoiceImageViewerModal ref={invoiceImageViewerModalRef} />

      {/* MODAL XUẤT CÔNG NỢ HÀNG LOẠT (Ẩn) - Tải về máy tính hoặc chuyển tiếp Zalo */}
      <BatchExportDebtModal
        ref={batchExportDebtModalRef}
        popupModalRef={popupModalRef}
        currentUserId={auth.user?.id}
      />

      {/* MODAL QUẢN LÝ NHÓM NHÀ HÀNG & CHUỖI CHI NHÁNH */}
      <CustomerGroupsModal
        ref={customerGroupsModalRef}
        currentUserId={auth.user?.id}
        popupModalRef={popupModalRef}
        onGroupBatchPayment={(group) => batchPaymentModalRef.current?.openWithGroup(group)}
        onGroupBatchExport={(group) => batchExportDebtModalRef.current?.open(group.customerIds)}
      />

      {/* MODAL GHI CHÚ NHANH CẦN NHỚ */}
      <QuickNoteModal ref={quickNoteModalRef} />

      {/* MODAL TẠO VÀ QUẢN LÝ THÔNG BÁO HẸN NGÀY */}
      <ScheduledNotificationModal
        ref={scheduledNotificationModalRef}
        onChanged={fetchDueNotifications}
      />

      {/* MODAL LÊN LỊCH TỰ ĐỘNG CẬP NHẬT GIÁ THỊT THEO NGÀY */}
      <ScheduledPriceUpdateModal
        ref={scheduledPriceUpdateModalRef}
        onApplied={() => {
          refetch?.();
          fetchTodayPriceSchedules();
        }}
      />

      {/* MODAL TRUNG TÂM THÔNG BÁO TỔNG HỢP TRÊN HEADER */}
      <NotificationCenterModal
        ref={notificationCenterModalRef}
        dueNotifications={dueNotifications}
        todayPriceSchedules={todayPriceSchedules}
        unbilledDeliveryData={unbilledDeliveryData}
        unsignedDebtsData={unsignedDebtsData}
        supplierAnomaliesData={supplierAnomaliesData}
        todayPaymentsSummary={todayPaymentsSummary}
        salaryReminderInfo={salaryReminderInfo}
        salaryCycleDueData={salaryCycleDueData}
        activeReminderGroups={activeReminderGroups}
        isPeriodicDay={isPeriodicDay}
        onDismissDueNotification={handleDismissDueNotification}
        onDismissReminderGroup={(gId) =>
          setDismissedReminderGroupIds((prev) => new Set([...prev, gId]))
        }
        onOpenScheduledNotifications={() => scheduledNotificationModalRef.current?.open()}
        onOpenScheduledPriceUpdates={() => scheduledPriceUpdateModalRef.current?.open()}
        onOpenDeliveryRequests={() => deliveryRequestsModalRef.current?.open()}
        onOpenUnsignedCustomer={(custId, custName) => {
          const allCusts = customersResponse?.data || [];
          const found = allCusts.find((c) => c.id === custId) || { id: custId, name: custName };
          if (found?.id) {
            customerDebtHistoryModalRef.current?.open(found);
          }
        }}
        onMarkTransactionSigned={handleMarkTransactionSigned}
        onOpenAnomalySupplier={(supId, supName) => {
          const allSups = suppliersResponse?.data || [];
          const found = allSups.find((s) => s.id === supId) || { id: supId, name: supName };
          if (found?.id) {
            setSelectedSupplier(found);
            supplierHistoryModalRef.current?.open(found);
          }
        }}
        onConfirmSupplierAnomalyValid={handleConfirmSupplierAnomalyValid}
        onOpenTodayPayments={() => monthlyPaymentsModalRef.current?.open()}
        onOpenSalaryNotification={(mKey) => monthlySalaryNotificationModalRef.current?.open(mKey)}
        onPayCycleEmployee={(dueEmp) => {
          const empList = employeesResponse?.data || [];
          const fullEmp = empList.find((e) => e.id === dueEmp.employeeId) || dueEmp;
          paySalaryModalRef.current?.open(fullEmp, salaryMonth, {
            fromDate: dueEmp.periodFromDisplay,
            toDate: dueEmp.periodToDisplay,
            note: `Lương kỳ ${dueEmp.salaryCycleDays} ngày`,
          });
        }}
        onOpenGroupExport={(cIds) => batchExportDebtModalRef.current?.open(cIds)}
        onOpenPeriodicReminder={() => periodicDebtReminderModalRef.current?.open()}
      />

      {/* MODAL LINK ZALO ANH CHỦ CẬP NHẬT GIÁ BÁN RIÊNG */}
      <QuickPriceLinkModal ref={quickPriceLinkModalRef} />

      {/* MODAL QUẢN LÝ LỢI NHUẬN & ĐỐI SOÁT LÒ */}
      <ProfitManagementModal ref={profitManagementModalRef} />

      {/* MODAL NHẮC GỬI CÔNG NỢ ĐỊNH KỲ (NGÀY 1 & 15 HÀNG THÁNG QUA ZALO) */}
      <PeriodicDebtReminderModal ref={periodicDebtReminderModalRef} />

      {/* MODAL THÔNG BÁO TRẢ LƯƠNG NHÂN VIÊN VÀ XUẤT ẢNH BẢNG LƯƠNG NGÀY CUỐI THÁNG */}
      <MonthlySalaryNotificationModal ref={monthlySalaryNotificationModalRef} />

      {/* MODAL TRẢ LƯƠNG NHÂN VIÊN (đặt thêm ở màn hình chính để bấm Trả lương trực tiếp từ Trung tâm Thông báo) */}
      <PaySalaryModal ref={paySalaryModalRef} onSuccess={handleRefreshEmployeeAndCycle} />

      {/* POPUP THÔNG BÁO DÙNG CHUNG - render CUỐI CÙNG để luôn nằm trên layer cao nhất */}
      <PopupModal ref={popupModalRef} />

      {/* Nút nổi và Bảng nhật ký nhanh của nhân viên (Dành riêng cho Chủ Workspace) */}
      {auth.user?.isWorkspaceOwner && (
        <View style={styles.floatingLogContainer}>
          {showFloatingLogs && (
            <View style={styles.floatingLogPanel}>
              <View style={styles.floatingLogHeader}>
                <Text style={styles.floatingLogTitle}>📋 Nhật ký hôm nay</Text>
                <TouchableOpacity
                  onPress={() => {
                    setShowFloatingLogs(false);
                    memberActionsModalRef.current?.open(auth.user);
                  }}
                  style={styles.floatingLogExpandBtn}
                >
                  <Text style={styles.floatingLogExpandText}>Chi tiết ➔</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.floatingLogList}>
                {loadingLogs ? (
                  <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 15 }} />
                ) : logs.length === 0 ? (
                  <Text style={styles.floatingLogEmpty}>Không có thao tác nào trong ngày.</Text>
                ) : (
                  logs.map((item) => {
                    const badgeColor = getBadgeColor(item.type);
                    return (
                      <View key={item.id} style={[styles.floatingLogItem, { borderLeftColor: getBorderLeftColor(item) }]}>
                        <View style={styles.floatingLogItemHeader}>
                          <Text style={styles.floatingLogActor}>🧑‍💼 {item.actor?.name}</Text>
                          <Text style={styles.floatingLogTime}>{formatTime(item.createdAt)}</Text>
                        </View>
                        {renderActionTitleFloating(item)}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            </View>
          )}

          <TouchableOpacity
            style={styles.floatingLogButton}
            onPress={handleToggleFloatingLogs}
            activeOpacity={0.8}
          >
            <Text style={styles.floatingLogButtonText}>
              {showFloatingLogs ? '✕ Thu gọn' : '📜 Nhật ký nhân viên'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Modal xem nhật ký chi tiết */}
      <WorkspaceMemberActionsModal ref={memberActionsModalRef} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    backgroundColor: COLORS.background,
    position: 'relative',
    borderLeftWidth: Platform.OS === 'web' ? 1 : 0,
    borderRightWidth: Platform.OS === 'web' ? 1 : 0,
    borderColor: COLORS.border,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9', // Viền siêu mỏng nhạt màu
    ...SHADOWS.card,
  },
  merchantProfileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatarContainer: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#ECFDF5', // Màu xanh bạc hà nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#047857', // Xanh lá đậm sang trọng
  },
  merchantDetails: {
    flexDirection: 'column',
  },
  merchantGreeting: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginBottom: 0,
  },
  merchantName: {
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  logoutButtonNew: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF1F1', // Nền đỏ hồng pastel siêu nhạt
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  logoutTextNew: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#EF4444',
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  summaryCardTopHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  summaryMonthBadge: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  summaryMonthBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  summaryExpandHint: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  summaryColumnsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
  },
  summaryMicroBox: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 2,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  summaryMicroBoxDebt: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  summaryMicroBoxDebtContent: {
    width: '100%',
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryMicroDebtRow: {
    textAlign: 'center',
    width: '100%',
  },
  summaryMicroDebtLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#991B1B',
  },
  summaryMicroDebtVal: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#DC2626',
  },
  summaryMicroBoxRevenue: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  summaryMicroBoxSales: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  summaryMicroSalesLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#1E40AF',
  },
  summaryMicroSalesVal: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#2563EB',
  },
  summaryMicroRevenueLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#166534',
  },
  summaryMicroRevenueVal: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#16A34A',
  },
  summaryMicroRevenueSubLabel: {
    fontSize: 9.5,
    fontWeight: 'bold',
    color: '#15803D',
  },
  summaryMicroRevenueSubVal: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#166534',
  },
  summaryMicroBoxProfit: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  summaryMicroBoxLabelDebt: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#991B1B',
    marginBottom: 2,
  },
  summaryMicroBoxValueDebt: {
    fontSize: 13,
    fontWeight: '900',
    color: '#DC2626',
    textAlign: 'center',
  },
  summaryMicroBoxLabelRevenue: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#166534',
    marginBottom: 2,
  },
  summaryMicroBoxValueRevenue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#16A34A',
    textAlign: 'center',
  },
  summaryMicroBoxLabelProfit: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#0369A1',
    marginBottom: 2,
  },
  summaryMicroBoxValueProfit: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0284C7',
    textAlign: 'center',
  },
  debtSummaryDetail: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  monthTotalSalesBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  monthTotalSalesLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  monthTotalSalesValue: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0F172A', // Màu Slate tối
  },
  summaryLoader: {
    marginVertical: 8,
  },
  debtSummaryGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  debtSummaryBox: {
    flex: 1,
    minHeight: 70,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FEE2E2',
    paddingVertical: 9,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  debtSummaryBoxLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: '700',
    marginBottom: 5,
  },
  debtSummaryBoxValue: {
    fontSize: 13,
    color: COLORS.dangerDark,
    fontWeight: 'bold',
  },
  collectedValue: {
    color: '#047857',
  },
  monthPickerSection: {
    marginTop: 10,
  },
  monthPickerLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 6,
  },
  monthPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthArrowButton: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthArrowText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.dangerDark,
  },
  monthInputWrapper: {
    flex: 1,
    minHeight: 34,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FFF7F7',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  monthInputText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: COLORS.dangerDark,
  },
  monthRevenueText: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#047857',
  },
  dailyCollectedSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  dailyCollectedScroll: {
    maxHeight: 150, // Giới hạn chiều cao để xuất hiện thanh cuộn khi có nhiều dòng
  },
  dailyCollectedTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 6,
  },
  dailyCollectedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: '#F8FAFC',
    gap: 10,
  },
  dailyCollectedDate: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  dailyCollectedAmount: {
    fontSize: 13,
    color: '#047857',
    fontWeight: 'bold',
    textAlign: 'right',
  },
  dailyCollectedEmpty: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
  },
  searchContainer: {
    marginHorizontal: 16,
    marginBottom: 10,
    position: 'relative',
    justifyContent: 'center',
  },
  searchInput: {
    backgroundColor: COLORS.card,
    height: 44, // Giảm chiều cao từ 56 xuống 44
    borderRadius: 10,
    paddingLeft: 14,
    paddingRight: 40,
    fontSize: 14,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  clearSearch: {
    position: 'absolute',
    right: 16,
    padding: 6,
  },
  clearSearchText: {
    fontSize: 18,
    color: COLORS.textLight,
    fontWeight: 'bold',
  },
  listHeaderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  listHeader: {
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  addCustomerHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981', // Màu xanh lá tươi chuẩn thương hiệu
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    ...SHADOWS.card,
  },
  addCustomerHeaderBtnText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  // Nền đỏ nhạt pastel sang trọng cho khách nợ
  customerCardDebt: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  // Nền xanh lá nhạt pastel tươi sáng cho khách không nợ
  customerCardNoDebt: {
    backgroundColor: '#F0FDF4', // Nền xanh lá sáng tươi tắn (Green 50)
    borderColor: '#BBF7D0',     // Viền xanh lá sáng nổi bật hơn (Green 200)
  },
  dropdownMenu: {
    position: 'absolute',
    top: 34,
    right: 0,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: 116,
    zIndex: 999,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  // Nút ghi nợ mới trực tiếp từ trang chủ
  addDebtBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#FFF1F1', // Nền đỏ pastel nhạt
    borderWidth: 1,
    borderColor: '#FECACA', // Viền đỏ nhạt
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  addDebtBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.danger, // Màu đỏ ghi nợ thương hiệu
  },
  payBadDebtBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#ECFDF5', // Nền xanh lá pastel nhạt
    borderWidth: 1,
    borderColor: '#A7F3D0', // Viền xanh lá nhạt
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  payBadDebtBtnDisabled: {
    backgroundColor: '#F1F5F9', // Nền xám Slate nhạt
    borderColor: '#CBD5E1',     // Viền xám Slate
    opacity: 0.7,
  },
  payBadDebtBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669', // Xanh lá đậm thương hiệu thu nợ
  },
  payBadDebtBtnTextDisabled: {
    color: '#64748B', // Chữ màu xám
  },
  deleteSupplierBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  deleteSupplierBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  // Thẻ khách hàng chứa cả thông tin nhấp và nút xóa bên trong
  customerCard: {
    backgroundColor: COLORS.card,
    borderRadius: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  customerCardDebtStripe: {
    borderLeftWidth: 4,
    borderLeftColor: COLORS.danger,
  },
  customerCardNoDebtStripe: {
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
  },
  // Vùng thông tin khách hàng có thể click (giảm padding để thu gọn chiều cao thẻ)
  customerCardClickable: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  cardHeaderTouchable: {
    width: '100%',
  },
  cardHeaderSection: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  customerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  customerAvatarText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  cardInfo: {
    flex: 1,
    paddingRight: 8,
  },
  // Tên khách hàng (giảm cỡ chữ và margin bottom)
  customerName: {
    fontSize: 14.5,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 1,
  },
  // SĐT khách hàng (giảm cỡ chữ xuống caption)
  customerPhone: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  cardDebtStatusSection: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  debtValueContainer: {
    alignItems: 'flex-end',
  },
  debtValueAmount: {
    fontSize: 14.5,
    fontWeight: 'bold',
    color: COLORS.dangerDark,
  },
  debtValueLabel: {
    fontSize: 10,
    color: COLORS.textLight,
    marginTop: 1,
    fontWeight: '600',
  },
  noDebtBadge: {
    backgroundColor: '#ECFDF5',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  noDebtBadgeText: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#047857',
  },
  overpaidBadge: {
    backgroundColor: '#EFF6FF',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  overpaidBadgeText: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#0369A1',
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
    width: '100%',
  },
  cardDebtContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: '100%',
  },
  quickContactContainer: {
    justifyContent: 'center',
  },
  quickContactLabel: {
    fontSize: 12,
    color: COLORS.textLight,
    fontWeight: '500',
  },
  actionsRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
  // ── CSS MỚI CHO THẺ NHÂN VIÊN GỌN GÀNG, CHUẨN MOBILE-FIRST ─────────────
  empCardCompact: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 10,
    ...SHADOWS.card,
  },
  empHeaderRowCompact: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  empAvatarSmall: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  empAvatarTextSmall: {
    fontSize: 13,
    fontWeight: 'bold',
  },
  empNameTextCompact: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 18,
  },
  empCodeBadgeSmall: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  empCodeBadgeTextSmall: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#475569',
  },
  empSubTextCompact: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
  },
  empSalaryAmountCompact: {
    fontSize: 14.5,
    fontWeight: 'bold',
    lineHeight: 18,
  },
  // Bảng chỉ số đối soát mini 4 cột tinh tế
  empMetricsStripCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 4,
    paddingHorizontal: 4,
    marginTop: 6,
    marginBottom: 6,
  },
  empMetricColCompact: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  empMetricDividerCompact: {
    width: 1,
    height: 18,
    backgroundColor: '#E2E8F0',
  },
  empMetricLabelCompact: {
    fontSize: 9.5,
    color: '#64748B',
    fontWeight: '500',
    marginBottom: 1,
  },
  empMetricValueCompact: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
  },
  // Hàng 4 nút thao tác tinh gọn trên 1 dòng duy nhất
  empActionsRowSingle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    width: '100%',
  },
  empActionBtnSingle: {
    flex: 1,
    minWidth: 0,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  empActionBtnTextSingle: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },

  // Khối lương nhân viên: tràn hết chiều ngang dưới tên (mobile-first)
  empSalaryBlock: {
    width: '100%',
    marginTop: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  // Lưới 2 cột cho nút thao tác nhân viên
  empActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
    gap: 6,
  },
  empActionBtn: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 0,
    paddingVertical: 7,
    paddingHorizontal: 6,
  },
  empActionBtnText: {
    fontSize: 12.5,
    textAlign: 'center',
  },
  // Nút xem chi tiết nợ của khách hàng
  viewDebtBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#EFF6FF', // Nền xanh da trời nhẹ
    borderWidth: 1,
    borderColor: '#BFDBFE',
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  viewDebtBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0068FF', // Màu xanh Zalo
  },
  // Nút Xuất công nợ đặt trực tiếp trên thẻ khách hàng
  exportDebtBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#FFFFFF', // Màu trắng nổi bật trên nền thẻ pastel
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card, // Tạo độ nổi khối nhẹ
  },
  exportDebtBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark, // Màu xanh lá cây đậm thương hiệu
  },
  // Nút Trả hàng cho khách hàng
  returnGoodsBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#FFFBEB', // Nền hổ phách nhạt
    borderWidth: 1,
    borderColor: '#FDE68A',     // Viền hổ phách
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  returnGoodsBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#D97706', // Chữ màu hổ phách/cam
  },
  // Đồng bộ chiều cao & trải đều nút hành động trên thẻ mobile / tablet
  actionsRowFullWidth: {
    width: '100%',
    flexWrap: 'nowrap',
    justifyContent: 'space-between',
  },
  cardActionBtn: {
    height: 32,
    paddingVertical: 0,
    paddingHorizontal: 10,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  cardActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },
  cardActionBtnTextSmall: {
    fontSize: 11,
  },
  mobileActionFlex: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
  },
  mobileActionFlexWide: {
    flex: 1.22,
    minWidth: 0,
    paddingHorizontal: 4,
  },
  mobileDeleteIconBtn: {
    width: 34,
    paddingHorizontal: 0,
    flexShrink: 0,
  },
  actionMenuContainer: {
    position: 'relative',
    zIndex: 100,
    flexShrink: 0,
  },
  threeDotsBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  cardThreeDotsBtn: {
    width: 30,
    height: 32,
    borderRadius: 8,
  },
  pcThreeDotsBtn: {
    width: 28,
    height: 30,
    borderRadius: 8,
  },
  threeDotsText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    lineHeight: 18,
    marginTop: -2,
  },
  dropdownItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownItemText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  menuDivider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  deleteText: {
    color: COLORS.danger,
  },
  emptyContainer: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: FONTS.body,
    color: COLORS.textLight,
    textAlign: 'center',
    lineHeight: 22,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(248, 250, 252, 0.95)', // Bán trong suốt nền xám
    paddingVertical: 10, // Giảm từ 16 xuống 10
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row', // Chuyển sang dạng hàng ngang
    justifyContent: 'space-between',
    gap: 12,
  },
  // Thanh đáy cho màn Nợ xấu — tông cam/vàng cảnh báo
  bottomBarBad: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 251, 235, 0.97)', // Nền vàng kem nhạt bán trong suốt
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderColor: '#FDE68A', // Viền vàng nhạt
    flexDirection: 'row',
    gap: 12,
  },
  // Nút THÊM NỢ XẤU — chiếm toàn bộ chiều rộng, giống addCustomerButton nhưng màu cam
  addBadDebtButtonFull: {
    backgroundColor: '#D97706', // Màu cam vàng thương hiệu nợ xấu
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#D97706',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  addBadDebtButtonFullText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  manageProductsButton: {
    flex: 1,
    backgroundColor: '#FAF8F6', // Nền màu kem lanh nhẹ nhàng, cao cấp
    height: 46, // Giảm từ 60 xuống 46
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#7F1D1D', // Viền Bordeaux đồng màu chữ
    shadowColor: '#7F1D1D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  manageProductsButtonText: {
    color: '#7F1D1D', // Màu đỏ đun Bordeaux sang trọng
    fontSize: 14, // Giảm từ 16 xuống 14
    fontWeight: 'bold',
  },
  addCustomerButton: {
    flex: 1,
    backgroundColor: COLORS.primary,
    height: 46, // Giảm từ 60 xuống 46
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  addCustomerButtonText: {
    color: '#FFFFFF',
    fontSize: 14, // Giảm từ 16 xuống 14
    fontWeight: 'bold',
  },
  voiceButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.primaryDark,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: COLORS.primaryDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  voiceButtonRecording: {
    backgroundColor: '#EF4444',
    shadowColor: '#EF4444',
  },
  voiceButtonText: {
    fontSize: 20,
  },
  recordingBanner: {
    position: 'absolute',
    bottom: 70,
    left: 16,
    right: 16,
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    zIndex: 999,
  },
  recordingBannerText: {
    fontSize: 13,
    color: '#B45309',
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 18,
  },
  scanningOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  scanningText: {
    marginTop: 12,
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  dailyReportButton: {
    backgroundColor: '#EFF6FF', // Nền xanh pastel nhẹ nhàng, sang trọng
    borderColor: '#BFDBFE',
    borderWidth: 1.5,
    marginHorizontal: 16,
    marginBottom: 10,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  dailyReportButtonText: {
    color: '#1E40AF',
    fontSize: 14,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  // Nút danh sách ghi nợ trong ngày (chỉ dùng cho tài khoản thành viên)
  employeeDailyDebtButton: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1.5,
    marginTop: 12,
    marginHorizontal: 16,
    marginBottom: 10,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.card,
  },
  employeeDailyDebtButtonText: {
    color: '#15803D',
    fontSize: 14,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  actionRowContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginBottom: 10,
    gap: 8,
  },
  actionRowButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    ...SHADOWS.card,
  },
  actionRowButtonDisabled: {
    opacity: 0.45,
  },
  btnMeat: {
    backgroundColor: '#BE123C', // Màu đỏ hồng Rose 700
    borderColor: '#9F1239',
  },
  btnCustomer: {
    backgroundColor: '#059669', // Xanh lá đậm Emerald 600
    borderColor: '#047857',
  },
  btnScan: {
    backgroundColor: '#4F46E5', // Màu xanh Indigo 600
    borderColor: '#4338CA',
  },
  btnVoice: {
    backgroundColor: '#7C3AED', // Tím đậm Violet 600
    borderColor: '#6D28D9',
  },
  btnVoiceRecording: {
    backgroundColor: '#EF4444', // Màu đỏ khi đang ghi âm
    borderColor: '#DC2626',
  },
  actionRowButtonTextWhite: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  // ── CSS cho Menu chính mới & Header đơn giản ───────────────────────
  menuContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 35,
  },
  menuTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: COLORS.text,
    textAlign: 'center',
    marginBottom: 6,
    marginTop: 10,
  },
  menuSubtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 10,
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  menuCardActive: {
    borderColor: '#A7F3D0', // Viền xanh nhạt
    backgroundColor: '#FAFDFB',
  },
  menuCardDisabled: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    opacity: 0.85,
  },
  menuCardIconBg: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#D1FAE5', // Màu xanh bạc hà nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardIconBgDisabled: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#F1F5F9', // Xám Slate nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardIcon: {
    fontSize: 24,
  },
  menuCardContent: {
    flex: 1,
  },
  menuCardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#065F46', // Chữ xanh lá cây đậm
    marginBottom: 4,
  },
  menuCardTitleDisabled: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
  },
  menuCardDesc: {
    fontSize: 12,
    color: '#047857',
    lineHeight: 18,
  },
  menuCardDescDisabled: {
    fontSize: 12,
    color: COLORS.textLight,
    lineHeight: 18,
    marginTop: 4,
  },
  menuTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  comingSoonBadge: {
    backgroundColor: '#E2E8F0',
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  comingSoonText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
  },
  // Style mới đơn giản: Nút bên trái, Profile bên phải (Avatar luôn bên trái Tên)
  merchantProfileCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainerLeft: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ECFDF5',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    marginRight: 10,
  },
  avatarTextLeft: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#047857',
  },
  merchantDetailsLeft: {
    alignItems: 'flex-start',
  },
  merchantGreetingLeft: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  merchantNameLeft: {
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  headerRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  portalNotifyBtn: {
    position: 'relative',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  portalNotifyIcon: {
    fontSize: 18,
  },
  portalNotifyBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#EF4444',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  portalNotifyBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  merchantProfileCardRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainerRight: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#ECFDF5',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  avatarTextRight: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#047857',
  },
  merchantDetailsRight: {
    alignItems: 'flex-start',
  },
  merchantGreetingRight: {
    fontSize: 10.5,
    color: COLORS.textSecondary,
    marginBottom: 0,
  },
  merchantNameRight: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  logoutButtonMini: {
    width: 84,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFF1F1',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  logoutTextMini: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#EF4444',
  },
  workspaceButtonMini: {
    width: 90,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F5F3FF', // Tông màu tím nhạt
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  workspaceTextMini: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#7C3AED', // Màu chữ tím đậm
  },
  backButtonNew: {
    width: 84,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  backTextNew: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
  },
  menuCardActiveBad: {
    borderColor: '#FDE68A', // Viền vàng/cam nhạt
    backgroundColor: '#FFFDF5',
  },
  menuCardIconBgBad: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FEF3C7', // Vàng nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  headerBadDebt: {
    backgroundColor: '#FFFDF5',
    borderBottomWidth: 1,
    borderColor: '#FEF3C7',
  },
  summaryCardBad: {
    backgroundColor: '#FFFBEB',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 20,
    marginTop: 20,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    ...SHADOWS.card,
  },
  summaryLabelBad: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#D97706',
    marginBottom: 8,
  },
  summaryValueBad: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#B45309',
  },
  listHeaderBad: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#B45309',
  },
  customerCardBadDebtStripe: {
    borderLeftWidth: 5,
    borderLeftColor: '#D97706', // Màu cam đậm nợ xấu
    borderColor: '#FEF3C7',
  },
  badDebtValueContainer: {
    alignItems: 'flex-end',
  },
  badDebtValueAmount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#B45309',
  },
  badDebtValueLabel: {
    fontSize: 10,
    color: '#D97706',
    fontWeight: 'bold',
    marginTop: 2,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  // ── CSS cho Quản lý tiền hàng (Supplier) ───────────────────────
  menuCardActiveSupplier: {
    borderColor: '#FECACA', // Viền đỏ hồng nhạt
    backgroundColor: '#FFF5F5',
  },
  menuCardIconBgSupplier: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FEE2E2', // Hồng nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardTitleSupplier: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#9F1239', // Đỏ Bordeaux
    marginBottom: 4,
  },
  headerSupplier: {
    backgroundColor: '#FFF5F5',
    borderBottomWidth: 1,
    borderColor: '#FECACA',
  },
  summaryCardSupplier: {
    backgroundColor: '#FFF5F5',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 20,
    marginTop: 20,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: '#FECACA',
    ...SHADOWS.card,
  },
  summaryLabelSupplier: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#9F1239',
    marginBottom: 8,
  },
  summaryValueSupplier: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#9F1239',
  },
  listHeaderSupplier: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#9F1239',
  },
  supplierCardDebtStripe: {
    borderLeftWidth: 5,
    borderLeftColor: '#9F1239', // Đỏ đậm nợ nhà cung cấp
    borderColor: '#FECACA',
  },
  supplierCardNoDebtStripe: {
    borderLeftWidth: 5,
    borderLeftColor: '#10B981', // Xanh lá khi trả đủ
    borderColor: '#E2E8F0',
  },
  bottomBarSupplier: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(254, 242, 242, 0.97)', // Nền hồng nhạt bán trong suốt
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    gap: 12,
  },
  addSupplierButtonFull: {
    backgroundColor: '#9F1239', // Đỏ Bordeaux
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#9F1239',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  addSupplierButtonFullText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  // ── CSS cho Quản lý nhân viên (Employee) ───────────────────────
  menuCardActiveEmployee: {
    borderColor: '#BFDBFE', // Viền xanh dương nhạt
    backgroundColor: '#F0F9FF',
  },
  menuCardIconBgEmployee: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#E0F2FE', // Xanh dương nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardTitleEmployee: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0369A1', // Xanh dương đậm
    marginBottom: 4,
  },
  menuCardDescEmployee: {
    fontSize: 12,
    color: '#0284C7',
    lineHeight: 18,
  },
  // ── CSS cho Quản lý Cửa hàng (Store) ───────────────────────
  menuCardActiveStore: {
    borderColor: '#DDD6FE', // Viền tím nhạt
    backgroundColor: '#F5F3FF',
  },
  menuCardIconBgStore: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#EDE9FE', // Tím nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardTitleStore: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#5B21B6', // Tím đậm
    marginBottom: 4,
  },
  menuCardDescStore: {
    fontSize: 12,
    color: '#7C3AED',
    lineHeight: 18,
  },
  // ── CSS cho Quản lý Cửa hàng Tính giờ (Shop) ───────────────
  menuCardActiveShop: {
    borderColor: '#99F6E4', // Viền xanh teal nhạt
    backgroundColor: '#F0FDFA',
  },
  menuCardIconBgShop: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#CCFBF1', // Xanh teal nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardTitleShop: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0F766E', // Xanh teal đậm
    marginBottom: 4,
  },
  menuCardDescShop: {
    fontSize: 12,
    color: '#0D9488',
    lineHeight: 18,
  },
  // ── CSS cho Quản lý Kho (Inventory) ────────────────────────
  menuCardActiveInventory: {
    borderColor: '#BFDBFE', // Viền xanh nhạt
    backgroundColor: '#EFF6FF',
  },
  menuCardIconBgInventory: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#DBEAFE', // Xanh nhạt
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuCardTitleInventory: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1E40AF', // Xanh dương đậm
    marginBottom: 4,
  },
  menuCardDescInventory: {
    fontSize: 12,
    color: '#2563EB',
    lineHeight: 18,
  },
  headerEmployee: {
    backgroundColor: '#F0F9FF',
    borderBottomWidth: 1,
    borderColor: '#BFDBFE',
  },
  listHeaderEmployee: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0369A1',
  },
  bottomBarEmployee: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(240, 249, 255, 0.97)', // Nền xanh dương bán trong suốt
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    gap: 12,
  },
  addEmployeeButtonFull: {
    backgroundColor: '#0369A1', // Xanh dương đậm
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#0369A1',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  addEmployeeButtonFullText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  // Tab Header Styles
  tabHeaderContainer: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    padding: 6,
    marginHorizontal: 16,
    marginTop: 15,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabHeaderButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabHeaderButtonActive: {
    backgroundColor: '#FFFFFF',
    ...SHADOWS.card,
  },
  tabHeaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  tabHeaderTextActive: {
    color: '#0369A1',
    fontWeight: 'bold',
  },
  // Date Selector Styles
  dateSelectorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 15,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  dateSelectorArrow: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dateSelectorArrowText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
  },
  dateDisplayWrapper: {
    alignItems: 'center',
  },
  dateDisplayTitle: {
    fontSize: 11,
    color: COLORS.textLight,
    fontWeight: '600',
    marginBottom: 2,
  },
  dateDisplayVal: {
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  // Attendance Card Styles
  attendanceCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  attendanceCardInfo: {
    flex: 1,
    paddingRight: 10,
  },
  attendanceEmpName: {
    fontSize: 15,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  attendanceEmpRole: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  attendanceActions: {
    flexDirection: 'row',
    gap: 6,
  },
  attButton: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  attButtonGreen: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
  },
  attButtonYellow: {
    backgroundColor: '#FFFDE7',
    borderColor: '#FFF59D',
  },
  attButtonRed: {
    backgroundColor: '#FFEBEE',
    borderColor: '#EF9A9A',
  },
  attButtonText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  attButtonTextActive: {
    color: COLORS.text,
  },
  // Salary Card Styles
  salaryCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 8,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.card,
  },
  salaryCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  salaryCalculatedAmount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  salaryAdvancesText: {
    fontSize: 11,
    color: '#D97706',
    fontWeight: '600',
    marginTop: 2,
  },
  salaryCardDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 10,
  },
  salaryCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  salaryFinalLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  salaryFinalValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0369A1', // Lương thực nhận màu Indigo
    marginTop: 2,
  },
  paidSalaryBadge: {
    backgroundColor: '#E8F5E9',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A5D6A7',
  },
  paidSalaryBadgeText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  paySalaryActionBtn: {
    backgroundColor: '#0369A1',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  paySalaryActionBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  salaryExpandForm: {
    marginTop: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  expandFormLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 8,
  },
  expandFormRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputTinyLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  tinyInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    height: 38,
    paddingHorizontal: 10,
    fontSize: 12,
    color: COLORS.text,
  },
  submitPaySalaryBtn: {
    backgroundColor: '#10B981',
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
  },
  submitPaySalaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  leafItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  leafDateText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text,
  },
  leafStatusText: {
    fontSize: 13,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  leafStatusAbsent: {
    color: '#EF4444',
  },
  leafStatusHalf: {
    color: '#D97706',
  },
  leafNoteText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
  },
  emptyLeafText: {
    fontSize: 13,
    color: '#16A34A',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 10,
  },
  toastContainer: {
    position: 'absolute',
    bottom: 80,
    left: 20,
    right: 20,
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
    borderWidth: 1.2,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
  },
  toastText: {
    color: '#047857',
    fontSize: 13,
    fontWeight: 'bold',
  },
  summaryCardEmployeeSalary: {
    backgroundColor: '#F0F9FF',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 16,
    marginTop: 15,
    marginBottom: 5,
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    ...SHADOWS.card,
  },
  summaryLabelEmployeeSalary: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0369A1',
    marginBottom: 8,
  },
  summaryValueEmployeeSalary: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#0369A1',
  },
  employeeOptionsDropdown: {
    position: 'absolute',
    top: 36, // Sổ xuống dưới hàng tiêu đề nhân viên
    right: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    width: 150,
    zIndex: 999999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 999999,
    boxShadow: '0px 10px 25px rgba(0,0,0,0.2)',
  },
  employeeOptionsDropdownItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    width: '100%',
  },
  employeeOptionsDropdownText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  employeeOptionsDropdownDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  floatingLogContainer: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    zIndex: 9999,
    alignItems: 'flex-end',
  },
  floatingLogButton: {
    backgroundColor: '#7C3AED',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  floatingLogButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  floatingLogPanel: {
    width: 320,
    maxHeight: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 6,
  },
  floatingLogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
    marginBottom: 8,
  },
  floatingLogTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  floatingLogExpandBtn: {
    backgroundColor: '#FAF5FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  floatingLogExpandText: {
    fontSize: 11,
    color: '#7C3AED',
    fontWeight: 'bold',
  },
  floatingLogList: {
    flex: 1,
  },
  floatingLogEmpty: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    fontStyle: 'italic',
    paddingVertical: 20,
  },
  floatingLogItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  floatingLogItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  floatingLogActor: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#334155',
  },
  floatingLogTime: {
    fontSize: 10,
    color: '#94A3B8',
  },
  floatingLogText: {
    fontSize: 12,
    color: '#0F172A',
    lineHeight: 16,
  },
  /* STYLES HÀNG ĐIỀU KHUYỂN 2 NÚT BAN ĐẦU (50-50) */
  topControlRowGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 10,
    gap: 10,
    position: 'relative',
    zIndex: 1000,
    elevation: 1000,
  },
  topControlHalfBtnLeft: {
    flex: 1,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
  },
  topControlHalfBtnLeftText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1D4ED8',
    letterSpacing: 0.2,
  },
  topControlHalfBtnRight: {
    backgroundColor: '#7C3AED',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.small,
  },
  topControlHalfBtnRightText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  smartDebtDropdownMenu: {
    position: 'absolute',
    top: '105%',
    left: 0,
    width: 340,
    minWidth: 320,
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...SHADOWS.large,
    boxShadow: '0px 10px 30px rgba(15, 23, 42, 0.25)',
    zIndex: 99999,
    elevation: 99999,
    overflow: 'hidden',
  },
  smartDebtMenuScroll: {
    maxHeight: 400, // Giới hạn chiều cao tối đa 400px và cho phép cuộn nội dung mượt mà
  },
  smartDebtMenuScrollContent: {
    paddingVertical: 6,
  },
  smartDebtMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
    cursor: 'pointer',
  },
  smartDebtMenuIcon: {
    fontSize: 18,
  },
  smartDebtMenuTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  smartDebtMenuSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  smartDebtMenuDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  compactConfigBtn: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  compactConfigBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  /* Styles cho Banner nhắc nhở chốt nợ nhóm nhà hàng */
  groupReminderBannerContainer: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    gap: 8,
  },
  groupReminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  groupReminderIcon: {
    fontSize: 20,
  },
  groupReminderTitle: {
    fontSize: 13,
    color: '#92400E',
    lineHeight: 18,
  },
  groupReminderSub: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 2,
  },
  groupReminderActionBtn: {
    backgroundColor: '#D97706',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  groupReminderActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  groupReminderDismissBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupReminderDismissBtnText: {
    color: '#78350F',
    fontSize: 11,
    fontWeight: 'bold',
  },
  unbilledDeliveryBanner: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FB923C',
    borderWidth: 1.5,
  },
  unbilledDeliveryBannerTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#C2410C',
  },
  unbilledDeliveryBannerSub: {
    fontSize: 11.5,
    color: '#9A3412',
    marginTop: 2,
  },
  unbilledDeliveryActionBtn: {
    backgroundColor: '#EA580C',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  unbilledDeliveryActionBtnText: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  unbilledMenuBadge: {
    backgroundColor: '#EA580C',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  unbilledMenuBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },
  // ─── STYLES GIAO DIỆN ĐA TẦNG CHO TABLET & PC (>= 600px / >= 1024px) ───
  contentWrapperTablet: {
    maxWidth: 720,
  },
  contentWrapperDesktop: {
    maxWidth: 1560,
  },
  desktopBodyLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 12,
    paddingTop: 8,
    minHeight: 0,
  },
  desktopBodyLayoutCompact: {
    gap: 10,
    paddingHorizontal: 10,
  },
  desktopSidebarLeft: {
    width: 212,
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 10,
  },
  desktopSidebarLeftCompact: {
    width: 188,
    padding: 8,
  },
  desktopMainCol: {
    flex: 1,
    minWidth: 0,
  },
  desktopSectionMargin: {
    marginHorizontal: 12,
  },
  desktopSidebarRight: {
    width: 268,
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 10,
  },
  desktopSidebarRightCompact: {
    width: 236,
    padding: 8,
  },
  desktopSidebarTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    marginBottom: 8,
    letterSpacing: 0.4,
  },
  pcQuickActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    marginBottom: 6,
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  pcQuickActionIcon: {
    fontSize: 15,
    flexShrink: 0,
  },
  pcQuickActionLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1E293B',
  },
  pcQuickBadgePurple: {
    backgroundColor: '#7C3AED',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
    flexShrink: 0,
  },
  pcQuickBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: 'bold',
  },
  pcSidebarDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 10,
  },
  pcListContent: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  pcTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  pcTableHeaderCompact: {
    paddingHorizontal: 8,
    gap: 6,
  },
  pcTableHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },
  pcHeaderActionsBox: {
    flexShrink: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 4,
  },
  pcTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#E2E8F0',
    position: 'relative',
    gap: 8,
  },
  pcTableRowCompact: {
    paddingHorizontal: 8,
    gap: 6,
  },
  pcTableRowAlt: {
    backgroundColor: '#F8FAFC',
  },
  pcColStt: {
    width: 26,
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  pcColSttCompact: {
    width: 22,
  },
  pcColCustomer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 115,
    overflow: 'hidden',
  },
  pcAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pcAvatarText: {
    fontSize: 13,
    fontWeight: 'bold',
  },
  pcCustomerName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  pcCustomerPhone: {
    fontSize: 11,
    color: '#64748B',
  },
  pcColDebt: {
    width: 130,
    flexShrink: 0,
    paddingRight: 6,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  pcColDebtCompact: {
    width: 118,
    paddingRight: 4,
  },
  pcDebtAmount: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#DC2626',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },
  pcColActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  pcColSupplierActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  pcColActionsCompact: {
    gap: 5,
  },
  // Kiểu nút thao tác đồng nhất chiều cao & bo góc trên bảng PC
  pcActionBtn: {
    height: 30,
    paddingVertical: 0,
    paddingHorizontal: 9,
    borderRadius: 8,
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}),
  },
  pcActionBtnCompact: {
    paddingHorizontal: 7,
  },
  pcActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },
  pcActionBtnTextCompact: {
    fontSize: 11.5,
  },
  pcStatCardGreen: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  pcStatCardValGreen: {
    fontSize: 16,
    fontWeight: '800',
    color: '#059669',
    marginTop: 4,
  },
  pcStatCardOrange: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 8,
    padding: 9,
    marginBottom: 6,
  },
  pcStatCardPurple: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 8,
    padding: 9,
    marginBottom: 6,
  },
  pcStatCardRed: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 9,
    marginBottom: 6,
  },
  pcStatCardBlue: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    padding: 9,
    marginBottom: 6,
  },
  pcStatRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  pcStatCardLabel: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  pcStatCountOrange: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '800',
    color: '#EA580C',
  },
  pcStatCountPurple: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '800',
    color: '#7C3AED',
  },
  pcStatCountRed: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '800',
    color: '#DC2626',
  },
  pcStatCountBlue: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '800',
    color: '#2563EB',
  },
  pcTopDebtorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 6,
  },
  pcTopDebtorName: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  pcTopDebtorDebt: {
    flexShrink: 0,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#DC2626',
    ...(Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}),
  },
});
