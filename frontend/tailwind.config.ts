import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Dark theme palette
        background: "#0a0a0f",
        surface: "#12121a",
        "surface-2": "#1a1a26",
        "surface-3": "#22223a",
        border: "#2a2a40",
        "border-bright": "#3a3a58",

        // Brand
        primary: "#6366f1",
        "primary-hover": "#818cf8",
        "primary-dim": "#6366f120",

        // Semantic
        success: "#22d3a0",
        "success-dim": "#22d3a015",
        danger: "#f43f5e",
        "danger-dim": "#f43f5e15",
        warning: "#f59e0b",
        "warning-dim": "#f59e0b15",

        // Text
        "text-primary": "#f1f0ff",
        "text-secondary": "#8b8baa",
        "text-muted": "#555570",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "fade-in": "fadeIn 0.3s ease-out",
        "slide-up": "slideUp 0.4s ease-out",
      },
      keyframes: {
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        slideUp: {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      backdropBlur: {
        xs: "2px",
      },
    },
  },
  plugins: [],
};

export default config;
