/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Orbit Spatial Command palette. There is deliberately no green anywhere.
        // Surfaces
        paper: '#F7F5FF', // Lavender Mist: main workspace
        panel: '#FFFFFF', // Pure White: panels
        plum: { DEFAULT: '#29263D', soft: '#38344F', line: '#4A4668' }, // Plum Charcoal: primary navigation
        // Neutral scale. steel-200 is the Muted Lilac Gray border (#DFD9EB).
        steel: {
          50: '#FAF9FF',
          100: '#F1EEFA',
          200: '#DFD9EB',
          300: '#CFC7E0',
          400: '#A39BB8',
          500: '#7A7391',
        },
        // Text
        ink: {
          DEFAULT: '#29263D', // Plum Charcoal
          soft: '#4A4660',
          mute: '#6B6580',
        },
        // Pastel accents (fills). Always paired with dark text or a dark outline.
        lav: { DEFAULT: '#C4B5FD', soft: '#E6DFFF' }, // primary route and selection
        powder: { DEFAULT: '#A5D8F3', soft: '#DDF0FA' }, // alternative route
        rose: { DEFAULT: '#F5B8D2', soft: '#FCE4EE' }, // vehicle markers, selected stops
        peach: { DEFAULT: '#FFD0AE', soft: '#FFF1E6' }, // warnings
        butter: { DEFAULT: '#F8E7A1', soft: '#FDF6D6' }, // important notices
        // Stronger lavender for text, icons and lines that must pass contrast on white
        cobalt: {
          DEFAULT: '#6D54C9',
          dark: '#4B3A9E',
          tint: '#EFEAFF',
        },
        // "amber" now means peach: warning and in-progress states
        amber: {
          DEFAULT: '#FFD0AE',
          dark: '#7A4318',
          tint: '#FFF1E6',
        },
        // Errors: restrained red, always with an icon and text
        alert: {
          DEFAULT: '#B3261E',
          tint: '#FDECEA',
        },
      },
      fontFamily: {
        sans: ['"Hanken Grotesk Variable"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        sm: '3px',
        DEFAULT: '5px',
        md: '6px',
        lg: '8px',
      },
      boxShadow: {
        panel: '0 1px 0 rgba(41,38,61,0.04)',
        float: '0 6px 20px -6px rgba(41,38,61,0.22), 0 1px 2px rgba(41,38,61,0.08)',
      },
    },
  },
  plugins: [],
}
