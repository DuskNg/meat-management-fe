// meat-management-fe/src/utils/cleanNote.js

/**
 * Lọc sạch các tag kỹ thuật hệ thống (offset IDs, autoDeduct tags, paymentId...) khỏi ghi chú để người dùng
 * chỉ thấy thông tin nghiệp vụ đẹp mắt, ngắn gọn và trực quan.
 * Ví dụ:
 * "[Chuyển thẳng NCC: Đăng] [offsetSupplierPaymentId:3bc3...] [offsetPairId:5ca2...]"
 * ➔ "[Chuyển thẳng NCC: Đăng]"
 * "Tự động trừ đơn cũ ngày 24/12/2026 [autoDeductDate:24/12/2026] [autoDeductTxId:2756...]"
 * ➔ "Tự động trừ đơn cũ ngày 24/12/2026"
 */
export const cleanDisplayNote = (note) => {
  if (!note || typeof note !== 'string') return '';
  return note
    .replace(/\[offset[a-zA-Z0-9_-]*\s*:\s*[^\]]+\]/gi, '')
    .replace(/\[offsetSupplierPaymentId:[a-f0-9\-]+\]/gi, '')
    .replace(/\[offsetPaymentId:[a-f0-9\-]+\]/gi, '')
    .replace(/\[offsetPairId:[a-f0-9\-]+\]/gi, '')
    .replace(/\[autoDeduct[a-zA-Z0-9_-]*\s*:\s*[^\]]+\]/gi, '')
    .replace(/\[paymentId\s*:\s*[^\]]+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Tách tiền tố "[Chuyển thẳng NCC: ...]" khỏi ghi chú thanh toán đã làm sạch
 * để nhận diện chính xác mẫu "Thanh toán nợ ngày DD/MM/YYYY" / "Thu nợ gộp nhóm [...]"
 * nhưng vẫn giữ lại nhãn NCC để hiển thị trên thẻ gom đợt.
 */
export const stripDirectSupplierPrefix = (note) => {
  const cleaned = cleanDisplayNote(note);
  const match = cleaned.match(/^(\[Chuyển thẳng NCC:[^\]]+\])\s*(.*)$/i);
  if (match) {
    return {
      supplierPrefix: match[1].trim(),
      coreNote: (match[2] || '').trim(),
    };
  }
  return {
    supplierPrefix: '',
    coreNote: cleaned,
  };
};

export default cleanDisplayNote;

