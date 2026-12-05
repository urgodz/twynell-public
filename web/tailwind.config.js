/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './rtc.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Цвета привязаны к CSS-переменным → темы переключаются в рантайме
      // без пересборки. Палитры заданы в src/index.css ([data-theme=...]).
      colors: {
        night: 'rgb(var(--c-night) / <alpha-value>)',
        dusk: 'rgb(var(--c-dusk) / <alpha-value>)',
        rose: 'rgb(var(--c-rose) / <alpha-value>)',
        blush: 'rgb(var(--c-blush) / <alpha-value>)',
        lilac: 'rgb(var(--c-lilac) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Comfortaa"', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        floatUp: {
          '0%': { transform: 'translateY(20vh) scale(0.6)', opacity: '0' },
          '10%': { opacity: '0.7' },
          '90%': { opacity: '0.5' },
          '100%': { transform: 'translateY(-110vh) scale(1.1)', opacity: '0' },
        },
        pop: {
          '0%': { transform: 'scale(0.9)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        heartbeat: {
          '0%,100%': { transform: 'scale(1)' },
          '15%': { transform: 'scale(1.18)' },
          '30%': { transform: 'scale(1)' },
          '45%': { transform: 'scale(1.12)' },
        },
        pageIn: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(16px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        glow: {
          '0%,100%': { boxShadow: '0 0 0 0 rgb(var(--c-rose) / 0.0)' },
          '50%': { boxShadow: '0 0 24px -4px rgb(var(--c-rose) / 0.55)' },
        },
      },
      animation: {
        floatUp: 'floatUp linear infinite',
        pop: 'pop 0.3s ease-out',
        heartbeat: 'heartbeat 1.6s ease-in-out infinite',
        pageIn: 'pageIn 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
        fadeIn: 'fadeIn 0.4s ease-out',
        slideUp: 'slideUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        glow: 'glow 2.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
