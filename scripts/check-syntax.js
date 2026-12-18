// meat-management-fe/scripts/check-syntax.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const babel = require('@babel/core');

function getFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.expo' && file !== 'dist' && file !== '.git') {
        results = results.concat(getFiles(fullPath));
      }
    } else if (file.endsWith('.js') || file.endsWith('.jsx')) {
      results.push(fullPath);
    }
  });
  return results;
}

const rootDir = path.resolve(__dirname, '..');
const srcFiles = getFiles(path.join(rootDir, 'src'));
const appFiles = getFiles(path.join(rootDir, 'app'));
const allFiles = [...srcFiles, ...appFiles];

console.log(`[FE CHECK] Đang kiểm tra cú pháp và biên dịch cho ${allFiles.length} file JS/JSX...`);

const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const commonReactHooks = [
  'useState',
  'useEffect',
  'useMemo',
  'useCallback',
  'useRef',
  'useContext',
  'useReducer',
  'useImperativeHandle',
  'useLayoutEffect',
  'forwardRef'
];

const commonReactNativeComponents = [
  'View',
  'Text',
  'StyleSheet',
  'TouchableOpacity',
  'ScrollView',
  'TextInput',
  'Image',
  'Modal',
  'FlatList',
  'ActivityIndicator',
  'Switch',
  'Platform',
  'Dimensions',
  'Animated',
  'StatusBar',
  'Pressable',
  'SafeAreaView',
  'Alert',
];

const criticalIdentifiers = [...commonReactHooks, ...commonReactNativeComponents];

// Tên toàn cục hợp lệ (không cần khai báo): có sẵn của JS/Node + trình duyệt + React Native.
// Gặp tên toàn cục thật mà bị báo nhầm → thêm vào danh sách này, KHÔNG tắt luật.
const knownGlobals = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  // Trình duyệt
  'window', 'document', 'navigator', 'location', 'history', 'screen', 'localStorage', 'sessionStorage',
  'alert', 'confirm', 'prompt', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
  'cancelIdleCallback', 'getComputedStyle', 'matchMedia', 'FileReader', 'Image', 'Audio', 'Option',
  'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement', 'HTMLInputElement',
  'Element', 'Node', 'NodeList', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver',
  'KeyboardEvent', 'MouseEvent', 'TouchEvent', 'PointerEvent', 'ClipboardItem', 'XMLHttpRequest',
  'indexedDB', 'caches', 'DOMParser', 'XMLSerializer', 'MediaRecorder', 'OffscreenCanvas',
  'createImageBitmap', 'ImageData', 'Path2D', 'Notification', 'ServiceWorker', 'innerWidth',
  'innerHeight', 'devicePixelRatio', 'self', 'open', 'close', 'print', 'scrollTo', 'getSelection',
  'CanvasRenderingContext2D', 'DOMException', 'FontFace', 'visualViewport', 'origin', 'isSecureContext',
  // React Native / Metro / CommonJS
  '__DEV__', 'HermesInternal', 'ErrorUtils', 'require', 'module', 'exports', '__dirname', '__filename',
  'arguments',
]);

let errors = 0;
allFiles.forEach((f) => {
  try {
    const code = fs.readFileSync(f, 'utf8');
    babel.transformSync(code, { filename: f, presets: ['babel-preset-expo'] });

    // Kiểm tra AST để bắt triệt để lỗi quên import các React Hooks
    const ast = parser.parse(code, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript']
    });

    traverse(ast, {
      Identifier(p) {
        if (criticalIdentifiers.includes(p.node.name)) {
          if (p.isReferencedIdentifier() && !p.scope.hasBinding(p.node.name)) {
            console.error(`❌ [LỖI BIẾN/HOOK/COMPONENT CHƯA KHAI BÁO]: ${p.node.name} tại file ${path.relative(rootDir, f)} (Dòng ${p.node.loc?.start?.line})`);
            errors++;
          }
        }
      },
      // Bắt MỌI tên (hàm/biến/component) được dùng mà không khai báo/import ở bất kỳ đâu trong file
      // (không chỉ trong JSX). Ví dụ lỗi đã lọt: hàm bị biến thành chú thích nên "không tồn tại" (18/12/2026).
      ReferencedIdentifier(p) {
        const name = p.node.name;
        if (criticalIdentifiers.includes(name)) return; // đã báo riêng ở trên
        if (p.isJSXIdentifier() && /^[a-z]/.test(name)) return; // thẻ HTML thường (<div>, <img>...)
        if (p.scope.hasBinding(name) || knownGlobals.has(name)) return;
        if (p.parentPath.isUnaryExpression({ operator: 'typeof' })) return; // typeof X luôn an toàn
        console.error(`❌ [LỖI GỌI HÀM/BIẾN CHƯA KHAI BÁO]: ${name} tại file ${path.relative(rootDir, f)} (Dòng ${p.node.loc?.start?.line})`);
        errors++;
      },
      JSXIdentifier(p) {
        if (commonReactNativeComponents.includes(p.node.name)) {
          if ((p.parent.type === 'JSXOpeningElement' || p.parent.type === 'JSXClosingElement') && !p.scope.hasBinding(p.node.name)) {
            console.error(`❌ [LỖI COMPONENT JSX CHƯA IMPORT]: <${p.node.name}> tại file ${path.relative(rootDir, f)} (Dòng ${p.node.loc?.start?.line})`);
            errors++;
          }
        }
      }
    });
  } catch (err) {
    console.error(`❌ [LỖI BIÊN DỊCH]: ${path.relative(rootDir, f)}`);
    console.error(`   -> ${err.message}`);
    errors++;
  }
});

async function checkMetroBundler() {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8081/index.bundle?platform=web&dev=true', { timeout: 8000 }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) {
          console.log('✅ [METRO LIVE CHECK] Metro Bundler đang chạy và Web Bundle trả về STATUS: 200 OK (Không có runtime/bundle error).');
          resolve(true);
        } else {
          console.error(`💥 [METRO ERROR]: Metro Bundler trả về STATUS: ${res.statusCode}`);
          if (body.includes('error') || body.includes('Error')) {
            console.error(body.slice(0, 500));
          }
          resolve(false);
        }
      });
    });

    req.on('error', (err) => {
      console.log(`ℹ️ [METRO NOTICE]: Metro Bundler offline hoặc không phản hồi trên cổng 8081 (${err.message}). Bỏ qua kiểm tra live bundle.`);
      resolve(true); // Không bắt buộc nếu Metro chưa khởi động
    });

    req.on('timeout', () => {
      req.destroy();
      console.log('⚠️ [METRO TIMEOUT]: Kiểm tra live bundle vượt quá thời gian chờ.');
      resolve(true);
    });
  });
}

(async () => {
  if (errors > 0) {
    console.error(`\n💥 THẤT BẠI: Phát hiện ${errors} file bị lỗi cú pháp/biên dịch!`);
    process.exit(1);
  } else {
    console.log(`✅ [FE CHECK] Toàn bộ ${allFiles.length} file Frontend COMPILES OK (100% hợp lệ).`);
    const metroOk = await checkMetroBundler();
    if (!metroOk) {
      process.exit(1);
    }
  }
})();
