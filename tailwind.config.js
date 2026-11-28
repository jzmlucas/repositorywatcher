/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        gh: {
          canvas: "#0d1117",
          panel: "#161b22",
          elevated: "#1c2128",
          border: "#30363d",
          muted: "#8b949e",
          text: "#e6edf3",
          blue: "#2f81f7",
          green: "#3fb950",
          yellow: "#d29922",
          red: "#f85149"
        }
      },
      boxShadow: {
        panel: "0 8px 30px rgba(1, 4, 9, 0.35)"
      }
    }
  },
  plugins: []
};
