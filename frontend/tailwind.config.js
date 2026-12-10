/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      screens: {
        xs: "420px",
      },
      colors: {
        navy: {
          950: "#050816",
          900: "#0F172A",
          800: "#1E293B",
          700: "#334155",
        },
        brand: {
          50: "#EEF2FF",
          100: "#E0E7FF",
          200: "#C7D2FE",
          400: "#818CF8",
          500: "#6366F1",
          600: "#4F46E5",
          700: "#4338CA",
          800: "#3730A3",
          900: "#312E81",
        },
        lavender: {
          50: "#F5F3FF",
          100: "#EDE9FE",
          200: "#DDD6FE",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
      },
      boxShadow: {
        glass: "0 12px 36px -10px rgba(15, 23, 42, 0.12), 0 4px 14px -4px rgba(79, 70, 229, 0.10)",
        "glass-hover": "0 20px 44px -12px rgba(15, 23, 42, 0.18), 0 8px 22px -6px rgba(99, 102, 241, 0.22)",
        glow: "0 0 40px -8px rgba(99, 102, 241, 0.42)",
        "glow-violet": "0 0 48px -10px rgba(139, 92, 246, 0.48)",
      },
    },
  },
  plugins: [],
};
