// meat-management-fe/src/components/EditCustomerModal.js
import React, { useState, forwardRef, useImperativeHandle } from 'react';
import { 
  StyleSheet, 
  Text, 
  View, 
  TextInput, 
  TouchableOpacity, 
  ActivityIndicator, 
  ScrollView,
} from 'react-native';
import { api } from '../api/client';
import { COLORS, FONTS, SHADOWS } from '../theme';
import SmoothModal from './SmoothModal';
import { useResourceLock } from '../hooks/useResourceLock';

const EditCustomerModal = forwardRef(({ onRefresh }, ref) => {
  const [visible, setVisible] = useState(false);
  const [customer, setCustomer] = useState(null);

  // Khóa khách hàng khi mở modal chỉnh sửa thông tin
  useResourceLock('CUSTOMER', customer?.id, visible, () => setVisible(false));
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [roundQty1Decimal, setRoundQty1Decimal] = useState(false);
  const [addExtra5Percent, setAddExtra5Percent] = useState(false);
  const [requireSignature, setRequireSignature] = useState(false);
  const [autoDeductPreviousOrder, setAutoDeductPreviousOrder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 1. Phơi bày các hàm điều khiển Modal ra ngoài component cha (Customer Detail Screen)
  useImperativeHandle(ref, () => ({
    open: (customerData) => {
      if (!customerData) return;
      setCustomer(customerData);
      setName(customerData.name || '');
      setPhone(customerData.phone || '');
      setAddress(customerData.address || '');
      setNote(customerData.note || '');
      setRoundQty1Decimal(Boolean(customerData.roundQty1Decimal));
      setAddExtra5Percent(Boolean(customerData.addExtra5Percent));
      setRequireSignature(Boolean(customerData.requireSignature));
      setAutoDeductPreviousOrder(Boolean(customerData.autoDeductPreviousOrder));
      setError('');
      setVisible(true);
    },
    close: () => {
      setVisible(false);
    },
    submit: () => {
      handleSubmit();
    }
  }));

  // 2. Xử lý cập nhật thông tin khách hàng
  const handleSubmit = async () => {
    if (loading) return; // Ngăn chặn bấm đúp khi đang gửi yêu cầu
    if (!name || name.trim() === '') {
      setError('Tên khách hàng bắt buộc phải nhập.');
      return;
    }
    if (!customer?.id) {
      setError('Không xác định được khách hàng cần sửa.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const response = await api.put(`/customers/${customer.id}`, {
        name: name.trim(),
        phone: phone.replace(/\s+/g, '') || null,
        address: address.trim() || null,
        note: note.trim() || null,
        roundQty1Decimal,
        addExtra5Percent,
        requireSignature,
        autoDeductPreviousOrder,
      });

      if (response.data.success) {
        setVisible(false);
        if (onRefresh) onRefresh(); // Tải lại thông tin chi tiết của khách hàng
      } else {
        setError(response.data.message || 'Có lỗi xảy ra khi cập nhật thông tin.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Lỗi kết nối mạng, vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SmoothModal visible={visible} onClose={() => setVisible(false)}>
      <View style={styles.modalView}>
          <Text style={styles.modalTitle}>✏️ SỬA THÔNG TIN KHÁCH HÀNG</Text>

          {error ? <Text style={styles.errorText}>⚠️ {error}</Text> : null}

          <ScrollView style={styles.formScroll} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Tên khách hàng (Bắt buộc):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ví dụ: Chị Lan bán phở"
              placeholderTextColor={COLORS.textLight}
              value={name}
              onChangeText={(text) => {
                setName(text);
                setError('');
              }}
            />

            <Text style={styles.label}>Số điện thoại liên hệ (Có thể bỏ qua):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ví dụ: 0912345678"
              placeholderTextColor={COLORS.textLight}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={(text) => setPhone(text.replace(/\s+/g, ''))}
            />

            <Text style={styles.label}>Địa chỉ / Số sạp hàng (Có thể bỏ qua):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ví dụ: Sạp 12, Chợ Đầu Mối"
              placeholderTextColor={COLORS.textLight}
              value={address}
              onChangeText={setAddress}
            />

            <Text style={styles.label}>Ghi chú thói quen mua hàng (Có thể bỏ qua):</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Ví dụ: Chỉ lấy sườn non buổi sáng, thanh toán cuối tuần"
              placeholderTextColor={COLORS.textLight}
              multiline={true}
              numberOfLines={3}
              value={note}
              onChangeText={setNote}
            />

            {/* Tùy chọn làm tròn số kg 1 chữ số thập phân khi xuất Portal cho riêng khách này */}
            <TouchableOpacity
              style={[styles.optionToggleRow, roundQty1Decimal && styles.optionToggleRowActive]}
              onPress={() => setRoundQty1Decimal((prev) => !prev)}
              activeOpacity={0.75}
            >
              <View style={[styles.optionCheckbox, roundQty1Decimal && styles.optionCheckboxActive]}>
                {roundQty1Decimal && <Text style={styles.optionCheckboxTick}>✓</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionToggleTitle}>
                  Làm tròn SL 1 số lẻ khi xuất Portal (VD: 3.57 → 3.6)
                </Text>
                <Text style={styles.optionToggleDesc}>
                  Chỉ áp dụng khi xem & xuất ảnh/Excel trên Portal của riêng khách này; tự động tính lại Thành tiền theo số kg đã làm tròn.
                </Text>
              </View>
            </TouchableOpacity>

            {/* Tùy chọn cộng thêm 5% trên (Tổng tiền hàng - Trả hàng) cho riêng khách này */}
            <TouchableOpacity
              style={[styles.optionToggleRow, addExtra5Percent && styles.optionToggleRowActive]}
              onPress={() => setAddExtra5Percent((prev) => !prev)}
              activeOpacity={0.75}
            >
              <View style={[styles.optionCheckbox, addExtra5Percent && styles.optionCheckboxActive]}>
                {addExtra5Percent && <Text style={styles.optionCheckboxTick}>✓</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionToggleTitle}>
                  Tính thêm 5% tổng công nợ hàng tháng
                </Text>
                <Text style={styles.optionToggleDesc}>
                  Cộng thêm 5% trên (Tổng tiền hàng - Tiền hàng trả về) rồi mới trừ Đã thanh toán trên Portal & Xuất nợ của riêng khách này.
                </Text>
              </View>
            </TouchableOpacity>

            {/* Tùy chọn theo dõi ký nhận đơn hàng cho riêng khách hàng / nhà hàng này */}
            <TouchableOpacity
              style={[styles.optionToggleRow, requireSignature && styles.optionToggleRowActive]}
              onPress={() => setRequireSignature((prev) => !prev)}
              activeOpacity={0.75}
            >
              <View style={[styles.optionCheckbox, requireSignature && styles.optionCheckboxActive]}>
                {requireSignature && <Text style={styles.optionCheckboxTick}>✓</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionToggleTitle}>
                  Theo dõi ký nhận đơn hàng
                </Text>
                <Text style={styles.optionToggleDesc}>
                  Bật kiểm tra chữ ký nhận hàng khi duyệt đơn & tự động hiện cảnh báo trong Trung tâm Thông báo nếu có đơn chưa ký nhận.
                </Text>
              </View>
            </TouchableOpacity>

            {/* Tùy chọn tự động trừ đúng số tiền của 1 đơn nợ cũ gần nhất thuộc ngày trước khi thêm đơn mới */}
            <TouchableOpacity
              style={[styles.optionToggleRow, autoDeductPreviousOrder && styles.optionToggleRowActive]}
              onPress={() => setAutoDeductPreviousOrder((prev) => !prev)}
              activeOpacity={0.75}
            >
              <View style={[styles.optionCheckbox, autoDeductPreviousOrder && styles.optionCheckboxActive]}>
                {autoDeductPreviousOrder && <Text style={styles.optionCheckboxTick}>✓</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionToggleTitle}>
                  Tự động trừ đơn cũ khi thêm đơn mới
                </Text>
                <Text style={styles.optionToggleDesc}>
                  Dành cho khách cộng dồn đơn cũ vào hóa đơn hôm sau: khi tạo đơn mới sẽ tự tạo phiếu trừ tổng tiền toàn bộ các đơn của ngày gần nhất trước đó (không trừ đơn cùng ngày).
                </Text>
              </View>
            </TouchableOpacity>
          </ScrollView>

          {/* Các nút hành động to bản dưới chân modal */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.button, styles.submitButton]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.submitButtonText}>CẬP NHẬT</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, styles.cancelButton]}
              onPress={() => setVisible(false)}
              disabled={loading}
            >
              <Text style={styles.cancelButtonText}>HỦY BỎ</Text>
            </TouchableOpacity>
          </View>
      </View>
    </SmoothModal>
  );
});

export default EditCustomerModal;

const styles = StyleSheet.create({
  centeredView: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  modalView: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20, // Giảm padding từ 24 xuống 20
    maxHeight: '90%',
  },
  modalTitle: {
    fontSize: 19, // Giảm cỡ chữ tiêu đề từ title (22) xuống 19
    fontWeight: FONTS.weightBold,
    color: COLORS.text,
    textAlign: 'center',
    marginBottom: 15, // Giảm margin-bottom từ 20 xuống 15
  },
  errorText: {
    color: COLORS.dangerDark,
    backgroundColor: COLORS.dangerLight,
    padding: 10,
    borderRadius: 8,
    fontSize: FONTS.body,
    fontWeight: '600',
    marginBottom: 15,
  },
  formScroll: {
    marginBottom: 10,
  },
  label: {
    fontSize: 14, // Giảm cỡ chữ nhãn từ subtitle (18) xuống 14
    fontWeight: FONTS.weightBold,
    color: COLORS.text,
    marginBottom: 6, // Giảm margin-bottom từ 8 xuống 6
  },
  input: {
    backgroundColor: COLORS.inputBg,
    height: 44, // Giảm chiều cao từ 56 xuống 44
    borderRadius: 10,
    paddingHorizontal: 16,
    fontSize: 14, // Giảm cỡ chữ nhập liệu từ body (16) xuống 14
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12, // Giảm margin-bottom từ 16 xuống 12
  },
  textArea: {
    height: 68, // Giảm chiều cao từ 90 xuống 68
    paddingTop: 12,
    textAlignVertical: 'top', // Dành cho Android
  },
  optionToggleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  optionToggleRowActive: {
    borderColor: COLORS.primary,
    backgroundColor: '#EFF6FF',
  },
  optionCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  optionCheckboxActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
  },
  optionCheckboxTick: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  optionToggleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text,
  },
  optionToggleDesc: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  buttonContainer: {
    flexDirection: 'row', // Chuyển thành row hiển thị nằm ngang cùng hàng
    gap: 10, // Khoảng cách giữa các nút
    marginTop: 12,
  },
  button: {
    flex: 1, // Chia sẻ đều không gian ngang
    height: 46, // Giảm chiều cao từ 58 xuống 46
    borderRadius: 10, // Bo nhẹ góc nút
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: COLORS.inputBg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 15, // Giảm cỡ chữ nút Hủy từ subtitle (18) xuống 15
    fontWeight: 'bold',
  },
  submitButton: {
    backgroundColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 15, // Giảm cỡ chữ nút Lưu từ subtitle (18) xuống 15
    fontWeight: 'bold',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
});
