/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './admin.html', './app.js', './admin.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Manrope', 'Arial', 'sans-serif'] },
      colors: {
        // semantic tokens — values live in theme.css as "R G B" triplets
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        'surface-alt': 'rgb(var(--c-surface-alt) / <alpha-value>)',
        card: 'rgb(var(--c-card) / <alpha-value>)',
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        'accent-ink': 'rgb(var(--c-accent-ink) / <alpha-value>)',
        // legacy
        night: '#0a0a0a'
      }
    }
  },
  plugins: []
};
