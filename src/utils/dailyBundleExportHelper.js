// meat-management-fe/src/utils/dailyBundleExportHelper.js
import { Platform } from 'react-native';
import { api } from '../api/client';
import { downloadOrShareMultipleImages, isMobileDevice } from './imageShareHelper';
import { showGlobalToast } from '../store/toastStore';
import { isReturnPayment, parseReturnItems } from './debtAllocationHelper';
import { cleanDisplayNote, stripDirectSupplierPrefix } from './cleanNote';

// Định dạng hiển thị tiền VNĐ
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
  })
    .format(amount || 0)
    .replace('₫', 'đ');
};

// Chuyển đổi chuỗi ngày sang dạng DD/MM/YYYY (chuẩn giờ VN UTC+7)
const toDateKey = (dateInput) => {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
      return trimmed;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [yyyy, mm, dd] = trimmed.split('-');
      return `${dd}/${mm}/${yyyy}`;
    }
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const vnTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vnTime.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

// Helper trích xuất ngày cụ thể của khoản tiền thanh toán để hiển thị: "ĐÃ THU (DD/MM/YYYY)"
const extractPaymentTargetDate = (p, fallbackDateStr) => {
  if (!p) return fallbackDateStr || '';
  const note = (p.note || '').trim();

  // 1. Khớp cụm "Thanh toán nợ ngày DD/MM/YYYY" hoặc "ngày DD/MM/YYYY"
  const dateWithYearMatch = note.match(/(?:thanh toán|trả nợ|thu nợ|nợ)?\s*(?:từ ngày|ngày)\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (dateWithYearMatch) {
    const parts = dateWithYearMatch[1].split('/');
    const dd = parts[0].padStart(2, '0');
    const mm = parts[1].padStart(2, '0');
    const yyyy = parts[2];
    return `${dd}/${mm}/${yyyy}`;
  }

  // 2. Khớp cụm "Thanh toán nợ Tháng MM/YYYY" hoặc "Tháng MM/YYYY"
  const monthMatch = note.match(/(?:thanh toán|trả nợ|thu nợ|nợ)?\s*tháng\s*(\d{1,2}\/\d{4})/i);
  if (monthMatch) {
    return `Tháng ${monthMatch[1]}`;
  }

  // 3. Khớp cụm "ngày DD/MM" (không có năm)
  const dateNoYearMatch = note.match(/(?:thanh toán|trả nợ|thu nợ|nợ)?\s*(?:từ ngày|ngày)\s*(\d{1,2}\/\d{1,2})/i);
  if (dateNoYearMatch) {
    const parts = dateNoYearMatch[1].split('/');
    const dd = parts[0].padStart(2, '0');
    const mm = parts[1].padStart(2, '0');
    const defaultYear = fallbackDateStr ? fallbackDateStr.split('/')[2] : new Date().getFullYear();
    return `${dd}/${mm}/${defaultYear}`;
  }

  // 4. Khớp bất kỳ chuỗi DD/MM/YYYY nào trong ghi chú
  const anyDateMatch = note.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
  if (anyDateMatch) {
    const parts = anyDateMatch[1].split('/');
    const dd = parts[0].padStart(2, '0');
    const mm = parts[1].padStart(2, '0');
    const yyyy = parts[2];
    return `${dd}/${mm}/${yyyy}`;
  }

  // 5. Fallback về ngày thực tế của khoản thanh toán (paidAt hoặc createdAt hoặc date)
  const pDate = p.paidAt || p.createdAt || p.date;
  if (pDate) {
    const d = new Date(pDate);
    if (!isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  return fallbackDateStr || '';
};

// Helper bẻ dòng text dài trong ô bảng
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

/**
 * ── 1. VẼ ẢNH BÁO CÁO CÔNG NỢ NGÀY DẠNG BẢNG KẺ CHI TIẾT CHUẨN KẾ TOÁN (HTML5 Canvas - GIỐNG ẢNH 2) ──
 */
export const generateDailyDebtImage = ({ selectedDate, transactions, payments }) => {
  if (typeof document === 'undefined') return null;

  try {
    // 1. Lọc toàn bộ giao dịch mua hàng, trả hàng và thanh toán theo ngày đã chọn
    const dayTransactions = (transactions || []).filter((t) => toDateKey(t.date) === selectedDate);
    const dayPayments = (payments || []).filter((p) => toDateKey(p.paidAt) === selectedDate);

    // 2. Gom nhóm theo từng Khách hàng
    const customerMap = {};
    let totalMeatAmount = 0;
    let totalReturnAmount = 0;
    let totalPaymentAmount = 0;

    // 2.1. Thêm các món hàng từ giao dịch (Transactions)
    dayTransactions.forEach((t) => {
      const cId = t.customerId || (t.customer?.name || 'Khách vãng lai');
      const cName = t.customer?.name || 'Khách vãng lai';

      if (!customerMap[cId]) {
        customerMap[cId] = {
          id: cId,
          name: cName,
          entries: [],
        };
      }

      const amt = parseFloat(t.totalAmount || 0);

      if (t.items && t.items.length > 0) {
        t.items.forEach((item) => {
          const q = parseFloat(item.quantity);
          const p = parseFloat(item.price);
          const itemAmt = parseFloat(item.amount) || Math.round((q || 0) * (p || 0));
          const rawName = item.product?.name || item.productName || 'Thịt';
          const isQuick = rawName === 'Tiền hàng' || rawName.toLowerCase().startsWith('tiền') || t.note === 'Ghi nợ nhanh';

          totalMeatAmount += itemAmt;
          customerMap[cId].entries.push({
            type: 'DELIVERY',
            name: isQuick ? 'TIỀN HÀNG' : rawName.toUpperCase(),
            quantity: isQuick ? null : (isNaN(q) ? null : q),
            price: isQuick ? null : (isNaN(p) ? null : p),
            amount: itemAmt,
          });
        });
      } else {
        // Ghi nợ nhanh
        totalMeatAmount += amt;
        const noteName = (t.note && t.note !== 'Ghi nợ nhanh') ? t.note : 'TIỀN HÀNG';
        customerMap[cId].entries.push({
          type: 'DELIVERY',
          name: noteName.toUpperCase(),
          quantity: null,
          price: null,
          amount: amt,
        });
      }
    });

    // 2.2. Thêm các khoản thanh toán / trả hàng từ payments (tự gom các khoản thu nợ nhiều ngày trong cùng 1 đợt thành 1 dòng tổng gọn gàng)
    const paymentBatchBucketsByCustomer = {};

    // Helper phân tích chuỗi ngày DD/MM/YYYY thành mốc thời gian sắp xếp tăng dần
    const parseVNDateSortKey = (dateStr) => {
      const m = String(dateStr || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!m) return Number.MAX_SAFE_INTEGER;
      return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
    };

    dayPayments.forEach((p) => {
      const cId = p.customerId || (p.customer?.name || 'Khách vãng lai');
      const cName = p.customer?.name || 'Khách vãng lai';

      if (!customerMap[cId]) {
        customerMap[cId] = {
          id: cId,
          name: cName,
          entries: [],
        };
      }

      const amt = parseFloat(p.amount || 0);
      const isReturn = isReturnPayment(p);

      if (isReturn) {
        totalReturnAmount += amt;
        const returnItems = parseReturnItems(p.note, amt);
        returnItems.forEach((ritem) => {
          customerMap[cId].entries.push(ritem);
        });
      } else {
        totalPaymentAmount += amt;
        const targetDate = extractPaymentTargetDate(p, selectedDate);
        const { coreNote } = stripDirectSupplierPrefix(p.note || '');
        const rawNoteStr = String(p.note || '');
        const offsetPairMatch = rawNoteStr.match(/\[offsetPairId:([a-f0-9\-]+)\]/i);
        const batchSplitIdx = coreNote.indexOf(' - ');
        const isPerDayBatchNote = /^Thanh toán (?:nợ\s+)?ngày \d{1,2}\/\d{1,2}\/\d{4}$/i.test(coreNote);

        let batchKey = null;
        if (batchSplitIdx !== -1) {
          batchKey = `BATCH__${coreNote.slice(batchSplitIdx + 3).trim()}`;
        } else if (isPerDayBatchNote) {
          if (offsetPairMatch) {
            // Gom chính xác 100% các ngày thuộc cùng 1 đợt cấn trừ 2 đầu với NCC
            batchKey = `DAYBATCH_OFFSET__${offsetPairMatch[1].toLowerCase()}`;
          } else {
            const createdMs = new Date(p.createdAt || p.paidAt).getTime();
            const minuteBucket = !isNaN(createdMs) ? Math.floor(createdMs / 60000) : 0;
            batchKey = `DAYBATCH__${minuteBucket}`;
          }
        }

        if (!batchKey) {
          const paymentName = targetDate ? `ĐÃ THU (${targetDate})` : 'ĐÃ THU';
          customerMap[cId].entries.push({
            type: 'PAYMENT',
            name: paymentName,
            quantity: null,
            price: null,
            amount: amt,
          });
        } else {
          if (!paymentBatchBucketsByCustomer[cId]) {
            paymentBatchBucketsByCustomer[cId] = {};
          }
          if (!paymentBatchBucketsByCustomer[cId][batchKey]) {
            const entry = {
              type: 'PAYMENT',
              name: targetDate ? `ĐÃ THU (${targetDate})` : 'ĐÃ THU',
              quantity: null,
              price: null,
              amount: 0,
            };
            paymentBatchBucketsByCustomer[cId][batchKey] = {
              entry,
              targetDates: [],
              count: 0,
            };
            customerMap[cId].entries.push(entry);
          }
          const bucket = paymentBatchBucketsByCustomer[cId][batchKey];
          bucket.entry.amount += amt;
          bucket.count += 1;
          if (targetDate) {
            bucket.targetDates.push(targetDate);
          }
        }
      }
    });

    // Cập nhật nhãn dải ngày gọn đẹp cho các đợt thanh toán gom từ 2 ngày trở lên (vd: ĐÃ THU (15/12 - 22/12/2026))
    Object.values(paymentBatchBucketsByCustomer).forEach((bucketsMap) => {
      Object.values(bucketsMap).forEach((bucket) => {
        if (bucket.count <= 1) return;
        const uniqueDates = Array.from(new Set(bucket.targetDates)).sort(
          (a, b) => parseVNDateSortKey(a) - parseVNDateSortKey(b)
        );
        if (uniqueDates.length >= 2) {
          const first = uniqueDates[0];
          const last = uniqueDates[uniqueDates.length - 1];
          const mFirst = first.match(/^(\d{1,2}\/\d{1,2})\/(\d{4})$/);
          const mLast = last.match(/^(\d{1,2}\/\d{1,2})\/(\d{4})$/);
          if (mFirst && mLast && mFirst[2] === mLast[2]) {
            bucket.entry.name = `ĐÃ THU (${mFirst[1]} - ${mLast[1]}/${mLast[2]})`;
          } else {
            bucket.entry.name = `ĐÃ THU (${first} - ${last})`;
          }
        } else if (uniqueDates.length === 1) {
          bucket.entry.name = `ĐÃ THU (${uniqueDates[0]})`;
        } else {
          bucket.entry.name = `ĐÃ THU (${bucket.count} NGÀY)`;
        }
      });
    });

    // Lọc các khách hàng có dữ liệu phát sinh
    const activeCustomers = Object.values(customerMap).filter((c) => c.entries && c.entries.length > 0);
    // Sắp xếp theo tên khách hàng tiếng Việt
    const sortedCustomers = activeCustomers.sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    const finalRemaining = Math.max(0, totalMeatAmount - totalReturnAmount - totalPaymentAmount);

    // Nếu không có bất kỳ giao dịch nào trong ngày
    if (sortedCustomers.length === 0) {
      return null;
    }

    const totalEntriesCount = sortedCustomers.reduce((sum, c) => sum + c.entries.length, 0);

    // ─── THIẾT KẾ BẢNG VẼ CANVAS CHUẨN ĐỒ HỌA CAO CẤP (ĐỒNG BỘ CHỐNG DẢI ĐEN 2 BÊN TRÊN MOBILE) ───
    const startX = 20;
    // Cột: [Khách hàng: 130px, Tên hàng: 220px, SL (KG): 65px, Đơn giá: 95px, Thành tiền: 130px]
    const colWidths = [130, 220, 65, 95, 130];
    const panelWidth = colWidths.reduce((a, b) => a + b, 0); // 640px
    const panelGap = 14;

    // Nếu > 8 khách hoặc tổng > 26 dòng thì tự động chia đôi thành 2 cột bảng song song cho cân đối trên điện thoại
    const isSplit = sortedCustomers.length >= 2 && (sortedCustomers.length > 8 || totalEntriesCount > 26);
    const canvasWidth = isSplit ? (startX * 2 + panelWidth * 2 + panelGap) : (startX * 2 + panelWidth);

    let leftCustomers = [];
    let rightCustomers = [];

    if (!isSplit) {
      leftCustomers = sortedCustomers;
      rightCustomers = [];
    } else {
      let bestK = 1;
      let minDiff = Infinity;
      let runningLeft = 0;

      for (let k = 1; k < sortedCustomers.length; k++) {
        runningLeft += sortedCustomers[k - 1].entries.length;
        const runningRight = totalEntriesCount - runningLeft;
        const diff = Math.abs(runningLeft - runningRight);
        if (diff < minDiff) {
          minDiff = diff;
          bestK = k;
        }
      }

      leftCustomers = sortedCustomers.slice(0, bestK);
      rightCustomers = sortedCustomers.slice(bestK);
    }

    const rowHeight = 34;
    const tableHeaderHeight = 38;
    const summaryRowHeight = 46;
    const startTableY = 78;

    const leftEntriesCount = leftCustomers.reduce((sum, c) => sum + c.entries.length, 0);
    const rightEntriesCount = rightCustomers.reduce((sum, c) => sum + c.entries.length, 0);
    const maxRowsInCol = Math.max(leftEntriesCount, rightEntriesCount, 1);
    const tableContentHeight = maxRowsInCol * rowHeight;

    const summaryRowsCount = 1 + (totalReturnAmount > 0 ? 1 : 0) + (totalPaymentAmount > 0 ? 1 : 0) + 1;
    const summaryHeight = summaryRowsCount * summaryRowHeight;
    const summaryStartY = startTableY + tableHeaderHeight + tableContentHeight + 16;
    const canvasHeight = summaryStartY + summaryHeight + 30;

    // Tạo canvas và giới hạn kích thước an toàn trên Mobile để tránh tràn RAM Safari/Zalo khi chuyển tiếp 3 ảnh
    const isMobile = isMobileDevice();
    let scale = isMobile ? 1.5 : 2;
    if (isMobile) {
      const maxDim = 2600;
      const maxArea = 5500000;
      const dimScale = Math.min(maxDim / Math.max(1, canvasWidth), maxDim / Math.max(1, canvasHeight));
      const areaScale = Math.sqrt(maxArea / Math.max(1, canvasWidth * canvasHeight));
      scale = Math.max(1, Math.min(scale, dimScale, areaScale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(canvasWidth * scale);
    canvas.height = Math.round(canvasHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    // Nền trắng tinh khôi
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // ─── PHẦN TIÊU ĐỀ BÁO CÁO: CARD BO GÓC TRANG NHÃ ───
    const headerCardHeight = 44;
    const headerCardY = 20;
    const cardRadius = 8;
    const cardX = startX;
    const cardW = canvasWidth - startX * 2;

    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + cardRadius, headerCardY);
    ctx.lineTo(cardX + cardW - cardRadius, headerCardY);
    ctx.quadraticCurveTo(cardX + cardW, headerCardY, cardX + cardW, headerCardY + cardRadius);
    ctx.lineTo(cardX + cardW, headerCardY + headerCardHeight - cardRadius);
    ctx.quadraticCurveTo(cardX + cardW, headerCardY + headerCardHeight, cardX + cardW - cardRadius, headerCardY + headerCardHeight);
    ctx.lineTo(cardX + cardRadius, headerCardY + headerCardHeight);
    ctx.quadraticCurveTo(cardX, headerCardY + headerCardHeight, cardX, headerCardY + headerCardHeight - cardRadius);
    ctx.lineTo(cardX, headerCardY + cardRadius);
    ctx.quadraticCurveTo(cardX, headerCardY, cardX + cardRadius, headerCardY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const titleText = `BÁO CÁO CÔNG NỢ NGÀY ${selectedDate}`;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16.5px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleText, canvasWidth / 2, headerCardY + headerCardHeight / 2);

    // Hàm vẽ 1 panel bảng (gồm Header và các dòng)
    const drawPanel = (panelCustomers, panelStartX) => {
      let panelY = startTableY;

      // 1. Tiêu đề bảng của panel
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(panelStartX, panelY, panelWidth, tableHeaderHeight);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(panelStartX, panelY, panelWidth, tableHeaderHeight);

      // Kẻ dọc các cột header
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

      // Chữ header (nhã nhặn, sắc nét)
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 13.5px Arial, sans-serif';
      ctx.textBaseline = 'middle';
      const hMid = panelY + tableHeaderHeight / 2;

      ctx.textAlign = 'center';
      ctx.fillText('KHÁCH HÀNG', pColX[0] + colWidths[0] / 2, hMid);

      ctx.textAlign = 'left';
      ctx.fillText('TÊN HÀNG', pColX[1] + 8, hMid);

      ctx.textAlign = 'right';
      ctx.fillText('SL (KG)', pColX[2] + colWidths[2] - 8, hMid);
      ctx.fillText('ĐƠN GIÁ', pColX[3] + colWidths[3] - 8, hMid);
      ctx.fillText('THÀNH TIỀN', pColX[4] + colWidths[4] - 8, hMid);

      panelY += tableHeaderHeight;

      // 2. Các dòng dữ liệu
      panelCustomers.forEach((cust) => {
        const custHeight = cust.entries.length * rowHeight;
        const custStartY = panelY;

        cust.entries.forEach((entry, idx) => {
          const itemY = custStartY + idx * rowHeight;
          const midY = itemY + rowHeight / 2;

          // Nền trắng
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(panelStartX, itemY, panelWidth, rowHeight);

          // Cột 1: Tên hàng
          ctx.textAlign = 'left';
          const maxItemNameWidth = colWidths[1] - 14;
          let itemFontSize = 13.5;
          ctx.font = `${itemFontSize}px Arial, sans-serif`;
          let itemDisplayName = entry.name || '';

          if (ctx.measureText(itemDisplayName).width > maxItemNameWidth) {
            itemFontSize = 11.5;
            ctx.font = `${itemFontSize}px Arial, sans-serif`;
            if (ctx.measureText(itemDisplayName).width > maxItemNameWidth) {
              while (ctx.measureText(itemDisplayName + '...').width > maxItemNameWidth && itemDisplayName.length > 0) {
                itemDisplayName = itemDisplayName.slice(0, -1);
              }
              itemDisplayName += '...';
            }
          }

          if (entry.type === 'RETURN') {
            ctx.fillStyle = '#DC2626';
            ctx.fillText(itemDisplayName, pColX[1] + 8, midY);
          } else if (entry.type === 'PAYMENT') {
            ctx.fillStyle = '#059669';
            ctx.fillText(itemDisplayName, pColX[1] + 8, midY);
          } else {
            ctx.fillStyle = '#0F172A';
            ctx.fillText(itemDisplayName, pColX[1] + 8, midY);
          }

          // Cột 2: Số lượng
          ctx.textAlign = 'right';
          const numQty = parseFloat(entry.quantity);
          const qtyText = (entry.quantity !== null && entry.quantity !== undefined && !isNaN(numQty))
            ? (Number.isInteger(numQty) ? String(numQty) : parseFloat(numQty.toFixed(2)).toString())
            : '-';
          if (entry.type === 'RETURN') {
            ctx.fillStyle = '#DC2626';
          } else {
            ctx.fillStyle = '#0F172A';
          }
          ctx.font = '14px Arial, sans-serif';
          ctx.fillText(qtyText, pColX[2] + colWidths[2] - 8, midY);

          // Cột 3: Đơn giá
          ctx.textAlign = 'right';
          const numPrice = parseFloat(entry.price);
          const priceText = (entry.price !== null && entry.price !== undefined && !isNaN(numPrice) && numPrice > 0)
            ? new Intl.NumberFormat('vi-VN').format(Math.round(numPrice))
            : '-';
          if (entry.type === 'RETURN') {
            ctx.fillStyle = '#DC2626';
            ctx.font = 'bold 14.5px Arial, sans-serif';
          } else {
            ctx.fillStyle = '#0F172A';
            ctx.font = 'bold 14.5px Arial, sans-serif';
          }
          ctx.fillText(priceText, pColX[3] + colWidths[3] - 8, midY);

          // Cột 4: Thành tiền
          ctx.textAlign = 'right';
          const numAmount = parseFloat(entry.amount || 0);
          const formattedAmount = new Intl.NumberFormat('vi-VN').format(Math.round(numAmount));
          if (entry.type === 'RETURN') {
            ctx.fillStyle = '#DC2626';
            ctx.font = 'bold 15px Arial, sans-serif';
            ctx.fillText(`-${formattedAmount}`, pColX[4] + colWidths[4] - 8, midY);
          } else if (entry.type === 'PAYMENT') {
            ctx.fillStyle = '#059669';
            ctx.font = 'bold 15px Arial, sans-serif';
            ctx.fillText(`-${formattedAmount}`, pColX[4] + colWidths[4] - 8, midY);
          } else {
            ctx.fillStyle = '#0F172A';
            ctx.font = 'bold 15px Arial, sans-serif';
            ctx.fillText(formattedAmount, pColX[4] + colWidths[4] - 8, midY);
          }

          // Đường kẻ ngang giữa các món của cùng 1 khách
          if (idx < cust.entries.length - 1) {
            ctx.strokeStyle = '#F1F5F9';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(pColX[1], itemY + rowHeight);
            ctx.lineTo(panelStartX + panelWidth, itemY + rowHeight);
            ctx.stroke();
          }
        });

        // Kẻ dọc giữa các cột cho toàn khách hàng này
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        for (let c = 1; c < pColX.length; c++) {
          ctx.beginPath();
          ctx.moveTo(pColX[c], custStartY);
          ctx.lineTo(pColX[c], custStartY + custHeight);
          ctx.stroke();
        }

        // Cột 0: Ô Tên khách hàng gộp chung (nền xám nhẹ)
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(pColX[0], custStartY, colWidths[0], custHeight);
        ctx.strokeStyle = '#CBD5E1';
        ctx.strokeRect(pColX[0], custStartY, colWidths[0], custHeight);

        // Chữ tên khách hàng (căn giữa theo ô gộp)
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'center';
        let custFontSize = 12.5;
        ctx.font = `bold ${custFontSize}px Arial, sans-serif`;

        let nameLines = wrapText(ctx, cust.name || '', colWidths[0] - 8);
        let lineHeight = custFontSize + 3.5;
        let totalTextHeight = nameLines.length * lineHeight;

        while (totalTextHeight > custHeight - 4 && custFontSize > 9.5) {
          custFontSize -= 0.5;
          lineHeight = custFontSize + 2.5;
          ctx.font = `bold ${custFontSize}px Arial, sans-serif`;
          nameLines = wrapText(ctx, cust.name || '', colWidths[0] - 8);
          totalTextHeight = nameLines.length * lineHeight;
        }

        const startTextY = custStartY + (custHeight - totalTextHeight) / 2 + lineHeight / 2;

        nameLines.forEach((line, lIdx) => {
          ctx.fillText(line, pColX[0] + colWidths[0] / 2, startTextY + lIdx * lineHeight);
        });

        // Đường kẻ ngang phân tách giữa các khách hàng
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(panelStartX, custStartY + custHeight);
        ctx.lineTo(panelStartX + panelWidth, custStartY + custHeight);
        ctx.stroke();

        panelY += custHeight;
      });

      // Viền bao quanh toàn bộ panel
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(panelStartX, startTableY, panelWidth, panelY - startTableY);

      return panelY;
    };

    // Vẽ Panel Trái (Cột 1)
    drawPanel(leftCustomers, startX);

    // Vẽ Panel Phải (Cột 2) nếu có chia đôi
    if (isSplit && rightCustomers.length > 0) {
      const rightStartX = startX + panelWidth + panelGap;
      drawPanel(rightCustomers, rightStartX);
    }

    // ─── PHẦN TỔNG KẾT CUỐI BẢNG (CHUẨN KẾ TOÁN SANG TRỌNG NHƯ ẢNH 2) ───
    const summaryStartX = isSplit ? (startX + panelWidth + panelGap) : startX;
    const summaryColLeftWidth = 380;
    let curSummaryY = summaryStartY;

    // Dòng 1: TỔNG TIỀN HÀNG
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);

    ctx.beginPath();
    ctx.moveTo(summaryStartX + summaryColLeftWidth, curSummaryY);
    ctx.lineTo(summaryStartX + summaryColLeftWidth, curSummaryY + summaryRowHeight);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`TỔNG TIỀN HÀNG (${selectedDate}):`, summaryStartX + summaryColLeftWidth - 10, curSummaryY + summaryRowHeight / 2);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 17.5px Arial, sans-serif';
    ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(totalMeatAmount)} đ`, summaryStartX + panelWidth - 10, curSummaryY + summaryRowHeight / 2);
    curSummaryY += summaryRowHeight;

    // Dòng 2: TIỀN HÀNG TRẢ VỀ (Nếu có)
    if (totalReturnAmount > 0) {
      ctx.fillStyle = '#FFF7ED';
      ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
      ctx.strokeStyle = '#FED7AA';
      ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);

      ctx.beginPath();
      ctx.moveTo(summaryStartX + summaryColLeftWidth, curSummaryY);
      ctx.lineTo(summaryStartX + summaryColLeftWidth, curSummaryY + summaryRowHeight);
      ctx.stroke();

      ctx.fillStyle = '#C2410C';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('TIỀN HÀNG TRẢ VỀ:', summaryStartX + summaryColLeftWidth - 10, curSummaryY + summaryRowHeight / 2);
      ctx.fillStyle = '#DC2626';
      ctx.font = 'bold 17.5px Arial, sans-serif';
      ctx.fillText(`- ${new Intl.NumberFormat('vi-VN').format(totalReturnAmount)} đ`, summaryStartX + panelWidth - 10, curSummaryY + summaryRowHeight / 2);
      curSummaryY += summaryRowHeight;
    }

    // Dòng 3: ĐÃ THU (Nếu có)
    if (totalPaymentAmount > 0) {
      ctx.fillStyle = '#F0FDF4';
      ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
      ctx.strokeStyle = '#BBF7D0';
      ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);

      ctx.beginPath();
      ctx.moveTo(summaryStartX + summaryColLeftWidth, curSummaryY);
      ctx.lineTo(summaryStartX + summaryColLeftWidth, curSummaryY + summaryRowHeight);
      ctx.stroke();

      ctx.fillStyle = '#047857';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('ĐÃ THU:', summaryStartX + summaryColLeftWidth - 10, curSummaryY + summaryRowHeight / 2);
      ctx.fillStyle = '#059669';
      ctx.font = 'bold 17.5px Arial, sans-serif';
      ctx.fillText(`- ${new Intl.NumberFormat('vi-VN').format(totalPaymentAmount)} đ`, summaryStartX + panelWidth - 10, curSummaryY + summaryRowHeight / 2);
      curSummaryY += summaryRowHeight;
    }

    // Dòng 4: CÒN LẠI PHẢI THU
    ctx.fillStyle = '#EFF6FF';
    ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);

    ctx.beginPath();
    ctx.moveTo(summaryStartX + summaryColLeftWidth, curSummaryY);
    ctx.lineTo(summaryStartX + summaryColLeftWidth, curSummaryY + summaryRowHeight);
    ctx.stroke();

    ctx.fillStyle = '#1E40AF';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`CÒN LẠI PHẢI THU (${selectedDate}):`, summaryStartX + summaryColLeftWidth - 10, curSummaryY + summaryRowHeight / 2);
    ctx.fillStyle = finalRemaining > 0 ? '#DC2626' : '#059669';
    ctx.font = 'bold 17.5px Arial, sans-serif';
    ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(finalRemaining)} đ`, summaryStartX + panelWidth - 10, curSummaryY + summaryRowHeight / 2);

    // Trên Mobile xuất JPEG 0.88 để nhẹ hơn ~10 lần so với PNG, tránh Zalo Share Extension bị tràn RAM hỏng ảnh cuối
    const dataUrl = isMobile ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
    // Giải phóng bộ nhớ RAM/GPU của canvas ngay sau khi xuất base64
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } catch (err) {
    console.error('[GENERATE DAILY DEBT IMAGE ERROR]', err);
    return null;
  }
};

/**
 * ── 2. VẼ ẢNH KHÁCH QUEN CHƯA CÓ ĐƠN NỢ TRONG NGÀY (HTML5 Canvas) ──
 */
const generateMissingCustomersImage = ({ selectedDate, allTransactions, customers }) => {
  if (typeof document === 'undefined') return null;

  try {
    const parts = (selectedDate || '').split('/');
    if (parts.length !== 3) return null;

    const targetDateObj = new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
    targetDateObj.setHours(0, 0, 0, 0);

    // 1. Tìm 5 buổi bán gần nhất trước ngày kiểm tra
    const pastTxDates = Array.from(
      new Set(
        (allTransactions || [])
          .filter((t) => {
            if (!t || !t.date) return false;
            const dKey = toDateKey(t.date);
            if (dKey === selectedDate) return false;
            const d = new Date(t.date);
            d.setHours(0, 0, 0, 0);
            return d < targetDateObj;
          })
          .map((t) => toDateKey(t.date))
      )
    ).sort((a, b) => {
      const [d1, m1, y1] = a.split('/').map(Number);
      const [d2, m2, y2] = b.split('/').map(Number);
      return new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1);
    });

    let labels = [];
    if (pastTxDates.length >= 5) {
      labels = pastTxDates.slice(0, 5).reverse();
    } else {
      for (let i = 5; i >= 1; i--) {
        const dObj = new Date(targetDateObj);
        dObj.setDate(dObj.getDate() - i);
        labels.push(toDateKey(dObj));
      }
    }

    const recent5DaysSet = new Set(labels);

    const recentTxByCustomer = {};
    const todayTxByCustomer = {};

    (allTransactions || []).forEach((tx) => {
      if (!tx || !tx.date) return;
      const cId = tx.customerId || (tx.customer?.id || tx.customer?._id || tx.customer?.name);
      if (!cId) return;
      const txDateKey = toDateKey(tx.date);

      if (recent5DaysSet.has(txDateKey)) {
        if (!recentTxByCustomer[cId]) {
          recentTxByCustomer[cId] = [];
        }
        recentTxByCustomer[cId].push(tx);
      }

      if (txDateKey === selectedDate) {
        if (!todayTxByCustomer[cId]) {
          todayTxByCustomer[cId] = [];
        }
        todayTxByCustomer[cId].push(tx);
      }
    });

    // Khách quen: có đơn trong 5 buổi gần nhất nhưng chưa có đơn hôm nay
    const missingCustomers = [];
    (customers || []).forEach((cust) => {
      if (!cust || cust.isBadDebt) return;
      const cId = cust.id || cust._id;
      const recentOrders = (cId && recentTxByCustomer[cId]) || (cust.name && recentTxByCustomer[cust.name]) || [];
      const todayOrders = (cId && todayTxByCustomer[cId]) || (cust.name && todayTxByCustomer[cust.name]) || [];
      if (recentOrders.length > 0 && todayOrders.length === 0) {
        missingCustomers.push(cust);
      }
    });

    // Vẽ Canvas
    const isMobile = isMobileDevice();
    const scale = isMobile ? 1.5 : 2;
    const isTwoCol = missingCustomers.length > 15;
    const width = isTwoCol ? 750 : 550;
    const padding = 20;
    const headerHeight = 85;
    const rowHeight = 44;
    const emptyRowHeight = 65;
    const footerHeight = 45;

    const numRows = isTwoCol ? Math.ceil(missingCustomers.length / 2) : Math.max(missingCustomers.length, 1);
    const contentHeight = missingCustomers.length === 0 ? emptyRowHeight : numRows * rowHeight;
    const totalHeight = padding * 2 + headerHeight + 15 + contentHeight + footerHeight;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(totalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, totalHeight);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(8, 8, width - 16, totalHeight - 16);

    // Header xanh lá sang trọng
    ctx.fillStyle = '#065F46';
    ctx.fillRect(12, 12, width - 24, headerHeight);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DANH SÁCH KHÁCH QUEN CHƯA LÊN ĐƠN HÔM NAY', width / 2, 44);

    ctx.fillStyle = '#A7F3D0';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.fillText(`Ngày: ${selectedDate}   •   Tổng số: ${missingCustomers.length} khách`, width / 2, 70);

    let startY = 12 + headerHeight + 15;

    if (missingCustomers.length === 0) {
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(padding, startY, width - padding * 2, emptyRowHeight);
      ctx.strokeStyle = '#E2E8F0';
      ctx.strokeRect(padding, startY, width - padding * 2, emptyRowHeight);

      ctx.fillStyle = '#059669';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🎉 Tất cả khách quen đều đã được lên đơn trong ngày hôm nay!', width / 2, startY + 38);
      startY += emptyRowHeight;
    } else if (!isTwoCol) {
      missingCustomers.forEach((item, idx) => {
        ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        ctx.fillRect(padding, startY, width - padding * 2, rowHeight);
        ctx.strokeStyle = '#E2E8F0';
        ctx.strokeRect(padding, startY, width - padding * 2, rowHeight);

        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`${idx + 1}. ${item.name || ''}`, padding + 20, startY + 27);

        startY += rowHeight;
      });
    } else {
      const half = Math.ceil(missingCustomers.length / 2);
      const colW = (width - padding * 2 - 16) / 2;
      const leftX = padding;
      const rightX = padding + colW + 16;

      for (let i = 0; i < half; i++) {
        const rowY = startY + i * rowHeight;
        const leftItem = missingCustomers[i];
        if (leftItem) {
          ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
          ctx.fillRect(leftX, rowY, colW, rowHeight);
          ctx.strokeStyle = '#E2E8F0';
          ctx.strokeRect(leftX, rowY, colW, rowHeight);

          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 14px Arial, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(`${i + 1}. ${leftItem.name || ''}`, leftX + 16, rowY + 27);
        }

        const rightIdx = half + i;
        if (rightIdx < missingCustomers.length) {
          const rightItem = missingCustomers[rightIdx];
          ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
          ctx.fillRect(rightX, rowY, colW, rowHeight);
          ctx.strokeStyle = '#E2E8F0';
          ctx.strokeRect(rightX, rowY, colW, rowHeight);

          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 14px Arial, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(`${rightIdx + 1}. ${rightItem.name || ''}`, rightX + 16, rowY + 27);
        }
      }
      startY += half * rowHeight;
    }

    // Footer ảnh
    const footerY = startY + 12;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, footerY);
    ctx.lineTo(width - padding, footerY);
    ctx.stroke();

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ngày ${toDateKey(now)}`;
    ctx.fillStyle = '#64748B';
    ctx.font = '11px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Thời gian xuất: ${timeStr}`, padding, footerY + 18);
    ctx.textAlign = 'right';
    ctx.fillText('Phần mềm Quản lý Sạp thịt', width - padding, footerY + 18);

    // Trên Mobile xuất JPEG 0.88 để nhẹ hơn ~10 lần so với PNG, tránh Zalo Share Extension bị tràn RAM hỏng ảnh cuối
    const dataUrl = isMobileDevice() ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
    // Giải phóng bộ nhớ RAM/GPU của canvas ngay sau khi xuất base64
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } catch (err) {
    console.error('[GENERATE MISSING CUSTOMERS IMAGE ERROR]', err);
    return null;
  }
};

/**
 * ── BẢNG MÀU ĐA DẠNG CHO CÁC NHÓM KHÁCH HÀNG TRÙNG ĐƠN ──
 * Dùng chung giữa DailyReportModal và dailyBundleExportHelper
 */
export const DUPLICATE_COLOR_PALETTES = [
  {
    // Nhóm 1: Vàng tươi / Hoàng yến (Yellow / Gold)
    cardBg: '#FEFCE8',
    borderColor: '#FEF08A',
    borderLeftColor: '#EAB308',
    badgeBg: '#FEF08A',
    badgeBorder: '#EAB308',
    badgeText: '#854D0E',
    canvasBgEven: '#FEF9C3',
    canvasBgOdd: '#FEF08A',
    canvasStroke: '#EAB308',
    canvasText: '#713F12',
  },
  {
    // Nhóm 2: Xanh dương tươi (Electric Blue)
    cardBg: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderLeftColor: '#2563EB',
    badgeBg: '#DBEAFE',
    badgeBorder: '#2563EB',
    badgeText: '#1D4ED8',
    canvasBgEven: '#DBEAFE',
    canvasBgOdd: '#BFDBFE',
    canvasStroke: '#2563EB',
    canvasText: '#1E40AF',
  },
  {
    // Nhóm 3: Hồng cánh sen (Hot Pink / Magenta)
    cardBg: '#FDF2F8',
    borderColor: '#FBCFE8',
    borderLeftColor: '#EC4899',
    badgeBg: '#FCE7F3',
    badgeBorder: '#EC4899',
    badgeText: '#BE185D',
    canvasBgEven: '#FCE7F3',
    canvasBgOdd: '#FBCFE8',
    canvasStroke: '#EC4899',
    canvasText: '#9D174D',
  },
  {
    // Nhóm 4: Xanh ngọc biển (Cyan / Turquoise)
    cardBg: '#ECFEFF',
    borderColor: '#A5F3FC',
    borderLeftColor: '#06B6D4',
    badgeBg: '#CFFAFE',
    badgeBorder: '#06B6D4',
    badgeText: '#0E7490',
    canvasBgEven: '#CFFAFE',
    canvasBgOdd: '#A5F3FC',
    canvasStroke: '#06B6D4',
    canvasText: '#155E75',
  },
  {
    // Nhóm 5: Nâu đất sẫm (Chocolate Brown)
    cardBg: '#FAF5EF',
    borderColor: '#D7CCC8',
    borderLeftColor: '#6D4C41',
    badgeBg: '#EFEBE9',
    badgeBorder: '#6D4C41',
    badgeText: '#4E342E',
    canvasBgEven: '#EFEBE9',
    canvasBgOdd: '#D7CCC8',
    canvasStroke: '#6D4C41',
    canvasText: '#3E2723',
  },
  {
    // Nhóm 6: Xanh chàm đậm (Deep Indigo)
    cardBg: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderLeftColor: '#4F46E5',
    badgeBg: '#E0E7FF',
    badgeBorder: '#4F46E5',
    badgeText: '#3730A3',
    canvasBgEven: '#E0E7FF',
    canvasBgOdd: '#C7D2FE',
    canvasStroke: '#4F46E5',
    canvasText: '#312E81',
  },
  {
    // Nhóm 7: Xám than chì (Charcoal / Slate)
    cardBg: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderLeftColor: '#334155',
    badgeBg: '#E2E8F0',
    badgeBorder: '#334155',
    badgeText: '#0F172A',
    canvasBgEven: '#F1F5F9',
    canvasBgOdd: '#E2E8F0',
    canvasStroke: '#334155',
    canvasText: '#0F172A',
  },
  {
    // Nhóm 8: Xanh chanh tươi (Lime Green)
    cardBg: '#F7FEE7',
    borderColor: '#D9F99D',
    borderLeftColor: '#65A30D',
    badgeBg: '#ECFCCB',
    badgeBorder: '#65A30D',
    badgeText: '#3F6212',
    canvasBgEven: '#ECFCCB',
    canvasBgOdd: '#D9F99D',
    canvasStroke: '#65A30D',
    canvasText: '#365314',
  },
];

/**
 * ── 3. VẼ ẢNH BÁO CÁO ĐƠN NỢ TRÙNG TRONG NGÀY (HTML5 Canvas) ──
 * Giao diện chuẩn Ảnh 2: Header xanh đậm #065F46, 3 hộp KPI, 2 cột cân đối, nhóm màu sắc theo khách
 *
 * @param {Object} params
 * @param {string} params.selectedDate - Ngày xuất báo cáo (DD/MM/YYYY)
 * @param {Array} params.transactions - Danh sách các giao dịch nợ (hoặc timeline items)
 * @param {Array} [params.customers=[]] - Danh sách khách hàng để tra cứu tên chính xác
 * @param {boolean} [params.returnDetails=false] - Trả về object { dataUrl, totalDupAmount, duplicateCustomerCount, duplicateCount, fileName }
 */
export const generateDuplicateDebtsImage = ({
  selectedDate,
  transactions = [],
  customers = [],
  returnDetails = false,
}) => {
  if (typeof document === 'undefined') return null;

  try {
    // 0. Tạo bản đồ tra cứu tên khách hàng từ ID để đảm bảo không bị sót đơn trùng
    const customerIdToNameMap = {};
    (customers || []).forEach((c) => {
      if (c && (c.id || c._id) && c.name) {
        customerIdToNameMap[String(c.id || c._id)] = c.name;
      }
    });

    // 1. Chuẩn hóa helper xử lý dữ liệu
    const getCustomerDisplayName = (item) => {
      if (item.customer?.name) return item.customer.name;
      if (item.customerName) return item.customerName;
      if (item.customerId && customerIdToNameMap[String(item.customerId)]) {
        return customerIdToNameMap[String(item.customerId)];
      }
      return 'Khách vãng lai';
    };

    const getCustomerKey = (item) => {
      if (!item) return 'khach_an_danh';
      const name = getCustomerDisplayName(item);
      return name.trim().toLowerCase();
    };

    const getItemAmount = (item) => {
      return parseFloat(item.totalAmount ?? item.amount ?? 0);
    };

    const getItemTimeStr = (item) => {
      const d = item.createdAt || item.date || item.time;
      if (!d) return '';
      const dateObj = new Date(d);
      if (isNaN(dateObj.getTime())) return '';
      return `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;
    };

    const getItemDetailsStr = (item) => {
      if (item.details && typeof item.details === 'string') return item.details;
      if (item.items && item.items.length > 0) {
        return item.items.map((it) => {
          const qty = parseFloat(it.quantity);
          const name = it.product?.name || it.productName || 'Thịt';
          const isQuick = name === 'Tiền hàng' || name.toLowerCase().startsWith('tiền') || item.note === 'Ghi nợ nhanh';
          if (isQuick) return name;
          return `${qty}${it.product?.unit || 'kg'} ${name}`;
        }).join(', ');
      }
      return cleanDisplayNote(item.note) || 'Đơn nợ';
    };

    // 2. Lọc danh sách giao dịch đúng ngày được chọn
    // Kiểm tra an toàn: nếu danh sách transactions truyền vào đã là của riêng ngày này rồi thì không cần lọc lại tránh lệch múi giờ
    const isAlreadyFiltered = (transactions || []).length > 0 && (transactions || []).every((t) => {
      const d = t.date || t.time || t.createdAt;
      return !d || toDateKey(d) === selectedDate;
    });

    const dayTransactions = isAlreadyFiltered
      ? (transactions || [])
      : (transactions || []).filter((t) => {
          if (!t) return false;
          const d = t.date || t.time || t.createdAt;
          return toDateKey(d) === selectedDate;
        });

    // 3. Đếm số đơn nợ của từng khách hàng
    const customerDebtCountMap = {};
    dayTransactions.forEach((t) => {
      const key = getCustomerKey(t);
      customerDebtCountMap[key] = (customerDebtCountMap[key] || 0) + 1;
    });

    // 4. Lọc các khách hàng có >= 2 đơn nợ trong ngày
    const duplicateCustomerKeys = Object.keys(customerDebtCountMap).filter(
      (key) => (customerDebtCountMap[key] || 0) >= 2
    );
    const duplicateCustomerCount = duplicateCustomerKeys.length;

    // Lập bản đồ gán màu sắc ổn định cho từng khách hàng
    const duplicateCustomerIndexMap = {};
    const sortedUniqueKeys = [...duplicateCustomerKeys].sort();
    sortedUniqueKeys.forEach((key, idx) => {
      duplicateCustomerIndexMap[key] = idx % DUPLICATE_COLOR_PALETTES.length;
    });

    // Lọc danh sách các đơn trùng
    const rawDuplicateItems = dayTransactions.filter((t) => {
      const key = getCustomerKey(t);
      return (customerDebtCountMap[key] || 0) >= 2;
    });

    // Gom các đơn theo từng khách hàng, sắp xếp theo thời gian đơn tăng dần để đánh số [Đơn 1/N, Đơn 2/N...]
    const customerGroupMap = {};
    rawDuplicateItems.forEach((item) => {
      const key = getCustomerKey(item);
      if (!customerGroupMap[key]) {
        customerGroupMap[key] = [];
      }
      customerGroupMap[key].push(item);
    });

    // Trong mỗi nhóm khách hàng, sắp xếp theo thời gian tăng dần và gán tag [Đơn X/Y]
    Object.keys(customerGroupMap).forEach((key) => {
      customerGroupMap[key].sort((a, b) => {
        const timeA = new Date(a.date || a.createdAt || a.time || 0).getTime();
        const timeB = new Date(b.date || b.createdAt || b.time || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    });

    // Sắp xếp các nhóm khách hàng theo thời gian đơn mới nhất giảm dần
    const sortedCustomerGroups = Object.keys(customerGroupMap).sort((keyA, keyB) => {
      const itemsA = customerGroupMap[keyA];
      const itemsB = customerGroupMap[keyB];
      const maxTimeA = Math.max(...itemsA.map((it) => new Date(it.date || it.createdAt || it.time || 0).getTime()));
      const maxTimeB = Math.max(...itemsB.map((it) => new Date(it.date || it.createdAt || it.time || 0).getTime()));
      return maxTimeB - maxTimeA;
    });

    // Ghép lại thành danh sách phẳng, giữ các đơn của cùng 1 khách hàng liền nhau
    const duplicateItems = [];
    sortedCustomerGroups.forEach((key) => {
      const group = customerGroupMap[key];
      const totalInGroup = group.length;
      group.forEach((item, idxInGroup) => {
        const colorIdx = duplicateCustomerIndexMap[key] ?? 0;
        const palette = DUPLICATE_COLOR_PALETTES[colorIdx % DUPLICATE_COLOR_PALETTES.length];
        duplicateItems.push({
          ...item,
          customerKey: key,
          customerName: getCustomerDisplayName(item),
          amount: getItemAmount(item),
          details: getItemDetailsStr(item),
          timeStr: getItemTimeStr(item),
          seqText: `Đơn ${idxInGroup + 1}/${totalInGroup}`,
          palette,
        });
      });
    });

    const totalDupAmount = duplicateItems.reduce((sum, item) => sum + item.amount, 0);
    const totalCount = duplicateItems.length;

    // 5. Tính toán kích thước canvas và phân bổ 2 cột cân đối
    const isMobile = isMobileDevice();
    const isTwoCol = totalCount >= 10;
    const width = isTwoCol ? (isMobile ? 1000 : 1200) : (isMobile ? 800 : 900);
    const sidePadding = isMobile ? 18 : 25;
    const colGap = isMobile ? 14 : 20;
    const colWidth = isTwoCol ? (width - sidePadding * 2 - colGap) / 2 : (width - sidePadding * 2);
    const leftColX = sidePadding;
    const rightColX = sidePadding + colWidth + colGap;

    let leftItems = [];
    let rightItems = [];
    if (isTwoCol) {
      const half = Math.ceil(totalCount / 2);
      leftItems = duplicateItems.slice(0, half).map((it, idx) => ({ ...it, globalIdx: idx + 1 }));
      rightItems = duplicateItems.slice(half).map((it, idx) => ({ ...it, globalIdx: half + idx + 1 }));
    } else {
      leftItems = duplicateItems.map((it, idx) => ({ ...it, globalIdx: idx + 1 }));
    }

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

    // Tỉ lệ scale an toàn trên Mobile: giới hạn kích thước & tổng số pixel để ảnh 3 (đơn trùng) không bao giờ bị lỗi RAM trên Safari/Zalo
    let scale = isMobile ? (numRows > 14 ? 1.25 : 1.5) : 2;
    if (isMobile) {
      const maxDim = 2600;
      const maxArea = 5500000;
      const dimScale = Math.min(maxDim / Math.max(1, width), maxDim / Math.max(1, totalHeight));
      const areaScale = Math.sqrt(maxArea / Math.max(1, width * totalHeight));
      scale = Math.max(1, Math.min(scale, dimScale, areaScale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(totalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    // Nền trắng và viền ngoài
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, totalHeight);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, width - 20, totalHeight - 20);

    // ── 1. HEADER BÁO CÁO (Xanh lá đậm #065F46) ──
    ctx.fillStyle = '#065F46';
    ctx.fillRect(15, 15, width - 30, headerHeight);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BÁO CÁO ĐƠN NỢ TRÙNG TRONG NGÀY', width / 2, 52);

    ctx.fillStyle = '#A7F3D0';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText(`Ngày báo cáo: ${selectedDate}`, width / 2, 82);

    const now = new Date();
    const timeExportStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    ctx.fillStyle = '#E2E8F0';
    ctx.font = 'italic 12px Arial, sans-serif';
    ctx.fillText(`Thời gian xuất: ${timeExportStr}`, width / 2, 107);

    // ── 2. BA HỘP KPI TÓM TẮT ──
    const boxW = (width - sidePadding * 2 - 20) / 3;

    // Hộp 1: Tổng tiền đơn trùng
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

    // Hộp 2: Khách hàng bị trùng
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

    // Hộp 3: Tổng số đơn trùng
    const box3X = box2X + boxW + 10;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(box3X, boxY, boxW, boxH);
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(box3X, boxY, boxW, boxH);

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12.5px Arial, sans-serif';
    ctx.fillText('📋 TỔNG SỐ ĐƠN TRÙNG', box3X + 14, boxY + 26);
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(`${totalCount} đơn nợ`, box3X + 14, boxY + 54);

    // Helper cắt bớt text bằng dấu "..."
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

    // ── 3. VẼ CÁC CỘT DANH SÁCH ĐƠN NỢ TRÙNG ──
    const drawColumn = (items, startX, colW, headerTitle) => {
      let colY = listStartY;

      // Header cột
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(startX, colY, colW, colHeaderHeight);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(headerTitle, startX + 14, colY + 26);

      colY += colHeaderHeight;

      if (items.length === 0) {
        ctx.fillStyle = '#F0FDF4';
        ctx.fillRect(startX, colY, colW, rowHeight);
        ctx.strokeStyle = '#BBF7D0';
        ctx.strokeRect(startX, colY, colW, rowHeight);

        ctx.fillStyle = '#166534';
        ctx.font = 'bold 13.5px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`🎉 Không có khách hàng nào bị trùng đơn trong ngày ${selectedDate}!`, startX + colW / 2, colY + Math.round(rowHeight / 2) + 5);
        colY += rowHeight;
      } else {
        items.forEach((item) => {
          const palette = item.palette || DUPLICATE_COLOR_PALETTES[0];
          ctx.fillStyle = palette.canvasBgEven;
          ctx.strokeStyle = palette.canvasStroke;

          ctx.fillRect(startX, colY, colW, rowHeight);
          ctx.strokeRect(startX, colY, colW, rowHeight);

          // 1. Số tiền (căn phải)
          const amountText = `+${formatCurrency(item.amount)}`;
          ctx.font = `bold ${fontSizeAmount}px Arial, sans-serif`;
          const amountWidth = ctx.measureText(amountText).width;

          // 2. Tên khách hàng & Tag [Đơn X/Y]
          const maxCustomerTitleWidth = Math.max(80, colW - 24 - amountWidth - 16);
          ctx.fillStyle = palette.canvasText;
          ctx.font = `bold ${fontSizeName}px Arial, sans-serif`;
          ctx.textAlign = 'left';
          const dupTag = ` [${item.seqText}]`;
          const prefix = `${item.globalIdx}. `;
          const titleText = fitCustomerTitleWithTag(ctx, prefix, item.customerName || '', dupTag, maxCustomerTitleWidth);
          ctx.fillText(titleText, startX + 12, colY + Math.round(rowHeight * 0.42));

          // 3. Giờ tạo đơn (căn phải)
          const itemTimeStr = item.timeStr;
          let timeWidth = 0;
          if (itemTimeStr) {
            ctx.font = `italic ${Math.max(9.5, fontSizeDetail - 1.5)}px Arial, sans-serif`;
            timeWidth = ctx.measureText(itemTimeStr).width;
          }

          // 4. Chi tiết món thịt
          const maxDetailWidth = Math.max(60, colW - 34 - (timeWidth > 0 ? timeWidth + 16 : 0));
          ctx.fillStyle = '#64748B';
          ctx.font = `${fontSizeDetail}px Arial, sans-serif`;
          const subText = fitTextWithEllipsis(ctx, item.details || '', maxDetailWidth);
          ctx.fillText(subText, startX + 22, colY + Math.round(rowHeight * 0.8));

          // 5. Vẽ số tiền đỏ (căn phải)
          ctx.fillStyle = '#DC2626';
          ctx.font = `bold ${fontSizeAmount}px Arial, sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillText(amountText, startX + colW - 12, colY + Math.round(rowHeight * 0.44));

          // 6. Vẽ thời gian (căn phải)
          if (itemTimeStr) {
            ctx.fillStyle = '#64748B';
            ctx.font = `italic ${Math.max(9.5, fontSizeDetail - 1.5)}px Arial, sans-serif`;
            ctx.fillText(itemTimeStr, startX + colW - 12, colY + Math.round(rowHeight * 0.8));
          }
          ctx.textAlign = 'left';

          colY += rowHeight;
        });
      }
      return colY;
    };

    const colTitlePrefix = '⚠️ DANH SÁCH ĐƠN NỢ TRÙNG';
    if (!isTwoCol) {
      drawColumn(leftItems, leftColX, width - sidePadding * 2, `${colTitlePrefix} (${totalCount} đơn nợ)`);
    } else {
      drawColumn(leftItems, leftColX, colWidth, `${colTitlePrefix} (Phần 1 - ${leftItems.length} đơn)`);
      drawColumn(rightItems, rightColX, colWidth, `${colTitlePrefix} (Phần 2 - ${rightItems.length} đơn)`);
    }

    // ── 4. FOOTER ──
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

    let dataUrl = '';
    try {
      // Trên Mobile xuất JPEG 0.88 để ảnh 3 siêu nhẹ (~150KB) và không bị lỗi khi chuyển tiếp 3 ảnh sang Zalo
      dataUrl = isMobile ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
    } catch (dataErr) {
      console.warn('Lỗi toDataURL ảnh đơn trùng:', dataErr);
    }
    // Giải phóng bộ nhớ RAM/GPU của canvas ngay sau khi xuất base64
    canvas.width = 0;
    canvas.height = 0;

    const fileName = `BaoCao_DonNoTrung_Ngay_${selectedDate.replace(/\//g, '_')}.png`;

    if (returnDetails) {
      return {
        dataUrl,
        totalDupAmount,
        duplicateCustomerCount,
        duplicateCount: totalCount,
        fileName,
      };
    }

    return dataUrl || null;
  } catch (err) {
    console.error('[GENERATE DUPLICATE DEBTS IMAGE ERROR]', err);
    return null;
  }
};

/**
 * ── 4. GHÉP TRỌN BỘ ẢNH BÁO CÁO THÀNH 1 ẢNH DÀI TỔNG HỢP (SUPER COMPACT ALL-IN-ONE) ──
 * Giải pháp tối thượng cho Zalo Mobile:
 * - Tránh 100% bug Zalo gửi nhiều ảnh bị trùng nhau
 * - Tránh 100% việc trình duyệt mobile chặn tải nhiều file
 * - Khách hàng và kế toán chỉ cần 1 ảnh duy nhất để xem trọn vẹn 3 nội dung
 */

// Lọc ghi chú hiển thị cho đơn nhập hàng NCC: loại bỏ tag kỹ thuật nội bộ và bỏ qua nếu chỉ có chữ mặc định "Nhập hàng"
export const extractDisplaySupplierImportNote = (rawNote) => {
  if (!rawNote || typeof rawNote !== 'string') return '';
  const cleaned = rawNote
    .replace(/\[Đã kiểm tra hợp lệ\]/gi, '')
    .replace(/\[(?:offsetPaymentId|offsetSupplierPaymentId|offsetPairId|paymentId|autoDeductDate|autoDeductTxId):[^\]]+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  // Chuẩn hóa bỏ dấu và dấu câu ở đầu/cuối để nhận diện chính xác trường hợp chỉ có chữ "nhập hàng"
  const normalized = cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/^[-–—:.,;!?\s]+|[-–—:.,;!?\s]+$/g, '')
    .replace(/\s+/g, ' ');

  if (!normalized || normalized === 'nhap hang') {
    return '';
  }
  return cleaned;
};

/**
 * ── 4. TẠO ẢNH BÁO CÁO NHẬP HÀNG NHÀ CUNG CẤP TRONG NGÀY ──
 */
export const generateSupplierImportsImage = ({
  selectedDate,
  supplierTransactions = [],
  supplierPayments = [],
}) => {
  if (typeof document === 'undefined') return null;

  const txs = Array.isArray(supplierTransactions) ? supplierTransactions : [];
  const pays = Array.isArray(supplierPayments) ? supplierPayments : [];
  const totalImport = txs.reduce((sum, t) => sum + (parseFloat(t.totalAmount) || 0), 0);
  const totalPaid = pays.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);

  const canvasWidth = 1040;
  const paddingX = 28;
  const contentWidth = canvasWidth - paddingX * 2;
  const headerHeight = 82;
  const summaryHeight = 76;
  const tableHeaderHeight = 38;

  const colStt = 52;
  const colSupplier = 230;
  const colAmount = 175;
  const colDetail = contentWidth - colStt - colSupplier - colAmount;

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  tempCtx.font = '13px Arial, sans-serif';

  const preparedRows = txs.map((tx, idx) => {
    const items = Array.isArray(tx.items) ? tx.items : [];
    const displayNote = extractDisplaySupplierImportNote(tx.note);
    const detailLines = [];
    const hasItems = items.length > 0;

    if (hasItems) {
      tempCtx.font = '13px Arial, sans-serif';
      items.forEach((it) => {
        const name = it.productName || it.rawName || it.name || 'Thịt';
        const qty = it.quantity != null && it.quantity !== '' ? `${it.quantity} ${it.unit || 'kg'}` : '';
        const price = it.price ? formatCurrency(it.price) : '';
        const amt = it.amount ? formatCurrency(it.amount) : '';
        const line = qty && price
          ? `• ${name}: ${qty} × ${price} = ${amt}`
          : `• ${name}${amt ? `: ${amt}` : ''}`;
        const wrapped = wrapText(tempCtx, line, colDetail - 20);
        const linesToAdd = wrapped.length > 0 ? wrapped : [line];
        linesToAdd.forEach((ln) => detailLines.push({ text: ln, isNote: false }));
      });

      // Chỉ thêm dòng ghi chú riêng nếu đơn có text ghi chú thực sự (khác mặc định "Nhập hàng")
      if (displayNote) {
        tempCtx.font = 'italic 12.5px Arial, sans-serif';
        const noteFullText = `Ghi chú: ${displayNote}`;
        const wrappedNote = wrapText(tempCtx, noteFullText, colDetail - 20);
        const noteLinesToAdd = wrappedNote.length > 0 ? wrappedNote : [noteFullText];
        noteLinesToAdd.forEach((ln) => detailLines.push({ text: ln, isNote: true }));
      }
    } else {
      tempCtx.font = '13px Arial, sans-serif';
      const fallbackText = displayNote || 'Nhập hàng nhà cung cấp';
      const wrapped = wrapText(tempCtx, fallbackText, colDetail - 20);
      const linesToAdd = wrapped.length > 0 ? wrapped : [fallbackText];
      linesToAdd.forEach((ln) => detailLines.push({ text: ln, isNote: false }));
    }

    const hasNoteLine = hasItems && Boolean(displayNote);
    const rowHeight = Math.max(46, 20 + detailLines.length * 19 + (hasNoteLine ? 4 : 0));
    return {
      stt: idx + 1,
      supplierName: tx.supplierName || 'Nhà cung cấp',
      totalAmount: parseFloat(tx.totalAmount) || 0,
      detailLines,
      hasItems,
      rowHeight,
    };
  });

  // Chuẩn bị bảng chi tiết thanh toán cho nhà cung cấp trong ngày (chỉ hiển thị nếu có phát sinh thanh toán)
  const preparedPaymentRows = pays
    .filter((p) => (parseFloat(p.amount) || 0) > 0)
    .map((p, idx) => {
      // Làm sạch các tag kỹ thuật nội bộ (offsetPaymentId / offsetPairId) khỏi ghi chú hiển thị
      const cleanNote = String(p.note || '')
        .replace(/\[(?:offsetPaymentId|offsetSupplierPaymentId|offsetPairId|paymentId):[^\]]+\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Thanh toán công nợ nhà cung cấp';
      const wrappedNote = wrapText(tempCtx, cleanNote, colDetail - 20);
      const noteLines = wrappedNote.length > 0 ? wrappedNote : [cleanNote];
      const rowHeight = Math.max(42, 18 + noteLines.length * 19);
      return {
        stt: idx + 1,
        supplierName: p.supplierName || 'Nhà cung cấp',
        amount: parseFloat(p.amount) || 0,
        noteLines,
        rowHeight,
      };
    });

  const rowsHeight = preparedRows.length > 0
    ? preparedRows.reduce((sum, r) => sum + r.rowHeight, 0)
    : 64;
  const footerHeight = 46;
  const paymentSectionGap = preparedPaymentRows.length > 0 ? 18 : 0;
  const paymentTitleHeight = preparedPaymentRows.length > 0 ? 34 : 0;
  const paymentTableHeaderHeight = preparedPaymentRows.length > 0 ? 36 : 0;
  const paymentRowsHeight = preparedPaymentRows.reduce((sum, r) => sum + r.rowHeight, 0);
  const paymentFooterHeight = preparedPaymentRows.length > 0 ? 44 : 0;
  const paymentSectionTotalHeight =
    paymentSectionGap + paymentTitleHeight + paymentTableHeaderHeight + paymentRowsHeight + paymentFooterHeight;

  const canvasHeight =
    headerHeight + summaryHeight + tableHeaderHeight + rowsHeight + footerHeight + paymentSectionTotalHeight + 28;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Header màu đỏ cam đậm phân biệt rõ báo cáo NCC
  ctx.fillStyle = '#9A3412';
  ctx.fillRect(0, 0, canvasWidth, headerHeight);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`🥩 BÁO CÁO NHẬP HÀNG NHÀ CUNG CẤP NGÀY ${selectedDate}`, canvasWidth / 2, headerHeight / 2 - 10);
  ctx.fillStyle = '#FED7AA';
  ctx.font = 'bold 13px Arial, sans-serif';
  ctx.fillText(`Tổng hợp toàn bộ đơn nhập thịt và thanh toán nhà cung cấp trong ngày`, canvasWidth / 2, headerHeight / 2 + 16);

  // Khối tóm tắt 3 ô
  const sumY = headerHeight + 12;
  const boxW = (contentWidth - 20) / 3;
  const summaryBoxes = [
    { label: 'TỔNG TIỀN NHẬP HÀNG', value: formatCurrency(totalImport), bg: '#FFF7ED', border: '#FDBA74', color: '#C2410C' },
    { label: 'SỐ LƯỢT NHẬP TRONG NGÀY', value: `${txs.length} đơn`, bg: '#F8FAFC', border: '#CBD5E1', color: '#0F172A' },
    { label: 'ĐÃ TRẢ NCC TRONG NGÀY', value: formatCurrency(totalPaid), bg: '#F0FDF4', border: '#86EFAC', color: '#15803D' },
  ];

  summaryBoxes.forEach((box, i) => {
    const bx = paddingX + i * (boxW + 10);
    ctx.fillStyle = box.bg;
    ctx.fillRect(bx, sumY, boxW, 54);
    ctx.strokeStyle = box.border;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx, sumY, boxW, 54);

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(box.label, bx + boxW / 2, sumY + 17);

    ctx.fillStyle = box.color;
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText(box.value, bx + boxW / 2, sumY + 38);
  });

  // Bảng chi tiết
  const thY = headerHeight + summaryHeight;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(paddingX, thY, contentWidth, tableHeaderHeight);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(paddingX, thY, contentWidth, tableHeaderHeight);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 12.5px Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText('STT', paddingX + colStt / 2, thY + tableHeaderHeight / 2);
  ctx.textAlign = 'left';
  ctx.fillText('NHÀ CUNG CẤP', paddingX + colStt + 10, thY + tableHeaderHeight / 2);
  ctx.fillText('CHI TIẾT MẶT HÀNG NHẬP', paddingX + colStt + colSupplier + 10, thY + tableHeaderHeight / 2);
  ctx.textAlign = 'right';
  ctx.fillText('THÀNH TIỀN', paddingX + contentWidth - 12, thY + tableHeaderHeight / 2);

  let curY = thY + tableHeaderHeight;
  if (preparedRows.length === 0) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(paddingX, curY, contentWidth, 64);
    ctx.strokeStyle = '#E2E8F0';
    ctx.strokeRect(paddingX, curY, contentWidth, 64);
    ctx.fillStyle = '#64748B';
    ctx.font = 'italic 14px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Chưa có giao dịch nhập hàng nhà cung cấp nào trong ngày ${selectedDate}.`, canvasWidth / 2, curY + 32);
    curY += 64;
  } else {
    preparedRows.forEach((r, idx) => {
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(paddingX, curY, contentWidth, r.rowHeight);
      ctx.strokeStyle = '#E2E8F0';
      ctx.strokeRect(paddingX, curY, contentWidth, r.rowHeight);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(r.stt), paddingX + colStt / 2, curY + 23);

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 13.5px Arial, sans-serif';
      ctx.textAlign = 'left';
      const supLines = wrapText(ctx, r.supplierName, colSupplier - 18);
      supLines.slice(0, 2).forEach((ln, lIdx) => {
        ctx.fillText(ln, paddingX + colStt + 10, curY + 22 + lIdx * 18);
      });

      // Vẽ chi tiết từng mặt hàng và dòng ghi chú (nếu có ghi chú khác mặc định "Nhập hàng")
      let detailLineY = 22;
      let hasAppliedNoteGap = false;
      r.detailLines.forEach((entry) => {
        if (entry.isNote) {
          if (!hasAppliedNoteGap && r.hasItems) {
            detailLineY += 4;
            hasAppliedNoteGap = true;
          }
          ctx.fillStyle = '#B45309';
          ctx.font = 'italic 12.5px Arial, sans-serif';
        } else {
          ctx.fillStyle = '#334155';
          ctx.font = '13px Arial, sans-serif';
        }
        ctx.fillText(entry.text, paddingX + colStt + colSupplier + 10, curY + detailLineY);
        detailLineY += 19;
      });

      ctx.fillStyle = '#DC2626';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(formatCurrency(r.totalAmount), paddingX + contentWidth - 12, curY + 23);

      curY += r.rowHeight;
    });
  }

  // Dòng tổng cộng nhập hàng cuối bảng
  ctx.fillStyle = '#FFF7ED';
  ctx.fillRect(paddingX, curY, contentWidth, footerHeight);
  ctx.strokeStyle = '#FDBA74';
  ctx.strokeRect(paddingX, curY, contentWidth, footerHeight);
  ctx.fillStyle = '#9A3412';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`TỔNG CỘNG NHẬP HÀNG (${txs.length} ĐƠN):`, paddingX + 14, curY + footerHeight / 2);
  ctx.textAlign = 'right';
  ctx.fillText(formatCurrency(totalImport), paddingX + contentWidth - 12, curY + footerHeight / 2);
  curY += footerHeight;

  // Bảng chi tiết thanh toán nhà cung cấp trong ngày (chỉ vẽ khi có thanh toán phát sinh)
  if (preparedPaymentRows.length > 0) {
    curY += paymentSectionGap;

    // Thanh tiêu đề khối thanh toán NCC
    ctx.fillStyle = '#166534';
    ctx.fillRect(paddingX, curY, contentWidth, paymentTitleHeight);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `💵 CHI TIẾT THANH TOÁN NHÀ CUNG CẤP TRONG NGÀY (${preparedPaymentRows.length} LƯỢT)`,
      paddingX + 14,
      curY + paymentTitleHeight / 2
    );
    curY += paymentTitleHeight;

    // Header bảng thanh toán
    ctx.fillStyle = '#DCFCE7';
    ctx.fillRect(paddingX, curY, contentWidth, paymentTableHeaderHeight);
    ctx.strokeStyle = '#86EFAC';
    ctx.lineWidth = 1;
    ctx.strokeRect(paddingX, curY, contentWidth, paymentTableHeaderHeight);

    ctx.fillStyle = '#166534';
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STT', paddingX + colStt / 2, curY + paymentTableHeaderHeight / 2);
    ctx.textAlign = 'left';
    ctx.fillText('NHÀ CUNG CẤP', paddingX + colStt + 10, curY + paymentTableHeaderHeight / 2);
    ctx.fillText('GHI CHÚ THANH TOÁN', paddingX + colStt + colSupplier + 10, curY + paymentTableHeaderHeight / 2);
    ctx.textAlign = 'right';
    ctx.fillText('SỐ TIỀN TRẢ', paddingX + contentWidth - 12, curY + paymentTableHeaderHeight / 2);
    curY += paymentTableHeaderHeight;

    preparedPaymentRows.forEach((pRow, idx) => {
      ctx.fillStyle = idx % 2 === 1 ? '#F0FDF4' : '#FFFFFF';
      ctx.fillRect(paddingX, curY, contentWidth, pRow.rowHeight);
      ctx.strokeStyle = '#BBF7D0';
      ctx.strokeRect(paddingX, curY, contentWidth, pRow.rowHeight);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(pRow.stt), paddingX + colStt / 2, curY + 21);

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 13.5px Arial, sans-serif';
      ctx.textAlign = 'left';
      const supLines = wrapText(ctx, pRow.supplierName, colSupplier - 18);
      supLines.slice(0, 2).forEach((ln, lIdx) => {
        ctx.fillText(ln, paddingX + colStt + 10, curY + 21 + lIdx * 18);
      });

      ctx.fillStyle = '#334155';
      ctx.font = '13px Arial, sans-serif';
      pRow.noteLines.forEach((ln, lIdx) => {
        ctx.fillText(ln, paddingX + colStt + colSupplier + 10, curY + 21 + lIdx * 19);
      });

      ctx.fillStyle = '#15803D';
      ctx.font = 'bold 14px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(formatCurrency(pRow.amount), paddingX + contentWidth - 12, curY + 21);

      curY += pRow.rowHeight;
    });

    // Dòng tổng cộng thanh toán NCC
    ctx.fillStyle = '#DCFCE7';
    ctx.fillRect(paddingX, curY, contentWidth, paymentFooterHeight);
    ctx.strokeStyle = '#86EFAC';
    ctx.strokeRect(paddingX, curY, contentWidth, paymentFooterHeight);
    ctx.fillStyle = '#166534';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`TỔNG CỘNG ĐÃ THANH TOÁN NCC (${preparedPaymentRows.length} LƯỢT):`, paddingX + 14, curY + paymentFooterHeight / 2);
    ctx.textAlign = 'right';
    ctx.fillText(formatCurrency(totalPaid), paddingX + contentWidth - 12, curY + paymentFooterHeight / 2);
  }

  const isMobileEnv = isMobileDevice();
  const dataUri = isMobileEnv ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUri;
};

/**
 * ── ẢNH 5: BÁO CÁO NHÀ HÀNG CHƯA CÓ KÝ NHẬN (ÁP DỤNG CHO CÁC NHÀ HÀNG YÊU CẦU KÝ NHẬN) ──
 */
export const generateUnsignedSignatureImage = ({
  selectedDate,
  unsignedItems = [],
}) => {
  if (typeof document === 'undefined') return null;

  const list = Array.isArray(unsignedItems) ? unsignedItems : [];
  const totalAmount = list.reduce((sum, it) => sum + Math.round(Number(it.totalAmount || 0)), 0);

  const isMobileEnv = isMobileDevice();
  const scale = isMobileEnv ? 1.5 : 2;
  const width = 960;
  const padX = 24;
  const headerH = 84;
  const summaryH = 56;
  const tableHeaderH = 40;
  const rowH = 44;
  const emptyBoxH = 110;
  const footerH = 38;

  const bodyH = list.length > 0
    ? tableHeaderH + list.length * rowH + 16
    : emptyBoxH + 16;
  const totalHeight = headerH + summaryH + bodyH + footerH + 24;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(totalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Nền trắng sạch sẽ
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);

  // 1. Banner tiêu đề (Đỏ rượu vang #9F1239 nổi bật cảnh báo ký nhận)
  ctx.fillStyle = '#9F1239';
  ctx.fillRect(0, 0, width, headerH);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 23px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Không đặt emoji đầu chuỗi khi textAlign='center' để tránh bug lệch phải trên iOS Safari Canvas2D
  ctx.fillText('BÁO CÁO NHÀ HÀNG CHƯA CÓ KÝ NHẬN', width / 2, headerH / 2 - 11);

  ctx.fillStyle = '#FFE4E6';
  ctx.font = 'bold 13px Arial, sans-serif';
  ctx.fillText(`Ngày báo cáo: ${selectedDate} • Áp dụng cho các nhà hàng yêu cầu theo dõi ký nhận`, width / 2, headerH / 2 + 16);

  // 2. Thanh tóm tắt tổng số đơn & tổng tiền chưa ký nhận
  let curY = headerH + 12;
  ctx.fillStyle = list.length > 0 ? '#FFF1F2' : '#ECFDF5';
  ctx.strokeStyle = list.length > 0 ? '#FECDD3' : '#A7F3D0';
  ctx.lineWidth = 1.5;
  ctx.fillRect(padX, curY, width - padX * 2, summaryH - 12);
  ctx.strokeRect(padX, curY, width - padX * 2, summaryH - 12);

  ctx.textAlign = 'left';
  ctx.fillStyle = list.length > 0 ? '#9F1239' : '#065F46';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText(
    list.length > 0
      ? `⚠️ Phát hiện ${list.length} đơn công nợ CHƯA CÓ KÝ NHẬN`
      : `✅ Tất cả nhà hàng yêu cầu ký nhận đều đã ký đủ`,
    padX + 16,
    curY + (summaryH - 12) / 2
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = list.length > 0 ? '#BE123C' : '#059669';
  ctx.font = 'bold 16px Arial, sans-serif';
  ctx.fillText(
    `Tổng tiền: ${new Intl.NumberFormat('vi-VN').format(totalAmount)} đ`,
    width - padX - 16,
    curY + (summaryH - 12) / 2
  );

  curY += summaryH;

  // 3. Nội dung bảng danh sách hoặc thông báo sạch
  if (list.length === 0) {
    ctx.fillStyle = '#F0FDF4';
    ctx.strokeStyle = '#BBF7D0';
    ctx.lineWidth = 1.2;
    ctx.fillRect(padX, curY, width - padX * 2, emptyBoxH);
    ctx.strokeRect(padX, curY, width - padX * 2, emptyBoxH);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#15803D';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText('Không có đơn công nợ nào thiếu chữ ký nhận!', width / 2, curY + emptyBoxH / 2 - 10);
    ctx.fillStyle = '#166534';
    ctx.font = '13.5px Arial, sans-serif';
    ctx.fillText('Tất cả cơ sở thuộc nhóm yêu cầu ký nhận đã được xác nhận đầy đủ.', width / 2, curY + emptyBoxH / 2 + 16);
    curY += emptyBoxH + 16;
  } else {
    const tableW = width - padX * 2;
    const colSTT = padX + 30;
    const colName = padX + 70;
    const colDate = padX + tableW - 350;
    const colAmount = padX + tableW - 175;
    const colStatus = padX + tableW - 14;

    // Header bảng
    ctx.fillStyle = '#FFE4E6';
    ctx.fillRect(padX, curY, tableW, tableHeaderH);
    ctx.strokeStyle = '#FECDD3';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, curY, tableW, tableHeaderH);

    ctx.fillStyle = '#881337';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STT', colSTT, curY + tableHeaderH / 2);
    ctx.textAlign = 'left';
    ctx.fillText('NHÀ HÀNG / CƠ SỞ', colName, curY + tableHeaderH / 2);
    ctx.textAlign = 'center';
    ctx.fillText('NGÀY GIAO', colDate, curY + tableHeaderH / 2);
    ctx.textAlign = 'right';
    ctx.fillText('SỐ TIỀN (VNĐ)', colAmount, curY + tableHeaderH / 2);
    ctx.textAlign = 'right';
    ctx.fillText('TRẠNG THÁI', colStatus, curY + tableHeaderH / 2);

    curY += tableHeaderH;

    list.forEach((item, idx) => {
      const itemDateKey = toDateKey(item.date);
      const isTodayItem = itemDateKey === selectedDate;
      ctx.fillStyle = isTodayItem ? '#FFF7ED' : (idx % 2 === 0 ? '#FFFFFF' : '#FFF8F8');
      ctx.fillRect(padX, curY, tableW, rowH);

      ctx.strokeStyle = '#FECDD3';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(padX, curY, tableW, rowH);

      const midY = curY + rowH / 2;

      // STT
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = 'bold 13.5px Arial, sans-serif';
      ctx.fillText(String(idx + 1), colSTT, midY);

      // Tên nhà hàng
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 14.5px Arial, sans-serif';
      const displayName = String(item.customerName || 'Nhà hàng').slice(0, 38);
      ctx.fillText(displayName, colName, midY);

      // Ngày giao
      ctx.textAlign = 'center';
      ctx.fillStyle = isTodayItem ? '#C2410C' : '#475569';
      ctx.font = isTodayItem ? 'bold 13.5px Arial, sans-serif' : '13.5px Arial, sans-serif';
      ctx.fillText(itemDateKey || '', colDate, midY);

      // Số tiền
      ctx.textAlign = 'right';
      ctx.fillStyle = '#BE123C';
      ctx.font = 'bold 14.5px Arial, sans-serif';
      ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(Math.round(Number(item.totalAmount || 0)))} đ`, colAmount, midY);

      // Trạng thái (vẽ badge nền vàng cam không dùng emoji để tránh bug lệch phải trên iOS Safari)
      const statusText = isTodayItem ? 'Chưa ký (Hôm nay)' : 'Chưa ký nhận';
      ctx.font = 'bold 12px Arial, sans-serif';
      const badgePadX = 10;
      const badgeW = Math.ceil(ctx.measureText(statusText).width) + badgePadX * 2;
      const badgeH = 24;
      const badgeX = colStatus - badgeW;
      const badgeY = midY - badgeH / 2;

      ctx.fillStyle = isTodayItem ? '#FFEDD5' : '#FEF3C7';
      ctx.strokeStyle = isTodayItem ? '#FDBA74' : '#FDE68A';
      ctx.lineWidth = 1;
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
      ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);

      ctx.textAlign = 'center';
      ctx.fillStyle = isTodayItem ? '#C2410C' : '#B45309';
      ctx.fillText(statusText, badgeX + badgeW / 2, midY);

      curY += rowH;
    });

    curY += 16;
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'italic 12px Arial, sans-serif';
  ctx.fillText(`Hệ thống quản lý công nợ thịt • Tự động kiểm tra các nhà hàng có bật theo dõi ký nhận`, width / 2, totalHeight - 18);

  const dataUri = isMobileEnv ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUri;
};

/**
 * @param {Object} params
 * @param {string} params.selectedDate - Ngày xuất báo cáo (DD/MM/YYYY)
 * @param {string} [params.img1] - Data URI ảnh Báo cáo công nợ ngày
 * @param {string} [params.img2] - Data URI ảnh Khách quen chưa có đơn
 * @param {string} [params.img3] - Data URI ảnh Báo cáo đơn nợ trùng
 * @param {string} [params.img4] - Data URI ảnh Nhập hàng nhà cung cấp
 * @param {string} [params.img5] - Data URI ảnh Nhà hàng chưa có ký nhận
 * @returns {Promise<string|null>} Data URI ảnh dài tổng hợp
 */
export const generateCombinedDailyBundleImage = async ({
  selectedDate,
  img1,
  img2,
  img3,
  img4,
  img5,
}) => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  const validEntries = [
    { img: img1, title: 'BÁO CÁO CÔNG NỢ & THU TIỀN TRONG NGÀY' },
    { img: img2, title: 'DANH SÁCH KHÁCH QUEN CHƯA LÊN ĐƠN HÔM NAY' },
    { img: img3, title: 'BÁO CÁO ĐƠN NỢ TRÙNG TRONG NGÀY' },
    { img: img4, title: 'BÁO CÁO NHẬP HÀNG NHÀ CUNG CẤP TRONG NGÀY' },
    { img: img5, title: 'BÁO CÁO NHÀ HÀNG CHƯA CÓ KÝ NHẬN' },
  ].filter((item) => item.img && typeof item.img === 'string' && item.img.length > 50 && !item.img.startsWith('data:,'));

  if (validEntries.length === 0) return null;

  try {
    const loadHtmlImage = (dataUri) => {
      return new Promise((resolve) => {
        const imageObj = new window.Image();
        imageObj.crossOrigin = 'anonymous';
        imageObj.onload = () => resolve(imageObj);
        imageObj.onerror = () => resolve(null);
        imageObj.src = dataUri;
      });
    };

    const loadedResults = await Promise.all(
      validEntries.map(async (entry) => {
        const domImg = await loadHtmlImage(entry.img);
        return domImg ? { domImg, title: entry.title } : null;
      })
    );

    const activeImages = loadedResults.filter(Boolean);
    if (activeImages.length === 0) return null;

    const maxImgWidth = Math.max(...activeImages.map((it) => it.domImg.naturalWidth || it.domImg.width || 800));
    const padding = 20;
    const canvasWidth = Math.max(maxImgWidth + padding * 2, 900);
    const bannerHeight = 84;
    const sectionGap = 24;

    let totalImagesHeight = 0;
    activeImages.forEach((it) => {
      totalImagesHeight += (it.domImg.naturalHeight || it.domImg.height || 600);
    });

    const canvasHeight = bannerHeight + totalImagesHeight + sectionGap * (activeImages.length - 1) + padding * 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Nền trắng xám hiện đại
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // Banner chính (Xanh lục đậm #065F46)
    ctx.fillStyle = '#065F46';
    ctx.fillRect(0, 0, canvasWidth, bannerHeight);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`📦 TRỌN BỘ BÁO CÁO TỔNG HỢP TOÀN DIỆN NGÀY ${selectedDate}`, canvasWidth / 2, bannerHeight / 2 - 10);

    ctx.fillStyle = '#A7F3D0';
    ctx.font = 'bold 13.5px Arial, sans-serif';
    ctx.fillText(`(Gồm: Công nợ ngày • Khách chưa lên đơn • Đơn nợ trùng • Nhập hàng NCC • Chưa ký nhận)`, canvasWidth / 2, bannerHeight / 2 + 16);

    let curY = bannerHeight + padding;

    activeImages.forEach((it) => {
      const imgW = it.domImg.naturalWidth || it.domImg.width;
      const imgH = it.domImg.naturalHeight || it.domImg.height;
      const drawX = Math.round((canvasWidth - imgW) / 2);

      // Khung nền và ảnh
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(drawX, curY, imgW, imgH);
      ctx.drawImage(it.domImg, drawX, curY, imgW, imgH);

      // Viền phân tách
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(drawX, curY, imgW, imgH);

      curY += imgH + sectionGap;
    });

    const isMobileEnv = isMobileDevice();
    const combinedUri = isMobileEnv ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;
    return combinedUri;
  } catch (combineErr) {
    console.error('[GENERATE COMBINED DAILY BUNDLE ERROR]', combineErr);
    return null;
  }
};

/**
 * ── HÀM CHÍNH: XUẤT VÀ TẢI TRỌN BỘ 3 ẢNH BÁO CÁO ──
 *
 * @param {Object} params
 * @param {string} params.selectedDate - Ngày xuất báo cáo (DD/MM/YYYY)
 * @param {Array} [params.transactions] - Danh sách giao dịch nợ (nếu có sẵn)
 * @param {Array} [params.payments] - Danh sách thanh toán (nếu có sẵn)
 * @param {Array} [params.customers] - Danh sách khách hàng (nếu có sẵn)
 * @param {boolean} [params.returnImagesOnly=false] - Nếu true, chỉ trả về các ảnh mà không tự động download/share
 * @param {Function} [params.onProgress] - Callback cập nhật trạng thái tiến trình
 * @returns {Promise<{ success: boolean, count: number, img1?: string, img2?: string, img3?: string, combinedImg?: string, itemsToExport?: Array }>}
 */
export const exportDailyReportBundle = async ({
  selectedDate,
  transactions = null,
  payments = null,
  customers = null,
  returnImagesOnly = false,
  onProgress = null,
} = {}) => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    showGlobalToast('Tính năng xuất ảnh chỉ hỗ trợ trên môi trường Web.', 'warning');
    return { success: false, count: 0 };
  }

  const dateStr = toDateKey(selectedDate) || toDateKey(new Date());
  const dateFileClean = dateStr.replace(/\//g, '_');

  try {
    onProgress?.('Đang chuẩn bị dữ liệu báo cáo...');

    // 1. Tải dữ liệu nếu chưa được truyền vào (dùng catch từng promise tránh reject cả cụm)
    let finalTransactions = transactions;
    let finalPayments = payments;
    let finalCustomers = customers;
    let supplierDailyData = { transactions: [], payments: [] };
    let unsignedDebtsItems = [];
    // Ghi lại phần dữ liệu tải lỗi để báo cho người dùng — tránh ảnh vẽ ra "trống" mà trông như số liệu thật
    const loadFailures = [];

    let allHistoryTransactions = Array.isArray(finalTransactions) ? finalTransactions : null;
    const hasPastDaysInPassedTx = Array.isArray(finalTransactions) && finalTransactions.some((t) => {
      const k = toDateKey(t?.date);
      return k && k !== dateStr;
    });

    const promises = [];
    promises.push(
      api.get('/suppliers/daily-imports', { params: { date: dateStr } })
        .then((res) => {
          if (res.data?.success && res.data?.data) {
            supplierDailyData = res.data.data;
          } else {
            loadFailures.push('nhập hàng nhà cung cấp');
          }
        })
        .catch((err) => {
          console.warn('Lỗi tải nhập hàng NCC trong ngày:', err);
          loadFailures.push('nhập hàng nhà cung cấp');
        })
    );
    promises.push(
      api.get('/transactions/unsigned-debts')
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data?.data?.items)) {
            unsignedDebtsItems = res.data.data.items;
          }
        })
        .catch((err) => {
          console.warn('Lỗi tải danh sách công nợ chưa ký nhận:', err);
          loadFailures.push('đơn chưa ký nhận');
        })
    );
    if (!finalTransactions || !hasPastDaysInPassedTx) {
      // Tải song song lịch sử giao dịch 1 lần duy nhất thay vì gọi 2 lần nối tiếp
      promises.push(
        api.get('/transactions')
          .then((res) => {
            const list = res.data?.data || [];
            if (!finalTransactions) finalTransactions = list;
            allHistoryTransactions = list;
          })
          .catch((err) => {
            console.warn('Lỗi tải lịch sử giao dịch:', err);
            loadFailures.push('đơn nợ');
            if (!finalTransactions) finalTransactions = [];
            if (!allHistoryTransactions) allHistoryTransactions = finalTransactions;
          })
      );
    }
    if (!finalPayments) {
      promises.push(
        api.get('/payments', { params: { date: dateStr } })
          .then((res) => {
            finalPayments = res.data?.data || [];
          })
          .catch((err) => {
            console.warn('Lỗi tải thanh toán trong ngày:', err);
            loadFailures.push('thu tiền trong ngày');
            finalPayments = [];
          })
      );
    }
    if (!finalCustomers) {
      promises.push(
        api.get('/customers?isBadDebt=false')
          .then((res) => {
            finalCustomers = res.data?.data || [];
          })
          .catch((err) => {
            console.warn('Lỗi tải danh sách khách hàng:', err);
            loadFailures.push('danh sách khách hàng');
            finalCustomers = [];
          })
      );
    }

    if (promises.length > 0) {
      await Promise.allSettled(promises);
    }

    finalTransactions = Array.isArray(finalTransactions) ? finalTransactions : [];
    finalPayments = Array.isArray(finalPayments) ? finalPayments : [];
    finalCustomers = Array.isArray(finalCustomers) ? finalCustomers : [];
    allHistoryTransactions = Array.isArray(allHistoryTransactions) ? allHistoryTransactions : finalTransactions;

    // 2. Tạo Ảnh 1: Báo cáo công nợ & thu tiền trong ngày
    onProgress?.('Đang tạo ảnh 1/5: Báo cáo công nợ ngày...');
    let img1 = null;
    try {
      img1 = generateDailyDebtImage({
        selectedDate: dateStr,
        transactions: finalTransactions,
        payments: finalPayments,
      });
    } catch (e1) {
      console.warn('Lỗi khi vẽ ảnh 1 (Công nợ ngày):', e1);
    }

    // 3. Tạo Ảnh 2: Danh sách khách quen chưa có đơn nợ hôm nay
    onProgress?.('Đang tạo ảnh 2/5: Khách quen chưa có đơn...');
    let img2 = null;
    try {
      img2 = generateMissingCustomersImage({
        selectedDate: dateStr,
        allTransactions: allHistoryTransactions,
        customers: finalCustomers,
      });
    } catch (e2) {
      console.warn('Lỗi khi vẽ ảnh 2 (Khách quen sót đơn):', e2);
    }

    // 4. Tạo Ảnh 3: Báo cáo đơn nợ trùng / khách trùng (nhường 1 nhịp ngắn để Safari/Mobile giải phóng bộ nhớ canvas trước đó)
    await new Promise((r) => setTimeout(r, 30));
    onProgress?.('Đang tạo ảnh 3/5: Báo cáo đơn nợ trùng...');
    let img3 = null;
    try {
      img3 = generateDuplicateDebtsImage({
        selectedDate: dateStr,
        transactions: finalTransactions,
        customers: finalCustomers,
      });
    } catch (e3) {
      console.warn('Lỗi khi vẽ ảnh 3 (Đơn trùng):', e3);
    }

    // 5. Tạo Ảnh 4: Báo cáo nhập hàng nhà cung cấp trong ngày
    await new Promise((r) => setTimeout(r, 30));
    onProgress?.('Đang tạo ảnh 4/5: Nhập hàng nhà cung cấp...');
    let img4 = null;
    try {
      img4 = generateSupplierImportsImage({
        selectedDate: dateStr,
        supplierTransactions: supplierDailyData?.transactions || [],
        supplierPayments: supplierDailyData?.payments || [],
      });
    } catch (e4) {
      console.warn('Lỗi khi vẽ ảnh 4 (Nhập hàng NCC):', e4);
    }

    // 5B. Tạo Ảnh 5: Báo cáo nhà hàng chưa có ký nhận (áp dụng cho nhà hàng yêu cầu ký nhận)
    await new Promise((r) => setTimeout(r, 30));
    onProgress?.('Đang tạo ảnh 5/5: Nhà hàng chưa có ký nhận...');
    let img5 = null;
    try {
      img5 = generateUnsignedSignatureImage({
        selectedDate: dateStr,
        unsignedItems: unsignedDebtsItems,
      });
    } catch (e5) {
      console.warn('Lỗi khi vẽ ảnh 5 (Chưa có ký nhận):', e5);
    }

    // 6. Tạo Ảnh Dài Tổng Hợp All-In-One (Tránh lỗi trùng ảnh Zalo trên mobile)
    await new Promise((r) => setTimeout(r, 30));
    let combinedImg = null;
    try {
      combinedImg = await generateCombinedDailyBundleImage({
        selectedDate: dateStr,
        img1,
        img2,
        img3,
        img4,
        img5,
      });
    } catch (combErr) {
      console.warn('Lỗi khi ghép ảnh tổng hợp:', combErr);
    }

    const imgExt = isMobileDevice() ? 'jpg' : 'png';
    const itemsToExport = [];
    if (img1) {
      itemsToExport.push({
        id: 'img1',
        imageUri: img1,
        fileName: `1_BaoCaoCongNo_Ngay_${dateFileClean}.${imgExt}`,
        title: `Báo cáo công nợ ngày ${dateStr}`,
      });
    }
    if (img2) {
      itemsToExport.push({
        id: 'img2',
        imageUri: img2,
        fileName: `2_KhachChuaLenDon_Ngay_${dateFileClean}.${imgExt}`,
        title: `Khách chưa lên đơn ngày ${dateStr}`,
      });
    }
    if (img3 && typeof img3 === 'string' && img3.length > 50 && !img3.startsWith('data:,')) {
      itemsToExport.push({
        id: 'img3',
        imageUri: img3,
        fileName: `3_DonNoTrung_Ngay_${dateFileClean}.${imgExt}`,
        title: `Đơn nợ trùng ngày ${dateStr}`,
      });
    } else {
      console.warn('Không tạo được ảnh đơn trùng (img3 rỗng hoặc lỗi bộ nhớ).');
    }
    if (img4 && typeof img4 === 'string' && img4.length > 50 && !img4.startsWith('data:,')) {
      itemsToExport.push({
        id: 'img4',
        imageUri: img4,
        fileName: `4_NhapHangNCC_Ngay_${dateFileClean}.${imgExt}`,
        title: `Nhập hàng nhà cung cấp ngày ${dateStr}`,
      });
    }
    if (img5 && typeof img5 === 'string' && img5.length > 50 && !img5.startsWith('data:,')) {
      itemsToExport.push({
        id: 'img5',
        imageUri: img5,
        fileName: `5_ChuaCoKyNhan_Ngay_${dateFileClean}.${imgExt}`,
        title: `Nhà hàng chưa có ký nhận ngày ${dateStr}`,
      });
    }

    if (itemsToExport.length === 0 && !combinedImg) {
      showGlobalToast('Không thể tạo hình ảnh báo cáo (dữ liệu trống hoặc thiết bị không hỗ trợ).', 'warning');
      return { success: false, count: 0 };
    }

    // Báo rõ cho người dùng khi có ảnh không tạo được hoặc dữ liệu tải lỗi (trước đây chỉ ghi console → mất ảnh mà không ai biết)
    const isValidImg = (img) => typeof img === 'string' && img.length > 50 && !img.startsWith('data:,');
    // Ảnh 1 được phép rỗng khi trong ngày không có đơn/thu tiền nào → chỉ coi là lỗi nếu ngày đó có dữ liệu
    const dayHasData =
      finalTransactions.some((t) => toDateKey(t?.date) === dateStr) ||
      finalPayments.some((p) => toDateKey(p?.paidAt || p?.createdAt) === dateStr);
    const failedImages = [
      { img: img1, name: '1. Công nợ ngày', required: dayHasData },
      { img: img2, name: '2. Khách chưa lên đơn', required: true },
      { img: img3, name: '3. Đơn nợ trùng', required: true },
      { img: img4, name: '4. Nhập hàng nhà cung cấp', required: true },
      { img: img5, name: '5. Chưa có ký nhận', required: true },
    ].filter((it) => it.required && !isValidImg(it.img)).map((it) => it.name);
    if (failedImages.length > 0 || loadFailures.length > 0) {
      const parts = [];
      if (failedImages.length > 0) parts.push(`Không tạo được ảnh: ${failedImages.join(', ')}`);
      if (loadFailures.length > 0) parts.push(`Không tải được dữ liệu: ${[...new Set(loadFailures)].join(', ')} (ảnh liên quan có thể thiếu số liệu)`);
      showGlobalToast(`⚠️ ${parts.join('. ')}. Hãy thử lại hoặc báo để kiểm tra.`, 'warning');
    }

    // Nếu chỉ yêu cầu sinh ảnh để hiển thị trên Modal xem trước:
    if (returnImagesOnly) {
      return {
        success: true,
        count: itemsToExport.length,
        img1,
        img2,
        img3,
        img4,
        img5,
        combinedImg,
        itemsToExport,
        dateStr,
      };
    }

    onProgress?.(`Đang xuất ${itemsToExport.length} ảnh báo cáo...`);

    // Tự động tải tất cả file về máy tính (PC) hoặc chuyển tiếp Zalo (Mobile)
    const shareResult = await downloadOrShareMultipleImages({
      items: itemsToExport,
      title: `Trọn bộ ${itemsToExport.length} ảnh báo cáo ngày ${dateStr}`,
      text: `Báo cáo công nợ, khách chưa lên đơn, đơn trùng, nhập hàng NCC và nhà hàng chưa ký nhận ngày ${dateStr}`,
    });

    return {
      success: shareResult?.success ?? true,
      count: itemsToExport.length,
      img1,
      img2,
      img3,
      img4,
      img5,
      combinedImg,
      itemsToExport,
    };
  } catch (err) {
    console.error('[EXPORT DAILY REPORT BUNDLE ERROR]', err);
    showGlobalToast('Đã xảy ra lỗi khi tạo trọn bộ ảnh báo cáo. Vui lòng thử lại.', 'error');
    return { success: false, count: 0 };
  }
};
