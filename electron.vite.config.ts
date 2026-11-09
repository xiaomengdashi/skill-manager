import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";

/**
 * 严格 CSP 只注入到生产构建：开发服务器的热更新需要内联脚本，注入会让 dev 起不来。
 * 应用只加载本地页面，技能正文也只会作为文本渲染，所以脚本一律不放行 inline / eval。
 */
function productionCsp(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "asm-production-csp",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
}

export default defineConfig({
  main: {
    resolve: {
      // fflate 的 Node 构建里有 createRequire("/")，与 electron-vite 为 ESM 注入的 require 垫片同名冲突。
      // 解压只用同步 API，直接用不依赖 Worker 的浏览器构建即可。
      alias: { fflate: resolve(import.meta.dirname, "node_modules/fflate/esm/browser.js") },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        // 沙盒化的渲染进程只能加载 CommonJS 预加载脚本，所以不能跟随 package.json 的 "type": "module"。
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
  renderer: {
    plugins: [react(), productionCsp()],
  },
});
