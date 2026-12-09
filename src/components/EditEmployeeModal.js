// meat-management-fe/src/components/EditEmployeeModal.js
import React, { useState, forwardRef, useImperativeHandle } from 'react';
import MoneyInput from './MoneyInput';
import DatePickerInput from './DatePickerInput';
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
import { COLORS, FONTS } from '../theme';
import SmoothModal from './SmoothModal';
import { showGlobalToast } from '../store/toastStore';

// Chuyển ISO / Date string sang "DD/MM/YYYY" cho DatePickerInput
const toDisplayDate = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

// Chuyển "DD/MM/YYYY" sang "YYYY-MM-DD" cho API
const toISODate = (displayStr) => {
  if (!displayStr) return null;
  const parts = displayStr.split('/');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return displayStr;
};

// Modal chỉnh sửa thông tin nhân viên
const EditEmployeeModal = forwardRef(({ onRefresh }, ref) => {
  const [visible, setVisible] = useState(false);
  const [employeeId, setEmployeeId] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [role, setRole] = useState('');
  const [salaryVND, setSalaryVND] = useState(0);
  const [startDate, setStartDate] = useState('');
  const [isCycleSalary, setIsCycleSalary] = useState(false);
  const [salaryCycleDaysText, setSalaryCycleDaysText] = useState('10');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useImperativeHandle(ref, () => ({
    open: (emp) => {
      if (!emp) return;
      setEmployeeId(emp.id);
      setName(emp.name || '');
      setPhone(emp.phone || '');
      setAddress(emp.address || '');
      setRole(emp.role || '');
      setSalaryVND(emp.baseSalary || 0);
      setStartDate(emp.startDate ? toDisplayDate(emp.startDate) : '');
      const cycleNum = Number(emp.salaryCycleDays || 0);
      setIsCycleSalary(cycleNum > 0);
      setSalaryCycleDaysText(cycleNum > 0 ? String(cycleNum) : '10');
      setError('');
      setVisible(true);
    },
    close: () => {
      setVisible(false);
    },
  }));

  const formatNumberString = (value) => {
    const cleanValue = value.replace(/[^0-9]/g, '');
    if (cleanValue === '') return '';
    return new Intl.NumberFormat('vi-VN').format(parseInt(cleanValue, 10));
  };

  const parseNumberString = (formattedValue) => {
    const cleanValue = formattedValue.replace(/[^0-9]/g, '');
    return cleanValue ? parseInt(cleanValue, 10) : 0;
  };

  // Xác nhận lưu thông tin thay đổi
  const handleSubmit = async () => {
    if (loading) return;
    if (!name || name.trim() === '') {
      setError('Tên nhân viên là bắt buộc.');
      return;
    }
    if (!salaryVND || salaryVND <= 0) {
      setError('Lương tháng cơ bản là bắt buộc.');
      return;
    }
    const salaryVal = salaryVND;
    if (salaryVal < 0) {
      setError('Mức lương không hợp lệ.');
      return;
    }

    let parsedCycleDays = null;
    if (isCycleSalary) {
      const cNum = parseInt(salaryCycleDaysText, 10);
      if (!cNum || cNum < 1 || cNum > 31) {
        setError('Chu kỳ trả lương phải từ 1 đến 31 ngày (ví dụ: 10).');
        return;
      }
      parsedCycleDays = cNum;
    }

    setError('');
    setLoading(true);
    try {
      const response = await api.put(`/employees/${employeeId}`, {
        name: name.trim(),
        phone: phone.replace(/\s+/g, '') || null,
        address: address.trim() || null,
        role: role.trim() || null,
        baseSalary: salaryVal,
        startDate: startDate ? toISODate(startDate) : null,
        salaryCycleDays: parsedCycleDays,
      });

      if (response.data.success) {
        showGlobalToast('Cập nhật thông tin nhân viên thành công!', 'success');
        setVisible(false);
        if (onRefresh) onRefresh();
      } else {
        setError(response.data.message || 'Lỗi cập nhật nhân viên.');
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
        <Text style={styles.modalTitle}>✏️ CẬP NHẬT THÔNG TIN NHÂN VIÊN</Text>

        {error ? <Text style={styles.errorText}>⚠️ {error}</Text> : null}

        <ScrollView style={styles.formScroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Tên nhân viên (Bắt buộc):</Text>
          <TextInput
            style={styles.input}
            placeholder="Ví dụ: Nguyễn Văn A"
            placeholderTextColor={COLORS.textLight}
            value={name}
            onChangeText={(text) => {
              setName(text);
              setError('');
            }}
          />

          <Text style={styles.label}>Lương tháng cơ bản (Bắt buộc, VND):</Text>
          <MoneyInput
            style={styles.salaryInputContainer}
            inputStyle={styles.salaryInput}
            value={salaryVND}
            onChangeValue={(val) => {
              setSalaryVND(val);
              setError('');
            }}
            placeholder="Ví dụ: 9.000"
          />

          <Text style={styles.label}>Ngày bắt đầu vào làm (Dương lịch):</Text>
          <View style={{ marginBottom: 6 }}>
            <DatePickerInput
              value={startDate}
              onChange={(val) => setStartDate(val)}
              allowFuture={true}
              dense={true}
            />
          </View>
          <Text style={styles.helperText}>
            💡 Mẹo: Nếu vừa trả lương Âm lịch, hãy chọn ngày hôm sau ngày vừa trả để hệ thống tự động tính số ngày công lẻ cho chu kỳ Dương lịch này!
          </Text>

          <Text style={styles.label}>Chu kỳ trả lương:</Text>
          <View style={styles.cycleRow}>
            <TouchableOpacity
              style={[styles.cycleChip, !isCycleSalary && styles.cycleChipActive]}
              onPress={() => setIsCycleSalary(false)}
              activeOpacity={0.75}
            >
              <Text style={[styles.cycleChipText, !isCycleSalary && styles.cycleChipTextActive]}>
                Theo tháng
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.cycleChip, isCycleSalary && styles.cycleChipActive]}
              onPress={() => {
                setIsCycleSalary(true);
                if (!salaryCycleDaysText) setSalaryCycleDaysText('10');
              }}
              activeOpacity={0.75}
            >
              <Text style={[styles.cycleChipText, isCycleSalary && styles.cycleChipTextActive]}>
                Định kỳ theo ngày
              </Text>
            </TouchableOpacity>
          </View>
          {isCycleSalary && (
            <View style={styles.cycleDaysInputRow}>
              <Text style={styles.cycleDaysPrefix}>Cứ mỗi</Text>
              <TextInput
                style={styles.cycleDaysInput}
                keyboardType="number-pad"
                value={salaryCycleDaysText}
                onChangeText={(t) => setSalaryCycleDaysText(t.replace(/[^0-9]/g, '').slice(0, 2))}
                placeholder="10"
                placeholderTextColor={COLORS.textLight}
              />
              <Text style={styles.cycleDaysSuffix}>ngày báo đến kỳ lương 1 lần</Text>
            </View>
          )}

          <Text style={styles.label}>Số điện thoại (Có thể bỏ qua):</Text>
          <TextInput
            style={styles.input}
            placeholder="Ví dụ: 0987654321"
            placeholderTextColor={COLORS.textLight}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={(text) => setPhone(text.replace(/\s+/g, ''))}
          />

          <Text style={styles.label}>Vai trò/Công việc (Có thể bỏ qua):</Text>
          <TextInput
            style={styles.input}
            placeholder="Ví dụ: Giao hàng, Lọc thịt, Bán sạp"
            placeholderTextColor={COLORS.textLight}
            value={role}
            onChangeText={setRole}
          />

          <Text style={styles.label}>Địa chỉ nhà ở (Có thể bỏ qua):</Text>
          <TextInput
            style={styles.input}
            placeholder="Ví dụ: 123 Hùng Vương, Quận 5"
            placeholderTextColor={COLORS.textLight}
            value={address}
            onChangeText={setAddress}
          />
        </ScrollView>

        <View style={styles.buttonContainer}>
          <TouchableOpacity
            style={[styles.button, styles.submitButton]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.submitButtonText}>LƯU THAY ĐỔI</Text>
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

export default EditEmployeeModal;

const styles = StyleSheet.create({
  modalView: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: FONTS.weightBold,
    color: COLORS.text,
    textAlign: 'center',
    marginBottom: 15,
  },
  errorText: {
    color: COLORS.dangerDark,
    backgroundColor: COLORS.dangerLight,
    padding: 10,
    borderRadius: 8,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 15,
  },
  formScroll: {
    marginBottom: 10,
  },
  label: {
    fontSize: 14,
    fontWeight: FONTS.weightBold,
    color: COLORS.text,
    marginBottom: 6,
  },
  input: {
    backgroundColor: COLORS.inputBg,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 16,
    fontSize: 14,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  salaryInput: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  helperText: {
    fontSize: 12,
    color: '#0284C7',
    backgroundColor: '#F0F9FF',
    padding: 8,
    borderRadius: 8,
    marginBottom: 12,
    lineHeight: 16,
  },
  buttonContainer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  button: {
    flex: 1,
    height: 46,
    borderRadius: 10,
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
    fontSize: 15,
    fontWeight: 'bold',
  },
  submitButton: {
    backgroundColor: COLORS.primary,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  cycleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  cycleChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  cycleChipActive: {
    borderColor: COLORS.primary,
    backgroundColor: '#EFF6FF',
  },
  cycleChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  cycleChipTextActive: {
    color: COLORS.primary,
  },
  cycleDaysInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  cycleDaysPrefix: {
    fontSize: 13,
    color: '#92400E',
    fontWeight: '600',
  },
  cycleDaysInput: {
    width: 48,
    textAlign: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 8,
    paddingVertical: 4,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#92400E',
  },
  cycleDaysSuffix: {
    flex: 1,
    fontSize: 12.5,
    color: '#92400E',
  },
});
