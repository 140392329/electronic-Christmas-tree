import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
// 部署在域名根路径下，因此 base 为 "/"。
// 若要部署到 GitHub Pages 的子路径（如 /repo-name/），需把 base 改成对应前缀。
export default defineConfig({
    base: "/",
    plugins: [vue(), tailwindcss()],
});
