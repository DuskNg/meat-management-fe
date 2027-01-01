// meat-management-fe/src/components/NotificationCenterModal.js
import React, { useState, useRef, useMemo, forwardRef, useImperativeHandle } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import SmoothModal from './SmoothModal';
import InvoiceImageViewerModal from './InvoiceImageViewerModal';
import { showGlobalToast } from '../store/toastStore';

const formatCurrency = (val) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

const formatShortDateVN = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const vn = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
};

// Modal Trung tâm Thông báo: gom thông báo lên lịch, báo hàng, công nợ chưa ký nhận, tiền khách trả trong ngày, nhắc trả lương và nhắc định kỳ
const NotificationCenterModal = forwardRef(({
  dueNotifications = [],
  todayPriceSchedules = [],
  customers = [],
  unbilledDeliveryData = null,
  unsignedDebtsData = null,
  supplierAnomaliesData = null,
  todayPaymentsSummary = { count: 0, totalAmount: 0, items: [] },
  salaryReminderInfo = null,
  salaryCycleDueData = null,
  activeReminderGroups = [],
  isPeriodicDay = false,
  onDismissDueNotification,
  onDismissReminderGroup,
  onOpenScheduledNotifications,
  onOpenScheduledPriceUpdates,
  onOpenDeliveryRequests,
  onOpenUnsignedCustomer,
  onMarkTransactionSigned,
  onOpenAnomalySupplier,
  onConfirmSupplierAnomalyValid,
  onOpenTodayPayments,
  onOpenSalaryNotification,
  onPayCycleEmployee,
  onOpenGroupExport,
  onOpenPeriodicReminder,
}, ref) => {
  const [visible, setVisible] = useState(false);
  const [markingId, setMarkingId] = useState(null);
  const [confirmingAnomalyId, setConfirmingAnomalyId] = useState(null);
  const imageViewerRef = useRef(null);

  useImperativeHandle(ref, () => ({
    open: () => setVisible(true),
    close: () => setVisible(false),
  }));

  const closeAndRun = (fn) => {
    setVisible(false);
    if (typeof fn === 'function') {
      setTimeout(() => fn(), 80);
    }
  };

  const hasScheduled = dueNotifications.length > 0 || todayPriceSchedules.length > 0;
  // Bảng tra nhanh tên khách hàng theo ID cho danh sách lịch cập nhật giá thịt
  const customerNameMap = useMemo(() => {
    const map = new Map();
    (customers || []).forEach((c) => {
      if (c && c.id) map.set(c.id, c.name || '');
    });
    return map;
  }, [customers]);
  const hasDelivery = Boolean(unbilledDeliveryData?.unbilledCount > 0);
  const unsignedItems = unsignedDebtsData?.items || [];
  const hasUnsignedDebts = unsignedItems.length > 0;
  const supplierAnomalyItems = supplierAnomaliesData?.items || [];
  const hasSupplierAnomalies = supplierAnomalyItems.length > 0;
  const hasTodayPayments = Boolean(todayPaymentsSummary?.count > 0);
  const salaryCycleDueItems = salaryCycleDueData?.items || [];
  const hasSalaryCycleDue = salaryCycleDueItems.length > 0;
  const hasSalaryReminder = Boolean(salaryReminderInfo?.shouldShow) || hasSalaryCycleDue;
  const hasPeriodic = activeReminderGroups.length > 0 || isPeriodicDay;
  const hasAny = hasScheduled || hasDelivery || hasUnsignedDebts || hasSupplierAnomalies || hasTodayPayments || hasSalaryReminder || hasPeriodic;

  return (
    <>
      <SmoothModal visible={visible} onClose={() => setVisible(false)} zIndex={88000}>
      <View style={styles.modalView}>
        {/* Header Bottom-Sheet */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.headerTitle}>🔔 TRUNG TÂM THÔNG BÁO</Text>
            <Text style={styles.headerSub}>Tổng hợp nhắc việc, báo hàng, thu tiền, lương & lịch định kỳ</Text>
          </View>
          <TouchableOpacity onPress={() => setVisible(false)} style={styles.closeBtn} activeOpacity={0.7}>
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
          {!hasAny && (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>🎉</Text>
              <Text style={styles.emptyTitle}>Hôm nay chưa có thông báo nào cần xử lý</Text>
              <Text style={styles.emptySub}>Mọi nhắc việc lên lịch, báo hàng, tiền thu & lịch định kỳ sẽ tự động gom về đây.</Text>
            </View>
          )}

          {/* 1. THÔNG BÁO LÊN LỊCH (Hẹn ngày + Lịch cập nhật giá thịt) */}
          {hasScheduled && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>⏰ THÔNG BÁO LÊN LỊCH</Text>

              {dueNotifications.map((notif) => (
                <View key={notif.id} style={[styles.itemCard, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => closeAndRun(onOpenScheduledNotifications)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.itemTitle, { color: '#1E3A8A' }]} numberOfLines={2}>
                      🔔 Nhắc việc: {notif.content}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.dismissMiniBtn}
                    onPress={() => onDismissDueNotification?.(notif.id)}
                  >
                    <Text style={styles.dismissMiniText}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}

              {todayPriceSchedules.map((sched) => {
                // Ánh xạ ID khách hàng sang tên hiển thị rõ ràng
                const custIds = Array.isArray(sched.customerIds) ? sched.customerIds : [];
                let targetLabel = 'Giá chung mặc định';
                if (sched.scope === 'CUSTOMER' && custIds.length > 0) {
                  const resolvedNames = custIds
                    .map((cid) => customerNameMap.get(cid))
                    .filter(Boolean);
                  if (resolvedNames.length === 0) {
                    targetLabel = `${custIds.length} khách hàng`;
                  } else if (resolvedNames.length <= 2) {
                    targetLabel = resolvedNames.join(', ');
                  } else {
                    targetLabel = `${resolvedNames.slice(0, 2).join(', ')} +${resolvedNames.length - 2} khách`;
                  }
                }
                const itemsArr = Array.isArray(sched.items) ? sched.items : [];
                const itemsPreview = itemsArr
                  .slice(0, 4)
                  .map((it) => {
                    const pNum = Number(it.newPrice || 0);
                    const pText = pNum >= 1000 && pNum % 1000 === 0 ? `${pNum / 1000}k` : `${pNum.toLocaleString('vi-VN')}đ`;
                    return `${it.productName || 'Thịt'} ${pText}`;
                  })
                  .join(' · ') + (itemsArr.length > 4 ? ` +${itemsArr.length - 4}` : '');

                return (
                  <TouchableOpacity
                    key={sched.id}
                    style={[styles.itemCard, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
                    onPress={() => closeAndRun(onOpenScheduledPriceUpdates)}
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: '#065F46' }]}>
                        {sched.status === 'APPLIED'
                          ? `✅ ${targetLabel} — Đã áp dụng giá (${itemsArr.length} món)`
                          : sched.status === 'FAILED'
                            ? `❌ ${targetLabel} — Lịch giá thịt bị lỗi`
                            : `⏳ ${targetLabel} — Chờ áp dụng giá (${itemsArr.length} món)`}
                      </Text>
                      {!!itemsPreview && (
                        <Text style={{ fontSize: 11.5, color: '#047857', marginTop: 2 }} numberOfLines={2}>
                          {itemsPreview}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.arrowText}>Xem ➔</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* 2. BÁO HÀNG (ZALO PORTAL CHƯA LÊN NỢ) */}
          {hasDelivery && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>📦 BÁO HÀNG</Text>
              <TouchableOpacity
                style={[styles.itemCard, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}
                onPress={() => closeAndRun(onOpenDeliveryRequests)}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.itemTitle, { color: '#9A3412' }]}>
                    Có {unbilledDeliveryData.unbilledCount} quán đã báo hàng hôm nay nhưng chưa lên công nợ
                  </Text>
                </View>
                <Text style={[styles.arrowText, { color: '#EA580C' }]}>Chốt ➔</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 2B. CÔNG NỢ CHƯA CÓ KÝ NHẬN (NHÓM YÊU CẦU KÝ NHẬN - TRƯỜNG HOÀNG) */}
          {hasUnsignedDebts && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>
                ✍️ CHƯA CÓ KÝ NHẬN ({unsignedItems.length} đơn • {formatCurrency(unsignedDebtsData?.totalAmount || 0)})
              </Text>
              <View style={styles.unsignedTableBox}>
                {/* Header bảng cô đọng */}
                <View style={styles.unsignedTableHeader}>
                  <Text style={[styles.unsignedHeadText, { flex: 1.7 }]}>Nhà hàng</Text>
                  <Text style={[styles.unsignedHeadText, { width: 42, textAlign: 'center' }]}>Ngày</Text>
                  <Text style={[styles.unsignedHeadText, { width: 76, textAlign: 'right' }]}>Số tiền</Text>
                  <Text style={[styles.unsignedHeadText, { width: 124, textAlign: 'right' }]}>Thao tác</Text>
                </View>

                {unsignedItems.map((tx, idx) => {
                  const txInvoices = Array.isArray(tx.invoices) ? tx.invoices.filter((inv) => Boolean(inv?.imageUrl)) : [];
                  const hasImg = txInvoices.length > 0;
                  return (
                    <View
                      key={tx.id}
                      style={[
                        styles.unsignedTableRow,
                        idx % 2 === 1 && styles.unsignedTableRowAlt,
                      ]}
                    >
                      <TouchableOpacity
                        style={{ flex: 1.7, paddingRight: 4 }}
                        onPress={() => closeAndRun(() => onOpenUnsignedCustomer?.(tx.customerId, tx.customerName))}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.unsignedCustName} numberOfLines={1}>
                          {tx.customerName}
                        </Text>
                      </TouchableOpacity>
                      <Text style={styles.unsignedDateText}>{formatShortDateVN(tx.date)}</Text>
                      <Text style={styles.unsignedAmtText} numberOfLines={1}>
                        {new Intl.NumberFormat('vi-VN').format(tx.totalAmount || 0)}
                      </Text>
                      <View style={styles.unsignedActionsCell}>
                        {/* Nút Xem ảnh hóa đơn để kiểm tra chữ ký nhận ngay tại chỗ */}
                        <TouchableOpacity
                          style={[styles.btnViewUnsignedImg, !hasImg && styles.btnViewUnsignedImgDisabled]}
                          onPress={() => {
                            if (!hasImg) {
                              showGlobalToast('Đơn này chưa có ảnh hóa đơn đính kèm.', 'info');
                              return;
                            }
                            imageViewerRef.current?.open({
                              images: txInvoices,
                              initialIndex: 0,
                              title: `Hóa đơn - ${tx.customerName}`,
                              subtitle: `Ngày ${formatShortDateVN(tx.date)} • ${formatCurrency(tx.totalAmount || 0)}`,
                            });
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.btnViewUnsignedImgText, !hasImg && styles.btnViewUnsignedImgTextDisabled]}>
                            🖼️ Ảnh{txInvoices.length > 1 ? ` (${txInvoices.length})` : ''}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.btnMarkSigned, markingId === tx.id && { opacity: 0.5 }]}
                          disabled={markingId === tx.id}
                          onPress={async () => {
                            if (typeof onMarkTransactionSigned !== 'function') return;
                            setMarkingId(tx.id);
                            try {
                              await onMarkTransactionSigned(tx.id);
                            } finally {
                              setMarkingId(null);
                            }
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.btnMarkSignedText}>✓ Đã ký</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* 2C. CẢNH BÁO HÀNH VI BẤT THƯỜNG NHẬP HÀNG NHÀ CUNG CẤP (7 NGÀY GẦN NHẤT) */}
          {hasSupplierAnomalies && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>
                🚨 NHẬP HÀNG NCC BẤT THƯỜNG ({supplierAnomalyItems.length} đơn • 7 ngày qua)
              </Text>
              <View style={styles.anomalyTableBox}>
                <View style={styles.anomalyTableHeader}>
                  <Text style={[styles.anomalyHeadText, { flex: 1.9 }]}>NCC / Dấu hiệu</Text>
                  <Text style={[styles.anomalyHeadText, { width: 44, textAlign: 'center' }]}>Ngày</Text>
                  <Text style={[styles.anomalyHeadText, { width: 84, textAlign: 'right' }]}>Số tiền</Text>
                  <Text style={[styles.anomalyHeadText, { width: 68, textAlign: 'right' }]}>Xử lý</Text>
                </View>

                {supplierAnomalyItems.map((an, idx) => {
                  const firstWarn = an.warnings?.[0];
                  const extraWarnCount = (an.warnings?.length || 0) - 1;
                  return (
                    <View
                      key={an.id}
                      style={[
                        styles.anomalyTableRow,
                        idx % 2 === 1 && styles.anomalyTableRowAlt,
                      ]}
                    >
                      <TouchableOpacity
                        style={{ flex: 1.9, paddingRight: 4 }}
                        onPress={() => closeAndRun(() => onOpenAnomalySupplier?.(an.supplierId, an.supplierName))}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.anomalySupName} numberOfLines={1}>
                          {an.supplierName}
                        </Text>
                        <Text style={styles.anomalyReasonText} numberOfLines={2}>
                          {firstWarn?.title || 'Dấu hiệu bất thường'}
                          {extraWarnCount > 0 ? ` (+${extraWarnCount})` : ''}
                          {an.suggestedSupplier ? ` • Giống "${an.suggestedSupplier.supplierName}"` : ''}
                        </Text>
                      </TouchableOpacity>
                      <Text style={styles.unsignedDateText}>{formatShortDateVN(an.date)}</Text>
                      <Text style={styles.anomalyAmtText} numberOfLines={1}>
                        {new Intl.NumberFormat('vi-VN').format(an.totalAmount || 0)}
                      </Text>
                      <View style={styles.anomalyActionsCell}>
                        <TouchableOpacity
                          style={[styles.btnConfirmValid, confirmingAnomalyId === an.id && { opacity: 0.5 }]}
                          disabled={confirmingAnomalyId === an.id}
                          onPress={async () => {
                            if (typeof onConfirmSupplierAnomalyValid !== 'function') return;
                            setConfirmingAnomalyId(an.id);
                            try {
                              await onConfirmSupplierAnomalyValid(an.id);
                            } finally {
                              setConfirmingAnomalyId(null);
                            }
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.btnConfirmValidText}>✓ Hợp lệ</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* 3. TIỀN KHÁCH TRẢ TRONG NGÀY */}
          {hasTodayPayments && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>💰 TIỀN KHÁCH TRẢ TRONG NGÀY</Text>
              <TouchableOpacity
                style={[styles.itemCard, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}
                onPress={() => closeAndRun(onOpenTodayPayments)}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.itemTitle, { color: '#166534' }]}>
                    Đã thu {formatCurrency(todayPaymentsSummary.totalAmount)} ({todayPaymentsSummary.count} lượt trả hôm nay)
                  </Text>
                </View>
                <Text style={[styles.arrowText, { color: '#15803D' }]}>Bảng thu ➔</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 4. NHẮC TRẢ LƯƠNG (Cuối tháng & Chu kỳ định kỳ 10 ngày/lần) */}
          {hasSalaryReminder && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>💵 NHẮC TRẢ LƯƠNG</Text>

              {hasSalaryCycleDue && (
                <View style={styles.salaryCycleTable}>
                  <View style={styles.salaryCycleHeaderRow}>
                    <Text style={[styles.salaryCycleHeaderCell, { flex: 1.5 }]}>Nhân viên</Text>
                    <Text style={[styles.salaryCycleHeaderCell, { flex: 1.3 }]}>Kỳ lương</Text>
                    <Text style={[styles.salaryCycleHeaderCell, { width: 78, textAlign: 'right' }]}>Thao tác</Text>
                  </View>
                  {salaryCycleDueItems.map((emp, idx) => (
                    <View
                      key={emp.employeeId || emp.id || idx}
                      style={[
                        styles.salaryCycleRow,
                        idx % 2 === 1 && { backgroundColor: '#FFFBEB' },
                      ]}
                    >
                      <View style={{ flex: 1.5, paddingRight: 6 }}>
                        <Text style={styles.salaryCycleEmpName} numberOfLines={1}>
                          {emp.name}
                        </Text>
                        <Text style={styles.salaryCycleSub} numberOfLines={1}>
                          Kỳ {emp.salaryCycleDays} ngày • {emp.isOverdue ? `Quá hạn ${emp.overdueDays} ngày` : 'Đến kỳ hôm nay'}
                        </Text>
                      </View>
                      <View style={{ flex: 1.3, paddingRight: 4 }}>
                        <Text style={styles.salaryCyclePeriodText} numberOfLines={1}>
                          {emp.periodFromDisplay?.slice(0, 5)} → {emp.periodToDisplay?.slice(0, 5)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.salaryCyclePayBtn}
                        onPress={() => closeAndRun(() => onPayCycleEmployee?.(emp))}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.salaryCyclePayBtnText}>Trả lương</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              {salaryReminderInfo?.shouldShow && (
                <TouchableOpacity
                  style={[styles.itemCard, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                  onPress={() => closeAndRun(() => onOpenSalaryNotification?.(salaryReminderInfo.monthKey))}
                  activeOpacity={0.75}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: '#991B1B' }]}>
                      Đến kỳ chốt & trả lương nhân viên tháng {salaryReminderInfo.monthKey}
                    </Text>
                  </View>
                  <Text style={[styles.arrowText, { color: '#DC2626' }]}>Mở ➔</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* 5. NHẮC ĐỊNH KỲ */}
          {hasPeriodic && (
            <View style={styles.groupSection}>
              <Text style={styles.groupHeading}>📅 NHẮC ĐỊNH KỲ</Text>

              {activeReminderGroups.map((rg) => (
                <View key={rg.id} style={[styles.itemCard, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => closeAndRun(() => onOpenGroupExport?.(rg.customerIds))}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.itemTitle, { color: '#92400E' }]}>
                      Đến kỳ gửi công nợ {rg.billingCycle === '15_to_end' ? 'nửa tháng (15 - 31)' : 'cuối tháng'}: {rg.name} ({(rg.customerIds || []).length} quán)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.dismissMiniBtn}
                    onPress={() => onDismissReminderGroup?.(rg.id)}
                  >
                    <Text style={styles.dismissMiniText}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}

              {isPeriodicDay && (
                <TouchableOpacity
                  style={[styles.itemCard, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}
                  onPress={() => closeAndRun(onOpenPeriodicReminder)}
                  activeOpacity={0.75}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: '#92400E' }]}>
                      Lịch gửi công nợ định kỳ (Ngày 1 & 15)
                    </Text>
                  </View>
                  <Text style={[styles.arrowText, { color: '#B45309' }]}>Gửi ➔</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Lối tắt quản lý nhanh */}
          <View style={styles.quickLinksRow}>
            <TouchableOpacity
              style={styles.quickLinkBtn}
              onPress={() => closeAndRun(onOpenScheduledNotifications)}
            >
              <Text style={styles.quickLinkText}>🔔 Tạo nhắc việc</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickLinkBtn}
              onPress={() => closeAndRun(onOpenScheduledPriceUpdates)}
            >
              <Text style={styles.quickLinkText}>⏰ Lịch giá thịt</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>

        <TouchableOpacity style={styles.footerCloseBtn} onPress={() => setVisible(false)} activeOpacity={0.8}>
          <Text style={styles.footerCloseText}>ĐÓNG LẠI</Text>
        </TouchableOpacity>
      </View>
    </SmoothModal>

      {/* Modal xem phóng to ảnh hóa đơn đặt độc lập bên ngoài SmoothModal cha để luôn nổi ở tầng cao nhất */}
      <InvoiceImageViewerModal ref={imageViewerRef} />
    </>
  );
});

NotificationCenterModal.displayName = 'NotificationCenterModal';
export default NotificationCenterModal;

const styles = StyleSheet.create({
  modalView: {
    width: '100%',
    maxHeight: '92%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerLeft: { flex: 1, paddingRight: 8 },
  headerTitle: { fontSize: 16, fontWeight: 'bold', color: '#0F172A' },
  headerSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: { fontSize: 15, fontWeight: 'bold', color: '#475569' },
  bodyScroll: { flexShrink: 1, marginTop: 12, marginBottom: 10 },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  emptyIcon: { fontSize: 32, marginBottom: 8 },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: '#334155', textAlign: 'center' },
  emptySub: { fontSize: 12, color: '#64748B', textAlign: 'center', marginTop: 4 },
  groupSection: { marginBottom: 12, gap: 6 },
  groupHeading: { fontSize: 11.5, fontWeight: '800', color: '#475569', letterSpacing: 0.3 },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  itemTitle: { fontSize: 13, fontWeight: '700' },
  itemDesc: { fontSize: 12, marginTop: 2 },
  arrowText: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  dismissMiniBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissMiniText: { fontSize: 12, fontWeight: 'bold', color: '#64748B' },
  quickLinksRow: { flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 6 },
  quickLinkBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  unsignedTableBox: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
    backgroundColor: '#FFF1F2',
    overflow: 'hidden',
  },
  unsignedTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#FECDD3',
  },
  unsignedHeadText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#9F1239',
  },
  unsignedTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#FFE4E6',
  },
  unsignedTableRowAlt: {
    backgroundColor: '#FFF8F8',
  },
  unsignedCustName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  unsignedDateText: {
    width: 42,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  unsignedAmtText: {
    width: 76,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: '#BE123C',
  },
  unsignedActionsCell: {
    width: 124,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  btnViewUnsignedImg: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 6,
  },
  btnViewUnsignedImgDisabled: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
  },
  btnViewUnsignedImgText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0284C7',
  },
  btnViewUnsignedImgTextDisabled: {
    color: '#94A3B8',
  },
  btnMarkSigned: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  btnMarkSignedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  anomalyTableBox: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    overflow: 'hidden',
  },
  anomalyTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
  },
  anomalyHeadText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
  },
  anomalyTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#FEF3C7',
  },
  anomalyTableRowAlt: {
    backgroundColor: '#FFFDF5',
  },
  anomalySupName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  anomalyReasonText: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 2,
    lineHeight: 14,
  },
  anomalyAmtText: {
    width: 84,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: '#C2410C',
  },
  anomalyActionsCell: {
    width: 68,
    alignItems: 'flex-end',
  },
  btnConfirmValid: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  btnConfirmValidText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  quickLinkText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  footerCloseBtn: {
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerCloseText: { fontSize: 14, fontWeight: 'bold', color: '#334155' },
  salaryCycleTable: {
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    marginBottom: 8,
  },
  salaryCycleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
  },
  salaryCycleHeaderCell: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#92400E',
    textTransform: 'uppercase',
  },
  salaryCycleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#FEF3C7',
  },
  salaryCycleEmpName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1E293B',
  },
  salaryCycleSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#DC2626',
    marginTop: 1,
  },
  salaryCyclePeriodText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  salaryCyclePayBtn: {
    width: 78,
    backgroundColor: '#059669',
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  salaryCyclePayBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: 'bold',
  },
});
