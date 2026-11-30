export function Icon({ name, ...props }) {
  const drawings = {
    play: <path d="m7 4 13 8-13 8Z" />,
    decks: <><path d="m4 8 8-5 8 5-8 5ZM4 12l8 5 8-5M4 16l8 5 8-5" /></>,
    learn: <><path d="M3 5h5c2 0 3 1 4 2 1-1 2-2 4-2h5v14h-5c-2 0-3 1-4 2-1-1-2-2-4-2H3Z"/><path d="M12 7v14"/></>,
    collection: <><rect x="3" y="3" width="7" height="8" rx="1.4"/><rect x="14" y="3" width="7" height="8" rx="1.4"/><rect x="3" y="15" width="7" height="6" rx="1.4"/><rect x="14" y="15" width="7" height="6" rx="1.4"/></>,
    settings: <><path d="m10 3-.8 2.2-2 .9L5 5.7 3 9l1.5 1.8v2.4L3 15l2 3.3 2.2-.4 2 .9.8 2.2h4l.8-2.2 2-.9 2.2.4 2-3.3-1.5-1.8v-2.4L21 9l-2-3.3-2.2.4-2-.9L14 3Z"/><circle cx="12" cy="12" r="3.2"/></>,
    tune: <><path d="M3 7h6m4 0h8M3 17h11m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="16" cy="17" r="2"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    chevron: <path d="m9 5 7 7-7 7"/>,
    arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
    swap: <path d="M3 8h16m-4-4 4 4-4 4M21 16H5m4-4-4 4 4 4"/>,
    computer: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
  };
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{drawings[name]}</svg>;
}
