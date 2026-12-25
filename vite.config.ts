import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { ONLINE_URL } from "./src/online/address";

const online = process.env.VITE_ONLINE_URL ?? ONLINE_URL;
// GitHub Pages cannot send response headers, so the built page carries its own policy.
const POLICY =
  `connect-src 'self' ${online} ${online.replace(/^http/, "ws")}; ` +
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'self'; form-action 'self'";

const securityPolicy: Plugin = {
  name: "security-policy",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" },
    { tag: "meta", attrs: { name: "referrer", content: "strict-origin-when-cross-origin" }, injectTo: "head" },
  ],
};

// Relative paths work at any address, including a project sub-path.
export default defineConfig({ base: "./", plugins: [react(), securityPolicy] });
