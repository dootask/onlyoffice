import animatePlugin from "tailwindcss-animate"
import plugin from "tailwindcss/plugin"

/** @type {import('tailwindcss').Config} */
const config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      borderRadius: {
        sm: "6px",
        md: "8px",
        lg: "10px",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      // 颜色取自主程序 tokens.css。值自带透明度，不能再写 bg-fill/50 这类透明度修饰
      colors: {
        canvas: "var(--canvas)",
        block: "var(--block)",
        segment: "var(--segment)",
        surface: "var(--surface)",
        overlay: "var(--overlay)",
        mask: "var(--mask)",
        fill: {
          DEFAULT: "var(--fill)",
          hover: "var(--fill-hover)",
          button: "var(--fill-button)",
          "button-hover": "var(--fill-button-hover)",
          "button-pressed": "var(--fill-button-pressed)",
          strong: "var(--fill-strong)",
        },
        separator: "var(--separator)",
        foreground: "var(--text)",
        text: {
          2: "var(--text-2)",
          3: "var(--text-3)",
          4: "var(--text-4)",
        },
        primary: {
          DEFAULT: "var(--primary)",
          hover: "var(--primary-hover)",
          pressed: "var(--primary-pressed)",
          text: "var(--primary-text)",
          soft: "var(--primary-soft)",
        },
        warning: "var(--warning)",
        danger: {
          DEFAULT: "var(--danger)",
          hover: "var(--danger-hover)",
          text: "var(--danger-text)",
        },
        link: "var(--link)",
        field: {
          hover: "var(--input-border-hover)",
          focus: "var(--input-border-focus)",
        },
      },
      borderColor: {
        DEFAULT: "var(--separator)",
      },
      boxShadow: {
        overlay: "var(--shadow-overlay)",
      },
      // 胶囊和安全区由 lib/host-layout.ts 写入
      spacing: {
        "capsule-top": "var(--capsule-top, calc(var(--safe-area-top) + 16px))",
        "capsule-height": "var(--capsule-height, 32px)",
        "capsule-side": "var(--capsule-right, 16px)",
        "capsule-inset": "var(--capsule-inset, 24px)",
        // 宽屏抽屉打开时胶囊移到的位置、标题行右侧让出的宽度（DooTask 支持移胶囊时才写，否则同页面）
        "drawer-capsule-top": "var(--drawer-capsule-top, var(--capsule-top, calc(var(--safe-area-top) + 16px)))",
        "drawer-capsule-inset": "var(--drawer-capsule-inset, var(--capsule-inset, 24px))",
        "safe-bottom": "calc(var(--safe-area-bottom) + 16px)",
        drawer: "var(--drawer-x)",
      },
      lineHeight: {
        capsule: "var(--capsule-height, 32px)",
      },
    },
  },
  plugins: [
    animatePlugin,
    plugin(({ addVariant }) => addVariant("pointer-coarse", "@media (pointer: coarse)")),
  ],
}

export default config
