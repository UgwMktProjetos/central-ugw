import colors from 'tailwindcss/colors'

/** @type {import('tailwindcss').Config} */
// Identidade UGW Marketing: preto, branco e cinzas neutros.
// "slate" e "sky" foram remapeados para cinza, então as classes antigas seguem a marca.
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      // paleta única (src/lib/cores.js): tons fora da paleta caem no tom mais próximo dela
      colors: { slate: colors.neutral, sky: colors.zinc, emerald: colors.green, amber: colors.yellow, violet: colors.purple, fuchsia: colors.pink, lime: colors.green, cyan: colors.teal },
      fontFamily: { sans: ['Montserrat', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
}
