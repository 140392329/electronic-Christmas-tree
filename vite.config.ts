import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
// 部署到独立子域名根路径（christmas.lmmandpj.homes），base 必须是 "/"。
// 原值 "/christmas-tree/" 是 GitHub Pages 的路径前缀，直接搬过来会导致资源全部 404。
export default defineConfig({
    base: "/",
    plugins: [vue(), tailwindcss()],
});
