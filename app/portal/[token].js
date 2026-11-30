// meat-management-fe/app/portal/[token].js
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Platform,
  SafeAreaView,
  StatusBar,
  Animated,
  Easing,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import BranchDebtModal from '../../src/components/BranchDebtModal';
import ImagePreviewModal from '../../src/components/ImagePreviewModal';
import InvoiceImageViewerModal from '../../src/components/InvoiceImageViewerModal';
import CustomerPriceCheckModal from '../../src/components/CustomerPriceCheckModal';
import ExportChainDebtModal from '../../src/components/ExportChainDebtModal';
import PortalDeliveryModal from '../../src/components/PortalDeliveryModal';
import PortalDebtActionModal from '../../src/components/PortalDebtActionModal';
import DatePickerInput from '../../src/components/DatePickerInput';
import CustomSelect from '../../src/components/CustomSelect';
import { showGlobalToast } from '../../src/store/toastStore';
import {
  downloadOrShareImage,
  downloadOrShareMultipleImages,
  downloadOrShareFile,
  shareTextToZalo,
  copyTextToClipboard,
} from '../../src/utils/imageShareHelper';
import { COLORS } from '../../src/theme';
import { cleanDisplayNote } from '../../src/utils/cleanNote';
import { matchSearch } from '../../src/utils/searchHelper';
import { getLunarDateString } from '../../src/utils/lunarCalendar';
import { isChiTuyetToanNgaCustomer, buildChiTuyetDailyMessage } from '../../src/utils/debtMessageHelper';
import { generateAutoFitXlsxBlob } from '../../src/utils/xlsxGenerator';

import { API_HOST, resolveMediaUrl } from '../../src/api/client';

const formatCurrency = (val) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
    .format(val || 0)
    .replace('₫', 'đ');

const formatShortPrice = (val) => {
  if (val == null || isNaN(val)) return '-';
  const num = Math.round(Number(val));
  return new Intl.NumberFormat('vi-VN').format(num);
};

// Đơn giá tin nhắn Zalo: Bỏ 000 ở cuối và bỏ chữ đ (ví dụ: 155000 -> 155)
const formatUnitPriceShort = (val) => {
  if (val == null || isNaN(val)) return '0';
  const num = Number(val);
  if (num % 1000 === 0) {
    return (num / 1000).toString();
  }
  return (num / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
};

// Thành tiền tin nhắn Zalo: Giữ nguyên đầy đủ số 0 có dấu chấm, bỏ chữ đ (ví dụ: 6525500 -> 6.525.500)
const formatAmountNoUnit = (val) => {
  if (val == null || isNaN(val)) return '0';
  return new Intl.NumberFormat('vi-VN').format(Math.round(Number(val)));
};

const formatDate = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const formatDateTime = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
};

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

// Helper tính khoảng ngày theo preset (tối đa theo tháng)
const getPresetRange = (presetKey) => {
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  if (presetKey === 'last_month') {
    const prevDate = new Date(y, m - 1, 1);
    const py = prevDate.getFullYear();
    const pm = prevDate.getMonth();
    const pDays = new Date(py, pm + 1, 0).getDate();
    return {
      from: `01/${pad(pm + 1)}/${py}`,
      to: `${pad(pDays)}/${pad(pm + 1)}/${py}`,
    };
  }

  if (presetKey === '7_days') {
    const fromDate = new Date(now);
    fromDate.setDate(now.getDate() - 6);
    return {
      from: `${pad(fromDate.getDate())}/${pad(fromDate.getMonth() + 1)}/${fromDate.getFullYear()}`,
      to: `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${y}`,
    };
  }

  if (presetKey === 'first_half') {
    return {
      from: `01/${pad(m + 1)}/${y}`,
      to: `15/${pad(m + 1)}/${y}`,
    };
  }

  if (presetKey === 'second_half') {
    return {
      from: `16/${pad(m + 1)}/${y}`,
      to: `${pad(daysInMonth)}/${pad(m + 1)}/${y}`,
    };
  }

  // Mặc định là Tháng này (tối đa theo tháng)
  return {
    from: `01/${pad(m + 1)}/${y}`,
    to: `${pad(daysInMonth)}/${pad(m + 1)}/${y}`,
  };
};

// Helper kiểm tra giao dịch trả lại hàng
const isReturnPayment = (pm) => {
  const note = (pm?.note || '').toLowerCase();
  return (
    note.includes('trả hàng') ||
    note.includes('trả lại') ||
    note.includes('hoàn hàng')
  );
};

// Danh sách mốc thời gian lọc nhanh (Tối đa là theo tháng)
const TIME_PRESETS = [
  { key: 'this_month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: '7_days', label: '7 ngày qua' },
  { key: 'first_half', label: '1 - 15' },
  { key: 'second_half', label: '16 - hết tháng' },
];

// Helper phân tích danh sách các món thịt trả lại từ ghi chú
const parseReturnItems = (note, defaultAmount) => {
  if (!note) return [{ type: 'RETURN', name: 'TRẢ HÀNG', quantity: null, price: null, amount: defaultAmount }];

  const isNoteLevelImport = /\b(nhập hàng|nhập thịt|nhập kho|nhập lô|mua thịt|mua hàng|nhap hang|nhap thit)\b/i.test(note || '');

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
    // 1. Xóa số tiền nằm trong ngoặc đơn: ví dụ (1.288.000), (986.400 Đ)
    clean = clean.replace(/\(\s*[\d.,]+\s*[đ₫kKVND]?\s*\)/gi, ' ').trim();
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
  roundQty1Decimal = false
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
        const rawName = item.productName || 'THỊT';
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
        const rawName = item.productName || 'THỊT';

        allDayMap[dateKey].entries.push({
          type: 'MEAT',
          isQuick,
          name: isQuick ? 'TIỀN HÀNG' : rawName.toUpperCase(),
          quantity: isQuick ? null : displayQty,
          unit: item.unit || 'kg',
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

  // Số tiền ĐÃ THANH TOÁN hiển thị: bằng tổng tiền thực tế đã phân bổ cho các ngày trong kỳ lọc
  const displayTotalPaid = totalPaidForPeriod;
  const finalDebt = Math.max(0, netPeriodAmount - displayTotalPaid);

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
      totalPaid: displayTotalPaid,
      finalDebt,
      paidBreakdownNote: paidBreakdownNote || null,
      paidDetails,
      rawPaidInPeriod: totalCashPaidInPeriodRaw,
    },
  };
};

// Helper vẽ ảnh Canvas độ nét cao 2x chuẩn hóa đơn kế toán
const drawInvoiceCanvas = (sortedDays, totals, customerName, fromDateStr = '', toDateStr = '', timePresetLabel = '', branchList = [], isChainViewAll = false) => {
  if (typeof document === 'undefined') return null;
  const startX = 36;
  const colWidths = [74, 191, 63, 98, 134]; // Tổng chiều rộng 1 panel: 560px
  const panelWidth = colWidths.reduce((a, b) => a + b, 0);
  const isSplit = sortedDays.length > 10;
  const panelGap = 16;
  const canvasWidth = isSplit ? (startX * 2 + panelWidth * 2 + panelGap) : (startX * 2 + panelWidth);

  const totalEntries = sortedDays.reduce((sum, d) => sum + d.entries.length, 0);
  let leftDays = [];
  let rightDays = [];

  if (!isSplit) {
    leftDays = sortedDays;
    rightDays = [];
  } else {
    let bestK = 1;
    let minDiff = Infinity;
    let runningLeft = 0;
    for (let k = 1; k < sortedDays.length; k++) {
      runningLeft += sortedDays[k - 1].entries.length;
      const runningRight = totalEntries - runningLeft;
      const diff = Math.abs(runningLeft - runningRight);
      if (diff < minDiff) {
        minDiff = diff;
        bestK = k;
      }
    }
    leftDays = sortedDays.slice(0, bestK);
    rightDays = sortedDays.slice(bestK);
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
  const summaryCount = 1 + (totals.totalReturn > 0 ? 1 : 0) + ((totals.totalPaid > 0 || totals.paidBreakdownNote) ? 1 : 0) + 1;
  const summaryHeight = summaryCount * summaryRowHeight + extraPaidHeight;
  const summaryStartY = startTableY + tableHeaderHeight + tableContentHeight + 16;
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

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cardX, headerCardY, cardW, headerCardHeight);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(cardX, headerCardY, cardW, headerCardHeight);

  const rangeLabel = fromDateStr && toDateStr
    ? `${fromDateStr} - ${toDateStr}`
    : (fromDateStr ? `Từ ${fromDateStr}` : (toDateStr ? `Đến ${toDateStr}` : (timePresetLabel || 'Toàn bộ')));

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 16.5px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const headerTitle = customerName
    ? `${customerName} (${rangeLabel})`
    : `(${rangeLabel})`;
  ctx.fillText(
    headerTitle,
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

  // 4. Còn lại phải thu
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.strokeStyle = '#93C5FD';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(summaryStartX, curSummaryY, panelWidth, summaryRowHeight);
  ctx.fillStyle = '#1E3A8A';
  ctx.font = 'bold 14.5px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('CÒN LẠI PHẢI THU:', summaryStartX + summaryColLeft, curSummaryY + summaryRowHeight / 2);
  ctx.fillStyle = totals.finalDebt > 0 ? '#DC2626' : '#059669';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText(`${new Intl.NumberFormat('vi-VN').format(totals.finalDebt)} đ`, summaryStartX + panelWidth - 12, curSummaryY + summaryRowHeight / 2);

  return canvas.toDataURL('image/png');
};

export default function PortalScreen() {
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const imagePreviewModalRef = useRef(null);
  const branchDebtModalRef = useRef(null);
  const invoiceViewerRef = useRef(null);
  const customerPriceCheckModalRef = useRef(null);
  const exportChainDebtModalRef = useRef(null);
  const portalDeliveryModalRef = useRef(null);
  const portalDebtActionModalRef = useRef(null);

  // Helper lấy ảnh hóa đơn cho từng quán trên ngày đó
  const getInvoicesForCustomer = (day, customerName) => {
    if (!day || !day.customerInvoicesMap || !customerName) return [];
    if (day.customerInvoicesMap[customerName]) {
      return day.customerInvoicesMap[customerName];
    }
    const cleanTarget = customerName.trim().toLowerCase();
    for (const [key, list] of Object.entries(day.customerInvoicesMap)) {
      if (key.trim().toLowerCase() === cleanTarget) {
        return list;
      }
    }
    return [];
  };

  // Helper phân tích dateKey thành mili-giây để so sánh ngày trước / ngày sau chính xác
  const parseDateKeyToMs = (dateKey) => {
    if (!dateKey) return 0;
    const str = String(dateKey).trim();
    if (str.includes('-')) {
      const parts = str.split('-');
      if (parts.length === 3) {
        const [y, m, d] = parts.map(Number);
        return new Date(y, m - 1, d).getTime();
      }
    }
    if (str.includes('/')) {
      const parts = str.split('/');
      if (parts.length === 3) {
        const [d, m, y] = parts.map(Number);
        return new Date(y, m - 1, d).getTime();
      }
    }
    return new Date(str).getTime() || 0;
  };

  // Mở modal xem phóng to ảnh hóa đơn trên Portal (hỗ trợ cả ngày hoặc từng quán, kèm số liệu ngày & nút chuyển ngày)
  const openDayInvoice = (targetDay, targetCustomerName = null) => {
    if (!targetDay) return;

    let images = [];
    if (targetCustomerName) {
      images = getInvoicesForCustomer(targetDay, targetCustomerName);
      if (images.length === 0 && targetDay.invoices) {
        images = targetDay.invoices;
      }
    } else {
      images = targetDay.invoices || [];
    }

    if (!images || images.length === 0) {
      showGlobalToast('Chưa có ảnh chụp hóa đơn đính kèm cho ngày này.', 'info');
      return;
    }

    const dateLabel = targetDay.isToday
      ? `Hôm nay (${targetDay.displayDate || targetDay.dateKey})`
      : (targetDay.displayDate || targetDay.dateKey);

    const modalTitle = targetCustomerName
      ? `Hóa đơn [${targetCustomerName}] - ${dateLabel}`
      : `Hóa đơn ${targetDay.isToday ? dateLabel : `ngày ${dateLabel}`}`;
    const modalSubtitle = targetCustomerName
      ? `Cơ sở: ${targetCustomerName} | Ngày: ${dateLabel}`
      : `Ngày: ${dateLabel}`;

    // Lọc danh sách entries của ngày phù hợp với cơ sở nếu có lọc theo cơ sở
    let dayEntries = targetDay.entries || [];
    if (targetCustomerName) {
      const filteredByCust = dayEntries.filter((e) => !e.customerName || e.customerName === targetCustomerName);
      if (filteredByCust.length > 0) {
        dayEntries = filteredByCust;
      }
    }

    let totalMeat = 0;
    let totalReturn = 0;
    let totalQty = 0;

    dayEntries.forEach((e) => {
      if (e.type === 'DAY_TOTAL' || e.type === 'DAY_PARTIAL_PAID' || e.type === 'DAY_PARTIAL_REMAINING') return;
      const amt = parseFloat(e.amount) || 0;
      const q = parseFloat(e.quantity) || 0;
      if (e.type === 'RETURN') {
        totalReturn += Math.abs(amt);
      } else {
        totalMeat += Math.abs(amt);
        totalQty += q;
      }
    });

    const netAmount = totalMeat - totalReturn;

    const dayData = {
      dateKey: targetDay.dateKey,
      displayDate: targetDay.displayDate || targetDay.dateKey,
      displayLunarDate: targetDay.displayLunarDate,
      isPaid: targetDay.isPaid,
      isPartialPaid: targetDay.isPartialPaid,
      customerName: targetCustomerName,
      entries: dayEntries,
      totalAmount: netAmount,
      totalQty: Math.round(totalQty * 100) / 100,
      totalMeat,
      totalReturn,
      remainingDebt: targetDay.remainingDebt != null ? targetDay.remainingDebt : (targetDay.isPaid ? 0 : netAmount),
    };

    // Tìm ngày hôm trước và ngày hôm sau có ảnh hóa đơn trong danh sách ngày
    const allDays = displayInvoiceData?.sortedDays || invoiceData?.sortedDays || [];
    const currentMs = parseDateKeyToMs(targetDay.dateKey);

    // Lọc các ngày có ảnh hóa đơn tương ứng
    const eligibleDays = allDays.filter((d) => {
      if (targetCustomerName) {
        const custImgs = getInvoicesForCustomer(d, targetCustomerName);
        return custImgs && custImgs.length > 0;
      }
      return d.invoices && d.invoices.length > 0;
    });

    // Ngày hôm trước: ngày có timestamp nhỏ hơn gần nhất (quá khứ hơn)
    let prevDay = null;
    let prevDayDiff = Infinity;

    // Ngày hôm sau: ngày có timestamp lớn hơn gần nhất (tương lai hơn)
    let nextDay = null;
    let nextDayDiff = Infinity;

    eligibleDays.forEach((d) => {
      const dMs = parseDateKeyToMs(d.dateKey);
      if (dMs < currentMs) {
        const diff = currentMs - dMs;
        if (diff < prevDayDiff) {
          prevDayDiff = diff;
          prevDay = d;
        }
      } else if (dMs > currentMs) {
        const diff = dMs - currentMs;
        if (diff < nextDayDiff) {
          nextDayDiff = diff;
          nextDay = d;
        }
      }
    });

    invoiceViewerRef.current?.open({
      images,
      title: modalTitle,
      subtitle: modalSubtitle,
      dayData,
      hasPrevDay: Boolean(prevDay),
      hasNextDay: Boolean(nextDay),
      prevDayLabel: prevDay ? (prevDay.displayDate || prevDay.dateKey) : '',
      nextDayLabel: nextDay ? (nextDay.displayDate || nextDay.dateKey) : '',
      onPrevDay: prevDay ? () => openDayInvoice(prevDay, targetCustomerName) : undefined,
      onNextDay: nextDay ? () => openDayInvoice(nextDay, targetCustomerName) : undefined,
    });
  };

  // Mở modal xem phóng to ảnh hóa đơn trên Portal (hỗ trợ cả ngày hoặc từng quán)
  const handleOpenInvoiceModal = (dayOrInvoices, title, subtitle, parentDay = null, targetCustomerName = null) => {
    // Nếu truyền vào một đối tượng ngày (day) có chứa invoices
    if (dayOrInvoices && !Array.isArray(dayOrInvoices) && dayOrInvoices.dateKey) {
      openDayInvoice(dayOrInvoices, targetCustomerName);
      return;
    }

    // Nếu truyền kèm parentDay (ví dụ từ chuỗi cửa hàng)
    if (parentDay && parentDay.dateKey) {
      openDayInvoice(parentDay, targetCustomerName);
      return;
    }

    // Trường hợp mảng ảnh độc lập không có dữ liệu ngày đi kèm
    let images = [];
    if (Array.isArray(dayOrInvoices)) {
      images = dayOrInvoices;
    } else if (dayOrInvoices?.invoices) {
      images = dayOrInvoices.invoices;
    }

    if (invoiceViewerRef.current && images.length > 0) {
      invoiceViewerRef.current.open({
        images,
        title: title || 'Ảnh hóa đơn',
        subtitle: subtitle || '',
      });
    } else {
      showGlobalToast('Chưa có ảnh chụp hóa đơn đính kèm.', 'info');
    }
  };

  // Tạo nội dung text chi tiết hóa đơn ngày đó: dòng đầu là ngày (ví dụ 07/10 hoặc 24/10 (15/9 âm)), danh sách món thịt chia gạch ngang từng cơ sở
  const buildPortalDayInvoiceText = (targetDay, targetCustomerName = null) => {
    if (!targetDay) return '';

    // Lấy ngày ngắn gọn dạng DD/MM (ví dụ: 07/10 hoặc 24/10)
    const rawDate = targetDay.displayDate || targetDay.dateKey || '';
    let shortDate = rawDate;
    if (rawDate.includes('-')) {
      const parts = rawDate.split('-');
      if (parts.length === 3) shortDate = `${parts[2]}/${parts[1]}`;
    } else if (rawDate.includes('/')) {
      const parts = rawDate.split('/');
      if (parts.length >= 2) shortDate = `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}`;
    }

    // Lấy chuỗi ngày âm lịch tương ứng (ví dụ: 15/9)
    const lunarStr = targetDay.displayLunarDate || (targetDay.dateObj ? getLunarDateString(targetDay.dateObj) : (targetDay.date ? getLunarDateString(targetDay.date) : (targetDay.dateKey ? getLunarDateString(targetDay.dateKey) : '')));
    const lunarTag = lunarStr ? ` (${lunarStr} âm)` : '';

    // Kiểm tra nếu là khách hàng Chị Tuyết (Toàn Nga Thái Dũng)
    const isTuyetCustomer = (
      isChiTuyetToanNgaCustomer(targetCustomerName) ||
      isChiTuyetToanNgaCustomer(portalInfo?.name) ||
      isChiTuyetToanNgaCustomer(portalData?.currentCustomer) ||
      isChiTuyetToanNgaCustomer(portalData?.currentCustomer?.name) ||
      isChiTuyetToanNgaCustomer(portalData?.currentCustomer?.id) ||
      (portalInfo?.customers && portalInfo.customers.some((c) => isChiTuyetToanNgaCustomer(c?.name || c?.id || c))) ||
      (portalData?.branches && portalData.branches.some((c) => isChiTuyetToanNgaCustomer(c?.name || c?.id || c)))
    );

    if (isTuyetCustomer) {
      let dayEntries = targetDay.entries || [];
      if (targetCustomerName) {
        const filteredByCust = dayEntries.filter((e) => !e.customerName || e.customerName === targetCustomerName);
        if (filteredByCust.length > 0) {
          dayEntries = filteredByCust;
        }
      }
      const rawTuyetMsg = buildChiTuyetDailyMessage(targetDay.dateKey || targetDay.displayDate, dayEntries);
      if (rawTuyetMsg && lunarTag) {
        const msgLines = rawTuyetMsg.split('\n');
        if (msgLines.length > 0 && !msgLines[0].includes('âm')) {
          msgLines[0] = `${msgLines[0]}${lunarTag}`;
          return msgLines.join('\n');
        }
      }
      return rawTuyetMsg;
    }

    const lines = [];

    if (shortDate) {
      lines.push(`${shortDate}${lunarTag}`);
    }

    let dayEntries = targetDay.entries || [];
    if (targetCustomerName) {
      const filteredByCust = dayEntries.filter((e) => !e.customerName || e.customerName === targetCustomerName);
      if (filteredByCust.length > 0) {
        dayEntries = filteredByCust;
      }
    }

    // Kiểm tra xem có nhiều cơ sở (dạng nhóm chuỗi) hay không
    const hasMultipleBranches = !targetCustomerName && dayEntries.some((e) => e.customerName);

    let lastCustName = null;
    let totalMeat = 0;
    let totalReturn = 0;

    dayEntries.forEach((e) => {
      if (e.type === 'DAY_TOTAL' || e.type === 'DAY_PARTIAL_PAID' || e.type === 'DAY_PARTIAL_REMAINING') return;
      const isRet = e.type === 'RETURN';
      const amt = parseFloat(e.amount) || 0;
      const q = parseFloat(e.quantity) || 0;
      let p = parseFloat(e.price) || 0;
      if (p <= 0 && q > 0 && amt > 0) {
        p = Math.round(Math.abs(amt) / q);
      }

      const currentCust = (!targetCustomerName && e.customerName) ? e.customerName.trim() : null;

      // Phân tách gạch ngang giữa các cơ sở khác nhau
      if (hasMultipleBranches && currentCust && lastCustName !== null && currentCust !== lastCustName) {
        lines.push('--------------------------------');
      }
      if (currentCust) {
        lastCustName = currentCust;
      }

      // Chuẩn hóa tên món khi trả hàng/nhập hàng: dùng dấu "• " đồng bộ, chỉ giữ "TRẢ:" hoặc "NHẬP:" (không lặp text, không dùng "[-]")
      let displayItemName = (e.name || '').trim();
      if (isRet) {
        if (/^TRẢ HÀNG$/i.test(displayItemName)) {
          displayItemName = 'TRẢ';
        } else if (/^NHẬP HÀNG$/i.test(displayItemName)) {
          displayItemName = 'NHẬP';
        } else if (!/^(TRẢ|NHẬP)\s*:/i.test(displayItemName)) {
          displayItemName = `TRẢ: ${displayItemName}`;
        }
      }

      let line = '• ';
      if (!targetCustomerName && e.customerName) {
        line += `[${e.customerName}] `;
      }
      line += displayItemName;
      if (q > 0) line += `: ${q}kg`;
      if (p > 0) line += ` x ${formatUnitPriceShort(p)}`;
      line += ` = ${isRet ? '-' : ''}${formatAmountNoUnit(Math.abs(amt))}`;
      lines.push(line);

      if (isRet) {
        totalReturn += Math.abs(amt);
      } else {
        totalMeat += Math.abs(amt);
      }
    });

    // Nếu là đơn lẻ 1 khách hàng (không phải nhóm nhiều cơ sở): hiển thị dòng tổng tiền ngắn gọn ở cuối
    if (!hasMultipleBranches) {
      const netAmount = totalMeat - totalReturn;
      if (netAmount > 0) {
        lines.push('--------------------------------');
        lines.push(`Tổng tiền: ${formatAmountNoUnit(netAmount)}`);
      }
    }

    return lines.join('\n');
  };

  // Helper kiểm tra file có phải là định dạng Video hay không
  const isVideoUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    if (url.startsWith('data:video/')) return true;
    if (url.includes('/video/upload/')) return true;
    if (url.includes('/meat_invoices/videos/')) return true;
    return /\.(mp4|mov|webm|m4v|avi|mkv|3gp)($|\?)/i.test(url);
  };

  // Helper kiểm tra đối tượng hóa đơn có phải là video hay không
  const isVideoInvoiceItem = (inv) => {
    if (!inv) return false;
    if (typeof inv === 'string') return isVideoUrl(inv);
    if (inv.fileType === 'VIDEO' || inv.fileType === 'video' || inv.isVideo) return true;
    const rawUrl = inv.imageUrl || inv.url || inv.fileUrl || '';
    return isVideoUrl(rawUrl);
  };

  // Helper lấy nhãn ngày hiển thị kèm âm lịch cho tiêu đề gửi Zalo (ví dụ: 24/10 (15/9 âm))
  const getShareDateLabel = (targetDay) => {
    if (!targetDay) return '';
    const rawDate = targetDay.displayDate || targetDay.dateKey || '';
    let shortDate = rawDate;
    if (rawDate.includes('-')) {
      const parts = rawDate.split('-');
      if (parts.length === 3) shortDate = `${parts[2]}/${parts[1]}`;
    } else if (rawDate.includes('/')) {
      const parts = rawDate.split('/');
      if (parts.length >= 2) shortDate = `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}`;
    }
    const lunarStr = targetDay.displayLunarDate || (targetDay.dateObj ? getLunarDateString(targetDay.dateObj) : (targetDay.date ? getLunarDateString(targetDay.date) : (targetDay.dateKey ? getLunarDateString(targetDay.dateKey) : '')));
    const lunarTag = lunarStr ? ` (${lunarStr} âm)` : '';
    return `${shortDate}${lunarTag}`;
  };

  // Sao chép nội dung text công nợ ngày đó vào Clipboard để dán vào Zalo
  const handleShareDayInvoice = async (targetDay, targetCustomerName = null) => {
    if (!targetDay) return;
    const invoiceText = buildPortalDayInvoiceText(targetDay, targetCustomerName);

    if (!invoiceText) {
      showGlobalToast('Không có nội dung công nợ để sao chép.', 'warning');
      return;
    }

    const dateLabel = getShareDateLabel(targetDay);
    await copyTextToClipboard(invoiceText);
    showGlobalToast(`Đã sao chép công nợ ngày ${dateLabel}! Bạn chỉ cần dán (Paste) vào Zalo để gửi.`, 'success');
  };

  const { token } = useLocalSearchParams();

  // Bộ lọc từ ngày - đến ngày và thứ tự sắp xếp bảng kê (mặc định tháng này, tối đa theo tháng)
  const initialRange = getPresetRange('this_month');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [timePreset, setTimePreset] = useState('this_month');
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (mới nhất) | 'asc' (từ đầu tháng)
  const [searchKeyword, setSearchKeyword] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [portalInfo, setPortalInfo] = useState(null);

  // Trạng thái mã PIN
  const [pinRequired, setPinRequired] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [sessionToken, setSessionToken] = useState(null);

  // Trạng thái dữ liệu Portal
  const [portalData, setPortalData] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('all');
  const [activeTab, setActiveTab] = useState('transactions'); // 'transactions' | 'prices' | 'payments'
  const [expandedTxId, setExpandedTxId] = useState(null);
  const [branchSelectOpen, setBranchSelectOpen] = useState(false);

  // Trạng thái mở / đóng khối tổng kết công nợ ở chân bảng (mặc định ban đầu chưa mở)
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [expandedPaidGroupIds, setExpandedPaidGroupIds] = useState({});
  const summarySlideAnim = useRef(new Animated.Value(0)).current; // 1 = mở, 0 = đóng

  const handleToggleSummary = () => {
    if (isSummaryOpen) {
      // Đóng lại: phản hồi trạng thái nút ngay lập tức, animation trượt xuống nhanh gọn (180ms)
      setIsSummaryOpen(false);
      Animated.timing(summarySlideAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    } else {
      // Mở ra: phản hồi trạng thái nút ngay lập tức, animation trượt lên nhanh gọn (180ms)
      setIsSummaryOpen(true);
      Animated.timing(summarySlideAnim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    }
  };

  // Danh sách các cơ sở/chi nhánh dạng options cho CustomSelect
  const branchOptions = useMemo(() => {
    if (!portalInfo?.customers || portalInfo.customers.length === 0) return [];
    const allOption = {
      id: 'all',
      name: `🏢 Toàn bộ chuỗi (${portalInfo.customers.length} quán)`,
    };
    const sorted = [...portalInfo.customers].sort((a, b) => {
      const rankA = getRestaurantRank(a.name);
      const rankB = getRestaurantRank(b.name);
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name, 'vi');
    });

    return [
      allOption,
      ...sorted.map((c) => ({
        id: c.id,
        name: `📍 ${c.name}`,
        rawName: c.name,
      })),
    ];
  }, [portalInfo?.customers]);

  const selectedBranchOption = useMemo(() => {
    return branchOptions.find((opt) => opt.id === selectedCustomerId) || branchOptions[0] || null;
  }, [branchOptions, selectedCustomerId]);

  const isChain = Boolean(portalInfo?.customers && portalInfo.customers.length > 1);
  const isChainViewAll = Boolean(isChain && (selectedCustomerId === 'all' || !selectedCustomerId));

  // Đọc session token đã lưu trong LocalStorage khi ở trên Web
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(`portal_session_${token}`);
      if (saved) {
        setSessionToken(saved);
      }
    }
  }, [token]);

  // 1. Tải thông tin cơ bản về link nhóm Zalo
  const fetchPortalInfo = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(`${API_HOST}/api/v1/portal/info/${token}`, {
        params: { _t: Date.now() },
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      const data = res.data?.data;
      setPortalInfo(data);

      if (data?.hasPin && !sessionToken && !data?.isSessionValid) {
        setPinRequired(true);
      } else {
        setPinRequired(false);
        const isMulti = data?.customers && data.customers.length > 1;
        const initialCustId = isMulti ? 'all' : (data?.customers?.[0]?.id || 'all');
        setSelectedCustomerId(initialCustId);
        fetchPortalData(initialCustId, sessionToken);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Đường dẫn không tồn tại hoặc đã bị thu hồi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchPortalInfo();
    }
  }, [token]);

  // 2. Xác thực mã PIN
  const handleVerifyPin = async () => {
    if (!pinInput.trim()) {
      setPinError('Vui lòng nhập mã PIN');
      return;
    }

    try {
      setPinSubmitting(true);
      setPinError('');
      const res = await axios.post(`${API_HOST}/api/v1/portal/verify-pin/${token}`, {
        pin: pinInput.trim(),
      });

      const sToken = res.data?.sessionToken;
      setSessionToken(sToken);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.localStorage.setItem(`portal_session_${token}`, sToken);
      }

      setPinRequired(false);
      const isMulti = portalInfo?.customers && portalInfo.customers.length > 1;
      const initialCustId = isMulti ? 'all' : (portalInfo?.customers?.[0]?.id || 'all');
      setSelectedCustomerId(initialCustId);
      fetchPortalData(initialCustId, sToken);
    } catch (err) {
      setPinError(err.response?.data?.message || 'Mã PIN không đúng, vui lòng thử lại.');
    } finally {
      setPinSubmitting(false);
    }
  };

  // 3. Tải dữ liệu công nợ & giá thịt (hỗ trợ gọi ngầm isSilent để không gián đoạn giao diện)
  const fetchPortalData = async (custParam, sToken, isSilent = false) => {
    try {
      if (!isSilent) {
        setDataLoading(true);
      }
      const headers = {};
      const tokenToUse = sToken || sessionToken;
      if (tokenToUse) {
        headers['x-portal-session'] = tokenToUse;
      }
      // Đính kèm Access Token của chủ buôn (nếu đang đăng nhập) để server nhận diện quyền chủ
      const ownerToken = typeof window !== 'undefined' ? localStorage.getItem('meat_manager_access_token') : null;
      if (ownerToken) {
        headers['Authorization'] = `Bearer ${ownerToken}`;
      } else if (tokenToUse) {
        headers['Authorization'] = `Bearer ${tokenToUse}`;
      }

      // Đánh dấu môi trường: localhost cập nhật tức thì, production xem theo mốc công bố
      const isDev = typeof window !== 'undefined' && (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
      );
      headers['x-portal-env'] = isDev ? 'development' : 'production';

      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Pragma'] = 'no-cache';

      const res = await axios.get(`${API_HOST}/api/v1/portal/data/${token}`, {
        params: { customerId: custParam, _t: Date.now() },
        headers,
      });

      setPortalData(res.data?.data);
    } catch (err) {
      if (err.response?.data?.code === 'PIN_REQUIRED') {
        setPinRequired(true);
      }
    } finally {
      if (!isSilent) {
        setDataLoading(false);
      }
    }
  };


  // 4. Tự động gọi API cập nhật khi người dùng quay lại tab trình duyệt
  useEffect(() => {
    if (!token || pinRequired) return;

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchPortalData(selectedCustomerId, sessionToken, true);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [token, selectedCustomerId, sessionToken, pinRequired]);

  // Chuyển đổi chi nhánh xem (Toàn chuỗi hoặc từng quán)
  const handleSelectBranch = (cId) => {
    setSelectedCustomerId(cId);
    setExpandedTxId(null);
    fetchPortalData(cId, sessionToken);
  };

  // Mở modal kiểm tra giá các loại thịt thường xuyên lấy
  const handleOpenPriceCheck = () => {
    const itemMap = {};

    // 1. Thêm các món từ bảng giá cấu hình riêng của khách (nếu có)
    (portalData?.prices || []).forEach((cp) => {
      const key = (cp.productName || '').trim().toUpperCase();
      if (!key) return;
      itemMap[key] = {
        name: cp.productName.trim(),
        unit: cp.unit || 'kg',
        price: Number(cp.price) || 0,
        orderCount: 0,
        latestDate: '',
        latestTime: 0,
        isCustomPrice: true,
      };
    });

    // 2. Thống kê từ lịch sử đơn nợ gần đây
    (portalData?.transactions || []).forEach((tx) => {
      const txDateObj = new Date(tx.date);
      const txTime = txDateObj.getTime();
      const dd = String(txDateObj.getDate()).padStart(2, '0');
      const mm = String(txDateObj.getMonth() + 1).padStart(2, '0');
      const dateDisplay = `${dd}/${mm}`;

      (tx.items || []).forEach((it) => {
        const rawName = (it.productName || '').trim();
        if (!rawName) return;
        const key = rawName.toUpperCase();

        if (!itemMap[key]) {
          itemMap[key] = {
            name: rawName,
            unit: it.unit || 'kg',
            price: Number(it.price) || 0,
            orderCount: 1,
            latestDate: dateDisplay,
            latestTime: txTime,
            isCustomPrice: false,
          };
        } else {
          itemMap[key].orderCount = (itemMap[key].orderCount || 0) + 1;
          if (txTime > (itemMap[key].latestTime || 0)) {
            itemMap[key].latestTime = txTime;
            itemMap[key].latestDate = dateDisplay;
            if (!itemMap[key].isCustomPrice && it.price) {
              itemMap[key].price = Number(it.price) || 0;
            }
          }
        }
      });
    });

    const items = Object.values(itemMap).sort((a, b) => b.orderCount - a.orderCount);

    customerPriceCheckModalRef.current?.open({
      customerName: portalData?.currentCustomer?.name || portalInfo?.name || '',
      items,
    });
  };

  // Xử lý chọn mốc thời gian nhanh
  const handleSelectPreset = (key) => {
    setTimePreset(key);
    const range = getPresetRange(key);
    setFromDate(range.from);
    setToDate(range.to);
  };

  // Xử lý thay đổi từ ngày hoặc đến ngày thủ công (cho phép chọn thoải mái không giới hạn thời gian)
  const handleDateChange = (newFrom, newTo) => {
    setFromDate(newFrom);
    setToDate(newTo);
    setTimePreset('custom');
  };

  // Đặt lại bộ lọc ngày về Tháng này
  const handleClearDateFilter = () => {
    const range = getPresetRange('this_month');
    setFromDate(range.from);
    setToDate(range.to);
    setTimePreset('this_month');
  };

  // Chuẩn hóa dữ liệu bảng kê theo ngày giống hệt giao diện xuất ảnh
  const branchList = portalData?.branches || portalInfo?.customers || [];
  const invoiceData = useMemo(() => {
    const custDebt = portalData?.summary?.totalDebt ?? portalData?.summary?.debt ?? null;
    const shouldRoundCustomer = Boolean(portalData?.currentCustomer?.roundQty1Decimal);
    return buildInvoiceRows(
      portalData?.transactions || [],
      portalData?.payments || [],
      fromDate,
      toDate,
      sortOrder,
      branchList,
      custDebt,
      shouldRoundCustomer
    );
  }, [portalData?.transactions, portalData?.payments, portalData?.summary, portalData?.currentCustomer?.roundQty1Decimal, fromDate, toDate, sortOrder, branchList]);

  // Danh sách các ngày chưa có công nợ hoặc thông báo đầy đủ công nợ trong khoảng thời gian đã lọc
  const emptyDaysInfo = useMemo(() => {
    if (!fromDate || !toDate) return null;
    const fromD = parseDDMMYYYY(fromDate, false);
    const toD = parseDDMMYYYY(toDate, true);
    if (!fromD || !toD || isNaN(fromD.getTime()) || isNaN(toD.getTime())) return null;

    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (fromD > today) return null;

    const endLimit = toD < today ? new Date(toD) : today;
    endLimit.setHours(23, 59, 59, 999);

    // Tập hợp các ngày đã có công nợ (có tiền thịt hoặc có giao hàng nợ)
    const debtDateKeys = new Set();
    (invoiceData?.sortedDays || []).forEach((d) => {
      const hasDebt = (Number(d.meatSum) > 0) || (d.entries || []).some((e) => e.type === 'MEAT' || e.type === 'DELIVERY');
      if (hasDebt && d.dateKey) {
        debtDateKeys.add(d.dateKey);
      }
    });

    const emptyDays = [];
    const cur = new Date(fromD);
    cur.setHours(0, 0, 0, 0);

    let count = 0;
    while (cur <= endLimit && count < 100) {
      count++;
      const dd = String(cur.getDate()).padStart(2, '0');
      const mm = String(cur.getMonth() + 1).padStart(2, '0');
      const yyyy = cur.getFullYear();
      const dateKey = `${dd}/${mm}/${yyyy}`;
      if (!debtDateKeys.has(dateKey)) {
        emptyDays.push(`${dd}/${mm}`);
      }
      cur.setDate(cur.getDate() + 1);
    }

    if (count === 0 || debtDateKeys.size === 0) return null;

    if (emptyDays.length === 0) {
      return {
        hasEmptyDays: false,
        text: '✓ Không thiếu ngày nào (đầy đủ công nợ tất cả các ngày trong kỳ)',
      };
    }

    return {
      hasEmptyDays: true,
      text: `* Các ngày chưa có công nợ: ${emptyDays.join(', ')}`,
    };
  }, [fromDate, toDate, invoiceData?.sortedDays]);

  const emptyDaysNote = emptyDaysInfo?.hasEmptyDays ? emptyDaysInfo.text : '';



  // Dữ liệu bảng kê sau khi áp dụng thanh tìm kiếm nhanh
  const displayInvoiceData = useMemo(() => {
    if (!invoiceData?.sortedDays) return invoiceData;
    const rawQ = (searchKeyword || '').trim();
    // Bỏ qua nếu từ khóa bị trình duyệt tự động điền tài khoản admin '0000000000'
    const q = rawQ === '0000000000' ? '' : rawQ;
    if (!q) return invoiceData;

    let filteredTotalMeat = 0;
    let filteredTotalReturn = 0;
    let filteredTotalPaid = 0;

    const filteredDays = [];

    invoiceData.sortedDays.forEach((day) => {
      // Lọc các entries thực (bỏ các dòng tổng kết ngày gốc để tính lại sau lọc)
      const matchedEntries = (day.entries || []).filter((entry) => {
        if (isDaySummaryEntry(entry)) return false;

        const matchesName = matchSearch(entry.name, q);
        const matchesCustomer = matchSearch(entry.customerName, q);
        const matchesDate = matchSearch(day.displayDate, q) || matchSearch(day.dateKey, q) || (day.isToday && (matchSearch('hôm nay', q) || matchSearch('hom nay', q)));
        const matchesReturn = entry.type === 'RETURN' && matchSearch('tra hang', q);

        return Boolean(matchesName || matchesCustomer || matchesDate || matchesReturn);
      });

      if (matchedEntries.length > 0) {
        const meatEntries = [];
        matchedEntries.forEach((entry) => {
          const amt = Number(entry.amount) || 0;
          if (entry.type === 'RETURN') {
            filteredTotalReturn += amt;
          } else {
            filteredTotalMeat += amt;
            meatEntries.push(entry);
          }
        });

        const deliveries = matchedEntries.filter((e) => e.type === 'MEAT' || e.type === 'DELIVERY');
        const returns = matchedEntries.filter((e) => e.type === 'RETURN');
        const others = matchedEntries.filter((e) => e.type !== 'MEAT' && e.type !== 'DELIVERY' && e.type !== 'RETURN' && !isDaySummaryEntry(e));

        const newEntries = [...deliveries, ...returns];
        const dayMeatTotal = deliveries.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
        const dayReturnTotal = returns.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
        const dayFinalTotal = dayMeatTotal - dayReturnTotal;

        if (day.isPartialPaid) {
          newEntries.push({
            type: 'DAY_TOTAL',
            name: 'TỔNG',
            quantity: null,
            price: null,
            amount: dayFinalTotal,
          });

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

          newEntries.push({
            type: 'DAY_PARTIAL_REMAINING',
            name: 'CÒN LẠI',
            quantity: null,
            price: null,
            amount: day.remainingDebt,
          });
        } else if (deliveries.length > 1 || (deliveries.length >= 1 && returns.length > 0)) {
          newEntries.push({
            type: 'DAY_TOTAL',
            name: 'TỔNG',
            quantity: null,
            price: null,
            amount: dayFinalTotal,
          });
        }

        filteredDays.push({
          ...day,
          isPaid: day.isPaid,
          isPartialPaid: day.isPartialPaid,
          remainingDebt: day.remainingDebt,
          entries: [...newEntries, ...others],
        });
      }
    });

    const finalDebt = Math.max(0, filteredTotalMeat - filteredTotalReturn - filteredTotalPaid);

    return {
      sortedDays: filteredDays,
      totals: {
        totalMeat: filteredTotalMeat,
        totalReturn: filteredTotalReturn,
        totalPaid: q ? filteredTotalPaid : invoiceData.totals.totalPaid,
        finalDebt: q ? finalDebt : invoiceData.totals.finalDebt,
        paidBreakdownNote: q ? null : invoiceData.totals.paidBreakdownNote,
        paidDetails: q ? [] : (invoiceData.totals.paidDetails || []),
      },
    };
  }, [invoiceData, searchKeyword]);

  // Đếm tổng số lượng món khớp tìm kiếm
  const totalMatchedItems = useMemo(() => {
    if (!searchKeyword.trim() || !displayInvoiceData?.sortedDays) return 0;
    return displayInvoiceData.sortedDays.reduce((sum, day) => {
      return sum + (day.entries || []).filter((e) => !isDaySummaryEntry(e)).length;
    }, 0);
  }, [searchKeyword, displayInvoiceData]);

  // Xuất ảnh bảng kê (Canvas) để xem phóng to hoặc tải về / gửi Zalo
  const handleExportCanvasImage = async () => {
    const targetData = displayInvoiceData;
    if (!targetData?.sortedDays || targetData.sortedDays.length === 0) {
      showGlobalToast('Không có dữ liệu giao dịch trong khoảng thời gian này để xuất ảnh.', 'warning');
      return;
    }

    try {
      setExportingImage(true);
      const customerName = portalData?.currentCustomer?.name || portalInfo?.name || 'KhachHang';
      const presetObj = TIME_PRESETS.find((p) => p.key === timePreset);
      const presetLabel = presetObj ? presetObj.label : 'Tùy chọn';

      const dataUrl = drawInvoiceCanvas(
        targetData.sortedDays,
        targetData.totals,
        customerName,
        fromDate,
        toDate,
        presetLabel,
        branchList,
        isChainViewAll
      );

      if (!dataUrl) {
        showGlobalToast('Trình duyệt hiện tại không hỗ trợ vẽ ảnh tự động.', 'error');
        return;
      }

      // Mở modal xem trước và phóng to ảnh
      imagePreviewModalRef.current?.open(dataUrl);

      // Thực hiện quy chuẩn xuất ảnh: PC tải về máy, Mobile chuyển tiếp Zalo
      const cleanName = (customerName || 'KhachHang').replace(/[^a-zA-Z0-9À-ỹ]/g, '_');
      const fileName = `BangKeCongNo_${cleanName}_${fromDate.replace(/\//g, '-')}_${toDate.replace(/\//g, '-')}.png`;
      const resolvedPhone =
        portalData?.currentCustomer?.phone ||
        portalInfo?.customers?.[0]?.phone ||
        portalInfo?.phone ||
        '';

      await downloadOrShareImage({
        imageUri: dataUrl,
        fileName,
        title: `Bảng kê công nợ ${customerName}`,
        text: `Bảng kê công nợ ${customerName} (${presetLabel})`,
        customerName: customerName,
        phone: resolvedPhone,
      });
    } catch (err) {
      console.error('Lỗi khi xuất ảnh bảng kê:', err);
      showGlobalToast('Đã xảy ra lỗi khi tạo ảnh bảng kê.', 'error');
    } finally {
      setExportingImage(false);
    }
  };

  // Xuất ảnh bảng kê của một nhà hàng cụ thể trong chuỗi
  const handleExportSingleBranch = async (branch) => {
    if (!branch) return;
    const branchName = branch.name;
    const branchId = branch.id;

    // Lọc các giao dịch và thanh toán của riêng nhà hàng này
    const branchTxs = (portalData?.transactions || []).filter(
      (tx) => tx.customerId === branchId || tx.customerName === branchName
    );
    const branchPayments = (portalData?.payments || []).filter(
      (p) => p.customerId === branchId || p.customerName === branchName
    );

    const branchDebt = branch.debt ?? null;

    const branchInvoiceData = buildInvoiceRows(
      branchTxs,
      branchPayments,
      fromDate,
      toDate,
      sortOrder,
      [branch],
      branchDebt
    );

    if (!branchInvoiceData?.sortedDays || branchInvoiceData.sortedDays.length === 0) {
      showGlobalToast(`Không có dữ liệu giao dịch của quán [${branchName}] trong khoảng thời gian này.`, 'warning');
      return;
    }

    try {
      setExportingImage(true);
      const presetObj = TIME_PRESETS.find((p) => p.key === timePreset);
      const presetLabel = presetObj ? presetObj.label : 'Tùy chọn';

      const dataUrl = drawInvoiceCanvas(
        branchInvoiceData.sortedDays,
        branchInvoiceData.totals,
        branchName,
        fromDate,
        toDate,
        presetLabel,
        [branch],
        false // isChainViewAll = false (bảng kê xuất riêng cho 1 cơ sở)
      );

      if (!dataUrl) {
        showGlobalToast('Trình duyệt hiện tại không hỗ trợ vẽ ảnh tự động.', 'error');
        return;
      }

      // Mở modal xem trước và phóng to ảnh
      imagePreviewModalRef.current?.open(dataUrl);

      // Thực hiện quy chuẩn xuất ảnh: PC tải về máy, Mobile chuyển tiếp Zalo
      const cleanBranchName = (branchName || 'NhaHang').replace(/[^a-zA-Z0-9À-ỹ]/g, '_');
      const fileName = `BangKeCongNo_${cleanBranchName}_${fromDate.replace(/\//g, '-')}_${toDate.replace(/\//g, '-')}.png`;
      await downloadOrShareImage({
        imageUri: dataUrl,
        fileName,
        title: `Bảng kê công nợ ${branchName}`,
        text: `Bảng kê công nợ ${branchName} (${presetLabel})`,
        phone: branch.phone,
        customerName: branchName,
      });
    } catch (err) {
      console.error('Lỗi khi xuất ảnh bảng kê từng quán:', err);
      showGlobalToast('Đã xảy ra lỗi khi tạo ảnh bảng kê.', 'error');
    } finally {
      setExportingImage(false);
    }
  };

  // Xuất ảnh bảng kê riêng cho từng nhà hàng trong chuỗi (Mỗi quán 1 ảnh riêng biệt)
  const handleExportAllBranches = async () => {
    const allBranches = portalData?.branches || portalInfo?.customers || [];
    if (allBranches.length === 0) {
      handleExportCanvasImage();
      return;
    }

    try {
      setExportingImage(true);
      const presetObj = TIME_PRESETS.find((p) => p.key === timePreset);
      const presetLabel = presetObj ? presetObj.label : 'Tùy chọn';
      const exportItems = [];

      for (const branch of allBranches) {
        const branchName = branch.name;
        const branchId = branch.id;
        const branchTxs = (portalData?.transactions || []).filter(
          (tx) => tx.customerId === branchId || tx.customerName === branchName
        );
        const branchPayments = (portalData?.payments || []).filter(
          (p) => p.customerId === branchId || p.customerName === branchName
        );
        const branchDebt = branch.debt ?? null;

        const branchInvoiceData = buildInvoiceRows(
          branchTxs,
          branchPayments,
          fromDate,
          toDate,
          sortOrder,
          [branch],
          branchDebt
        );

        if (branchInvoiceData?.sortedDays && branchInvoiceData.sortedDays.length > 0) {
          const dataUrl = drawInvoiceCanvas(
            branchInvoiceData.sortedDays,
            branchInvoiceData.totals,
            branchName,
            fromDate,
            toDate,
            presetLabel,
            [branch],
            false // isChainViewAll = false (bảng kê xuất riêng cho 1 cơ sở)
          );

          if (dataUrl) {
            const cleanName = (branchName || 'NhaHang').replace(/[^a-zA-Z0-9À-ỹ]/g, '_');
            const fileName = `BangKeCongNo_${cleanName}_${fromDate.replace(/\//g, '-')}_${toDate.replace(/\//g, '-')}.png`;
            exportItems.push({
              imageUri: dataUrl,
              fileName,
              customerName: branchName,
              phone: branch.phone,
            });
          }
        }
      }

      if (exportItems.length === 0) {
        showGlobalToast('Không có dữ liệu giao dịch của các nhà hàng trong khoảng thời gian này.', 'warning');
        return;
      }

      // Mở modal xem trước ảnh đầu tiên
      imagePreviewModalRef.current?.open(exportItems[0].imageUri);

      // Thực hiện quy chuẩn xuất ảnh:
      // - Web PC: Tự động tải tất cả các ảnh về máy tính
      // - Web Mobile: Chuyển tiếp tất cả các ảnh xuất đến Zalo
      await downloadOrShareMultipleImages({
        items: exportItems,
        title: `Bảng kê công nợ (${fromDate} - ${toDate})`,
        text: `Bảng kê công nợ ${exportItems.length} nhà hàng (${portalInfo?.name || ''})`,
      });
    } catch (err) {
      console.error('Lỗi khi xuất ảnh tất cả nhà hàng:', err);
      showGlobalToast('Đã xảy ra lỗi khi tạo ảnh bảng kê các nhà hàng.', 'error');
    } finally {
      setExportingImage(false);
    }
  };

  // Tải ảnh hóa đơn sang mảng byte JPEG/PNG (Uint8Array) để nhúng trực tiếp vào Ghi chú ảnh ngay trên Sheet 1 của tệp Excel (.xlsx)
  const fetchInvoiceImageForExcel = async (rawUrl, cacheMap) => {
    if (!rawUrl || typeof window === 'undefined') return null;
    const fullUrl = resolveMediaUrl(rawUrl);
    if (!fullUrl) return null;
    if (cacheMap.has(fullUrl)) {
      return cacheMap.get(fullUrl);
    }

    const loadTask = (async () => {
      try {
        let res;
        try {
          res = await fetch(fullUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (_err) {
          if (fullUrl.startsWith('http') && !fullUrl.includes('/api/v1/media/stream')) {
            const proxyUrl = `${API_HOST}/api/v1/media/stream?url=${encodeURIComponent(fullUrl)}`;
            res = await fetch(proxyUrl);
          } else {
            throw _err;
          }
        }
        if (!res || !res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        if (!arrayBuf || arrayBuf.byteLength === 0) return null;
        const rawBytes = new Uint8Array(arrayBuf);

        // Kiểm tra magic bytes: nếu đã là ảnh JPEG (FF D8) hoặc PNG (89 50) chuẩn thì dùng trực tiếp không cần vẽ lại qua Canvas
        const isJpeg = rawBytes.length > 3 && rawBytes[0] === 0xff && rawBytes[1] === 0xd8;
        const isPng =
          rawBytes.length > 4 &&
          rawBytes[0] === 0x89 &&
          rawBytes[1] === 0x50 &&
          rawBytes[2] === 0x4e &&
          rawBytes[3] === 0x47;
        if (isJpeg || isPng) {
          return {
            bytes: rawBytes,
            ext: isPng ? 'png' : 'jpeg',
          };
        }

        // Trường hợp ảnh WebP hoặc định dạng khác thì chuyển đổi sang JPEG qua Canvas
        const blob = new Blob([rawBytes]);
        const objUrl = URL.createObjectURL(blob);
        try {
          const imgDim = await new Promise((resolve, reject) => {
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = (e) => reject(e);
            img.src = objUrl;
          });

          const natW = imgDim.naturalWidth || imgDim.width || 800;
          const natH = imgDim.naturalHeight || imgDim.height || 1100;
          const maxDim = 1280;
          const scale = Math.max(natW, natH) > maxDim ? maxDim / Math.max(natW, natH) : 1;
          const targetW = Math.max(1, Math.round(natW * scale));
          const targetH = Math.max(1, Math.round(natW > 0 ? natH * scale : 1100));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(imgDim, 0, 0, targetW, targetH);

          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          const base64Data = dataUrl.split(',')[1] || '';
          const binaryStr = window.atob(base64Data);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          return {
            bytes,
            ext: 'jpeg',
          };
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      } catch (_e) {
        return null;
      }
    })();

    cacheMap.set(fullUrl, loadTask);
    return loadTask;
  };

  // Tạo và tải tệp Excel (.xlsx chuẩn OpenXML tự động căn chỉnh độ rộng cột, tích hợp xem ảnh hóa đơn ngay trên Sheet 1) cho bảng kê công nợ trên Portal
  const exportPortalDataToExcel = async (targetData, custName, custPhone = '', isMultiBranch = false) => {
    if (Platform.OS !== 'web') {
      showGlobalToast('Chức năng xuất Excel hiện hỗ trợ trên giao diện Web.', 'warning');
      return;
    }

    if (!targetData?.sortedDays || targetData.sortedDays.length === 0) {
      showGlobalToast(`Không có dữ liệu giao dịch của [${custName || 'nhà hàng'}] trong khoảng thời gian này để xuất Excel.`, 'warning');
      return;
    }

    try {
      // Hàm định dạng số tiền đầy đủ các chữ số 0 có dấu chấm ngăn cách hàng nghìn (ví dụ: 551.250)
      const fmtDotMoney = (val) => {
        if (val == null || val === '' || isNaN(val)) return '';
        const rounded = Math.round(Number(val));
        const sign = rounded < 0 ? '-' : '';
        return `${sign}${new Intl.NumberFormat('vi-VN').format(Math.abs(rounded))}`;
      };

      const rangeText = (fromDate && toDate)
        ? `(TỪ ${fromDate} ĐẾN ${toDate})`
        : 'TOÀN BỘ';

      const dateRef = fromDate || toDate || targetData.sortedDays?.[0]?.dateKey || '';
      const dateParts = dateRef.split('/');
      const monthNum = dateParts.length >= 2 ? parseInt(dateParts[1], 10) : (new Date().getMonth() + 1);
      const validMonth = !isNaN(monthNum) ? monthNum : (new Date().getMonth() + 1);
      const sheet1Name = `CongNo_Thang${validMonth}`;

      // Hàm lấy đường dẫn gốc của hóa đơn (hỗ trợ cả ảnh và video)
      const getRawMediaUrl = (inv) => {
        if (!inv) return '';
        if (typeof inv === 'string') return inv.trim();
        return (inv.imageUrl || inv.url || inv.fileUrl || '').trim();
      };

      // Helper ghép nhiều ảnh hóa đơn thành 1 ảnh lưới ngang/dọc rõ nét để trỏ chuột trên Excel xem được TẤT CẢ các ảnh
      const stitchInvoiceImagesForExcel = async (imgObjects) => {
        if (!Array.isArray(imgObjects) || imgObjects.length === 0) return null;
        if (imgObjects.length === 1) return imgObjects[0];
        if (typeof document === 'undefined') return imgObjects[0];

        const loadImageFromBytes = (imgObj) => new Promise((resolve) => {
          try {
            const mime = imgObj.ext === 'png' ? 'image/png' : 'image/jpeg';
            const blob = new Blob([imgObj.bytes], { type: mime });
            const objUrl = URL.createObjectURL(blob);
            const img = new window.Image();
            img.onload = () => {
              URL.revokeObjectURL(objUrl);
              resolve(img);
            };
            img.onerror = () => {
              URL.revokeObjectURL(objUrl);
              resolve(null);
            };
            img.src = objUrl;
          } catch (_) {
            resolve(null);
          }
        });

        const loadedImgs = (await Promise.all(imgObjects.map(loadImageFromBytes))).filter(Boolean);
        if (loadedImgs.length === 0) return imgObjects[0];
        if (loadedImgs.length === 1) return imgObjects[0];

        const count = loadedImgs.length;
        // 2 hoặc 3 ảnh -> xếp 1 hàng ngang song song; từ 4 ảnh trở lên -> chia lưới 2 hoặc 3 cột
        const cols = count <= 3 ? count : (count <= 4 ? 2 : 3);
        const rows = Math.ceil(count / cols);
        const tileW = cols === 2 ? 540 : 480;
        const tileH = rows === 1 ? 740 : 580;
        const gap = 8;
        const pad = 6;
        const headerH = 26;

        const canvasW = pad * 2 + cols * tileW + (cols - 1) * gap;
        const canvasH = pad * 2 + rows * (tileH + headerH) + (rows - 1) * gap;

        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return imgObjects[0];

        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, canvasW, canvasH);

        loadedImgs.forEach((img, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const x = pad + c * (tileW + gap);
          const y = pad + r * (tileH + headerH + gap);

          // Thanh tiêu đề nhỏ đánh số ảnh (Ảnh 1/3, Ảnh 2/3...)
          ctx.fillStyle = '#E2E8F0';
          ctx.fillRect(x, y, tileW, headerH);
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 14px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`Ảnh ${idx + 1}/${count}`, x + tileW / 2, y + headerH / 2);

          // Khung nền trắng cho từng ảnh
          const imgBoxY = y + headerH;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, imgBoxY, tileW, tileH);

          // Vẽ ảnh giữ đúng tỷ lệ gốc (object-fit: contain)
          const ratio = Math.min(tileW / (img.width || 1), tileH / (img.height || 1));
          const drawW = (img.width || 1) * ratio;
          const drawH = (img.height || 1) * ratio;
          const drawX = x + (tileW - drawW) / 2;
          const drawY = imgBoxY + (tileH - drawH) / 2;
          ctx.drawImage(img, drawX, drawY, drawW, drawH);

          // Viền mảnh phân tách từng ảnh
          ctx.strokeStyle = '#CBD5E1';
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, tileW, tileH + headerH);
        });

        const stitchedBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (!stitchedBlob) return imgObjects[0];
        const stitchedBytes = new Uint8Array(await stitchedBlob.arrayBuffer());

        // Tính kích thước popup Excel lớn, sắc nét (đơn vị pt) giữ đúng tỷ lệ khung hình ghép
        const maxW = count === 2 ? 700 : (count === 3 ? 920 : 880);
        const maxH = rows === 1 ? 490 : 640;
        const scalePt = Math.min(maxW / canvasW, maxH / canvasH);
        return {
          bytes: stitchedBytes,
          ext: 'jpeg',
          widthPt: Math.max(360, Math.round(canvasW * scalePt)),
          heightPt: Math.max(340, Math.round(canvasH * scalePt)),
        };
      };

      // Hàm chuyển đường dẫn hóa đơn thành URL trực tiếp để mở xem ngay từ Sheet 1 trên mọi máy tính
      const getDirectOpenUrl = (rawUrl) => {
        if (!rawUrl) return '';
        if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
          return rawUrl;
        }
        return `${API_HOST}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
      };

      // Thu thập danh sách ảnh hóa đơn (bỏ qua video khi tải byte ảnh nhúng) và tải với giới hạn luồng đồng thời
      const uniqueRawImgUrls = [];
      const seenRawUrls = new Set();
      targetData.sortedDays.forEach((day) => {
        (day.invoices || []).forEach((inv) => {
          if (isVideoInvoiceItem(inv)) return;
          const u = getRawMediaUrl(inv);
          if (u && !seenRawUrls.has(u)) {
            seenRawUrls.add(u);
            uniqueRawImgUrls.push(u);
          }
        });
        if (day.customerInvoicesMap) {
          Object.values(day.customerInvoicesMap).forEach((list) => {
            (list || []).forEach((inv) => {
              if (isVideoInvoiceItem(inv)) return;
              const u = getRawMediaUrl(inv);
              if (u && !seenRawUrls.has(u)) {
                seenRawUrls.add(u);
                uniqueRawImgUrls.push(u);
              }
            });
          });
        }
      });

      const imageCacheMap = new Map();
      if (uniqueRawImgUrls.length > 0) {
        showGlobalToast('Đang tải và đính kèm ảnh hóa đơn vào Sheet 1 của file Excel...', 'info');
        const concurrency = 10;
        let cursor = 0;
        const workers = Array.from({ length: Math.min(concurrency, uniqueRawImgUrls.length) }, async () => {
          while (cursor < uniqueRawImgUrls.length) {
            const idx = cursor++;
            await fetchInvoiceImageForExcel(uniqueRawImgUrls[idx], imageCacheMap);
          }
        });
        await Promise.all(workers);
      }

      let embeddedInvoiceCount = 0;

      const sheetRows = [];
      const totals = targetData.totals || {};
      const hasReturnSummary = (totals.totalReturn || 0) > 0;
      const hasPaidSummary = (totals.totalPaid || 0) > 0 || Boolean(totals.paidBreakdownNote);
      const paidDetailsList = totals.paidDetails || [];

      // Tính số dòng của khối Tổng kết đặt ở đầu trang (Cột K & Cột L, nằm phía trên dòng Header bảng để khi lọc Cửa hàng không bị ẩn mất)
      let preliminarySummaryCount = 2; // TỔNG TIỀN HÀNG + CÒN LẠI PHẢI THANH TOÁN
      if (hasReturnSummary) preliminarySummaryCount += 1;
      if (hasPaidSummary) {
        preliminarySummaryCount += 1 + paidDetailsList.length + (totals.paidBreakdownNote ? 1 : 0);
      }
      const topSectionRowCount = Math.max(3, 1 + preliminarySummaryCount);
      const headerExcelRow = topSectionRowCount + 1; // Dòng Excel chứa tiêu đề bảng (AutoFilter)
      const firstDataExcelRow = headerExcelRow + 1;

      // Ký hiệu cột Excel cho Số lượng, Đơn giá, Thành tiền, Hóa đơn để thiết lập công thức tự động nhảy số & lọc theo cửa hàng
      const qtyColLetter = isMultiBranch ? 'D' : 'C';
      const priceColLetter = isMultiBranch ? 'E' : 'D';
      const amtColLetter = isMultiBranch ? 'F' : 'E';
      const invoiceColLetter = isMultiBranch ? 'G' : 'F';

      const allDayItemRangeRefs = [];
      const allReturnItemRefs = [];
      let hasAnyPartialPaidDay = false;

      // Gom toàn bộ các dòng dữ liệu bảng kê, chèn dòng Cộng đơn cho từng cơ sở và gắn công thức SUBTOTAL/ROUND động
      const leftDataRows = [];
      for (const day of targetData.sortedDays) {
        const rawEntries = day.entries || [];
        const itemEntries = rawEntries.filter(
          (e) =>
            e.type !== 'DAY_TOTAL' &&
            e.type !== 'DAY_PARTIAL_PAID' &&
            e.type !== 'DAY_PARTIAL_REMAINING'
        );
        const summaryEntries = rawEntries.filter(
          (e) =>
            e.type === 'DAY_TOTAL' ||
            e.type === 'DAY_PARTIAL_PAID' ||
            e.type === 'DAY_PARTIAL_REMAINING'
        );

        const entries = [];
        if (isMultiBranch && itemEntries.length > 0) {
          // Nhóm các mặt hàng liên tiếp theo từng cơ sở trong ngày và chèn dòng "Cộng đơn" ngay bên dưới mỗi cơ sở
          let currentBranch = itemEntries[0].customerName || '';
          let currentBranchItems = [];

          const flushBranchGroup = (branchName, groupItems) => {
            if (groupItems.length === 0) return;
            groupItems.forEach((it, bIdx) =>
              entries.push({
                ...it,
                _branchRowIdx: bIdx,
              })
            );
            const branchSubtotal = groupItems.reduce((sum, it) => {
              const val = Math.round(Number(it.amount) || 0);
              return it.type === 'RETURN' ? sum - Math.abs(val) : sum + val;
            }, 0);
            entries.push({
              type: 'BRANCH_TOTAL',
              customerName: branchName,
              name: 'Cộng đơn',
              quantity: null,
              price: null,
              amount: branchSubtotal,
              branchItemCount: groupItems.length,
              _branchRowIdx: groupItems.length,
            });
          };

          itemEntries.forEach((item) => {
            const bName = item.customerName || '';
            if (bName !== currentBranch && currentBranchItems.length > 0) {
              flushBranchGroup(currentBranch, currentBranchItems);
              currentBranch = bName;
              currentBranchItems = [item];
            } else {
              currentBranchItems.push(item);
            }
          });
          flushBranchGroup(currentBranch, currentBranchItems);

          if (summaryEntries.length > 0) {
            summaryEntries.forEach((s) => entries.push(s));
          } else {
            const dayNet = itemEntries.reduce((sum, it) => {
              const val = Math.round(Number(it.amount) || 0);
              return it.type === 'RETURN' ? sum - Math.abs(val) : sum + val;
            }, 0);
            entries.push({
              type: 'DAY_TOTAL',
              customerName: '',
              name: 'TỔNG',
              quantity: null,
              price: null,
              amount: dayNet,
            });
          }
        } else {
          // Chế độ 1 cơ sở: đảm bảo mỗi đơn trong ngày luôn có dòng TỔNG ở cuối đơn
          itemEntries.forEach((it) => entries.push(it));
          if (summaryEntries.length > 0) {
            summaryEntries.forEach((s) => entries.push(s));
          } else if (itemEntries.length > 0) {
            const dayNet = itemEntries.reduce((sum, it) => {
              const val = Math.round(Number(it.amount) || 0);
              return it.type === 'RETURN' ? sum - Math.abs(val) : sum + val;
            }, 0);
            entries.push({
              type: 'DAY_TOTAL',
              customerName: '',
              name: 'TỔNG',
              quantity: null,
              price: null,
              amount: dayNet,
            });
          }
        }

        const dayStartExcelRow = firstDataExcelRow + leftDataRows.length;
        let dayLastItemExcelRow = dayStartExcelRow;
        let dayTotalCellRef = null;
        let dayPaidCellRef = null;
        const matchedDayMediaUrls = new Set();

        for (let idx = 0; idx < entries.length; idx++) {
          const entry = entries[idx];
          const excelRow = firstDataExcelRow + leftDataRows.length;
          const isDayTotal = entry.type === 'DAY_TOTAL';
          const isPartialPaid = entry.type === 'DAY_PARTIAL_PAID';
          const isPartialRemaining = entry.type === 'DAY_PARTIAL_REMAINING';
          const isBranchTotal = entry.type === 'BRANCH_TOTAL';
          const isSummary = isDayTotal || isPartialPaid || isPartialRemaining;
          const isLastOfDay = idx === entries.length - 1;

          if (isPartialPaid || isPartialRemaining) {
            hasAnyPartialPaidDay = true;
          }

          // Mã style cho các ô trong dòng (nếu là dòng Cộng đơn cơ sở thì dùng style 22/23; nếu là dòng cuối ngày thì kẻ đường line đậm ở đáy)
          const textStyle = isBranchTotal
            ? isLastOfDay ? 6 : 22
            : isSummary
              ? isLastOfDay ? 6 : 20
              : isLastOfDay ? 14 : 3;
          const qtyStyle = isBranchTotal
            ? isLastOfDay ? 6 : 22
            : isSummary
              ? isLastOfDay ? 6 : 20
              : isLastOfDay ? 15 : 4;
          const priceStyle = isBranchTotal
            ? isLastOfDay ? 6 : 22
            : isSummary
              ? isLastOfDay ? 6 : 20
              : isLastOfDay ? 16 : 5;
          const amtStyle = isBranchTotal
            ? isLastOfDay ? 7 : 23
            : isSummary
              ? isLastOfDay ? 7 : 21
              : isLastOfDay ? 16 : 5;

          // Cột Ngày: Dòng 1 của ngày hiện ngày dương, dòng 2 hiện ngày âm ngay bên dưới (giữ nguyên giá trị gốc là ngày dương để bộ lọc Ngày chỉ lọc theo lịch dương)
          const solarDate = day.displayDate || day.dateKey || '';
          let dateCell;
          if (idx === 0) {
            dateCell = { v: solarDate, s: isLastOfDay ? 17 : 11 };
          } else {
            const subDateStyle = isLastOfDay
              ? 18
              : isBranchTotal
                ? 24
                : 12;
            if (idx === 1 && day.displayLunarDate) {
              dateCell = {
                v: solarDate,
                displayAs: `(${day.displayLunarDate} âm)`,
                s: subDateStyle,
              };
            } else {
              dateCell = { v: solarDate, s: subDateStyle };
            }
          }

          const branchCell = { v: entry.customerName || '', s: textStyle };
          const nameCell = { v: entry.name || '', s: textStyle };

          const isQuickEntry = entry.isQuick || entry.name === 'TIỀN HÀNG' || entry.name?.startsWith('TIỀN');
          const hasQty = !isSummary && !isBranchTotal && !isQuickEntry && entry.quantity != null;
          const qtyCell = hasQty
            ? { v: Number(entry.quantity), t: 'n', s: qtyStyle }
            : { v: '', s: qtyStyle };

          const hasPrice = !isSummary && !isBranchTotal && !isQuickEntry && entry.price != null;
          const priceCell = hasPrice
            ? { v: Math.round(Number(entry.price) || 0), t: 'n', s: priceStyle }
            : { v: '', s: priceStyle };

          let amtVal = Math.round(Number(entry.amount) || 0);
          if (entry.type === 'RETURN' || isPartialPaid) {
            amtVal = -Math.abs(amtVal);
          }

          // Thiết lập công thức tự động tính toán Thành tiền (ROUND), Cộng đơn (SUBTOTAL), TỔNG ngày (SUBTOTAL) hỗ trợ lọc AutoFilter
          let amtFormula = null;
          if (!isSummary && !isBranchTotal) {
            dayLastItemExcelRow = excelRow;
            if (entry.type === 'RETURN') {
              allReturnItemRefs.push(`${amtColLetter}${excelRow}`);
            }
            if (hasQty && hasPrice) {
              const expectedMul = Math.round((Number(entry.quantity) || 0) * Math.round(Number(entry.price) || 0));
              if (Math.abs(Math.abs(amtVal) - expectedMul) <= 1) {
                const mulExpr = `ROUND(${qtyColLetter}${excelRow}*${priceColLetter}${excelRow},0)`;
                amtFormula = entry.type === 'RETURN' ? `-${mulExpr}` : mulExpr;
              }
            }
          } else if (isBranchTotal) {
            const itemCount = entry.branchItemCount || 1;
            const branchStartRow = Math.max(dayStartExcelRow, excelRow - itemCount);
            const branchEndRow = excelRow - 1;
            amtFormula = `SUBTOTAL(9,${amtColLetter}${branchStartRow}:${amtColLetter}${branchEndRow})`;
            dayLastItemExcelRow = excelRow;
          } else if (isDayTotal) {
            if (dayLastItemExcelRow >= dayStartExcelRow) {
              const rangeRef = `${amtColLetter}${dayStartExcelRow}:${amtColLetter}${dayLastItemExcelRow}`;
              amtFormula = `SUBTOTAL(9,${rangeRef})`;
              allDayItemRangeRefs.push(rangeRef);
            }
            dayTotalCellRef = `${amtColLetter}${excelRow}`;
          } else if (isPartialPaid) {
            dayPaidCellRef = `${amtColLetter}${excelRow}`;
          } else if (isPartialRemaining) {
            if (dayTotalCellRef && dayPaidCellRef) {
              amtFormula = `${dayTotalCellRef}+${dayPaidCellRef}`;
            }
          }

          const amtCell = {
            v: amtVal,
            t: 'n',
            ...(amtFormula ? { f: amtFormula } : {}),
            s: amtStyle,
          };

          // Gắn nút "📷 Xem ảnh" ngay trên Sheet 1: vừa nhúng ảnh hóa đơn hiển thị tại chỗ trên Sheet 1, vừa gắn liên kết mở ảnh gốc phóng to
          let invoiceCell = { v: '', s: textStyle };
          let orderInvoices = [];
          if (isMultiBranch && isBranchTotal && entry.customerName) {
            orderInvoices = getInvoicesForCustomer(day, entry.customerName) || [];
            orderInvoices.forEach((inv) => {
              const u = getRawMediaUrl(inv);
              if (u) matchedDayMediaUrls.add(u);
            });
          } else if (!isMultiBranch && isDayTotal) {
            orderInvoices = day.invoices || [];
          } else if (isMultiBranch && isDayTotal) {
            orderInvoices = (day.invoices || []).filter((inv) => {
              const u = getRawMediaUrl(inv);
              return u && !matchedDayMediaUrls.has(u);
            });
          }

          if (orderInvoices.length > 0) {
            const imageItems = orderInvoices.filter((inv) => !isVideoInvoiceItem(inv) && getRawMediaUrl(inv));
            const videoItems = orderInvoices.filter((inv) => isVideoInvoiceItem(inv) && getRawMediaUrl(inv));

            // Tải toàn bộ ảnh của ngày/đơn này và ghép thành 1 khung ảnh tổng hợp để di chuột trên Excel xem được ĐỦ tất cả ảnh
            const fetchedImages = [];
            for (const inv of imageItems) {
              const u = getRawMediaUrl(inv);
              const imgObj = await fetchInvoiceImageForExcel(u, imageCacheMap);
              if (imgObj && imgObj.bytes) {
                fetchedImages.push(imgObj);
              }
            }
            const embeddedCommentImg = fetchedImages.length > 0
              ? await stitchInvoiceImagesForExcel(fetchedImages)
              : null;

            const primaryItem = imageItems[0] || videoItems[0];
            const primaryRawUrl = getRawMediaUrl(primaryItem);
            const directOpenUrl = getDirectOpenUrl(primaryRawUrl);
            const isVideoOnly = imageItems.length === 0 && videoItems.length > 0;
            const totalMediaCount = imageItems.length + videoItems.length;
            const linkLabel = isVideoOnly
              ? '🎥 Xem video'
              : totalMediaCount > 1
                ? `📷 Xem ảnh (${totalMediaCount})`
                : '📷 Xem ảnh';
            const linkStyle = isLastOfDay ? 26 : isBranchTotal ? 27 : 25;

            if (embeddedCommentImg || directOpenUrl) {
              if (embeddedCommentImg) embeddedInvoiceCount += 1;
              invoiceCell = {
                v: linkLabel,
                s: linkStyle,
                ...(directOpenUrl
                  ? {
                      hyperlink: directOpenUrl,
                      tooltip:
                        'Di chuột vào ô để xem ảnh hóa đơn ngay trên Sheet 1, hoặc bấm chuột trái để mở ảnh gốc phóng to',
                    }
                  : {}),
                ...(embeddedCommentImg ? { commentImage: embeddedCommentImg } : {}),
              };
            }
          }

          if (isMultiBranch) {
            leftDataRows.push([dateCell, branchCell, nameCell, qtyCell, priceCell, amtCell, invoiceCell]);
          } else {
            leftDataRows.push([dateCell, nameCell, qtyCell, priceCell, amtCell, invoiceCell]);
          }
        }
      }

      const lastDataExcelRow = firstDataExcelRow + Math.max(0, leftDataRows.length - 1);

      // Xây dựng khối Tổng kết ở Cột K (index 10) và Cột L (index 11) ngay từ dòng 1 (phía trên bảng lọc để luôn cố định khi lọc cửa hàng)
      const summaryRows = [];
      // Dòng 2 Excel (L2): TỔNG TIỀN HÀNG (dùng SUBTOTAL(9,...) để tự động tính tổng theo cửa hàng đang lọc & khi sửa số lượng/đơn giá)
      const totalMeatExcelRow = 2 + summaryRows.length;
      const returnSummaryExcelRow = hasReturnSummary ? totalMeatExcelRow + 1 : null;
      let totalMeatFormula = null;
      if (leftDataRows.length > 0) {
        const subtotalExpr = !hasAnyPartialPaidDay
          ? `SUBTOTAL(9,${amtColLetter}${firstDataExcelRow}:${amtColLetter}${lastDataExcelRow})`
          : `SUBTOTAL(9,${allDayItemRangeRefs.join(',')})`;
        totalMeatFormula = returnSummaryExcelRow
          ? `${subtotalExpr}-L${returnSummaryExcelRow}`
          : subtotalExpr;
      }
      summaryRows.push({
        label: 'TỔNG TIỀN HÀNG:',
        value: Math.round(Number(totals.totalMeat) || 0),
        isNumber: true,
        formula: totalMeatFormula,
        isFinal: false,
      });

      const finalSumComponentRefs = [`L${totalMeatExcelRow}`];

      // Dòng TIỀN HÀNG TRẢ VỀ (nếu có)
      if (hasReturnSummary) {
        const curRow = 2 + summaryRows.length;
        const retFormula = allReturnItemRefs.length > 0 ? `SUM(${allReturnItemRefs.join(',')})` : null;
        summaryRows.push({
          label: 'TIỀN HÀNG TRẢ VỀ:',
          value: -Math.abs(Math.round(Number(totals.totalReturn) || 0)),
          isNumber: true,
          formula: retFormula,
          isFinal: false,
        });
        finalSumComponentRefs.push(`L${curRow}`);
      }

      // Dòng ĐÃ THANH TOÁN (nếu có)
      if (hasPaidSummary) {
        const paidHeaderExcelRow = 2 + summaryRows.length;
        let paidHeaderFormula = null;
        if (paidDetailsList.length > 0) {
          const detailStartRow = paidHeaderExcelRow + 1;
          const detailEndRow = paidHeaderExcelRow + paidDetailsList.length;
          paidHeaderFormula = `SUM(L${detailStartRow}:L${detailEndRow})`;
        }
        summaryRows.push({
          label: 'ĐÃ THANH TOÁN:',
          value: -Math.abs(Math.round(Number(totals.totalPaid) || 0)),
          isNumber: true,
          formula: paidHeaderFormula,
          isFinal: false,
        });
        finalSumComponentRefs.push(`L${paidHeaderExcelRow}`);

        if (paidDetailsList.length > 0) {
          paidDetailsList.forEach((pd) => {
            const dText = pd.displayDate || '';
            const detailLabel = pd.subItems && pd.subItems.length > 1
              ? `  • Đợt ${pd.label}`
              : `  • Ngày ${dText}`;
            summaryRows.push({
              label: detailLabel,
              value: -Math.abs(Math.round(Number(pd.amount) || 0)),
              isNumber: true,
              formula: null,
              isFinal: false,
            });
          });
        }
        if (totals.paidBreakdownNote) {
          summaryRows.push({
            label: totals.paidBreakdownNote,
            value: '',
            isNumber: false,
            formula: null,
            isFinal: false,
          });
        }
      }

      // Dòng cuối của Tổng kết: CÒN LẠI PHẢI THANH TOÁN (tự động tính bằng tổng các mục trên)
      summaryRows.push({
        label: 'CÒN LẠI PHẢI THANH TOÁN:',
        value: Math.round(Number(totals.finalDebt) || 0),
        isNumber: true,
        formula: finalSumComponentRefs.join('+'),
        isFinal: true,
      });

      // Đưa phần tiêu đề báo cáo (Cột A) và khối Tổng kết (Cột K, L) vào các dòng đầu tiên (phía trên bảng AutoFilter)
      for (let r = 0; r < topSectionRowCount; r++) {
        const topRow = new Array(12).fill(null);
        if (r === 0) {
          topRow[0] = { v: `BẢNG KÊ TIỀN HÀNG & CÔNG NỢ ${rangeText}`, s: 1 };
          topRow[10] = { v: 'TỔNG KẾT CÔNG NỢ KỲ', s: 2 };
          topRow[11] = { v: 'SỐ TIỀN (đ)', s: 2 };
        } else if (r === 1) {
          topRow[0] = {
            v: `Khách hàng / Nhóm: ${custName || 'Khách hàng'}${custPhone ? ` - SĐT: ${custPhone}` : ''}`,
            s: 0,
          };
        }

        if (r >= 1 && r - 1 < summaryRows.length) {
          const sRow = summaryRows[r - 1];
          topRow[10] = { v: sRow.label, s: sRow.isFinal ? 13 : 8 };
          topRow[11] = {
            v: sRow.value,
            ...(sRow.isNumber ? { t: 'n' } : {}),
            ...(sRow.formula ? { f: sRow.formula } : {}),
            s: sRow.isFinal ? 10 : 9,
          };
        }
        sheetRows.push(topRow);
      }

      // Dòng tiêu đề cột bảng kê (có gắn bộ lọc AutoFilter để lọc theo Cơ sở / Nhà hàng, Ngày, Tên hàng, Hóa đơn)
      const headerRow = new Array(12).fill(null);
      if (isMultiBranch) {
        headerRow[0] = { v: 'Ngày', s: 2 };
        headerRow[1] = { v: 'Cơ sở / Nhà hàng', s: 2 };
        headerRow[2] = { v: 'Tên hàng', s: 2 };
        headerRow[3] = { v: 'Số lượng (kg)', s: 2 };
        headerRow[4] = { v: 'Đơn giá (đ)', s: 2 };
        headerRow[5] = { v: 'Thành tiền (đ)', s: 2 };
        headerRow[6] = { v: 'Hóa đơn', s: 2 };
      } else {
        headerRow[0] = { v: 'Ngày', s: 2 };
        headerRow[1] = { v: 'Tên hàng', s: 2 };
        headerRow[2] = { v: 'Số lượng (kg)', s: 2 };
        headerRow[3] = { v: 'Đơn giá (đ)', s: 2 };
        headerRow[4] = { v: 'Thành tiền (đ)', s: 2 };
        headerRow[5] = { v: 'Hóa đơn', s: 2 };
      }
      sheetRows.push(headerRow);

      // Đưa toàn bộ các dòng dữ liệu vào dưới dòng Header bảng
      leftDataRows.forEach((leftRow) => {
        const rowArr = new Array(12).fill(null);
        leftRow.forEach((c, cIdx) => {
          rowArr[cIdx] = c;
        });
        sheetRows.push(rowArr);
      });

      // Tự động tính toán độ rộng từng cột (Auto-fit Column Width) vừa khít nội dung, gọn gàng trên 1 màn hình
      const colWidths = new Array(12).fill(4);
      for (let r = 0; r < sheetRows.length; r++) {
        const row = sheetRows[r] || [];
        for (let c = 0; c < 12; c++) {
          // Bỏ qua cột A ở 2 dòng tiêu đề báo cáo đầu tiên để không làm cột Ngày bị rộng quá mức
          if (r < 2 && c === 0) continue;
          const cell = row[c];
          if (!cell || cell.v == null || cell.v === '') continue;
          const displayStr =
            cell.t === 'n' && typeof cell.v === 'number' && Math.abs(cell.v) >= 1000
              ? fmtDotMoney(cell.v)
              : String(cell.v);
          const lines = displayStr.split('\n');
          lines.forEach((line) => {
            const estimatedWidth = Math.ceil(line.length * 1.08) + 3;
            if (estimatedWidth > colWidths[c]) {
              colWidths[c] = Math.min(42, estimatedWidth);
            }
          });
        }
      }
      // Đảm bảo độ rộng tối thiểu vừa vặn, thoáng đẹp cho từng cột dữ liệu (cộng thêm khoảng trống cho nút mũi tên lọc AutoFilter)
      colWidths[0] = Math.max(colWidths[0], 12); // Cột Ngày
      if (isMultiBranch) {
        colWidths[1] = Math.max(colWidths[1], 26); // Cột Cơ sở / Nhà hàng (có nút mũi tên lọc)
        colWidths[2] = Math.max(colWidths[2], 15); // Cột Tên hàng
        colWidths[3] = Math.max(colWidths[3], 15); // Cột Số lượng (kg)
        colWidths[4] = Math.max(colWidths[4], 14); // Cột Đơn giá (đ)
        colWidths[5] = Math.max(colWidths[5], 16); // Cột Thành tiền (đ)
        colWidths[6] = Math.max(colWidths[6], 16); // Cột Hóa đơn (📷 Xem ảnh)
      } else {
        colWidths[1] = Math.max(colWidths[1], 18); // Cột Tên hàng
        colWidths[2] = Math.max(colWidths[2], 15); // Cột Số lượng (kg)
        colWidths[3] = Math.max(colWidths[3], 14); // Cột Đơn giá (đ)
        colWidths[4] = Math.max(colWidths[4], 16); // Cột Thành tiền (đ)
        colWidths[5] = Math.max(colWidths[5], 16); // Cột Hóa đơn (📷 Xem ảnh)
      }
      colWidths[10] = Math.max(colWidths[10], 26); // Cột K: Nhãn tổng kết
      colWidths[11] = Math.max(colWidths[11], 16); // Cột L: Số tiền tổng kết

      const autoFilterRef = `A${headerExcelRow}:${invoiceColLetter}${lastDataExcelRow}`;

      const blob = generateAutoFitXlsxBlob({
        sheetName: sheet1Name,
        rows: sheetRows,
        colWidths,
        autoFilterRef,
      });

      const cleanName = (custName || 'KhachHang').trim().replace(/\s+/g, '_').replace(/[/\\?%*:|"<>]/g, '_');
      const excelFileName = `CongNo_${cleanName}_Thang${validMonth}.xlsx`;

      // Web PC: giữ nguyên tải file về máy; Web Mobile: ưu tiên mở bảng chia sẻ chuyển tiếp sang Zalo
      const shareResult = await downloadOrShareFile({
        blob,
        fileName: excelFileName,
        title: `Công nợ ${custName || 'Khách hàng'} - Tháng ${validMonth}`,
        text: `Bảng kê công nợ ${custName || 'Khách hàng'} (Tháng ${validMonth})`,
      });

      if (shareResult?.status !== 'cancelled') {
        showGlobalToast(
          embeddedInvoiceCount > 0
            ? `Đã xuất file Excel công nợ kèm ${embeddedInvoiceCount} ảnh hóa đơn ngay trên Sheet 1 cho [${custName || 'Khách hàng'}]!`
            : `Đã xuất file Excel công nợ cho [${custName || 'Khách hàng'}]!`,
          'success'
        );
      }
    } catch (err) {
      console.error('Lỗi khi xuất file Excel trên Portal:', err);
      showGlobalToast('Đã xảy ra lỗi khi xuất file Excel công nợ.', 'error');
    }
  };

  // Xuất Excel cho dữ liệu đang hiển thị (1 khách hàng hoặc toàn chuỗi đang xem)
  const handleExportCurrentExcel = () => {
    const customerName = portalData?.currentCustomer?.name || portalInfo?.name || 'KhachHang';
    const resolvedPhone =
      portalData?.currentCustomer?.phone ||
      portalInfo?.customers?.[0]?.phone ||
      portalInfo?.phone ||
      '';
    exportPortalDataToExcel(displayInvoiceData, customerName, resolvedPhone, isChainViewAll);
  };

  // Xuất Excel cho riêng một nhà hàng cụ thể trong chuỗi
  const handleExportSingleBranchExcel = (branch) => {
    if (!branch) return;
    const branchName = branch.name;
    const branchId = branch.id;

    const branchTxs = (portalData?.transactions || []).filter(
      (tx) => tx.customerId === branchId || tx.customerName === branchName
    );
    const branchPayments = (portalData?.payments || []).filter(
      (p) => p.customerId === branchId || p.customerName === branchName
    );
    const branchDebt = branch.debt ?? null;

    const branchInvoiceData = buildInvoiceRows(
      branchTxs,
      branchPayments,
      fromDate,
      toDate,
      sortOrder,
      [branch],
      branchDebt
    );

    exportPortalDataToExcel(branchInvoiceData, branchName, branch.phone || '', false);
  };

  // Xuất Excel tổng hợp cho toàn bộ các nhà hàng trong chuỗi
  const handleExportAllBranchesExcel = () => {
    const allBranches = portalData?.branches || portalInfo?.customers || [];
    const chainInvoiceData = buildInvoiceRows(
      portalData?.transactions || [],
      portalData?.payments || [],
      fromDate,
      toDate,
      sortOrder,
      allBranches,
      portalData?.summary?.totalDebt ?? portalData?.summary?.debt ?? null
    );
    const chainName = portalInfo?.name || 'ChuoiNhaHang';
    exportPortalDataToExcel(chainInvoiceData, chainName, portalInfo?.phone || '', true);
  };

  // Xử lý khi nhấn nút "Xuất công nợ": Mở modal chọn hình thức xuất (Xuất Ảnh / Xuất Excel, Toàn chuỗi / Từng quán)
  const handleExportDebtPress = () => {
    const rangeLabel = fromDate && toDate ? `${fromDate} - ${toDate}` : '';
    const customerName = portalData?.currentCustomer?.name || portalInfo?.name || 'Khách hàng';

    exportChainDebtModalRef.current?.open({
      isChain,
      customerName,
      rangeLabel,
      branches: portalData?.branches || portalInfo?.customers || [],
      currentCustomerId: selectedCustomerId,
      onExportAll: () => {
        handleExportAllBranches();
      },
      onExportBranch: (branch) => {
        handleExportSingleBranch(branch);
      },
      onExportExcelAll: () => {
        if (isChainViewAll) {
          handleExportCurrentExcel();
        } else {
          handleExportAllBranchesExcel();
        }
      },
      onExportExcelBranch: (branch) => {
        handleExportSingleBranchExcel(branch);
      },
      onExportSingleImage: () => {
        handleExportCanvasImage();
      },
      onExportSingleExcel: () => {
        handleExportCurrentExcel();
      },
    });
  };

  // ─── MÀN HÌNH CHỜ & LỖI ───
  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#10B981" />
        <Text style={styles.loadingText}>Đang tải dữ liệu nhóm Zalo...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorIcon}>⚠️</Text>
        <Text style={styles.errorTitle}>Không thể truy cập</Text>
        <Text style={styles.errorDesc}>{error}</Text>
      </View>
    );
  }

  // ─── MÀN HÌNH NHẬP MÃ PIN BẢO MẬT ───
  if (pinRequired) {
    return (
      <SafeAreaView style={styles.pinScreen}>
        <View style={styles.pinCard}>
          <Text style={styles.pinLockIcon}>🔒</Text>
          <Text style={styles.pinTitle}>{portalInfo?.name || 'Cổng Tra Cứu Công Nợ'}</Text>
          <Text style={styles.pinSubtitle}>
            Nhóm này được bảo vệ bởi mã PIN. Vui lòng nhập mã PIN 4 số của nhóm Zalo để xem số liệu:
          </Text>

          <TextInput
            style={styles.pinInput}
            value={pinInput}
            onChangeText={(t) => {
              setPinInput(t);
              setPinError('');
            }}
            placeholder="••••"
            placeholderTextColor="#9CA3AF"
            keyboardType="number-pad"
            maxLength={6}
            secureTextEntry
            autoFocus
            onSubmitEditing={handleVerifyPin}
          />

          {pinError ? <Text style={styles.pinErrorText}>{pinError}</Text> : null}

          <TouchableOpacity style={styles.pinSubmitBtn} onPress={handleVerifyPin} disabled={pinSubmitting}>
            {pinSubmitting ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.pinSubmitText}>Xem Công Nợ & Bảng Giá</Text>
            )}
          </TouchableOpacity>

          <Text style={styles.pinHint}>
            * Mã PIN đã được ghim trong phần mô tả / tin nhắn ghim của nhóm Zalo này.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ─── GIAO DIỆN CHÍNH CỦA PORTAL ───
  return (
    <SafeAreaView style={styles.mainContainer}>
      <StatusBar barStyle="light-content" backgroundColor="#065F46" />

      {/* HEADER TOP BAR */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.groupNameText} numberOfLines={1}>{portalInfo?.name}</Text>
        </View>
        <View style={styles.headerRightButtons}>
          <TouchableOpacity
            style={styles.headerDebtActionBtn}
            onPress={() => {
              if (searchKeyword?.trim() === '0000000000') {
                setSearchKeyword('');
              }
              portalDebtActionModalRef.current?.open({
                defaultCustomerId: selectedCustomerId,
              });
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.headerDebtActionBtnText}>⚡ Thu / Sửa nợ</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerDeliveryBtn}
            onPress={() =>
              portalDeliveryModalRef.current?.open({
                token,
                portalInfo,
                currentCustomerId: selectedCustomerId,
                branches: portalData?.branches || portalInfo?.customers || [],
              })
            }
            activeOpacity={0.8}
          >
            <Text style={styles.headerDeliveryBtnText}>📦 Báo hàng</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* KHUNG NỘI DUNG VỪA KHÍT VIEWPORT 100VH */}
      <View style={styles.scrollContent}>
        {/* THANH CHỌN CHI NHÁNH DẠNG SELECT */}
        {isChain && (
          <View style={[styles.branchBar, branchSelectOpen && styles.branchBarActive]}>
            <Text style={styles.branchBarLabel}>Chọn cửa hàng:</Text>
            <View style={styles.branchSelectWrap}>
              <CustomSelect
                value={selectedBranchOption}
                options={branchOptions}
                onSelect={(opt) => {
                  if (opt) {
                    handleSelectBranch(opt.id);
                  }
                }}
                renderSelected={(opt) => opt?.name || ''}
                getOptionLabel={(opt) => opt?.name || ''}
                placeholder="Chọn cơ sở xem số liệu..."
                compact={true}
                zIndex={999999}
                onOpenChange={(isOpen) => setBranchSelectOpen(isOpen)}
                style={styles.branchSelectInput}
              />
            </View>
          </View>
        )}

        {/* LOADING INDICATOR KHI ĐỔI TAB/QUÁN */}
        {dataLoading ? (
          <View style={styles.dataLoadingWrap}>
            <ActivityIndicator size="small" color="#10B981" />
            <Text style={styles.dataLoadingText}>Đang tải số liệu...</Text>
          </View>
        ) : (
          <>
            {/* THẺ TỔNG QUAN CÔNG NỢ (THU GỌN TỐI ĐA) */}
            <View style={styles.debtCardCompact}>
              <View style={styles.debtCardMainRow}>
                <View style={styles.debtTitleAndAmount}>
                  <Text style={styles.debtCardLabel}>
                    TỔNG NỢ CÁC THÁNG:
                  </Text>
                  <Text style={styles.debtMainAmount}>
                    {formatCurrency(portalData?.summary?.totalDebt || portalData?.summary?.debt || 0)}
                  </Text>
                </View>

                <View style={styles.debtCardRightActions}>
                  {/* Nút mở pop-up xem chi tiết tiền nợ từng cửa hàng */}
                  {isChain && portalData?.branches && portalData.branches.length > 1 && (
                    <TouchableOpacity
                      style={styles.viewBranchesDebtBtn}
                      onPress={() =>
                        branchDebtModalRef.current?.open({
                          branches: portalData.branches,
                          totalDebt: portalData?.summary?.totalDebt || portalData?.summary?.debt || 0,
                          onSelectBranch: handleSelectBranch,
                        })
                      }
                      activeOpacity={0.7}
                    >
                      <Text style={styles.viewBranchesDebtBtnText}>Xem chi tiết nợ từng quán</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.reloadIconBtn}
                    onPress={() => fetchPortalData(selectedCustomerId, sessionToken)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.reloadIcon}>🔄</Text>
                  </TouchableOpacity>
                </View>
              </View>

            </View>

            {/* BẢNG KÊ ĐƠN HÀNG CHI TIẾT (DẠNG BẢNG KÊ TIỀN HÀNG) */}
            <View style={[styles.sectionWrap, styles.invoiceSectionFlex]}>
              {/* KHUNG BỘ LỌC THỜI GIAN NỔI BẬT */}
              <View style={styles.filterSectionCard}>
                {/* Dòng tiêu đề + nút đổi thứ tự */}
                <View style={styles.filterHeaderRow}>
                  <View style={styles.filterTitleWrap}>
                    <Text style={styles.filterCalendarIcon}>📅</Text>
                    <Text style={styles.filterTitleText}>Chọn ngày lọc xem nợ:</Text>
                  </View>

                  <TouchableOpacity
                    style={styles.sortToggleBtn}
                    onPress={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.sortToggleBtnText}>
                      {sortOrder === 'desc' ? '⬇ Mới nhất' : '⬆ Cũ nhất'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Thanh lọc mốc thời gian nhanh (Chips) */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.timeFilterScroll}
                  contentContainerStyle={styles.timeFilterContent}
                >
                  {TIME_PRESETS.map((preset) => {
                    const isActive = timePreset === preset.key;
                    return (
                      <TouchableOpacity
                        key={preset.key}
                        style={[styles.timeChip, isActive && styles.timeChipActive]}
                        onPress={() => handleSelectPreset(preset.key)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.timeChipText, isActive && styles.timeChipTextActive]}>
                          {preset.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {/* BỘ LỌC TỪ NGÀY ĐẾN NGÀY */}
                <View style={styles.dateFilterCompactRow}>
                  <View style={styles.datePickerWrap}>
                    <DatePickerInput
                      value={fromDate}
                      onChange={(val) => handleDateChange(val, toDate)}
                      allowFuture={true}
                      compact={true}
                      style={styles.compactDatePicker}
                    />
                  </View>

                  <View style={styles.dateArrowWrap}>
                    <Text style={styles.dateArrowText}>➔</Text>
                  </View>

                  <View style={styles.datePickerWrap}>
                    <DatePickerInput
                      value={toDate}
                      onChange={(val) => handleDateChange(fromDate, val)}
                      allowFuture={true}
                      compact={true}
                      style={styles.compactDatePicker}
                    />
                  </View>

                  {timePreset === 'custom' && (
                    <TouchableOpacity
                      style={styles.clearDateBtnCompact}
                      onPress={handleClearDateFilter}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.clearDateBtnText}>✕ Xóa</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* THANH TÌM KIẾM CÙNG HÀNG VỚI NÚT XUẤT CÔNG NỢ */}
              <View style={styles.searchRow}>
                <View style={[styles.searchBarContainer, isSearchFocused && styles.searchBarContainerFocused]}>
                  <Text style={[styles.searchBarIcon, isSearchFocused && styles.searchBarIconFocused]}>🔍</Text>
                  <TextInput
                    style={styles.searchBarInput}
                    placeholder="Tìm kiếm theo ngày, tên thịt..."
                    placeholderTextColor="#94A3B8"
                    value={searchKeyword}
                    onChangeText={(text) => {
                      // Chặn hoàn toàn trình duyệt vô tình tự động điền tài khoản admin '0000000000' vào ô tìm kiếm
                      if (text === '0000000000' || text?.trim() === '0000000000') {
                        setSearchKeyword('');
                        return;
                      }
                      setSearchKeyword(text);
                    }}
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => setIsSearchFocused(false)}
                    returnKeyType="search"
                    autoComplete="off"
                    autoCorrect={false}
                    spellCheck={false}
                    name="portal_search_meat_input"
                    id="portal_search_meat_input"
                  />
                  {searchKeyword.trim() ? (
                    <View style={styles.searchActionWrap}>
                      <View style={styles.searchCountBadge}>
                        <Text style={styles.searchCountText}>{totalMatchedItems} món</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.searchClearBtn}
                        onPress={() => setSearchKeyword('')}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.searchClearText}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>

                {/* CÁC NÚT THAO TÁC CÔNG NỢ & XUẤT BẢNG KÊ */}
                <View style={styles.actionButtonsRow}>

                  <TouchableOpacity
                    style={styles.exportDebtBtn}
                    onPress={handleExportDebtPress}
                    disabled={exportingImage}
                    activeOpacity={0.8}
                  >
                    {exportingImage ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.exportDebtBtnText}>📊 Xuất công nợ</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Chú thích các ngày chưa có công nợ hoặc thông báo đầy đủ công nợ */}
              {emptyDaysInfo && (
                <View style={styles.emptyDaysNoteWrap}>
                  {emptyDaysInfo.hasEmptyDays ? (
                    <Text style={styles.emptyDaysNoteText}>
                      {emptyDaysInfo.text}
                    </Text>
                  ) : (
                    <Text style={styles.allDaysCompleteText}>
                      {emptyDaysInfo.text}
                    </Text>
                  )}
                </View>
              )}

              {/* BẢNG DỮ LIỆU INVOICE - VỪA KHÍT 100% CHIỀU RỘNG, KHÔNG SCROLL NGANG */}
              {displayInvoiceData?.sortedDays && displayInvoiceData.sortedDays.length > 0 ? (
                <View style={styles.tableScrollWrapper}>
                  <View style={styles.invoiceTableContainer}>
                    {/* Tiêu đề các cột - Cố định ở trên cùng, không bị cuộn hay hở viền trên */}
                    <View style={styles.tableHeaderRowStyle}>
                      <Text style={[styles.thCell, styles.thDate]}>NGÀY</Text>
                      <Text style={[styles.thCell, styles.thName]}>TÊN HÀNG</Text>
                      <Text style={[styles.thCell, styles.thQty]}>KG</Text>
                      <Text style={[styles.thCell, styles.thPrice]}>ĐƠN GIÁ</Text>
                      <Text style={[styles.thCell, styles.thAmount]}>THÀNH TIỀN</Text>
                    </View>

                    {/* Vùng cuộn dọc chứa các khối ngày và tổng kết */}
                    <ScrollView
                      style={styles.tableVerticalScroll}
                      contentContainerStyle={styles.tableVerticalContent}
                      showsVerticalScrollIndicator={true}
                      nestedScrollEnabled={true}
                    >
                      {/* Các khối ngày */}
                      {displayInvoiceData.sortedDays.map((day, dayIdx) => {
                        // Xác định màu sắc và trạng thái cột ngày
                        let dateColStyle = styles.tdDateColUnpaid;
                        let dateTextStyle = styles.tdDateTextUnpaid;
                        let statusBadge = null;

                        if (isChainViewAll) {
                          // Xem toàn bộ chuỗi (chưa lọc): Cột ngày nền trắng sạch sẽ, không hiển thị logic nợ
                          dateColStyle = styles.tdDateColChainWhite;
                          dateTextStyle = styles.tdDateTextChain;
                        } else {
                          // Lọc theo từng quán hoặc link đơn lẻ: Hiển thị logic nợ & thanh toán
                          if (day.isPaid) {
                            dateColStyle = styles.tdDateColPaid;
                            dateTextStyle = styles.tdDateTextPaid;
                            statusBadge = (
                              <Text style={[styles.tdDateStatusText, styles.tdDateStatusPaid]}>
                                {'Đã\nthanh\ntoán'}
                              </Text>
                            );
                          } else if (day.isPartialPaid) {
                            dateColStyle = styles.tdDateColPartial;
                            dateTextStyle = styles.tdDateTextPartial;
                            statusBadge = (
                              <Text style={[styles.tdDateStatusText, styles.tdDateStatusPartial]}>
                                {'Trả\n1 phần'}
                              </Text>
                            );
                          } else {
                            dateColStyle = styles.tdDateColUnpaid;
                            dateTextStyle = styles.tdDateTextUnpaid;
                            statusBadge = (
                              <Text style={[styles.tdDateStatusText, styles.tdDateStatusUnpaid]}>
                                {'Còn\nnợ'}
                              </Text>
                            );
                          }
                        }

                        return (
                          <View key={day.dateKey} style={styles.tableDayRowGroup}>
                            {/* Cột Ngày bên trái (gộp chung cho toàn bộ các món trong ngày) */}
                            <View style={[styles.tdDateCol, dateColStyle]}>
                              <Text style={[styles.tdDateText, dateTextStyle, day.isToday && styles.tdDateTextToday]}>
                                {day.isToday ? `Hôm nay\n(${day.displayDate})` : day.displayDate}
                              </Text>
                              {day.displayLunarDate ? (
                                <Text
                                  style={[
                                    styles.tdLunarDateText,
                                    isChainViewAll
                                      ? null
                                      : day.isPaid
                                        ? styles.tdLunarDateTextPaid
                                        : day.isPartialPaid
                                          ? styles.tdLunarDateTextPartial
                                          : styles.tdLunarDateTextUnpaid,
                                  ]}
                                >
                                  {`(${day.displayLunarDate} âm)`}
                                </Text>
                              ) : null}
                              {statusBadge}
                            </View>

                            {/* Danh sách các dòng món hàng bên phải */}
                            <View style={styles.tdItemsCol}>
                              {day.entries.map((entry, idx) => {
                                const isLast = idx === day.entries.length - 1;
                                const nextEntry = !isLast ? day.entries[idx + 1] : null;
                                const isRestaurantBoundary =
                                  !isLast &&
                                  Boolean(entry.customerName || nextEntry?.customerName) &&
                                  entry.customerName !== nextEntry?.customerName;

                                const isDayTotal = entry.type === 'DAY_TOTAL';
                                const isPartialPaid = entry.type === 'DAY_PARTIAL_PAID';
                                const isPartialRemaining = entry.type === 'DAY_PARTIAL_REMAINING';
                                const isSummary = isDayTotal || isPartialPaid || isPartialRemaining;
                                const isReturn = entry.type === 'RETURN';

                                // Kiểm tra món cuối cùng của quán này trên ngày đó để hiển thị nút xem ảnh
                                const isLastEntryOfRestaurant =
                                  !isSummary &&
                                  Boolean(entry.customerName) &&
                                  (isLast || isRestaurantBoundary || (nextEntry && isDaySummaryEntry(nextEntry)));

                                const custInvoices = (isChainViewAll && isLastEntryOfRestaurant)
                                  ? getInvoicesForCustomer(day, entry.customerName)
                                  : [];

                                // Chỉ bôi màu đỏ/xanh ở cột Ngày, các dòng dữ liệu giữ màu chuẩn
                                const rowBg = isPartialPaid
                                  ? '#F0FDF4'
                                  : isPartialRemaining
                                    ? '#FEF2F2'
                                    : isDayTotal
                                      ? '#F8FAFC'
                                      : (entry.customerName ? getRestaurantColor(entry.customerName, branchList) : '#FFFFFF');

                                return (
                                  <View
                                    key={idx}
                                    style={[
                                      styles.itemSubRow,
                                      { backgroundColor: rowBg },
                                      isDayTotal && { borderTopWidth: 1, borderTopColor: '#CBD5E1' },
                                      !isLast && (isRestaurantBoundary ? styles.itemSubRowBoundary : styles.itemSubRowBorder),
                                      isReturn && styles.itemSubRowReturn,
                                    ]}
                                  >
                                    {isSummary ? (
                                      <View style={[styles.tdName, styles.tdTotalCellWrap]}>
                                        <Text
                                          style={[
                                            styles.tdTotalTitleText,
                                            isPartialPaid && { color: '#047857', fontSize: 11 },
                                            isPartialRemaining && { color: '#DC2626', fontSize: 11.5, fontWeight: 'bold' },
                                          ]}
                                          numberOfLines={1}
                                        >
                                          {entry.name}
                                        </Text>
                                        {/* Hiển thị xem ảnh và gửi Zalo ở dòng TỔNG (cả dạng nhóm và từng quán) */}
                                        {isDayTotal && (
                                          <View style={styles.invoiceBtnGroupRow}>
                                            {day.invoices && day.invoices.length > 0 && (
                                              <TouchableOpacity
                                                style={[
                                                  styles.dayTotalInvoiceBtn,
                                                  styles.dayTotalInvoiceBtnActive,
                                                ]}
                                                onPress={() => handleOpenInvoiceModal(day)}
                                                activeOpacity={0.7}
                                              >
                                                <Text
                                                  style={[
                                                    styles.dayTotalInvoiceBtnText,
                                                    styles.dayTotalInvoiceBtnTextActive,
                                                  ]}
                                                >
                                                  {`👁️ Xem (${day.invoices.length})`}
                                                </Text>
                                              </TouchableOpacity>
                                            )}

                                            <TouchableOpacity
                                              style={[
                                                styles.dayTotalInvoiceBtn,
                                                styles.dayShareInvoiceBtn,
                                              ]}
                                              onPress={() => handleShareDayInvoice(day)}
                                              activeOpacity={0.7}
                                              title="Sao chép nội dung công nợ ngày này để dán vào Zalo"
                                            >
                                              <Text
                                                style={[
                                                  styles.dayTotalInvoiceBtnText,
                                                  styles.dayShareInvoiceBtnText,
                                                ]}
                                              >
                                                📋 Copy text
                                              </Text>
                                            </TouchableOpacity>
                                          </View>
                                        )}
                                      </View>
                                    ) : (
                                      <View style={[styles.tdCell, styles.tdName, styles.tdTotalCellWrap, { paddingRight: 4 }]}>
                                        <Text
                                          style={[
                                            { flexShrink: 1 },
                                            isReturn && styles.textRed,
                                          ]}
                                          numberOfLines={3}
                                        >
                                          {entry.customerName ? (
                                            <>
                                              <Text style={styles.branchPrefixText}>{`[${entry.customerName}] `}</Text>
                                              <Text>{entry.name}</Text>
                                            </>
                                          ) : (
                                            entry.name
                                          )}
                                        </Text>

                                        {/* Case 1: Xem toàn bộ chuỗi -> Chỉ hiển thị nút Xem ảnh riêng từng quán, nút Gửi Zalo gom chung ở dòng TỔNG */}
                                        {isChainViewAll && isLastEntryOfRestaurant && custInvoices.length > 0 && (
                                          <View style={styles.invoiceBtnGroupRow}>
                                            <TouchableOpacity
                                              style={[
                                                styles.dayTotalInvoiceBtn,
                                                styles.dayTotalInvoiceBtnActive,
                                              ]}
                                              onPress={() =>
                                                handleOpenInvoiceModal(
                                                  custInvoices,
                                                  `Hóa đơn [${entry.customerName}] - ${day.dateKey}`,
                                                  `Cơ sở: ${entry.customerName} | Ngày: ${day.dateKey}`,
                                                  day,
                                                  entry.customerName
                                                )
                                              }
                                              activeOpacity={0.7}
                                            >
                                              <Text
                                                style={[
                                                  styles.dayTotalInvoiceBtnText,
                                                  styles.dayTotalInvoiceBtnTextActive,
                                                ]}
                                              >
                                                {`👁️ Xem (${custInvoices.length})`}
                                              </Text>
                                            </TouchableOpacity>
                                          </View>
                                        )}

                                        {/* Case 2: Nếu ngày không có dòng TỔNG nhưng có ảnh hóa đơn và đây là món đầu tiên thì hiển thị nút xem ảnh & gửi Zalo */}
                                        {!day.entries.some(isDaySummaryEntry) && idx === 0 && (
                                          <View style={styles.invoiceBtnGroupRow}>
                                            {day.invoices && day.invoices.length > 0 && (
                                              <TouchableOpacity
                                                style={[
                                                  styles.dayTotalInvoiceBtn,
                                                  styles.dayTotalInvoiceBtnActive,
                                                ]}
                                                onPress={() => handleOpenInvoiceModal(day)}
                                                activeOpacity={0.7}
                                              >
                                                <Text
                                                  style={[
                                                    styles.dayTotalInvoiceBtnText,
                                                    styles.dayTotalInvoiceBtnTextActive,
                                                  ]}
                                                >
                                                  {`👁️ Xem (${day.invoices.length})`}
                                                </Text>
                                              </TouchableOpacity>
                                            )}

                                            <TouchableOpacity
                                              style={[
                                                styles.dayTotalInvoiceBtn,
                                                styles.dayShareInvoiceBtn,
                                              ]}
                                              onPress={() => handleShareDayInvoice(day)}
                                              activeOpacity={0.7}
                                              title="Sao chép nội dung công nợ ngày này để dán vào Zalo"
                                            >
                                              <Text
                                                style={[
                                                  styles.dayTotalInvoiceBtnText,
                                                  styles.dayShareInvoiceBtnText,
                                                ]}
                                              >
                                                📋 Copy text
                                              </Text>
                                            </TouchableOpacity>
                                          </View>
                                        )}
                                      </View>
                                    )}
                                    <Text
                                      style={[
                                        styles.tdCell,
                                        styles.tdQty,
                                        isReturn && styles.textRed,
                                      ]}
                                    >
                                      {(!isSummary && !entry.isQuick && entry.name !== 'TIỀN HÀNG' && !entry.name?.startsWith('TIỀN') && entry.quantity != null) ? entry.quantity : '-'}
                                    </Text>
                                    <Text
                                      style={[
                                        styles.tdCell,
                                        styles.tdPrice,
                                        isReturn && styles.textRed,
                                      ]}
                                    >
                                      {(!isSummary && !entry.isQuick && entry.name !== 'TIỀN HÀNG' && !entry.name?.startsWith('TIỀN') && entry.price != null) ? formatShortPrice(entry.price) : '-'}
                                    </Text>
                                    <Text
                                      style={[
                                        styles.tdCell,
                                        styles.tdAmount,
                                        isReturn && styles.textRed,
                                        isPartialPaid && { color: '#047857' },
                                        isPartialRemaining && styles.textRed,
                                      ]}
                                    >
                                      {isReturn || isPartialPaid
                                        ? `-${formatCurrency(entry.amount)}`
                                        : formatCurrency(entry.amount)}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>

                    {/* Khối tổng kết ghim cố định ở đáy bảng dạng Mở ra / Đóng lại (đi từ từ xuống bottom) */}
                    <View style={styles.invoiceSummaryCard}>
                      {/* Thanh điều khiển mở/đóng: có text "Đóng" khi đang mở và "Mở xem" khi đóng */}
                      <TouchableOpacity
                        style={styles.summaryToggleBar}
                        onPress={handleToggleSummary}
                        activeOpacity={0.7}
                      >
                        <View style={styles.summaryToggleLeft}>
                          <Text style={styles.summaryToggleTitle}>
                            {isSummaryOpen ? '📊 TỔNG NỢ KỲ' : '💰 TỔNG NỢ KỲ:'}
                          </Text>
                          {!isSummaryOpen && (
                            <Text
                              style={[
                                styles.summaryToggleCollapsedValue,
                                {
                                  color:
                                    displayInvoiceData.totals.finalDebt > 0 ? '#DC2626' : '#059669',
                                },
                              ]}
                            >
                              {formatCurrency(displayInvoiceData.totals.finalDebt)}
                            </Text>
                          )}
                        </View>

                        <View style={[styles.summaryToggleBtn, !isSummaryOpen && styles.summaryToggleBtnCollapsed]}>
                          <Text style={[styles.summaryToggleBtnText, !isSummaryOpen && styles.summaryToggleBtnTextCollapsed]}>
                            {isSummaryOpen ? 'Đóng ✕' : 'Mở xem ⬆'}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      {/* Phần nội dung chi tiết: hiệu ứng animation trượt từ từ từ trên xuống khi bấm Đóng */}
                      <Animated.View
                        style={{
                          maxHeight: summarySlideAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, 1000],
                          }),
                          opacity: summarySlideAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, 1],
                          }),
                          transform: [
                            {
                              translateY: summarySlideAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [16, 0],
                              }),
                            },
                          ],
                          overflow: 'hidden',
                        }}
                      >
                        <View style={styles.invSumRow}>
                          <Text style={styles.invSumLabel}>TỔNG TIỀN HÀNG:</Text>
                          <Text style={styles.invSumValue}>
                            {formatCurrency(displayInvoiceData.totals.totalMeat)}
                          </Text>
                        </View>

                        {displayInvoiceData.totals.totalReturn > 0 && (
                          <View style={[styles.invSumRow, styles.invSumReturnRow]}>
                            <Text style={[styles.invSumLabel, { color: '#C2410C' }]}>
                              TIỀN HÀNG TRẢ VỀ:
                            </Text>
                            <Text style={[styles.invSumValue, { color: '#DC2626' }]}>
                              - {formatCurrency(displayInvoiceData.totals.totalReturn)}
                            </Text>
                          </View>
                        )}

                        {(displayInvoiceData.totals.totalPaid > 0 || displayInvoiceData.totals.paidBreakdownNote) && (
                          <View
                            style={[
                              styles.invSumRow,
                              styles.invSumPaidRow,
                              {
                                flexDirection: 'column',
                                alignItems: 'stretch',
                                paddingVertical: 8,
                              },
                            ]}
                          >
                            <View
                              style={{
                                flexDirection: 'row',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                width: '100%',
                              }}
                            >
                              <Text style={[styles.invSumLabel, { color: '#047857' }]}>
                                ĐÃ THANH TOÁN:
                              </Text>
                              <Text style={[styles.invSumValue, { color: '#059669' }]}>
                                - {formatCurrency(displayInvoiceData.totals.totalPaid)}
                              </Text>
                            </View>

                            {/* Liệt kê chi tiết từng đợt thanh toán (bấm để xổ chi tiết 2 cột nếu là đợt nhiều ngày) */}
                            {displayInvoiceData.totals.paidDetails && displayInvoiceData.totals.paidDetails.length > 0 && (
                              <View style={styles.invSumPaidDetailsContainer}>
                                {displayInvoiceData.totals.paidDetails.map((pd, pIdx) => {
                                  const dateStr = pd.label || pd.displayDate || (pd.paidAt ? `${String(pd.paidAt.getDate()).padStart(2, '0')}/${String(pd.paidAt.getMonth() + 1).padStart(2, '0')}/${pd.paidAt.getFullYear()}` : '');
                                  const hasSubs = Array.isArray(pd.subItems) && pd.subItems.length > 1;
                                  const groupKey = pd.id || String(pIdx);
                                  const isExpanded = Boolean(expandedPaidGroupIds[groupKey]);

                                  return (
                                    <View key={groupKey}>
                                      {hasSubs ? (
                                        <TouchableOpacity
                                          style={styles.invSumPaidItemRow}
                                          onPress={() =>
                                            setExpandedPaidGroupIds((prev) => ({
                                              ...prev,
                                              [groupKey]: !prev[groupKey],
                                            }))
                                          }
                                          activeOpacity={0.7}
                                        >
                                          <View style={styles.invSumPaidItemLeft}>
                                            <Text style={styles.invSumPaidItemDot}>•</Text>
                                            <Text style={styles.invSumPaidItemDate} numberOfLines={1}>
                                              {dateStr}
                                            </Text>
                                            <View style={styles.invSumPaidExpandBadge}>
                                              <Text style={styles.invSumPaidExpandBadgeText}>
                                                {isExpanded ? 'Thu gọn ▴' : 'Chi tiết ▾'}
                                              </Text>
                                            </View>
                                          </View>
                                          <Text style={styles.invSumPaidItemAmt}>
                                            - {formatCurrency(pd.amount)}
                                          </Text>
                                        </TouchableOpacity>
                                      ) : (
                                        <View style={styles.invSumPaidItemRow}>
                                          <View style={styles.invSumPaidItemLeft}>
                                            <Text style={styles.invSumPaidItemDot}>•</Text>
                                            <Text style={styles.invSumPaidItemDate}>{dateStr}</Text>
                                          </View>
                                          <Text style={styles.invSumPaidItemAmt}>
                                            - {formatCurrency(pd.amount)}
                                          </Text>
                                        </View>
                                      )}

                                      {/* Lưới 2 cột chi tiết từng ngày khi mở rộng đợt thanh toán */}
                                      {hasSubs && isExpanded && (
                                        <View style={styles.invSumPaidSubGrid}>
                                          {pd.subItems.map((sub, sIdx) => (
                                            <View key={sub.id || sIdx} style={styles.invSumPaidSubCell}>
                                              <Text style={styles.invSumPaidSubDate}>{sub.shortDate}:</Text>
                                              <Text style={styles.invSumPaidSubAmt}>
                                                -{formatCurrency(sub.amount)}
                                              </Text>
                                            </View>
                                          ))}
                                        </View>
                                      )}
                                    </View>
                                  );
                                })}
                              </View>
                            )}

                            {displayInvoiceData.totals.paidBreakdownNote ? (
                              <Text style={styles.invSumPaidBreakdownText}>
                                {displayInvoiceData.totals.paidBreakdownNote}
                              </Text>
                            ) : null}
                          </View>
                        )}

                        <View style={[styles.invSumRow, styles.invSumFinalRow]}>
                          <Text style={styles.invSumFinalLabel}>TỔNG NỢ KỲ:</Text>
                          <Text
                            style={[
                              styles.invSumFinalValue,
                              {
                                color:
                                  displayInvoiceData.totals.finalDebt > 0 ? '#DC2626' : '#059669',
                              },
                            ]}
                          >
                            {formatCurrency(displayInvoiceData.totals.finalDebt)}
                          </Text>
                        </View>
                      </Animated.View>
                    </View>
                  </View>
                </View>
              ) : (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyText}>
                    {searchKeyword.trim()
                      ? `Không tìm thấy món thịt nào khớp với "${searchKeyword.trim()}".`
                      : 'Không có phát sinh giao dịch nào trong khoảng thời gian đã chọn.'}
                  </Text>
                  {searchKeyword.trim() ? (
                    <TouchableOpacity
                      style={styles.searchEmptyClearBtn}
                      onPress={() => setSearchKeyword('')}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.searchEmptyClearBtnText}>✕ Xóa tìm kiếm</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </View>
          </>
        )}
      </View>

      {/* MODAL PHÓNG TO / LƯU ẢNH BẢNG KÊ */}
      <ImagePreviewModal ref={imagePreviewModalRef} />

      {/* MODAL XEM CHI TIẾT CÔNG NỢ TỪNG CỬA HÀNG TRONG CHUỖI */}
      <BranchDebtModal
        ref={branchDebtModalRef}
        token={token}
        apiHost={API_HOST}
        sessionToken={sessionToken}
      />

      {/* MODAL XEM ẢNH HÓA ĐƠN THỰC TẾ TRÊN PORTAL */}
      <InvoiceImageViewerModal
        ref={invoiceViewerRef}
        portalToken={token}
        portalSessionToken={sessionToken}
        onEditDayData={(targetDayData) => {
          invoiceViewerRef.current?.close();
          portalDebtActionModalRef.current?.open({
            tab: 'HISTORY',
            defaultCustomerId: selectedCustomerId,
            editTarget: {
              dateKey: targetDayData?.dateKey || '',
              customerName: targetDayData?.customerName || '',
            },
          });
        }}
      />

      {/* MODAL KIỂM TRA GIÁ THỊT */}
      <CustomerPriceCheckModal
        ref={customerPriceCheckModalRef}
      />

      {/* MODAL CHỌN HÌNH THỨC XUẤT CÔNG NỢ CHUỖI CỬA HÀNG */}
      <ExportChainDebtModal ref={exportChainDebtModalRef} />

      {/* MODAL BÁO LẤY HÀNG (HÔM NAY / NGÀY MAI) */}
      <PortalDeliveryModal
        ref={portalDeliveryModalRef}
        onSubmitted={() => {
          fetchPortalData(selectedCustomerId, sessionToken, true);
        }}
      />

      {/* MODAL THAO TÁC CÔNG NỢ & THU NỢ TRỰC TIẾP TỪ ZALO PORTAL */}
      <PortalDebtActionModal
        ref={portalDebtActionModalRef}
        token={token}
        apiHost={API_HOST}
        onRefresh={() => {
          fetchPortalData(selectedCustomerId, sessionToken, true);
        }}
        onClose={() => {
          // Tự động dọn sạch nếu trình duyệt vô tình autofill chuỗi '0000000000' vào ô tìm kiếm
          setSearchKeyword((prev) => (prev?.trim() === '0000000000' ? '' : prev));
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    height: Platform.OS === 'web' ? '100vh' : '100%',
    maxHeight: Platform.OS === 'web' ? '100vh' : '100%',
    overflow: 'hidden',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#F9FAFB',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#4B5563',
  },
  errorIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F2937',
    marginBottom: 6,
  },
  errorDesc: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
  },

  // ─── PIN SCREEN ───
  pinScreen: {
    flex: 1,
    backgroundColor: '#065F46',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  pinCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  pinLockIcon: {
    fontSize: 40,
    marginBottom: 10,
  },
  pinTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
    textAlign: 'center',
    marginBottom: 6,
  },
  pinSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  pinInput: {
    borderWidth: 2,
    borderColor: '#10B981',
    borderRadius: 12,
    fontSize: 28,
    letterSpacing: 10,
    textAlign: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
    width: 180,
    backgroundColor: '#ECFDF5',
    color: '#065F46',
    marginBottom: 12,
  },
  pinErrorText: {
    color: '#EF4444',
    fontSize: 13,
    marginBottom: 12,
    textAlign: 'center',
  },
  pinSubmitBtn: {
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
    width: '100%',
    alignItems: 'center',
    marginTop: 4,
  },
  pinSubmitText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  pinHint: {
    fontSize: 11,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 16,
    lineHeight: 16,
  },

  // ─── HEADER BAR (THU GỌN TỐI ĐA) ───
  header: {
    backgroundColor: '#065F46',
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#047857',
  },
  headerLeft: {
    flex: 1,
  },
  ownerBadge: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#A7F3D0',
    letterSpacing: 0.5,
  },
  groupNameText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  ownerPhoneText: {
    fontSize: 10,
    color: '#D1FAE5',
  },
  headerRight: {
    marginLeft: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  priceCheckBtn: {
    backgroundColor: '#047857',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 6,
  },
  headerRightButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerDebtActionBtn: {
    backgroundColor: '#D97706',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDebtActionBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12,
  },
  headerDeliveryBtn: {
    backgroundColor: '#059669',
    borderWidth: 1,
    borderColor: '#34D399',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDeliveryBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12.5,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  portalDeliveryBtn: {
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#34D399',
  },
  portalDeliveryBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
  priceCheckBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },

  // ─── VIEWPORT CONTENT (VỪA KHÍT 100VH) ───
  scrollContent: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 8,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
  },

  // ─── BRANCH SELECTOR (DROPDOWN SELECT) ───
  branchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    zIndex: 10,
  },
  branchBarActive: {
    zIndex: 999999,
    elevation: 999999,
  },
  branchBarLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    marginRight: 8,
  },
  branchSelectWrap: {
    flex: 1,
  },
  branchSelectInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },

  // ─── LOADING STATS ───
  dataLoadingWrap: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  dataLoadingText: {
    marginTop: 4,
    fontSize: 11,
    color: '#6B7280',
  },

  // ─── DEBT CARD COMPACT (SIÊU GỌN) ───
  debtCardCompact: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderLeftWidth: 4,
    borderLeftColor: '#EF4444',
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
  },
  debtCardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
    gap: 6,
  },
  debtTitleAndAmount: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 4,
    flexShrink: 1,
  },
  debtCardLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
  },
  debtMainAmount: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#DC2626',
  },
  debtCardRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  viewBranchesDebtBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewBranchesDebtBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#DC2626',
    lineHeight: 14,
  },
  reloadIconBtn: {
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reloadIcon: {
    fontSize: 12,
    lineHeight: 14,
  },
  debtInlineSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    paddingTop: 2,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  debtSubText: {
    fontSize: 11,
    color: '#6B7280',
  },
  debtSubValue: {
    fontWeight: 'bold',
    color: '#1F2937',
  },
  debtDotDivider: {
    marginHorizontal: 8,
    color: '#9CA3AF',
    fontSize: 10,
  },

  // ─── TABS ───
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: '#E5E7EB',
    borderRadius: 10,
    padding: 3,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  tabBtnTextActive: {
    color: '#111827',
    fontWeight: 'bold',
  },

  // ─── SECTIONS ───
  sectionWrap: {
    marginBottom: 8,
  },
  invoiceSectionFlex: {
    flex: 1,
    minHeight: 0,
    marginBottom: 0,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1F2937',
    marginBottom: 6,
  },

  // ─── TABLE ───
  tableCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    alignItems: 'center',
  },
  tableHeaderRow: {
    backgroundColor: '#F9FAFB',
    borderBottomColor: '#E5E7EB',
  },
  tableCell: {
    fontSize: 13,
    color: '#1F2937',
  },
  branchTableName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#111827',
  },
  branchTablePhone: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },

  // ─── TRANSACTION CARD ───
  txCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
  },
  txCardHeader: {
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  txRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  txDateText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#111827',
  },
  txCustomerTag: {
    fontSize: 11,
    backgroundColor: '#EFF6FF',
    color: '#1D4ED8',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: '600',
  },
  txNoteText: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 4,
  },
  txAmountWrap: {
    alignItems: 'flex-end',
  },
  txTotalAmountText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#DC2626',
  },
  txExpandHint: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2,
  },
  txItemsWrap: {
    backgroundColor: '#F9FAFB',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  txItemsHeader: {
    flexDirection: 'row',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  txItemHeadCol: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#6B7280',
  },
  txItemRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  txItemCell: {
    fontSize: 12,
    color: '#374151',
  },

  // ─── EMPTY STATE ───
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  emptyText: {
    fontSize: 13,
    color: '#6B7280',
  },
  searchEmptyClearBtn: {
    marginTop: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignSelf: 'center',
  },
  searchEmptyClearBtnText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },

  // ─── THANH TÌM KIẾM CÙNG HÀNG VỚI NÚT XUẤT CÔNG NỢ ───
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 7,
  },
  searchBarContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 9,
    height: 34,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  debtActionBtn: {
    height: 34,
    backgroundColor: '#D97706',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#D97706',
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  debtActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  exportDebtBtn: {
    height: 34,
    backgroundColor: '#0284C7',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0284C7',
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  exportDebtBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  searchBarContainerFocused: {
    borderColor: '#059669',
    backgroundColor: '#FFFFFF',
    shadowColor: '#059669',
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  searchBarIcon: {
    fontSize: 12.5,
    marginRight: 6,
    color: '#64748B',
  },
  searchBarIconFocused: {
    color: '#059669',
  },
  searchBarInput: {
    flex: 1,
    fontSize: 12,
    color: '#0F172A',
    paddingVertical: 0,
    height: '100%',
    ...(Platform.OS === 'web'
      ? {
        outlineStyle: 'none',
        outlineWidth: 0,
        outlineColor: 'transparent',
      }
      : {}),
  },
  searchActionWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  searchCountBadge: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  searchCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
  },
  searchClearBtn: {
    padding: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchClearText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: 'bold',
  },

  // ─── FOOTER ───
  footer: {
    marginTop: 10,
    marginBottom: 24,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    textAlign: 'center',
  },
  footerSubText: {
    fontSize: 10,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 2,
  },

  // ─── STYLES BẢNG KÊ TIỀN HÀNG & CÔNG NỢ (GIỐNG DẠNG XUẤT ẢNH) ───
  invoiceHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  invoiceSubTitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  exportInvoiceBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  exportInvoiceBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  // ─── BỘ LỌC THỜI GIAN NỔI BẬT ───
  filterSectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderLeftWidth: 4,
    borderLeftColor: '#059669',
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 6,
    marginBottom: 6,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  filterTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  filterCalendarIcon: {
    fontSize: 13,
  },
  filterTitleText: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#065F46',
    letterSpacing: 0.2,
  },
  timeFilterScroll: {
    marginBottom: 5,
  },
  timeFilterContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 1,
  },
  timeChip: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 12,
    marginRight: 5,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  timeChipActive: {
    backgroundColor: '#059669',
    borderColor: '#047857',
    shadowColor: '#059669',
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 1,
  },
  timeChipText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '600',
  },
  timeChipTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  sortToggleBtn: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sortToggleBtnText: {
    fontSize: 10.5,
    color: '#047857',
    fontWeight: '700',
  },
  dateFilterCompactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    padding: 3,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  datePickerWrap: {
    flex: 1,
  },
  compactDatePicker: {
    height: 34,
  },
  dateArrowWrap: {
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateArrowText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#059669',
  },
  clearDateBtnCompact: {
    marginLeft: 5,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    height: 34,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearDateBtnText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#DC2626',
  },

  // ─── THANH ĐIỀU KHIỂN MỞ / ĐÓNG KHỐI TỔNG KẾT Ở BOTTOM ───
  summaryToggleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
    cursor: 'pointer',
  },
  summaryToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  summaryToggleTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    letterSpacing: 0.2,
  },
  summaryToggleCollapsedValue: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  summaryToggleBtn: {
    backgroundColor: '#FEE2E2', // Nền đỏ nhẹ nổi bật dễ nhận dạng cho nút Đóng
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  summaryToggleBtnCollapsed: {
    backgroundColor: '#0284C7', // Nền xanh dương nổi bật cho nút Mở xem
    borderColor: '#0284C7',
  },
  summaryToggleBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#DC2626',
  },
  summaryToggleBtnTextCollapsed: {
    color: '#FFFFFF',
    fontWeight: '800',
  },

  tableScrollWrapper: {
    flex: 1,
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#94A3B8',
    overflow: 'hidden',
    width: '100%',
  },
  tableVerticalScroll: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  tableVerticalContent: {
    width: '100%',
  },
  invoiceTableContainer: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    overflow: 'hidden',
  },
  tableHeaderRowStyle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1.2,
    borderBottomColor: '#94A3B8',
    paddingVertical: 5,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
    width: '100%',
  },
  thCell: {
    fontSize: 10.5,
    fontWeight: 'bold',
    color: '#334155',
  },
  thDate: {
    width: 48,
    textAlign: 'center',
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  thName: {
    flex: 1,
    minWidth: 0,
    paddingLeft: 5,
    paddingRight: 3,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  thQty: {
    width: 36,
    textAlign: 'right',
    paddingRight: 3,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  thPrice: {
    width: 58,
    textAlign: 'right',
    paddingRight: 3,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  thAmount: {
    width: 82,
    textAlign: 'right',
    paddingRight: 4,
  },
  tableDayRowGroup: {
    flexDirection: 'row',
    borderBottomWidth: 2.5,
    borderBottomColor: '#0F172A',
    width: '100%',
  },
  tdDateCol: {
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 1,
    paddingVertical: 3,
    paddingHorizontal: 1,
  },
  tdDateText: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
  },
  tdDateTextToday: {
    fontSize: 8.5,
    lineHeight: 11,
    fontWeight: '800',
  },
  tdLunarDateText: {
    fontSize: 7.5,
    fontWeight: '600',
    color: '#64748B',
    textAlign: 'center',
    marginTop: 1,
    lineHeight: 9,
  },
  tdLunarDateTextPaid: {
    color: '#15803D',
  },
  tdLunarDateTextUnpaid: {
    color: '#B91C1C',
  },
  tdLunarDateTextPartial: {
    color: '#C2410C',
  },
  tdDateStatusText: {
    fontSize: 7.5,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 9,
  },
  tdDateStatusPaid: {
    color: '#059669',
  },
  tdDateStatusUnpaid: {
    color: '#DC2626',
  },
  // Trạng thái thanh toán 1 phần (màu cam)
  tdDateColPartial: {
    backgroundColor: '#FFF7ED',
    borderRightColor: '#FED7AA',
  },
  tdDateTextPartial: {
    color: '#C2410C',
  },
  tdDateStatusPartial: {
    color: '#C2410C',
  },
  // Cột ngày khi xem toàn bộ chuỗi (dạng chưa lọc)
  tdDateColChainWhite: {
    backgroundColor: '#FFFFFF',
    borderRightColor: '#CBD5E1',
  },
  tdDateTextChain: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 10.5,
  },
  // Cột ngày khi lọc theo từng quán (hoặc link đơn lẻ)
  tdDateColPaid: {
    backgroundColor: '#F0FDF4',
    borderRightColor: '#BBF7D0',
  },
  tdDateTextPaid: {
    color: '#15803D',
  },
  tdDateColUnpaid: {
    backgroundColor: '#FEF2F2',
    borderRightColor: '#FECACA',
  },
  tdDateTextUnpaid: {
    color: '#B91C1C',
  },
  tdItemsCol: {
    flex: 1,
    minWidth: 0,
  },
  itemSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2.5,
    backgroundColor: '#FFFFFF',
    width: '100%',
  },
  itemSubRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  itemSubRowBorderPaid: {
    borderBottomWidth: 1,
    borderBottomColor: '#E6F7ED',
  },
  itemSubRowBoundary: {
    borderBottomWidth: 1.5,
    borderBottomColor: '#64748B',
  },
  branchPrefixText: {
    fontWeight: 'bold',
    color: '#0F172A',
  },
  itemSubRowReturn: {
    backgroundColor: '#FFF7ED',
  },
  itemSubRowPayment: {
    backgroundColor: '#F0FDF4',
  },
  tdCell: {
    fontSize: 11,
    color: '#0F172A',
  },
  tdName: {
    flex: 1,
    minWidth: 0,
    paddingLeft: 5,
    paddingRight: 3,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  tdTotalCellWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  tdTotalTitleText: {
    fontWeight: 'bold',
    color: '#0F172A',
    fontSize: 11,
  },
  invoiceBtnGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  dayShareInvoiceBtn: {
    backgroundColor: '#ECFDF5',
    borderColor: '#86EFAC',
  },
  dayShareInvoiceBtnText: {
    color: '#059669',
    fontWeight: '700',
  },
  dayTotalInvoiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  dayTotalInvoiceBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  dayTotalInvoiceBtnEmpty: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  dayTotalInvoiceBtnText: {
    fontSize: 9,
    fontWeight: '600',
  },
  dayTotalInvoiceBtnTextActive: {
    color: '#1D4ED8',
  },
  dayTotalInvoiceBtnTextEmpty: {
    color: '#64748B',
  },
  tdQty: {
    width: 36,
    textAlign: 'right',
    paddingRight: 3,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
    fontSize: 10.5,
  },
  tdPrice: {
    width: 58,
    textAlign: 'right',
    paddingRight: 3,
    fontWeight: '600',
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
    fontSize: 10.5,
  },
  tdAmount: {
    width: 82,
    textAlign: 'right',
    paddingRight: 4,
    fontWeight: 'bold',
    fontSize: 11,
  },
  textRed: {
    color: '#DC2626',
  },
  textGreen: {
    color: '#059669',
  },
  invoiceSummaryCard: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1.5,
    borderTopColor: '#64748B',
    borderBottomLeftRadius: 9,
    borderBottomRightRadius: 9,
    overflow: 'hidden',
  },
  invSumRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  invSumLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#334155',
  },
  invSumValue: {
    fontSize: 13.5,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  invSumReturnRow: {
    backgroundColor: '#FFF7ED',
    borderBottomColor: '#FED7AA',
  },
  invSumPaidRow: {
    backgroundColor: '#F0FDF4',
    borderBottomColor: '#BBF7D0',
  },
  invSumPaidBreakdownText: {
    fontSize: 10.5,
    fontStyle: 'italic',
    color: '#047857',
    marginTop: 3,
    textAlign: 'right',
    fontWeight: '500',
  },
  invSumFinalRow: {
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 0,
    paddingVertical: 8,
  },
  invSumFinalLabel: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1E3A8A',
  },
  invSumFinalValue: {
    fontSize: 16.5,
    fontWeight: 'bold',
  },
  invSumPaidDetailsContainer: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#BBF7D0',
    gap: 3,
  },
  invSumPaidItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  invSumPaidItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
    gap: 5,
  },
  invSumPaidItemDot: {
    fontSize: 10,
    color: '#059669',
    fontWeight: 'bold',
  },
  invSumPaidItemDate: {
    fontSize: 11.5,
    color: '#065F46',
    fontWeight: '600',
  },
  invSumPaidItemNote: {
    fontSize: 11,
    color: '#047857',
    fontStyle: 'italic',
    flexShrink: 1,
  },
  invSumPaidItemAmt: {
    fontSize: 12,
    color: '#059669',
    fontWeight: 'bold',
  },
  invSumPaidExpandBadge: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  invSumPaidExpandBadgeText: {
    fontSize: 10,
    color: '#047857',
    fontWeight: '700',
  },
  invSumPaidSubGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
    marginBottom: 4,
    marginLeft: 12,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1FAE5',
  },
  invSumPaidSubCell: {
    width: '50%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  invSumPaidSubDate: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  invSumPaidSubAmt: {
    fontSize: 11,
    color: '#059669',
    fontWeight: '600',
  },
  emptyDaysNoteWrap: {
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 6,
    marginTop: -4,
  },
  emptyDaysNoteText: {
    fontSize: 11,
    color: '#64748B',
    fontStyle: 'italic',
    lineHeight: 16,
  },
  allDaysCompleteText: {
    fontSize: 11.5,
    color: '#16A34A',
    fontWeight: '600',
    lineHeight: 16,
  },
});
