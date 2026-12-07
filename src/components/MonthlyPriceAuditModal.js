// meat-management-fe/src/components/MonthlyPriceAuditModal.js
// Pop-up Bottom-Sheet hiển thị kết quả đối soát đồng bộ đơn giá các loại thịt cả tháng cho từng nhà hàng (tự bật khi nhập xong đơn ngày cuối tháng trên Portal)
import React, { useState, forwardRef, useImperativeHandle } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import SmoothModal from './SmoothModal';

// Định dạng tiền tệ VNĐ gọn gàng
const formatVND = (val) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(val) || 0))}đ`;

const MonthlyPriceAuditModal = forwardRef(({ onInspectDate }, ref) => {
  const [visible, setVisible] = useState(false);
  const [report, setReport] = useState(null);

  // Phơi bày hành động open / close cho component cha qua ref
  useImperativeHandle(ref, () => ({
    open: (auditReport) => {
      if (!auditReport) return;
      setReport(auditReport);
      setVisible(true);
    },
    close: () => {
      setVisible(false);
    },
  }));

  const handleClose = () => {
    setVisible(false);
  };

  if (!report) {
    return null;
  }

  const isAllOk = Boolean(report.isAllConsistent);
  const products = Array.isArray(report.products) ? report.products : [];

  return (
    <SmoothModal visible={visible} onClose={handleClose}>
      <View style={styles.modalView}>
        {/* HEADER CHUẨN BOTTOM-SHEET */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              📊 ĐỐI SOÁT GIÁ THÁNG {report.monthKey}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {report.customerName} • Chốt ngày {report.lastDayOfMonth} ({report.totalOrdersInMonth} đơn)
            </Text>
          </View>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={handleClose}
            activeOpacity={0.7}
          >
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>

        {/* DÒNG THÔNG BÁO NGẮN GỌN */}
        <Text style={[styles.statusSimpleText, isAllOk ? styles.statusTextOk : styles.statusTextWarn]}>
          {isAllOk
            ? `✅ Giá đồng bộ cả tháng ${report.monthKey}.`
            : `⚠️ Có món chưa đồng bộ giá trong tháng ${report.monthKey}.`}
        </Text>

        {/* BẢNG GIÁ & TRẠNG THÁI ĐỒNG BỘ (ƯU TIÊN DẠNG BẢNG MOBILE-FIRST) */}
        <ScrollView style={styles.tableScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.tableBox}>
            {/* Tiêu đề cột */}
            <View style={styles.tableHeaderRow}>
              <Text style={[styles.thCell, styles.colStt]}>#</Text>
              <Text style={[styles.thCell, styles.colProduct]}>Món thịt</Text>
              <Text style={[styles.thCell, styles.colPriceHeader]}>Giá chuẩn</Text>
              <Text style={[styles.thCell, styles.colStatus]}>Trạng thái</Text>
            </View>

            {/* Từng dòng mặt hàng */}
            {products.map((prod, idx) => {
              const isRowMismatch = !prod.isConsistent;
              return (
                <View
                  key={prod.productId || `${prod.productName}_${idx}`}
                  style={[
                    styles.tableRow,
                    idx % 2 === 1 && styles.tableRowZebra,
                    isRowMismatch && styles.tableRowMismatch,
                  ]}
                >
                  <Text style={[styles.tdText, styles.colStt, styles.sttText]}>{idx + 1}</Text>

                  <View style={styles.colProduct}>
                    <Text style={styles.prodNameText}>{prod.productName}</Text>
                    <Text style={styles.prodCountText}>{prod.totalLines} lượt giao</Text>
                  </View>

                  <View style={styles.colPrice}>
                    <Text style={styles.priceMainText}>{formatVND(prod.mainPrice)}</Text>
                  </View>

                  <View style={styles.colStatus}>
                    {prod.isConsistent ? (
                      <View style={styles.okPill}>
                        <Text style={styles.okPillText}>✅ Đồng bộ</Text>
                      </View>
                    ) : (
                      <View style={styles.mismatchWrap}>
                        {(prod.mismatchedDates || []).map((md, mIdx) => (
                          <View key={`${md.dateStr}_${mIdx}`} style={styles.mismatchRow}>
                            <Text style={styles.mismatchLine}>
                              <Text style={styles.mismatchDate}>{md.dateStr}</Text>: {formatVND(md.price)}
                            </Text>
                            {typeof onInspectDate === 'function' && (
                              <TouchableOpacity
                                style={styles.inspectBtn}
                                onPress={() => {
                                  setVisible(false);
                                  onInspectDate({
                                    fullDateStr: md.fullDateStr,
                                    dateStr: md.dateStr,
                                    customerId: report.customerId,
                                    customerName: report.customerName,
                                    productName: prod.productName,
                                    price: md.price,
                                  });
                                }}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.inspectBtnText}>Xem</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* FOOTER CHÂN MODAL */}
        <TouchableOpacity
          style={[styles.footerBtn, isAllOk ? styles.footerBtnOk : styles.footerBtnWarn]}
          onPress={handleClose}
          activeOpacity={0.8}
        >
          <Text style={styles.footerBtnText}>ĐÃ HIỂU · ĐÓNG LẠI</Text>
        </TouchableOpacity>
      </View>
    </SmoothModal>
  );
});

const styles = StyleSheet.create({
  modalView: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    maxHeight: '92%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  headerSub: {
    fontSize: 12.5,
    color: '#475569',
    marginTop: 2,
    fontWeight: '500',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
  },
  statusSimpleText: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 10,
  },
  statusTextOk: {
    color: '#047857',
  },
  statusTextWarn: {
    color: '#DC2626',
  },
  tableScroll: {
    maxHeight: 380,
    marginBottom: 14,
  },
  tableBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  thCell: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  tableRowZebra: {
    backgroundColor: '#F8FAFC',
  },
  tableRowMismatch: {
    backgroundColor: '#FFF1F2',
  },
  colStt: {
    width: 18,
    textAlign: 'center',
  },
  colProduct: {
    flex: 0.95,
    paddingRight: 4,
  },
  colPriceHeader: {
    width: 76,
    paddingRight: 6,
    textAlign: 'right',
  },
  colPrice: {
    width: 76,
    paddingRight: 6,
    alignItems: 'flex-end',
  },
  colStatus: {
    flex: 2.1,
    paddingLeft: 6,
  },
  tdText: {
    fontSize: 12.5,
    color: '#334155',
  },
  sttText: {
    fontWeight: '700',
    color: '#64748B',
    marginTop: 1,
  },
  prodNameText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  prodCountText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  priceMainText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  okPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  okPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#15803D',
  },
  mismatchWrap: {
    gap: 4,
  },
  mismatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  mismatchLine: {
    flex: 1,
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 16,
  },
  mismatchDate: {
    fontWeight: '800',
    color: '#991B1B',
  },
  inspectBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0,
  },
  inspectBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  footerBtn: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnOk: {
    backgroundColor: '#059669',
  },
  footerBtnWarn: {
    backgroundColor: '#DC2626',
  },
  footerBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
});

export default MonthlyPriceAuditModal;
