// meat-management-fe/src/utils/portalInvoiceCanvas.js
// Module dùng chung duy nhất để chuẩn hóa bảng kê & vẽ ảnh công nợ sắc nét chuẩn Portal (dùng cho Portal, Xuất nợ 1 khách và Xuất nợ hàng loạt)
import { cleanDisplayNote } from './cleanNote';
import { getLunarDateString } from './lunarCalendar';

const formatCurrency = (val) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
    .format(val || 0)
    .replace('₫', 'đ');

// Helper chuyển chuỗi DD/MM/YYYY thành Date object
const parseDDMMYYYY = (str, isEndOfDay = false) => {
  if (!str) return null;
  const parts = str.split('/');
  if (parts.length !== 3) return null;
  const [d, m, y] = parts.map(Number);
  if (isNaN(d) || isNaN(m) || isNaN(y)) return null;
  if (isEndOfDay) {
    return new Date(y, m - 1, d, 23, 59, 59, 999);
  }
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};


// Helper kiểm tra giao dịch trả lại hàng
const isReturnPayment = (pm) => {
  const note = (pm?.note || '').toLowerCase();
  return (
    // Tiền tố chuẩn do hệ thống gắn khi duyệt bài nộp trả/nhập hàng (đồng bộ với backend)
    note.includes('[trả]') ||
    note.includes('[nhập]') ||
    note.includes('[nhập hàng]') ||
    note.includes('trả hàng') ||
    note.includes('trả lại') ||
    note.includes('hoàn hàng')
  );
};

// Helper phân tích danh sách các món thịt trả lại từ ghi chú
const parseReturnItems = (note, defaultAmount) => {
  if (!note) return [{ type: 'RETURN', name: 'TRẢ HÀNG', quantity: null, price: null, amount: defaultAmount }];

  const isNoteLevelImport = /\[nhập\]|\b(nhập hàng|nhập thịt|nhập kho|nhập lô|mua thịt|mua hàng|nhap hang|nhap thit)\b/i.test(note || '');

  // Loại bỏ các tag hệ thống và tiền tố
  let text = note
    .replace(/[-–—:\s]*\[[^\]]*(?:dọn dẹp|cloudinary|không xem được|ảnh\/video|đã xóa)[^\]]*\]/gi, '')
    .replace(/\[Trả lại hàng\]|\[Trả hàng nhanh\]|\[Trả hàng\]|\[Nhập hàng\]|\[NHẬP\]|\[TRẢ\]/gi, '')
    .trim();
  text = text.replace(/^(?:Trả hàng nhanh|Trả lại hàng|Trả hàng|Nhập hàng)\s*[:-]?\s*/gi, '').trim();
  if (!text) {
    return [{
      type: 'RETURN',
      name: isNoteLevelImport ? 'NHẬP HÀNG' : 'TRẢ HÀNG',
      quantity: null,
      price: null,
      amount: defaultAmount,
    }];
  }

  // Hàm phụ chuẩn hóa tên món và gắn tiền tố tương ứng NHẬP: hoặc TRẢ:
  const formatReturnItemName = (rawName, isPartImport) => {
    let clean = (rawName || '').trim();
    // 1. Xóa số tiền nằm trong ngoặc đơn: ví dụ (1.288.000), (986.400 Đ) và phần "x đơn giá" (ví dụ: x 180, x 255)
    clean = clean.replace(/\(\s*[\d.,]+\s*[đ₫kKVND]?\s*\)/gi, ' ').trim();
    clean = clean.replace(/\s*[xX×*]\s*[\d.,]+\s*(?:k|đ|₫|vnd)?\b/gi, ' ').trim();
    // 2. Xóa các tiền tố trả hàng / nhập hàng
    clean = clean.replace(/^(TRẢ HÀNG NHANH|TRẢ LẠI HÀNG|TRẢ HÀNG|TRẢ LẠI|TRẢ|NHẬP HÀNG|NHẬP THỊT|NHẬP)\s*[:-]?\s*/gi, ' ').trim();
    // 3. Xóa các hậu tố nhập hàng hoặc số lượng lặp lại ở đuôi: ví dụ "- - NHẬP HÀNG", "- NHẬP TÁI 240", "- 6.57KG GẦU BÒ"
    clean = clean.replace(/[-–—:]*\s*(?:NHẬP HÀNG|NHẬP THỊT|NHẬP TÁI(?:\s*\d+)?|NHẬP GẦU(?:\s*\d+)?|NHẬP\s+[a-zA-ZÀ-ỹ]+(?:\s*\d+)?)\s*$/gi, ' ').trim();
    clean = clean.replace(/[-–—:]*\s*\d+(?:[.,]\d+)?\s*(?:kg|kilo)?\s+[a-zA-ZÀ-ỹ\s()]+\s*$/gi, ' ').trim();
    // 4. Xóa dấu gạch nối hoặc khoảng trắng thừa ở đầu/cuối
    clean = clean.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim().toUpperCase();

    if (isPartImport || isNoteLevelImport) {
      return clean ? `NHẬP: ${clean}` : 'NHẬP HÀNG';
    }
    return clean ? `TRẢ: ${clean}` : 'TRẢ HÀNG';
  };

  // Tách nhiều món nếu phân tách bởi dấu phẩy
  const parts = text.split(/,\s*(?=[a-zA-Z\d\u00C0-\u1EF9])/);
  const results = [];

  for (let part of parts) {
    part = part.trim();
    if (!part) continue;

    const isPartImport = /\b(nhập hàng|nhập thịt|nhập tái|nhập gầu|nhập kho|nhập lô|mua thịt|mua hàng|nhap hang|nhap thit|nhap)\b/i.test(part) || isNoteLevelImport;

    // 1. Kiểm tra định dạng cũ: <số lượng><đơn vị> <tên thịt> (<thành tiền>)
    // Ví dụ: '2.61kg Tái (bò) (626.400 đ)' hoặc '6.44kg gầu bò (1.288.000) - - NHẬP HÀNG'
    const oldFormatRegex = /^(\d+(?:[.,]\d+)?)\s*(?:kg|kilo)?\s+(.+?)(?:\s*\(\s*([\d.,]+)[\s\u00a0]*[đ₫VND]?\s*\))?(?:\s*[-–—:]\s*(.*))?$/i;
    const oldMatch = part.match(oldFormatRegex);
    if (oldMatch) {
      const tokenAfter = oldMatch[2].trim();
      const startsWithNumber = /^\d+/.test(tokenAfter);
      if (!startsWithNumber) {
        const qty = parseFloat(oldMatch[1].replace(',', '.'));
        let rawProdName = oldMatch[2].trim();
        const amtStr = oldMatch[3] ? oldMatch[3].replace(/\./g, '').replace(/,/g, '') : null;
        let amt = amtStr ? parseFloat(amtStr) : 0;
        if (!amt) {
          const innerParen = part.match(/\(\s*([\d.,]+)[\s\u00a0]*[đ₫kKVND]?\s*\)/i);
          if (innerParen) amt = parseFloat(innerParen[1].replace(/\./g, '').replace(/,/g, ''));
        }
        if (!amt && parts.length === 1) amt = defaultAmount;
        const price = (qty && qty > 0 && amt > 0) ? Math.round(amt / qty) : null;
        results.push({
          type: 'RETURN',
          name: formatReturnItemName(rawProdName, isPartImport),
          quantity: !isNaN(qty) ? qty : null,
          price: price,
          amount: amt,
        });
        continue;
      }
    }

    // 2. Kiểm tra định dạng nhập nhanh: <tên thịt> <đơn giá> <số lượng>[kg][(ghi chú)]
    // Ví dụ: 'gầu 210 13.87kg', 'gầu 210 13.87(C)', 'gầu 210 7.42', 'lạm 145 6.69kg'
    let amtFromParen = null;
    const parenAmtMatch = part.match(/\(\s*([\d.,]+)[\s\u00a0]*[đ₫VND]?\s*\)\s*$/i);
    if (parenAmtMatch) {
      amtFromParen = parseFloat(parenAmtMatch[1].replace(/\./g, '').replace(/,/g, ''));
      part = part.slice(0, part.lastIndexOf(parenAmtMatch[0])).trim();
    }

    const quickMatch = part.match(/^([a-zA-ZÀ-ỹ\s()+-]+?)\s+(\d+(?:[.,]\d+)?\s*[kK]?)\s+([\d]+(?:[.,]\d+)?)\s*(?:kg|kilo)?\s*(\([a-zA-Z0-9\s]+\))?$/i);
    if (quickMatch) {
      let rawProdName = quickMatch[1].trim();
      const extraNote = quickMatch[4] ? ` ${quickMatch[4].trim()}` : '';
      if (extraNote) rawProdName += extraNote;

      const num1Str = quickMatch[2].trim().toLowerCase().replace('k', '');
      const num2Str = quickMatch[3].trim().replace(',', '.');

      let num1 = parseFloat(num1Str.replace(',', '.'));
      let num2 = parseFloat(num2Str);

      let price = null;
      let qty = null;

      if (num1 >= 50 && num2 < 50) {
        price = num1 < 1000 ? num1 * 1000 : num1;
        qty = num2;
      } else if (num2 >= 50 && num1 < 50) {
        price = num2 < 1000 ? num2 * 1000 : num2;
        qty = num1;
      } else {
        if (num1 >= 50) {
          price = num1 < 1000 ? num1 * 1000 : num1;
          qty = num2;
        } else {
          qty = num1;
          price = num2 < 1000 ? num2 * 1000 : num2;
        }
      }

      let amt = amtFromParen;
      if (!amt && qty && price) {
        amt = Math.round(qty * price);
      }
      if (!amt && parts.length === 1 && defaultAmount) {
        amt = defaultAmount;
      }

      results.push({
        type: 'RETURN',
        name: formatReturnItemName(rawProdName, isPartImport),
        quantity: qty,
        price: price,
        amount: amt || 0,
      });
      continue;
    }

    // 3. Nếu chỉ có <tên thịt> <số lượng>kg (không có đơn giá ghi trong ghi chú)
    const nameQtyMatch = part.match(/^([a-zA-ZÀ-ỹ\s()+-]+?)\s+(\d+(?:[.,]\d+)?)\s*(?:kg|kilo)\s*(\([a-zA-Z0-9\s]+\))?$/i);
    if (nameQtyMatch) {
      let rawProdName = nameQtyMatch[1].trim();
      if (nameQtyMatch[3]) rawProdName += ` ${nameQtyMatch[3].trim()}`;
      const qty = parseFloat(nameQtyMatch[2].replace(',', '.'));
      let amt = amtFromParen;
      if (!amt) {
        const innerParen = part.match(/\(\s*([\d.,]+)[\s\u00a0]*[đ₫kKVND]?\s*\)/i);
        if (innerParen) amt = parseFloat(innerParen[1].replace(/\./g, '').replace(/,/g, ''));
      }
      if (!amt && parts.length === 1) amt = defaultAmount;
      const price = (qty && qty > 0 && amt > 0) ? Math.round(amt / qty) : null;
      results.push({
        type: 'RETURN',
        name: formatReturnItemName(rawProdName, isPartImport),
        quantity: !isNaN(qty) ? qty : null,
        price: price,
        amount: amt || 0,
      });
      continue;
    }

    // 4. Fallback không tách được số: Giữ tên gốc
    results.push({
      type: 'RETURN',
      name: formatReturnItemName(part, isPartImport),
      quantity: null,
      price: null,
      amount: parts.length === 1 ? defaultAmount : 0,
    });
  }

  return results.length > 0 ? results : [{
    type: 'RETURN',
    name: isNoteLevelImport ? 'NHẬP HÀNG' : 'TRẢ HÀNG',
    quantity: null,
    price: null,
    amount: defaultAmount,
  }];
};

// Helper xác định ngày hiệu lực và tên hiển thị cho khoản thanh toán dựa vào tháng nợ mục tiêu
const getEffectivePaymentInfo = (pm) => {
  const trimNote = (pm.note || '').trim();
  const monthMatch = trimNote.match(/^Thanh toán nợ Tháng (\d{2})\/(\d{4})/i) ||
    trimNote.match(/Thanh toán (?:nợ|hóa đơn) [Tt]háng (\d{2})\/(\d{4})/i);

  // Trích xuất ngày thanh toán thực tế nếu có trong ngoặc (ví dụ: "(ngày 06/09/2026)")
  const actualDateMatch = trimNote.match(/\(ngày\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\)/i);
  const rawDate = new Date(pm.paidAt);
  let actualPayDate = rawDate;
  if (actualDateMatch) {
    const aDay = parseInt(actualDateMatch[1], 10);
    const aMonth = parseInt(actualDateMatch[2], 10);
    const aYear = actualDateMatch[3] ? parseInt(actualDateMatch[3], 10) : rawDate.getFullYear();
    actualPayDate = new Date(aYear, aMonth - 1, aDay, 12, 0, 0);
  }

  if (monthMatch) {
    const targetM = parseInt(monthMatch[1], 10);
    const targetY = parseInt(monthMatch[2], 10);

    const actualM = actualPayDate.getMonth() + 1;
    const actualY = actualPayDate.getFullYear();

    // CHỈ đưa về ngày cuối cùng của tháng mục tiêu khi đây là khoản trả nợ cho THÁNG CŨ
    // Ví dụ: Trả nợ tháng 8 vào ngày 07/09 -> đưa về 31/08
    if (targetY < actualY || (targetY === actualY && targetM < actualM)) {
      const effectiveDate = new Date(targetY, targetM, 0, 23, 59, 59, 999);
      const dDay = String(actualPayDate.getDate()).padStart(2, '0');
      const dMonth = String(actualPayDate.getMonth() + 1).padStart(2, '0');
      return {
        effectiveDate,
        displayName: `THANH TOÁN (ngày ${dDay}/${dMonth})`,
      };
    }

    // Nếu thanh toán cho chính tháng hiện tại (ví dụ: trả nợ tháng 9 vào ngày 06/09)
    // -> Giữ nguyên ngày thực tế thanh toán (06/09), tuyệt đối KHÔNG đẩy về 30/09!
    return {
      effectiveDate: actualPayDate,
      displayName: 'THANH TOÁN',
    };
  }

  const dateMatch = trimNote.match(/^Thanh toán nợ ngày (\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  if (dateMatch) {
    const dd = parseInt(dateMatch[1], 10);
    const mm = parseInt(dateMatch[2], 10);
    const yyyy = parseInt(dateMatch[3], 10);
    const effectiveDate = new Date(yyyy, mm - 1, dd, 12, 0, 0);
    return { effectiveDate, displayName: 'THANH TOÁN' };
  }

  return { effectiveDate: rawDate, displayName: 'THANH TOÁN' };
};

// ─── THỨ TỰ NHÀ HÀNG & MÀU NỀN PHÂN BIỆT TỪNG QUÁN ───
const PREFERRED_RESTAURANT_ORDER = [
  '373 kim mã',
  '126 nguyễn khánh toàn',
  'trường hoàng',
  'cuốn an khánh',
  'giảng võ',
  'cuốn láng hạ',
  '52 trần thái tông',
  '236 xã đàn',
  '268 khương đình',
];

// Bảng màu nền nhạt (pastel) sang trọng để phân biệt từng nhà hàng
const RESTAURANT_PASTEL_COLORS = [
  '#FFFFFF', // 0: Trắng tinh tế (373 Kim Mã)
  '#EFF6FF', // 1: Xanh dương nhạt (126 Nguyễn Khánh Toàn)
  '#F0FDF4', // 2: Xanh lục bạc hà nhạt (Trường Hoàng)
  '#FFFBEB', // 3: Vàng kem nhạt (Cuốn An Khánh)
  '#F5F3FF', // 4: Tím oải hương nhạt (Giảng Võ)
  '#ECFEFF', // 5: Xanh ngọc biển nhạt (Cuốn Láng Hạ)
  '#FEF2F2', // 6: Hồng phấn cực nhạt (52 Trần Thái Tông)
  '#F0FDFA', // 7: Xanh mòng két nhạt (236 Xã Đàn)
  '#FAF5FF', // 8: Tím phấn nhạt (268 Khương Đình)
  '#FFF7ED', // 9: Cam sữa nhạt
];

// Chuẩn hóa tên quán để so khớp không dấu, không phân biệt hoa thường
const normalizeRestaurantName = (str) => {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
};

// Lấy thứ hạng ưu tiên của nhà hàng
const getRestaurantRank = (customerName, branchList = []) => {
  if (!customerName) return 9999;
  const norm = normalizeRestaurantName(customerName);

  // 1. Kiểm tra danh sách thứ tự ưu tiên của chuỗi
  for (let i = 0; i < PREFERRED_RESTAURANT_ORDER.length; i++) {
    const target = normalizeRestaurantName(PREFERRED_RESTAURANT_ORDER[i]);
    if (norm.includes(target) || target.includes(norm)) {
      return i;
    }
  }

  // 2. Kiểm tra danh sách chi nhánh truyền vào từ link nhóm
  if (Array.isArray(branchList) && branchList.length > 0) {
    for (let i = 0; i < branchList.length; i++) {
      const bName = normalizeRestaurantName(branchList[i]?.name || branchList[i]);
      if (bName && (norm.includes(bName) || bName.includes(norm))) {
        return 100 + i;
      }
    }
  }

  return 1000;
};

// Lấy màu nền pastel cố định cho từng quán
const getRestaurantColor = (customerName, branchList = []) => {
  if (!customerName) return '#FFFFFF';
  const rank = getRestaurantRank(customerName, branchList);
  return RESTAURANT_PASTEL_COLORS[Math.abs(rank) % RESTAURANT_PASTEL_COLORS.length];
};

// Helper gom danh sách chuỗi thành định dạng tiếng Việt: "A, B và C"
const formatJoinList = (items = []) => {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} và ${items[items.length - 1]}`;
};

// Helper định dạng rút gọn số tiền đợt trả (ví dụ: 280.000.000 -> "280tr")
const formatBatchAmount = (amt) => {
  if (!amt || isNaN(amt)) return '';
  const num = Number(amt);
  if (num >= 1000000) {
    const millions = num / 1000000;
    const formatted = Number.isInteger(millions)
      ? `${millions}tr`
      : `${millions.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}tr`;
    return formatted;
  }
  if (num >= 1000) {
    const thousands = num / 1000;
    const formatted = Number.isInteger(thousands)
      ? `${thousands}k`
      : `${thousands.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}k`;
    return formatted;
  }
  return formatCurrency(num);
};

// Helper kiểm tra dòng có phải là dòng tổng kết của ngày (TỔNG / ĐÃ TRẢ / CÒN LẠI) hay không
const isDaySummaryEntry = (e) => {
  return Boolean(e && (e.type === 'DAY_TOTAL' || e.type === 'DAY_PARTIAL_PAID' || e.type === 'DAY_PARTIAL_REMAINING'));
};

// Helper gom nhóm giao dịch và thanh toán theo từng ngày (Bảng kê chi tiết chuẩn hóa đơn)
const buildInvoiceRows = (
  transactions = [],
  payments = [],
  fromDateStr = '',
  toDateStr = '',
  sortOrder = 'desc',
  branchList = [],
  currentCustomerTotalDebt = null,
  roundQty1Decimal = false,
  addExtra5Percent = false
) => {
  const fromD = parseDDMMYYYY(fromDateStr, false);
  const toD = parseDDMMYYYY(toDateStr, true);

  // Tập khách hàng bật chế độ làm tròn số kg 1 chữ số thập phân khi xuất Portal (tính lại thành tiền)
  const roundCustomerIds = new Set(
    (branchList || []).filter((b) => b?.roundQty1Decimal && b?.id).map((b) => b.id)
  );
  const roundCustomerNames = new Set(
    (branchList || []).filter((b) => b?.roundQty1Decimal && b?.name).map((b) => b.name.trim().toLowerCase())
  );

  // 1. Chuẩn bị bản đồ ngày trên TOÀN BỘ lịch sử giao dịch (để tính FIFO xuyên tháng)
  const allDayMap = {};
  const todayObj = new Date();
  const todayKey = `${String(todayObj.getDate()).padStart(2, '0')}/${String(todayObj.getMonth() + 1).padStart(2, '0')}/${todayObj.getFullYear()}`;

  // Gom toàn bộ transactions vào từng ngày
  (transactions || []).forEach((tx) => {
    if (!tx.date) return;
    const d = new Date(tx.date);
    if (isNaN(d.getTime())) return;

    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const dateKey = `${dd}/${mm}/${yyyy}`;
    const displayDate = `${dd}/${mm}`;
    const displayLunarDate = getLunarDateString(d);
    const monthKey = `${mm}/${yyyy}`;
    const isToday = dateKey === todayKey;

    if (!allDayMap[dateKey]) {
      allDayMap[dateKey] = {
        date: tx.date,
        dateObj: d,
        dateKey,
        displayDate,
        isToday,
        displayLunarDate,
        monthKey,
        monthDisplay: `T${d.getMonth() + 1}`,
        monthFull: `T${d.getMonth() + 1}/${yyyy}`,
        entries: [],
        invoices: [],
        customerInvoicesMap: {}, // Phân loại ảnh hóa đơn theo từng cửa hàng: { [customerName]: Invoice[] }
        meatSum: 0,
        returnSum: 0,
      };
    }

    if (tx.invoices && tx.invoices.length > 0) {
      if (!allDayMap[dateKey].invoices) {
        allDayMap[dateKey].invoices = [];
      }
      if (!allDayMap[dateKey].customerInvoicesMap) {
        allDayMap[dateKey].customerInvoicesMap = {};
      }
      const cName = (tx.customerName || '').trim();

      tx.invoices.forEach((inv) => {
        const invId = inv.id || inv.imageUrl || inv.url;
        // Thêm vào danh sách toàn ngày (tránh trùng)
        if (!allDayMap[dateKey].invoices.some((x) => (x.id || x.imageUrl || x.url) === invId)) {
          allDayMap[dateKey].invoices.push(inv);
        }
        // Thêm vào danh sách riêng của quán đó
        if (cName) {
          if (!allDayMap[dateKey].customerInvoicesMap[cName]) {
            allDayMap[dateKey].customerInvoicesMap[cName] = [];
          }
          if (!allDayMap[dateKey].customerInvoicesMap[cName].some((x) => (x.id || x.imageUrl || x.url) === invId)) {
            allDayMap[dateKey].customerInvoicesMap[cName].push(inv);
          }
        }
      });
    }

    if (tx.items && tx.items.length > 0) {
      const shouldRoundTx =
        roundQty1Decimal ||
        (tx.customerId && roundCustomerIds.has(tx.customerId)) ||
        (tx.customerName && roundCustomerNames.has(tx.customerName.trim().toLowerCase()));

      const txTotalNum = tx.totalAmount != null ? Number(tx.totalAmount) : null;
      const rawItems = tx.items.map((item) => {
        const rawName = item.productName || item.product?.name || 'THỊT';
        const origAmt =
          item.amount != null
            ? Number(item.amount)
            : item.total != null
              ? Number(item.total)
              : Math.round(Number(item.quantity) * Number(item.price)) || 0;
        const isQuick =
          rawName === 'Tiền hàng' ||
          rawName.toLowerCase().startsWith('tiền') ||
          tx.note === 'Ghi nợ nhanh' ||
          (Number(item.quantity) === 1 && Number(item.price) === origAmt && rawName.toLowerCase().includes('tiền'));

        // Nếu khách hàng bật làm tròn 1 số lẻ: làm tròn kg (3.57 -> 3.6) và tính lại thành tiền = kg_làm_tròn * đơn giá
        if (!isQuick && shouldRoundTx && item.quantity != null && item.price != null) {
          const roundedQty = Math.round(Number(item.quantity) * 10) / 10;
          const recalculatedAmt = Math.round(roundedQty * Number(item.price));
          return { item, amt: recalculatedAmt, displayQty: roundedQty, isQuick };
        }

        return {
          item,
          amt: origAmt,
          displayQty: item.quantity != null ? Number(item.quantity) : null,
          isQuick,
        };
      });
      const itemsSum = rawItems.reduce((s, x) => s + x.amt, 0);
      // Nếu tổng các món lệch so với tx.totalAmount đã lưu trong DB (khi không bật làm tròn riêng), ưu tiên khớp tuyệt đối theo tx.totalAmount
      if (!shouldRoundTx && txTotalNum != null && !isNaN(txTotalNum) && Math.abs(itemsSum - txTotalNum) >= 1) {
        if (rawItems.length === 1) {
          rawItems[0].amt = txTotalNum;
        } else if (rawItems.length > 0) {
          rawItems[rawItems.length - 1].amt += txTotalNum - itemsSum;
        }
      }

      rawItems.forEach(({ item, amt, displayQty, isQuick }) => {
        allDayMap[dateKey].meatSum += amt;
        const rawName = item.productName || item.product?.name || 'THỊT';

        allDayMap[dateKey].entries.push({
          type: 'MEAT',
          isQuick,
          name: isQuick ? 'TIỀN HÀNG' : rawName.toUpperCase(),
          quantity: isQuick ? null : displayQty,
          unit: item.unit || item.product?.unit || 'kg',
          price: isQuick ? null : (item.price != null ? Number(item.price) : null),
          amount: amt,
          customerName: tx.customerName,
        });
      });
    } else {
      const amt = Number(tx.totalAmount) || 0;
      allDayMap[dateKey].meatSum += amt;
      const noteName = tx.note ? tx.note.toUpperCase() : 'GIAO HÀNG';
      const isQuick = noteName === 'TIỀN HÀNG' || noteName.startsWith('TIỀN') || tx.note === 'Ghi nợ nhanh';
      allDayMap[dateKey].entries.push({
        type: 'DELIVERY',
        isQuick,
        name: isQuick ? 'TIỀN HÀNG' : noteName,
        quantity: null,
        unit: 'kg',
        price: null,
        amount: amt,
        customerName: tx.customerName,
      });
    }
  });

  // 2. Gom các khoản trả hàng (RETURN) vào từng ngày, đồng thời tách riêng các khoản thanh toán tiền mặt/chuyển khoản
  const allCashPayments = [];

  (payments || []).forEach((pm) => {
    if (!pm.paidAt) return;
    const amt = Number(pm.amount) || 0;
    const isRet = isReturnPayment(pm);
    const { effectiveDate } = getEffectivePaymentInfo(pm);
    if (isNaN(effectiveDate.getTime())) return;

    if (isRet) {
      const dd = String(effectiveDate.getDate()).padStart(2, '0');
      const mm = String(effectiveDate.getMonth() + 1).padStart(2, '0');
      const yyyy = effectiveDate.getFullYear();
      const dateKey = `${dd}/${mm}/${yyyy}`;
      const displayDate = `${dd}/${mm}`;
      const displayLunarDate = getLunarDateString(effectiveDate);
      const monthKey = `${mm}/${yyyy}`;
      const isToday = dateKey === todayKey;

      if (!allDayMap[dateKey]) {
        allDayMap[dateKey] = {
          date: effectiveDate.toISOString(),
          dateObj: effectiveDate,
          dateKey,
          displayDate,
          isToday,
          displayLunarDate,
          monthKey,
          monthDisplay: `T${effectiveDate.getMonth() + 1}`,
          monthFull: `T${effectiveDate.getMonth() + 1}/${yyyy}`,
          entries: [],
          invoices: [],
          customerInvoicesMap: {},
          meatSum: 0,
          returnSum: 0,
        };
      }

      allDayMap[dateKey].returnSum += amt;
      const payCustomerName = pm.customerName || pm.customer?.name || null;
      const cName = (payCustomerName || '').trim();

      // Đính kèm ảnh / video của đơn trả hàng vào danh sách chứng từ của ngày đó
      if (pm.invoices && pm.invoices.length > 0) {
        if (!allDayMap[dateKey].invoices) {
          allDayMap[dateKey].invoices = [];
        }
        if (!allDayMap[dateKey].customerInvoicesMap) {
          allDayMap[dateKey].customerInvoicesMap = {};
        }

        pm.invoices.forEach((inv) => {
          const invId = inv.id || inv.imageUrl || inv.url;
          if (!allDayMap[dateKey].invoices.some((x) => (x.id || x.imageUrl || x.url) === invId)) {
            allDayMap[dateKey].invoices.push(inv);
          }
          if (cName) {
            if (!allDayMap[dateKey].customerInvoicesMap[cName]) {
              allDayMap[dateKey].customerInvoicesMap[cName] = [];
            }
            if (!allDayMap[dateKey].customerInvoicesMap[cName].some((x) => (x.id || x.imageUrl || x.url) === invId)) {
              allDayMap[dateKey].customerInvoicesMap[cName].push(inv);
            }
          }
        });
      }

      const returnItems = parseReturnItems(pm.note, amt);
      returnItems.forEach((rItem) => {
        allDayMap[dateKey].entries.push({
          ...rItem,
          customerName: payCustomerName,
        });
      });
    } else {
      // Khoản thanh toán tiền thực tế (chuyển khoản, tiền mặt)
      // Sử dụng effectiveDate đã phân tích từ ghi chú (ví dụ: Thanh toán nợ ngày 31/07 hay nợ Tháng 08)
      const payDate = effectiveDate;
      const pmMonth = payDate.getMonth() + 1;
      const pmYear = payDate.getFullYear();
      const rawPaidDate = new Date(pm.paidAt || pm.date || pm.createdAt || payDate);
      const actualPaidDateKey = !isNaN(rawPaidDate.getTime())
        ? `${String(rawPaidDate.getDate()).padStart(2, '0')}/${String(rawPaidDate.getMonth() + 1).padStart(2, '0')}/${rawPaidDate.getFullYear()}`
        : '';
      allCashPayments.push({
        id: pm.id || Math.random().toString(),
        amount: amt,
        remaining: amt,
        paidAt: payDate,
        actualPaidDateKey,
        note: pm.note || '',
        monthKey: `${String(pmMonth).padStart(2, '0')}/${pmYear}`,
        monthDisplay: `T${pmMonth}`,
        monthFull: `T${pmMonth}/${pmYear}`,
        allocations: [],
      });
    }
  });

  // Tính dayNetTotal cho mỗi ngày trên toàn lịch sử và gom phần tiền trả hàng dư (khi ngày đó trả hàng > tiền mua hàng)
  const excessReturns = [];
  Object.values(allDayMap).forEach((day) => {
    const rawNet = day.meatSum - day.returnSum;
    if (rawNet < 0) {
      day.dayNetTotal = 0;
      excessReturns.push({
        monthKey: day.monthKey,
        dateObj: day.dateObj,
        remaining: Math.abs(rawNet),
      });
    } else {
      day.dayNetTotal = rawNet;
    }
    day.paidAmount = 0;
    day.remainingDebt = day.dayNetTotal;
    day.isPaid = false;
    day.isPartialPaid = false;
    day.paymentsApplied = [];
  });

  // 3. Phân bổ các khoản thanh toán tiền mặt (Đồng bộ chuẩn thuật toán với Hệ thống nội bộ)
  const allDaysOldestToNewest = Object.values(allDayMap).sort((a, b) => a.dateObj.getTime() - b.dateObj.getTime());

  // Khấu trừ phần tiền hàng trả về dư vào các ngày còn nợ khác (ưu tiên các ngày cùng tháng trước, sau đó FIFO toàn lịch sử)
  excessReturns.forEach((er) => {
    for (const day of allDaysOldestToNewest) {
      if (er.remaining <= 0) break;
      if (day.monthKey !== er.monthKey || day.dayNetTotal <= 0) continue;
      const used = Math.min(er.remaining, day.dayNetTotal);
      day.dayNetTotal -= used;
      day.remainingDebt = day.dayNetTotal;
      er.remaining -= used;
    }
    for (const day of allDaysOldestToNewest) {
      if (er.remaining <= 0) break;
      if (day.dayNetTotal <= 0) continue;
      const used = Math.min(er.remaining, day.dayNetTotal);
      day.dayNetTotal -= used;
      day.remainingDebt = day.dayNetTotal;
      er.remaining -= used;
    }
  });

  const sortedCashPayments = allCashPayments.sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());

  // Helper thực hiện trừ tiền thanh toán vào một ngày cụ thể
  const applyPaymentToDay = (pm, day) => {
    if (pm.remaining <= 0 || day.paidAmount >= day.dayNetTotal) return 0;
    const toPay = day.dayNetTotal - day.paidAmount;
    const used = Math.min(pm.remaining, toPay);

    day.paidAmount += used;
    pm.remaining -= used;

    day.paymentsApplied.push({
      paymentId: pm.id,
      amount: used,
      paidAt: pm.paidAt,
      actualPaidDateKey: pm.actualPaidDateKey || '',
      paidMonthKey: pm.monthKey,
      paidMonthDisplay: pm.monthDisplay,
      paidMonthFull: pm.monthFull,
      isSameMonth: pm.monthKey === day.monthKey,
      totalPaymentAmount: pm.amount,
      note: pm.note || '',
    });

    pm.allocations.push({
      targetDateKey: day.dateKey,
      targetMonthKey: day.monthKey,
      targetMonthDisplay: day.monthDisplay,
      targetMonthFull: day.monthFull,
      amount: used,
      isSameMonth: pm.monthKey === day.monthKey,
    });

    return used;
  };

  // Bước A: Phân bổ theo ngày cụ thể (Specific Date matching từ ghi chú: "Thanh toán nợ ngày DD/MM/YYYY")
  sortedCashPayments.forEach((pm) => {
    if (pm.remaining <= 0) return;
    const trimNote = (pm.note || '').trim();
    const dateMatch = trimNote.match(/^Thanh toán (?:nợ\s+)?ngày (\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (dateMatch) {
      const dKey = `${String(dateMatch[1]).padStart(2, '0')}/${String(dateMatch[2]).padStart(2, '0')}/${dateMatch[3]}`;
      const targetDay = allDayMap[dKey];
      if (targetDay) {
        applyPaymentToDay(pm, targetDay);
      }
    }
  });

  // Bước A2: Phân bổ theo cụm ngày / khoảng ngày (Range matching: "Thanh toán nợ từ ngày DD/MM/YYYY đến ngày DD/MM/YYYY")
  sortedCashPayments.forEach((pm) => {
    if (pm.remaining <= 0) return;
    const trimNote = (pm.note || '').trim();
    const rangeMatch = trimNote.match(/Thanh toán (?:nợ\s+)?từ ngày (\d{1,2})\/(\d{1,2})\/(\d{4}) đến ngày (\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (rangeMatch) {
      const fromParts = [Number(rangeMatch[1]), Number(rangeMatch[2]), Number(rangeMatch[3])];
      const toParts = [Number(rangeMatch[4]), Number(rangeMatch[5]), Number(rangeMatch[6])];
      const fromDateObj = new Date(fromParts[2], fromParts[1] - 1, fromParts[0], 0, 0, 0, 0);
      const toDateObj = new Date(toParts[2], toParts[1] - 1, toParts[0], 23, 59, 59, 999);

      const rangeDays = allDaysOldestToNewest.filter((day) => {
        return day.dateObj >= fromDateObj && day.dateObj <= toDateObj;
      });

      for (const day of rangeDays) {
        if (pm.remaining <= 0) break;
        applyPaymentToDay(pm, day);
      }
    }
  });

  // Bước B: Phân bổ theo tháng cụ thể (Month matching: "Thanh toán nợ Tháng MM/YYYY")
  sortedCashPayments.forEach((pm) => {
    if (pm.remaining <= 0) return;
    const trimNote = (pm.note || '').trim();
    const monthMatch = trimNote.match(/^Thanh toán (?:nợ|hóa đơn)?\s*[Tt]háng (\d{1,2})\/(\d{4})/i);
    if (monthMatch) {
      const targetMKey = `${String(monthMatch[1]).padStart(2, '0')}/${monthMatch[2]}`;
      const monthDays = allDaysOldestToNewest.filter((day) => day.monthKey === targetMKey);
      for (const day of monthDays) {
        if (pm.remaining <= 0) break;
        applyPaymentToDay(pm, day);
      }
    }
  });

  // Bước C: Xử lý nợ cũ ban đầu (manualDebt) nếu có cho phần tiền còn dư
  if (currentCustomerTotalDebt !== null && currentCustomerTotalDebt !== undefined) {
    const allMeatSum = (transactions || []).reduce((sum, tx) => sum + (Number(tx.totalAmount) || 0), 0);
    const allPaySum = allCashPayments.reduce((sum, p) => sum + p.amount, 0);
    const calculatedDebt = allMeatSum - allPaySum;
    if (currentCustomerTotalDebt > calculatedDebt) {
      let remManualDebt = Math.max(0, currentCustomerTotalDebt - calculatedDebt);
      for (const pm of sortedCashPayments) {
        if (remManualDebt <= 0) break;
        if (pm.remaining <= 0) continue;
        const used = Math.min(pm.remaining, remManualDebt);
        pm.remaining -= used;
        remManualDebt -= used;
      }
    }
  }

  // Bước D: Phân bổ chung FIFO cho các khoản thanh toán còn dư hoặc không chỉ định cụ thể
  allDaysOldestToNewest.forEach((day) => {
    while (day.paidAmount < day.dayNetTotal) {
      const pm = sortedCashPayments.find((p) => p.remaining > 0);
      if (!pm) break; // Hết tiền thanh toán
      applyPaymentToDay(pm, day);
    }
  });

  // Cập nhật trạng thái thanh toán cuối cùng của từng ngày
  allDaysOldestToNewest.forEach((day) => {
    if ((day.dayNetTotal > 0 && day.paidAmount >= day.dayNetTotal) || (day.meatSum > 0 && day.dayNetTotal === 0)) {
      day.isPaid = true;
      day.isPartialPaid = false;
      day.remainingDebt = 0;
    } else if (day.paidAmount > 0) {
      day.isPaid = false;
      day.isPartialPaid = true;
      day.remainingDebt = Math.max(0, day.dayNetTotal - day.paidAmount);
    } else {
      day.isPaid = false;
      day.isPartialPaid = false;
      day.remainingDebt = day.dayNetTotal;
    }
  });

  // 4. Lọc các ngày thuộc khoảng thời gian người dùng đang xem [fromD, toD]
  const periodDays = allDaysOldestToNewest.filter((day) => {
    if (fromD && day.dateObj < fromD) return false;
    if (toD && day.dateObj > toD) return false;
    return true;
  });

  // Sắp xếp các dòng món trong từng ngày và thêm dòng TỔNG
  periodDays.forEach((day) => {
    day.entries.sort((a, b) => {
      const rankA = getRestaurantRank(a.customerName, branchList);
      const rankB = getRestaurantRank(b.customerName, branchList);
      if (rankA !== rankB) return rankA - rankB;
      if (rankA === 1000 && rankB === 1000) {
        const nameA = a.customerName || '';
        const nameB = b.customerName || '';
        const cmp = nameA.localeCompare(nameB, 'vi');
        if (cmp !== 0) return cmp;
      }
      const typeOrder = { MEAT: 1, DELIVERY: 2, RETURN: 3 };
      return (typeOrder[a.type] || 5) - (typeOrder[b.type] || 5);
    });

    const meatEntries = (day.entries || []).filter((e) => e.type === 'MEAT' || e.type === 'DELIVERY');
    const returnEntries = (day.entries || []).filter((e) => e.type === 'RETURN');
    const others = (day.entries || []).filter((e) => e.type !== 'MEAT' && e.type !== 'DELIVERY' && e.type !== 'RETURN' && e.type !== 'PAYMENT' && !isDaySummaryEntry(e));

    const newEntries = [...meatEntries, ...returnEntries];

    const dayMeatTotal = meatEntries.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
    const dayReturnTotal = returnEntries.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
    const dayFinalTotal = dayMeatTotal - dayReturnTotal;

    if (day.isPartialPaid) {
      // 1. Dòng TỔNG tiền hàng của ngày
      newEntries.push({
        type: 'DAY_TOTAL',
        name: 'TỔNG',
        quantity: null,
        price: null,
        amount: dayFinalTotal,
      });

      // 2. Dòng ĐÃ TRẢ (kèm thông tin đợt trả)
      const batchAmounts = Array.from(
        new Set((day.paymentsApplied || []).map((p) => p.totalPaymentAmount || p.amount))
      );
      const batchText = batchAmounts.map((amt) => formatBatchAmount(amt)).filter(Boolean).join(', ');
      const paidLabel = batchText ? `ĐÃ TRẢ (đợt trả ${batchText})` : 'ĐÃ TRẢ';

      newEntries.push({
        type: 'DAY_PARTIAL_PAID',
        name: paidLabel,
        quantity: null,
        price: null,
        amount: day.paidAmount,
      });

      // 3. Dòng CÒN LẠI của ngày
      newEntries.push({
        type: 'DAY_PARTIAL_REMAINING',
        name: 'CÒN LẠI',
        quantity: null,
        price: null,
        amount: day.remainingDebt,
      });
    } else if (meatEntries.length > 1 || (meatEntries.length >= 1 && returnEntries.length > 0)) {
      newEntries.push({
        type: 'DAY_TOTAL',
        name: 'TỔNG',
        quantity: null,
        price: null,
        amount: dayFinalTotal,
      });
    }

    day.entries = [...newEntries, ...others];
  });

  // Sắp xếp các ngày hiển thị theo tùy chọn người dùng (mới nhất hoặc cũ nhất)
  const sortedDays = [...periodDays].sort((a, b) => {
    const timeA = a.dateObj.getTime();
    const timeB = b.dateObj.getTime();
    return sortOrder === 'asc' ? timeA - timeB : timeB - timeA;
  });

  // 5. Tính toán tổng kết cho kỳ lọc và tạo ghi chú bù trừ nợ liên tháng (Cross-month Breakdown Note)
  let totalMeatAmount = 0;
  let totalReturnAmount = 0;
  let totalPaidForPeriod = 0;

  periodDays.forEach((day) => {
    totalMeatAmount += day.meatSum;
    totalReturnAmount += day.returnSum;
    totalPaidForPeriod += day.paidAmount;
  });

  const netPeriodAmount = Math.max(0, totalMeatAmount - totalReturnAmount);

  // Xác định nhãn tháng của kỳ lọc (ví dụ: "T8" hoặc "T9")
  let currentPeriodMonthLabel = '';
  if (fromD) {
    const m = fromD.getMonth() + 1;
    const y = fromD.getFullYear();
    const nowY = new Date().getFullYear();
    currentPeriodMonthLabel = y === nowY ? `T${m}` : `T${m}/${y}`;
  }

  // A. Tiền từ tháng khác bù về cho các ngày trong kỳ lọc này (như trường hợp Tháng 8 nhận tiền trả ở T9)
  const transferredInMap = {};
  let paidFromSamePeriod = 0;

  periodDays.forEach((day) => {
    (day.paymentsApplied || []).forEach((pa) => {
      const isPaidInPeriod = (!fromD || pa.paidAt >= fromD) && (!toD || pa.paidAt <= toD);
      if (isPaidInPeriod) {
        paidFromSamePeriod += pa.amount;
      } else {
        // Tiền trả ngoài kỳ này nhưng được bù vào kỳ này
        const label = pa.paidMonthDisplay || pa.paidMonthKey;
        transferredInMap[label] = (transferredInMap[label] || 0) + pa.amount;
      }
    });
  });

  // B. Tiền trả trong kỳ lọc này nhưng bị lấy đi bù cho các tháng cũ (như trường hợp Tháng 9 bù cho T8)
  const transferredOutMap = {};
  let totalCashPaidInPeriodRaw = 0;

  sortedCashPayments.forEach((pm) => {
    const isPmInPeriod = (!fromD || pm.paidAt >= fromD) && (!toD || pm.paidAt <= toD);
    if (isPmInPeriod) {
      totalCashPaidInPeriodRaw += pm.amount;
      (pm.allocations || []).forEach((alloc) => {
        // Kiểm tra xem ngày nhận có nằm ngoài kỳ lọc không (đặc biệt là các ngày cũ)
        const targetDay = allDayMap[alloc.targetDateKey];
        const isTargetInPeriod = targetDay && (!fromD || targetDay.dateObj >= fromD) && (!toD || targetDay.dateObj <= toD);
        if (!isTargetInPeriod) {
          const label = alloc.targetMonthDisplay || alloc.targetMonthKey;
          transferredOutMap[label] = (transferredOutMap[label] || 0) + alloc.amount;
        }
      });
    }
  });

  // Xây dựng chuỗi ghi chú mở ngoặc bên dưới dòng ĐÃ THANH TOÁN
  let paidBreakdownNote = '';

  const transferredInList = Object.entries(transferredInMap);
  const transferredOutList = Object.entries(transferredOutMap);

  if (transferredInList.length > 0) {
    // Trường hợp nhận tiền bù từ tháng khác (Ví dụ T8: đã trả 900tr ở T8 và 170tr ở T9)
    const inItems = transferredInList.map(([month, amt]) => `${formatCurrency(amt)} ở ${month}`);
    if (paidFromSamePeriod > 0) {
      const sameLabel = currentPeriodMonthLabel ? ` ở ${currentPeriodMonthLabel}` : ' trong kỳ';
      paidBreakdownNote = `(đã trả ${formatCurrency(paidFromSamePeriod)}${sameLabel} và ${formatJoinList(inItems)})`;
    } else {
      paidBreakdownNote = `(đã thanh toán ${formatJoinList(inItems)})`;
    }
  } else if (transferredOutList.length > 0) {
    // Trường hợp tiền trả trong kỳ này bị mang đi bù cho tháng cũ (Ví dụ T9: khách trả 280tr ở T9, đã bù 170tr cho T8)
    const outItems = transferredOutList.map(([month, amt]) => `${formatCurrency(amt)} cho ${month}`);
    const sameLabel = currentPeriodMonthLabel ? ` ở ${currentPeriodMonthLabel}` : ' trong kỳ';
    paidBreakdownNote = `(khách trả ${formatCurrency(totalCashPaidInPeriodRaw)}${sameLabel}, đã bù ${formatJoinList(outItems)})`;
  }

  // Tính phần tiền khách thanh toán THỪA trong kỳ (chưa phân bổ hết vào các ngày nợ) để hiển thị đầy đủ trên Portal & Ảnh xuất
  let unallocatedSurplusInPeriod = 0;
  sortedCashPayments.forEach((pm) => {
    const isPmInPeriod = (!fromD || pm.paidAt >= fromD) && (!toD || pm.paidAt <= toD);
    if (isPmInPeriod && pm.remaining > 0) {
      unallocatedSurplusInPeriod += pm.remaining;
    }
  });

  // Số tiền ĐÃ THANH TOÁN hiển thị: tổng tiền đã phân bổ cho các ngày trong kỳ + phần trả thừa trong kỳ (nếu có)
  const displayTotalPaid = Math.round(totalPaidForPeriod + unallocatedSurplusInPeriod);
  // Tính phụ phí +5% trên (Tổng tiền hàng - Tiền hàng trả về) nếu khách hàng bật tùy chọn addExtra5Percent
  const shouldAdd5Percent = Boolean(
    addExtra5Percent || (branchList && branchList.length === 1 && branchList[0]?.addExtra5Percent)
  );
  const surcharge5Percent = shouldAdd5Percent ? Math.round(netPeriodAmount * 0.05) : 0;
  // Giữ nguyên giá trị âm nếu khách thanh toán thừa (< 0) để hiển thị rõ "KHÁCH TRẢ THỪA"
  const finalDebt = Math.round(netPeriodAmount + surcharge5Percent - displayTotalPaid);

  // Tập hợp danh sách các khoản thanh toán cấu thành nên số tiền ĐÃ THANH TOÁN của kỳ
  const paidDetailsMap = new Map();
  periodDays.forEach((day) => {
    (day.paymentsApplied || []).forEach((pa) => {
      const pKey = pa.paymentId || `${pa.paidAt ? pa.paidAt.getTime() : ''}_${pa.totalPaymentAmount || pa.amount}`;
      if (!paidDetailsMap.has(pKey)) {
        paidDetailsMap.set(pKey, {
          id: pKey,
          paidAt: pa.paidAt,
          actualPaidDateKey: pa.actualPaidDateKey || '',
          displayDate: pa.paidAt
            ? `${String(pa.paidAt.getDate()).padStart(2, '0')}/${String(pa.paidAt.getMonth() + 1).padStart(2, '0')}/${pa.paidAt.getFullYear()}`
            : '',
          amount: 0,
          totalPaymentAmount: pa.totalPaymentAmount || 0,
          note: pa.note || '',
          targetDateKey: day.dateKey || '',
          targetDateObj: day.dateObj || null,
        });
      }
      const item = paidDetailsMap.get(pKey);
      item.amount += pa.amount;
    });
  });

  // Bổ sung phần tiền trả thừa (pm.remaining > 0) trong kỳ vào chi tiết các đợt thanh toán để khớp 100% với displayTotalPaid
  sortedCashPayments.forEach((pm) => {
    const isPmInPeriod = (!fromD || pm.paidAt >= fromD) && (!toD || pm.paidAt <= toD);
    if (isPmInPeriod && pm.remaining > 0) {
      const pKey = pm.id || `${pm.paidAt ? pm.paidAt.getTime() : ''}_${pm.amount}`;
      if (!paidDetailsMap.has(pKey)) {
        const dd = String(pm.paidAt.getDate()).padStart(2, '0');
        const mm = String(pm.paidAt.getMonth() + 1).padStart(2, '0');
        const yyyy = pm.paidAt.getFullYear();
        paidDetailsMap.set(pKey, {
          id: pKey,
          paidAt: pm.paidAt,
          actualPaidDateKey: pm.actualPaidDateKey || '',
          displayDate: `${dd}/${mm}/${yyyy}`,
          amount: 0,
          totalPaymentAmount: pm.amount,
          note: pm.note || '',
          targetDateKey: '',
          targetDateObj: null,
        });
      }
      paidDetailsMap.get(pKey).amount += pm.remaining;
    }
  });

  // Nếu paidDetailsMap rỗng nhưng có tổng tiền đã trả và có các giao dịch trả tiền trong kỳ lọc
  if (paidDetailsMap.size === 0 && displayTotalPaid > 0) {
    sortedCashPayments.forEach((pm) => {
      const isPmInPeriod = (!fromD || pm.paidAt >= fromD) && (!toD || pm.paidAt <= toD);
      if (isPmInPeriod && pm.amount > 0) {
        const pKey = pm.id || (pm.paidAt.getTime() + '_' + pm.amount);
        if (!paidDetailsMap.has(pKey)) {
          const dd = String(pm.paidAt.getDate()).padStart(2, '0');
          const mm = String(pm.paidAt.getMonth() + 1).padStart(2, '0');
          const yyyy = pm.paidAt.getFullYear();
          paidDetailsMap.set(pKey, {
            id: pKey,
            paidAt: pm.paidAt,
            displayDate: dd + '/' + mm + '/' + yyyy,
            amount: pm.amount,
            totalPaymentAmount: pm.amount,
            note: pm.note || '',
            targetDateKey: '',
            targetDateObj: null,
          });
        }
      }
    });
  }

  // Gom các khoản thanh toán theo từng đợt (batch) để hiển thị gọn gàng, chuyên nghiệp
  const formatShortDM = (dateKeyStr, fallbackDateObj) => {
    if (dateKeyStr && /^\d{2}\/\d{2}\/\d{4}$/.test(dateKeyStr)) {
      return dateKeyStr.slice(0, 5);
    }
    if (fallbackDateObj instanceof Date && !isNaN(fallbackDateObj.getTime())) {
      return `${String(fallbackDateObj.getDate()).padStart(2, '0')}/${String(fallbackDateObj.getMonth() + 1).padStart(2, '0')}`;
    }
    return dateKeyStr || '';
  };

  const rawPaidList = Array.from(paidDetailsMap.values());
  const groupedPaidMap = new Map();

  rawPaidList.forEach((item) => {
    const cleanNote = cleanDisplayNote(item.note || '');
    // Nhận diện khóa nhóm đợt:
    // 1) Dạng cũ có hậu tố " - Thanh toán nợ X ngày (...)" -> gom chung theo hậu tố đợt
    // 2) Dạng chuẩn mới "Thanh toán nợ ngày DD/MM/YYYY" -> gom theo cùng ngày thanh toán (displayDate)
    // 3) Thanh toán gộp lẻ bình thường -> giữ riêng 1 dòng
    const batchSplitIdx = cleanNote.indexOf(' - ');
    const isPerDayBatchNote = /^Thanh toán (?:nợ\s+)?ngày \d{1,2}\/\d{1,2}\/\d{4}$/i.test(cleanNote);
    let groupKey = `SINGLE__${item.id}`;
    if (batchSplitIdx !== -1) {
      groupKey = `BATCH__${cleanNote.slice(batchSplitIdx + 3).trim()}`;
    } else if (isPerDayBatchNote && (item.actualPaidDateKey || item.displayDate)) {
      groupKey = `DAYBATCH__${item.actualPaidDateKey || item.displayDate}`;
    }

    if (!groupedPaidMap.has(groupKey)) {
      groupedPaidMap.set(groupKey, {
        id: groupKey,
        paidAt: item.paidAt,
        displayDate: item.displayDate,
        amount: 0,
        subItems: [],
      });
    }
    const grp = groupedPaidMap.get(groupKey);
    grp.amount += item.amount;
    if (item.paidAt && (!grp.paidAt || new Date(item.paidAt).getTime() > new Date(grp.paidAt).getTime())) {
      grp.paidAt = item.paidAt;
      grp.displayDate = item.displayDate;
    }
    grp.subItems.push({
      id: item.id,
      displayDate: item.displayDate,
      shortDate: formatShortDM(item.targetDateKey || item.displayDate, item.targetDateObj || item.paidAt),
      sortTime: item.targetDateObj ? item.targetDateObj.getTime() : (item.paidAt ? new Date(item.paidAt).getTime() : 0),
      amount: item.amount,
    });
  });

  const paidDetails = Array.from(groupedPaidMap.values())
    .map((grp) => {
      // Sắp xếp các ngày con tăng dần để tạo nhãn khoảng ngày (ví dụ: 01/11 – 12/11 (10 ngày))
      const sortedSubs = [...grp.subItems].sort((a, b) => a.sortTime - b.sortTime);
      let label = grp.displayDate;
      if (sortedSubs.length > 1) {
        const firstShort = sortedSubs[0].shortDate;
        const lastShort = sortedSubs[sortedSubs.length - 1].shortDate;
        const rangeText = firstShort && lastShort && firstShort !== lastShort
          ? `${firstShort} – ${lastShort}`
          : (firstShort || grp.displayDate);
        // Nếu tất cả các ngày con có cùng 1 ngày thanh toán (displayDate) khác với ngày cuối cùng, hiển thị kèm ngày trả
        const allSamePayDate = grp.subItems.every((s) => s.displayDate === grp.displayDate);
        const payDateShort = grp.displayDate ? grp.displayDate.slice(0, 5) : '';
        if (allSamePayDate && grp.displayDate && payDateShort !== lastShort) {
          label = `${grp.displayDate} • ${rangeText} (${sortedSubs.length} ngày)`;
        } else {
          label = `${rangeText} (${sortedSubs.length} ngày)`;
        }
      }
      return {
        ...grp,
        label,
        subItems: sortedSubs,
      };
    })
    .sort((a, b) => {
      const timeA = a.paidAt ? new Date(a.paidAt).getTime() : 0;
      const timeB = b.paidAt ? new Date(b.paidAt).getTime() : 0;
      return timeB - timeA;
    });

  return {
    sortedDays,
    totals: {
      totalMeat: totalMeatAmount,
      totalReturn: totalReturnAmount,
      surcharge5Percent,
      totalPaid: displayTotalPaid,
      finalDebt,
      paidBreakdownNote: paidBreakdownNote || null,
      paidDetails,
      rawPaidInPeriod: totalCashPaidInPeriodRaw,
    },
  };
};

// Helper vẽ 1 trang ảnh công nợ độ nét cao 2x chuẩn hóa đơn kế toán
const drawInvoiceSinglePage = (
  pageDays,
  {
    totals,
    customerName,
    fromDateStr = '',
    toDateStr = '',
    timePresetLabel = '',
    branchList = [],
    showSummary = true,
    pageNo = 1,
    pageCount = 1,
    isSummaryPage = false,
    allowTwoColumns = false,
  }
) => {
  if (typeof document === 'undefined') return null;
  const startX = 20;
  const colWidths = [74, 191, 63, 98, 134]; // Tổng chiều rộng 1 panel: 560px
  const panelWidth = colWidths.reduce((a, b) => a + b, 0);
  const panelGap = 14;
  // Tự động chia 2 cột song song khi trang có quá nhiều dòng (> 26 dòng hoặc > 8 ngày) để tránh ảnh dài thượt bị 2 vệt đen to 2 bên trên điện thoại
  const totalPageEntries = pageDays.reduce((sum, d) => sum + (d.entries?.length || 1), 0);
  const isSplit = Boolean(allowTwoColumns && pageDays.length >= 2 && (pageDays.length > 8 || totalPageEntries > 26));
  const canvasWidth = isSplit ? (startX * 2 + panelWidth * 2 + panelGap) : (startX * 2 + panelWidth);

  let leftDays = pageDays;
  let rightDays = [];
  if (isSplit) {
    const totalEntries = pageDays.reduce((sum, d) => sum + d.entries.length, 0);
    let bestK = 1;
    let minDiff = Infinity;
    let runningLeft = 0;
    for (let k = 1; k < pageDays.length; k++) {
      runningLeft += pageDays[k - 1].entries.length;
      const runningRight = totalEntries - runningLeft;
      const diff = Math.abs(runningLeft - runningRight);
      if (diff < minDiff) {
        minDiff = diff;
        bestK = k;
      }
    }
    leftDays = pageDays.slice(0, bestK);
    rightDays = pageDays.slice(bestK);
  }

  const rowHeight = 34;
  const tableHeaderHeight = 32;
  const summaryRowHeight = 44;
  const startTableY = 74;

  // Tính chiều cao từng khối ngày (đảm bảo ngày "Hôm nay" 3 dòng không bị chồng chữ)
  const getDayHeight = (day) => {
    const baseHeight = day.entries.length * rowHeight;
    if (day.isToday && day.displayLunarDate) {
      return Math.max(baseHeight, 44);
    }
    return Math.max(baseHeight, rowHeight);
  };

  const leftHeight = leftDays.reduce((sum, d) => sum + getDayHeight(d), 0);
  const rightHeight = rightDays.reduce((sum, d) => sum + getDayHeight(d), 0);
  const tableContentHeight = Math.max(leftHeight, rightHeight, rowHeight);

  const paidDetails = totals.paidDetails || [];
  const extraPaidHeight = paidDetails.length > 0 ? (paidDetails.length * 18 + 6) : 0;
  const summaryCount =
    1 +
    (totals.totalReturn > 0 ? 1 : 0) +
    (totals.surcharge5Percent > 0 ? 1 : 0) +
    ((totals.totalPaid > 0 || totals.paidBreakdownNote) ? 1 : 0) +
    1;
  const summaryHeight = showSummary ? (summaryCount * summaryRowHeight + extraPaidHeight) : 0;
  const summaryStartY = startTableY + tableHeaderHeight + tableContentHeight + (showSummary ? 16 : 0);
  const canvasHeight = summaryStartY + summaryHeight + 30;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = canvasWidth * scale;
  canvas.height = canvasHeight * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Nền trắng
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Card Header tiêu đề
  const headerCardHeight = 44;
  const headerCardY = 20;
  const cardX = startX;
  const cardW = canvasWidth - startX * 2;

  ctx.fillStyle = isSummaryPage ? '#EFF6FF' : '#F8FAFC';
  ctx.fillRect(cardX, headerCardY, cardW, headerCardHeight);
  ctx.strokeStyle = isSummaryPage ? '#93C5FD' : '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(cardX, headerCardY, cardW, headerCardHeight);

  const rangeLabel = fromDateStr && toDateStr
    ? `${fromDateStr} - ${toDateStr}`
    : (fromDateStr ? `Từ ${fromDateStr}` : (toDateStr ? `Đến ${toDateStr}` : (timePresetLabel || 'Toàn bộ')));

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 15.5px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const baseTitle = customerName
    ? `${customerName} (${rangeLabel})`
    : `(${rangeLabel})`;
  const pageSuffix = pageCount > 1
    ? (isSummaryPage ? ` • TỔNG KẾT (${pageNo}/${pageCount})` : ` • Trang ${pageNo}/${pageCount}`)
    : '';
  ctx.fillText(
    `${baseTitle}${pageSuffix}`,
    canvasWidth / 2,
    headerCardY + headerCardHeight / 2
  );

  // Hàm vẽ 1 panel bảng
  const drawPanel = (panelDays, panelStartX) => {
    let panelY = startTableY;

    // Header bảng
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(panelStartX, panelY, panelWidth, tableHeaderHeight);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(panelStartX, panelY, panelWidth, tableHeaderHeight);

    const pColX = [
      panelStartX,
      panelStartX + colWidths[0],
      panelStartX + colWidths[0] + colWidths[1],
      panelStartX + colWidths[0] + colWidths[1] + colWidths[2],
      panelStartX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3],
    ];

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    for (let c = 1; c < pColX.length; c++) {
      ctx.beginPath();
      ctx.moveTo(pColX[c], panelY);
      ctx.lineTo(pColX[c], panelY + tableHeaderHeight);
      ctx.stroke();
    }

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 13.5px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    const hMid = panelY + tableHeaderHeight / 2;

    ctx.textAlign = 'center';
    ctx.fillText('NGÀY', pColX[0] + colWidths[0] / 2, hMid);

    ctx.textAlign = 'left';
    ctx.fillText('TÊN HÀNG', pColX[1] + 8, hMid);

    ctx.textAlign = 'right';
    ctx.fillText('KG', pColX[2] + colWidths[2] - 8, hMid);
    ctx.fillText('ĐƠN GIÁ', pColX[3] + colWidths[3] - 8, hMid);
    ctx.fillText('THÀNH TIỀN', pColX[4] + colWidths[4] - 8, hMid);

    panelY += tableHeaderHeight;

    // Các dòng dữ liệu
    panelDays.forEach((day, dIdx) => {
      const dayHeight = getDayHeight(day);
      const itemRowHeight = dayHeight / Math.max(day.entries.length, 1);
      const dayStartY = panelY;

      day.entries.forEach((entry, idx) => {
        const itemY = dayStartY + idx * itemRowHeight;
        const midY = itemY + itemRowHeight / 2;

        // Chỉ bôi màu ở cột Ngày, các dòng món hàng giữ màu chuẩn
        const isDayTotal = entry.type === 'DAY_TOTAL';
        const isPartialPaid = entry.type === 'DAY_PARTIAL_PAID';
        const isPartialRemaining = entry.type === 'DAY_PARTIAL_REMAINING';
        const isSummary = isDayTotal || isPartialPaid || isPartialRemaining;

        let rowBg = '#FFFFFF';
        if (isPartialPaid) {
          rowBg = '#F0FDF4';
        } else if (isPartialRemaining) {
          rowBg = '#FEF2F2';
        } else if (isDayTotal) {
          rowBg = '#F8FAFC';
        } else if (entry.type === 'RETURN') {
          rowBg = '#FFF7ED';
        } else if (entry.customerName) {
          rowBg = getRestaurantColor(entry.customerName, branchList);
        }

        ctx.fillStyle = rowBg;
        ctx.fillRect(panelStartX, itemY, panelWidth, itemRowHeight);

        if (isDayTotal) {
          ctx.strokeStyle = '#CBD5E1';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pColX[1], itemY);
          ctx.lineTo(panelStartX + panelWidth, itemY);
          ctx.stroke();
        }

        // Tên hàng
        ctx.textAlign = 'left';
        if (isDayTotal) {
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 13.5px Arial, sans-serif';
          ctx.fillText(entry.name, pColX[1] + 8, midY);
        } else if (isPartialPaid) {
          ctx.fillStyle = '#047857';
          ctx.font = 'bold 12.5px Arial, sans-serif';
          ctx.fillText(entry.name, pColX[1] + 8, midY);
        } else if (isPartialRemaining) {
          ctx.fillStyle = '#DC2626';
          ctx.font = 'bold 13px Arial, sans-serif';
          ctx.fillText(entry.name, pColX[1] + 8, midY);
        } else if (entry.type === 'RETURN') {
          ctx.fillStyle = '#DC2626';
          ctx.font = '13.5px Arial, sans-serif';
          const displayName = entry.name;
          ctx.fillText(displayName, pColX[1] + 8, midY);
        } else {
          ctx.fillStyle = '#0F172A';
          ctx.font = '13.5px Arial, sans-serif';
          const displayName = entry.name;
          ctx.fillText(displayName, pColX[1] + 8, midY);
        }

        // SL (Dạng Tiền hàng và Dòng tổng kết không hiển thị số cân)
        ctx.textAlign = 'right';
        ctx.fillStyle = (entry.type === 'RETURN' || isPartialRemaining) ? '#DC2626' : (isPartialPaid ? '#047857' : '#0F172A');
        const isQuickEntry = entry.isQuick || entry.name === 'TIỀN HÀNG' || entry.name?.startsWith('TIỀN');
        const qtyText = (isSummary || isQuickEntry) ? '-' : (entry.quantity != null ? String(entry.quantity) : '-');
        ctx.fillText(qtyText, pColX[2] + colWidths[2] - 8, midY);

        // Đơn giá (Dạng Tiền hàng và Dòng tổng kết không hiển thị đơn giá)
        const priceText = (isSummary || isQuickEntry) ? '-' : (entry.price != null ? new Intl.NumberFormat('vi-VN').format(entry.price) : '-');
        ctx.font = 'bold 14px Arial, sans-serif';
        ctx.fillText(priceText, pColX[3] + colWidths[3] - 8, midY);

        // Thành tiền
        const amtText = new Intl.NumberFormat('vi-VN').format(entry.amount);
        ctx.font = 'bold 14.5px Arial, sans-serif';
        if (isDayTotal) {
          ctx.fillStyle = '#0F172A';
          ctx.fillText(amtText, pColX[4] + colWidths[4] - 8, midY);
        } else if (isPartialPaid) {
          ctx.fillStyle = '#047857';
          ctx.fillText(`-${amtText}`, pColX[4] + colWidths[4] - 8, midY);
        } else if (isPartialRemaining) {
          ctx.fillStyle = '#DC2626';
          ctx.fillText(amtText, pColX[4] + colWidths[4] - 8, midY);
        } else if (entry.type === 'RETURN') {
          ctx.fillText(`-${amtText}`, pColX[4] + colWidths[4] - 8, midY);
        } else {
          ctx.fillText(amtText, pColX[4] + colWidths[4] - 8, midY);
        }

        // Kẻ ngang giữa các món (nét đậm phân cách giữa các nhà hàng, nét mảnh giữa các món trong cùng nhà hàng)
        if (idx < day.entries.length - 1) {
          const nextEntry = day.entries[idx + 1];
          const isBoundary =
            Boolean(entry.customerName || nextEntry?.customerName) &&
            entry.customerName !== nextEntry?.customerName;

          ctx.beginPath();
          ctx.moveTo(pColX[1], itemY + itemRowHeight);
          ctx.lineTo(panelStartX + panelWidth, itemY + itemRowHeight);

          if (isBoundary) {
            ctx.strokeStyle = '#64748B'; // Đậm vừa: phân cách cửa hàng
            ctx.lineWidth = 1.8;
          } else {
            ctx.strokeStyle = '#F1F5F9'; // Nhẹ nhất: các món cùng cửa hàng
            ctx.lineWidth = 1;
          }
          ctx.stroke();
        }
      });

      // Kẻ dọc giữa các cột
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      for (let c = 1; c < pColX.length; c++) {
        ctx.beginPath();
        ctx.moveTo(pColX[c], dayStartY);
        ctx.lineTo(pColX[c], dayStartY + dayHeight);
        ctx.stroke();
      }

      // Ô ngày gộp chung: khi xuất ảnh bỏ hoàn toàn logic Còn nợ / Đã thanh toán, giữ nền trắng sạch sẽ
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(pColX[0], dayStartY, colWidths[0], dayHeight);
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(pColX[0], dayStartY, colWidths[0], dayHeight);

      const dayMidY = dayStartY + dayHeight / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (day.isToday) {
        if (day.displayLunarDate) {
          // 3 dòng cân đối: Hôm nay / (30/11) / (22/10 âm)
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 10.5px Arial, sans-serif';
          ctx.fillText('Hôm nay', pColX[0] + colWidths[0] / 2, dayMidY - 13);

          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 11.5px Arial, sans-serif';
          ctx.fillText(`(${day.displayDate})`, pColX[0] + colWidths[0] / 2, dayMidY);

          ctx.fillStyle = '#64748B';
          ctx.font = '9.5px Arial, sans-serif';
          ctx.fillText(`(${day.displayLunarDate} âm)`, pColX[0] + colWidths[0] / 2, dayMidY + 13);
        } else {
          // 2 dòng cân đối: Hôm nay / (30/11)
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 11px Arial, sans-serif';
          ctx.fillText('Hôm nay', pColX[0] + colWidths[0] / 2, dayMidY - 7);

          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 12px Arial, sans-serif';
          ctx.fillText(`(${day.displayDate})`, pColX[0] + colWidths[0] / 2, dayMidY + 8);
        }
      } else {
        if (day.displayLunarDate) {
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 12.5px Arial, sans-serif';
          ctx.fillText(day.displayDate, pColX[0] + colWidths[0] / 2, dayMidY - 7);

          ctx.fillStyle = '#64748B';
          ctx.font = '10px Arial, sans-serif';
          ctx.fillText(`(${day.displayLunarDate} âm)`, pColX[0] + colWidths[0] / 2, dayMidY + 8);
        } else {
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 13.5px Arial, sans-serif';
          ctx.fillText(day.displayDate, pColX[0] + colWidths[0] / 2, dayMidY);
        }
      }

      // Kẻ ngang phân cách ngày (ĐẬM NHẤT)
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(panelStartX, dayStartY + dayHeight);
      ctx.lineTo(panelStartX + panelWidth, dayStartY + dayHeight);
      ctx.stroke();

      panelY += dayHeight;
    });

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(panelStartX, startTableY, panelWidth, panelY - startTableY);
    return panelY;
  };

  drawPanel(leftDays, startX);
  if (isSplit && rightDays.length > 0) {
    drawPanel(rightDays, startX + panelWidth + panelGap);
  }

  if (showSummary) {
  // Khối tổng kết
  const summaryStartX = isSplit ? (startX + panelWidth + panelGap) : startX;
  let curSummaryY = summaryStartY;
  const summaryColLeft = 240;

  // 1. Tổng tiền hàng
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.strokeStyle = '#CBD5E1';
  ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('TỔNG TIỀN HÀNG:', summaryStartX + summaryColLeft, curSummaryY + summaryRowHeight / 2);
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(totals.totalMeat)} đ`, summaryStartX + panelWidth - 12, curSummaryY + summaryRowHeight / 2);
  curSummaryY += summaryRowHeight;

  // 2. Trả hàng
  if (totals.totalReturn > 0) {
    ctx.fillStyle = '#FFF7ED';
    ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.strokeStyle = '#FED7AA';
    ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.fillStyle = '#C2410C';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.fillText('TIỀN HÀNG TRẢ VỀ:', summaryStartX + summaryColLeft, curSummaryY + summaryRowHeight / 2);
    ctx.fillStyle = '#DC2626';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(`- ${new Intl.NumberFormat('vi-VN').format(totals.totalReturn)} đ`, summaryStartX + panelWidth - 12, curSummaryY + summaryRowHeight / 2);
    curSummaryY += summaryRowHeight;
  }

  // 2.5. Phụ phí (+5%) nếu khách hàng bật tùy chọn tính thêm 5%
  if (totals.surcharge5Percent > 0) {
    ctx.fillStyle = '#FEFCE8';
    ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.strokeStyle = '#FDE047';
    ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.fillStyle = '#A16207';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('PHỤ PHÍ (+5%):', summaryStartX + summaryColLeft, curSummaryY + summaryRowHeight / 2);
    ctx.fillStyle = '#B45309';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(`+ ${new Intl.NumberFormat('vi-VN').format(totals.surcharge5Percent)} đ`, summaryStartX + panelWidth - 12, curSummaryY + summaryRowHeight / 2);
    curSummaryY += summaryRowHeight;
  }

  // 3. Đã thanh toán
  if (totals.totalPaid > 0 || totals.paidBreakdownNote) {
    const thisBoxHeight = summaryRowHeight + extraPaidHeight;
    ctx.fillStyle = '#F0FDF4';
    ctx.fillRect(summaryStartX, curSummaryY, panelWidth, thisBoxHeight);
    ctx.strokeStyle = '#BBF7D0';
    ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, thisBoxHeight);

    ctx.fillStyle = '#047857';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('ĐÃ THANH TOÁN:', summaryStartX + summaryColLeft, curSummaryY + 22);
    ctx.fillStyle = '#059669';
    ctx.font = 'bold 17px Arial, sans-serif';
    ctx.fillText(`- ${new Intl.NumberFormat('vi-VN').format(totals.totalPaid)} đ`, summaryStartX + panelWidth - 12, curSummaryY + 22);

    let curDetailY = curSummaryY + 38;
    if (paidDetails.length > 0) {
      paidDetails.forEach((pd) => {
        const dText = pd.label || pd.displayDate || (pd.paidAt ? `${String(pd.paidAt.getDate()).padStart(2, '0')}/${String(pd.paidAt.getMonth() + 1).padStart(2, '0')}/${pd.paidAt.getFullYear()}` : '');

        ctx.fillStyle = '#065F46';
        ctx.font = 'normal 11.5px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`• ${dText}`, summaryStartX + 16, curDetailY);

        ctx.fillStyle = '#059669';
        ctx.font = 'bold 12px Arial, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`- ${new Intl.NumberFormat('vi-VN').format(pd.amount)} đ`, summaryStartX + panelWidth - 12, curDetailY);

        curDetailY += 18;
      });
    }

    if (totals.paidBreakdownNote) {
      ctx.fillStyle = '#047857';
      ctx.font = 'italic 10.5px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(totals.paidBreakdownNote, summaryStartX + panelWidth - 12, curDetailY);
    }
    curSummaryY += thisBoxHeight;
  }

  // 4. Còn lại phải thu (hoặc Khách trả thừa nếu finalDebt < 0)
  const isOverpaidFinal = (totals.finalDebt || 0) < 0;
  ctx.fillStyle = isOverpaidFinal ? '#F0F9FF' : '#EFF6FF';
  ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.strokeStyle = isOverpaidFinal ? '#7DD3FC' : '#93C5FD';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.fillStyle = isOverpaidFinal ? '#0369A1' : '#1E3A8A';
  ctx.font = 'bold 14.5px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(isOverpaidFinal ? 'KHÁCH TRẢ THỪA:' : 'CÒN LẠI PHẢI THU:', summaryStartX + summaryColLeft, curSummaryY + summaryRowHeight / 2);
  ctx.fillStyle = isOverpaidFinal ? '#0369A1' : (totals.finalDebt > 0 ? '#DC2626' : '#059669');
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(Math.abs(totals.finalDebt || 0))} đ`, summaryStartX + panelWidth - 12, curSummaryY + summaryRowHeight / 2);
  }

  return canvas.toDataURL('image/png');
};

// Helper dựng danh sách ngày rút gọn cho Trang Tóm Tắt (mỗi ngày 1 dòng: số loại, tổng kg, tiền trả, thành tiền ròng)
const buildSummaryDaysForCover = (sortedDays = []) => {
  return sortedDays.map((day) => {
    const meatEntries = (day.entries || []).filter((e) => e.type === 'MEAT' || e.type === 'DELIVERY');
    const returnEntries = (day.entries || []).filter((e) => e.type === 'RETURN');
    const meatTotal = meatEntries.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
    const returnTotal = returnEntries.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
    const hasKg = meatEntries.some((e) => e.quantity != null && !isNaN(Number(e.quantity)));
    const totalKg = meatEntries.reduce((s, e) => s + (Number(e.quantity) || 0), 0);
    const roundedKg = Math.round(totalKg * 100) / 100;

    let label = hasKg ? `${meatEntries.length} loại` : 'TIỀN HÀNG';
    if (returnTotal > 0) {
      label += ` · trả ${new Intl.NumberFormat('vi-VN').format(Math.round(returnTotal))}`;
    }

    return {
      ...day,
      entries: [
        {
          type: 'MEAT',
          isQuick: !hasKg,
          name: label,
          quantity: hasKg ? roundedKg : null,
          price: null,
          amount: Math.max(0, meatTotal - returnTotal),
          customerName: null,
        },
      ],
    };
  });
};

// Helper vẽ bộ ảnh công nợ theo đúng số ảnh người dùng chọn (mặc định 1 = không tự động chia):
// - splitCount = 1: xuất 1 ảnh duy nhất (giữ bố cục chuẩn Portal)
// - splitCount >= 2: chia đều các ngày theo số dòng thành đúng splitCount ảnh 1 cột, ảnh cuối cùng có khối tổng tiền
const drawInvoicePages = (
  sortedDays = [],
  totals = {},
  customerName = '',
  fromDateStr = '',
  toDateStr = '',
  timePresetLabel = '',
  branchList = [],
  isChainViewAll = false,
  splitCount = 1
) => {
  if (typeof document === 'undefined' || !sortedDays || sortedDays.length === 0) return [];

  const parsedCount = parseInt(splitCount, 10);
  const targetPages = Math.max(1, Math.min(sortedDays.length, isNaN(parsedCount) ? 1 : parsedCount));

  // Mặc định 1 ảnh duy nhất (không tự động chia)
  if (targetPages <= 1) {
    const singleUrl = drawInvoiceSinglePage(sortedDays, {
      totals,
      customerName,
      fromDateStr,
      toDateStr,
      timePresetLabel,
      branchList,
      showSummary: true,
      pageNo: 1,
      pageCount: 1,
      isSummaryPage: false,
      allowTwoColumns: true,
    });
    return singleUrl ? [singleUrl] : [];
  }

  // Chia đều các ngày vào đúng targetPages ảnh dựa theo tổng số dòng để mỗi ảnh cân đối
  const totalRows = sortedDays.reduce((sum, d) => sum + (d.entries?.length || 1), 0);
  const pages = [];
  let cursor = 0;

  for (let p = 0; p < targetPages; p++) {
    const remainingPages = targetPages - p;
    const remainingDays = sortedDays.length - cursor;
    if (remainingPages === 1) {
      pages.push(sortedDays.slice(cursor));
      break;
    }

    const remainingRows = sortedDays.slice(cursor).reduce((sum, d) => sum + (d.entries?.length || 1), 0);
    const targetRowsThisPage = remainingRows / remainingPages;
    const maxTake = remainingDays - (remainingPages - 1); // Chừa ít nhất 1 ngày cho mỗi trang sau

    let take = 1;
    let accRows = sortedDays[cursor].entries?.length || 1;
    while (take < maxTake) {
      const nextRows = sortedDays[cursor + take].entries?.length || 1;
      if (Math.abs(accRows + nextRows - targetRowsThisPage) <= Math.abs(accRows - targetRowsThisPage)) {
        accRows += nextRows;
        take += 1;
      } else {
        break;
      }
    }

    pages.push(sortedDays.slice(cursor, cursor + take));
    cursor += take;
  }

  const urls = [];
  pages.forEach((pDays, idx) => {
    const isLast = idx === pages.length - 1;
    const pageUrl = drawInvoiceSinglePage(pDays, {
      totals,
      customerName,
      fromDateStr,
      toDateStr,
      timePresetLabel,
      branchList,
      showSummary: isLast,
      pageNo: idx + 1,
      pageCount: pages.length,
      isSummaryPage: false,
      allowTwoColumns: true,
    });
    if (pageUrl) urls.push(pageUrl);
  });

  return urls;
};

// Giữ tương thích ngược cho các nơi chỉ lấy 1 ảnh đầu tiên
const drawInvoiceCanvas = (sortedDays, totals, customerName, fromDateStr = '', toDateStr = '', timePresetLabel = '', branchList = [], isChainViewAll = false, splitCount = 1) => {
  const pages = drawInvoicePages(sortedDays, totals, customerName, fromDateStr, toDateStr, timePresetLabel, branchList, isChainViewAll, splitCount);
  return pages[0] || null;
};

// Helper tổng hợp 1 bước: chuẩn hóa dữ liệu + vẽ bộ ảnh công nợ theo số ảnh tự chọn (mặc định 1 ảnh)
export const generatePortalStyleDebtImage = ({
  transactions = [],
  payments = [],
  customer = null,
  fromDateStr = '',
  toDateStr = '',
  sortOrder = 'asc',
  timePresetLabel = '',
  branchList = [],
  isChainViewAll = false,
  splitCount = 1,
}) => {
  const custDebt = customer?.debt ?? null;
  const roundQty1Decimal = Boolean(customer?.roundQty1Decimal);
  const addExtra5Percent = Boolean(customer?.addExtra5Percent);
  const activeBranches = branchList.length > 0 ? branchList : (customer ? [customer] : []);
  const invoiceData = buildInvoiceRows(
    transactions,
    payments,
    fromDateStr,
    toDateStr,
    sortOrder,
    activeBranches,
    custDebt,
    roundQty1Decimal,
    addExtra5Percent
  );
  if (!invoiceData?.sortedDays || invoiceData.sortedDays.length === 0) {
    return { dataUrl: null, imageUrls: [], invoiceData };
  }
  const imageUrls = drawInvoicePages(
    invoiceData.sortedDays,
    invoiceData.totals,
    customer?.name || '',
    fromDateStr,
    toDateStr,
    timePresetLabel,
    activeBranches,
    isChainViewAll,
    splitCount
  );
  return { dataUrl: imageUrls[0] || null, imageUrls, invoiceData };
};

export {
  parseDDMMYYYY,
  isReturnPayment,
  parseReturnItems,
  getEffectivePaymentInfo,
  getRestaurantRank,
  getRestaurantColor,
  formatJoinList,
  formatBatchAmount,
  isDaySummaryEntry,
  buildInvoiceRows,
  drawInvoicePages,
  drawInvoiceCanvas,
};
