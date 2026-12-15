export function Icon({ name, ...props }) {
  const drawings = {
    friends: <><circle cx="8.5" cy="8" r="3.5"/><path d="M2 20v-2c0-6 13-6 13 0v2ZM15 4.5a3.5 3.5 0 0 1 0 7M17.5 14c3 .6 4.5 2.2 4.5 4v2h-3"/></>,
    search: <><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></>,
    fish: <><path d="M3 12c4-6 9-7 15-1l4-4-1 5 1 5-4-4c-6 6-11 5-15-1ZM11 7.5l4-3-.5 4M11 16.5l4 3-.5-4M10 8q-3 4 0 8"/><circle cx="6.8" cy="11.5" r=".6" fill="currentColor"/></>,
    credits: <><circle cx="12" cy="12" r="9"/><path d="m7 13 3-5 3 5 2-3 2 3M7 16h10"/></>,
    home: <><path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/></>,
    trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H3v2c0 3 2 4 5 4m9-6h4v2c0 3-2 4-5 4M12 14v5m-5 2h10m-8-2h6"/></>,
    pack: <><path d="m6 3 2 1 2-1 2 1 2-1 2 1 2-1v18l-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M7 7h10M7 17h10m-4-8-3 4h3l-2 3"/></>,
    profile: <><circle cx="12" cy="7.5" r="3.5"/><path d="M4 20v-2c0-3.5 4-5.5 8-5.5s8 2 8 5.5v2Z"/></>,
    menu: <path d="M4 6h16M4 12h16M4 18h16"/>,
    inbox: <><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 6 9 7 9-7"/></>,
    shop: <><path d="M4 11v10h16V11M3 6l2-3h14l2 3v4c-1 2-3.5 2-4.5 0-1 2-3.5 2-4.5 0-1 2-3.5 2-4.5 0-1 2-3.5 2-4.5 0ZM9 21v-6h6v6"/></>,
    compass: <><circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6Z"/></>,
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
