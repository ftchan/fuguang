import {SymbolIcon,type SymbolName} from './Mobile';
// Adapted from the downloaded Figma Make source; paths are unchanged.
import type { ReactNode } from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
export type IconName =
  | 'home'
  | 'user'
  | 'search'
  | 'plus'
  | 'grid'
  | 'list'
  | 'folder'
  | 'chevron'
  | 'back'
  | 'more'
  | 'edit'
  | 'clock'
  | 'file'
  | 'settings'
  | 'moon'
  | 'export'
  | 'help'
  | 'arrow'
  | 'check'
  | 'close'
  | 'h1'
  | 'h2'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'bullets'
  | 'numbers'
  | 'tag'
  | 'todo'
  | 'quote'
  | 'image'
  | 'link'
  | 'code'
  | 'table'
  | 'divider'
  | 'memo'
  | 'pin'
  | 'filter'
  | 'trash'
  | 'cloud'
  | 'logout'
  | 'copy'
  | 'server'
  | 'refresh'
  | 'info'
  | 'undo'
  | 'redo'

const iconPaths: Record<IconName, ReactNode> = {
  tag: <><Path d="M3.5 12.1V5a1.5 1.5 0 0 1 1.5-1.5h7.1a1.5 1.5 0 0 1 1.06.44l7.4 7.4a1.5 1.5 0 0 1 0 2.12l-7.1 7.1a1.5 1.5 0 0 1-2.12 0l-7.4-7.4a1.5 1.5 0 0 1-.44-1.06Z" /><Circle cx="8.5" cy="8.5" r="1.3" /></>,
  undo: <><Path d="M9 14 4 9l5-5" /><Path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><Path d="m15 14 5-5-5-5" /><Path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  home: <><Path d="M3 10.5 12 3l9 7.5" /><Path d="M5 9.5V21h14V9.5M9 21v-7h6v7" /></>,
  user: <><Circle cx="12" cy="8" r="4" /><Path d="M4 21a8 8 0 0 1 16 0" /></>,
  search: <><Circle cx="11" cy="11" r="7" /><Path d="m20 20-4-4" /></>,
  plus: <><Path d="M12 5v14M5 12h14" /></>,
  grid: <><Rect x="4" y="4" width="6" height="6" rx="1" /><Rect x="14" y="4" width="6" height="6" rx="1" /><Rect x="4" y="14" width="6" height="6" rx="1" /><Rect x="14" y="14" width="6" height="6" rx="1" /></>,
  list: <><Path d="M9 6h11M9 12h11M9 18h11" /><Circle cx="4.5" cy="6" r=".5" fill="currentColor" /><Circle cx="4.5" cy="12" r=".5" fill="currentColor" /><Circle cx="4.5" cy="18" r=".5" fill="currentColor" /></>,
  folder: <Path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z" />,
  chevron: <Path d="m9 18 6-6-6-6" />,
  back: <><Path d="m15 18-6-6 6-6" /></>,
  more: <><Circle cx="5" cy="12" r="1" fill="currentColor" /><Circle cx="12" cy="12" r="1" fill="currentColor" /><Circle cx="19" cy="12" r="1" fill="currentColor" /></>,
  edit: <><Path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10zM14 7l3 3" /></>,
  clock: <><Circle cx="12" cy="12" r="9" /><Path d="M12 7v5l3 2" /></>,
  file: <><Path d="M6 3h8l4 4v14H6z" /><Path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  settings: <><Circle cx="12" cy="12" r="3" /><Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
  moon: <Path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" />,
  export: <><Path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7" /></>,
  help: <><Circle cx="12" cy="12" r="9" /><Path d="M9.7 9a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.8M12 17h.01" /></>,
  arrow: <><Path d="M5 12h14M14 7l5 5-5 5" /></>,
  check: <Path d="m5 12 4 4L19 6" />,
  close: <Path d="m6 6 12 12M18 6 6 18" />,
  h1: <><Path d="M4 6v12M12 6v12M4 12h8" /><Path d="m16 9 3-2v11" /></>,
  h2: <><Path d="M3 6v12M11 6v12M3 12h8" /><Path d="M15 9.5a2.5 2.5 0 0 1 5 .3c0 1.2-.8 2-2 3L15 18h5" /></>,
  bold: <Path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <Path d="M10 5h8M6 19h8M14 5l-4 14" />,
  strike: <><Path d="M4 12h16" /><Path d="M16.5 7.5C15.8 6 14.2 5 12 5 9.2 5 7.5 6.4 7.5 8.2c0 1.4.9 2.4 2.5 3M8 16.5c.7 1.6 2.3 2.5 4.3 2.5 2.8 0 4.5-1.4 4.5-3.3 0-.9-.3-1.6-.9-2.2" /></>,
  bullets: <><Path d="M10 6h10M10 12h10M10 18h10" /><Circle cx="5" cy="6" r="1" fill="currentColor" /><Circle cx="5" cy="12" r="1" fill="currentColor" /><Circle cx="5" cy="18" r="1" fill="currentColor" /></>,
  numbers: <><Path d="M10 6h10M10 12h10M10 18h10" /><Path d="M4 5l1.5-1v5M3.5 13.2a1.3 1.3 0 0 1 2.5.4c0 .6-.4 1-1 1.5L3.5 16.5H6M3.5 19.5h1.8a.9.9 0 1 0 0-1.8 .9.9 0 1 0 0-1.7H3.5" /></>,
  todo: <><Rect x="3.5" y="4.5" width="6" height="6" rx="1.5" /><Path d="m5 7.5 1.2 1.2L8.3 6.4M13 7.5h7.5M13 16.5h7.5" /><Rect x="3.5" y="13.5" width="6" height="6" rx="1.5" /></>,
  quote: <Path d="M5 17c0-4 1-7 4.5-9M5 13h3.5a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 17M14 17c0-4 1-7 4.5-9M14 13h3.5a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5h-2A1.5 1.5 0 0 1 14 17" />,
  image: <><Rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><Circle cx="9" cy="10" r="1.6" /><Path d="m4 17 4.5-4.2 3.2 3 3-2.8L20 18" /></>,
  link: <><Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  code: <Path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15" />,
  table: <><Rect x="3.5" y="4.5" width="17" height="15" rx="2" /><Path d="M3.5 10h17M3.5 15h17M10 10v9.5" /></>,
  divider: <><Path d="M3.5 12h17" /><Path d="M7 6.5h10M7 17.5h10" opacity=".35" /></>,
  memo: <><Path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9l-5.5 5.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5Z" /><Path d="M20.5 15H16a1 1 0 0 0-1 1v4.5M8 9h8M8 12.5h5" /></>,
  logout: <><Path d="M14 4.5h3.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h9" /></>,
  copy: <><Rect x="8.5" y="8.5" width="11" height="11" rx="2" /><Path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>,
  cloud: <><Path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.6 4.5 4.5 0 0 0 7 18.5Z" /></>,
  server: <><Rect x="4" y="4.5" width="16" height="6" rx="1.5" /><Rect x="4" y="13.5" width="16" height="6" rx="1.5" /><Path d="M8 7.5h.01M8 16.5h.01" /></>,
  refresh: <><Path d="M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1" /><Path d="M17.5 3.5v3.4h-3.4M6.5 20.5v-3.4h3.4" /></>,
  trash: <><Path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  info: <><Circle cx="12" cy="12" r="9" /><Path d="M12 11v5M12 8h.01" /></>,
  filter: <><Path d="M4 6h16M7 12h10M10 18h4" /></>,
  pin: <><Path d="M9 4h6l-1 6 3 3v1.5H7V13l3-3z" /><Path d="M12 14.5V20" /></>,
}

const mobileIcons: Partial<Record<IconName, SymbolName>> = {
  search:'magnifying-glass',plus:'plus',list:'list',folder:'folder-simple',chevron:'caret-right',back:'arrow-left',
  more:'dots-three',edit:'note-pencil',clock:'clock-counter-clockwise',file:'file-text',settings:'gear-six',moon:'moon',
  help:'question',arrow:'arrow-right',check:'check',close:'x',bold:'text-b',italic:'text-italic',bullets:'list-bullets',
  tag:'tag',todo:'check-square',link:'link-simple',memo:'note-pencil',pin:'push-pin',filter:'funnel-simple',trash:'trash',
  cloud:'cloud',copy:'copy',info:'info',undo:'arrow-counter-clockwise',redo:'arrow-clockwise',user:'user-circle'
};
export function FigmaIcon({name,size=20,color,strokeWidth=1.7,fill='none'}:{name:IconName;size?:number;color:string;strokeWidth?:number;fill?:string}) {
  const symbol=mobileIcons[name];
  if(symbol)return <SymbolIcon name={symbol} size={size} color={color}/>;
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill={fill} color={color} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{iconPaths[name]}</Svg>; }

