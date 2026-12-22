export const typography = {
  fontFamily: {
    primary: '"Kalpurush", "Noto Sans Bengali", "SolaimanLipi", system-ui, sans-serif',
    numeric: '"Kalpurush", "Noto Sans Bengali", system-ui, sans-serif',
  },
  scale: {
    display: { size: '2rem', lineHeight: '2.5rem', weight: 700 },
    headline: { size: '1.5rem', lineHeight: '2rem', weight: 700 },
    title: { size: '1.25rem', lineHeight: '1.75rem', weight: 600 },
    subtitle: { size: '1.05rem', lineHeight: '1.5rem', weight: 600 },
    body: { size: '1.05rem', lineHeight: '1.65rem', weight: 400 },
    caption: { size: '0.9rem', lineHeight: '1.35rem', weight: 400 },
    micro: { size: '0.82rem', lineHeight: '1.2rem', weight: 500 },
  },
} as const;
