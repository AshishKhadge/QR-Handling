/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        wine: {
          DEFAULT: '#722f37',
          dark: '#592128',
          deep: '#681F2B',
          light: '#8f414a',
        },
        cream: {
          DEFAULT: '#e8dcc6',
          soft: '#f5efe4',
          ivory: '#fbf8f2',
          warm: '#FFF4DF',
        },
        taupe: {
          DEFAULT: '#b7a89a',
          light: '#cfc3b7',
          dark: '#8d7d6f',
        },
        gold: {
          DEFAULT: '#D5A64A',
          light: '#e6c47e',
          dark: '#b4862e',
        },
        espresso: {
          DEFAULT: '#35251E',
          muted: '#5c4b43',
        },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        editorial: '0 18px 45px -15px rgba(53, 37, 30, 0.14)',
        wine: '0 14px 32px -10px rgba(114, 47, 55, 0.32)',
      },
    },
  },
  plugins: [],
};
