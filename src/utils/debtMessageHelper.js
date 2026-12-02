// meat-management-fe/src/utils/debtMessageHelper.js

/**
 * Kiểm tra xem khách hàng có phải là "Chị Tuyết (Toàn Nga Thái Dũng)" hay không
 */
export const isChiTuyetToanNgaCustomer = (customer) => {
  if (!customer) return false;
  if (customer === '585fa225-f5e2-407d-89ea-c0afecc8263b' || customer?.id === '585fa225-f5e2-407d-89ea-c0afecc8263b') {
    return true;
  }
  const raw = typeof customer === 'string'
    ? customer
    : `${customer.name || ''} ${customer.customerName || ''} ${customer.label || ''} ${customer.phone || ''} ${customer.note || ''} ${customer.alias || ''}`;

  const norm = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();

  // Nhận diện nếu có "tuyet" và kết hợp các từ khóa liên quan
  const hasTuyet = norm.includes('tuyet');
  const hasKeywords =
    norm.includes('toan') ||
    norm.includes('nga') ||
    norm.includes('thai') ||
    norm.includes('dung');

  if (hasTuyet && hasKeywords) return true;
  if (norm.includes('toan nga') || norm.includes('thai dung')) return true;
  if (norm === 'chi tuyet' || norm === 'tuyet' || norm.startsWith('chi tuyet(') || norm.startsWith('chi tuyet (')) return true;

  return false;
};

/**
 * Chuẩn hóa chuỗi text tiếng Việt không dấu
 */
const normalizeText = (str) => {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
};

/**
 * Phân loại nhóm sản phẩm riêng cho khách hàng Chị Tuyết:
 * - "thăn": gồm các món tái + thăn
 * - Các loại thịt khác (gân, bắp, sườn, xương, đuôi, tim, cật, mỡ...): tách thành từng món riêng
 * - "bò": gồm các món lạm + chín (+ nạm, vai lạm) hoặc thịt bò chung
 */
export const getChiTuyetProductGroup = (productName) => {
  const norm = normalizeText(productName);
  if (!norm) return 'bò';

  // 1. Nhóm thăn (tái + thăn)
  if (norm.includes('tai') || norm.includes('than')) {
    return 'thăn';
  }

  // 2. Các loại thịt khác tách riêng trước khi xét bò chung:
  if (norm.includes('gan')) return 'gân';
  if (norm.includes('bap')) return 'bắp';
  if (norm.includes('suon')) return 'sườn';
  if (norm.includes('xuong') || norm.includes('xg')) return 'xương';
  if (norm.includes('duoi')) return 'đuôi';
  if (norm.includes('tim')) return 'tim';
  if (norm.includes('cat')) return 'cật';
  if (norm.includes('mo')) return 'mỡ';
  if (norm.includes('tiet')) return 'tiết';
  if (norm.includes('sach')) return 'sách';

  // 3. Nhóm bò (lạm, chín, nạm, vai lạm)
  if (norm.includes('lam') || norm.includes('chin') || norm.includes('nam') || norm.includes('vai lam')) {
    return 'bò';
  }

  // Nếu chỉ là 'bò', 'thịt bò', 'vai bò', 'vai' mà không rơi vào các món riêng trên
  if (norm === 'bo' || norm === 'thit bo' || norm === 'bo vai' || norm === 'thit vai' || norm === 'vai') {
    return 'bò';
  }

  // 4. Các loại thịt còn lại khác: làm sạch tiền tố 'thịt', hậu tố 'bò' để lấy tên ngắn gọn
  let clean = (productName || '').trim().toLowerCase();
  clean = clean.replace(/^thịt\s+/i, '').replace(/^thịt\s+bò\s+/i, '').replace(/\s+bò$/i, '').trim();
  return clean || 'bò';
};

/**
 * Định dạng số cân gọn gàng (23 thay vì 23.0, 11.8, 2.85, 14.53, 2.145)
 * Giữ tối đa 3 chữ số thập phân nếu có số lẻ từ cân điện tử (như 2.145, 2.375),
 * tự động bỏ các số 0 thừa ở cuối để không làm lệch phép tính vế trái và vế phải.
 */
const formatQty = (num) => {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return parseFloat(Number(num).toFixed(3)).toString();
};

/**
 * Kiểm tra xem một bản ghi payment có phải là trả lại hàng / nhập hàng hay không
 */
const isReturnPaymentRecord = (item) => {
  if (!item) return false;
  if (item.type === 'debt') return false;
  const note = (item.note || item.rawObj?.note || '').toLowerCase();
  const details = (item.details || item.rawObj?.details || '').toLowerCase();
  const hasReturnTag = (str) =>
    str.includes('[trả]') ||
    str.includes('[nhập]') ||
    str.includes('[trả lại hàng]') ||
    str.includes('[trả hàng nhanh]') ||
    str.includes('[trả hàng]') ||
    str.includes('[nhập hàng]') ||
    str.includes('trả hàng') ||
    str.includes('trả lại');
  return hasReturnTag(note) || hasReturnTag(details);
};

/**
 * Cấu hình tạo tin nhắn công nợ ĐẶC BIỆT RIÊNG cho khách hàng Chị Tuyết (Toàn Nga Thái Dũng)
 * Định dạng chuẩn theo yêu cầu:
 * 17/9
 * bò(145): 22.44+31.2-6.69=6808
 * thăn(255): 3.53=900
 * gân(100): 11.48=1148
 * tổng 8856
 */
export const buildChiTuyetDailyMessage = (dateKey, transList = [], payList = [], cust = null) => {
  if (!dateKey) return '';

  // Chuẩn hóa ngày hiển thị dạng DD/MM (ví dụ: 10/10)
  let cleanDateKey = dateKey || '';
  if (cleanDateKey.includes('-')) {
    const parts = cleanDateKey.split('-');
    if (parts.length === 3) cleanDateKey = `${parts[2]}/${parts[1]}`;
  }
  const [dStr, mStr] = cleanDateKey.split('/');
  const dayHeader = (dStr && mStr) ? `${parseInt(dStr, 10)}/${parseInt(mStr, 10)}` : cleanDateKey;

  // Bảng gom nhóm các món: 'bò' và 'thăn' kèm theo mảng lưu đơn giá riêng
  const groups = {
    'bò': { posQuantities: [], retQuantities: [], amount: 0, prices: [] },
    'thăn': { posQuantities: [], retQuantities: [], amount: 0, prices: [] },
  };

  let totalPayment = 0;
  const unallocatedReturns = [];

  // Kiểm tra nếu transList truyền vào trực tiếp là danh sách entries của ngày (từ Portal hoặc Day Object)
  const isDirectEntries = Array.isArray(transList) && transList.length > 0 && transList.some((it) => it && (it.type === 'MEAT' || it.type === 'DELIVERY' || it.type === 'RETURN'));

  if (isDirectEntries) {
    transList.forEach((e) => {
      if (!e) return;
      if (e.type === 'DAY_TOTAL' || e.type === 'DAY_PARTIAL_PAID' || e.type === 'DAY_PARTIAL_REMAINING' || e.type === 'PAYMENT') return;

      const isRet = e.type === 'RETURN' || (e.amount && Number(e.amount) < 0) || (e.quantity && Number(e.quantity) < 0);
      const q = Math.abs(parseFloat(e.quantity || 0));
      const p = parseFloat(e.price || 0);
      const amt = Math.abs(parseFloat(e.amount || 0));
      const rawName = e.name || e.productName || 'Thịt';

      const groupKey = getChiTuyetProductGroup(rawName);
      if (!groups[groupKey]) {
        groups[groupKey] = { posQuantities: [], retQuantities: [], amount: 0, prices: [] };
      }

      if (p > 0) {
        const priceK = Math.round(p / 1000);
        if (!groups[groupKey].prices.includes(priceK)) {
          groups[groupKey].prices.push(priceK);
        }
      }

      if (isRet) {
        if (q > 0) {
          groups[groupKey].retQuantities.push(q);
        } else if (amt > 0) {
          unallocatedReturns.push({ amount: amt, note: rawName });
        }
        groups[groupKey].amount -= amt;
      } else {
        if (q > 0) {
          groups[groupKey].posQuantities.push(q);
        }
        groups[groupKey].amount += amt;
      }
    });
  } else {
    const dayTrans = (transList || []).filter((t) => {
      const d = new Date(t.date);
      const dd = d.getDate().toString().padStart(2, '0');
      const mm = (d.getMonth() + 1).toString().padStart(2, '0');
      const yyyy = d.getFullYear();
      const keyWithYear = `${dd}/${mm}/${yyyy}`;
      const keyWithoutYear = `${dd}/${mm}`;
      return keyWithYear === cleanDateKey || keyWithoutYear === cleanDateKey;
    });

    const dayPays = (payList || []).filter((p) => {
      const d = new Date(p.paidAt);
      const dd = d.getDate().toString().padStart(2, '0');
      const mm = (d.getMonth() + 1).toString().padStart(2, '0');
      const yyyy = d.getFullYear();
      const keyWithYear = `${dd}/${mm}/${yyyy}`;
      const keyWithoutYear = `${dd}/${mm}`;
      return keyWithYear === cleanDateKey || keyWithoutYear === cleanDateKey;
    });

    if (dayTrans.length === 0 && dayPays.length === 0) {
      return `${dayHeader}\n(Không có phát sinh giao dịch công nợ)`;
    }

    // 1. Gom các món từ đơn hàng trong ngày
    dayTrans.forEach((t) => {
      const transTotal = parseFloat(t.amount || t.totalAmount || 0);

      if (t.items && t.items.length > 0) {
        t.items.forEach((item) => {
          const q = parseFloat(item.quantity || 0);
          const p = parseFloat(item.price || 0);
          const amt = parseFloat(item.amount !== undefined && item.amount !== null ? item.amount : (item.total !== undefined ? item.total : q * p));
          const name = item.product?.name || item.productName || item.rawName || 'Thịt';

          const groupKey = getChiTuyetProductGroup(name);
          if (!groups[groupKey]) {
            groups[groupKey] = { posQuantities: [], retQuantities: [], amount: 0, prices: [] };
          }

          // Lưu đơn giá nghìn đồng (ví dụ 145000 -> 145, 255000 -> 255)
          if (p > 0) {
            const priceK = Math.round(p / 1000);
            if (!groups[groupKey].prices.includes(priceK)) {
              groups[groupKey].prices.push(priceK);
            }
          }

          if (q < 0) {
            groups[groupKey].retQuantities.push(Math.abs(q));
            groups[groupKey].amount -= Math.abs(amt);
          } else {
            groups[groupKey].posQuantities.push(q);
            groups[groupKey].amount += amt;
          }
        });
      } else {
        // Nếu không có items chi tiết, mặc định vào nhóm bò
        groups['bò'].amount += transTotal;
      }
    });

    // 2. Phân loại và khử trùng lặp các khoản trả lại hàng trong ngày
    const returnPays = [];
    const normalPays = [];

    dayPays.forEach((p) => {
      if (isReturnPaymentRecord(p)) {
        returnPays.push(p);
      } else {
        normalPays.push(p);
      }
    });

    // Lọc de-duplicate: nếu có 2 khoản trả hàng cùng số tiền, ưu tiên khoản có ghi rõ chi tiết số kg/tên thịt
    const deduplicatedReturnPays = [];
    returnPays.forEach((p) => {
      const pAmt = Math.round(parseFloat(p.amount || 0));
      const pNote = (p.note || '').trim();
      const cleanNote = pNote.replace(/\[Trả lại hàng\]|\[Trả hàng nhanh\]|\[Trả hàng\]|\[Nhập hàng\]|\[TRẢ\]|\[NHẬP\]/gi, '').trim();
      const hasDetail = /[\d]+[.,]?[\d]*\s*(?:kg|kilo)?/i.test(cleanNote);

      if (!hasDetail) {
        const hasBetterDuplicate = returnPays.some((other) => {
          if (other === p) return false;
          const otherAmt = Math.round(parseFloat(other.amount || 0));
          if (Math.abs(otherAmt - pAmt) > 100) return false;
          const otherClean = (other.note || '').replace(/\[Trả lại hàng\]|\[Trả hàng nhanh\]|\[Trả hàng\]|\[Nhập hàng\]|\[TRẢ\]|\[NHẬP\]/gi, '').trim();
          return /[\d]+[.,]?[\d]*\s*(?:kg|kilo)?/i.test(otherClean);
        });

        if (hasBetterDuplicate) {
          return; // Bỏ qua bản ghi chung chung vì đã có bản ghi chi tiết số kg
        }
      }

      const isExactDup = deduplicatedReturnPays.some((existing) => {
        if (existing.id && p.id && existing.id === p.id) return true;
        const exAmt = Math.round(parseFloat(existing.amount || 0));
        return Math.abs(exAmt - pAmt) < 100 && (existing.note || '').trim() === pNote;
      });

      if (!isExactDup) {
        deduplicatedReturnPays.push(p);
      }
    });

    // Gom các khoản trả lại hàng đã khử trùng lặp
    deduplicatedReturnPays.forEach((p) => {
      const amt = parseFloat(p.amount || 0);
      const note = p.note || '';
      const clean = note.replace(/\[Trả lại hàng\]|\[Trả hàng nhanh\]|\[Trả hàng\]|\[Nhập hàng\]|\[TRẢ\]|\[NHẬP\]/gi, '').trim();

      // Tách theo các món nếu ghi chú có nhiều món phân tách bằng dấu phẩy
      const parts = clean ? clean.split(/,\s*(?=[a-zA-Z\d\u00C0-\u1EF9])/) : [];
      let parsedAny = false;

      parts.forEach((part) => {
        let qty = null;
        const explicitKgMatch = part.match(/([\d]+[.,][\d]+|[\d]+)\s*kg/i);
        const startQtyMatch = part.match(/^([\d]+[.,][\d]+|[\d]+)/);
        const kgMatch = part.match(/([\d]+[.,][\d]+|[\d]+)\s*(?:kg|kilo)?/i);

        if (explicitKgMatch) {
          qty = parseFloat(explicitKgMatch[1].replace(',', '.'));
        } else if (startQtyMatch) {
          qty = parseFloat(startQtyMatch[1].replace(',', '.'));
        } else if (kgMatch) {
          qty = parseFloat(kgMatch[1].replace(',', '.'));
        }

        const amtMatch = part.match(/\(\s*([\d.,]+)\s*(?:đ|₫|VND)?\s*\)\s*$/i);
        const itemAmt = amtMatch
          ? parseFloat(amtMatch[1].replace(/\./g, '').replace(/,/g, ''))
          : (parts.length === 1 ? amt : 0);

        const groupKey = getChiTuyetProductGroup(part);
        if (!groups[groupKey]) {
          groups[groupKey] = { posQuantities: [], retQuantities: [], amount: 0, prices: [] };
        }

        if (qty && qty > 0) {
          groups[groupKey].retQuantities.push(qty);
          parsedAny = true;
        }
        groups[groupKey].amount -= itemAmt;
      });

      if (!parsedAny) {
        // Nếu hoàn toàn không có số cân, tách thành dòng giảm trừ riêng chứ KHÔNG trừ ngầm vào nhóm bò
        unallocatedReturns.push({ amount: amt, note: clean || 'Trả lại hàng' });
      }
    });

    // Gom các khoản thanh toán bình thường (tiền mặt, chuyển khoản...)
    normalPays.forEach((p) => {
      totalPayment += parseFloat(p.amount || 0);
    });
  }

  const lines = [];
  lines.push(dayHeader);

  // Thứ tự hiển thị ưu tiên: 'bò' trước, 'thăn' sau, rồi đến các nhóm khác nếu có
  const orderedKeys = Object.keys(groups).sort((a, b) => {
    if (a === 'bò') return -1;
    if (b === 'bò') return 1;
    if (a === 'thăn') return -1;
    if (b === 'thăn') return 1;
    return a.localeCompare(b);
  });

  let sumDisplayedK = 0;

  orderedKeys.forEach((key) => {
    const g = groups[key];
    const hasData = g.posQuantities.length > 0 || g.retQuantities.length > 0 || g.amount !== 0;
    if (!hasData) return;

    const posStr = g.posQuantities.map(formatQty).join('+');
    const retStr = g.retQuantities.map((q) => `-${formatQty(q)}`).join('');
    let formula = '';

    if (posStr && retStr) {
      formula = `${posStr}${retStr}`;
    } else if (posStr) {
      formula = posStr;
    } else if (retStr) {
      formula = retStr;
    }

    // Xác định đơn giá riêng hiển thị trong ngoặc: bò(145), thăn(255), gân(100)...
    let priceK = null;
    if (key === 'bò') {
      if (g.prices.includes(145)) priceK = 145;
      else if (g.prices.length > 0) priceK = g.prices[0];
      else priceK = 145;
    } else if (key === 'thăn') {
      if (g.prices.includes(255)) priceK = 255;
      else if (g.prices.length > 0) priceK = g.prices[0];
      else priceK = 255;
    } else {
      if (g.prices && g.prices.length > 0) {
        priceK = g.prices[0];
      }
    }

    const label = priceK ? `${key}(${priceK})` : key;

    if (formula) {
      // ── QUY TẮC BẢO ĐẢM NHẤT QUÁN TOÁN HỌC (MATHEMATICAL CONSISTENCY) ──
      // Vế trái (công thức số cân) và Vế phải (thành tiền sau dấu =) BẮT BUỘC PHẢI KHỚP NHAU 100%
      // Tính toán dựa trên chính các số cân đã được format hiển thị ở vế trái
      const displayedPosQuantities = g.posQuantities.map((q) => parseFloat(formatQty(q)));
      const displayedRetQuantities = g.retQuantities.map((q) => parseFloat(formatQty(q)));
      const totalPos = displayedPosQuantities.reduce((sum, v) => sum + (parseFloat(v) || 0), 0);
      const totalRet = displayedRetQuantities.reduce((sum, v) => sum + (parseFloat(v) || 0), 0);
      const netQty = totalPos - totalRet;

      let calculatedAmountK = 0;
      if (priceK > 0) {
        calculatedAmountK = Math.round(netQty * priceK);
      } else {
        calculatedAmountK = Math.round(g.amount / 1000);
      }

      sumDisplayedK += calculatedAmountK;
      lines.push(`${label}: ${formula}=${calculatedAmountK}`);
    } else if (g.amount !== 0) {
      const groupAmountK = Math.round(g.amount / 1000);
      sumDisplayedK += groupAmountK;
      lines.push(`${label}: ${groupAmountK}`);
    }
  });

  // Hiển thị các khoản trả lại hàng không có số cân (nếu có) thành dòng riêng biệt, minh bạch
  let unallocatedReturnKTotal = 0;
  unallocatedReturns.forEach((ret) => {
    const retK = Math.round(ret.amount / 1000);
    if (retK > 0) {
      unallocatedReturnKTotal += retK;
      lines.push(`- Trả hàng: -${retK}`);
    }
  });

  // Hàng tổng tiền thịt trong ngày: 'tổng [tiền_nghìn_đồng]'
  const dailyMeatTotalK = sumDisplayedK - unallocatedReturnKTotal;
  lines.push(`tổng ${dailyMeatTotalK}`);

  return lines.join('\n');
};
